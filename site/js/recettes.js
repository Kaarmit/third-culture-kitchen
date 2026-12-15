// Outils sans lien avec l'affichage : quantités, conversions, sauvegardes.
// (Testés dans tests/recettes.test.mjs)

/** Échappe un texte avant de l'insérer dans du HTML. */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Minuscules sans accents, pour la recherche. */
export const normaliser = (s) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Découpe un texte en lignes non vides. */
export const lignes = (texte) => String(texte ?? "").split("\n").map((l) => l.trim()).filter(Boolean);

/** Une ligne qui finit par « : » est un sous-titre (« Pour la pâte : »). */
export const estSousTitre = (l) => /:\s*$/.test(l);

// ---------------------------------------------------------------------
// Quantités et portions
// ---------------------------------------------------------------------
const FRACTIONS = { "½": 1 / 2, "¼": 1 / 4, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8 };
const ENTIERES = [[1 / 2, "½"], [1 / 4, "¼"], [3 / 4, "¾"], [1 / 3, "⅓"], [2 / 3, "⅔"], [1 / 8, "⅛"]];
const QUANTITE = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])/;

/** « 1 ½ » → 1.5 ; « 3/4 » → 0.75 ; « 2,5 » → 2.5 */
export function lireNombre(s) {
  let total = 0;
  for (const p of String(s).replace(/([½¼¾⅓⅔⅛])/g, " $1 ").trim().split(/\s+/)) {
    if (p in FRACTIONS) total += FRACTIONS[p];
    else if (p.includes("/")) { const [a, b] = p.split("/").map(Number); total += a / b; }
    else total += parseFloat(p.replace(",", "."));
  }
  return total;
}

/** Écrit un nombre joliment : 1,5 en métrique ; « 1 ½ » quand la ligne parle en cups/fractions. */
export function ecrireNombre(x, enFractions = false) {
  if (enFractions) {
    const entier = Math.floor(x + 1e-9), reste = x - entier;
    if (reste < 0.04) return String(entier || 0);
    for (const [v, s] of ENTIERES) if (Math.abs(reste - v) < 0.04) return entier ? `${entier} ${s}` : s;
  }
  const arrondi = x >= 10 ? Math.round(x) : Math.round(x * 100) / 100;
  return String(arrondi).replace(".", ",");
}

/** Multiplie la quantité en début de ligne par un facteur. */
export function ajusterLigne(ligne, facteur) {
  if (facteur === 1 || estSousTitre(ligne)) return ligne;
  const m = ligne.match(QUANTITE);
  if (!m) return ligne;
  const v = lireNombre(m[1]);
  if (!isFinite(v) || v <= 0) return ligne;
  const fractions = /[½¼¾⅓⅔⅛/]/.test(m[1]) || /\b(cups?|tbsp|tsp|tablespoons?|teaspoons?)\b/i.test(ligne);
  return ecrireNombre(v * facteur, fractions) + ligne.slice(m[1].length);
}

