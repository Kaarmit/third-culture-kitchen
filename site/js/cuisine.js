// =====================================================================
//  Mode cuisine : étapes une par une en grand, écran toujours allumé,
//  ingrédients à cocher et minuteurs.
// =====================================================================
import { esc, estSousTitre, contenuPret, dureesDansTexte, ecrireChrono } from "./recettes.js";

const position = {};              // id de recette → étape affichée
const coches = {};                // id de recette → Set d'index d'ingrédients cochés
let verrou = null;                // « wake lock » : empêche la mise en veille

// ---------------------------------------------------------------------
// Écran allumé
// ---------------------------------------------------------------------
async function garderEcranAllume() {
  try {
    if ("wakeLock" in navigator && document.visibilityState === "visible") {
      verrou = await navigator.wakeLock.request("screen");
      verrou.addEventListener?.("release", () => { verrou = null; });
    }
  } catch { /* refusé (batterie faible…) : tant pis */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.body.classList.contains("mode-cuisine") && document.visibilityState === "visible" && !verrou) garderEcranAllume();
});

/** Appelé par le routeur quand on quitte le mode cuisine. */
export function quitterCuisine() {
  document.body.classList.remove("mode-cuisine");
  verrou?.release?.().catch(() => {});
  verrou = null;
}

// ---------------------------------------------------------------------
// Minuteurs (restent visibles en bas de l'écran, sur toutes les pages)
// ---------------------------------------------------------------------
const minuteurs = [];             // { id, libelle, recette, fin, restant, enPause, sonne }
let audio = null, horloge = null, sonnerie = null;

function deverrouillerSon() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch { audio = null; }
}

function bip() {
  if (!audio) return;
  const t = audio.currentTime;
  for (let k = 0; k < 3; k++) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "sine";
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t + k * 0.35);
    g.gain.exponentialRampToValueAtTime(0.4, t + k * 0.35 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + k * 0.35 + 0.25);
    o.connect(g).connect(audio.destination);
    o.start(t + k * 0.35);
    o.stop(t + k * 0.35 + 0.3);
  }
}

export function lancerMinuteur(libelle, secondes, recette) {
  deverrouillerSon();
  minuteurs.push({ id: Math.random().toString(36).slice(2), libelle, recette, fin: Date.now() + secondes * 1000, restant: secondes * 1000, enPause: false, sonne: false });
  dessinerMinuteurs();
  if (!horloge) horloge = setInterval(tic, 250);
}

function tic() {
  const maintenant = Date.now();
  for (const m of minuteurs) {
    if (m.enPause || m.sonne) continue;
    m.restant = m.fin - maintenant;
    if (m.restant <= 0) {
      m.sonne = true;
      navigator.vibrate?.([500, 200, 500, 200, 500]);
    }
  }
  const quelquUnSonne = minuteurs.some((m) => m.sonne);
  if (quelquUnSonne && !sonnerie) { bip(); sonnerie = setInterval(bip, 2000); }
  if (!quelquUnSonne && sonnerie) { clearInterval(sonnerie); sonnerie = null; }
  if (!minuteurs.length) { clearInterval(horloge); horloge = null; }
  dessinerMinuteurs();
}

function dessinerMinuteurs() {
  let zone = document.getElementById("minuteurs");
  if (!zone) {
    zone = document.createElement("div");
    zone.id = "minuteurs";
    zone.setAttribute("aria-live", "polite");
    document.body.append(zone);
    zone.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      const i = minuteurs.findIndex((m) => m.id === b.dataset.id);
      if (i < 0) return;
      const m = minuteurs[i];
      if (b.dataset.a === "stop") minuteurs.splice(i, 1);
      else if (b.dataset.a === "pause") {
        m.enPause = !m.enPause;
        if (!m.enPause) m.fin = Date.now() + m.restant;
      } else if (b.dataset.a === "plus") { m.fin += 60000; m.restant += 60000; m.sonne = false; }
      tic();
    });
  }
  zone.hidden = !minuteurs.length;
  document.body.style.setProperty("--nb-minuteurs", minuteurs.length || 1);
  zone.innerHTML = minuteurs.map((m) => `
    <div class="minuteur${m.sonne ? " sonne" : ""}">
      <div><b>${m.sonne ? "C'est prêt !" : ecrireChrono(m.restant / 1000)}</b><small>${esc(m.libelle)} · ${esc(m.recette)}</small></div>
      ${m.sonne ? "" : `<button type="button" data-id="${m.id}" data-a="pause">${m.enPause ? "Reprendre" : "Pause"}</button>`}
      <button type="button" data-id="${m.id}" data-a="plus">+1 min</button>
      <button type="button" data-id="${m.id}" data-a="stop" class="${m.sonne ? "principal" : ""}">${m.sonne ? "Arrêter" : "✕"}</button>
    </div>`).join("");
}

