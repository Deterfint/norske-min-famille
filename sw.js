// Garde l'app utilisable hors ligne : réseau d'abord, copie locale si pas de connexion.
const CACHE = 'norske-famille-010eba9d';
const SHELL = ['./', 'index.html', 'app.js', 'learn.js', 'games.js', 'games-data.js', 'grammar.js', 'grammar-data.js', 'program.js', 'badges.js', 'depart.js', 'local.js', 'style.css', 'config.js', 'manifest.json', 'apple-touch-icon.png', 'icon-192.png', 'img/astrid-amoureux.png', 'img/astrid-choque.png', 'img/astrid-cool.png', 'img/astrid-coquin.png', 'img/astrid-dort.png', 'img/astrid-fache.png', 'img/astrid-gourmand.png', 'img/astrid-neutre.png', 'img/astrid-pleure.png', 'img/astrid-reflechit.png', 'img/astrid-rire.png', 'img/astrid-surpris.png', 'img/badge-bue-0.webp', 'img/badge-bue-1.webp', 'img/badge-bue-2.webp', 'img/badge-bue-3.webp', 'img/badge-hjelm-0.webp', 'img/badge-hjelm-1.webp', 'img/badge-hjelm-2.webp', 'img/badge-hjelm-3.webp', 'img/badge-horn-0.webp', 'img/badge-horn-1.webp', 'img/badge-horn-2.webp', 'img/badge-horn-3.webp', 'img/badge-ild-0.webp', 'img/badge-ild-1.webp', 'img/badge-ild-2.webp', 'img/badge-ild-3.webp', 'img/badge-kompass-0.webp', 'img/badge-kompass-1.webp', 'img/badge-kompass-2.webp', 'img/badge-kompass-3.webp', 'img/badge-ravn-0.webp', 'img/badge-ravn-3.webp', 'img/badge-roer-0.webp', 'img/badge-roer-1.webp', 'img/badge-roer-2.webp', 'img/badge-roer-3.webp', 'img/badge-rune-0.webp', 'img/badge-rune-1.webp', 'img/badge-rune-2.webp', 'img/badge-rune-3.webp', 'img/badge-skatt-0.webp', 'img/badge-skatt-1.webp', 'img/badge-skatt-2.webp', 'img/badge-skatt-3.webp', 'img/badge-skip-0.webp', 'img/badge-skip-1.webp', 'img/badge-skip-2.webp', 'img/badge-skip-3.webp', 'img/badge-smed-0.webp', 'img/badge-smed-1.webp', 'img/badge-smed-2.webp', 'img/badge-smed-3.webp', 'img/badge-sol-0.webp', 'img/badge-sol-1.webp', 'img/badge-sol-2.webp', 'img/badge-sol-3.webp', 'img/bjorn-amoureux.png', 'img/bjorn-choque.png', 'img/bjorn-cool.png', 'img/bjorn-coquin.png', 'img/bjorn-dort.png', 'img/bjorn-fache.png', 'img/bjorn-gourmand.png', 'img/bjorn-neutre.png', 'img/bjorn-pleure.png', 'img/bjorn-reflechit.png', 'img/bjorn-rire.png', 'img/bjorn-surpris.png', 'img/jeu-bateau.png', 'img/jeu-foss.png', 'img/jeu-maison.png', 'img/jeu-pierre.png', 'img/leif-amoureux.png', 'img/leif-choque.png', 'img/leif-cool.png', 'img/leif-coquin.png', 'img/leif-dort.png', 'img/leif-fache.png', 'img/leif-gourmand.png', 'img/leif-neutre.png', 'img/leif-pleure.png', 'img/leif-reflechit.png', 'img/leif-rire.png', 'img/leif-saute.png', 'img/leif-surpris.png', 'img/sigrid-amoureux.png', 'img/sigrid-choque.png', 'img/sigrid-cool.png', 'img/sigrid-coquin.png', 'img/sigrid-dort.png', 'img/sigrid-fache.png', 'img/sigrid-gourmand.png', 'img/sigrid-neutre.png', 'img/sigrid-pleure.png', 'img/sigrid-reflechit.png', 'img/sigrid-rire.png', 'img/sigrid-surpris.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('norske-famille-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/donnees/')) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
