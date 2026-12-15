// =====================================================================
//  Third Culture Kitchen — le site
//  Pages : accueil, recette, écrire/modifier, importer, connexion,
//  nouveau mot de passe, sauvegarde. Navigation par « #/… » dans l'adresse.
// =====================================================================
import CONFIG from "../config.js";
import { creerStockage } from "./stockage.js";
import {
  esc, normaliser, lignes, estSousTitre, ajusterLigne, empreinte, conversionsAJour,
  contenuSelon, normaliserRecette, jourLocal, sauvegardeHtml, lireSauvegarde, nettoyerTags, aLeTag,
  contenuPret, cleTraduction, traductionAJour, nettoyerOrigines,
} from "./recettes.js";
import { pageMonde } from "./monde.js";
import { brancherPetitsMots } from "./famille.js";
import { pageLivre } from "./livre.js";
import { pageCuisine, quitterCuisine } from "./cuisine.js";
import { pageCourses, ajouterAuxCourses, estDansListe, majBoutonCourses } from "./courses.js";
import { pageHasard, pageFrigo } from "./decouvrir.js";
import { pageInstaller, enregistrerServiceWorker, estInstallee } from "./appli.js";

const $ = (s, el = document) => el.querySelector(s);
const vue = $("#vue");
const CATS = CONFIG.categories?.length ? CONFIG.categories : ["Plat", "Dessert", "Autre"];
const PETIT_MOT = CONFIG.titrePetitMot || "Le petit mot";
const TAGS = nettoyerTags(CONFIG.tags || [], Infinity);

/** Tous les tags connus : ceux de config.js d'abord, puis ceux écrits sur les recettes. */
function tousLesTags() {
  const autres = nettoyerTags(recettes.flatMap((r) => r.tags || []), Infinity)
    .filter((t) => !TAGS.some((c) => normaliser(c) === normaliser(t)))
    .sort((a, b) => a.localeCompare(b, "fr"));
  return [...TAGS, ...autres];
}

let S = null;                 // stockage (Supabase ou démo)
let recettes = [];
let charge = false, erreurChargement = null;
let recherche = "";
let listeCourante = "", filtreTag = "", filtreCat = "", optionsListe = {};
let rubriqueActive = "";      // catégorie mise en avant dans le menu
let unite = memoire("unite") || "orig";
const portions = {};          // id → nombre de personnes choisi
let brouillon = null;         // recette lue par Claude, en attente de relecture
let brouillonPhoto = null;    // photo trouvée sur la page importée (Blob)
let langue = memoire("langue") || "fr";
const NOMS_PAYS = {};         // MA → Maroc (data/pays.json)
let PAYS = [];
const nomPays = (c) => NOMS_PAYS[c] || c;
const traductionsEnCours = new Set();
const traductionsTentees = new Set();
let modifie = false;          // formulaire en cours non enregistré
let scrollAccueil = 0;
const conversionsEnCours = new Set();
const conversionsTentees = new Set();

/** Unité réellement affichable : les conversions doivent exister pour cette recette. */
const uniteDe = (r, voulue = unite) => (conversionsAJour(r) ? voulue : "orig");
const portionsDe = (r) => portions[r.id] ?? r.serves ?? 0;

/** Ce que les autres fichiers (cuisine, courses…) ont le droit de lire. */
const ctx = {
  get S() { return S; },
  get recettes() { return recettes; },
  CONFIG, vue,
  uniteDe, portionsDe, nomPays,
  langueDe: (r) => (traductionAJour(r) ? langue : "fr"),
  toast: (m) => toast(m), titrePage: (t) => titrePage(t), pasEncoreCharge: () => pasEncoreCharge(),
  carte: (r, extra) => carte(r, extra), pluriel: (t) => pluriel(t), slug: (t) => slug(t),
  tousLesTags: () => tousLesTags(), categoriesUtilisees: () => categoriesUtilisees(),
  get cocotte() { return COCOTTE; },
};

function memoire(cle, valeur) {
  try {
    if (valeur === undefined) return localStorage.getItem("tck-" + cle);
    localStorage.setItem("tck-" + cle, valeur);
  } catch { /* navigation privée */ }
  return null;
}

function toast(message) {
  const t = $("#toast");
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.minuteur);
  toast.minuteur = setTimeout(() => (t.hidden = true), 4500);
}

function messageIA(e) {
  const code = e?.message || "";
  return ({
    demo: "L'import et la conversion des mesures fonctionnent une fois le site en ligne (voir le guide).",
    trop_de_demandes: "Trop de demandes d'un coup, réessaie dans une minute.",
    non_autorise: "Ce compte n'a pas le droit d'utiliser l'import. Vérifie qu'il est bien dans la liste des éditeurs.",
    cle_manquante: "La clé Anthropic n'est pas encore configurée sur Supabase (voir le guide).",
    cle_invalide: "La clé Anthropic n'est plus valide (expirée ou supprimée). Il faut en mettre une nouvelle dans Supabase.",
    reponse_illisible: "Je n'ai pas réussi à lire cette recette. Essaie une photo plus nette ou plus proche.",
    action_inconnue: "Cette fonction n'est pas encore installée : recopie la dernière version de la fonction « claude » dans Supabase (voir le guide).",
    adresse_invalide: "Cette adresse ne ressemble pas à une page web (elle doit commencer par https://).",
    page_inaccessible: "Cette page n'a pas pu être ouverte. Essaie de copier-coller le texte de la recette à la place.",
    page_trop_lourde: "Cette page est trop lourde. Copie-colle plutôt le texte de la recette.",
    rien_a_lire: "Ajoute une photo ou colle un texte.",
    fonction_absente: "La fonction « claude » n'est pas encore installée sur Supabase (étape 2 du guide).",
  })[code] || "Claude n'a pas répondu. Réessaie dans un moment.";
}

// ---------------------------------------------------------------------
// Apparence : couleurs, polices et nom depuis config.js
// ---------------------------------------------------------------------
function appliquerConfig() {
  const st = document.documentElement.style;
  for (const [k, v] of Object.entries(CONFIG.couleurs?.clair || {})) st.setProperty("--c-" + k, v);
  for (const [k, v] of Object.entries(CONFIG.couleurs?.sombre || {})) st.setProperty("--s-" + k, v);
  const { titres = "Fraunces", texte = "Work Sans" } = CONFIG.polices || {};
  st.setProperty("--police-titres", `"${titres}"`);
  st.setProperty("--police-texte", `"${texte}"`);
  const familles = titres === texte
    ? [`family=${titres.trim().replace(/ /g, "+")}:wght@400;500;600;700`]
    : [`family=${titres.trim().replace(/ /g, "+")}:wght@600;700`, `family=${texte.trim().replace(/ /g, "+")}:wght@400;500;600`];
  const lien = document.createElement("link");
  lien.rel = "stylesheet";
  lien.href = `https://fonts.googleapis.com/css2?${familles.join("&")}&display=swap`;
  document.head.append(lien);
  $("#marque").textContent = CONFIG.nom;
  $("#pied-nom").textContent = `© ${new Date().getFullYear()} ${CONFIG.nom}`;
}

function titrePage(t) { document.title = t ? `${t} · ${CONFIG.nom}` : CONFIG.nom; }

function majNavigation() {
  const ed = S?.editeur;
  $("#nav").innerHTML = ed
    ? `<a class="bouton principal" href="#/nouvelle"><span class="ecrire-long">Écrire une recette</span><span class="ecrire-court">+ Recette</span></a>
       <a class="bouton discret-btn importer" href="#/importer">Importer</a>`
    : "";
  const pied = $("#pied-liens");
  const installer = estInstallee() ? "" : `<a href="#/installer">Installer l'appli</a> · `;
  if (S?.mode === "demo") pied.innerHTML = `${installer}<a href="#/sauvegarde">Sauvegarde</a>`;
  else if (S?.connecte) {
    pied.innerHTML = `${installer}${esc(S.email)} · ${ed ? `<a href="#/sauvegarde">Sauvegarde</a> · ` : ""}<a href="#/connexion">Mon compte</a>`;
  } else pied.innerHTML = `${installer}<a href="#/connexion">Connexion</a>`;
}

