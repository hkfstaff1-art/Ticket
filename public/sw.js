/* Sésame — service worker : rend l'application installable et rapide à ouvrir.
 * Règle de sécurité : l'API (/api/...) n'est JAMAIS mise en cache ; les pages passent d'abord par le réseau
 * (session vérifiée par le serveur), le cache ne sert qu'en secours si le réseau coupe. */
const VERSION = 'sesame-v1.3.1';
const STATIC = [
  '/css/sesame.css', '/js/common.js', '/js/app.js', '/js/scan.js', '/js/login.js',
  '/build/ticket.js', '/build/resvg.wasm', '/vendor/jsQR.js',
  '/img/logo-sesame.svg', '/manifest.webmanifest',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(STATIC.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Pages HTML : réseau d'abord (jamais de copie d'une page servie à un autre compte : pas de mise en cache)
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hors ligne</title>' +
      '<body style="font-family:sans-serif;background:#002946;color:#fff;display:grid;place-items:center;height:100vh;margin:0;text-align:center">' +
      '<div><h1>Pas de connexion</h1><p>Sésame a besoin d’internet pour vérifier les tickets.<br>Réessayez dès que le réseau revient.</p></div>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
    return;
  }

  // Fichiers statiques : réseau d'abord (toujours la dernière version après un déploiement), cache en secours
  e.respondWith(caches.open(VERSION).then((c) => fetch(req)
    .then((r) => { if (r.ok && r.type === 'basic') c.put(req, r.clone()); return r; })
    .catch(async () => (await c.match(req)) || Response.error())));
});
