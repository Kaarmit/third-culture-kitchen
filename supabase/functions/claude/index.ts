// =====================================================================
//  Third Culture Kid — fonction « claude »
//  Lit une recette (photos et/ou texte) et convertit les mesures.
//  Seuls les éditeurs connectés peuvent l'appeler : la clé Anthropic
//  reste ici, côté serveur, et n'est jamais envoyée au navigateur.
//
//  Secrets à définir dans Supabase > Edge Functions > Secrets :
//    ANTHROPIC_API_KEY   (obligatoire)
//    CLAUDE_MODEL        (facultatif, par défaut claude-sonnet-5-5)
// =====================================================================

const MODEL = Deno.env.get("CLAUDE_MODEL") || "claude-sonnet-5-5";
const API_KEY = Deno.env.get("ANTHROPIC_API_KEY") || "";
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
async function importRecipe(body: { text?: string; images?: Img[]; categories?: string[]; tags?: string[] }) {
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
 "tags": ["0 à 5 tags courts qui décrivent le plat (régime, ingrédient principal, type de plat…)${tagsConnus.length ? ", choisis de préférence parmi : " + tagsConnus.join(", ") : ""}"]}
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
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ error: "methode" }, 405);
  if (!API_KEY) return reply({ error: "cle_manquante" }, 500);

  try {
    if (!(await isEditor(req))) return reply({ error: "non_autorise" }, 403);
    const body = await req.json();
    if (body.action === "import") return reply(await importRecipe(body));
    if (body.action === "convert") return reply(await convert(body));
    return reply({ error: "action_inconnue" }, 400);
  } catch (e) {
    const code = e instanceof Error ? e.message : "erreur";
    console.error(code);
    return reply({ error: code }, code === "trop_de_demandes" ? 429 : code === "cle_invalide" ? 502 : 500);
  }
});
