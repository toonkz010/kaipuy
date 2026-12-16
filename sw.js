const CACHE_NAME = 'kaipuy-cache-v7.6';
const LOCAL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './icon.svg',
  './js/utils.js',
  './js/db.js',
  './js/signature.js',
  './js/cropper.js',
  './js/drive.js',
  './js/app.js'
];

self.addEventListener('install', function(event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return cache.addAll(LOCAL_ASSETS).catch(function() {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(keys) {
      return Promise.all(
        keys.filter(function(k) { return k !== CACHE_NAME; }).map(function(k) { return caches.delete(k); })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function(event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache Firebase / Google Apps Script API calls
  if (
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('script.googleusercontent.com')
  ) {
    return;
  }

  // Network-first for local app files, cache fallback for offline use
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req).then(function(res) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then(function(c) { c.put(req, clone); });
        return res;
      }).catch(function() {
        return caches.match(req);
      })
    );
  }
});
