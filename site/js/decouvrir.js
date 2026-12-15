// =====================================================================
//  « Qu'est-ce qu'on mange ? » (une recette au hasard)
//  et « Avec mon frigo » (les recettes qui utilisent ce qu'on a).
// =====================================================================
import { esc, normaliser, scoreFrigo, aLeTag } from "./recettes.js";

const fil = (nom) => `<nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">${esc(nom)}</span></nav>`;

// ---------------------------------------------------------------------
// Au hasard
// ---------------------------------------------------------------------
let hasardCat = "", hasardTag = "", dernier = null;

export function pageHasard(ctx) {
  if (ctx.pasEncoreCharge()) return;
  ctx.titrePage("Qu'est-ce qu'on mange ?");
  const cats = ctx.categoriesUtilisees();
  const tags = ctx.tousLesTags().filter((t) => ctx.recettes.some((r) => aLeTag(r, t)));
  if (!cats.includes(hasardCat)) hasardCat = "";
  if (!tags.includes(hasardTag)) hasardTag = "";

  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande"><div class="cadre">
      ${fil("Qu'est-ce qu'on mange ?")}
      <h1>Qu'est-ce qu'on mange ?</h1>
      <p>Une idée au hasard dans le carnet. Pas convaincu ? On en tire une autre.</p>
    </div></section>
    <section class="bande hasard"><div class="cadre">
      <div class="puces" id="h-cats" role="group" aria-label="Catégorie">${["", ...cats].map((c) =>
        `<button type="button" data-c="${esc(c)}" aria-pressed="${c === hasardCat}">${c ? esc(ctx.pluriel(c)) : "Tout"}</button>`).join("")}</div>
      ${tags.length ? `<label for="h-tag">Avec le tag</label>
      <select id="h-tag"><option value="">Peu importe</option>${tags.map((t) => `<option${t === hasardTag ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>` : ""}
      <div id="tirage" class="tirage"></div>
    </div></section>`;

  const tirer = () => {
    const candidates = ctx.recettes.filter((r) => (!hasardCat || r.category === hasardCat) && (!hasardTag || aLeTag(r, hasardTag)));
    const zone = ctx.vue.querySelector("#tirage");
    if (!candidates.length) { zone.innerHTML = `<p>Aucune recette ne correspond à ces choix.</p>`; return; }
    const autres = candidates.length > 1 ? candidates.filter((r) => r.id !== dernier) : candidates;
    const r = autres[Math.floor(Math.random() * autres.length)];
    dernier = r.id;
    const url = ctx.S.urlPhoto(r.photo_path);
    zone.innerHTML = `
      <article class="carte-hasard">
        <div class="vignette">${url ? `<img src="${esc(url)}" alt="">` : `<span>${esc(r.title.charAt(0).toUpperCase())}</span>`}</div>
        <div class="txt">
          <p class="discret">${esc([r.category, r.prep && `Préparation ${r.prep}`, r.cook && `Cuisson ${r.cook}`].filter(Boolean).join(" · "))}</p>
          <h2>${esc(r.title)}</h2>
          ${(r.tags || []).length ? `<div class="mini-tags">${r.tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
          <div class="pied-form" style="justify-content:flex-start">
            <a class="bouton principal" href="#/recette/${esc(r.id)}">Voir la recette</a>
            <button type="button" id="encore">Une autre idée</button>
          </div>
        </div>
      </article>`;
    zone.querySelector("#encore").onclick = tirer;
  };
  ctx.vue.querySelector("#h-cats").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    hasardCat = b.dataset.c;
    ctx.vue.querySelectorAll("#h-cats button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    tirer();
  });
  ctx.vue.querySelector("#h-tag")?.addEventListener("change", (e) => { hasardTag = e.target.value; tirer(); });
  tirer();
}

// ---------------------------------------------------------------------
// Avec mon frigo
// ---------------------------------------------------------------------
const CLE = "tck-frigo";
const lireFrigo = () => { try { return JSON.parse(localStorage.getItem(CLE)) || []; } catch { return []; } };
const ecrireFrigo = (l) => { try { localStorage.setItem(CLE, JSON.stringify(l)); } catch { /* privé */ } };

export function pageFrigo(ctx) {
  if (ctx.pasEncoreCharge()) return;
  ctx.titrePage("Avec mon frigo");
  let mots = lireFrigo();

  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande"><div class="cadre">
      ${fil("Avec mon frigo")}
      <h1>Avec ce que j'ai dans le frigo</h1>
      <p>Écris les ingrédients que tu as sous la main : les recettes qui en utilisent le plus apparaissent en premier.</p>
    </div></section>
    <section class="bande frigo"><div class="cadre">
      <form class="ajout-tag" id="f-ajout">
        <input type="text" id="f-mot" placeholder="Ex. poulet, courgette, citron" aria-label="Ingrédient" autocomplete="off">
        <button type="submit" class="principal">Ajouter</button>
      </form>
      <div class="choix-tags" id="f-mots" style="margin-top:12px"></div>
      <div id="f-resultats" style="margin-top:26px"></div>
    </div></section>`;

  const $ = (s) => ctx.vue.querySelector(s);
  function dessiner() {
    ecrireFrigo(mots);
    $("#f-mots").innerHTML = mots.map((m) => `<button type="button" aria-pressed="true" data-m="${esc(m)}" aria-label="Retirer ${esc(m)}">${esc(m)} ✕</button>`).join("")
      + (mots.length > 1 ? `<button type="button" class="lien" id="f-vider">Tout effacer</button>` : "");
    const res = $("#f-resultats");
    if (!mots.length) { res.innerHTML = `<p class="discret">Ajoute au moins un ingrédient.</p>`; return; }
    const classees = ctx.recettes
      .map((r) => ({ r, ...scoreFrigo(r, mots) }))
      .filter((x) => x.trouves.length)
      .sort((a, b) => b.trouves.length - a.trouves.length || a.total - b.total || a.r.title.localeCompare(b.r.title, "fr"));
    res.innerHTML = classees.length
      ? `<p class="compte">${classees.length} recette${classees.length > 1 ? "s" : ""}</p><div class="grille">${classees.map(({ r, trouves, total }) =>
          ctx.carte(r, `<p class="frigo-score"><b>${trouves.length} sur ${total}</b> ingrédients : ${esc(trouves.join(", "))}</p>`)).join("")}</div>`
      : `<p>Aucune recette n'utilise ${mots.length > 1 ? "ces ingrédients" : "cet ingrédient"}.</p>`;
  }
  dessiner();
  $("#f-ajout").addEventListener("submit", (e) => {
    e.preventDefault();
    const nouveaux = $("#f-mot").value.split(/[,;]/).map((m) => m.trim()).filter(Boolean);
    for (const m of nouveaux) if (!mots.some((x) => normaliser(x) === normaliser(m))) mots.push(m);
    $("#f-mot").value = "";
    dessiner();
  });
  $("#f-mots").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    mots = b.id === "f-vider" ? [] : mots.filter((m) => m !== b.dataset.m);
    dessiner();
  });
}
