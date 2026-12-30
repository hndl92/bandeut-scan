// 반듯 스캔 웹앱 v2.10.16: the app files are kept on the phone so it opens and works with no internet
const CACHE = 'bandeut-scan-v2.10.16';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-192.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];
// 스캔 엔진은 이 기기가 쓸 하나만 미리 받아 둠 (페이지와 같은 SIMD 시험 - 새 판으로 바뀐 직후 인터넷이 없어도 열리게)
let CVF = ['./opencv.js', './opencv.wasm']; try { if (typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))) CVF = ['./opencv_simd.js', './opencv_simd.wasm']; } catch (e) {}
// (v2.8.0) 앱 안 카메라(실시간 테두리 화면)의 파일: 따로 받아 둠 - 하나가 안 받아져도 앱 설치는 그대로 됨(그때는 인터넷이 있을 때만 카메라가 열림)
const CAM = ['./camtest.html', './camtest_engine.js', './camtest_ml.js', './opencv.js', './opencv.wasm',
  './ml/scanic-mlDetector.js', './ml/scanic-ort.wasm.min.js', './ml/ort-wasm-simd-threaded.mjs', './ml/ort-wasm-simd-threaded.wasm', './ml/doccornernet_new.ort'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.concat(CVF).map((u) => new Request(u, { cache: 'reload' }))).then(() => { Promise.all(CAM.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))); })).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && (/[/]opencv(_simd)?[.](js|wasm)$/.test(url.pathname))) {
    // 스캔 엔진: 이 기기가 고른 하나만(지금 판 또는 SIMD 판) 처음 받을 때 저장해 두고 다음부터는 저장한 것
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req, { ignoreSearch: true })) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
  } else if (url.origin === location.origin && /[/]camtest[^/]*[.](html|js)$/.test(url.pathname) && url.searchParams.get('app') !== '1') {
    // 실시간 시험 화면(camtest.html을 바로 연 것): 늘 새로 받음 - 앱이 여는 것(app=1)만 저장해 둔 것을 씀
    e.respondWith(fetch(req).catch(() => caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }))));
  } else if (url.origin === location.origin) {
    // the version in hand opens at once (also offline); a new version comes with a new sw.js
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req, { ignoreSearch: true })) || fetch(req).catch(() => c.match('./index.html'))));
  } else if (url.hostname.endsWith('fonts.googleapis.com') || url.hostname.endsWith('fonts.gstatic.com')) {
    e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { c.put(req, r.clone()); return r; }).catch(() => new Response('', { status: 504 }))));
  }
});
