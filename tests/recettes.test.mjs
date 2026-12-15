// Lancer avec : node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ajusterLigne, lireNombre, ecrireNombre, empreinte, conversionsAJour, contenuSelon,
  normaliserRecette, sauvegardeHtml, esc, normaliser,
} from "../site/js/recettes.js";

test("lire les quantités", () => {
  assert.equal(lireNombre("2"), 2);
  assert.equal(lireNombre("2,5"), 2.5);
  assert.equal(lireNombre("1/2"), 0.5);
  assert.equal(lireNombre("1 1/2"), 1.5);
  assert.equal(lireNombre("1 ½"), 1.5);
  assert.equal(lireNombre("1½"), 1.5);
  assert.equal(lireNombre("¾"), 0.75);
});

test("écrire les quantités", () => {
  assert.equal(ecrireNombre(1.5), "1,5");
  assert.equal(ecrireNombre(1.5, true), "1 ½");
  assert.equal(ecrireNombre(0.25, true), "¼");
  assert.equal(ecrireNombre(2, true), "2");
  assert.equal(ecrireNombre(333.33), "333");
});

test("ajuster les portions", () => {
  assert.equal(ajusterLigne("250 g de farine", 2), "500 g de farine");
  assert.equal(ajusterLigne("1 ½ cups de farine", 2), "3 cups de farine");
  assert.equal(ajusterLigne("1/2 cup de lait", 1.5), "¾ cup de lait");
  assert.equal(ajusterLigne("3 œufs", 2 / 3), "2 œufs");
  assert.equal(ajusterLigne("1,5 kg de poulet", 0.5), "0,75 kg de poulet");
  assert.equal(ajusterLigne("Sel, poivre", 2), "Sel, poivre");
  assert.equal(ajusterLigne("Pour la pâte :", 2), "Pour la pâte :");
  assert.equal(ajusterLigne("250 g de farine", 1), "250 g de farine");
});

test("conversions : valables seulement si la recette n'a pas changé", () => {
  const r = { ingredients: ["1 cup de lait"], steps: ["Chauffer à 350 °F"] };
  const metric = { ingredients: ["240 ml de lait"], steps: ["Chauffer à 180 °C"] };
  r.conversions = { key: empreinte(r), metric, us: { ingredients: r.ingredients, steps: r.steps } };
  assert.ok(conversionsAJour(r));
  assert.deepEqual(contenuSelon(r, "metric"), metric);
  assert.deepEqual(contenuSelon(r, "orig").ingredients, r.ingredients);
  r.ingredients = ["2 cups de lait"];
  assert.ok(!conversionsAJour(r));
  assert.deepEqual(contenuSelon(r, "metric").ingredients, ["2 cups de lait"]);
});

test("recettes de l'ancien carnet Claude reconnues", () => {
  const ancienne = { id: "x", title: " Tajine ", cat: "Plat", serves: "6", ingr: ["1 kg d'agneau"], steps: ["Mijoter"], notes: "", photo: "abc" };
  const r = normaliserRecette(ancienne, ["Plat", "Autre"]);
  assert.equal(r.title, "Tajine");
  assert.equal(r.category, "Plat");
  assert.equal(r.serves, 6);
  assert.deepEqual(r.ingredients, ["1 kg d'agneau"]);
  assert.equal(normaliserRecette({ title: "x", category: "Inconnue" }, ["Plat", "Autre"]).category, "Autre");
});

test("sauvegarde : texte échappé, données relisibles", () => {
  const r = { id: "1", title: "<script>alert(1)</script>", category: "Plat", ingredients: ["a</script>"], steps: [], notes: "" };
  const html = sauvegardeHtml([r], {}, { nom: "Third Culture Kid", titrePetitMot: "Le petit mot" });
  assert.ok(!html.includes("<script>alert"));
  const json = html.match(/<script type="application\/json" id="donnees">([\s\S]*?)<\/script>/)[1];
  assert.equal(JSON.parse(json)[0].ingredients[0], "a</script>");
});

test("outils texte", () => {
  assert.equal(esc(`<a href="x">'&'</a>`), "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  assert.equal(normaliser("Crème Brûlée"), "creme brulee");
});

test("tags : nettoyage et recherche sans accents", async () => {
  const { nettoyerTags, aLeTag } = await import("../site/js/recettes.js");
  assert.deepEqual(nettoyerTags([" végétarien", "#Rapide", "VÉGÉTARIEN", "", "bœuf"]), ["Végétarien", "Rapide", "Bœuf"]);
  assert.deepEqual(nettoyerTags("salade, viande"), ["Salade", "Viande"]);
  assert.equal(nettoyerTags(Array.from({ length: 20 }, (_, i) => "t" + i)).length, 12);
  assert.ok(aLeTag({ tags: ["Végétarien"] }, "vegetarien"));
  assert.ok(!aLeTag({}, "Viande"));
  assert.deepEqual(normaliserRecette({ title: "x", tags: ["poulet"] }).tags, ["Poulet"]);
});

test("minuteurs : durées repérées dans les étapes", async () => {
  const { dureesDansTexte, ecrireChrono } = await import("../site/js/recettes.js");
  const d = (t) => dureesDansTexte(t).map((x) => x.secondes);
  assert.deepEqual(d("Cuire 20 min puis reposer 1 h 15."), [1200, 4500]);
  assert.deepEqual(d("1h30 de cuisson, 10 à 15 minutes au four"), [5400, 600]);
  assert.deepEqual(d("Bake for 25 minutes"), [1500]);
  assert.deepEqual(d("Four à 180 °C, 2 œufs, 3 cm"), []);
  assert.equal(ecrireChrono(3909), "1:05:09");
  assert.equal(ecrireChrono(247), "4:07");
});

test("courses : mêmes ingrédients additionnés", async () => {
  const { fusionnerCourses } = await import("../site/js/recettes.js");
  const l = fusionnerCourses([
    { ligne: "250 g de farine", recette: "A" }, { ligne: "1 kg de farine", recette: "B" },
    { ligne: "3 œufs", recette: "A" }, { ligne: "2 oeufs", recette: "B" },
    { ligne: "20 cl de crème", recette: "A" }, { ligne: "Sel, poivre", recette: "A" }, { ligne: "Sel, poivre", recette: "B" },
    { ligne: "2 gousses d'ail", recette: "A" }, { ligne: "1 gousse d'ail", recette: "B" }, { ligne: "Pour la pâte :", recette: "A" },
  ]).map((x) => x.texte);
  assert.ok(l.includes("1,25 kg de farine"), l);
  assert.ok(l.includes("5 œufs"), l);
  assert.ok(l.includes("3 gousses d'ail"), l);
  assert.ok(l.includes("20 cl de crème"), l);
  assert.equal(l.filter((x) => x === "Sel, poivre").length, 1);
  assert.ok(!l.some((x) => x.includes("pâte")));
});

test("frigo : ingrédients trouvés", async () => {
  const { scoreFrigo } = await import("../site/js/recettes.js");
  const r = { ingredients: ["1 poulet", "2 courgettes", "1 citron confit", "Pour finir :", "Coriandre"] };
  assert.deepEqual(scoreFrigo(r, ["courgette", "citron", "tomate", "Poulet"]), { trouves: ["courgette", "citron", "Poulet"], total: 4 });
});
