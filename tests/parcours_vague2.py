"""Origine et carte, galerie, version anglaise, petits mots, sauvegarde enrichie (mode démo).
python3 tests/parcours_vague2.py [dossier_captures]"""
import http.server, threading, functools, sys, pathlib, re
from playwright.sync_api import sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
SITE = RACINE / "site"
SORTIE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/captures"); SORTIE.mkdir(parents=True, exist_ok=True)
CONFIG_DEMO = re.sub(r'url: "[^"]*"', 'url: ""', re.sub(r'cle: "[^"]*"', 'cle: ""', (SITE / "config.js").read_text()))
PHOTO = str(RACINE / "tests" / "photo-test.jpg")

class Gestion(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.split("?")[0].endswith("/config.js"):
            corps = CONFIG_DEMO.encode()
            self.send_response(200); self.send_header("Content-Type", "application/javascript"); self.send_header("Content-Length", str(len(corps))); self.end_headers(); self.wfile.write(corps)
        else: super().do_GET()
serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 8782), functools.partial(Gestion, directory=str(SITE)))
threading.Thread(target=serveur.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8782/"

erreurs = []
with sync_playwright() as p:
    nav = p.chromium.launch()
    for nom, taille, mobile in [("tel", {"width": 390, "height": 844}, True), ("ordi", {"width": 1280, "height": 860}, False)]:
        ctx = nav.new_context(viewport=taille, is_mobile=mobile, has_touch=mobile, accept_downloads=True)
        ctx.route("https://fonts.googleapis.com/**", lambda r: r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(f"{nom}: {e}"))
        page.on("dialog", lambda d: d.accept())
        page.goto(URL); page.wait_for_selector(".carte")

        # --- Carte du monde
        assert page.locator("#rubriques a.monde-lien").count() == 1, "lien Monde"
        page.click("#rubriques a.monde-lien"); page.wait_for_selector(".carte-monde svg")
        assert page.locator(".carte-monde a[data-c]").count() == 3, page.locator(".carte-monde a[data-c]").count()
        assert page.locator(".liste-pays a").count() == 3
        page.screenshot(path=f"{SORTIE}/{nom}-v2-monde.png", full_page=True)
        page.click(".liste-pays a:has-text('Maroc')"); page.wait_for_selector(".entete-rubrique h1:has-text('Maroc')")
        assert page.locator(".carte").count() == 1 and "Tajine" in page.inner_text(".carte")
        assert page.inner_text("#rubriques [aria-current]") == "Monde"

        # --- Version anglaise (recette d'exemple traduite)
        page.goto(URL + "#/recette/exemple-1"); page.wait_for_selector("#langues")
        page.click("#langues button[data-l=en]")
        page.wait_for_selector("h1:has-text('Sunday pancakes')")
        assert "Ingredients" in page.inner_text(".colonnes") and "1 ½ cups flour" in page.inner_text(".ingredients")
        page.click("#unites button[data-u=metric]")
        assert "190 g flour" in page.inner_text(".ingredients"), page.inner_text(".ingredients")
        page.click("#plus")
        assert "servings" in page.inner_text(".portions")
        page.screenshot(path=f"{SORTIE}/{nom}-v2-anglais.png", full_page=True)
        page.click("text=Mode cuisine"); page.wait_for_selector(".etape-grande")
        assert "Mix the flour" in page.inner_text("#e-texte"), "mode cuisine en anglais"
        page.click("text=✕ Quitter"); page.wait_for_selector("#langues")
        page.click("#langues button[data-l=fr]"); page.click("#unites button[data-u=orig]")
        page.wait_for_selector("h1:has-text('Pancakes du dimanche')")

        # --- Origine + galerie dans le formulaire
        page.goto(URL + "#/modifier/exemple-3"); page.wait_for_selector("#f-pays")
        page.fill("#f-pays", "ital"); page.press("#f-pays", "Enter")
        page.wait_for_selector("#origines button[data-c=IT]")
        page.set_input_files("#f-galerie", [PHOTO, PHOTO])
        page.wait_for_selector("#galerie figure >> nth=1")
        page.click("#galerie button[data-retirer-n='1']")
        assert page.locator("#galerie figure").count() == 1
        page.set_input_files("#f-galerie", [PHOTO])
        page.wait_for_selector("#galerie figure >> nth=1")
        page.screenshot(path=f"{SORTIE}/{nom}-v2-formulaire.png", full_page=True)
        page.click("#enregistrer"); page.wait_for_selector(".galerie")
        assert page.locator(".galerie .defile img").count() == 2
        assert page.locator(".tags-recette a.origine").count() == 2, page.inner_text(".tags-recette")
        page.click(".galerie .defile button >> nth=0")
        assert page.locator("#visionneuse[open]").count() == 1
        page.click("#visionneuse button"); assert page.locator("#visionneuse[open]").count() == 0

        # --- Petits mots (en démo, on est éditeur : pas de code demandé)
        page.wait_for_selector("#petits-mots:not([hidden]) #form-mot")
        assert page.locator("#m-code").is_hidden()
        page.fill("#m-nom", "Lina"); page.fill("#m-texte", "Testée hier, j'ai mis plus de cumin.")
        page.click("#m-envoyer"); page.wait_for_selector(".mots li")
        assert "Lina" in page.inner_text(".mots")
        page.screenshot(path=f"{SORTIE}/{nom}-v2-recette.png", full_page=True)

        # --- Sauvegarde complète puis réimport : galerie, origines et petits mots reviennent
        page.goto(URL + "#/sauvegarde")
        with page.expect_download() as dl:
            page.click("#telecharger")
        fichier = SORTIE / f"{nom}-v2-sauvegarde.html"; dl.value.save_as(fichier)
        contenu = fichier.read_text()
        assert contenu.count('class="galerie"') == 2 and "Origine : Inde, Italie" in contenu and "plus de cumin" in contenu, "sauvegarde enrichie"
        page.goto(URL + "#/recette/exemple-3"); page.wait_for_selector("#supprimer")
        page.click("#supprimer"); page.wait_for_selector(".carte")
        page.goto(URL + "#/sauvegarde"); page.set_input_files("#fichier", str(fichier))
        page.wait_for_selector("#importer:not([hidden])"); page.click("#importer")
        page.wait_for_selector(".carte:has-text('Soupe de lentilles')")
        page.click(".carte:has-text('Soupe de lentilles')"); page.wait_for_selector(".galerie")
        assert page.locator(".galerie .defile img").count() == 2 and page.locator(".tags-recette a.origine").count() == 2
        page.wait_for_selector(".mots li")
        assert "plus de cumin" in page.inner_text(".mots")

        # --- Import par lien : le champ existe (en démo, message clair)
        page.goto(URL + "#/importer"); page.wait_for_selector("#i-lien")
        page.fill("#i-lien", "https://exemple.fr/recette"); page.click("#lire")
        page.wait_for_selector("#toast:not([hidden])")
        assert "une fois le site en ligne" in page.inner_text("#toast")
        page.evaluate("localStorage.clear()")
        ctx.close()
    nav.close()
serveur.shutdown()
print("ERREURS:", erreurs or "aucune")
