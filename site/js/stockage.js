// Accès aux données. Deux versions avec les mêmes fonctions :
//  - Supabase (le vrai site)
//  - Démo (tout reste dans ce navigateur), quand config.supabase est vide.

import { empreinte, cleTraduction } from "./recettes.js";

const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm";

export async function creerStockage(config) {
  const { url, cle } = config.supabase || {};
  return url && cle ? stockageSupabase(url, cle) : stockageDemo();
}

// =====================================================================
//  Supabase
// =====================================================================
async function stockageSupabase(url, cle) {
  const { createClient } = await import(SUPABASE_JS);
  const sb = createClient(url, cle, {
    auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  let session = null, editeur = false;
  const ecouteurs = new Set();

  async function majEditeur() {
    if (!session) { editeur = false; return; }
    const { data, error } = await sb.rpc("is_editor");
    editeur = !error && data === true;
  }

  session = (await sb.auth.getSession()).data.session;
  await majEditeur();

  sb.auth.onAuthStateChange((evenement, s) => {
    const avant = session?.user?.id;
    session = s;
    // Supabase recommande de ne pas attendre d'autre appel dans ce rappel.
    // On ne prévient le site que si la personne connectée a changé
    // (Supabase renvoie aussi des événements quand l'onglet reprend la main).
    if (avant === s?.user?.id) return;
    setTimeout(async () => {
      await majEditeur();
      ecouteurs.forEach((f) => f(evenement));
    }, 0);
  });

  const echec = (error) => { if (error) throw error; };

  return {
    mode: "supabase",
    get email() { return session?.user?.email || ""; },
    get connecte() { return !!session; },
    get editeur() { return editeur; },
    iaDisponible: true,
    surChangement: (f) => ecouteurs.add(f),

    async lister() {
      const { data, error } = await sb.from("recipes").select("*").order("title");
      echec(error);
      return data || [];
    },

    /**
     * Enregistre une recette.
     * photo : Blob JPEG principal à ajouter ; retirerPhoto : true pour l'enlever ;
     * photosAjout : Blobs de la galerie à ajouter ; photosRetirees : chemins de la galerie à enlever.
     */
    async enregistrer(r, { photo = null, retirerPhoto = false, photosAjout = [], photosRetirees = [] } = {}) {
      const id = r.id || crypto.randomUUID();
      const envoyer = async (blob, n = "") => {
        const chemin = `${id}/${Date.now()}${n}.jpg`;
        const { error } = await sb.storage.from("photos").upload(chemin, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
        echec(error);
        return chemin;
      };
      let photo_path = r.photo_path || null;
      const aEffacer = [...photosRetirees];
      if (photo) { if (photo_path) aEffacer.push(photo_path); photo_path = await envoyer(photo); }
      else if (retirerPhoto && photo_path) { aEffacer.push(photo_path); photo_path = null; }
      const photos = (r.photos || []).filter((p) => !photosRetirees.includes(p));
      for (const [k, b] of photosAjout.entries()) photos.push(await envoyer(b, `-${k}`));

      let ligne = {
        id, title: r.title, category: r.category, serves: r.serves, prep: r.prep, cook: r.cook,
        ingredients: r.ingredients, steps: r.steps, notes: r.notes, tags: r.tags || [], origins: r.origins || [], photos,
        photo_path, conversions: r.conversions ?? null, translations: r.translations ?? null,
      };
      let { data, error } = await sb.from("recipes").upsert(ligne).select().single();
      // Base pas encore mise à jour : on retire les colonnes qu'elle ne connaît pas et on réessaie.
      for (let essai = 0; error?.code === "PGRST204" && essai < 6; essai++) {
        const col = (error.message || "").match(/'(\w+)' column/)?.[1];
        if (!col || !(col in ligne)) break;
        const { [col]: _, ...reste } = ligne;
        ligne = reste;
        ({ data, error } = await sb.from("recipes").upsert(ligne).select().single());
      }
      echec(error);
      if (aEffacer.length) sb.storage.from("photos").remove(aEffacer).catch(() => {});
      return data;
    },

    /** Met à jour quelques champs (conversions, traductions) ; ignore une colonne absente. */
    async majChamps(id, champs) {
      const { error } = await sb.from("recipes").update(champs).eq("id", id);
      if (error?.code === "PGRST204") return false;
      echec(error);
      return true;
    },

    async majConversions(id, conversions) { return this.majChamps(id, { conversions }); },

    async supprimer(r) {
      const { error } = await sb.from("recipes").delete().eq("id", r.id);
      echec(error);
      const chemins = [r.photo_path, ...(r.photos || [])].filter(Boolean);
      if (chemins.length) sb.storage.from("photos").remove(chemins).catch(() => {});
    },

    // ----- Petits mots de la famille -----
    /** Liste des petits mots d'une recette, ou null si la fonction n'est pas encore installée. */
    async listerMots(idRecette) {
      const { data, error } = await sb.from("comments").select("*").eq("recipe_id", idRecette).order("created_at");
      if (error) return null;
      return data || [];
    },
    /** Tous les petits mots (pour la sauvegarde). */
    async tousLesMots() {
      const { data, error } = await sb.from("comments").select("*").order("created_at");
      return error ? [] : data || [];
    },
    async ajouterMot({ recipe_id, author, body, code }) {
      const { data, error } = await sb.rpc("add_comment", { p_recipe: recipe_id, p_author: author, p_body: body, p_code: code || "" });
      if (error) throw new Error(/code_famille_incorrect/.test(error.message || "") ? "code_famille_incorrect" : /trop_de_messages/.test(error.message || "") ? "trop_de_messages" : "erreur");
      return data;
    },
    async supprimerMot(id) {
      const { error } = await sb.from("comments").delete().eq("id", id);
      echec(error);
    },

    urlPhoto(chemin) {
      return chemin ? sb.storage.from("photos").getPublicUrl(chemin).data.publicUrl : "";
    },

    /** Appelle la fonction serveur « claude » (import ou convert). */
    async ia(action, donnees) {
      const { data, error } = await sb.functions.invoke("claude", { body: { action, ...donnees } });
      if (error) {
        let code = error.context?.status === 404 ? "fonction_absente" : "erreur";
        try { code = (await error.context.json()).error || code; } catch { /* réponse non JSON */ }
        throw new Error(code);
      }
      return data;
    },

    async connexion(email, motDePasse) {
      const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password: motDePasse });
      echec(error);
      session = (await sb.auth.getSession()).data.session;
      await majEditeur();
    },
    async deconnexion() { await sb.auth.signOut(); session = null; editeur = false; },
    async motDePasseOublie(email) {
      const retour = location.origin + location.pathname + "?mdp=1";
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: retour });
      echec(error);
    },
    async changerMotDePasse(motDePasse) {
      const { error } = await sb.auth.updateUser({ password: motDePasse });
      echec(error);
    },
  };
}

