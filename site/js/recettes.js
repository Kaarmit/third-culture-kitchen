// Outils sans lien avec l'affichage : quantités, conversions, sauvegardes.
// (Testés dans tests/recettes.test.mjs)

/** Échappe un texte avant de l'insérer dans du HTML. */
export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Minuscules sans accents, pour la recherche. */
export const normaliser = (s) =>
  String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae");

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
    origins: nettoyerOrigines(x.origins),
  };
}

/** Codes pays ISO à deux lettres (MA, FR, US…), sans doublons. */
export function nettoyerOrigines(v) {
  return [...new Set((Array.isArray(v) ? v : []).map((c) => String(c ?? "").trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))].slice(0, 6);
}

// ---------------------------------------------------------------------
// Version anglaise, mise en cache dans la recette comme les conversions
// ---------------------------------------------------------------------
export const cleTraduction = (r) =>
  hachage(JSON.stringify([r.title, r.notes || "", r.ingredients || [], r.steps || [], conversionsAJour(r) ? r.conversions.key : ""]));

export const traductionAJour = (r) => !!(r.translations?.en && r.translations.en.key === cleTraduction(r) && r.translations.en.orig);

// ---------------------------------------------------------------------
// Sauvegarde : un fichier HTML lisible partout, données incluses
// ---------------------------------------------------------------------
export function jourLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * photos : { [id]: "data:image/jpeg;base64,..." }
 * extras : { galeries: { [id]: [dataUrl] }, mots: { [id]: [{ author, body, created_at }] }, nomsPays: { MA: "Maroc" } }
 */
export function sauvegardeHtml(recettes, photos, config, { galeries = {}, mots = {}, nomsPays = {} } = {}) {
  const nom = esc(config.nom);
  const articles = recettes.map((r) => {
    const meta = [r.category, r.serves && `Pour ${r.serves} pers.`, r.prep && `Préparation ${r.prep}`, r.cook && `Cuisson ${r.cook}`].filter(Boolean).join(" · ");
    const img = photos[r.id] && /^data:image\/(jpeg|png|webp);base64,/.test(photos[r.id]) ? `<img src="${photos[r.id]}" alt="">` : "";
    const tags = (r.tags || []).length ? `<p class="m">${esc(r.tags.join(" · "))}</p>` : "";
    const origines = (r.origins || []).length ? `<p class="m">Origine : ${esc(r.origins.map((c) => nomsPays[c] || c).join(", "))}</p>` : "";
    const galerie = (galeries[r.id] || []).filter((u) => /^data:image\/(jpeg|png|webp);base64,/.test(u)).map((u) => `<img class="galerie" src="${u}" alt="">`).join("");
    const lesMots = (mots[r.id] || []).length ? `<h3>Les petits mots de la famille</h3><ul>${mots[r.id].map((m) => `<li><b>${esc(m.author)}</b> : ${esc(m.body)}</li>`).join("")}</ul>` : "";
    return `<article><h2>${esc(r.title)}</h2><p class="m">${esc(meta)}</p>${tags}${origines}${img}` +
      `<h3>Ingrédients</h3><ul>${(r.ingredients || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` +
      `<h3>Préparation</h3><ol>${(r.steps || []).map((l) => `<li>${esc(l)}</li>`).join("")}</ol>` +
      (r.notes ? `<h3>${esc(config.titrePetitMot)}</h3><p>${esc(r.notes)}</p>` : "") + galerie + lesMots + `</article>`;
  }).join("\n");
  const donnees = JSON.stringify(recettes.map((r) => ({
    id: r.id, ...normaliserRecette(r), conversions: r.conversions ?? null, translations: r.translations ?? null,
    mots: (mots[r.id] || []).map(({ author, body, created_at }) => ({ author, body, created_at })),
  })))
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
    const img = articles[i]?.querySelector("img:not(.galerie)")?.getAttribute("src") || "";
    const galerie = [...(articles[i]?.querySelectorAll("img.galerie") || [])].map((x) => x.getAttribute("src")).filter((u) => /^data:image\//.test(u || ""));
    return { recette: r, photo: /^data:image\//.test(img) ? img : "", galerie };
  });
}