// ---------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------
const ROUTES = [
  [/^#\/?$/, () => accueil()],
  [/^#\/categorie\/([\w-]+)$/, (sl) => pageCategorie(sl)],
  [/^#\/tag\/([\w-]+)$/, (sl) => pageTag(sl)],
  [/^#\/recette\/([\w-]+)$/, (id) => pageRecette(id)],
  [/^#\/nouvelle$/, () => pageEditeur(null)],
  [/^#\/modifier\/([\w-]+)$/, (id) => pageEditeur(id)],
  [/^#\/importer$/, () => pageImport()],
  [/^#\/cuisine\/([\w-]+)$/, (id) => pageCuisine(ctx, id)],
  [/^#\/courses$/, () => pageCourses(ctx)],
  [/^#\/hasard$/, () => pageHasard(ctx)],
  [/^#\/frigo$/, () => pageFrigo(ctx)],
  [/^#\/installer$/, () => pageInstaller(ctx)],
  [/^#\/livre$/, () => pageLivre(ctx)],
  [/^#\/monde$/, () => { rubriqueActive = "__monde"; pageMonde(ctx); }],
  [/^#\/origine\/([a-z]{2})$/, (c) => pageOrigine(c)],
  [/^#\/connexion$/, () => pageConnexion()],
  [/^#\/mot-de-passe$/, () => pageNouveauMotDePasse()],
  [/^#\/sauvegarde$/, () => pageSauvegarde()],
];

let hashPrecedent = location.hash;
let ignorerProchain = false;

function router({ defiler = true } = {}) {
  const h = location.hash || "#/";
  if (defiler) window.scrollTo(0, 0);
  if (CONFIG.siteprive && !S.connecte && !/^#\/(connexion|mot-de-passe)$/.test(h)) return pageConnexion("Connecte-toi pour voir les recettes.");
  rubriqueActive = "";
  if (!h.startsWith("#/cuisine/")) quitterCuisine();
  const route = ROUTES.find(([motif]) => motif.test(h));
  if (route) route[1](...h.match(route[0]).slice(1));
  else accueil();
  majRubriques();
  majBoutonCourses();
}

window.addEventListener("hashchange", () => {
  if (ignorerProchain) { ignorerProchain = false; return; }
  if (modifie && !confirm("La recette n'est pas enregistrée. Quitter quand même ?")) {
    ignorerProchain = true;
    location.hash = hashPrecedent;
    return;
  }
  if (/^#\/?$/.test(hashPrecedent || "#/")) scrollAccueil = window.scrollY;
  modifie = false;
  hashPrecedent = location.hash;
  router();
});

window.addEventListener("beforeunload", (e) => { if (modifie) { e.preventDefault(); e.returnValue = ""; } });

async function recharger() {
  try {
    recettes = await S.lister();
    charge = true;
    erreurChargement = null;
  } catch (e) {
    console.error(e);
    erreurChargement = e;
  }
}

function pasEncoreCharge() {
  if (erreurChargement) {
    vue.innerHTML = `<section class="bande"><div class="cadre"><p class="erreur">Impossible de charger les recettes pour le moment.</p><button type="button" id="reessayer">Réessayer</button></div></section>`;
    $("#reessayer").onclick = async () => { await recharger(); router(); };
    return true;
  }
  if (!charge) { vue.innerHTML = `<p class="bande etat">Chargement…</p>`; return true; }
  return false;
}

// ---------------------------------------------------------------------
// Accueil
// ---------------------------------------------------------------------
const COCOTTE = `
<svg viewBox="0 0 420 300" role="img" aria-label="Une cocotte qui mijote, une cuillère en bois à côté" class="cocotte">
  <style>
    .cocotte .c1{fill:var(--accent)}
    .cocotte .c2{fill:#8f2210;fill:color-mix(in srgb,var(--accent) 68%,#000)}
    .cocotte .c3{fill:#7d1c0c;fill:color-mix(in srgb,var(--accent) 58%,#000)}
    .cocotte .c4{fill:#e8634a;fill:color-mix(in srgb,var(--accent) 72%,#fff)}
    .cocotte .c5{fill:#d9442a;fill:color-mix(in srgb,var(--accent) 90%,#fff)}
    .cocotte .c6{fill:#a82812;fill:color-mix(in srgb,var(--accent) 80%,#000)}
    .cocotte .reflet{stroke:#f59a85;stroke:color-mix(in srgb,var(--accent) 45%,#fff)}
  </style>
  <ellipse cx="215" cy="270" rx="170" ry="16" fill="#000" opacity=".12"/>
  <path d="M150 70c-14-18 10-30-4-50M210 60c-14-18 10-30-4-50M270 70c-14-18 10-30-4-50" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" opacity=".45"/>
  <rect class="c3" x="62" y="132" width="44" height="22" rx="11"/>
  <rect class="c3" x="324" y="132" width="44" height="22" rx="11"/>
  <path class="c1" d="M92 120h246v92c0 34-28 54-62 54H154c-34 0-62-20-62-54z"/>
  <path class="c2" d="M92 120h246v92c0 34-28 54-62 54h-40c40-8 66-34 66-80v-66z"/>
  <path class="c4" d="M100 132h30v80c0 20 8 34 22 42-30-4-52-22-52-52z"/>
  <ellipse class="c6" cx="215" cy="120" rx="132" ry="22"/>
  <path class="c5" d="M90 114c0-22 56-40 125-40s125 18 125 40c0 10-56 18-125 18S90 124 90 114z"/>
  <path class="reflet" d="M110 108c18-14 58-24 105-24" fill="none" stroke-width="5" stroke-linecap="round"/>
  <rect x="198" y="60" width="34" height="20" rx="8" fill="#2a1d17"/>
  <rect x="204" y="62" width="12" height="6" rx="3" fill="#5a443a"/>
  <g transform="rotate(-28 380 120)">
    <rect x="372" y="40" width="12" height="150" rx="6" fill="#b07a45"/>
    <ellipse cx="378" cy="198" rx="20" ry="30" fill="#c28b52"/>
    <ellipse cx="372" cy="192" rx="7" ry="16" fill="#e0b07c"/>
  </g>
</svg>`;

// ----- Rubriques : catégories et tags -----
const slug = (t) => normaliser(t).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "autre";
const pluriel = (t) => (/[sxz]$/i.test(t) ? t : t + "s");
const nbRecettes = (n) => `${n} recette${n > 1 ? "s" : ""}`;

/** Catégories qui ont au moins une recette, dans l'ordre de config.js. */
function categoriesUtilisees(liste = recettes) {
  const autres = [...new Set(liste.map((r) => r.category))].filter((c) => c && !CATS.includes(c)).sort((a, b) => a.localeCompare(b, "fr"));
  return [...CATS, ...autres].filter((c) => liste.some((r) => r.category === c));
}
const trouverCategorie = (sl) => [...CATS, ...recettes.map((r) => r.category)].find((c) => c && slug(c) === sl);
const trouverTag = (sl) => tousLesTags().find((t) => slug(t) === sl);

/** Barre de rubriques sous le titre du site, sur toutes les pages. */
function majRubriques() {
  const nav = $("#rubriques");
  const cats = charge ? categoriesUtilisees() : [];
  nav.hidden = !cats.length;
  nav.innerHTML = [["", "Toutes"], ...cats.map((c) => [slug(c), pluriel(c)])].map(([sl, nom]) =>
    `<a href="${sl ? `#/categorie/${sl}` : "#/"}"${sl === rubriqueActive && (sl || /^#\/?$/.test(location.hash || "#/")) ? ' aria-current="page"' : ""}>${esc(nom)}</a>`).join("")
    + (charge && recettes.some((r) => (r.origins || []).length)
      ? `<a href="#/monde" class="monde-lien"${rubriqueActive === "__monde" ? ' aria-current="page"' : ""}>Monde</a>` : "");
  const actif = nav.querySelector("[aria-current]");
  if (actif) nav.scrollLeft = actif.offsetLeft - nav.clientWidth / 2 + actif.clientWidth / 2;
}

// ---------------------------------------------------------------------
// Accueil
// ---------------------------------------------------------------------
function accueil() {
  titrePage("");
  const ed = S.editeur;
  vue.innerHTML = `
    <section class="hero bande">
      <div class="cadre">
        <div>
          <h1>${esc(CONFIG.nom)}</h1>
          <p>${esc(CONFIG.accroche || "")}</p>
          <div class="actions" ${ed ? "" : "hidden"}>
            <a class="bouton principal" href="#/nouvelle">Écrire une recette</a>
            <a class="bouton" href="#/importer">Importer une photo ou un texte</a>
          </div>
        </div>
        ${COCOTTE}
      </div>
    </section>
    <section class="bande par-categorie" id="par-categorie" hidden>
      <div class="cadre">
        <h2 class="titre-section">Par catégorie</h2>
        <div class="tuiles" id="tuiles"></div>
      </div>
    </section>
    <section class="bande decouvrir" id="decouvrir" hidden>
      <div class="cadre">
        <h2 class="titre-section">Pour tous les jours</h2>
        <div class="raccourcis">
          <a href="#/hasard"><b>Qu'est-ce qu'on mange ?</b><span>Une idée au hasard, par catégorie ou par tag.</span></a>
          <a href="#/frigo"><b>Avec mon frigo</b><span>Les recettes qui utilisent ce que tu as sous la main.</span></a>
          <a href="#/courses"><b>Liste de courses</b><span>Les ingrédients de plusieurs recettes, additionnés.</span></a>
          <a href="#/monde" id="raccourci-monde" hidden><b>Recettes du monde</b><span>La carte des pays d'où viennent les recettes.</span></a>
          <a href="#/livre"><b>Le livre de recettes</b><span>Tout le carnet mis en page, à imprimer ou à garder en PDF.</span></a>
        </div>
      </div>
    </section>
    ${vueListe({ cle: "accueil", titre: "Toutes les recettes", indication: "Chercher une recette, un ingrédient, un tag…" })}`;
  remplirTuiles();
  brancherListe({});
  if (scrollAccueil) { window.scrollTo(0, scrollAccueil); scrollAccueil = 0; }
}

function remplirTuiles() {
  const section = $("#par-categorie");
  if (!section) return;
  const cats = charge ? categoriesUtilisees() : [];
  section.hidden = cats.length < 2;
  $("#decouvrir").hidden = !recettes.length;
  $("#raccourci-monde").hidden = !recettes.some((r) => (r.origins || []).length);
  $("#tuiles").innerHTML = cats.map((c) => {
    const liste = recettes.filter((r) => r.category === c);
    const url = S.urlPhoto(liste.find((r) => r.photo_path)?.photo_path);
    return `<a class="tuile" href="#/categorie/${slug(c)}">
      ${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ""}
      <span class="nom">${esc(pluriel(c))}</span><span class="nb">${nbRecettes(liste.length)}</span>
    </a>`;
  }).join("");
}

// ---------------------------------------------------------------------
// Page d'une catégorie (« Plats ») et page d'un tag (« Végétarien »)
// ---------------------------------------------------------------------
function enteteRubrique(nom, sousTitre) {
  return `<section class="entete-rubrique bande"><div class="cadre">
    <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">${esc(nom)}</span></nav>
    <h1>${esc(nom)}</h1>${sousTitre ? `<p>${esc(sousTitre)}</p>` : ""}
  </div></section>`;
}

function introuvable(quoi) {
  vue.innerHTML = `<section class="bande"><div class="cadre"><h1>${esc(quoi)} introuvable</h1><p>Cette page n'existe pas ou plus.</p><a class="bouton" href="#/">Toutes les recettes</a></div></section>`;
}

function pageCategorie(sl) {
  if (pasEncoreCharge()) return;
  const c = trouverCategorie(sl);
  if (!c) return introuvable("Catégorie");
  rubriqueActive = slug(c);
  titrePage(pluriel(c));
  vue.innerHTML = enteteRubrique(pluriel(c), "") +
    vueListe({ cle: "cat:" + c, indication: `Chercher dans les ${pluriel(c).toLowerCase()}…` });
  brancherListe({ categorieFixe: c });
}

function pageTag(sl) {
  if (pasEncoreCharge()) return;
  const t = trouverTag(sl);
  if (!t) return introuvable("Tag");
  titrePage(t);
  vue.innerHTML = enteteRubrique(t, "Toutes les recettes avec ce tag, toutes catégories confondues.") +
    vueListe({ cle: "tag:" + t, indication: `Chercher parmi « ${t} »…` });
  brancherListe({ tagFixe: t });
}

function pageOrigine(code) {
  if (pasEncoreCharge()) return;
  const c = code.toUpperCase();
  rubriqueActive = "__monde";
  titrePage(nomPays(c));
  vue.innerHTML = `<section class="entete-rubrique bande"><div class="cadre">
      <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><a href="#/monde">Monde</a><span aria-hidden="true">›</span><span aria-current="page">${esc(nomPays(c))}</span></nav>
      <h1>${esc(nomPays(c))}</h1><p>Les recettes de la famille qui viennent de là-bas.</p>
    </div></section>` + vueListe({ cle: "pays:" + c, indication: `Chercher parmi les recettes de ce pays…` });
  brancherListe({ origineFixe: c });
}

// ---------------------------------------------------------------------
// Liste de recettes (accueil, catégorie, tag) : recherche + filtres + cartes
// ---------------------------------------------------------------------
function vueListe({ cle, titre = "", indication }) {
  if (cle !== listeCourante) { listeCourante = cle; recherche = ""; filtreTag = ""; filtreCat = ""; }
  return `
    <section class="outils bande">
      <div class="cadre">
        ${titre ? `<h2 class="titre-section">${esc(titre)}</h2>` : ""}
        <input id="recherche" type="search" placeholder="${esc(indication)}" aria-label="Chercher" value="${esc(recherche)}">
        <span class="compte" id="compte"></span>
        <div class="puces" id="filtre-cats" role="group" aria-label="Filtrer par catégorie" hidden></div>
        <div class="puces puces-tags" id="filtre-tags" role="group" aria-label="Filtrer par tag" hidden></div>
      </div>
    </section>
    <section class="bande">
      <div class="cadre" id="liste"></div>
    </section>`;
}

function brancherListe(options) {
  optionsListe = options;
  $("#recherche").addEventListener("input", (e) => { recherche = e.target.value; remplirListe(); });
  $("#filtre-tags").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { filtreTag = normaliser(filtreTag) === normaliser(b.dataset.t) ? "" : b.dataset.t; remplirListe(); }
  });
  $("#filtre-cats").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { filtreCat = filtreCat === b.dataset.c ? "" : b.dataset.c; remplirListe(); }
  });
  remplirListe();
}

function remplirListe() {
  const liste = $("#liste");
  if (!liste) return;
  if (erreurChargement || !charge) {
    liste.innerHTML = erreurChargement
      ? `<p class="erreur">Impossible de charger les recettes pour le moment.</p><button type="button" id="reessayer">Réessayer</button>`
      : `<p class="etat">Chargement des recettes…</p>`;
    $("#reessayer")?.addEventListener("click", async () => { await recharger(); router({ defiler: false }); });
    return;
  }
  const { categorieFixe = "", tagFixe = "", origineFixe = "" } = optionsListe;
  const base = recettes.filter((r) => (!categorieFixe || r.category === categorieFixe) && (!tagFixe || aLeTag(r, tagFixe))
    && (!origineFixe || (r.origins || []).includes(origineFixe)));

  // Filtres secondaires : les tags présents dans la rubrique, ou les catégories sur une page de tag
  const tagsPresents = tagFixe ? [] : tousLesTags().filter((t) => base.some((r) => aLeTag(r, t)));
  if (filtreTag && !tagsPresents.some((t) => normaliser(t) === normaliser(filtreTag))) filtreTag = "";
  $("#filtre-tags").innerHTML = tagsPresents.map((t) =>
    `<button type="button" data-t="${esc(t)}" aria-pressed="${normaliser(t) === normaliser(filtreTag)}">${esc(t)}</button>`).join("");
  $("#filtre-tags").hidden = !tagsPresents.length;
  const catsPresentes = tagFixe || origineFixe ? categoriesUtilisees(base) : [];
  if (filtreCat && !catsPresentes.includes(filtreCat)) filtreCat = "";
  $("#filtre-cats").innerHTML = catsPresentes.map((c) =>
    `<button type="button" data-c="${esc(c)}" aria-pressed="${c === filtreCat}">${esc(pluriel(c))}</button>`).join("");
  $("#filtre-cats").hidden = catsPresentes.length < 2;

  if (!recettes.length) {
    $("#compte").textContent = "";
    liste.innerHTML = `
      <div class="vide">
        <h2>Le carnet est encore vide</h2>
        <p>${S.editeur
          ? "Commence par la recette que tout le monde réclame. Tu peux l'écrire, ou prendre en photo la fiche du carnet et la laisser se remplir toute seule."
          : "Les premières recettes arrivent bientôt."}</p>
        ${S.editeur ? `<a class="bouton principal" href="#/nouvelle">Écrire la première recette</a>` : ""}
      </div>`;
    return;
  }

  const q = normaliser(recherche.trim());
  const visibles = base
    .filter((r) => !filtreTag || aLeTag(r, filtreTag))
    .filter((r) => !filtreCat || r.category === filtreCat)
    .filter((r) => !q || normaliser([r.title, ...(r.ingredients || []), ...(r.tags || []), ...(r.origins || []).map(nomPays), r.notes].join(" ")).includes(q))
    .sort((a, b) => a.title.localeCompare(b.title, "fr"));
  $("#compte").textContent = nbRecettes(visibles.length);
  liste.innerHTML = visibles.length
    ? `<div class="grille">${visibles.map(carte).join("")}</div>`
    : `<p>Aucune recette ne correspond${recherche.trim() ? ` à « ${esc(recherche)} »` : " à ces filtres"}.</p>`;
}

function carte(r, extra = "") {
  const url = S.urlPhoto(r.photo_path);
  const temps = r.prep && r.cook ? `${r.prep} + ${r.cook}` : r.prep || r.cook;
  const meta = [r.category, temps].filter(Boolean).join(" · ");
  return `<a class="carte" href="#/recette/${esc(r.id)}">
    <div class="vignette">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : `<span>${esc((r.title || "?").charAt(0).toUpperCase())}</span>`}</div>
    <div class="txt"><h3>${esc(r.title)}</h3><small>${esc(meta)}</small>${(r.tags || []).length
      ? `<div class="mini-tags">${r.tags.slice(0, 3).map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}${extra}</div>
  </a>`;
}

// ---------------------------------------------------------------------
// Page d'une recette
// ---------------------------------------------------------------------
function pageRecette(id) {
  if (pasEncoreCharge()) return;
  const r = recettes.find((x) => x.id === id);
  if (!r) {
    titrePage("Recette introuvable");
    vue.innerHTML = `<section class="bande"><div class="cadre"><h1>Recette introuvable</h1><p>Elle a peut-être été supprimée.</p><a class="bouton" href="#/">Toutes les recettes</a></div></section>`;
    return;
  }
  titrePage(r.title);
  if (r.category) rubriqueActive = slug(r.category);

  const aJour = conversionsAJour(r);
  const uniteAffichee = aJour ? unite : "orig";
  const base = r.serves || 0;
  const n = portions[r.id] ?? base;
  const langueAffichee = traductionAJour(r) ? langue : "fr";
  const en = langueAffichee === "en";
  const aff = contenuPret(r, { unite: uniteAffichee, personnes: n, langue: langueAffichee });
  const { ingredients, steps } = aff;
  const url = S.urlPhoto(r.photo_path);
  const meta = [r.category, r.prep && `Préparation ${r.prep}`, r.cook && `Cuisson ${r.cook}`].filter(Boolean);

  let blocUnites = "";
  if (aJour) {
    blocUnites = `<div class="unites" id="unites" role="group" aria-label="Mesures"><span>Mesures</span>
      ${[["orig", "Telles qu'écrites"], ["metric", "Françaises (g, ml, °C)"], ["us", "Américaines (cups, °F)"]]
        .map(([u, l]) => `<button type="button" data-u="${u}" aria-pressed="${u === uniteAffichee}">${l}</button>`).join("")}
    </div>`;
  } else if (S.editeur && S.iaDisponible && (r.ingredients?.length || r.steps?.length)) {
    blocUnites = conversionsEnCours.has(r.id)
      ? `<div class="unites"><em>Préparation des mesures françaises et américaines…</em></div>`
      : `<div class="unites"><button type="button" id="convertir">Préparer les mesures françaises et américaines</button></div>`;
  }

  let blocLangue = "";
  if (traductionAJour(r)) {
    blocLangue = `<div class="unites" id="langues" role="group" aria-label="Langue"><span>Langue</span>
      ${[["fr", "Français"], ["en", "English"]].map(([l, nom]) => `<button type="button" data-l="${l}" aria-pressed="${l === langueAffichee}">${nom}</button>`).join("")}
    </div>`;
  } else if (traductionsEnCours.has(r.id)) {
    blocLangue = `<div class="unites"><em>Préparation de la version anglaise…</em></div>`;
  }
  const pastilles = [
    ...(r.origins || []).map((c) => `<a class="tag origine" href="#/origine/${c.toLowerCase()}" title="Recettes : ${esc(nomPays(c))}">${esc(nomPays(c))}</a>`),
    ...(r.tags || []).map((t) => `<a class="tag" href="#/tag/${slug(t)}" title="Voir toutes les recettes « ${esc(t)} »">${esc(t)}</a>`),
  ];
  const galerie = (r.photos || []).map((p) => S.urlPhoto(p)).filter(Boolean);

  vue.innerHTML = `
    <article class="recette bande"${en ? ' lang="en"' : ""}>
      <div class="cadre">
        <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span>${r.category
          ? `<a href="#/categorie/${slug(r.category)}">${esc(pluriel(r.category))}</a><span aria-hidden="true">›</span>` : ""}<span aria-current="page">${esc(r.title)}</span></nav>
        ${url ? `<div class="photo-plat"><img src="${esc(url)}" alt="${esc(r.title)}"></div>` : ""}
        <h1>${esc(aff.title)}</h1>
        <div class="meta">${meta.map((m) => `<span>${esc(m)}</span>`).join("")}</div>
        ${pastilles.length ? `<div class="tags-recette" id="tags-recette">${pastilles.join("")}</div>` : ""}
        ${blocUnites}
        ${blocLangue}
        <div class="actions-haut">
          ${steps.length ? `<a class="bouton principal" href="#/cuisine/${esc(r.id)}">Mode cuisine</a>` : ""}
          ${ingredients.length ? `<button type="button" id="courses">${estDansListe(r.id) ? "✓ Dans la liste de courses" : "Ajouter aux courses"}</button>` : ""}
        </div>
        <div class="colonnes">
          <section>
            <h2>${en ? "Ingredients" : "Ingrédients"}</h2>
            ${base ? `<div class="portions">
              <button type="button" id="moins" aria-label="Une personne de moins">−</button>
              <b>${n} ${en ? "servings" : "pers."}</b>
              <button type="button" id="plus" aria-label="Une personne de plus">+</button>
            </div>` : ""}
            <ul class="ingredients">${ingredients.map((l) => estSousTitre(l)
              ? `<li class="sous">${esc(l.replace(/:\s*$/, ""))}</li>`
              : `<li>${esc(l)}</li>`).join("") || "<li>—</li>"}</ul>
          </section>
          <section>
            <h2>${en ? "Method" : "Préparation"}</h2>
            <ol class="etapes">${steps.map((s) => `<li><span>${esc(s)}</span></li>`).join("")}</ol>
          </section>
        </div>
        ${aff.notes ? `<div class="mot"><h3>${en ? "A little note" : esc(PETIT_MOT)}</h3><p>${esc(aff.notes)}</p></div>` : ""}
        ${galerie.length ? `<section class="galerie">
          <h2>${en ? "Photos" : "En images"}</h2>
          <div class="defile">${galerie.map((u, k) => `<button type="button" data-g="${k}" aria-label="Agrandir la photo ${k + 1}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join("")}</div>
          <dialog id="visionneuse"><img id="v-img" alt=""><form method="dialog"><button class="principal">Fermer</button></form></dialog>
        </section>` : ""}
        <section class="petits-mots" id="petits-mots" hidden></section>
        <div class="actions-recette">
          <button type="button" id="imprimer">Imprimer</button>
          <button type="button" id="copier">Copier le lien</button>
          ${S.editeur ? `<a class="bouton" href="#/modifier/${esc(r.id)}">Modifier</a>
          <button type="button" class="danger" id="supprimer">Supprimer</button>` : ""}
        </div>
      </div>
    </article>`;

  $("#unites")?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    unite = b.dataset.u;
    memoire("unite", unite);
    pageRecette(id);
  });
  $("#convertir")?.addEventListener("click", () => preparerConversions(r));
  $("#langues")?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    langue = b.dataset.l;
    memoire("langue", langue);
    pageRecette(id);
  });
  vue.querySelector(".galerie .defile")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-g]");
    if (!b) return;
    $("#v-img").src = galerie[Number(b.dataset.g)];
    $("#visionneuse").showModal();
  });
  $("#visionneuse")?.addEventListener("click", (e) => { if (e.target.id === "visionneuse") e.target.close(); });
  brancherPetitsMots(ctx, r);
  $("#courses")?.addEventListener("click", (e) => {
    const nb = ajouterAuxCourses(r, n, uniteAffichee);
    e.currentTarget.textContent = "✓ Dans la liste de courses";
    majBoutonCourses();
    toast(`Ajoutée à la liste de courses (${nb} recette${nb > 1 ? "s" : ""}).`);
  });
  $("#moins")?.addEventListener("click", () => { if (n > 1) { portions[id] = n - 1; pageRecette(id); } });
  $("#plus")?.addEventListener("click", () => { portions[id] = n + 1; pageRecette(id); });
  $("#imprimer").addEventListener("click", () => window.print());
  $("#copier").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Lien copié."); }
    catch { toast(location.href); }
  });
  $("#supprimer")?.addEventListener("click", async () => {
    if (!confirm(`Supprimer « ${r.title} » pour de bon ?`)) return;
    try {
      await S.supprimer(r);
      recettes = recettes.filter((x) => x.id !== r.id);
      location.hash = "#/";
      toast("Recette supprimée.");
    } catch (e) { console.error(e); toast("Suppression impossible. Es-tu bien connectée ?"); }
  });

  // Les éditeurs préparent automatiquement les conversions manquantes (une fois par visite),
  // puis la version anglaise (qui traduit aussi les mesures converties).
  if (!aJour && S.editeur && S.iaDisponible && !conversionsTentees.has(r.id)) preparerConversions(r);
  else if (!traductionAJour(r) && S.editeur && S.iaDisponible && !conversionsEnCours.has(r.id) && !traductionsTentees.has(r.id)) preparerTraduction(r);
}

async function preparerTraduction(r) {
  if (traductionsEnCours.has(r.id) || !r.title) return;
  traductionsTentees.add(r.id);
  traductionsEnCours.add(r.id);
  rafraichirRecette(r.id);
  try {
    const conv = conversionsAJour(r) ? r.conversions : null;
    const en = await S.ia("translate", {
      title: r.title, notes: r.notes || "",
      orig: { ingredients: r.ingredients || [], steps: r.steps || [] },
      metric: conv?.metric || null, us: conv?.us || null,
    });
    const actuelle = recettes.find((x) => x.id === r.id);
    const cle = cleTraduction(r);
    if (!actuelle || cleTraduction(actuelle) !== cle) return; // modifiée entre-temps
    const translations = { ...(actuelle.translations || {}), en: { ...en, key: cle } };
    if (await S.majChamps(r.id, { translations })) actuelle.translations = translations;
  } catch (e) {
    console.error(e);
    // Fonction « claude » pas encore mise à jour : on attend en silence.
    if (!["demo", "action_inconnue"].includes(e?.message)) toast("La version anglaise n'a pas pu être préparée : " + messageIA(e));
  } finally {
    traductionsEnCours.delete(r.id);
    rafraichirRecette(r.id);
  }
}

async function preparerConversions(r) {
  if (!S.iaDisponible || !S.editeur || conversionsEnCours.has(r.id)) return;
  if (!(r.ingredients?.length || r.steps?.length)) return;
  conversionsTentees.add(r.id);
  conversionsEnCours.add(r.id);
  rafraichirRecette(r.id);
  try {
    const contenu = { ingredients: r.ingredients || [], steps: r.steps || [] };
    const [metric, us] = await Promise.all([
      S.ia("convert", { ...contenu, target: "metric" }),
      S.ia("convert", { ...contenu, target: "us" }),
    ]);
    const conversions = { key: empreinte(r), metric, us };
    const actuelle = recettes.find((x) => x.id === r.id);
    if (!actuelle || empreinte(actuelle) !== conversions.key) return; // modifiée entre-temps
    await S.majConversions(r.id, conversions);
    actuelle.conversions = conversions;
  } catch (e) {
    console.error(e);
    toast(messageIA(e));
  } finally {
    conversionsEnCours.delete(r.id);
    rafraichirRecette(r.id);
  }
}

function rafraichirRecette(id) {
  if (location.hash === "#/recette/" + id) pageRecette(id);
}

// ---------------------------------------------------------------------
// Photos : réduites en JPEG avant l'envoi
// ---------------------------------------------------------------------
async function versJpeg(fichier, cote = 1600) {
  let source;
  try { source = await createImageBitmap(fichier); }
  catch {
    source = await new Promise((ok, ko) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => ko(new Error("Format de photo non reconnu."));
      img.src = URL.createObjectURL(fichier);
    });
  }
  const l = source.width || source.naturalWidth, h = source.height || source.naturalHeight;
  const k = Math.min(1, cote / Math.max(l, h));
  const c = document.createElement("canvas");
  c.width = Math.round(l * k);
  c.height = Math.round(h * k);
  c.getContext("2d").drawImage(source, 0, 0, c.width, c.height);
  return new Promise((ok, ko) => c.toBlob((b) => (b ? ok(b) : ko(new Error("Photo illisible."))), "image/jpeg", 0.85));
}

const enDataUrl = (blob) => new Promise((ok, ko) => {
  const f = new FileReader();
  f.onload = () => ok(String(f.result));
  f.onerror = () => ko(f.error);
  f.readAsDataURL(blob);
});

// ---------------------------------------------------------------------
// Écrire / modifier une recette
// ---------------------------------------------------------------------
function pageEditeur(id) {
  if (!S.editeur) return pageConnexion("Connecte-toi pour écrire une recette.");
  if (id && pasEncoreCharge()) return;
  const existante = id ? recettes.find((x) => x.id === id) : null;
  if (id && !existante) return pageRecette(id);
  const r = existante || brouillon || {};
  const depuisImport = !existante && !!brouillon;
  const photoImportee = depuisImport ? brouillonPhoto : null;
  brouillon = null;
  brouillonPhoto = null;
  titrePage(existante ? "Modifier" : "Nouvelle recette");

  let photo = photoImportee, retirerPhoto = false;
  const urlPhoto = photo ? URL.createObjectURL(photo) : S.urlPhoto(r.photo_path);
  let origines = nettoyerOrigines(r.origins);
  let galerieGardee = [...(r.photos || [])];
  const galerieRetiree = [], galerieAjout = [];
  const cat = CATS.includes(r.category) ? r.category : CATS.includes("Plat") ? "Plat" : CATS[0];

  vue.innerHTML = `
    <section class="formulaire bande">
      <div class="cadre">
        <a class="lien" href="${existante ? `#/recette/${esc(r.id)}` : "#/"}">← Retour</a>
        <h1>${existante ? "Modifier la recette" : "Nouvelle recette"}</h1>
        ${depuisImport ? `<p class="aide">Recette lue automatiquement : relis-la, corrige si besoin, puis enregistre.</p>` : ""}
        <form id="form" novalidate>
          <label for="f-titre">Nom de la recette</label>
          <input type="text" id="f-titre" required value="${esc(r.title || "")}" placeholder="Le gratin dauphinois de Mamie">
          <div class="rangee">
            <div><label for="f-cat">Catégorie</label>
              <select id="f-cat">${CATS.map((c) => `<option${c === cat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
            <div><label for="f-pers">Pour (pers.)</label><input type="number" id="f-pers" min="0" inputmode="numeric" value="${r.serves || ""}" placeholder="4"></div>
            <div><label for="f-prep">Préparation</label><input type="text" id="f-prep" value="${esc(r.prep || "")}" placeholder="20 min"></div>
            <div><label for="f-cuisson">Cuisson</label><input type="text" id="f-cuisson" value="${esc(r.cook || "")}" placeholder="1 h"></div>
          </div>
          <label id="l-tags">Tags <small>— touche pour cocher ou décocher ; tu peux aussi en écrire un nouveau</small></label>
          <div class="choix-tags" id="choix-tags" role="group" aria-labelledby="l-tags"></div>
          <div class="ajout-tag">
            <input type="text" id="f-tag" placeholder="Nouveau tag, ex. Couscous" aria-label="Nouveau tag" enterkeyhint="done">
            <button type="button" class="discret-btn" id="ajouter-tag">Ajouter</button>
          </div>
          <label for="f-pays">Pays d'origine <small>— facultatif, pour la carte « Recettes du monde »</small></label>
          <div class="choix-tags" id="origines"></div>
          <div class="ajout-tag">
            <input type="text" id="f-pays" list="liste-pays" placeholder="Ex. Maroc" aria-label="Ajouter un pays d'origine" autocomplete="off">
            <button type="button" class="discret-btn" id="ajouter-pays">Ajouter</button>
          </div>
          <datalist id="liste-pays">${PAYS.map((x) => `<option value="${esc(x.n)}"></option>`).join("")}</datalist>
          <label for="f-ingr">Ingrédients <small>— un par ligne, avec les mesures que tu veux (g, cups…) ; une ligne qui finit par « : » fait un sous-titre</small></label>
          <textarea id="f-ingr" rows="8" placeholder="Pour la pâte :&#10;250 g de farine&#10;1 cup de lait&#10;2 œufs">${esc((r.ingredients || []).join("\n"))}</textarea>
          <label for="f-etapes">Étapes <small>— une par ligne</small></label>
          <textarea id="f-etapes" rows="8" placeholder="Préchauffer le four à 180 °C.&#10;Mélanger la farine et les œufs.">${esc((r.steps || []).join("\n"))}</textarea>
          <label for="f-mot">${esc(PETIT_MOT)} <small>— astuces, souvenirs, d'où vient la recette</small></label>
          <textarea id="f-mot" rows="3">${esc(r.notes || "")}</textarea>
          <label for="f-photo">Photo du plat <small>— facultatif</small></label>
          <input type="file" id="f-photo" accept="image/*">
          <div class="apercu" id="apercu">
            ${urlPhoto ? `<img src="${esc(urlPhoto)}" alt=""><button type="button" class="discret-btn" id="retirer">Retirer la photo</button>` : ""}
          </div>
          <label for="f-galerie">Autres photos <small>— étapes, présentation, souvenirs (plusieurs possibles)</small></label>
          <input type="file" id="f-galerie" accept="image/*" multiple>
          <div class="apercu galerie-edition" id="galerie"></div>
          <p class="erreur" id="erreur" hidden></p>
          <div class="pied-form">
            <a class="bouton discret-btn" href="${existante ? `#/recette/${esc(r.id)}` : "#/"}">Annuler</a>
            <button class="principal" type="submit" id="enregistrer">Enregistrer</button>
          </div>
        </form>
      </div>
    </section>`;

  modifie = depuisImport;
  const form = $("#form");

  // Pays d'origine
  const dessinerOrigines = () => {
    $("#origines").innerHTML = origines.map((c) =>
      `<button type="button" aria-pressed="true" data-c="${c}" aria-label="Retirer ${esc(nomPays(c))}">${esc(nomPays(c))} ✕</button>`).join("")
      || `<span class="discret">Aucun pour l'instant.</span>`;
  };
  const ajouterPays = (silencieux = false) => {
    const v = normaliser($("#f-pays").value.trim());
    if (!v) return;
    const trouve = PAYS.find((x) => normaliser(x.n) === v) || PAYS.filter((x) => normaliser(x.n).startsWith(v)).at(0)
      || (/^[a-z]{2}$/.test(v) && PAYS.find((x) => x.c === v.toUpperCase()));
    if (!trouve) { if (silencieux !== true) toast("Pays introuvable : choisis-le dans la liste."); return; }
    origines = nettoyerOrigines([...origines, trouve.c]);
    $("#f-pays").value = "";
    modifie = true;
    dessinerOrigines();
  };
  dessinerOrigines();
  $("#ajouter-pays").addEventListener("click", () => ajouterPays());
  $("#f-pays").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ajouterPays(); } });
  $("#f-pays").addEventListener("change", () => ajouterPays(true));
  $("#origines").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-c]");
    if (b) { origines = origines.filter((c) => c !== b.dataset.c); modifie = true; dessinerOrigines(); }
  });

  // Galerie
  const dessinerGalerie = () => {
    $("#galerie").innerHTML = [
      ...galerieGardee.map((p) => `<figure><img src="${esc(S.urlPhoto(p))}" alt=""><button type="button" class="discret-btn" data-retirer-g="${esc(p)}">Retirer</button></figure>`),
      ...galerieAjout.map((b, k) => `<figure><img src="${URL.createObjectURL(b)}" alt=""><button type="button" class="discret-btn" data-retirer-n="${k}">Retirer</button></figure>`),
    ].join("");
  };
  dessinerGalerie();
  $("#f-galerie").addEventListener("change", async (e) => {
    try {
      for (const f of [...e.target.files].slice(0, 12)) galerieAjout.push(await versJpeg(f));
      modifie = true;
      dessinerGalerie();
    } catch (err) { toast(err.message); }
    e.target.value = "";
  });
  $("#galerie").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.retirerG) { galerieGardee = galerieGardee.filter((p) => p !== b.dataset.retirerG); galerieRetiree.push(b.dataset.retirerG); }
    else galerieAjout.splice(Number(b.dataset.retirerN), 1);
    modifie = true;
    dessinerGalerie();
  });

  // Tags : ceux de config.js et ceux déjà utilisés, plus ceux de la recette
  let tagsCoches = nettoyerTags(r.tags || []);
  let proposes = nettoyerTags([...tousLesTags(), ...tagsCoches], Infinity);
  const dessinerTags = () => {
    $("#choix-tags").innerHTML = proposes.map((t) =>
      `<button type="button" data-t="${esc(t)}" aria-pressed="${tagsCoches.some((c) => normaliser(c) === normaliser(t))}">${esc(t)}</button>`).join("");
  };
  dessinerTags();
  $("#choix-tags").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const t = b.dataset.t;
    tagsCoches = tagsCoches.some((c) => normaliser(c) === normaliser(t))
      ? tagsCoches.filter((c) => normaliser(c) !== normaliser(t))
      : nettoyerTags([...tagsCoches, t]);
    modifie = true;
    dessinerTags();
  });
  const ajouterTag = () => {
    const nouveaux = nettoyerTags($("#f-tag").value.split(","));
    if (!nouveaux.length) return;
    tagsCoches = nettoyerTags([...tagsCoches, ...nouveaux]);
    proposes = nettoyerTags([...proposes, ...nouveaux], Infinity);
    $("#f-tag").value = "";
    modifie = true;
    dessinerTags();
  };
  $("#ajouter-tag").addEventListener("click", ajouterTag);
  $("#f-tag").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ajouterTag(); } });
  form.addEventListener("input", () => { modifie = true; });
  $("#retirer")?.addEventListener("click", () => {
    retirerPhoto = true; photo = null; modifie = true;
    $("#apercu").innerHTML = "";
  });
  $("#f-photo").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      photo = await versJpeg(f);
      retirerPhoto = false;
      $("#apercu").innerHTML = `<img src="${URL.createObjectURL(photo)}" alt="">`;
    } catch (err) { toast(err.message); e.target.value = ""; }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erreur = $("#erreur");
    const titre = $("#f-titre").value.trim();
    if (!titre) { erreur.textContent = "Il manque le nom de la recette."; erreur.hidden = false; $("#f-titre").focus(); return; }
    erreur.hidden = true;
    const nouvelle = {
      id: existante?.id,
      title: titre,
      category: $("#f-cat").value,
      serves: Math.max(0, parseInt($("#f-pers").value) || 0),
      prep: $("#f-prep").value.trim(),
      cook: $("#f-cuisson").value.trim(),
      ingredients: lignes($("#f-ingr").value),
      steps: lignes($("#f-etapes").value),
      notes: $("#f-mot").value.trim(),
      tags: nettoyerTags([...tagsCoches, ...$("#f-tag").value.split(",")]),
      origins: origines,
      photos: galerieGardee,
      photo_path: existante?.photo_path || null,
      translations: existante?.translations || null,
    };
    // On garde les conversions si les ingrédients et les étapes n'ont pas bougé.
    nouvelle.conversions = existante?.conversions?.key === empreinte(nouvelle) ? existante.conversions : null;

    const bouton = $("#enregistrer");
    bouton.disabled = true;
    bouton.textContent = "Enregistrement…";
    try {
      const enregistree = await S.enregistrer(nouvelle, { photo, retirerPhoto, photosAjout: galerieAjout, photosRetirees: galerieRetiree });
      const i = recettes.findIndex((x) => x.id === enregistree.id);
      if (i < 0) recettes.push(enregistree); else recettes[i] = enregistree;
      modifie = false;
      conversionsTentees.delete(enregistree.id);
      traductionsTentees.delete(enregistree.id);
      toast("Recette enregistrée.");
      location.hash = "#/recette/" + enregistree.id;
    } catch (err) {
      console.error(err);
      erreur.textContent = "L'enregistrement n'a pas marché. Vérifie ta connexion internet, puis réessaie.";
      erreur.hidden = false;
    } finally {
      bouton.disabled = false;
      bouton.textContent = "Enregistrer";
    }
  });
}

