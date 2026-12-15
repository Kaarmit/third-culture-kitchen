// =====================================================================
//  Sauvegarde automatique (lancée chaque semaine par GitHub Actions).
//  Produit :
//   - sauvegardes/recettes.json : les recettes et petits mots en texte
//     (versionné dans le dépôt : on peut revenir à n'importe quelle semaine) ;
//   - sauvegarde-complete/carnet.html : tout le carnet AVEC les photos,
//     au même format que le bouton « Télécharger la sauvegarde » du site
//     (réimportable depuis la page Sauvegarde).
//  Variables d'environnement : SUPABASE_URL, SUPABASE_CLE
// =====================================================================
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sauvegardeHtml } from "../site/js/recettes.js";
import CONFIG from "../site/config.js";

const ici = path.dirname(fileURLToPath(import.meta.url));
const racine = path.join(ici, "..");
const URL_SB = (process.env.SUPABASE_URL || CONFIG.supabase.url || "").replace(/\/$/, "");
const CLE = process.env.SUPABASE_CLE || CONFIG.supabase.cle;
if (!URL_SB || !CLE) { console.error("SUPABASE_URL et SUPABASE_CLE sont nécessaires."); process.exit(1); }

async function lire(table, tri) {
  const r = await fetch(`${URL_SB}/rest/v1/${table}?select=*&order=${tri}`, { headers: { apikey: CLE } });
  if (!r.ok) {
    if (table === "comments") return []; // petits mots pas encore installés
    throw new Error(`${table} : réponse ${r.status} ${await r.text()}`);
  }
  return r.json();
}

async function enDataUrl(chemin) {
  if (!chemin) return "";
  try {
    const r = await fetch(`${URL_SB}/storage/v1/object/public/photos/${chemin.split("/").map(encodeURIComponent).join("/")}`);
    if (!r.ok) return "";
    const type = (r.headers.get("content-type") || "image/jpeg").split(";")[0];
    return `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`;
  } catch { return ""; }
}

const recettes = await lire("recipes", "title");
const mots = await lire("comments", "created_at");
const pays = JSON.parse(await fs.readFile(path.join(racine, "site/data/pays.json"), "utf8"));
const nomsPays = Object.fromEntries(pays.map((x) => [x.c, x.n]));

const photos = {}, galeries = {}, motsParRecette = {};
for (const r of recettes) {
  photos[r.id] = await enDataUrl(r.photo_path);
  galeries[r.id] = (await Promise.all((r.photos || []).map(enDataUrl))).filter(Boolean);
}
for (const m of mots) (motsParRecette[m.recipe_id] ||= []).push(m);

await fs.mkdir(path.join(racine, "sauvegardes"), { recursive: true });
await fs.mkdir(path.join(racine, "sauvegarde-complete"), { recursive: true });
// Ordre stable et sans dates de mise à jour : le fichier ne change que si les recettes changent.
const stable = recettes.map(({ updated_at, ...r }) => r);
await fs.writeFile(path.join(racine, "sauvegardes/recettes.json"), JSON.stringify({ recettes: stable, petitsMots: mots }, null, 2) + "\n");
await fs.writeFile(path.join(racine, "sauvegarde-complete/carnet.html"), sauvegardeHtml(recettes, photos, CONFIG, { galeries, mots: motsParRecette, nomsPays }));
const nbPhotos = Object.values(photos).filter(Boolean).length + Object.values(galeries).flat().length;
console.log(`Sauvegarde : ${recettes.length} recettes, ${mots.length} petits mots, ${nbPhotos} photos.`);
