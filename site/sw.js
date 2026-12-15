// =====================================================================
//  Service worker : rend le site installable et lisible sans réseau.
//  - Fichiers du site : réseau d'abord (toujours la dernière version),
//    copie locale si pas de réseau.
//  - Liste des recettes (Supabase) : pareil.
//  - Photos et bibliothèques : copie locale d'abord (elles ne changent pas).
// =====================================================================
const CACHE = "tck-v3";
const COQUILLE = [
  "./", "index.html", "config.js", "manifest.webmanifest", "css/style.css", "img/favicon.svg", "img/icone-192.png",
  "js/app.js", "js/recettes.js", "js/stockage.js", "js/cuisine.js", "js/courses.js", "js/decouvrir.js", "js/appli.js",
  "js/monde.js", "js/famille.js", "js/livre.js", "data/pays.json", "data/monde.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(COQUILLE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((c) => c !== CACHE).map((c) => caches.delete(c)))).then(() => self.clients.claim()));
});

async function reseauDabord(req) {
  const cache = await caches.open(CACHE);
  try {
    const rep = await fetch(req);
    if (rep.ok) cache.put(req, rep.clone());
    return rep;
  } catch (err) {
    const copie = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    if (copie) return copie;
    if (req.mode === "navigate") return (await cache.match("index.html")) || Response.error();
    throw err;
  }
}

async function copieDabord(req) {
  const cache = await caches.open(CACHE);
  const copie = await cache.match(req);
  if (copie) return copie;
  const rep = await fetch(req);
  if (rep.ok || rep.type === "opaque") cache.put(req, rep.clone());
  return rep;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) return e.respondWith(reseauDabord(req));
  if (url.pathname.includes("/rest/v1/recipes") || url.pathname.includes("/rest/v1/comments")) return e.respondWith(reseauDabord(req));
  if (url.pathname.includes("/storage/v1/object/public/")) return e.respondWith(copieDabord(req));
  if (/^(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) return e.respondWith(copieDabord(req));
  // Tout le reste (connexion, fonction Claude…) passe directement.
});
