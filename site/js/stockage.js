// Accès aux données. Deux versions avec les mêmes fonctions :
//  - Supabase (le vrai site)
//  - Démo (tout reste dans ce navigateur), quand config.supabase est vide.

import { empreinte } from "./recettes.js";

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

    /** Enregistre une recette ; photo : Blob JPEG à ajouter ; retirerPhoto : true pour l'enlever. */
    async enregistrer(r, { photo = null, retirerPhoto = false } = {}) {
      const id = r.id || crypto.randomUUID();
      let photo_path = r.photo_path || null, ancienne = null;
      if (photo) {
        const chemin = `${id}/${Date.now()}.jpg`;
        const { error } = await sb.storage.from("photos").upload(chemin, photo, { contentType: "image/jpeg", cacheControl: "31536000" });
        echec(error);
        ancienne = photo_path; photo_path = chemin;
      } else if (retirerPhoto) { ancienne = photo_path; photo_path = null; }
      const ligne = {
        id, title: r.title, category: r.category, serves: r.serves, prep: r.prep, cook: r.cook,
        ingredients: r.ingredients, steps: r.steps, notes: r.notes, tags: r.tags || [], photo_path, conversions: r.conversions ?? null,
      };
      let { data, error } = await sb.from("recipes").upsert(ligne).select().single();
      // Base pas encore mise à jour (colonne « tags » absente) : on enregistre sans les tags.
      if (error?.code === "PGRST204" && /tags/.test(error.message || "")) {
        const { tags, ...sansTags } = ligne;
        ({ data, error } = await sb.from("recipes").upsert(sansTags).select().single());
      }
      echec(error);
      if (ancienne) sb.storage.from("photos").remove([ancienne]).catch(() => {});
      return data;
    },

    async majConversions(id, conversions) {
      const { error } = await sb.from("recipes").update({ conversions }).eq("id", id);
      echec(error);
    },

    async supprimer(r) {
      const { error } = await sb.from("recipes").delete().eq("id", r.id);
      echec(error);
      if (r.photo_path) sb.storage.from("photos").remove([r.photo_path]).catch(() => {});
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
    ecrire(EXEMPLES);
  }

  const enBlob = (blob) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(blob); });

  return {
    mode: "demo",
    email: "demo@exemple.fr",
    connecte: true,
    editeur: true,
    iaDisponible: false,
    surChangement: () => {},
    async lister() { return [...lire()].sort((a, b) => a.title.localeCompare(b.title, "fr")); },
    async enregistrer(r, { photo = null, retirerPhoto = false } = {}) {
      const liste = lire();
      const id = r.id || crypto.randomUUID?.() || String(Date.now());
      const ligne = { ...r, id, photo_path: photo ? await enBlob(photo) : retirerPhoto ? null : r.photo_path || null, updated_at: new Date().toISOString() };
      const i = liste.findIndex((x) => x.id === id);
      if (i < 0) liste.push({ ...ligne, created_at: ligne.updated_at }); else liste[i] = { ...liste[i], ...ligne };
      ecrire(liste);
      return ligne;
    },
    async majConversions(id, conversions) { const l = lire(); const r = l.find((x) => x.id === id); if (r) { r.conversions = conversions; ecrire(l); } },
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
    tags: ["Végétarien", "Rapide"],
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
    tags: ["Viande", "Poulet", "Pour les fêtes"],
    photo_path: null, conversions: null,
  },
  {
    id: "exemple-3", title: "Soupe de lentilles corail", category: "Soupe", serves: 4, prep: "10 min", cook: "25 min",
    ingredients: ["250 g de lentilles corail", "1 oignon", "2 carottes", "1 l de bouillon de légumes", "20 cl de lait de coco", "1 c. à café de cumin"],
    steps: ["Faire suer l'oignon et les carottes coupés en dés.", "Ajouter les lentilles rincées, le cumin et le bouillon, cuire 20 min.", "Mixer avec le lait de coco, rectifier l'assaisonnement."],
    notes: "", tags: ["Végétarien", "Végan", "Petit budget"], photo_path: null, conversions: null,
  },
];