// =====================================================================
//  Démo : rien ne part sur internet, tout reste dans ce navigateur.
// =====================================================================
function stockageDemo() {
  const CLE = "tck-demo";
  const lire = () => { try { return JSON.parse(localStorage.getItem(CLE)) || null; } catch { return null; } };
  const ecrire = (liste) => { try { localStorage.setItem(CLE, JSON.stringify(liste)); } catch { throw new Error("Le navigateur n'a plus de place pour la démo (photos trop lourdes ?)."); } };
  if (!lire()) {
    const p = EXEMPLES[0];
    p.conversions.us = { ingredients: p.ingredients, steps: p.steps };
    p.conversions.key = empreinte(p);
    const etapesEn = ["Mix the flour, sugar and baking powder.", "Add the milk, egg and melted butter, and whisk briefly.", "Cook in a hot pan, a small ladle at a time, until bubbles form, then flip."];
    p.translations = { en: {
      title: "Sunday pancakes", notes: "Demo example, written in cups like an American recipe.",
      orig: { ingredients: ["1 ½ cups flour", "2 tbsp sugar", "1 tsp baking powder", "1 ¼ cups milk", "1 egg", "3 tbsp melted butter"], steps: etapesEn },
      metric: { ingredients: ["190 g flour", "25 g sugar", "1 tsp baking powder", "300 ml milk", "1 egg", "45 g melted butter"], steps: etapesEn },
      us: { ingredients: ["1 ½ cups flour", "2 tbsp sugar", "1 tsp baking powder", "1 ¼ cups milk", "1 egg", "3 tbsp melted butter"], steps: etapesEn },
    } };
    p.translations.en.key = cleTraduction(p);
    ecrire(EXEMPLES);
  }

  const lireMots = () => { try { return JSON.parse(localStorage.getItem(CLE + "-mots")) || []; } catch { return []; } };
  const ecrireMots = (l) => { try { localStorage.setItem(CLE + "-mots", JSON.stringify(l)); } catch { /* plein */ } };
  const enBlob = (blob) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(blob); });

  return {
    mode: "demo",
    email: "demo@exemple.fr",
    connecte: true,
    editeur: true,
    iaDisponible: false,
    surChangement: () => {},
    async lister() { return [...lire()].sort((a, b) => a.title.localeCompare(b.title, "fr")); },
    async enregistrer(r, { photo = null, retirerPhoto = false, photosAjout = [], photosRetirees = [] } = {}) {
      const liste = lire();
      const id = r.id || crypto.randomUUID?.() || String(Date.now());
      const photos = [...(r.photos || []).filter((p) => !photosRetirees.includes(p)), ...(await Promise.all(photosAjout.map(enBlob)))];
      const ligne = { ...r, id, photos, photo_path: photo ? await enBlob(photo) : retirerPhoto ? null : r.photo_path || null, updated_at: new Date().toISOString() };
      const i = liste.findIndex((x) => x.id === id);
      if (i < 0) liste.push({ ...ligne, created_at: ligne.updated_at }); else liste[i] = { ...liste[i], ...ligne };
      ecrire(liste);
      return ligne;
    },
    async majChamps(id, champs) { const l = lire(); const r = l.find((x) => x.id === id); if (r) { Object.assign(r, champs); ecrire(l); } return true; },
    async majConversions(id, conversions) { return this.majChamps(id, { conversions }); },
    async listerMots(idRecette) { return lireMots().filter((m) => m.recipe_id === idRecette); },
    async tousLesMots() { return lireMots(); },
    async ajouterMot({ recipe_id, author, body }) {
      const m = { id: String(Date.now()), recipe_id, author: author.trim(), body: body.trim(), created_at: new Date().toISOString() };
      ecrireMots([...lireMots(), m]);
      return m;
    },
    async supprimerMot(id) { ecrireMots(lireMots().filter((m) => m.id !== id)); },
    async supprimer(r) { ecrire(lire().filter((x) => x.id !== r.id)); },
    urlPhoto: (chemin) => (chemin && chemin.startsWith("data:image/") ? chemin : ""),
    async ia() { throw new Error("demo"); },
    async connexion() {}, async deconnexion() {}, async motDePasseOublie() {}, async changerMotDePasse() {},
  };
}

