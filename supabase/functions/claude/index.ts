// =====================================================================
//  Third Culture Kitchen — fonction « claude »
//  Lit une recette (photos et/ou texte) et convertit les mesures.
//  Seuls les éditeurs connectés peuvent l'appeler : la clé Anthropic
//  reste ici, côté serveur, et n'est jamais envoyée au navigateur.
//
//  Secrets à définir dans Supabase > Edge Functions > Secrets :
//    ANTHROPIC_API_KEY   (obligatoire ; ANTHROPIC_API_KEY_FOREVER est aussi accepté)
//    CLAUDE_MODEL        (facultatif, par défaut claude-sonnet-5-5)
// =====================================================================

const MODEL = Deno.env.get("CLAUDE_MODEL") || "claude-sonnet-5-5";
const API_KEY = Deno.env.get("ANTHROPIC_API_KEY") || Deno.env.get("ANTHROPIC_API_KEY_FOREVER") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------------------------------------------------------------------
// La personne qui appelle est-elle éditrice ? (on demande à la base)
// ---------------------------------------------------------------------
async function isEditor(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") || "";
  const apikey = req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!auth.startsWith("Bearer ") || !apikey) return false;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_editor`, {
    method: "POST",
    headers: { Authorization: auth, apikey, "Content-Type": "application/json" },
    body: "{}",
  });
  return r.ok && (await r.json()) === true;
}

// ---------------------------------------------------------------------
// Appel à Claude, réponse attendue en JSON
// ---------------------------------------------------------------------
type Img = { media_type: string; data: string };

async function askClaude(prompt: string, images: Img[] = []) {
  const content = [
    ...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } })),
    { type: "text", text: prompt },
  ];
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({ model: MODEL, max_tokens: 4096, messages: [{ role: "user", content }] }),
  });
  if (!r.ok) {
    const detail = await r.text();
    console.error("Erreur API Anthropic", r.status, detail);
    throw new Error(r.status === 429 ? "trop_de_demandes" : r.status === 401 || r.status === 403 ? "cle_invalide" : "erreur_claude");
  }
  const data = await r.json();
  const text: string = (data.content || []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text).join("");
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("reponse_illisible");
  return JSON.parse(text.slice(start, end + 1));
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : [];

// ---------------------------------------------------------------------
// Lire une recette
// ---------------------------------------------------------------------
async function importRecipe(body: { text?: string; images?: Img[]; categories?: string[]; tags?: string[]; source?: string }) {
  const text = String(body.text || "").slice(0, 20000);
  const images = (body.images || [])
    .filter((i) => ["image/jpeg", "image/png", "image/webp"].includes(i?.media_type) && typeof i.data === "string")
    .slice(0, 4);
  if (!text && !images.length) throw new Error("rien_a_lire");
  const cats = strings(body.categories).slice(0, 30);
  const tagsConnus = strings(body.tags).slice(0, 80);

  const prompt = `Tu reçois une recette de cuisine${images.length ? " en photo (fiche manuscrite, page de carnet ou de livre)" : ""}${text ? (images.length ? " et en texte" : " en texte") : ""}.
Retranscris-la fidèlement, sans rien inventer ni ajouter. Garde la langue d'origine pour le titre si c'est un nom de plat (ex. « Pastilla », « Mac and cheese »), mais écris tout le reste en français.
Garde les quantités, unités et températures EXACTEMENT telles qu'écrites (cups, °F, g, ml… sans rien convertir).
Si l'image contient plusieurs recettes, ne prends que la première.

Réponds UNIQUEMENT avec un objet JSON de cette forme :
{"title": "nom du plat",
 "category": "${cats.length ? "une de : " + cats.join(", ") : "catégorie courte"}",
 "serves": nombre de personnes ou 0 si non indiqué,
 "prep": "temps de préparation, ex. 20 min, ou chaîne vide",
 "cook": "temps de cuisson, ou chaîne vide",
 "ingredients": ["un ingrédient par élément ; un sous-titre de partie se termine par ' :'"],
 "steps": ["une étape par élément"],
 "notes": "astuces ou remarques écrites sur la fiche, sinon chaîne vide",
 "tags": ["0 à 5 tags courts qui décrivent le plat (régime, ingrédient principal, type de plat…)${tagsConnus.length ? ", choisis de préférence parmi : " + tagsConnus.join(", ") : ""}"],
 "origins": ["0 à 2 codes pays ISO à deux lettres d'où vient le plat, seulement si c'est clair (ex. MA pour un tajine, IT pour des lasagnes), sinon liste vide"]}
