const CACHE_PREFIX = 'roque-quest-web-';
const CACHE_NAME = 'roque-quest-web-v19';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './vendor/phaser/phaser.min.js',
  './src/main.js',
  './src/domain/constants.js',
  './src/domain/konami.js',
  './src/domain/inventory.js',
  './src/domain/timer.js',
  './src/domain/companions.js',
  './src/domain/boss.js',
  './src/domain/controls.js',
  './src/domain/save.js',
  './src/adapters/storage.js',
  './src/adapters/platform.js',
  './src/levels/levelData.js',
  './src/phaser/audio/sfx.js',
  './src/phaser/input/inputManager.js',
  './src/phaser/scenes/BootScene.js',
  './src/phaser/scenes/MenuScene.js',
  './src/phaser/scenes/GameScene.js',
  './src/phaser/scenes/VictoryScene.js',
  './assets/sprites/roque.png',
  './assets/sprites/roque_diamond.png',
  './assets/sprites/roque_dog.png',
  './assets/sprites/roque_diamond_dog.png',
  './assets/sprites/dad.png',
  './assets/sprites/villager.png',
  './assets/sprites/dog.png',
  './assets/sprites/cat.png',
  './assets/sprites/parrot.png',
  './assets/sprites/enemy_green.png',
  './assets/sprites/enemy_purple.png',
  './assets/sprites/enemy_red.png',
  './assets/sprites/boss_king.png',
  './assets/sprites/crate.png',
  './assets/sprites/crate_broken.png',
  './assets/sprites/chest_closed.png',
  './assets/sprites/chest_open.png',
  './assets/sprites/nugget.png',
  './assets/sprites/stick.png',
  './assets/sprites/diamond_sword.png',
  './assets/sprites/checkpoint_off.png',
  './assets/sprites/checkpoint_on.png',
  './assets/sprites/goal_gate.png',
  './assets/sprites/basket_empty.png',
  './assets/sprites/basket_full.png',
  './assets/sprites/deco_house.png',
  './assets/sprites/deco_sakura.png',
  './assets/sprites/deco_pine.png',
  './assets/sprites/deco_crystal.png',
  './assets/ui/heart_full.png',
  './assets/ui/heart_empty.png',
  './assets/ui/heart_diamond.png',
  './assets/ui/icon-roque-192.png',
  './assets/ui/icon-roque-512.png',
  './assets/tiles/tiles_village.png',
  './assets/tiles/tiles_forest.png',
  './assets/tiles/tiles_mountain.png',
  './assets/tiles/tiles_canopy.png',
  './assets/tiles/tiles_cave.png',
  './assets/tiles/tiles_castle.png',
  './assets/bg/bg_village.png',
  './assets/bg/bg_forest.png',
  './assets/bg/bg_mountain.png',
  './assets/bg/bg_canopy.png',
  './assets/bg/bg_cave.png',
  './assets/bg/bg_castle.png',
  './assets/bg/title_arcade_v3.png',
  './assets/audio/music_menu.ogg',
  './assets/audio/music_village.ogg',
  './assets/audio/music_forest.ogg',
  './assets/audio/music_mountain.ogg',
  './assets/audio/music_canopy.ogg',
  './assets/audio/music_cave.ogg',
  './assets/audio/music_castle.ogg',
  './assets/audio/music_boss.ogg',
  './assets/audio/music_victory.ogg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map((url) =>
          fetch(new Request(url, { cache: 'reload' })).then((res) => {
            if (!res.ok) throw new Error(`Precache failed: ${url} (${res.status})`);
            return cache.put(url, res);
          })
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isAppShellRequest(request, url) {
  if (request.mode === 'navigate') return true;
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('.html') || p.endsWith('.js') || p.endsWith('.css') || p.endsWith('.webmanifest');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for navigation & app shell (.html/.js/.css) so deploys NEVER mix stale modules!
  // Always falls back to exact cache when offline (preserves localStorage & progress).
  if (isAppShellRequest(req, url)) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => {
              const key = req.mode === 'navigate' ? './index.html' : req;
              cache.put(key, copy).catch(() => {});
            });
          }
          return res;
        })
        .catch(() => {
          if (req.mode === 'navigate') {
            return caches.match('./index.html').then((m) => m || caches.match(req, { ignoreSearch: true }));
          }
          return caches.match(req).then((m) => m || caches.match(req, { ignoreSearch: true }));
        })
    );
    return;
  }

  // Exact cache-first for static media assets (.png/.ogg/.jpg) — fast & offline-ready.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy).catch(() => {}));
        }
        return res;
      });
    })
  );
});
