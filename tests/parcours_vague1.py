"""Mode cuisine, minuteurs, courses, hasard, frigo, appli installable (mode démo).
python3 tests/parcours_vague1.py [dossier_captures]"""
import http.server, threading, functools, sys, pathlib, re
from playwright.sync_api import sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
SITE = RACINE / "site"
SORTIE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/captures"); SORTIE.mkdir(parents=True, exist_ok=True)
CONFIG_DEMO = re.sub(r'url: "[^"]*"', 'url: ""', re.sub(r'cle: "[^"]*"', 'cle: ""', (SITE / "config.js").read_text()))

class Gestion(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        if self.path.split("?")[0].endswith("/config.js"):
            corps = CONFIG_DEMO.encode()
            self.send_response(200); self.send_header("Content-Type", "application/javascript"); self.send_header("Content-Length", str(len(corps))); self.end_headers(); self.wfile.write(corps)
        else: super().do_GET()
serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 8781), functools.partial(Gestion, directory=str(SITE)))
threading.Thread(target=serveur.serve_forever, daemon=True).start()
URL = "http://localhost:8781/"   # « localhost » : le service worker y est autorisé

erreurs = []
with sync_playwright() as p:
    nav = p.chromium.launch()
    for nom, taille, mobile in [("tel", {"width": 390, "height": 844}, True), ("ordi", {"width": 1280, "height": 860}, False)]:
        ctx = nav.new_context(viewport=taille, is_mobile=mobile, has_touch=mobile)
        ctx.route("https://fonts.googleapis.com/**", lambda r: r.abort())
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(f"{nom}: {e}"))
        page.on("dialog", lambda d: d.accept())
        page.goto(URL); page.wait_for_selector(".carte")
        assert page.locator(".raccourcis a:visible").count() == 4, "raccourcis"

        # --- Mode cuisine
        page.click(".carte:has-text('Tajine')"); page.wait_for_selector(".actions-haut")
        page.click("text=Mode cuisine"); page.wait_for_selector(".etape-grande")
        assert page.locator(".entete").is_hidden(), "en-tête caché"
        assert "Étape 1 sur 4" in page.inner_text("#e-num")
        page.click("#suiv")
        assert "Étape 2 sur 4" in page.inner_text("#e-num")
        assert page.locator("#e-durees button").count() == 1, page.inner_text("#e-durees")
        page.click("#e-durees button")
        page.wait_for_selector(".minuteur")
        assert page.inner_text(".minuteur b").startswith(("1:00:00", "59:5")), page.inner_text(".minuteur b")
        page.click("#o-ingr")
        page.locator("#p-ingr input").nth(0).check()
        assert "(1/9)" in page.inner_text("#o-compte"), page.inner_text("#o-compte")
        page.screenshot(path=f"{SORTIE}/{nom}-v1-cuisine-ingredients.png")
        page.click("#o-etapes")
        page.screenshot(path=f"{SORTIE}/{nom}-v1-cuisine.png")
        page.click("text=✕ Quitter"); page.wait_for_selector(".ingredients")
        assert page.locator(".entete").is_visible() and page.locator(".minuteur").is_visible(), "minuteur toujours là"
        page.click(".minuteur button[data-a=stop]")
        assert page.locator("#minuteurs").is_hidden()

        # --- Courses
        page.click("#courses")
        assert "Courses · 1" in page.inner_text("#bouton-courses")
        page.goto(URL + "#/recette/exemple-3"); page.wait_for_selector("#courses")
        page.click("#plus")      # 5 personnes au lieu de 4
        page.click("#courses")
        page.click("#bouton-courses"); page.wait_for_selector(".liste-courses")
        texte = page.inner_text(".liste-courses")
        assert "313 g de lentilles corail" in texte and "1,25 l de bouillon" in texte, texte
        avant = page.locator(".liste-courses").first.locator("li").count()
        page.locator(".liste-courses input").first.click()
        page.wait_for_selector("h3:has-text('Dans le panier')")
        assert page.locator(".liste-courses").first.locator("li").count() == avant - 1
        page.fill("#extra", "Pain"); page.press("#extra", "Enter")
        page.wait_for_selector(".liste-courses li:has-text('Pain')")
        assert "wa.me" in page.get_attribute("#whatsapp", "href") and "Pain" in page.get_attribute("#whatsapp", "href")
        page.screenshot(path=f"{SORTIE}/{nom}-v1-courses.png", full_page=True)
        page.click("[data-retirer='exemple-3']")
        page.wait_for_selector(".choisies li >> nth=0")
        assert page.locator(".choisies li").count() == 1

        # --- Hasard
        page.goto(URL + "#/hasard"); page.wait_for_selector(".carte-hasard")
        premier = page.inner_text(".carte-hasard h2")
        page.click("#encore")
        assert page.inner_text(".carte-hasard h2") != premier, "une autre idée"
        page.click("#h-cats button[data-c='Soupe']")
        assert "lentilles" in page.inner_text(".carte-hasard h2").lower()
        page.screenshot(path=f"{SORTIE}/{nom}-v1-hasard.png", full_page=True)

        # --- Frigo
        page.goto(URL + "#/frigo"); page.wait_for_selector("#f-mot")
        page.fill("#f-mot", "lentilles, carottes, citron"); page.press("#f-mot", "Enter")
        page.wait_for_selector(".frigo-score")
        assert "Soupe de lentilles" in page.locator(".carte").first.inner_text()
        assert "2 sur 6" in page.locator(".frigo-score").first.inner_text(), page.locator(".frigo-score").first.inner_text()
        page.screenshot(path=f"{SORTIE}/{nom}-v1-frigo.png", full_page=True)

        # --- Appli : page d'installation, puis le site sans réseau
        page.goto(URL + "#/installer"); page.wait_for_selector("h1:has-text('Installer')")
        page.goto(URL); page.wait_for_selector(".carte")
        page.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller !== null || (location.reload(), false)", timeout=15000) if False else None
        page.evaluate("navigator.serviceWorker.ready")
        page.reload(); page.wait_for_selector(".carte")
        assert page.evaluate("!!navigator.serviceWorker.controller"), "service worker actif"
        ctx.set_offline(True)
        page.reload(); page.wait_for_selector(".carte", timeout=10000)
        page.click(".carte:has-text('Pancakes')"); page.wait_for_selector(".ingredients")
        ctx.set_offline(False)
        page.screenshot(path=f"{SORTIE}/{nom}-v1-accueil.png", full_page=False)
        ctx.close()
    nav.close()
serveur.shutdown()
print("ERREURS:", erreurs or "aucune")