// ---------------------------------------------------------------------
// Conversions mises en cache dans la recette
// ---------------------------------------------------------------------
function hachage(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** Empreinte des ingrédients + étapes : si elle change, les conversions sont à refaire. */
export const empreinte = (r) => hachage(JSON.stringify([r.ingredients || [], r.steps || []]));

/** Les conversions enregistrées correspondent-elles encore à la recette ? */
export const conversionsAJour = (r) =>
  !!(r.conversions && r.conversions.key === empreinte(r) && r.conversions.metric && r.conversions.us);

/** Ingrédients et étapes à afficher selon l'unité choisie (« orig », « metric » ou « us »). */
export function contenuSelon(r, unite) {
  if (unite !== "orig" && conversionsAJour(r)) return r.conversions[unite];
  return { ingredients: r.ingredients || [], steps: r.steps || [] };
}

// ---------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------
/** Nettoie une liste de tags : espaces, majuscule initiale, doublons ; 12 au plus par recette. */
export function nettoyerTags(liste, max = 12) {
  const vus = new Set(), sortie = [];
  for (const brut of Array.isArray(liste) ? liste : String(liste ?? "").split(",")) {
    let t = String(brut ?? "").replace(/^#/, "").replace(/\s+/g, " ").trim().slice(0, 30);
    if (!t) continue;
    t = t.charAt(0).toLocaleUpperCase("fr") + t.slice(1);
    const cle = normaliser(t);
    if (vus.has(cle)) continue;
    vus.add(cle);
    sortie.push(t);
    if (sortie.length >= max) break;
  }
  return sortie;
}

/** La recette porte-t-elle ce tag ? (sans tenir compte des accents ni des majuscules) */
export const aLeTag = (r, tag) => (r.tags || []).some((t) => normaliser(t) === normaliser(tag));

// ---------------------------------------------------------------------
// Recettes : forme unique, quelle que soit la provenance
// ---------------------------------------------------------------------
/** Accepte une recette du site, ou d'une sauvegarde de l'ancien carnet Claude. */
export function normaliserRecette(x, categories = []) {
  const tab = (v) => (Array.isArray(v) ? v.map((s) => String(s ?? "").trim()).filter(Boolean) : lignes(v));
  const cat = String(x.category ?? x.cat ?? "").trim();
  return {
    title: String(x.title ?? x.titre ?? "").trim(),
    category: categories.length && !categories.includes(cat) ? categories.at(-1) : cat || "Plat",
    serves: Math.max(0, parseInt(x.serves) || 0),
    prep: String(x.prep ?? "").trim(),
    cook: String(x.cook ?? "").trim(),
    ingredients: tab(x.ingredients ?? x.ingr),
    steps: tab(x.steps),
    notes: String(x.notes ?? "").trim(),
    tags: nettoyerTags(x.tags || []),
  };
}

// ---------------------------------------------------------------------
// Sauvegarde : un fichier HTML lisible partout, données incluses
// ---------------------------------------------------------------------
export function jourLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** photos : { [id]: "data:image/jpeg;base64,..." } */
export function sauvegardeHtml(recettes, photos, config) {
  const nom = esc(config.nom);
  const articles = recettes.map((r) => {
    const meta = [r.category, r.serves && `Pour ${r.serves} pers.`, r.prep && `Préparation ${r.prep}`, r.cook && `Cuisson ${r.cook}`].filter(Boolean).join(" · ");
    const img = photos[r.id] && /^data:image\/(jpeg|png|webp);base64,/.test(photos[r.id]) ? `<img src="${photos[r.id]}" alt="">` : "";
    const tags = (r.tags || []).length ? `<p class="m">${esc(r.tags.join(" · "))}</p>` : "";
    return `<article><h2>${esc(r.title)}</h2><p class="m">${esc(meta)}</p>${tags}${img}` +
      `<h3>Ingrédients</h3><ul>${(r.ingredients || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` +
      `<h3>Préparation</h3><ol>${(r.steps || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` +
      (r.notes ? `<h3>${esc(config.titrePetitMot)}</h3><p>${esc(r.notes)}</p>` : "") + `</article>`;
  }).join("\n");
  const donnees = JSON.stringify(recettes.map((r) => ({ id: r.id, ...normaliserRecette(r), conversions: r.conversions ?? null })))
    .replace(/</g, "\\u003c");
  const quand = new Date().toLocaleDateString("fr-FR");
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${nom} — sauvegarde du ${quand}</title>` +
    `<style>body{font:17px/1.55 Georgia,serif;max-width:760px;margin:0 auto;padding:24px 16px;color:#1d1915;background:#fff}h1{font-size:40px;margin-bottom:4px}article{border-top:2px solid #e0a400;padding:24px 0;break-inside:avoid}h2{font-size:28px;margin:0 0 4px}.m{color:#6b6259;margin:0 0 12px}img{max-width:100%;border-radius:12px}h3{color:#c9341b;margin-bottom:6px}</style></head>` +
    `<body><h1>${nom}</h1><p>${recettes.length} recette${recettes.length > 1 ? "s" : ""}, sauvegardée${recettes.length > 1 ? "s" : ""} le ${quand}.</p>\n${articles}\n` +
    `<script type="application/json" id="donnees">${donnees}<\/script></body></html>`;
}

/** Lit un fichier de sauvegarde (de ce site ou de l'ancien carnet Claude). */
export function lireSauvegarde(html, DOMParserClass = globalThis.DOMParser) {
  const doc = new DOMParserClass().parseFromString(html, "text/html");
  const bloc = doc.getElementById("donnees");
  if (!bloc) throw new Error("Ce fichier n'est pas une sauvegarde de recettes.");
  const donnees = JSON.parse(bloc.textContent);
  if (!Array.isArray(donnees)) throw new Error("Sauvegarde illisible.");
  // Les photos sont dans les <article>, dans le même ordre que les données.
  const articles = [...doc.querySelectorAll("article")];
  return donnees.map((r, i) => {
    const img = articles[i]?.querySelector("img")?.getAttribute("src") || "";
    return { recette: r, photo: /^data:image\//.test(img) ? img : "" };
  });
}