// ---------------------------------------------------------------------
// La page
// ---------------------------------------------------------------------
export function pageCuisine(ctx, id) {
  if (ctx.pasEncoreCharge()) return;
  const r = ctx.recettes.find((x) => x.id === id);
  if (!r) { location.hash = "#/"; return; }
  ctx.titrePage(`En cuisine : ${r.title}`);
  const { ingredients, steps } = contenuPret(r, { unite: ctx.uniteDe(r), personnes: ctx.portionsDe(r), langue: ctx.langueDe(r) });
  const cochees = (coches[id] ||= new Set());
  let i = Math.min(position[id] ?? 0, Math.max(0, steps.length - 1));

  document.body.classList.add("mode-cuisine");
  garderEcranAllume();

  ctx.vue.innerHTML = `
    <section class="cuisine">
      <div class="cuisine-haut">
        <a class="bouton discret-btn" href="#/recette/${esc(id)}">✕ Quitter</a>
        <h1>${esc(r.title)}</h1>
      </div>
      <div class="onglets" role="tablist">
        <button type="button" role="tab" id="o-etapes" aria-selected="true">Étapes</button>
        <button type="button" role="tab" id="o-ingr" aria-selected="false">Ingrédients <span id="o-compte"></span></button>
      </div>
      <div id="p-ingr" hidden>
        ${ctx.portionsDe(r) ? `<p class="discret">Pour ${ctx.portionsDe(r)} personnes</p>` : ""}
        <ul class="coches">${ingredients.map((l, k) => estSousTitre(l)
          ? `<li class="sous">${esc(l.replace(/:\s*$/, ""))}</li>`
          : `<li><label><input type="checkbox" data-k="${k}"${cochees.has(k) ? " checked" : ""}><span>${esc(l)}</span></label></li>`).join("")}</ul>
      </div>
      <div id="p-etapes">
        ${steps.length ? `
        <div class="etape-grande" id="etape">
          <p class="num" id="e-num"></p>
          <p class="texte" id="e-texte"></p>
          <div class="durees" id="e-durees"></div>
        </div>
        <div class="cuisine-nav">
          <button type="button" id="prec">← Précédente</button>
          <button type="button" class="principal" id="suiv">Suivante →</button>
        </div>
        <ol class="toutes-etapes" id="toutes"></ol>` : `<p>Cette recette n'a pas encore d'étapes.</p>`}
      </div>
    </section>`;

  const $ = (s) => ctx.vue.querySelector(s);
  const majCompte = () => {
    const total = ingredients.filter((l) => !estSousTitre(l)).length;
    $("#o-compte").textContent = `(${cochees.size}/${total})`;
  };
  majCompte();

  function montrer(n) {
    if (!steps.length) return;
    i = Math.max(0, Math.min(steps.length - 1, n));
    position[id] = i;
    $("#e-num").textContent = `Étape ${i + 1} sur ${steps.length}`;
    $("#e-texte").textContent = steps[i];
    $("#e-durees").innerHTML = dureesDansTexte(steps[i]).map((d) =>
      `<button type="button" data-s="${d.secondes}" data-l="${esc(d.libelle)}">⏱ Minuteur ${esc(d.libelle)}</button>`).join("");
    $("#prec").disabled = i === 0;
    $("#suiv").textContent = i === steps.length - 1 ? "Terminé ✓" : "Suivante →";
    $("#toutes").innerHTML = steps.map((s, k) => `<li${k === i ? ' aria-current="step"' : ""}><button type="button" data-k="${k}">${esc(s)}</button></li>`).join("");
  }
  montrer(i);

  const onglet = (etapes) => {
    $("#o-etapes").setAttribute("aria-selected", etapes);
    $("#o-ingr").setAttribute("aria-selected", !etapes);
    $("#p-etapes").hidden = !etapes;
    $("#p-ingr").hidden = etapes;
  };
  $("#o-etapes").onclick = () => onglet(true);
  $("#o-ingr").onclick = () => onglet(false);
  $("#p-ingr").addEventListener("change", (e) => {
    const k = Number(e.target.dataset.k);
    if (e.target.checked) cochees.add(k); else cochees.delete(k);
    majCompte();
  });
  if (!steps.length) return;
  $("#prec").onclick = () => montrer(i - 1);
  $("#suiv").onclick = () => {
    if (i < steps.length - 1) montrer(i + 1);
    else { ctx.toast("Bon appétit !"); location.hash = "#/recette/" + id; }
  };
  $("#toutes").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { montrer(Number(b.dataset.k)); window.scrollTo(0, 0); } });
  $("#e-durees").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { lancerMinuteur(b.dataset.l, Number(b.dataset.s), r.title); ctx.toast(`Minuteur de ${b.dataset.l} lancé.`); }
  });

  // Glisser du doigt pour changer d'étape
  let x0 = null;
  const etape = $("#etape");
  etape.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  etape.addEventListener("touchend", (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 60) montrer(i + (dx < 0 ? 1 : -1));
  });
}

// Flèches du clavier (ordinateur)
document.addEventListener("keydown", (e) => {
  if (!document.body.classList.contains("mode-cuisine") || e.target.closest?.("input, textarea")) return;
  if (e.key === "ArrowRight") document.getElementById("suiv")?.click();
  if (e.key === "ArrowLeft") document.getElementById("prec")?.click();
});