// ---------------------------------------------------------------------
// Affichage : unité choisie + nombre de personnes, en un seul endroit
// (utilisé par la page recette, le mode cuisine, les courses et le livre)
// ---------------------------------------------------------------------
export function contenuPret(r, { unite = "orig", personnes = 0, langue = "fr" } = {}) {
  let { ingredients, steps } = contenuSelon(r, unite);
  let title = r.title, notes = r.notes || "";
  if (langue === "en" && traductionAJour(r)) {
    const en = r.translations.en;
    const variante = (unite !== "orig" && conversionsAJour(r) && en[unite]) || en.orig;
    ({ ingredients, steps } = variante);
    title = en.title || title;
    notes = en.notes ?? notes;
  }
  const facteur = r.serves && personnes ? personnes / r.serves : 1;
  return {
    title, notes,
    ingredients: ingredients.map((l) => (estSousTitre(l) ? l : ajusterLigne(l, facteur))),
    steps,
    facteur,
  };
}

// ---------------------------------------------------------------------
// Minuteurs : repérer les durées dans une étape (« cuire 20 min »)
// ---------------------------------------------------------------------
const DUREE = /(\d+(?:[.,]\d+)?)(?:\s*(?:à|-|–|ou|to)\s*\d+(?:[.,]\d+)?)?\s*(h(?:eures?)?|hours?|hrs?|min(?:utes?)?|mn|s(?:ec(?:ondes?|onds?)?)?)(?![a-zà-ÿ])(?:\s*(\d{1,2})\b(?!\s*(?:°|%|g\b|cm|ml)))?/gi;

/** [{ libelle: "20 min", secondes: 1200 }] — sans doublons, dans l'ordre du texte. */
export function dureesDansTexte(texte) {
  const vues = new Set(), sortie = [];
  for (const m of String(texte ?? "").matchAll(DUREE)) {
    const n = parseFloat(m[1].replace(",", ".")), u = m[2].toLowerCase(), reste = parseInt(m[3] || "0");
    let s;
    if (u.startsWith("h")) s = n * 3600 + reste * 60;
    else if (u.startsWith("m")) s = n * 60;
    else s = n;
    if (!(s >= 5 && s <= 24 * 3600) || vues.has(s)) continue;
    vues.add(s);
    sortie.push({ libelle: ecrireDuree(s), secondes: Math.round(s) });
  }
  return sortie;
}

export function ecrireDuree(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
  if (m) return sec ? `${m} min ${String(sec).padStart(2, "0")}` : `${m} min`;
  return `${sec} s`;
}

/** Compte à rebours lisible : 1:05:09, 4:07, 0:09 */
export function ecrireChrono(s) {
  s = Math.max(0, Math.ceil(s));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, "0")}` : `${m}`) + `:${String(sec).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------
// Liste de courses : additionner les mêmes ingrédients
// ---------------------------------------------------------------------
const UNITES = [
  ["kg", "g", 1000], ["g", "g", 1], ["mg", "g", 0.001],
  ["l", "ml", 1000], ["litres?", "ml", 1000], ["dl", "ml", 100], ["cl", "ml", 10], ["ml", "ml", 1],
  ["c\\.? ?à ?s\\.?|c\\. à soupe|cuill(?:ère|ere)s? à soupe|cs|càs|tbsp|tablespoons?", "c. à soupe", 1],
  ["c\\.? ?à ?c\\.?|c\\. à café|cuill(?:ère|ere)s? à café|cc|càc|tsp|teaspoons?", "c. à café", 1],
  ["cups?|tasses?", "cup", 1], ["oz", "oz", 1], ["lbs?", "lb", 1],
  ["pincées?", "pincée", 1], ["gousses?", "gousse", 1], ["tranches?", "tranche", 1], ["boîtes?|boites?", "boîte", 1],
  ["sachets?", "sachet", 1], ["bouquets?", "bouquet", 1], ["bottes?", "botte", 1], ["verres?", "verre", 1],
  ["bols?", "bol", 1], ["morceaux|morceau", "morceau", 1], ["feuilles?", "feuille", 1], ["brins?", "brin", 1],
];
const UNITE_RE = new RegExp(`^(${UNITES.map(([m]) => `(?:${m})`).join("|")})(?![a-zà-ÿ])\\.?\\s*`, "i");
const QTE_RE = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])\s*/;

