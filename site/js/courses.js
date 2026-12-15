// =====================================================================
//  Liste de courses : on y ajoute des recettes, les ingrédients sont
//  regroupés et additionnés. La liste est gardée sur cet appareil.
// =====================================================================
import { esc, contenuPret, fusionnerCourses, normaliser } from "./recettes.js";

const CLE = "tck-courses";

function lire() {
  try {
    const l = JSON.parse(localStorage.getItem(CLE));
    if (l && Array.isArray(l.recettes)) return { recettes: l.recettes, coches: l.coches || [], extras: l.extras || [] };
  } catch { /* liste abîmée ou navigation privée */ }
  return { recettes: [], coches: [], extras: [] };
}
function ecrire(l) { try { localStorage.setItem(CLE, JSON.stringify(l)); } catch { /* navigation privée */ } }

export const nombreDansListe = () => lire().recettes.length;
export const estDansListe = (id) => lire().recettes.some((x) => x.id === id);

export function ajouterAuxCourses(r, personnes, unite) {
  const l = lire();
  const i = l.recettes.findIndex((x) => x.id === r.id);
  const entree = { id: r.id, personnes, unite };
  if (i < 0) l.recettes.push(entree); else l.recettes[i] = entree;
  ecrire(l);
  return l.recettes.length;
}

/** Bouton flottant « Courses · 3 », visible dès que la liste n'est pas vide. */
export function majBoutonCourses() {
  let b = document.getElementById("bouton-courses");
  if (!b) {
    b = document.createElement("a");
    b.id = "bouton-courses";
    b.href = "#/courses";
    document.body.append(b);
  }
  const n = nombreDansListe();
  b.textContent = `Courses · ${n}`;
  b.setAttribute("aria-label", `Liste de courses, ${n} recette${n > 1 ? "s" : ""}`);
  b.hidden = !n || /^#\/(courses|cuisine\/)/.test(location.hash);
}

function texteAPartager(lignes) {
  return `Courses\n${lignes.map((t) => `- ${t}`).join("\n")}`;
}

