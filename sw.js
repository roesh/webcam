// sw.js - Network-First Service Worker for True Offline PWA Support
const CACHE_NAME = 'webcam-monitor-v5';
const ASSETS = [
  './',
  './index.html',
  './icon-512.png',
  './css/style.css',
  './manifest.json',
  './js/app.js',
  './js/core/eventBus.js',
  './js/core/storage.js',
  './js/services/deviceService.js',
  './js/services/streamService.js',
  './js/services/audioService.js',
  './js/services/recordService.js',
  './js/services/recorderConfig.js',
  './js/services/webmTrimmer.js',
  './js/ui/toolbarView.js',
  './js/ui/stageView.js',
  './js/ui/hudView.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request, { cache: 'no-cache' }) // Revalidate, so a deploy never mixes old and new files
      .then(res => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