// ---------------------------------------------------------------------
// Importer une recette depuis des photos ou un texte
// ---------------------------------------------------------------------
function pageImport() {
  if (!S.editeur) return pageConnexion("Connecte-toi pour importer une recette.");
  titrePage("Importer");
  let fichiers = [];

  vue.innerHTML = `
    <section class="formulaire bande">
      <div class="cadre">
        <a class="lien" href="#/">← Retour</a>
        <h1>Importer une recette</h1>
        <p class="aide">Prends en photo une fiche, une page du carnet ou d'un livre, donne l'adresse d'une recette trouvée sur internet, ou colle son texte. Tout se remplit automatiquement, puis tu relis avant d'enregistrer. Les mesures sont gardées telles qu'écrites.</p>
        ${S.iaDisponible ? "" : `<p class="erreur">En mode démo, l'import n'est pas disponible : il fonctionnera une fois le site en ligne.</p>`}
        <form id="form-import">
          <div class="depot" id="depot">
            <p style="margin:0 0 10px">Photos de la recette (4 maximum)</p>
            <input type="file" id="i-photos" accept="image/*" multiple aria-label="Photos de la recette">
            <div class="apercu miniatures" id="miniatures"></div>
          </div>
          <label for="i-lien">ou adresse d'une page de recette</label>
          <input type="text" id="i-lien" inputmode="url" placeholder="https://… (site de cuisine, blog)" autocomplete="off">
          <label for="i-texte">ou texte collé</label>
          <textarea id="i-texte" rows="7" placeholder="Colle ici une recette copiée d'un mail, d'un message ou d'un site…"></textarea>
          <p class="attente" id="attente" hidden>Lecture de la recette… (10 à 30 secondes)</p>
          <div class="pied-form">
            <a class="bouton discret-btn" href="#/">Annuler</a>
            <button class="principal" type="submit" id="lire">Lire la recette</button>
          </div>
        </form>
      </div>
    </section>`;

  async function prendre(liste) {
    const images = [...liste].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, 4);
    try {
      fichiers = await Promise.all(images.map((f) => versJpeg(f, 1568)));
      $("#miniatures").innerHTML = fichiers.map((b) => `<img src="${URL.createObjectURL(b)}" alt="">`).join("");
    } catch (e) { toast(e.message); }
  }
  $("#i-photos").addEventListener("change", (e) => prendre(e.target.files));
  const depot = $("#depot");
  depot.addEventListener("dragover", (e) => { e.preventDefault(); depot.classList.add("survol"); });
  depot.addEventListener("dragleave", () => depot.classList.remove("survol"));
  depot.addEventListener("drop", (e) => { e.preventDefault(); depot.classList.remove("survol"); prendre(e.dataTransfer.files); });

  $("#form-import").addEventListener("submit", async (e) => {
    e.preventDefault();
    const texte = $("#i-texte").value.trim();
    const lien = $("#i-lien").value.trim();
    if (!texte && !fichiers.length && !lien) { toast("Ajoute une photo, une adresse ou un texte."); return; }
    const bouton = $("#lire");
    bouton.disabled = true;
    $("#attente").hidden = false;
    try {
      let lue;
      if (lien && !texte && !fichiers.length) {
        lue = await S.ia("url", { url: lien, categories: CATS, tags: tousLesTags() });
        if (lue.photo?.data) {
          try { brouillonPhoto = await versJpeg(await (await fetch(`data:${lue.photo.media_type};base64,${lue.photo.data}`)).blob()); }
          catch { brouillonPhoto = null; }
        }
        if (lue.source) lue.notes = [lue.notes, `Source : ${lue.source}`].filter(Boolean).join("\n");
      } else {
        const images = await Promise.all(fichiers.map(async (b) => ({ media_type: "image/jpeg", data: (await enDataUrl(b)).split(",")[1] })));
        lue = await S.ia("import", { text: [lien && `Page d'origine : ${lien}`, texte].filter(Boolean).join("\n\n"), images, categories: CATS, tags: tousLesTags() });
      }
      brouillon = normaliserRecette(lue, CATS);
      location.hash = "#/nouvelle";
    } catch (err) {
      console.error(err);
      toast(messageIA(err));
    } finally {
      bouton.disabled = false;
      $("#attente").hidden = true;
    }
  });
}

