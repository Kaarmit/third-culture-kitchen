"""Vérifie le mode Supabase avec un faux serveur Supabase local (lecture par un visiteur).
Usage : python3 tests/parcours_supabase.py /chemin/vers/supabase.esm.js"""
import http.server, threading, functools, json, sys, pathlib
from playwright.sync_api import sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
BUNDLE = pathlib.Path(sys.argv[1]).read_text()
appels = []

RECETTES = [{
    "id": "11111111-1111-1111-1111-111111111111", "title": "Couscous du vendredi", "category": "Plat", "serves": 6,
    "prep": "40 min", "cook": "2 h", "ingredients": ["1 kg de semoule", "2 cups de pois chiches"], "steps": ["Cuire à la vapeur."],
    "notes": "", "tags": ["Végétarien"], "photo_path": None, "conversions": None, "created_at": "2026-12-14T10:00:00Z", "updated_at": "2026-12-14T10:00:00Z",
}]

class FauxSupabase(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def entetes(self, code=200):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "*")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
    def do_OPTIONS(self): self.entetes(204)
    def do_GET(self):
        appels.append(("GET", self.path, self.headers.get("apikey")))
        if self.path.startswith("/rest/v1/recipes"): self.entetes(); self.wfile.write(json.dumps(RECETTES).encode())
        else: self.entetes(404); self.wfile.write(b"{}")
    def do_POST(self):
        appels.append(("POST", self.path, self.headers.get("apikey")))
        self.entetes(); self.wfile.write(b"false")

serveur_sb = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), FauxSupabase)
threading.Thread(target=serveur_sb.serve_forever, daemon=True).start()
gestion = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(RACINE / "site"))
gestion.log_message = lambda *a: None
serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 8767), gestion)
threading.Thread(target=serveur.serve_forever, daemon=True).start()

import re
config = re.sub(r'cle: "[^"]*"', 'cle: "cle-publique-test"',
                re.sub(r'url: "[^"]*"', 'url: "http://127.0.0.1:8766"', (RACINE / "site" / "config.js").read_text()))
erreurs = []
with sync_playwright() as p:
    nav = p.chromium.launch()
    page = nav.new_page(viewport={"width": 390, "height": 844})
    page.on("pageerror", lambda e: erreurs.append(str(e)))
    page.route("https://fonts.googleapis.com/**", lambda r: r.abort())
    page.route("https://cdn.jsdelivr.net/**", lambda r: r.fulfill(body=BUNDLE, content_type="application/javascript"))
    page.route("**/config.js", lambda r: r.fulfill(body=config, content_type="application/javascript"))
    page.goto("http://127.0.0.1:8767/")
    page.wait_for_selector(".carte:has-text('Couscous du vendredi')")
    assert page.locator("#bandeau-demo").is_hidden(), "pas de bandeau démo"
    assert page.locator("#nav a").count() == 0, "aucun bouton d'écriture pour un visiteur"
    assert page.locator(".hero .actions").is_hidden()
    assert "Connexion" in page.inner_text("#pied-liens")
    page.click("text=Couscous du vendredi")
    page.wait_for_selector(".ingredients")
    assert page.locator("#supprimer").count() == 0 and page.locator(".unites").count() == 0
    page.screenshot(path="/tmp/captures/supabase-visiteur.png", full_page=True)
    page.goto("http://127.0.0.1:8767/#/nouvelle")
    page.wait_for_selector("h1:has-text('Connexion')")
    page.click("#oubli")
    assert "Demande à Alex" in page.inner_text("#c-erreur"), "message mot de passe oublié"
    page.screenshot(path="/tmp/captures/supabase-connexion.png", full_page=True)
    nav.close()
serveur.shutdown(); serveur_sb.shutdown()
print("Appels au faux Supabase :", sorted({(m, c.split("?")[0]) for m, c, _ in appels}))
print("Clé envoyée :", {k for _, _, k in appels})
print("ERREURS:", erreurs or "aucune")
