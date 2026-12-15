// =====================================================================
//  Les petits mots de la famille, sous chaque recette.
//  Écrire demande le « code famille » (une fois par appareil),
//  sauf pour les éditeurs. Les éditeurs peuvent supprimer un mot.
// =====================================================================
import { esc } from "./recettes.js";

const memo = (cle, v) => {
  try { if (v === undefined) return localStorage.getItem("tck-" + cle) || ""; if (v === null) localStorage.removeItem("tck-" + cle); else localStorage.setItem("tck-" + cle, v); }
  catch { /* navigation privée */ }
  return "";
};

const dateCourte = (iso) => {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
};

/** Remplit la zone #petits-mots de la page recette. */
export async function brancherPetitsMots(ctx, r) {
  const zone = document.getElementById("petits-mots");
  if (!zone) return;
  const mots = await ctx.S.listerMots(r.id).catch(() => null);
  if (mots === null || document.getElementById("petits-mots") !== zone) { zone.hidden = true; return; }

  const titre = ctx.CONFIG.titreFamille || "Les petits mots de la famille";
  const besoinCode = !ctx.S.editeur && !memo("code-famille");
  zone.hidden = false;
  zone.innerHTML = `
    <h2>${esc(titre)}</h2>
    ${mots.length ? `<ul class="mots">${mots.map((m) => `
      <li>
        <p>${esc(m.body)}</p>
        <small><b>${esc(m.author)}</b> · ${esc(dateCourte(m.created_at))}
          ${ctx.S.editeur ? ` · <button type="button" class="lien" data-suppr="${esc(m.id)}">Supprimer</button>` : ""}</small>
      </li>`).join("")}</ul>` : `<p class="discret">Pas encore de petit mot. Tu l'as testée ? Raconte !</p>`}
    <form id="form-mot" class="form-mot">
      <div class="rangee-mot">
        <div><label for="m-nom">Ton prénom</label><input type="text" id="m-nom" maxlength="40" required value="${esc(memo("prenom"))}" autocomplete="given-name"></div>
        <div${besoinCode ? "" : " hidden"}><label for="m-code">Code famille</label><input type="text" id="m-code" autocomplete="off" autocapitalize="none" placeholder="Demande-le à la famille"></div>
      </div>
      <label for="m-texte">Ton petit mot</label>
      <textarea id="m-texte" rows="3" maxlength="1000" required placeholder="Testée hier soir, j'ai mis un peu moins de sucre…"></textarea>
      <p class="erreur" id="m-erreur" hidden></p>
      <div class="pied-form"><button type="submit" class="principal" id="m-envoyer">Envoyer</button></div>
    </form>`;

  zone.querySelector("#form-mot").addEventListener("submit", async (e) => {
    e.preventDefault();
    const erreur = zone.querySelector("#m-erreur");
    const author = zone.querySelector("#m-nom").value.trim();
    const body = zone.querySelector("#m-texte").value.trim();
    const code = zone.querySelector("#m-code").value.trim() || memo("code-famille");
    if (!author || !body) { erreur.textContent = "Écris ton prénom et ton petit mot."; erreur.hidden = false; return; }
    if (!ctx.S.editeur && !code) { erreur.textContent = "Il faut le code famille."; erreur.hidden = false; return; }
    const b = zone.querySelector("#m-envoyer");
    b.disabled = true;
    try {
      await ctx.S.ajouterMot({ recipe_id: r.id, author, body, code });
      memo("prenom", author);
      if (code && !ctx.S.editeur) memo("code-famille", code);
      ctx.toast("Merci pour ton petit mot !");
      brancherPetitsMots(ctx, r);
    } catch (err) {
      if (err.message === "code_famille_incorrect") {
        memo("code-famille", null);
        zone.querySelector("#m-code").parentElement.hidden = false;
        erreur.textContent = "Ce code famille n'est pas le bon.";
      } else erreur.textContent = err.message === "trop_de_messages" ? "Beaucoup de messages en ce moment, réessaie dans quelques minutes." : "Envoi impossible pour le moment.";
      erreur.hidden = false;
      b.disabled = false;
    }
  });
  zone.querySelectorAll("[data-suppr]").forEach((b) => b.addEventListener("click", async () => {
    if (!confirm("Supprimer ce petit mot ?")) return;
    try { await ctx.S.supprimerMot(b.dataset.suppr); brancherPetitsMots(ctx, r); }
    catch { ctx.toast("Suppression impossible."); }
  }));
}