// ---------------------------------------------------------------------
// Connexion / compte
// ---------------------------------------------------------------------
function pageConnexion(message = "") {
  titrePage("Connexion");
  if (S.mode === "demo") {
    vue.innerHTML = `<section class="formulaire bande"><div class="cadre"><h1>Mode démo</h1><p>En mode démo, tu as déjà tous les droits. La connexion fonctionnera une fois Supabase configuré.</p><a class="bouton" href="#/">Retour aux recettes</a></div></section>`;
    return;
  }
  if (S.connecte) {
    vue.innerHTML = `
      <section class="formulaire bande"><div class="cadre">
        <h1>Mon compte</h1>
        <p>Connecté avec <b>${esc(S.email)}</b>.</p>
        ${S.editeur ? "<p>Ce compte peut écrire, modifier et importer des recettes.</p>"
          : `<p class="erreur">Ce compte peut lire, mais pas encore écrire. Il faut ajouter son adresse dans la liste des éditeurs (voir le guide).</p>`}
        <div class="pied-form" style="justify-content:flex-start">
          <a class="bouton" href="#/mot-de-passe">Changer de mot de passe</a>
          <button type="button" id="deconnexion">Se déconnecter</button>
        </div>
      </div></section>`;
    $("#deconnexion").onclick = async () => { await S.deconnexion(); majNavigation(); location.hash = "#/"; router(); toast("Déconnecté."); };
    return;
  }
  vue.innerHTML = `
    <section class="formulaire bande"><div class="cadre">
      <h1>Connexion</h1>
      <p class="aide">${esc(message || "Réservé à celles et ceux qui écrivent les recettes. Pour les lire, pas besoin de compte.")}</p>
      <form id="form-co">
        <label for="c-email">Adresse e-mail</label>
        <input type="email" id="c-email" autocomplete="email" required value="${esc(memoire("email") || "")}">
        <label for="c-mdp">Mot de passe</label>
        <input type="password" id="c-mdp" autocomplete="current-password" required>
        <p class="erreur" id="c-erreur" hidden></p>
        <div class="pied-form" style="justify-content:space-between">
          <button type="button" class="lien" id="oubli">Mot de passe oublié ?</button>
          <button class="principal" type="submit" id="c-ok">Se connecter</button>
        </div>
      </form>
    </div></section>`;
  const erreur = $("#c-erreur");
  $("#form-co").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#c-email").value.trim(), mdp = $("#c-mdp").value;
    if (!email || !mdp) { erreur.textContent = "Remplis l'adresse et le mot de passe."; erreur.hidden = false; return; }
    $("#c-ok").disabled = true;
    try {
      await S.connexion(email, mdp);
      memoire("email", email);
      majNavigation();
      toast(S.editeur ? "Bienvenue, tu peux écrire des recettes." : "Connecté.");
      if (!charge) await recharger();
      location.hash = "#/";
      router();
    } catch (err) {
      console.error(err);
      erreur.textContent = "Adresse ou mot de passe incorrect.";
      erreur.hidden = false;
    } finally { $("#c-ok").disabled = false; }
  });
  $("#oubli").addEventListener("click", async () => {
    if (!CONFIG.emailsMotDePasse) {
      erreur.textContent = `Demande à ${CONFIG.contact || "la personne qui gère le site"} de te donner un nouveau mot de passe.`;
      erreur.hidden = false;
      return;
    }
    const email = $("#c-email").value.trim();
    if (!email) { erreur.textContent = "Écris d'abord ton adresse e-mail ci-dessus."; erreur.hidden = false; return; }
    try {
      await S.motDePasseOublie(email);
      erreur.hidden = true;
      toast("Si l'adresse est connue, un e-mail arrive pour choisir un nouveau mot de passe.");
    } catch (err) { console.error(err); toast("Envoi impossible pour le moment, réessaie plus tard."); }
  });
}

