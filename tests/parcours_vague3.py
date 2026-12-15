"""Livre de recettes (aperçu + PDF) et réimport d'une sauvegarde automatique (mode démo).
python3 tests/parcours_vague3.py [dossier_captures] [sauvegarde_auto.html]"""
import http.server, threading, functools, sys, pathlib, re, subprocess
from playwright.sync_api import sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
SITE = RACINE / "site"
SORTIE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/captures"); SORTIE.mkdir(parents=True, exist_ok=True)
AUTO = sys.argv[2] if len(sys.argv) > 2 else None
CONFIG_DEMO = re.sub(r'url: "[^"]*"', 'url: ""', re.sub(r'cle: "[^"]*"', 'cle: ""', (SITE / "config.js").read_text()))

class Gestion(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.split("?")[0].endswith("/config.js"):
            corps = CONFIG_DEMO.encode()
            self.send_response(200); self.send_header("Content-Type", "application/javascript"); self.send_header("Content-Length", str(len(corps))); self.end_headers(); self.wfile.write(corps)
        else: super().do_GET()
serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 8783), functools.partial(Gestion, directory=str(SITE)))
threading.Thread(target=serveur.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8783/"

erreurs = []
with sync_playwright() as p:
    nav = p.chromium.launch()
    ctx = nav.new_context(viewport={"width": 1280, "height": 900})
    ctx.route("https://fonts.googleapis.com/**", lambda r: r.abort())
    page = ctx.new_page()
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(URL); page.wait_for_selector(".carte")
    assert page.locator(".raccourcis a:has-text('Le livre')").count() == 1
    page.click(".raccourcis a:has-text('Le livre')"); page.wait_for_selector(".couverture")
    assert page.locator(".recette-livre").count() == 3 and page.locator(".intercalaire").count() == 3
    page.click("#l-cats button[data-c='Dessert']")
    page.wait_for_function("document.querySelectorAll('.recette-livre').length === 2")
    page.click("#l-cats button[data-c='Dessert']")
    page.wait_for_function("document.querySelectorAll('.recette-livre').length === 3")
    page.select_option("#l-langue", "en")
    page.wait_for_selector(".recette-livre h2:has-text('Sunday pancakes')")
    page.select_option("#l-unite", "metric")
    assert "190 g flour" in page.inner_text(".recette-livre[lang=en]")
    page.select_option("#l-langue", "fr"); page.select_option("#l-unite", "orig")
    page.wait_for_selector(".recette-livre h2:has-text('Pancakes du dimanche')")
    page.click(".sommaire a:has-text('Tajine')")
    assert page.url.endswith("#/livre"), page.url
    page.screenshot(path=f"{SORTIE}/v3-livre-ecran.png")
    page.emulate_media(media="print")
    page.pdf(path=f"{SORTIE}/v3-livre.pdf", format="A4", print_background=True)
    page.emulate_media(media="screen")
    pages = subprocess.run(["pdfinfo", f"{SORTIE}/v3-livre.pdf"], capture_output=True, text=True).stdout
    nb = int(re.search(r"Pages:\s+(\d+)", pages).group(1))
    assert nb == 8, f"{nb} pages"   # couverture + sommaire + 3 x (intercalaire + recette)
    subprocess.run(["pdftoppm", "-png", "-r", "40", f"{SORTIE}/v3-livre.pdf", f"{SORTIE}/v3-livre-page"], check=True)

    if AUTO:
        page.goto(URL + "#/sauvegarde"); page.set_input_files("#fichier", AUTO)
        page.wait_for_selector("#importer:not([hidden])"); page.click("#importer")
        page.wait_for_selector(".carte:has-text('Tajine') >> nth=0")
        page.goto(URL + "#/"); page.wait_for_selector(".carte")
        assert page.locator(".carte:has-text('Tajine')").count() == 2, "Tajine importé (en plus de l'exemple au nom différent)"
        page.click(".carte:text-is('Tajine'), .carte:has(h3:text-is('Tajine'))")
        page.wait_for_selector(".galerie"); page.wait_for_selector(".mots li")
        assert page.locator(".galerie .defile img").count() == 1 and "Lina" in page.inner_text(".mots")
    ctx.close(); nav.close()
serveur.shutdown()
print("ERREURS:", erreurs or "aucune")