${text ? "\nTexte de la recette :\n" + text : ""}`;

  const r = await askClaude(prompt, images);
  const out = {
    title: String(r.title || "").trim(),
    category: cats.includes(r.category) ? r.category : (cats.at(-1) || String(r.category || "")),
    serves: Math.max(0, parseInt(r.serves) || 0),
    prep: String(r.prep || "").trim(),
    cook: String(r.cook || "").trim(),
    ingredients: strings(r.ingredients),
    steps: strings(r.steps),
    notes: String(r.notes || "").trim(),
    tags: strings(r.tags).map((t) => t.slice(0, 30)).slice(0, 5),
    origins: strings(r.origins).map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 2),
  };
  if (!out.title) throw new Error("reponse_illisible");
  return out;
}

// ---------------------------------------------------------------------
// Convertir les mesures (métrique ou américain)
// ---------------------------------------------------------------------
async function convert(body: { ingredients?: unknown; steps?: unknown; target?: string }) {
  const ingredients = strings(body.ingredients).slice(0, 150);
  const steps = strings(body.steps).slice(0, 150);
  const target = body.target === "us" ? "us" : "metric";
  const system = target === "us"
    ? "américain : cups, tablespoons (c. à soupe), teaspoons (c. à café), oz, lb, °F"
    : "français / métrique : g, kg, ml, cl, l, c. à soupe, c. à café, °C";

  const prompt = `Convertis les mesures de cette recette dans le système ${system}.