function pageNouveauMotDePasse() {
  titrePage("Nouveau mot de passe");
  if (!S.connecte || S.mode === "demo") return pageConnexion("Le lien a expiré : redemande un e-mail avec « Mot de passe oublié ? ».");
  vue.innerHTML = `
    <section class="formulaire bande"><div class="cadre">
      <h1>Choisir un nouveau mot de passe</h1>
      <form id="form-mdp">
        <label for="m-1">Nouveau mot de passe <small>— 8 caractères minimum</small></label>
        <input type="password" id="m-1" autocomplete="new-password" required minlength="8">
        <label for="m-2">Encore une fois</label>
        <input type="password" id="m-2" autocomplete="new-password" required>
        <p class="erreur" id="m-erreur" hidden></p>
        <div class="pied-form"><button class="principal" type="submit">Enregistrer</button></div>
      </form>
    </div></section>`;
  $("#form-mdp").addEventListener("submit", async (e) => {
    e.preventDefault();
    const a = $("#m-1").value, b = $("#m-2").value, erreur = $("#m-erreur");
    const pb = a.length < 8 ? "Il faut au moins 8 caractères." : a !== b ? "Les deux mots de passe ne sont pas identiques." : "";
    if (pb) { erreur.textContent = pb; erreur.hidden = false; return; }
    try {
      await S.changerMotDePasse(a);
      toast("Mot de passe changé.");
      location.hash = "#/";
    } catch (err) { console.error(err); erreur.textContent = "Changement impossible. Redemande un e-mail de réinitialisation."; erreur.hidden = false; }
  });
}

