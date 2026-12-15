"""Parcours complet du site en mode démo (python3 tests/parcours.py).
Lance un petit serveur local, ouvre le site dans Chromium et prend des captures."""
import http.server, threading, functools, os, sys, pathlib
from playwright.sync_api import sync_playwright

RACINE = pathlib.Path(__file__).resolve().parent.parent
SITE = RACINE / "site"
SORTIE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/captures")
SORTIE.mkdir(parents=True, exist_ok=True)

gestion = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
gestion.log_message = lambda *a: None
serveur = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), gestion)
threading.Thread(target=serveur.serve_forever, daemon=True).start()
URL = "http://127.0.0.1:8765/"
# Le test tourne toujours en mode démo, même si config.js pointe vers le vrai Supabase.
import re
CONFIG_DEMO = re.sub(r'url: "[^"]*"', 'url: ""', re.sub(r'cle: "[^"]*"', 'cle: ""', (SITE / "config.js").read_text()))

erreurs = []
with sync_playwright() as p:
    nav = p.chromium.launch()
    for nom, taille, mobile in [("ordi", {"width": 1280, "height": 860}, False), ("tel", {"width": 390, "height": 844}, True)]:
        ctx = nav.new_context(viewport=taille, is_mobile=mobile, has_touch=mobile, accept_downloads=True, color_scheme="light")
        # Les polices Google ne sont pas joignables ici : on coupe pour ne pas attendre.
        ctx.route("https://fonts.googleapis.com/**", lambda r: r.abort())
        ctx.route("**/config.js", lambda r: r.fulfill(body=CONFIG_DEMO, content_type="application/javascript"))
        page = ctx.new_page()
        page.on("pageerror", lambda e: erreurs.append(f"{nom}: {e}"))
        page.on("console", lambda m: m.type == "error" and "fonts.googleapis" not in m.text and "ERR_FAILED" not in m.text and erreurs.append(f"{nom} console: {m.text}"))
        page.on("dialog", lambda d: d.accept())

        page.goto(URL)
        page.wait_for_selector(".carte")
        page.screenshot(path=f"{SORTIE}/{nom}-1-accueil.png", full_page=True)

        # Recherche sans accent
        page.fill("#recherche", "lentilles")
        assert page.locator(".carte").count() == 1, "recherche"
        page.fill("#recherche", "")

        # Recette en cups : mesures et portions
        page.click("text=Pancakes du dimanche")
        page.wait_for_selector(".ingredients")
        assert page.locator("#unites button").count() == 3, "boutons de mesures"
        page.click("text=Françaises (g, ml, °C)")
        assert "190 g de farine" in page.inner_text(".ingredients"), "conversion métrique"
        page.click("#plus"); page.click("#plus"); page.click("#plus"); page.click("#plus")
        assert "380 g de farine" in page.inner_text(".ingredients"), "portions x2"
        page.screenshot(path=f"{SORTIE}/{nom}-2-recette-metrique.png", full_page=True)
        page.click("text=Telles qu'écrites")
        assert "3 cups de farine" in page.inner_text(".ingredients"), "portions en cups"

        # Nouvelle recette avec photo
        page.goto(URL + "#/nouvelle")
        page.wait_for_selector("#f-titre")
        page.fill("#f-titre", "Msemen de Maman")
        page.select_option("#f-cat", "Pâtisserie")
        page.fill("#f-pers", "8")
        page.fill("#f-ingr", "Pour la pâte :\n500 g de semoule fine\n1/2 cup d'eau tiède\nPour plier :\n100 g de beurre mou")
        page.fill("#f-etapes", "Pétrir 10 minutes.\nÉtaler très finement, plier en carré.")
        page.fill("#f-mot", "Toujours à la poêle en fonte.")
        page.click("#choix-tags button[data-t='Végétarien']")
        page.fill("#f-tag", "couscous")
        page.press("#f-tag", "Enter")
        assert page.locator("#choix-tags button[aria-pressed=true]").count() == 2, "tags cochés"
        page.set_input_files("#f-photo", str(RACINE / "tests" / "photo-test.jpg"))
        page.wait_for_selector("#apercu img")
        page.screenshot(path=f"{SORTIE}/{nom}-3-editeur.png", full_page=True)
        page.click("#enregistrer")
        page.wait_for_selector("h1:has-text('Msemen de Maman')")
        assert page.locator(".ingredients li.sous").count() == 2, "sous-titres"
        assert page.inner_text("#tags-recette").split() == ["Végétarien", "Couscous"], page.inner_text("#tags-recette")
        page.screenshot(path=f"{SORTIE}/{nom}-4-nouvelle-recette.png", full_page=True)

        # Fil d'Ariane, page de tag, tuiles, page de catégorie, barre de rubriques
        assert page.inner_text(".fil").split("›")[1].strip() == "Pâtisseries", page.inner_text(".fil")
        page.click("#tags-recette a:has-text('Couscous')")
        page.wait_for_selector(".entete-rubrique h1:has-text('Couscous')")
        assert page.locator(".carte").count() == 1, "page de tag"
        page.click(".fil a:has-text('Accueil')")
        page.wait_for_selector(".tuile")
        assert page.locator(".tuile").count() == 4, page.locator(".tuile").count()
        page.screenshot(path=f"{SORTIE}/{nom}-4b-accueil-tuiles.png", full_page=True)
        page.click(".tuile:has-text('Plats')")
        page.wait_for_selector(".entete-rubrique h1:has-text('Plats')")
        assert page.locator(".carte").count() == 1, "page de catégorie"
        assert page.inner_text("#rubriques [aria-current]") == "Plats"
        page.click("#rubriques a:has-text('Soupes')")
        page.wait_for_selector(".entete-rubrique h1:has-text('Soupes')")
        page.click("#rubriques a:has-text('Toutes')")
        page.wait_for_selector(".tuile")
        page.click("#filtre-tags button[data-t='Végétarien']")
        assert page.locator(".carte").count() == 3, "filtre tag sur l'accueil"
        page.click("#filtre-tags button[data-t='Végétarien']")
        page.fill("#recherche", "vegan")
        assert page.locator(".carte").count() == 1, "recherche dans les tags"
        page.fill("#recherche", "")
        page.goto(URL + "#/tag/vegetarien")
        page.wait_for_selector("#filtre-cats:not([hidden])")
        page.screenshot(path=f"{SORTIE}/{nom}-4c-page-tag.png", full_page=True)
        page.goto(URL)
        page.wait_for_selector(".carte")
        page.click(".carte:has-text('Msemen de Maman')")
        page.wait_for_selector(".ingredients")

        # Modifier puis annuler : la confirmation doit apparaître (acceptée automatiquement)
        page.click("text=Modifier")
        page.fill("#f-titre", "Msemen de Maman (modifié)")
        page.click("text=Annuler")
        page.wait_for_selector("h1:has-text('Msemen de Maman')")

        # Sauvegarde puis réimport après suppression
        page.goto(URL + "#/sauvegarde")
        with page.expect_download() as dl:
            page.click("#telecharger")
        fichier = SORTIE / f"{nom}-sauvegarde.html"
        dl.value.save_as(fichier)
        contenu = fichier.read_text()
        assert "Msemen de Maman" in contenu and "data:image/jpeg;base64," in contenu, "sauvegarde complète"

        page.goto(URL)
        page.wait_for_selector(".carte")
        page.click("text=Msemen de Maman")
        page.click("#supprimer")
        page.wait_for_selector(".carte")
        assert page.locator("text=Msemen de Maman").count() == 0, "suppression"
        page.goto(URL + "#/sauvegarde")
        page.set_input_files("#fichier", str(fichier))
        page.wait_for_selector("#importer:not([hidden])")
        assert "1 à importer" in page.inner_text("#resume"), page.inner_text("#resume")
        page.click("#importer")
        page.wait_for_selector(".carte:has-text('Msemen de Maman') img")
        page.screenshot(path=f"{SORTIE}/{nom}-5-apres-reimport.png", full_page=True)

        # Ancien carnet Claude
        page.goto(URL + "#/sauvegarde")
        page.set_input_files("#fichier", str(RACINE / "tests" / "ancien-carnet.html"))
        page.wait_for_selector("#importer:not([hidden])")
        page.click("#importer")
        page.wait_for_selector(".carte:has-text('Tarte à la rhubarbe')")

        # Import (indisponible en démo) et connexion
        page.goto(URL + "#/importer")
        page.screenshot(path=f"{SORTIE}/{nom}-6-importer.png", full_page=True)

        # Mode sombre
        page.emulate_media(color_scheme="dark")
        page.goto(URL)
        page.wait_for_selector(".carte")
        page.screenshot(path=f"{SORTIE}/{nom}-7-sombre.png")
        page.evaluate("localStorage.clear()")
        ctx.close()
    nav.close()
serveur.shutdown()
print("ERREURS:", erreurs if erreurs else "aucune")