export function pageCourses(ctx) {
  if (ctx.pasEncoreCharge()) return;
  ctx.titrePage("Liste de courses");
  const l = lire();
  // On oublie les recettes supprimées entre-temps
  l.recettes = l.recettes.filter((x) => ctx.recettes.some((r) => r.id === x.id));
  ecrire(l);

  const choisies = l.recettes.map((x) => ({ ...x, r: ctx.recettes.find((r) => r.id === x.id) }));
  const entrees = choisies.flatMap(({ r, personnes, unite }) =>
    contenuPret(r, { unite: ctx.uniteDe(r, unite), personnes }).ingredients.map((ligne) => ({ ligne, recette: r.title })));
  const articles = [...fusionnerCourses(entrees), ...l.extras.map((t) => ({ cle: "extra|" + normaliser(t), texte: t, recettes: [], extra: true }))];
  const coches = new Set(l.coches);
  const aAcheter = articles.filter((a) => !coches.has(a.cle));
  const dansLePanier = articles.filter((a) => coches.has(a.cle));

  const ligne = (a) => `<li class="${coches.has(a.cle) ? "fait" : ""}">
      <label><input type="checkbox" data-cle="${esc(a.cle)}"${coches.has(a.cle) ? " checked" : ""}>
      <span>${esc(a.texte)}${a.recettes.length ? `<small>${esc(a.recettes.join(" · "))}</small>` : ""}</span></label>
      ${a.extra ? `<button type="button" class="lien" data-retirer-extra="${esc(a.texte)}" aria-label="Retirer">✕</button>` : ""}
    </li>`;

  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande"><div class="cadre">
      <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">Courses</span></nav>
      <h1>Liste de courses</h1>
      <p>Les ingrédients des recettes choisies, regroupés et additionnés. La liste reste sur cet appareil.</p>
    </div></section>
    <section class="bande courses"><div class="cadre">
      ${choisies.length || l.extras.length ? `
      <div class="courses-grille">
        <div>
          <h2>Recettes</h2>
          ${choisies.length ? `<ul class="choisies">${choisies.map(({ r, personnes }) => `
            <li>
              <a href="#/recette/${esc(r.id)}">${esc(r.title)}</a>
              ${r.serves ? `<span class="portions">
                <button type="button" data-moins="${esc(r.id)}" aria-label="Une personne de moins">−</button>
                <b>${personnes} pers.</b>
                <button type="button" data-plus="${esc(r.id)}" aria-label="Une personne de plus">+</button>
              </span>` : ""}
              <button type="button" class="lien" data-retirer="${esc(r.id)}" aria-label="Retirer ${esc(r.title)}">Retirer</button>
            </li>`).join("")}</ul>` : `<p class="discret">Aucune recette : seulement des articles ajoutés à la main.</p>`}
          <div class="pied-form" style="justify-content:flex-start">
            <a class="bouton principal" id="whatsapp" target="_blank" rel="noopener">Envoyer par WhatsApp</a>
            <button type="button" id="copier">Copier la liste</button>
            <button type="button" class="danger" id="vider">Vider la liste</button>
          </div>
        </div>
        <div>
          <h2>À acheter <span class="discret">(${aAcheter.length})</span></h2>
          <ul class="liste-courses">${aAcheter.map(ligne).join("") || "<li class='discret'>Tout est dans le panier.</li>"}</ul>
          <form class="ajout-tag" id="ajout-extra">
            <input type="text" id="extra" placeholder="Ajouter un article (pain, lessive…)" aria-label="Ajouter un article">
            <button type="submit" class="discret-btn">Ajouter</button>
          </form>
          ${dansLePanier.length ? `<h3>Dans le panier <span class="discret">(${dansLePanier.length})</span></h3>
          <ul class="liste-courses">${dansLePanier.map(ligne).join("")}</ul>` : ""}
        </div>
      </div>` : `
      <div class="vide">
        <h2>La liste est vide</h2>
        <p>Sur une recette, touche « Ajouter aux courses » : ses ingrédients arrivent ici, regroupés avec ceux des autres recettes.</p>
        <a class="bouton principal" href="#/">Choisir des recettes</a>
      </div>`}
    </div></section>`;

  const $ = (s) => ctx.vue.querySelector(s);
  const refaire = () => { ecrire(l); pageCourses(ctx); majBoutonCourses(); };
  const texte = texteAPartager(aAcheter.map((a) => a.texte));
  if ($("#whatsapp")) $("#whatsapp").href = "https://wa.me/?text=" + encodeURIComponent(texte);

  ctx.vue.querySelector(".courses")?.addEventListener("change", (e) => {
    const cle = e.target.dataset?.cle;
    if (!cle) return;
    if (e.target.checked) l.coches = [...new Set([...l.coches, cle])]; else l.coches = l.coches.filter((c) => c !== cle);
    refaire();
  });
  ctx.vue.querySelector(".courses")?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const trouver = (id) => l.recettes.find((x) => x.id === id);
    if (b.dataset.retirer) { l.recettes = l.recettes.filter((x) => x.id !== b.dataset.retirer); refaire(); }
    else if (b.dataset.retirerExtra) { l.extras = l.extras.filter((t) => t !== b.dataset.retirerExtra); refaire(); }
    else if (b.dataset.plus) { trouver(b.dataset.plus).personnes++; refaire(); }
    else if (b.dataset.moins) { const x = trouver(b.dataset.moins); if (x.personnes > 1) { x.personnes--; refaire(); } }
  });
  $("#ajout-extra")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const t = $("#extra").value.trim();
    if (t) { l.extras.push(t); refaire(); }
  });
  $("#copier")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(texte); ctx.toast("Liste copiée."); }
    catch { ctx.toast("Copie impossible sur cet appareil."); }
  });
  $("#vider")?.addEventListener("click", () => {
    if (!confirm("Vider toute la liste de courses ?")) return;
    ecrire({ recettes: [], coches: [], extras: [] });
    pageCourses(ctx);
    majBoutonCourses();
  });
}
