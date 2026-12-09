// 반듯 스캔 웹앱 v2.7.25: the app files are kept on the phone so it opens and works with no internet
const CACHE = 'bandeut-scan-v2.7.25';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-192.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];
// 스캔 엔진은 이 기기가 쓸 하나만 미리 받아 둠 (페이지와 같은 SIMD 시험 - 새 판으로 바뀐 직후 인터넷이 없어도 열리게)
let CVF = ['./opencv.js', './opencv.wasm']; try { if (typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))) CVF = ['./opencv_simd.js', './opencv_simd.wasm']; } catch (e) {}
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.concat(CVF).map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && (/[/]opencv(_simd)?[.](js|wasm)$/.test(url.pathname))) {
    // 스캔 엔진: 이 기기가 고른 하나만(지금 판 또는 SIMD 판) 처음 받을 때 저장해 두고 다음부터는 저장한 것
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req, { ignoreSearch: true })) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
  } else if (url.origin === location.origin) {
    // the version in hand opens at once (also offline); a new version comes with a new sw.js
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req, { ignoreSearch: true })) || fetch(req).catch(() => c.match('./index.html'))));
  } else if (url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { c.put(req, r.clone()); return r; }).catch(() => new Response('', { status: 504 }))));
  }
});
