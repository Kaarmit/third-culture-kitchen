// =====================================================================
//  Recettes du monde : carte cliquable des pays d'origine.
//  Les contours des pays sont précalculés dans data/monde.json.
// =====================================================================
import { esc } from "./recettes.js";

let carte = null;          // data/monde.json, chargé à la première visite

async function chargerCarte() {
  if (!carte) carte = await (await fetch("data/monde.json")).json();
  return carte;
}

/** { MA: 3, FR: 5 } : nombre de recettes par pays d'origine. */
export function compterOrigines(recettes) {
  const n = {};
  for (const r of recettes) for (const c of r.origins || []) n[c] = (n[c] || 0) + 1;
  return n;
}

export async function pageMonde(ctx) {
  if (ctx.pasEncoreCharge()) return;
  ctx.titrePage("Recettes du monde");
  const compte = compterOrigines(ctx.recettes);
  const pays = Object.keys(compte).sort((a, b) => ctx.nomPays(a).localeCompare(ctx.nomPays(b), "fr"));
  const max = Math.max(1, ...Object.values(compte));
  const sansOrigine = ctx.recettes.filter((r) => !(r.origins || []).length).length;

  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande"><div class="cadre">
      <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">Recettes du monde</span></nav>
      <h1>Recettes du monde</h1>
      <p>D'où viennent les recettes de la famille. Touche un pays pour voir ses recettes.</p>
    </div></section>
    <section class="bande monde"><div class="cadre">
      <div class="carte-monde" id="carte"><p class="etat">Chargement de la carte…</p></div>
      <p class="info-pays" id="info-pays" aria-live="polite"></p>
      ${pays.length ? `
      <h2 class="titre-section">Par pays</h2>
      <div class="liste-pays">${pays.map((c) => `
        <a href="#/origine/${c.toLowerCase()}"><b>${esc(ctx.nomPays(c))}</b><span>${compte[c]} recette${compte[c] > 1 ? "s" : ""}</span></a>`).join("")}
      </div>` : `<p>Aucune recette n'a encore de pays d'origine. Il se choisit dans le formulaire de chaque recette.</p>`}
      ${sansOrigine && pays.length ? `<p class="discret">${sansOrigine} recette${sansOrigine > 1 ? "s n'ont" : " n'a"} pas encore de pays d'origine.</p>` : ""}
    </div></section>`;

  let m;
  try { m = await chargerCarte(); }
  catch { ctx.vue.querySelector("#carte").innerHTML = `<p class="erreur">La carte n'a pas pu se charger.</p>`; return; }
  const zone = ctx.vue.querySelector("#carte");
  if (!zone) return; // on a changé de page pendant le chargement
  const intensite = (c) => 0.45 + 0.55 * (compte[c] / max);
  const formes = Object.entries(m.formes).map(([c, d]) => compte[c]
    ? `<a href="#/origine/${c.toLowerCase()}" data-c="${c}"><path d="${d}" class="avec" style="fill-opacity:${intensite(c).toFixed(2)}"><title>${esc(ctx.nomPays(c))} : ${compte[c]} recette${compte[c] > 1 ? "s" : ""}</title></path></a>`
    : `<path d="${d}"/>`).join("");
  const points = Object.entries(m.points).filter(([c]) => compte[c]).map(([c, [x, y]]) =>
    `<a href="#/origine/${c.toLowerCase()}" data-c="${c}"><circle cx="${x}" cy="${y}" r="7" class="avec"><title>${esc(ctx.nomPays(c))} : ${compte[c]}</title></circle></a>`).join("");
  zone.innerHTML = `<svg viewBox="0 0 ${m.largeur} ${m.hauteur}" role="img" aria-label="Carte du monde des recettes">${formes}${points}</svg>`;
  const info = ctx.vue.querySelector("#info-pays");
  const montrer = (e) => {
    const a = e.target.closest("a[data-c]");
    if (a) info.textContent = `${ctx.nomPays(a.dataset.c)} : ${compte[a.dataset.c]} recette${compte[a.dataset.c] > 1 ? "s" : ""}`;
  };
  zone.addEventListener("pointerover", montrer);
  zone.addEventListener("focusin", montrer);
}