// ---------------------------------------------------------------------
// Sauvegarde : télécharger tout le carnet / réimporter une sauvegarde
// ---------------------------------------------------------------------
function pageSauvegarde() {
  if (!S.editeur) return pageConnexion("Connecte-toi pour gérer les sauvegardes.");
  if (pasEncoreCharge()) return;
  titrePage("Sauvegarde");
  vue.innerHTML = `
    <section class="formulaire bande"><div class="cadre">
      <a class="lien" href="#/">← Retour</a>
      <h1>Sauvegarde</h1>
      <div class="bloc">
        <h2>Télécharger tout le carnet</h2>
        <p>Un seul fichier avec les ${recettes.length} recettes et leurs photos. Il s'ouvre dans n'importe quel navigateur, même sans internet, et peut être réimporté ici.</p>
        <button type="button" class="principal" id="telecharger">Télécharger la sauvegarde</button>
      </div>
      <div class="bloc">
        <h2>Réimporter une sauvegarde</h2>
        <p>Accepte les sauvegardes de ce site et celles de l'ancien carnet sur Claude. Les recettes dont le nom existe déjà sont ignorées.</p>
        <input type="file" id="fichier" accept=".html,text/html" aria-label="Fichier de sauvegarde">
        <p id="resume" hidden></p>
        <progress id="progression" value="0" max="1" hidden></progress>
        <div class="pied-form" style="justify-content:flex-start"><button type="button" class="principal" id="importer" hidden>Importer</button></div>
      </div>
    </div></section>`;

  $("#telecharger").addEventListener("click", async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    b.textContent = "Préparation…";
    try {
      const triees = [...recettes].sort((a, c) => a.title.localeCompare(c.title, "fr"));
      const enData = async (chemin) => {
        const url = S.urlPhoto(chemin);
        if (!url) return "";
        try { return url.startsWith("data:") ? url : await enDataUrl(await (await fetch(url)).blob()); }
        catch { return ""; /* photo inaccessible : on continue sans */ }
      };
      const photos = {}, galeries = {}, mots = {};
      for (const r of triees) {
        photos[r.id] = await enData(r.photo_path);
        galeries[r.id] = (await Promise.all((r.photos || []).map(enData))).filter(Boolean);
      }
      for (const m of await S.tousLesMots()) (mots[m.recipe_id] ||= []).push(m);
      const html = sauvegardeHtml(triees, photos, CONFIG, { galeries, mots, nomsPays: NOMS_PAYS });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
      a.download = `${CONFIG.nom.replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, "-") || "recettes"}-${jourLocal()}.html`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (err) { console.error(err); toast("La sauvegarde n'a pas pu être créée."); }
    finally { b.disabled = false; b.textContent = "Télécharger la sauvegarde"; }
  });

  let aImporter = [];
  $("#fichier").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    const resume = $("#resume");
    aImporter = [];
    $("#importer").hidden = true;
    if (!f) return;
    try {
      const contenu = lireSauvegarde(await f.text());
      const noms = new Set(recettes.map((r) => normaliser(r.title)));
      aImporter = contenu.filter(({ recette }) => recette?.title && !noms.has(normaliser(recette.title)));
      const ignorees = contenu.length - aImporter.length;
      resume.textContent = `${contenu.length} recette${contenu.length > 1 ? "s" : ""} dans le fichier` +
        (ignorees ? `, dont ${ignorees} déjà présente${ignorees > 1 ? "s" : ""} (ignorée${ignorees > 1 ? "s" : ""})` : "") +
        `. ${aImporter.length} à importer.`;
      resume.hidden = false;
      $("#importer").hidden = !aImporter.length;
    } catch (err) { resume.textContent = err.message; resume.hidden = false; }
  });

  $("#importer").addEventListener("click", async (e) => {
    const b = e.currentTarget, barre = $("#progression");
    b.disabled = true;
    barre.hidden = false;
    barre.max = aImporter.length;
    let ok = 0, echecs = 0;
    for (const [i, { recette, photo, galerie }] of aImporter.entries()) {
      try {
        const r = normaliserRecette(recette, CATS);
        if (recette.conversions?.key === empreinte(r)) r.conversions = recette.conversions;
        if (recette.translations) r.translations = recette.translations;
        const enBlob = async (u) => versJpeg(await (await fetch(u)).blob());
        const blob = photo ? await enBlob(photo) : null;
        const photosAjout = await Promise.all((galerie || []).map(enBlob));
        const enregistree = await S.enregistrer(r, { photo: blob, photosAjout });
        recettes.push(enregistree);
        for (const m of recette.mots || []) {
          try { await S.ajouterMot({ recipe_id: enregistree.id, author: m.author, body: m.body }); } catch { /* petits mots pas encore installés */ }
        }
        ok++;
      } catch (err) { console.error(err); echecs++; }
      barre.value = i + 1;
    }
    toast(`${ok} recette${ok > 1 ? "s" : ""} importée${ok > 1 ? "s" : ""}` + (echecs ? `, ${echecs} en échec` : "") + ".");
    location.hash = "#/";
  });
}

