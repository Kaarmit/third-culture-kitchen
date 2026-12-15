// =====================================================================
//  Le livre de recettes : une mise en page pour imprimer ou enregistrer
//  en PDF (couverture, sommaire, une page par recette).
// =====================================================================
import { esc, estSousTitre, contenuPret, traductionAJour, conversionsAJour } from "./recettes.js";

const choix = { categories: null, unite: "orig", langue: "fr", photos: true, mots: false };

export async function pageLivre(ctx) {
  if (ctx.pasEncoreCharge()) return;
  ctx.titrePage("Le livre de recettes");
  const cats = ctx.categoriesUtilisees();
  if (!choix.categories) choix.categories = new Set(cats);
  const avecAnglais = ctx.recettes.some(traductionAJour);
  const avecConversions = ctx.recettes.some(conversionsAJour);

  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande pas-imprime"><div class="cadre">
      <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">Le livre</span></nav>
      <h1>Le livre de recettes</h1>
      <p>Tout le carnet mis en page comme un livre : couverture, sommaire, une recette par page. Choisis ce qu'il contient, puis imprime-le ou enregistre-le en PDF.</p>
    </div></section>
    <section class="bande pas-imprime options-livre"><div class="cadre">
      <fieldset><legend>Catégories</legend><div class="choix-tags" id="l-cats">${cats.map((c) =>
        `<button type="button" data-c="${esc(c)}" aria-pressed="${choix.categories.has(c)}">${esc(ctx.pluriel(c))}</button>`).join("")}</div></fieldset>
      <div class="rangee-options">
        ${avecConversions ? `<label>Mesures <select id="l-unite">
          <option value="orig"${choix.unite === "orig" ? " selected" : ""}>Telles qu'écrites</option>
          <option value="metric"${choix.unite === "metric" ? " selected" : ""}>Françaises (g, ml, °C)</option>
          <option value="us"${choix.unite === "us" ? " selected" : ""}>Américaines (cups, °F)</option></select></label>` : ""}
        ${avecAnglais ? `<label>Langue <select id="l-langue">
          <option value="fr"${choix.langue === "fr" ? " selected" : ""}>Français</option>
          <option value="en"${choix.langue === "en" ? " selected" : ""}>English (si traduite)</option></select></label>` : ""}
        <label class="case"><input type="checkbox" id="l-photos"${choix.photos ? " checked" : ""}> Photos</label>
        <label class="case"><input type="checkbox" id="l-mots"${choix.mots ? " checked" : ""}> Petits mots de la famille</label>
      </div>
      <div class="pied-form" style="justify-content:flex-start">
        <button type="button" class="principal" id="imprimer-livre">Imprimer ou enregistrer en PDF</button>
        <span class="discret" id="l-compte"></span>
      </div>
      <p class="discret">Astuce : dans la fenêtre d'impression, choisis « Enregistrer au format PDF » comme imprimante, et coche « Graphiques d'arrière-plan » pour garder les couleurs.</p>
    </div></section>
    <div class="livre" id="livre"><p class="bande etat">Mise en page…</p></div>`;

  const $ = (s) => ctx.vue.querySelector(s);
  let tousMots = null;

  async function composer() {
    const recettes = ctx.recettes.filter((r) => choix.categories.has(r.category));
    $("#l-compte").textContent = `${recettes.length} recette${recettes.length > 1 ? "s" : ""}`;
    if (choix.mots && !tousMots) tousMots = await ctx.S.tousLesMots().catch(() => []);
    const motsDe = (id) => (choix.mots && tousMots ? tousMots.filter((m) => m.recipe_id === id) : []);
    const parCat = cats.filter((c) => choix.categories.has(c)).map((c) => [c, recettes.filter((r) => r.category === c).sort((a, b) => a.title.localeCompare(b.title, "fr"))]);
    const ancre = (r) => "livre-" + r.id;

    const page = (r) => {
      const langue = choix.langue === "en" && traductionAJour(r) ? "en" : "fr";
      const unite = conversionsAJour(r) ? choix.unite : "orig";
      const en = langue === "en";
      const aff = contenuPret(r, { unite, personnes: r.serves || 0, langue });
      const url = choix.photos ? ctx.S.urlPhoto(r.photo_path) : "";
      const meta = [r.serves && (en ? `Serves ${r.serves}` : `Pour ${r.serves} pers.`), r.prep && `${en ? "Prep" : "Préparation"} ${r.prep}`, r.cook && `${en ? "Cook" : "Cuisson"} ${r.cook}`].filter(Boolean);
      const etiquettes = [...(r.origins || []).map(ctx.nomPays), ...(r.tags || [])];
      const mots = motsDe(r.id);
      return `<article class="page-livre recette-livre" id="${ancre(r)}"${en ? ' lang="en"' : ""}>
        ${url ? `<img class="photo-livre" src="${esc(url)}" alt="">` : ""}
        <p class="sur-titre">${esc(r.category)}</p>
        <h2>${esc(aff.title)}</h2>
        ${meta.length ? `<p class="meta-livre">${esc(meta.join(" · "))}</p>` : ""}
        ${etiquettes.length ? `<p class="etiquettes-livre">${esc(etiquettes.join(" · "))}</p>` : ""}
        <div class="corps-livre">
          <section><h3>${en ? "Ingredients" : "Ingrédients"}</h3><ul>${aff.ingredients.map((l) => estSousTitre(l)
            ? `<li class="sous">${esc(l.replace(/:\s*$/, ""))}</li>` : `<li>${esc(l)}</li>`).join("")}</ul></section>
          <section><h3>${en ? "Method" : "Préparation"}</h3><ol>${aff.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></section>
        </div>
        ${aff.notes ? `<aside class="note-livre"><h3>${en ? "A little note" : esc(ctx.CONFIG.titrePetitMot || "Le petit mot")}</h3><p>${esc(aff.notes)}</p></aside>` : ""}
        ${mots.length ? `<aside class="mots-livre"><h3>Les petits mots de la famille</h3>${mots.map((m) => `<p>« ${esc(m.body)} » <b>${esc(m.author)}</b></p>`).join("")}</aside>` : ""}
      </article>`;
    };

    const annee = new Date().getFullYear();
    ctx.vue.querySelector("#livre").innerHTML = recettes.length ? `
      <section class="page-livre couverture">
        <div class="illustration">${ctx.cocotte}</div>
        <h1>${esc(ctx.CONFIG.nom)}</h1>
        <p>${esc(ctx.CONFIG.accroche || "")}</p>
        <p class="annee">${recettes.length} recettes · ${annee}</p>
      </section>
      <section class="page-livre sommaire">
        <h2>Sommaire</h2>
        ${parCat.map(([c, rs]) => `<h3>${esc(ctx.pluriel(c))}</h3><ol>${rs.map((r) => `<li><a href="#${ancre(r)}">${esc(contenuPret(r, { langue: choix.langue === "en" && traductionAJour(r) ? "en" : "fr" }).title)}</a></li>`).join("")}</ol>`).join("")}
      </section>
      ${parCat.map(([c, rs]) => `
        <section class="page-livre intercalaire"><h2>${esc(ctx.pluriel(c))}</h2><p>${rs.length} recette${rs.length > 1 ? "s" : ""}</p></section>
        ${rs.map(page).join("")}`).join("")}`
      : `<p class="bande">Aucune recette dans les catégories choisies.</p>`;
  }

  // Les liens du sommaire défilent jusqu'à la recette sans changer de page du site
  ctx.vue.querySelector("#livre").addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="#livre-"]');
    if (!a) return;
    e.preventDefault();
    document.getElementById(a.getAttribute("href").slice(1))?.scrollIntoView({ behavior: "smooth" });
  });
  $("#l-cats").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (choix.categories.has(b.dataset.c)) choix.categories.delete(b.dataset.c); else choix.categories.add(b.dataset.c);
    b.setAttribute("aria-pressed", choix.categories.has(b.dataset.c));
    composer();
  });
  $("#l-unite")?.addEventListener("change", (e) => { choix.unite = e.target.value; composer(); });
  $("#l-langue")?.addEventListener("change", (e) => { choix.langue = e.target.value; composer(); });
  $("#l-photos").addEventListener("change", (e) => { choix.photos = e.target.checked; composer(); });
  $("#l-mots").addEventListener("change", (e) => { choix.mots = e.target.checked; composer(); });
  $("#imprimer-livre").addEventListener("click", () => window.print());
  await composer();
}
