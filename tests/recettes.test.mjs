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