Règles :
- Rends exactement le même nombre de lignes, dans le même ordre, en français. Ne change que les quantités, les unités et les températures ; ne reformule rien d'autre.
- Entre poids et volume, utilise la densité réelle de chaque ingrédient (ex. 1 cup de farine ≈ 125 g, de sucre ≈ 200 g, de sucre roux ≈ 220 g, de beurre ≈ 227 g, de riz ≈ 185 g, de liquide ≈ 240 ml).
- Arrondis à des valeurs pratiques : en américain ½, ⅓, ¼, ¾, 1 ½ cup… ; en métrique au 5 g ou 5 ml près (au gramme près sous 20 g).
- Températures de four : arrondis (350 °F ↔ 180 °C, 400 °F ↔ 200 °C…).
- Laisse telles quelles les lignes déjà dans ce système, celles sans quantité, les nombres de pièces (3 œufs, 2 gousses d'ail) et les sous-titres qui finissent par « : ».
- La quantité reste en début de ligne quand elle y était.

Réponds UNIQUEMENT avec le JSON {"ingredients": [...], "steps": [...]}.

Recette : ${JSON.stringify({ ingredients, steps })}`;

  const r = await askClaude(prompt);
  const out = { ingredients: strings(r.ingredients), steps: strings(r.steps) };
  // Sécurité : si Claude a perdu ou ajouté des lignes, on garde l'original.
  if (out.ingredients.length !== ingredients.length) out.ingredients = ingredients;
  if (out.steps.length !== steps.length) out.steps = steps;
  return out;
}

// ---------------------------------------------------------------------
// Traduire une recette en anglais (toutes les versions de mesures d'un coup)
// ---------------------------------------------------------------------
type Variante = { ingredients: string[]; steps: string[] };
async function translate(body: { title?: string; notes?: string; orig?: Variante; metric?: Variante | null; us?: Variante | null }) {
  const propre = (v?: Variante | null) => (v ? { ingredients: strings(v.ingredients).slice(0, 150), steps: strings(v.steps).slice(0, 150) } : null);
  const entree = { title: String(body.title || "").slice(0, 200), notes: String(body.notes || "").slice(0, 4000), orig: propre(body.orig), metric: propre(body.metric), us: propre(body.us) };
  if (!entree.title || !entree.orig) throw new Error("rien_a_lire");

  const prompt = `Translate this family recipe from French into natural, warm English, as an English-speaking home cook would write it.
Rules:
- Keep exactly the same structure: same keys, same number of lines in every list, same order.
- Do not convert or change any quantity or temperature. Translate unit words naturally (c. à soupe → tbsp, c. à café → tsp, pincée → pinch, gousse → clove), keep g, kg, ml, cl, l, °C, °F, cups as they are.
- Keep dish names that are proper names (Tajine, Msemen, Pastilla, Couscous…) untranslated, but translate the rest of the title.
- Lines ending with " :" are subheadings: translate them and end them with ":".
- "metric" and "us" may be null: keep them null.

Reply ONLY with the JSON object, same shape as the input.

${JSON.stringify(entree)}`;
  const r = await askClaude(prompt);
  const meme = (src: Variante | null, dst: unknown): Variante | null => {
    if (!src) return null;
    const d = dst as Variante | undefined;
    const ingredients = strings(d?.ingredients), steps = strings(d?.steps);
    return ingredients.length === src.ingredients.length && steps.length === src.steps.length ? { ingredients, steps } : null;
  };
  const orig = meme(entree.orig, r.orig);
  if (!orig) throw new Error("reponse_illisible");
  return { title: String(r.title || entree.title).trim(), notes: String(r.notes ?? "").trim(), orig, metric: meme(entree.metric, r.metric), us: meme(entree.us, r.us) };
}

// ---------------------------------------------------------------------
// Importer depuis l'adresse d'une page de recette
// ---------------------------------------------------------------------
function texteDepuisHtml(html: string) {
  return html
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

/** Cherche une recette au format schema.org (JSON-LD), que la plupart des sites de cuisine publient. */
function recetteJsonLd(html: string): string | null {
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let donnees: unknown;
    try { donnees = JSON.parse(m[1].trim()); } catch { continue; }
    const pile: unknown[] = [donnees];
    while (pile.length) {
      const x = pile.pop() as Record<string, unknown> | null;
      if (!x || typeof x !== "object") continue;
      if (Array.isArray(x)) { pile.push(...x); continue; }
      const type = x["@type"];
      if (type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"))) {
        const etapes: string[] = [];
        const lire = (v: unknown): void => {
          if (!v) return;
          if (typeof v === "string") etapes.push(texteDepuisHtml(v));
          else if (Array.isArray(v)) v.forEach(lire);
          else if (typeof v === "object") {
            const o = v as Record<string, unknown>;
            if (o.itemListElement) { if (o.name) etapes.push(String(o.name) + " :"); lire(o.itemListElement); }
            else lire(o.text || o.name);
          }
        };
        lire(x.recipeInstructions);
        const duree = (d: unknown) => {
          const t = String(d || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
          return t ? [t[1] && `${t[1]} h`, t[2] && `${t[2]} min`].filter(Boolean).join(" ") : "";
        };
        return [
          `Nom : ${x.name || ""}`,
          x.recipeYield ? `Pour : ${Array.isArray(x.recipeYield) ? x.recipeYield[0] : x.recipeYield}` : "",
          x.prepTime ? `Préparation : ${duree(x.prepTime)}` : "",
          x.cookTime ? `Cuisson : ${duree(x.cookTime)}` : "",
          x.recipeCuisine ? `Cuisine : ${x.recipeCuisine}` : "",
          "Ingrédients :", ...strings(x.recipeIngredient).map((i) => "- " + texteDepuisHtml(i)),
          "Étapes :", ...etapes.map((e, k) => `${k + 1}. ${e}`),
          x.description ? `Description : ${texteDepuisHtml(String(x.description))}` : "",
        ].filter(Boolean).join("\n");
      }
      pile.push(...Object.values(x).filter((v) => v && typeof v === "object"));
    }
  }
  return null;
}

async function telecharger(url: string, limite: number) {
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (recettes familiales)", Accept: "text/html,image/*;q=0.9,*/*;q=0.8" }, redirect: "follow" });
  if (!r.ok) throw new Error("page_inaccessible");
  const taille = Number(r.headers.get("content-length") || 0);
  if (taille > limite) throw new Error("page_trop_lourde");
  const octets = new Uint8Array(await r.arrayBuffer());
  if (octets.length > limite) throw new Error("page_trop_lourde");
  return { octets, type: r.headers.get("content-type") || "" };
}

function enBase64(octets: Uint8Array) {
  let bin = "";
  for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function importFromUrl(body: { url?: string; categories?: string[]; tags?: string[] }) {
  let adresse: URL;
  try { adresse = new URL(String(body.url || "").trim()); } catch { throw new Error("adresse_invalide"); }
  if (!/^https?:$/.test(adresse.protocol) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(adresse.hostname)) throw new Error("adresse_invalide");

  const { octets } = await telecharger(adresse.href, 3_000_000);
  const html = new TextDecoder().decode(octets);
  const texte = recetteJsonLd(html) || texteDepuisHtml(html).slice(0, 15000);
  const recette = await importRecipe({ text: texte, categories: body.categories, tags: body.tags });

  // Photo de la page (og:image), si elle est raisonnable
  let photo: Img | null = null;
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1]
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1];
  if (og) {
    try {
      const img = await telecharger(new URL(og.replace(/&amp;/g, "&"), adresse).href, 6_000_000);
      const type = img.type.split(";")[0].trim();
      if (["image/jpeg", "image/png", "image/webp"].includes(type)) photo = { media_type: type, data: enBase64(img.octets) };
    } catch { /* pas de photo : tant pis */ }
  }
  return { ...recette, source: adresse.href, photo };
}

// ---------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "methode" }, 405);
  if (!API_KEY) return reply({ error: "cle_manquante" }, 500);

  try {
    if (!(await isEditor(req))) return reply({ error: "non_autorise" }, 403);
    const body = await req.json();
    if (body.action === "import") return reply(await importRecipe(body));
    if (body.action === "convert") return reply(await convert(body));
    if (body.action === "translate") return reply(await translate(body));
    if (body.action === "url") return reply(await importFromUrl(body));
    return reply({ error: "action_inconnue" }, 400);
  } catch (e) {
    const code = e instanceof Error ? e.message : "erreur";
    console.error(code);
    return reply({ error: code }, code === "trop_de_demandes" ? 429 : code === "cle_invalide" ? 502 : 500);
  }
});