/** « 250 g de farine » → { quantite: 250, unite: "g", nom: "farine" } */
export function analyserIngredient(ligne) {
  let reste = String(ligne ?? "").trim(), quantite = null, unite = "", base = 1;
  const q = reste.match(QTE_RE);
  if (q) { quantite = lireNombre(q[1]); reste = reste.slice(q[0].length); }
  const u = quantite !== null && reste.match(UNITE_RE);
  if (u) {
    const def = UNITES.find(([m]) => new RegExp(`^(?:${m})$`, "i").test(u[1].replace(/\.$/, "")));
    if (def) { unite = def[1]; base = def[2]; reste = reste.slice(u[0].length); }
  }
  reste = reste.replace(/^(?:de |d'|d’|of )/i, "").trim();
  return { quantite: quantite === null ? null : quantite * base, unite, nom: reste || String(ligne).trim() };
}

const cleNom = (nom) => normaliser(nom).replace(/\(.*?\)/g, "").replace(/[^a-z0-9 ]/g, " ")
  .split(/\s+/).filter(Boolean).map((m) => m.replace(/(?<=..)(s|x)$/, "")).join(" ");

function ecrireQuantite(q, unite) {
  if (unite === "g" && q >= 1000) return `${ecrireNombre(q / 1000)} kg`;
  if (unite === "ml" && q >= 1000) return `${ecrireNombre(q / 1000)} l`;
  if (unite === "ml" && q >= 100 && q % 10 === 0) return `${ecrireNombre(q / 10)} cl`;
  const fractions = ["cup", "c. à soupe", "c. à café", "lb", "oz"].includes(unite);
  const n = ecrireNombre(q, fractions);
  return unite ? `${n} ${unite}${q > 1 && /^(pincée|gousse|tranche|boîte|sachet|bouquet|botte|verre|bol|feuille|brin|cup)$/.test(unite) ? "s" : ""}` : n;
}

/**
 * entrees : [{ ligne, recette }] → [{ cle, texte, recettes: [titres] }]
 * Les mêmes ingrédients dans la même unité sont additionnés ; le reste est listé tel quel.
 */
export function fusionnerCourses(entrees) {
  const groupes = new Map();
  for (const { ligne, recette } of entrees) {
    if (estSousTitre(ligne)) continue;
    const a = analyserIngredient(ligne);
    const cle = `${a.unite}|${cleNom(a.nom)}` + (a.quantite === null ? `|${normaliser(ligne)}` : "");
    const g = groupes.get(cle) || { cle, nom: a.nom, unite: a.unite, quantite: a.quantite === null ? null : 0, lignes: [], recettes: [] };
    if (a.quantite !== null && g.quantite !== null) g.quantite += a.quantite;
    g.lignes.push(ligne);
    if (!g.recettes.includes(recette)) g.recettes.push(recette);
    groupes.set(cle, g);
  }
  return [...groupes.values()].map((g) => ({
    cle: g.cle,
    texte: g.quantite === null ? g.lignes[0] : `${ecrireQuantite(g.quantite, g.unite)} ${g.unite || /^\d/.test(g.nom) ? "de " : ""}${g.nom}`.replace(/ de (?=[aeiouyhàâéèêëîïôûù])/i, " d'"),
    recettes: g.recettes,
  })).sort((a, b) => cleNom(analyserIngredient(a.texte).nom).localeCompare(cleNom(analyserIngredient(b.texte).nom), "fr"));
}

// ---------------------------------------------------------------------
// « Avec mon frigo » : quelles recettes utilisent ces ingrédients ?
// ---------------------------------------------------------------------
export function scoreFrigo(r, mots) {
  const lignesNorm = (r.ingredients || []).filter((l) => !estSousTitre(l)).map((l) => " " + normaliser(l).replace(/[^a-z0-9]+/g, " ") + " ");
  const trouves = mots.filter((m) => {
    const cle = normaliser(m).replace(/[^a-z0-9]+/g, " ").trim().replace(/(?<=..)(s|x)$/, "");
    return cle && lignesNorm.some((l) => l.includes(" " + cle));
  });
  return { trouves, total: lignesNorm.length };
}