// ---------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------
async function demarrer() {
  appliquerConfig();
  enregistrerServiceWorker();
  try {
    S = await creerStockage(CONFIG);
  } catch (e) {
    console.error(e);
    vue.innerHTML = `<section class="bande"><div class="cadre"><p class="erreur">Le site n'arrive pas à se connecter. Vérifie ta connexion internet et recharge la page.</p></div></section>`;
    return;
  }
  $("#bandeau-demo").hidden = S.mode !== "demo";

  // Retour depuis l'e-mail « mot de passe oublié »
  const params = new URLSearchParams(location.search);
  if (params.has("mdp")) {
    history.replaceState(null, "", location.pathname + "#/mot-de-passe");
    hashPrecedent = location.hash;
  }

  // Quelqu'un s'est connecté ou déconnecté (dans cet onglet ou un autre).
  S.surChangement(async () => {
    majNavigation();
    await recharger();
    if (!modifie) router({ defiler: false });
  });

  try {
    PAYS = await (await fetch("data/pays.json")).json();
    for (const x of PAYS) NOMS_PAYS[x.c] = x.n;
  } catch { /* sans la liste, les codes pays s'affichent tels quels */ }

  majNavigation();
  router();
  await recharger();
  // Les pages qui affichent des recettes se mettent à jour une fois la liste chargée.
  if (/^#\/?$/.test(location.hash || "#/")) { remplirTuiles(); remplirListe(); majRubriques(); }
  else if (/^#\/(recette|modifier|sauvegarde|categorie|tag|cuisine|courses|hasard|frigo|monde|origine|livre)\//.test(location.hash + "/") && !modifie) router({ defiler: false });
  else majRubriques();
}

demarrer();
