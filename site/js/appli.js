// =====================================================================
//  Installer le site comme une appli sur le téléphone ou l'ordinateur,
//  et le garder lisible sans réseau (service worker : sw.js).
// =====================================================================
let invitation = null;   // proposée par Chrome / Edge / Android

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  invitation = e;
  document.querySelectorAll("[data-installer]").forEach((b) => (b.hidden = false));
});

export const estInstallee = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;

export function enregistrerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "https:" && location.hostname !== "localhost") return;
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

export function pageInstaller(ctx) {
  ctx.titrePage("Installer l'appli");
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /android/i.test(navigator.userAgent);
  ctx.vue.innerHTML = `
    <section class="entete-rubrique bande"><div class="cadre">
      <nav class="fil" aria-label="Fil d'Ariane"><a href="#/">Accueil</a><span aria-hidden="true">›</span><span aria-current="page">Installer l'appli</span></nav>
      <h1>Installer l'appli</h1>
      <p>Une icône ${ctx.CONFIG.nom ? `« ${ctx.CONFIG.nom} » ` : ""}sur l'écran d'accueil, le site en plein écran, et les recettes déjà ouvertes restent lisibles sans réseau.</p>
    </div></section>
    <section class="bande formulaire"><div class="cadre">
      ${estInstallee() ? `<p><b>C'est déjà fait :</b> tu utilises l'appli installée.</p>` : `
      <button type="button" class="principal" data-installer ${invitation ? "" : "hidden"} id="installer">Installer maintenant</button>
      <div class="bloc"${ios ? "" : ' style="opacity:.85"'}>
        <h2>iPhone et iPad</h2>
        <ol>
          <li>Ouvre ce site dans <b>Safari</b>.</li>
          <li>Touche le bouton <b>Partager</b> (le carré avec une flèche vers le haut).</li>
          <li>Choisis <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li>
        </ol>
      </div>
      <div class="bloc"${android ? "" : ' style="opacity:.85"'}>
        <h2>Android</h2>
        <ol>
          <li>Ouvre ce site dans <b>Chrome</b>.</li>
          <li>Touche le menu <b>⋮</b> en haut à droite.</li>
          <li>Choisis <b>Installer l'application</b> (ou <b>Ajouter à l'écran d'accueil</b>).</li>
        </ol>
      </div>
      <div class="bloc">
        <h2>Ordinateur</h2>
        <p>Dans Chrome ou Edge, clique sur l'icône d'installation à droite de la barre d'adresse.</p>
      </div>`}
    </div></section>`;
  ctx.vue.querySelector("#installer")?.addEventListener("click", async () => {
    if (!invitation) return;
    invitation.prompt();
    const { outcome } = await invitation.userChoice;
    invitation = null;
    if (outcome === "accepted") ctx.toast("Appli installée.");
  });
}