// Recettes d'exemple pour la démo uniquement (jamais envoyées au vrai site).
const EXEMPLES = [
  {
    id: "exemple-1", title: "Pancakes du dimanche", category: "Dessert", serves: 4, prep: "10 min", cook: "15 min",
    ingredients: ["1 ½ cups de farine", "2 tbsp de sucre", "1 tsp de levure chimique", "1 ¼ cups de lait", "1 œuf", "3 tbsp de beurre fondu"],
    steps: ["Mélanger la farine, le sucre et la levure.", "Ajouter le lait, l'œuf et le beurre fondu, fouetter sans trop insister.", "Cuire à la poêle chaude, une petite louche à la fois, jusqu'à ce que des bulles se forment, puis retourner."],
    notes: "Exemple de démonstration, écrit en cups comme une recette américaine.",
    tags: ["Végétarien", "Rapide"], origins: ["US"],
    photo_path: null,
    conversions: {
      key: "",
      metric: {
        ingredients: ["190 g de farine", "25 g de sucre", "1 c. à café de levure chimique", "300 ml de lait", "1 œuf", "45 g de beurre fondu"],
        steps: ["Mélanger la farine, le sucre et la levure.", "Ajouter le lait, l'œuf et le beurre fondu, fouetter sans trop insister.", "Cuire à la poêle chaude, une petite louche à la fois, jusqu'à ce que des bulles se forment, puis retourner."],
      },
      us: null,
    },
  },
  {
    id: "exemple-2", title: "Tajine de poulet aux citrons confits", category: "Plat", serves: 6, prep: "25 min", cook: "1 h 15",
    ingredients: ["Pour le poulet :", "1 poulet de 1,5 kg coupé en morceaux", "2 oignons émincés", "3 gousses d'ail", "1 c. à café de gingembre", "1 c. à café de curcuma", "1 pincée de safran", "Pour finir :", "2 citrons confits", "150 g d'olives violettes", "1 bouquet de coriandre"],
    steps: ["Faire revenir le poulet avec les oignons, l'ail et les épices dans un peu d'huile d'olive.", "Couvrir d'eau à mi-hauteur et laisser mijoter 1 h à couvert.", "Ajouter les citrons confits coupés en quartiers et les olives, cuire encore 15 min.", "Parsemer de coriandre au moment de servir."],
    notes: "Exemple de démonstration. Le jus réduit doit napper la cuillère.",
    tags: ["Viande", "Poulet", "Pour les fêtes"], origins: ["MA"],
    photo_path: null, conversions: null,
  },
  {
    id: "exemple-3", title: "Soupe de lentilles corail", category: "Soupe", serves: 4, prep: "10 min", cook: "25 min",
    ingredients: ["250 g de lentilles corail", "1 oignon", "2 carottes", "1 l de bouillon de légumes", "20 cl de lait de coco", "1 c. à café de cumin"],
    steps: ["Faire suer l'oignon et les carottes coupés en dés.", "Ajouter les lentilles rincées, le cumin et le bouillon, cuire 20 min.", "Mixer avec le lait de coco, rectifier l'assaisonnement."],
    notes: "", tags: ["Végétarien", "Végan", "Petit budget"], origins: ["IN"], photo_path: null, conversions: null,
  },
];
