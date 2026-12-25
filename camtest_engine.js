"use strict";
// 반듯 스캔 시험 화면(camtest.html)의 엔진 일꾼 - prof/build_camtest.py가 앱 코드에서 뽑아 만든 파일 (손으로 고치지 말 것)
self.CT_VER = "1215-1622"; self.window = self; self.requestAnimationFrame = (f) => setTimeout(f, 0); self.NO_PUMP = true;
self.document = { createElement: () => { const c = new OffscreenCanvas(1, 1), g = c.getContext.bind(c); c.getContext = (t, o) => g(t, Object.assign({ willReadFrequently: true }, o)); return c; }, getElementById: () => null };
const ST = { img: null, src: null, rot: 0, f35: null, mode: "doc", long: 2800 }; let CV = null;
self.CV_MOD = { instantiateWasm(info, recv) { const u = new URL("opencv.wasm", self.location.href).href; (WebAssembly.instantiateStreaming ? WebAssembly.instantiateStreaming(fetch(u), info) : fetch(u).then((r) => r.arrayBuffer()).then((b) => WebAssembly.instantiate(b, info))).then((r) => recv(r.instance, r.module), (e) => { console.error("wasm", e); postMessage({ type: "fail", err: String(e) }); }); return {}; } };
importScripts("opencv.js");
/*@ENGINE*/
/* ------------------------------------------------------------ numeric helpers */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function percentile(arr, q) {
  const n = arr.length; if (!n) return 0;
  const s = Float64Array.from(arr).sort();
  const pos = (n - 1) * q / 100, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}
const median = (a) => percentile(a, 50);
// the same value as percentile() for many values on 0..255 (pixel levels): counted into whole-level bins, and only
// the bin holding each wanted rank sorted - a few passes instead of sorting hundreds of thousands of values
function percentile256(arr, q) {
  const n = arr.length; if (!n) return 0; if (n < 4096 || self.NO_P256) return percentile(arr, q);
  const pos = (n - 1) * q / 100, lo = Math.floor(pos), hi = Math.ceil(pos), cnt = new Int32Array(257), bin = (v) => v < 0 ? 0 : v >= 256 ? 256 : v | 0;
  for (let i = 0; i < n; i++) cnt[bin(arr[i])]++;
  const at = (r) => { let b = 0, s = 0; while (s + cnt[b] <= r) s += cnt[b++]; const v = new Float64Array(cnt[b]); let k = 0; for (let i = 0; i < n; i++) if (bin(arr[i]) === b) v[k++] = arr[i]; v.sort(); return v[r - s]; };
  const a = at(lo), b = hi === lo ? a : at(hi); return a + (b - a) * (pos - lo);
}
function medianFilter(a, size) {                       // scipy median_filter, mode='nearest'
  const n = a.length, h = size >> 1, out = new Float64Array(n), w = new Float64Array(size);
  for (let i = 0; i < n; i++) {
    for (let k = -h; k <= h; k++) w[k + h] = a[clamp(i + k, 0, n - 1)];
    w.sort(); out[i] = w[h];
  }
  return out;
}
function gauss1d(a, sigma) {                           // scipy gaussian_filter1d, mode='nearest', truncate 4
  const r = Math.max(1, Math.round(4 * sigma)), n = a.length, k = new Float64Array(2 * r + 1);
  let s = 0; for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-0.5 * (i / sigma) ** 2); s += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) { let v = 0; for (let j = -r; j <= r; j++) v += k[j + r] * a[clamp(i + j, 0, n - 1)]; out[i] = v; }
  return out;
}
function solveSmall(A, b, n) {                         // Gaussian elimination with pivoting (n <= 5)
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    const d = A[i][i] || 1e-12;
    for (let r = i + 1; r < n; r++) { const f = A[r][i] / d; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / (A[i][i] || 1e-12); }
  return x;
}
// weighted polynomial fit; returns evaluator. w multiplies the unsquared residual (like numpy)
function polyfit(x, y, deg, w) {
  const n = x.length; let mx = 0; for (let i = 0; i < n; i++) mx += x[i]; mx /= n;
  let sx = 0; for (let i = 0; i < n; i++) sx = Math.max(sx, Math.abs(x[i] - mx)); sx = sx || 1;
  const m = deg + 1, A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0), pw = new Array(m);
  for (let i = 0; i < n; i++) {
    const t = (x[i] - mx) / sx, ww = w ? w[i] * w[i] : 1; pw[0] = 1; for (let k = 1; k < m; k++) pw[k] = pw[k - 1] * t;
    for (let r = 0; r < m; r++) { b[r] += ww * pw[r] * y[i]; for (let c = 0; c < m; c++) A[r][c] += ww * pw[r] * pw[c]; }
  }
  const co = solveSmall(A, b, m);
  return (xx) => { const t = (xx - mx) / sx; let v = 0, p = 1; for (let k = 0; k < m; k++) { v += co[k] * p; p *= t; } return v; };
}
// a pause that lets the screen show the progress so far. A phone's web view may hold back animation frames
// until the screen is touched, so a frame is not waited for longer than 60 ms.
const nextFrame = () => new Promise((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 60); });
// ask the web view to draw now: a 1 px scroll and back, the same nudge a finger gives it
let TOUCHING = 0;                                       // a finger on the screen draws frames by itself: no nudge then
addEventListener("touchstart", (e) => { TOUCHING = e.touches.length; }, { passive: true, capture: true });
addEventListener("touchend", (e) => { TOUCHING = e.touches.length; }, { passive: true, capture: true });
addEventListener("touchcancel", () => { TOUCHING = 0; }, { passive: true, capture: true });
function kickPaint() {
  const tick = document.getElementById("paintTick") || document.body.appendChild(Object.assign(document.createElement("i"), { id: "paintTick" }));
  tick.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;pointer-events:none;opacity:" + (tick.style.opacity === "0.01" ? "0.02" : "0.01");
  if (TOUCHING) return;
  const el = document.scrollingElement || document.documentElement, y = el.scrollTop;
  el.scrollTop = y + 1; el.scrollTop = y; if (el.scrollTop !== y) el.scrollTop = y;
}

/* ------------------------------------------------------------ cv helpers */
const del = (...ms) => ms.forEach((m) => { try { m && !m.isDeleted() && m.delete(); } catch (e) {} });
const ones = (r, c) => CV.Mat.ones(r, c, CV.CV_8U);
// 0/255 마스크의 닫기(메우기)·열기(떼기) - 네모 틀(2r+1)로 한 OpenCV morphologyEx와 화소 하나까지 같고 훨씬 빠름
// (화소를 32개씩 한 수에 담아, 옆·위아래로 r칸 번지게 하는 일을 자리 옮겨 겹치기로. 그림 밖은 OpenCV처럼 없는 것으로 침)
function bitDilate(B, nw, h, r, lastMask) {                  // 켜진 화소를 가로·세로 r칸씩 번지게 (제자리에서)
  const n = nw * h;
  for (let c = 0; c < r;) { const s = Math.min(c + 1, r - c), u = 32 - s; c += s;          // 오른쪽으로 0..r칸
    for (let b = 0; b < n; b += nw) for (let k = nw - 1; k >= 0; k--) B[b + k] |= (B[b + k] << s) | (k > 0 ? B[b + k - 1] >>> u : 0); }
  for (let c = 0; c < r;) { const s = Math.min(c + 1, r - c), u = 32 - s; c += s;          // 왼쪽으로 0..r칸
    for (let b = 0; b < n; b += nw) for (let k = 0; k < nw; k++) B[b + k] |= (B[b + k] >>> s) | (k < nw - 1 ? B[b + k + 1] << u : 0); }
  for (let c = 0; c < r;) { const s = Math.min(c + 1, r - c), o = s * nw; c += s; for (let i = n - 1; i >= o; i--) B[i] |= B[i - o]; }   // 아래로
  for (let c = 0; c < r;) { const s = Math.min(c + 1, r - c), o = s * nw; c += s; for (let i = 0; i < n - o; i++) B[i] |= B[i + o]; }    // 위로
  for (let b = nw - 1; b < n; b += nw) B[b] &= lastMask;
}
function bitErode(B, nw, h, r, lastMask) {                   // 꺼진 화소를 번지게 = 뒤집어서 번지게 하고 다시 뒤집기
  const n = nw * h; for (let i = 0; i < n; i++) B[i] = ~B[i]; for (let b = nw - 1; b < n; b += nw) B[b] &= lastMask;
  bitDilate(B, nw, h, r, lastMask); for (let i = 0; i < n; i++) B[i] = ~B[i]; for (let b = nw - 1; b < n; b += nw) B[b] &= lastMask;
}
function binCloseOpen(m, rc, ro) {                          // m: 0/255 한 장(CV_8U), 닫기 틀 2rc+1 → 열기 틀 2ro+1, 제자리에서
  const w = m.cols, h = m.rows, nw = (w + 31) >>> 5, B = new Int32Array(nw * h), d = m.data, lastMask = (w & 31) ? (1 << (w & 31)) - 1 : -1;
  for (let y = 0, i = 0; y < h; y++) for (let k = 0, b = y * nw; k < nw; k++) { const e = Math.min(32, w - 32 * k); let v = 0; for (let j = 0; j < e; j++, i++) if (d[i]) v |= 1 << j; B[b + k] = v; }
  bitDilate(B, nw, h, rc, lastMask); bitErode(B, nw, h, rc, lastMask); bitErode(B, nw, h, ro, lastMask); bitDilate(B, nw, h, ro, lastMask);
  for (let y = 0, i = 0; y < h; y++) for (let k = 0, b = y * nw; k < nw; k++) { const e = Math.min(32, w - 32 * k), v = B[b + k]; for (let j = 0; j < e; j++, i++) d[i] = (v >>> j) & 1 ? 255 : 0; }
}
const rect = (w, h) => CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(Math.max(1, w | 0), Math.max(1, h | 0)));
function morph(src, op, k) { const d = new CV.Mat(); CV.morphologyEx(src, d, op, k); k.delete(); return d; }
function f32Mat(arr, rows, cols) { const m = new CV.Mat(rows, cols, CV.CV_32F); m.data32F.set(arr); return m; }

/* ------------------------------------------------------------ 1. paper corners */
function orderQuad(q) {
  const c = [(q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4];
  const s = q.slice().sort((a, b) => Math.atan2(a[1] - c[1], a[0] - c[0]) - Math.atan2(b[1] - c[1], b[0] - c[0]));
  let k = 0; for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[k][0] + s[k][1]) k = i;
  return [0, 1, 2, 3].map((i) => s[(i + k) % 4]);
}
function matPts(m) { const a = m.data32S, out = []; for (let i = 0; i < m.rows; i++) out.push([a[2 * i], a[2 * i + 1]]); return out; }
function quadFromContour(cnt) {
  const hull = new CV.Mat(); CV.convexHull(cnt, hull, false, true);
  const peri = CV.arcLength(hull, true);
  for (let i = 0; i < 60; i++) {
    const eps = 0.005 + (0.1 - 0.005) * i / 59, ap = new CV.Mat();
    CV.approxPolyDP(hull, ap, eps * peri, true);
    if (ap.rows === 4) { const q = matPts(ap); ap.delete(); hull.delete(); return q; }
    const r = ap.rows; ap.delete(); if (r < 4) break;
  }
  const h = matPts(hull); hull.delete();
  const by = (f, mx) => h.reduce((b, p) => (mx ? f(p) > f(b) : f(p) < f(b)) ? p : b, h[0]);
  return [by((p) => p[0] + p[1], false), by((p) => p[0] - p[1], true), by((p) => p[0] + p[1], true), by((p) => p[0] - p[1], false)];
}
function findPaper(rgb, all) {
  const sc = (self.FPL || 900) / Math.max(rgb.rows, rgb.cols);
  const sm = new CV.Mat(); rsz(rgb, sm, sc);
  CV.GaussianBlur(sm, sm, new CV.Size(5, 5), 0);
  const h = sm.rows, w = sm.cols, N = w * h;
  const hsv = new CV.Mat(), lab = new CV.Mat(), gray = new CV.Mat(), gx = new CV.Mat(), gy = new CV.Mat();
  CV.cvtColor(sm, hsv, CV.COLOR_RGB2HSV); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); CV.cvtColor(sm, gray, CV.COLOR_RGB2GRAY);
  CV.Sobel(gray, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(gray, gy, CV.CV_32F, 0, 1, 3);
  const G = gray.data, HS = hsv.data, LB = lab.data, GX = gx.data32F, GY = gy.data32F;
  const edgeSupport = (o) => {
    let hits = 0, tot = 0;
    for (let i = 0; i < 4; i++) {
      const p0 = o[i], p1 = o[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) + 1e-6, nx = -dy / L, ny = dx / L;
      for (let j = 0; j < 40; j++) {
        const t = 0.05 + 0.9 * j / 39, cx = p0[0] + dx * t, cy = p0[1] + dy * t; tot++; let best = 0;
        for (let off = -4; off <= 4; off++) {
          const x = Math.round(cx + off * nx), y = Math.round(cy + off * ny);
          if (x >= 1 && x < w - 1 && y >= 1 && y < h - 1) best = Math.max(best, Math.abs(GX[y * w + x] * nx + GY[y * w + x] * ny));
        }
        if (best > 40) hits++;
      }
    }
    return hits / tot;
  };
  const feats = [new Uint8Array(N), Uint8Array.from(G), new Uint8Array(N), new Uint8Array(N)];
  const cl = [], ca = [], cb = [];
  for (let y = (h / 3) | 0; y < ((2 * h / 3) | 0); y++) for (let x = (w / 3) | 0; x < ((2 * w / 3) | 0); x++) { const i = (y * w + x) * 3; cl.push(LB[i]); ca.push(LB[i + 1]); cb.push(LB[i + 2]); }
  const ref = [percentile256(cl, 50), percentile256(ca, 50), percentile256(cb, 50)];
  if (self.FP_HYPOT) for (let i = 0; i < N; i++) {          // (old) the same with Math.hypot (several times slower per pixel)
    const S = HS[3 * i + 1], V = HS[3 * i + 2], L = LB[3 * i], A = LB[3 * i + 1], B = LB[3 * i + 2];
    feats[0][i] = clamp(V - 1.6 * S, 0, 255);
    feats[2][i] = clamp(L - 3 * Math.hypot(A - 128, B - 128), 0, 255);
    feats[3][i] = clamp(255 - 3 * Math.hypot(L - ref[0], A - ref[1], B - ref[2]), 0, 255);
  }
  else for (let i = 0; i < N; i++) {
    const S = HS[3 * i + 1], V = HS[3 * i + 2], L = LB[3 * i], A = LB[3 * i + 1] - 128, B = LB[3 * i + 2] - 128, l2 = L - ref[0], a2 = A + 128 - ref[1], b2 = B + 128 - ref[2];
    feats[0][i] = clamp(V - 1.6 * S, 0, 255);
    feats[2][i] = clamp(L - 3 * Math.sqrt(A * A + B * B), 0, 255);
    feats[3][i] = clamp(255 - 3 * Math.sqrt(l2 * l2 + a2 * a2 + b2 * b2), 0, 255);
  }
  const cands = [];
  for (const f of feats) {
    const fm = new CV.Mat(h, w, CV.CV_8U); fm.data.set(f);
    const m = new CV.Mat(); CV.threshold(fm, m, 0, 255, CV.THRESH_BINARY + CV.THRESH_OTSU);
    let k1 = null, k2 = null;
    if (self.FP_CVMORPH) { k1 = ones(15, 15); k2 = ones(9, 9); CV.morphologyEx(m, m, CV.MORPH_CLOSE, k1); CV.morphologyEx(m, m, CV.MORPH_OPEN, k2); }   // (옛 방식, 견줄 때)
    else binCloseOpen(m, 7, 4);
    const cs = new CV.MatVector(), hier = new CV.Mat();
    CV.findContours(m, cs, hier, CV.RETR_EXTERNAL, CV.CHAIN_APPROX_NONE);
    const list = []; for (let i = 0; i < cs.size(); i++) { const c = cs.get(i); list.push([CV.contourArea(c), c]); }
    list.sort((a, b) => b[0] - a[0]);
    for (const [ar, cnt] of list.slice(0, 2)) {
      const area = ar / N; if (!(area > 0.12 && area < 0.985)) continue;
      const q = quadFromContour(cnt);
      const qm = CV.matFromArray(4, 1, CV.CV_32FC2, q.flat()); const qa = CV.contourArea(qm) / N; qm.delete();
      if (qa <= 0) continue;
      const fill = area / qa;
      const onb = q.filter(([x, y]) => x < 3 || y < 3 || x > w - 4 || y > h - 4).length / 4;
      const o = orderQuad(q); let angpen = 0;
      for (let i = 0; i < 4; i++) {
        const a = o[(i + 3) % 4], b = o[i], c = o[(i + 1) % 4];
        const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
        const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-6);
        angpen = Math.max(angpen, Math.abs(Math.acos(clamp(cos, -1, 1)) * 180 / Math.PI - 90));
      }
      if (angpen > 35 || fill < 0.8) continue;
      const es = edgeSupport(o);
      const score = qa * fill ** 3 * (1 - 0.6 * onb) * (1 - angpen / 90) * (0.2 + es) ** 2;
      cands.push([score, o.map(([x, y]) => [x / sc, y / sc])]);
    }
    list.forEach(([, c]) => c.delete()); del(fm, m, k1, k2, cs, hier);
  }
  del(sm, hsv, lab, gray, gx, gy);
  if (all) return cands.map((c) => c[1]);
  if (!cands.length) return null;
  cands.sort((a, b) => b[0] - a[0]);
  return cands[0][1];
}
function fitLineRobust(pts) {                         // total least squares with Huber reweighting
  let w = pts.map(() => 1), cx = 0, cy = 0, vx = 1, vy = 0;
  for (let it = 0; it < 6; it++) {
    let sw = 0; cx = 0; cy = 0; pts.forEach((p, i) => { sw += w[i]; cx += w[i] * p[0]; cy += w[i] * p[1]; }); cx /= sw; cy /= sw;
    let sxx = 0, sxy = 0, syy = 0; pts.forEach((p, i) => { const dx = p[0] - cx, dy = p[1] - cy; sxx += w[i] * dx * dx; sxy += w[i] * dx * dy; syy += w[i] * dy * dy; });
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); vx = Math.cos(th); vy = Math.sin(th);
    const r = pts.map((p) => Math.abs(-(p[0] - cx) * vy + (p[1] - cy) * vx)), s = 1.4826 * median(r) + 0.5;
    w = r.map((v) => v <= 1.345 * s ? 1 : 1.345 * s / v);
  }
  return [[cx, cy], [vx, vy]];
}
function refineCorners(rgb, q) {
  const g = new CV.Mat(), gx = new CV.Mat(), gy = new CV.Mat();
  CV.cvtColor(rgb, g, CV.COLOR_RGB2GRAY); CV.GaussianBlur(g, g, new CV.Size(5, 5), 0);
  CV.Sobel(g, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(g, gy, CV.CV_32F, 0, 1, 3);
  const W = rgb.cols, H = rgb.rows, GX = gx.data32F, GY = gy.data32F, band = Math.max(6, (0.012 * Math.max(W, H)) | 0);
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy);
    if (L < 20) { del(g, gx, gy); return q; }
    const tx = dx / L, ty = dy / L, nx = -ty, ny = tx, pts = [];
    for (let j = 0; j < 60; j++) {
      const s = 0.08 + 0.84 * j / 59, cx = p0[0] + dx * s, cy = p0[1] + dy * s; let bk = 0, bv = -1;
      for (let o = -band; o <= band; o++) {
        const x = clamp(Math.round(cx + o * nx), 0, W - 1), y = clamp(Math.round(cy + o * ny), 0, H - 1);
        const v = Math.abs(GX[y * W + x] * nx + GY[y * W + x] * ny); if (v > bv) { bv = v; bk = o; }
      }
      if (bv > 8) pts.push([cx + bk * nx, cy + bk * ny]);
    }
    lines.push(pts.length < 15 ? [p0, [tx, ty]] : fitLineRobust(pts));
  }
  del(g, gx, gy);
  return [0, 1, 2, 3].map((i) => {
    const [pa, da] = lines[(i + 3) % 4], [pb, db] = lines[i];
    const det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (Math.abs(det) < 1e-9) return q[i];
    const rx = pb[0] - pa[0], ry = pb[1] - pa[1], s = (rx * (-db[1]) - (-db[0]) * ry) / det;
    const c = [pa[0] + s * da[0], pa[1] + s * da[1]];
    return Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) > 4 * band ? q[i] : c;
  });
}

/* ---------- paper detection v2: line candidates + quad scoring on a "white paper" map ---------- */
function paperMap(rgb, longSide, near, keep) {            // keep: 줄인 사진을 지우지 않고 keep.sm에 (같은 크기로 또 줄이는 곳에서 씀)
  // returns {W,H,sc, P (Uint8 paperness, text/thin lines removed), gx, gy (Float32 gradient of P)}
  // near (a quad, in this map's pixels): only P, and only in bands round its sides (what refineOnMap reads) - the
  // same numbers there as for the whole map, in a fraction of the time
  const sc = Math.min(1, longSide / Math.max(rgb.rows, rgb.cols));
  const sm = new CV.Mat(); rsz(rgb, sm, sc);
  const W = sm.cols, H = sm.rows, N = W * H, P = new CV.Mat(H, W, CV.CV_8U), PD = P.data, k = (Math.max(5, Math.round(0.011 * Math.max(W, H))) | 1);
  // colour distance from grey looked up by (a, b): the same numbers as computing it per pixel, several times faster
  if (!self.CHROMA_LUT) { const T = new Float32Array(65536); for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) T[a * 256 + b] = 2.5 * Math.hypot(a - 128, b - 128); self.CHROMA_LUT = T; }
  const CT = self.CHROMA_LUT;
  // near: the paperness only in the boxes round the sides (all that is read there; each px the same number)
  const boxes = [];
  if (near && !self.PM_FULL && !self.PM_FULLLAB) {
    const D = Math.max(W, H), reach = Math.max(4, Math.round(0.015 * D)) + Math.max(2, Math.round(0.004 * D)) + 3, pad = k + 4;
    for (let i = 0; i < 4; i++) { const a = near[i], b = near[(i + 1) % 4];
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - reach)), x1 = Math.min(W, Math.ceil(Math.max(a[0], b[0]) + reach) + 1), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - reach)), y1 = Math.min(H, Math.ceil(Math.max(a[1], b[1]) + reach) + 1);
      if (x1 > x0 && y1 > y0) boxes.push([Math.max(0, x0 - pad), Math.max(0, y0 - pad), Math.min(W, x1 + pad), Math.min(H, y1 + pad)]); }
  }
  let lab = null;
  if (boxes.length) for (const [X0, Y0, X1, Y1] of boxes) {
    const r = sm.roi(new CV.Rect(X0, Y0, X1 - X0, Y1 - Y0)), lb = new CV.Mat(); CV.cvtColor(r, lb, CV.COLOR_RGB2Lab); r.delete();
    const LB = lb.data, bw = X1 - X0;
    for (let y = Y0; y < Y1; y++) for (let x = X0, j = (y - Y0) * bw * 3; x < X1; x++, j += 3) { const v = LB[j] - CT[(LB[j + 1] << 8) | LB[j + 2]]; PD[y * W + x] = v < 0 ? 0 : v > 255 ? 255 : v; }
    lb.delete();
  } else {
    lab = new CV.Mat(); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); const LB = lab.data;
    for (let i = 0, j = 0; i < N; i++, j += 3) { const v = LB[j] - CT[(LB[j + 1] << 8) | LB[j + 2]]; PD[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
  }
  if (near && !self.PM_FULL) {
    const D = Math.max(W, H), reach = Math.max(4, Math.round(0.015 * D)) + Math.max(2, Math.round(0.004 * D)) + 3, pad = k + 4, out = Uint8Array.from(PD);
    const se = CV.getStructuringElement(CV.MORPH_ELLIPSE, new CV.Size(k, k));
    for (let i = 0; i < 4; i++) {
      const a = near[i], b = near[(i + 1) % 4];
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - reach)), x1 = Math.min(W, Math.ceil(Math.max(a[0], b[0]) + reach) + 1), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - reach)), y1 = Math.min(H, Math.ceil(Math.max(a[1], b[1]) + reach) + 1);
      if (x1 <= x0 || y1 <= y0) continue;
      const X0 = Math.max(0, x0 - pad), X1 = Math.min(W, x1 + pad), Y0 = Math.max(0, y0 - pad), Y1 = Math.min(H, y1 + pad);
      const r = P.roi(new CV.Rect(X0, Y0, X1 - X0, Y1 - Y0)), c = r.clone(); r.delete();
      CV.morphologyEx(c, c, CV.MORPH_CLOSE, se); CV.medianBlur(c, c, 5);
      const cw = X1 - X0, cd = c.data; for (let y = y0; y < y1; y++) out.set(cd.subarray((y - Y0) * cw + (x0 - X0), (y - Y0) * cw + (x1 - X0)), y * W + x0);
      c.delete();
    }
    se.delete(); del(sm, P); if (lab) lab.delete();
    return { W, H, sc, P: out, mat: null, matA: null, matB: null, part: true };
  }
  const se = CV.getStructuringElement(CV.MORPH_ELLIPSE, new CV.Size(k, k));
  CV.morphologyEx(P, P, CV.MORPH_CLOSE, se); se.delete();             // erase text, grid lines, thin dark strokes
  CV.medianBlur(P, P, 5);
  const gx = new CV.Mat(), gy = new CV.Mat(); CV.Sobel(P, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(P, gy, CV.CV_32F, 0, 1, 3);
  const ch = new CV.MatVector(); CV.split(lab, ch); const Ac = ch.get(1), Bc = ch.get(2);
  CV.medianBlur(Ac, Ac, 5); CV.medianBlur(Bc, Bc, 5);
  const out = { W, H, sc, P: Uint8Array.from(PD), gx: Float32Array.from(gx.data32F), gy: Float32Array.from(gy.data32F), mat: P,
    AA: Uint8Array.from(Ac.data), BB: Uint8Array.from(Bc.data), matA: Ac, matB: Bc };
  if (keep) { keep.sm = sm; keep.ok = W / rgb.cols === sc && H / rgb.rows === sc; }   // ok: 크기(W, H)를 주고 줄인 것과 비율이 정확히 같음 = 같은 그림
  else sm.delete();
  del(lab, gx, gy, ch);
  return out;
}

function lineCandidates(pm) {
  const { W, H } = pm, edges = new CV.Mat(), lines = new CV.Mat(), ea = new CV.Mat(), eb = new CV.Mat();
  CV.Canny(pm.mat, edges, 20, 50); CV.Canny(pm.matA, ea, 6, 14); CV.Canny(pm.matB, eb, 6, 14);
  CV.bitwise_or(edges, ea, edges); CV.bitwise_or(edges, eb, edges); del(ea, eb);
  const minLen = 0.08 * Math.min(W, H);
  CV.HoughLinesP(edges, lines, 1, Math.PI / 360, 20, minLen, 0.02 * Math.max(W, H));
  const segs = [];
  for (let i = 0; i < lines.rows; i++) { const d = lines.data32S; segs.push([d[4 * i], d[4 * i + 1], d[4 * i + 2], d[4 * i + 3]]); }
  const hl = new CV.Mat(); CV.HoughLines(edges, hl, 1, Math.PI / 360, Math.round(0.12 * Math.min(W, H)));
  const nh = Math.min(hl.rows, 300);
  for (let i = 0; i < nh; i++) {                       // strongest first; turn (rho, theta) into a long pseudo-segment
    const r = hl.data32F[2 * i], th = hl.data32F[2 * i + 1], nx = Math.cos(th), ny = Math.sin(th), x0 = nx * r, y0 = ny * r, L = Math.min(W, H) * 0.3;
    segs.push([x0 - ny * L, y0 + nx * L, x0 + ny * L, y0 - nx * L]);
  }
  del(edges, lines, hl);
  // cluster segments into infinite lines (normal form n.x = rho)
  const cl = [];
  for (const [x1, y1, x2, y2] of segs) {
    const L = Math.hypot(x2 - x1, y2 - y1); if (L < 1) continue;
    let nx = -(y2 - y1) / L, ny = (x2 - x1) / L; let rho = nx * x1 + ny * y1;
    if (ny < 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; rho = -rho; }
    let hit = null;
    for (const c of cl) {
      const dot = c.nx * nx + c.ny * ny;
      if (Math.abs(dot) > Math.cos(2.5 * Math.PI / 180)) {
        const s = dot > 0 ? 1 : -1;
        if (Math.abs(c.rho - s * rho) < 0.012 * Math.max(W, H)) { hit = c; nx *= s; ny *= s; rho *= s; break; }
      }
    }
    if (hit) { const t = hit.len + L; hit.nx = (hit.nx * hit.len + nx * L) / t; hit.ny = (hit.ny * hit.len + ny * L) / t; const nn = Math.hypot(hit.nx, hit.ny); hit.nx /= nn; hit.ny /= nn; hit.rho = (hit.rho * hit.len + rho * L) / t; hit.len = t; }
    else cl.push({ nx, ny, rho, len: L });
  }
  // rank lines by how consistently one side is brighter (a paper edge) rather than by raw length:
  // pattern lines (checks, tiles, grids) flip brightness along their length or have none after closing
  const { P } = pm, dd = Math.max(3, Math.round(0.012 * Math.max(W, H)));
  const at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return (xi < 0 || yi < 0 || xi >= W || yi >= H) ? -1 : P[yi * W + xi]; };
  const stepOf = (c, MAP, thr, gain) => {
    const tx = -c.ny, ty = c.nx, x0 = c.nx * c.rho, y0 = c.ny * c.rho, D = Math.hypot(W, H);
    let pos = 0, neg = 0;
    for (let t = -D; t <= D; t += D / 120) {
      const x = x0 + tx * t, y = y0 + ty * t; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const xa = Math.round(x + c.nx * dd), ya = Math.round(y + c.ny * dd), xb = Math.round(x - c.nx * dd), yb = Math.round(y - c.ny * dd);
      if (xa < 0 || ya < 0 || xa >= W || ya >= H || xb < 0 || yb < 0 || xb >= W || yb >= H) continue;
      const st = (MAP[ya * W + xa] - MAP[yb * W + xb]) * gain;
      if (st > thr) pos += Math.min(st, 60); else if (st < -thr) neg += Math.min(-st, 60);
    }
    return Math.max(pos, neg) - 0.5 * Math.min(pos, neg);
  };
  for (const c of cl) c.step = Math.max(stepOf(c, P, 10, 1), stepOf(c, pm.AA, 10, 3), stepOf(c, pm.BB, 10, 3));
  const rank = (a, b) => b.step - a.step;
  const topN = self.PAPER_TOPN || 18;
  const horiz = cl.filter((c) => Math.abs(c.ny) >= Math.abs(c.nx)).sort(rank).slice(0, topN);
  const vert = cl.filter((c) => Math.abs(c.ny) < Math.abs(c.nx)).sort(rank).slice(0, topN);
  // the photo's own borders (paper running off the frame)
  horiz.push({ nx: 0, ny: 1, rho: 0, border: true }, { nx: 0, ny: 1, rho: H - 1, border: true });
  vert.push({ nx: 1, ny: 0, rho: 0, border: true }, { nx: 1, ny: 0, rho: W - 1, border: true });
  return { horiz, vert };
}
function intersect(a, b) {
  const det = a.nx * b.ny - a.ny * b.nx; if (Math.abs(det) < 1e-9) return null;
  return [(a.rho * b.ny - a.ny * b.rho) / det, (a.nx * b.rho - a.rho * b.nx) / det];
}
/* 앞표지 모서리: 표지는 평평한 직사각형 하나 → 긴 변 512px 그림의 색 경계 직선 가운데, 네 변 모두 안팎 색이 다른
   책 모양 사각형. 종이 찾기(밝고 고른 면)는 쓰지 않음. 선마다 '안팎 색 차이'를 한 번만 재어 누적합으로 두고,
   사각형 후보의 변 확인은 그 누적합에서 바로 읽음. 표지 밖의 그림자·탁자 띠까지 넓게 잡았으면 안쪽 선으로 */
function coverQuad(src) {
  const T0 = performance.now(), CF = self.COVER_CFG || {}, LS = CF.ls || 512;
  const sc = Math.min(1, LS / Math.max(src.width, src.height)), W = Math.max(16, Math.round(src.width * sc)), H = Math.max(16, Math.round(src.height * sc));
  const cvs = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g2 = cvs.getContext("2d", { willReadFrequently: true }); g2.imageSmoothingEnabled = true; g2.imageSmoothingQuality = "high"; g2.drawImage(src, 0, 0, W, H);
  const rgba = CV.matFromImageData(g2.getImageData(0, 0, W, H)), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete();
  CV.GaussianBlur(rgb, rgb, new CV.Size(3, 3), 0);
  const lab = new CV.Mat(); CV.cvtColor(rgb, lab, CV.COLOR_RGB2Lab); rgb.delete(); const LB = lab.data.slice();
  // 색 경계 → 직선 (밝기와 색 두 축 모두: 같은 밝기의 파란 표지와 갈색 탁자도)
  const ch = new CV.MatVector(); CV.split(lab, ch); const cL = ch.get(0), cA = ch.get(1), cB = ch.get(2), e = new CV.Mat(), ea = new CV.Mat(), eb = new CV.Mat();
  CV.Canny(cL, e, CF.c1 || 25, CF.c2 || 60); CV.Canny(cA, ea, 6, 14); CV.Canny(cB, eb, 6, 14); CV.bitwise_or(e, ea, e); CV.bitwise_or(e, eb, e);
  let hl = new CV.Mat(); { const HS = self.HOUGH_SUB ?? 1, HT = self.HOUGH_TH ?? 360, HH = self.HOUGH_HALF ?? 0, HC = self.HOUGH_CC ?? 0, E = e.data, N = W * H;
    if (HC > 0) { const seen = new Uint8Array(N), st = new Int32Array(N); for (let s0 = 0; s0 < N; s0++) { if (!E[s0] || seen[s0]) continue; let sp = 0, n = 0; st[sp++] = s0; seen[s0] = 1; const beg = n; const comp = []; while (sp) { const i = st[--sp]; comp.push(i); const x = i % W, y = (i - x) / W; for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const k = yy * W + xx; if (E[k] && !seen[k]) { seen[k] = 1; st[sp++] = k; } } } } if (comp.length < HC) for (const i of comp) E[i] = 0; } }   /* 짧은 경계 조각(글자·무늬) 지우기 */
    if (HS > 1) { if (!self._hr || self._hr.length !== N) { const R = new Uint8Array(N); let v = 12345; for (let i = 0; i < N; i++) { v = (Math.imul(v, 1103515245) + 12345) >>> 0; R[i] = (v >>> 16) & 255; } self._hr = R; } const R = self._hr, T = Math.round(256 / HS); for (let i = 0; i < N; i++) if (E[i] && R[i] >= T) E[i] = 0; }
    const HDW = self.HOUGH_DIR ?? 8;
    if (HDW > 0) {   /* (12-15 1214z13 사용자 생각 '점의 특징으로 볼 범위를 먼저 좁히기') 경계 점은 제 경계의 방향(색이 바뀌는 쪽)을 알고 있으니, 360방향 전부가 아니라 제 방향 ±HDW도에만 투표. 표 모으기·봉우리 고르기·차례는 OpenCV HoughLines와 같게 */
      const F = dirHough(E, cL.data, cA.data, cB.data, W, H, HT, HDW, Math.round((CF.hv || 0.12) * Math.min(W, H) / HS)); if (F.length) { hl.delete(); hl = CV.matFromArray(F.length / 2, 1, CV.CV_32FC2, F); } }
    else if (HH) { const w2 = W >> 1, h2 = H >> 1, m2 = new CV.Mat(h2, w2, CV.CV_8U), M2 = m2.data; for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const i = 2 * y * W + 2 * x; M2[y * w2 + x] = (E[i] | E[i + 1] | E[i + W] | E[i + W + 1]) ? 255 : 0; }
      CV.HoughLines(m2, hl, 1, Math.PI / HT, Math.round((CF.hv || 0.12) * Math.min(W, H) / 2 / HS)); m2.delete(); const F = hl.data32F; for (let i = 0; i < hl.rows; i++) { const th = F[2 * i + 1]; F[2 * i] = 2 * F[2 * i] + 0.5 * (Math.cos(th) + Math.sin(th)); } }   /* 절반 크기에서 선을 뽑고 자리를 두 배로 */
    else CV.HoughLines(e, hl, 1, Math.PI / HT, Math.round((CF.hv || 0.12) * Math.min(W, H) / HS)); }
  const nh = Math.min(hl.rows, 400), HD = hl.data32F.slice(0, 2 * nh); del(lab, ch, cL, cA, cB, e, ea, eb, hl);
  const D = Math.max(W, H), DG = Math.hypot(W, H), cl = [];
  for (let i = 0; i < nh; i++) {                                  // 비슷한 선은 하나로 (각 2.5° · 거리 1.2% 안)
    let r = HD[2 * i], th = HD[2 * i + 1], nx = Math.cos(th), ny = Math.sin(th);
    if (ny < 0 || (ny === 0 && nx < 0)) { nx = -nx; ny = -ny; r = -r; }
    let hit = null;
    for (const c of cl) { const dot = c.nx * nx + c.ny * ny; if (Math.abs(dot) > 0.99905 && Math.abs(c.rho - Math.sign(dot) * r) < 0.012 * D) { hit = c; break; } }
    if (hit) hit.n++; else cl.push({ nx, ny, rho: r, n: 1 });
  }
  // 선마다: 2px 간격으로 선 양쪽 ±dd의 색 차이 (3x3 평균 Lab, 색 축 1.5배) → 누적합
  const dd = Math.max(3, Math.round(0.012 * D)), TH = CF.th || 14, ST2 = 2, NT = Math.ceil(2 * DG / ST2) + 2;
  const col = (x, y) => { const X = Math.round(x), Y = Math.round(y); if (X < 1 || Y < 1 || X > W - 2 || Y > H - 2) return null; let l = 0, a = 0, b = 0;
    for (let j = -1; j <= 1; j++) for (let k = 3 * ((Y + j) * W + X - 1), m = 0; m < 3; m++, k += 3) { l += LB[k]; a += LB[k + 1]; b += LB[k + 2]; }
    return [l / 9, a / 9, b / 9]; };
  const dE = (p, q) => Math.hypot(p[0] - q[0], 1.5 * (p[1] - q[1]), 1.5 * (p[2] - q[2]));
  for (const c of cl) {
    const tx = -c.ny, ty = c.nx, x0 = c.nx * c.rho, y0 = c.ny * c.rho, OK = new Float32Array(NT + 1), EV = new Float32Array(NT + 1), VA = new Float32Array(NT + 1); let tot = 0, run = 0;
    for (let i = 0; i < NT; i++) { const t = -DG + i * ST2, x = x0 + tx * t, y = y0 + ty * t; let ok = 0, ev = 0, va = 0;
      if (x >= 0 && y >= 0 && x < W && y < H) { const a = col(x + c.nx * dd, y + c.ny * dd), b = a && col(x - c.nx * dd, y - c.ny * dd); if (b) { const d = dE(a, b); va = 1; ev = Math.min(d, 60); if (d > TH) ok = 1; } }
      OK[i + 1] = OK[i] + ok; EV[i + 1] = EV[i] + ev; VA[i + 1] = VA[i] + va; if (va) { run = Math.max(0, run + (ok ? 1 : -1.5)); if (run > tot) tot = run; } }
    Object.assign(c, { tx, ty, x0, y0, OK, EV, VA, tot });   // tot: 색이 다른 곳이 가장 길게 이어진 길이 (60% 넘게 다른 구간)
  }
  const tOf = (c, p) => (p[0] - c.x0) * c.tx + (p[1] - c.y0) * c.ty;
  const sup = (c, p, q) => {                                     // 선 c 위 p~q 구간(양 끝 6% 빼고)의 [색 다른 비율, 평균 차이]
    let a = tOf(c, p), b = tOf(c, q); if (a > b) [a, b] = [b, a]; const m = 0.06 * (b - a);
    const i0 = clamp(Math.round((a + m + DG) / ST2), 0, NT), i1 = clamp(Math.round((b - m + DG) / ST2), 0, NT), v = c.VA[i1] - c.VA[i0];
    return v >= 8 ? [(c.OK[i1] - c.OK[i0]) / v, (c.EV[i1] - c.EV[i0]) / v] : [0, 0]; };
  const TOPN = CF.topn || 16, rank = (a, b) => b.tot - a.tot, AX = Math.cos((CF.tilt || 35) * Math.PI / 180);   // (표지 변은 사진의 가로·세로에서 35° 안)
  const hz = cl.filter((c) => Math.abs(c.ny) >= AX).sort(rank).slice(0, TOPN), vt = cl.filter((c) => Math.abs(c.nx) >= AX).sort(rank).slice(0, TOPN);
  const yAt = (l) => (l.rho - l.nx * W / 2) / l.ny, xAt = (l) => (l.rho - l.ny * H / 2) / l.nx;
  hz.sort((a, b) => yAt(a) - yAt(b)); vt.sort((a, b) => xAt(a) - xAt(b));
  const A = W * H, ANG = CF.ang || 22, PAR = CF.par || 12;
  const geo = (q) => {                                           // 넓이·각·평행·긴 변/짧은 변 (표지 모양이 아니면 null)
    if (q.some((p) => !p || p[0] < -0.02 * W || p[1] < -0.02 * H || p[0] > 1.02 * W || p[1] > 1.02 * H)) return null;
    const ar = Math.abs(polyArea(q)) / A; if (ar < (CF.amin || 0.06) || ar > (CF.amax || 0.92)) return null;
    for (let i = 0; i < 4; i++) { const p = q[(i + 3) % 4], o = q[i], r = q[(i + 1) % 4], ux = p[0] - o[0], uy = p[1] - o[1], vx = r[0] - o[0], vy = r[1] - o[1];
      if (ux * vy - uy * vx >= 0) return null;                    // (볼록, 같은 방향)
      const an = Math.acos(clamp((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) + 1e-9), -1, 1)) * 57.2958; if (Math.abs(an - 90) > ANG) return null; }
    const an = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]), par = (x, y) => { const d = Math.abs(x - y) % Math.PI; return Math.min(d, Math.PI - d) * 57.2958; };
    if (par(an(q[0], q[1]), an(q[3], q[2])) > PAR || par(an(q[0], q[3]), an(q[1], q[2])) > PAR) return null;
    const s1 = (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2, s2 = (Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + Math.hypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
    const asp = Math.max(s1, s2) / Math.max(1, Math.min(s1, s2)); if (asp < (CF.asmin || 1.1) || asp > (CF.asmax || 2.0)) return null;
    return { ar, asp }; };
  const make = (h1, v2, h2, v1) => {                             // 위·오른쪽·아래·왼쪽 선 → 후보 (네 변의 색 차이 포함)
    const q = [intersect(h1, v1), intersect(h1, v2), intersect(h2, v2), intersect(h2, v1)], g = geo(q); if (!g) return null;
    const L4 = [h1, v2, h2, v1], SE = L4.map((l, i) => sup(l, q[i], q[(i + 1) % 4])), S = SE.map((x) => x[0]), E = SE.map((x) => x[1]);
    return { q, L4, ...g, S, E, mn: Math.min(...S), me: (S[0] + S[1] + S[2] + S[3]) / 4, em: (E[0] + E[1] + E[2] + E[3]) / 4 }; };
  const cands = []; let nq = 0;
  for (let a = 0; a < hz.length; a++) for (let b = a + 1; b < hz.length; b++) for (let c = 0; c < vt.length; c++) for (let d = c + 1; d < vt.length; d++) {
    const x = make(hz[a], vt[d], hz[b], vt[c]); if (!x) continue; nq++;
    if (x.mn >= (CF.mn || 0.5) && x.me >= (CF.me || 0.7)) cands.push(x); }
  const book = (x) => x.asp >= 1.22 && x.asp <= 1.65, score = (x) => x.mn + x.me + (book(x) ? 0.3 : 0);
  const near = (a, b, d) => a.q.every((p) => b.q.some((o) => Math.hypot(p[0] - o[0], p[1] - o[1]) <= d * D));
  const inside = (a, b) => a.q.every(([x, y]) => inQuad(b.q, [x, y], 0.015 * D));
  let best = null; const LOG = { lines: [hz.length, vt.length], nq, n: cands.length, moved: [] };
  if (cands.length) {
    // 가장 또렷한 무리 가운데 가장 큰 것 (표지 안의 그림·띠 상자보다 표지 전체)
    const top = Math.max(...cands.map(score)), grp = cands.filter((x) => score(x) >= top - 0.05), L = grp.reduce((a, b) => (b.ar > a.ar ? b : a));
    best = grp.filter((x) => x.ar >= 0.85 * L.ar && near(x, L, 0.05)).reduce((a, b) => (b.em + Math.min(...b.E) > a.em + Math.min(...a.E) ? b : a));
    // 흰 띠만 잡은 것 (위쪽이 흰 바탕인 표지): 그것을 품는 1.4배 넘게 큰 책 모양 사각형의 변이 충분히 또렷하면 그쪽
    const big = cands.filter((x) => x !== best && x.ar >= 1.4 * best.ar && book(x) && x.mn >= 0.75 && x.me >= 0.9 && inside(best, x));
    if (big.length) best = big.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && b.ar < a.ar) ? b : a));
    // 변마다: 표지 밖의 띠(탁자·그림자)까지 잡았는지 - 바깥 선과 그 안쪽의 나란한 선 사이 띠를 봄. 표지의 일부(흰 띠, 검은 띠)면
    // 양옆 변이 띠를 따라 표지 가장자리로 이어지고, 탁자면 양옆 변이 띠에서 끊기고 띠가 옆 변 너머 탁자로 이어짐
    // 선 c 위 p~q 짧은 구간을 1px 간격으로 잰 색 다른 비율 (잴 수 없을 만큼 좁으면 null)
    const seg = (c, p, q) => {
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.floor(L * 0.7); if (n < 3) return null; let ok = 0, v = 0;
      for (let k = 0; k < n; k++) { const t = 0.15 + 0.7 * (k + 0.5) / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t;
        const a = col(x + c.nx * dd, y + c.ny * dd), b = col(x - c.nx * dd, y - c.ny * dd); if (!a || !b) continue; v++; if (dE(a, b) > TH) ok++; }
      return v >= 3 ? ok / v : null; };
    // 선 c가 진짜 변 위에 놓였는지: p~q 구간(양 끝 8% 빼고) 2px마다 선에서 ±1% 안의 가장 급한 색 변화 자리가 선에서 0.4% 안인 비율
    // (띠를 비스듬히 가로지르는 선은 가장 급한 자리가 이 가장자리에서 저 가장자리로 옮겨 다님)
    const RE = Math.max(3, Math.round(0.01 * D)), TE = Math.max(1, Math.round(0.004 * D));
    const onEdge = (c, p, q) => { if (c.oe != null) return c.oe; const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(8, Math.round(L / 2)); let ok = 0, v = 0;
      for (let k = 0; k < n; k++) { const t = 0.08 + 0.84 * (k + 0.5) / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; let bg = -1, bo = 0, bad = false;
        for (let o = -RE; o <= RE; o++) { const a = col(x + c.nx * (o + 2), y + c.ny * (o + 2)), b = col(x + c.nx * (o - 2), y + c.ny * (o - 2)); if (!a || !b) { bad = true; break; } const g = dE(a, b); if (g > bg) { bg = g; bo = o; } }
        if (bad) continue; v++; if (bg > TH && Math.abs(bo) <= TE) ok++; }
      return (c.oe = v >= 8 ? ok / v : 0); };
    const med = (arr) => { const s2 = arr.slice().sort((a, b) => a - b); return s2[s2.length >> 1]; };
    const colIn = (pts) => { const P = pts.map(([x, y]) => col(x, y)).filter(Boolean); return P.length >= 5 ? [0, 1, 2].map((j) => med(P.map((c) => c[j]))) : null; };
    // 안쪽 선 후보는 그 방향의 선 전부에서 (사각형을 짜는 16개에 못 든 변도: 표지의 진짜 변이 탁자 띠의 선들보다 짧게 이어져 순위가 밀린 경우)
    const hzA = CF.alt16 ? hz : cl.filter((c) => Math.abs(c.ny) >= AX), vtA = CF.alt16 ? vt : cl.filter((c) => Math.abs(c.nx) >= AX), fam = (i) => (i % 2 ? vtA : hzA);
    for (let i = 0; i < 4; i++) {
      for (let guard = 0; guard < 6; guard++) {
        const l = best.L4[i], p = best.q[i], q = best.q[(i + 1) % 4], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const cx = (best.q[0][0] + best.q[1][0] + best.q[2][0] + best.q[3][0]) / 4, cy = (best.q[0][1] + best.q[1][1] + best.q[2][1] + best.q[3][1]) / 4;
        const sgn = (cx - m[0]) * l.nx + (cy - m[1]) * l.ny > 0 ? 1 : -1, nx = sgn * l.nx, ny = sgn * l.ny;
        const alts = fam(i).filter((o) => o !== l && Math.abs(o.nx * l.nx + o.ny * l.ny) > 0.9962).map((o) => {      // (5° 안 평행, 안쪽 1~25%)
          const sg = o.nx * l.nx + o.ny * l.ny > 0 ? 1 : -1; return { o, dist: (sg * o.rho - (m[0] * sg * o.nx + m[1] * sg * o.ny)) * (sg * o.nx * nx + sg * o.ny * ny) };
        }).filter((z) => z.dist >= 0.008 * D && z.dist <= 0.25 * D).sort((a, b) => a.dist - b.dist);
        let moved = false;
        // 먼저 진짜 변 위에 놓인 안쪽 선만 견주고(띠를 비스듬히 지나는 선에 걸려 멈추지 않게), 옮기지 못했으면 모든 선으로
        for (const real of CF.noreal ? [false] : [true, false]) { if (moved) break;
        for (const { o, dist } of alts) {
          const L4 = best.L4.slice(); L4[i] = o; const y = make(L4[0], L4[1], L4[2], L4[3]);
          if (!y || y.S[i] < 0.8 || y.mn < 0.6 || y.ar < 0.45 * best.ar) continue;     // (안쪽 선이 표지 변답지 않으면 다음 선)
          if (real && onEdge(o, y.q[i], y.q[(i + 1) % 4]) < 0.8) continue;
          // 띠가 표지 밖인지: (가) 양옆 변이 띠에서 끊기거나 띠가 옆 변 너머 바깥으로 같은 색으로 이어짐 (탁자) / (나) 좁은 띠(8% 안)가 바깥보다 어두움 (그림자)
          const lp = best.L4[(i + 3) % 4], ln = best.L4[(i + 1) % 4], sp = seg(lp, p, y.q[i]), sn = seg(ln, q, y.q[(i + 1) % 4]);
          const ns = 12, band = [], out = [];
          for (let k = 0; k < ns; k++) { const t = 0.15 + 0.7 * (k + 0.5) / ns, a = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], b = [y.q[i][0] + (y.q[(i + 1) % 4][0] - y.q[i][0]) * t, y.q[i][1] + (y.q[(i + 1) % 4][1] - y.q[i][1]) * t];
            band.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); out.push([a[0] - nx * 1.5 * dd, a[1] - ny * 1.5 * dd]); }
          const cb = colIn(band), co = colIn(out), cr = (c) => Math.hypot(c[1] - 128, c[2] - 128);
          // 띠의 양 끝이 옆 변 너머 바깥과 같은 색으로 이어지는지 (탁자 띠는 표지 옆 탁자로 이어짐)
          const conn = (c0, c1, ln2) => { const ip = [], op = [], ctr = y.q.reduce((a, z) => [a[0] + z[0] / 4, a[1] + z[1] / 4], [0, 0]), sg = (ctr[0] - c0[0]) * ln2.nx + (ctr[1] - c0[1]) * ln2.ny > 0 ? -1 : 1;
            for (let k = 0; k < 6; k++) { const t = 0.2 + 0.6 * (k + 0.5) / 6, x = c0[0] + (c1[0] - c0[0]) * t, yy = c0[1] + (c1[1] - c0[1]) * t; ip.push([x - sg * ln2.nx * 1.5 * dd, yy - sg * ln2.ny * 1.5 * dd]); op.push([x + sg * ln2.nx * 1.5 * dd, yy + sg * ln2.ny * 1.5 * dd]); }
            const a = colIn(ip), b = colIn(op); return a && b ? dE(a, b) : null; };
          const kp = conn(p, y.q[i], lp), kn = conn(q, y.q[(i + 1) % 4], ln), mn2 = Math.min(sp ?? 1, sn ?? 1);
          const cut = (sp != null || sn != null) && (mn2 < 0.5 || mn2 <= 0.65 && (kp != null && kp <= 18 || kn != null && kn <= 18));
          // 그림자: 바깥보다 10 넘게 어둡고 - 빛깔이 같거나(30° 안), 둘 다 무채색이거나, 아주 어두워 빛깔이 사라진 띠
          const hue = (c) => Math.atan2(c[2] - 128, c[1] - 128), dh = (a, b) => { const d = Math.abs(hue(a) - hue(b)) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d); };
          const shadow = !!(cb && co && dist <= 0.08 * D && cb[0] < co[0] - 10 && (
            cr(cb) >= 4 && cr(co) >= 4 && dh(cb, co) < 0.52 && cb[0] >= 0.25 * co[0] || cr(cb) < 6 && cr(co) < 6 && cb[0] >= 0.35 * co[0] || cr(cb) < 7 && cr(co) >= 7 && cb[0] < 0.6 * co[0]));
          if (sp == null && sn == null) continue;                                       // (띠가 너무 좁아 못 잼 → 더 안쪽 선과 견줌)
          if (!cut && !shadow) break;                                                     // 띠도 표지 → 이 변은 여기까지
          LOG.moved.push([i, +(dist / D * 100).toFixed(1)].concat(real ? ["real"] : [])); best = y; moved = true; break;
        } }
        if (!moved) break;
      }
    }
  }
  LOG.ms = Math.round(performance.now() - T0); self.COVER_LOG = LOG;
  if (!best) return null;
  LOG.best = { ar: +best.ar.toFixed(3), S: best.S.map((v) => +v.toFixed(2)), asp: +best.asp.toFixed(2) };
  if (best.mn < (CF.okmn ?? 0.7) || best.me < (CF.okme ?? 0.85)) { LOG.weak = true; return null; }   // 네 변이 덜 또렷하면 종이 찾기로
  // 변마다 더 큰 그림(긴 변 1280px)에서 ±10px(사진의 0.8%) 안의 가장 급한 색 변화 자리 40곳에 직선을 맞춤 (512px의 1px = 사진의 0.2%)
  let out = best.q.map(([x, y]) => [(x + 0.5) / sc - 0.5, (y + 0.5) / sc - 0.5]);
  if (!CF.noref) try {
    const s2 = Math.min(1, (CF.ls2 || 1280) / Math.max(src.width, src.height)), W2 = Math.round(src.width * s2), H2 = Math.round(src.height * s2);
    const c2 = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W2, H2) : Object.assign(document.createElement("canvas"), { width: W2, height: H2 });
    const x2 = c2.getContext("2d", { willReadFrequently: true }); x2.imageSmoothingQuality = "high"; x2.drawImage(src, 0, 0, W2, H2);
    const m4 = CV.matFromImageData(x2.getImageData(0, 0, W2, H2)), m3 = new CV.Mat(); CV.cvtColor(m4, m3, CV.COLOR_RGBA2RGB); m4.delete();
    const lb2 = new CV.Mat(); CV.cvtColor(m3, lb2, CV.COLOR_RGB2Lab); m3.delete(); const L2 = lb2.data.slice(); lb2.delete();
    const c3 = (x, y) => { const X = Math.round(x), Y = Math.round(y); if (X < 1 || Y < 1 || X > W2 - 2 || Y > H2 - 2) return null; let l = 0, a = 0, b = 0;
      for (let j = -1; j <= 1; j++) for (let k = 3 * ((Y + j) * W2 + X - 1), m = 0; m < 3; m++, k += 3) { l += L2[k]; a += L2[k + 1]; b += L2[k + 2]; }
      return [l / 9, a / 9, b / 9]; };
    const k2 = s2 / sc, R = Math.max(4, Math.round(0.008 * Math.max(W2, H2))), Q = best.q.map(([x, y]) => [(x + 0.5) * k2 - 0.5, (y + 0.5) * k2 - 0.5]);
    const fit = (pts) => { let mx = 0, my = 0; for (const z of pts) { mx += z[0]; my += z[1]; } mx /= pts.length; my /= pts.length; let sxx = 0, sxy = 0, syy = 0;
      for (const z of pts) { const dx = z[0] - mx, dy = z[1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), nx = -Math.sin(th), ny = Math.cos(th); return { nx, ny, rho: nx * mx + ny * my }; };
    const L4 = best.L4.map((l, i) => {
      const p = Q[i], q = Q[(i + 1) % 4], pts = [];
      for (let k = 0; k < 40; k++) { const t = 0.06 + 0.88 * (k + 0.5) / 40, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; let bo = 0, bg = -1; const gs = [];
        for (let o = -R; o <= R; o++) { const a = c3(x + l.nx * (o + 2), y + l.ny * (o + 2)), b = c3(x + l.nx * (o - 2), y + l.ny * (o - 2)), g = a && b ? dE(a, b) : -1; gs.push(g); if (g > bg) { bg = g; bo = o; } }
        if (bg < TH || bo <= -R || bo >= R) continue;
        const g0 = gs[bo + R - 1], g1 = gs[bo + R], g2 = gs[bo + R + 1], den = g0 - 2 * g1 + g2, off = bo + (g0 >= 0 && g2 >= 0 && den < 0 ? clamp(0.5 * (g0 - g2) / den, -0.5, 0.5) : 0);
        pts.push([x + l.nx * off, y + l.ny * off]); }
      const res = (z, g) => Math.abs(g.nx * z[0] + g.ny * z[1] - g.rho), same = (f) => { if (f.nx * l.nx + f.ny * l.ny < 0) { f.nx = -f.nx; f.ny = -f.ny; f.rho = -f.rho; } return f; };
      if (pts.length >= 16) { let f = fit(pts); const keep = pts.filter((z) => res(z, f) <= 1.5);   // (튀는 자리 빼고 다시)
        if (keep.length >= 12) { f = same(fit(keep)); if (f.nx * l.nx + f.ny * l.ny > 0.9994) return f; } }   // (2° 넘게 돌면 아래로)
      /* 가까이에서 못 맞춤 = 512px에서 고른 선이 변을 비스듬히 가로지름 (변 확인은 선 양쪽 ±1.2%의 색만 보므로 그 안에서 기운 선도
         통과함: 띠를 걸러 안쪽 선으로 옮길 때 생김). 넓게(±2.2%) 다시: 자리마다 급한 색 변화를 둘까지 모아, 두 점을 잇는 직선 가운데
         가장 많은 자리(색 변화 크기의 합)가 1.5px 안에 놓이는 것 - 40곳 중 22곳 넘게 놓이고 6° 안으로 돌 때만 */
      const RW = Math.max(R, Math.round(0.022 * Math.max(W2, H2))), pk = [];
      for (let k = 0; k < 40; k++) { const t = 0.06 + 0.88 * (k + 0.5) / 40, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, gs = [];
        for (let o = -RW; o <= RW; o++) { const a = c3(x + l.nx * (o + 2), y + l.ny * (o + 2)), b = c3(x + l.nx * (o - 2), y + l.ny * (o - 2)); gs.push(a && b ? dE(a, b) : -1); }
        const tops = []; for (let j = 1; j < gs.length - 1; j++) if (gs[j] >= TH && gs[j] >= gs[j - 1] && gs[j] > gs[j + 1]) tops.push(j);
        tops.sort((a, b) => gs[b] - gs[a]);
        for (const j of tops.slice(0, 2)) { const den = gs[j - 1] - 2 * gs[j] + gs[j + 1], off = j - RW + (gs[j - 1] >= 0 && gs[j + 1] >= 0 && den < 0 ? clamp(0.5 * (gs[j - 1] - gs[j + 1]) / den, -0.5, 0.5) : 0);
          pk.push([x + l.nx * off, y + l.ny * off, k, Math.min(gs[j], 60)]); } }
      let bs = 0, bf = null;
      for (let a = 0; a < pk.length; a++) for (let b = a + 1; b < pk.length; b++) { if (pk[b][2] - pk[a][2] < 10) continue;
        const dx = pk[b][0] - pk[a][0], dy = pk[b][1] - pk[a][1], L = Math.hypot(dx, dy), f = same({ nx: -dy / L, ny: dx / L, rho: (-dy * pk[a][0] + dx * pk[a][1]) / L });
        if (f.nx * l.nx + f.ny * l.ny < 0.9945) continue;
        let sc2 = 0, n = 0, last = -1, lg = 0;                      // (자리마다 가장 큰 것 하나만 셈)
        for (const z of pk) { if (res(z, f) > 1.5) continue; if (z[2] !== last) { sc2 += lg; lg = 0; last = z[2]; n++; } if (z[3] > lg) lg = z[3]; }
        sc2 += lg; if (n >= 22 && sc2 > bs) { bs = sc2; bf = f; } }
      if (!bf) return null;
      const inl = pk.filter((z) => res(z, bf) <= 1.5); if (inl.length < 16) return null;
      const f = same(fit(inl)); f.wide = true; return f.nx * l.nx + f.ny * l.ny > 0.9945 ? f : null;
    });
    const ln = L4.map((f, i) => f || { nx: best.L4[i].nx, ny: best.L4[i].ny, rho: best.L4[i].rho * k2 + (k2 - 1) * 0.5 * (best.L4[i].nx + best.L4[i].ny) });   // (못 맞춘 변은 512px의 선)
    const old = (i) => ({ nx: best.L4[i].nx, ny: best.L4[i].ny, rho: best.L4[i].rho * k2 + (k2 - 1) * 0.5 * (best.L4[i].nx + best.L4[i].ny) });
    const quad = () => [intersect(ln[0], ln[3]), intersect(ln[0], ln[1]), intersect(ln[2], ln[1]), intersect(ln[2], ln[3])];
    // 넓게 다시 맞춘 변: 그 변의 안팎 색이 80% 넘게 달라야 씀 (표지 안의 가는 선·글자 줄에 붙지 않게), 아니면 512px의 선
    const sup = (a, b, f) => { let ok = 0, v = 0; for (let k = 0; k < 24; k++) { const t = 0.08 + 0.84 * (k + 0.5) / 24, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, dq = dd * k2, u = c3(x + f.nx * dq, y + f.ny * dq), w = c3(x - f.nx * dq, y - f.ny * dq); if (!u || !w) continue; v++; if (dE(u, w) > TH) ok++; } return v >= 8 ? ok / v : 0; };
    let q2 = quad();
    if (q2.every(Boolean)) for (let i = 0; i < 4; i++) if (ln[i].wide && sup(q2[i], q2[(i + 1) % 4], ln[i]) < 0.8) { ln[i] = old(i); L4[i] = null; }
    q2 = quad();
    if (q2.every((z, i) => z && Math.hypot(z[0] - Q[i][0], z[1] - Q[i][1]) <= 0.04 * Math.max(W2, H2))) out = q2.map(([x, y]) => [(x + 0.5) / s2 - 0.5, (y + 0.5) / s2 - 0.5]);
    LOG.ref = L4.map((f) => (f ? (f.wide ? "wide" : true) : false));
  } catch (e) { console.warn("cover refine", e); }
  LOG.total = Math.round(performance.now() - T0);
  return orderQuad(out.map(([x, y]) => [clamp(x, 0, src.width - 1), clamp(y, 0, src.height - 1)]));
}
function coverQuadSafe(src) { try { return coverQuad(src); } catch (e) { console.warn("cover", e); return null; } }
/* 그림 쪽(표지·포스터·안내문·지폐 - 종이 바탕이 아닌 쪽) 흐름 (12-07 시제품 walkproto·edgeproto2 → 작업본, 사용자: "지금 이 상태로 다음 빌드에 넣고")
   ① 네 변 검사: 변을 따라 안·밖 색이 바뀌는 자리가 매끈한 곡선 하나 위에 놓이는지 + 한 변만 바깥 색이 다른지
   ② 분명히 의심스러울 때만 테두리 따라가기: 가장 믿을 만한 변을 붙잡고 실제 가장자리를 따라가 모서리를 다시 찾음 → 새 사각형이 나을 때만 바꿈
   ③ 휜 변(처짐이 그 변 길이의 1% 넘음)이 있으면 테두리로 펴기: 테두리 곡선에 원통꼴 면을 맞춰 안쪽까지 폄 (맞지 않으면 지금처럼 원근만)
   시험(12-07): 펼친 책자 r3 13.4 → 1.5%, 마스크팩 r5 43.7 → 0.9%, 표지 20장 그대로(19번 1.16 → 1.21%), 합성 휜 그림 남은 휨 0.53~1.06 → 0.12~0.18% */
function picLab(rgb) {                                   // 작은 Lab 사본(긴 변 1000) + 따라가기용 더 흐린 사본(무늬 있는 천·깔판의 결을 지움)
  const lsc = Math.min(1, 1000 / Math.max(rgb.cols, rgb.rows)), smc = new CV.Mat(); CV.resize(rgb, smc, new CV.Size(0, 0), lsc, lsc, CV.INTER_AREA);
  const blr = new CV.Mat(); CV.GaussianBlur(smc, blr, new CV.Size(3, 3), 0); smc.delete();
  const labM = new CV.Mat(); CV.cvtColor(blr, labM, CV.COLOR_RGB2Lab); blr.delete();
  const lbM = new CV.Mat(); CV.GaussianBlur(labM, lbM, new CV.Size(9, 9), 0);
  const lab = { L: Uint8Array.from(labM.data), W: labM.cols, H: labM.rows, sc: lsc }, labW = { L: Uint8Array.from(lbM.data), W: lbM.cols, H: lbM.rows, sc: lsc };
  del(labM, lbM); return { lab, labW };
}
// 변을 따라 59곳, 변에 수직으로 ±4.5% 안에서 '바로 안쪽 색'과 '바로 바깥 색'이 가장 크게 다른 자리 (곳마다 최대 3개)
function epCands(lab, corners) {
  const { L, W, H, sc } = lab, D = Math.max(W, H), Q = corners.map((p) => [p[0] * sc, p[1] * sc]), out = [];
  const px = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [L[i] * 0.6, L[i + 1], L[i + 2]]; };
  const cx = Q.reduce((a, p) => a + p[0] / 4, 0), cy = Q.reduce((a, p) => a + p[1] / 4, 0), r = Math.round(0.045 * D);
  for (let i = 0; i < 4; i++) {
    const a = Q[i], b = Q[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let n = [-d[1], d[0]]; if ((cx - a[0]) * n[0] + (cy - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
    const side = [];
    for (let k = 1; k < 60; k++) {
      const sv = k / 60, p = [a[0] + d[0] * sv * len, a[1] + d[1] * sv * len], prof = [];
      for (let o = -r - 5; o <= r + 5; o++) { const c = [0, 0, 0];
        for (const t of [-1.5, 0, 1.5]) { const v = px(p[0] + d[0] * t + n[0] * o, p[1] + d[1] * t + n[1] * o); c[0] += v[0] / 3; c[1] += v[1] / 3; c[2] += v[2] / 3; } prof.push(c); }
      const st = new Float32Array(2 * r + 1);
      for (let o = -r; o <= r; o++) { const j = o + r + 5; let s2 = 0;
        for (let c = 0; c < 3; c++) { const ins = (prof[j + 2][c] + prof[j + 3][c] + prof[j + 4][c]) / 3, outs = (prof[j - 2][c] + prof[j - 3][c] + prof[j - 4][c]) / 3; s2 += (ins - outs) ** 2; } st[o + r] = Math.sqrt(s2); }
      const pk = []; for (let j = 1; j < 2 * r; j++) if (st[j] >= 8 && st[j] >= st[j - 1] && st[j] > st[j + 1]) { let top = true; for (let q = Math.max(0, j - 4); q <= Math.min(2 * r, j + 4); q++) if (st[q] > st[j]) top = false;
        if (top) { const den = st[j - 1] - 2 * st[j] + st[j + 1], sub = den < 0 ? 0.5 * (st[j - 1] - st[j + 1]) / den : 0; pk.push({ o: j - r + sub, w: st[j] }); } }
      pk.sort((x, y) => y.w - x.w);
      for (const q of pk.slice(0, 3)) side.push({ k, sv, px: (p[0] + n[0] * q.o) / sc, py: (p[1] + n[1] * q.o) / sc, w: q.w });
    }
    out.push(side);
  }
  return out;
}
function epQuad2(pts) {                                   // 2차 곡선 o = c0 + c1 s + c2 s² (최소제곱)
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (const [s, o] of pts) { const q = s * s; s0++; s1 += s; s2 += q; s3 += q * s; s4 += q * q; y0 += o; y1 += o * s; y2 += o * q; }
  const A = [[s0, s1, s2, y0], [s1, s2, s3, y1], [s2, s3, s4, y2]];
  for (let i = 0; i < 3; i++) { let p = i; for (let r = i + 1; r < 3; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r; [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-12) return null;
    for (let r = 0; r < 3; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 4; c++) A[r][c] -= f * A[i][c]; } }
  return [A[0][3] / A[0][0], A[1][3] / A[1][1], A[2][3] / A[2][2]];
}
// 매끈한 곡선 검사: cands = [{k(곳 번호), s(0..1), o(어긋남 px), w(색 차이)}…], D = 편 면 긴 변, Ls = 그 변 길이
function epSmooth(cands, D, Ls) {
  const use = cands.filter((p) => p.s >= 0.12 && p.s <= 0.88), ks = [...new Set(use.map((p) => p.k))], nK = 45;
  if (ks.length < 20) return { ok: false, why: "변이 안 보임 " + ks.length + "/" + nK };
  const tol = 0.0015 * D, at = (c, s) => c[0] + c[1] * s + c[2] * s * s, byK = new Map(); for (const p of use) { if (!byK.has(p.k)) byK.set(p.k, []); byK.get(p.k).push(p); }
  const pick = (c) => { const inl = []; let score = 0; for (const [, ps] of byK) { let best = null, bd = tol; for (const p of ps) { const dd = Math.abs(p.o - at(c, p.s)); if (dd <= bd) { bd = dd; best = p; } } if (best) { inl.push(best); score += Math.min(best.w, 30); } } return { inl, score }; };
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const third = [use.filter((p) => p.s < 0.37), use.filter((p) => p.s >= 0.37 && p.s <= 0.63), use.filter((p) => p.s > 0.63)]; if (third.some((t) => !t.length)) return { ok: false, why: "한쪽만" };
  let best = null;
  for (let it = 0; it < 400; it++) { const tri = third.map((t) => t[Math.floor(rnd() * t.length)]), c = epQuad2(tri.map((p) => [p.s, p.o])); if (!c) continue;
    if (Math.abs(c[2]) / 4 > 0.06 * Ls) continue; const r = pick(c); if (!best || r.score > best.score) best = { c, ...r }; }
  if (!best) return { ok: false, why: "맞춤 실패" };
  let c = best.c, inl = best.inl; for (let it = 0; it < 3; it++) { const c2 = epQuad2(inl.map((p) => [p.s, p.o])); if (!c2) break; c = c2; inl = pick(c).inl; if (inl.length < 12) break; }
  const frac = inl.length / nK, span = inl.length ? Math.max(...inl.map((p) => p.s)) - Math.min(...inl.map((p) => p.s)) : 0;
  const ends = Math.max(Math.abs(at(c, 0)), Math.abs(at(c, 1))), info = { frac: +frac.toFixed(2), span: +span.toFixed(2), sag: +(-c[2] / 4 / Ls * 100).toFixed(2) };
  if (frac < 0.75) return { ok: false, why: "계단·물결 (곡선 위 " + Math.round(frac * 100) + "%)", ...info };
  if (span < 0.6) return { ok: false, why: "한쪽만", ...info };
  if (ends > 0.045 * D) return { ok: false, why: "너무 큼", ...info };
  return { ok: true, c, ...info };
}
// 네 변 검사: 사각형을 편 면(긴 변 1400) 좌표로 옮겨 변마다 매끈한 곡선 검사 → [{ok, why, c, frac, sag}…]
function epSides(lab, Q, W0, H0) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const w0 = (d(Q[0], Q[1]) + d(Q[3], Q[2])) / 2, h0 = (d(Q[0], Q[3]) + d(Q[1], Q[2])) / 2, sc = (W0 ? 1 : 1400 / Math.max(w0, h0)), W = W0 || Math.round(w0 * sc), H = H0 || Math.round(h0 * sc), D = Math.max(W, H);
  const sp = CV.matFromArray(4, 1, CV.CV_32FC2, Q.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]), M = CV.getPerspectiveTransform(sp, dp), m = M.data64F.slice(); del(sp, dp, M);
  const fw = (x, y) => { const z = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / z, (m[3] * x + m[4] * y + m[5]) / z]; };
  const tr = epCands(lab, Q);
  return [0, 1, 2, 3].map((side) => epSmooth((tr[side] || []).map((p) => { const [X, Y] = fw(p.px, p.py);
    const [s, o] = side === 0 ? [X / (W - 1), Y] : side === 1 ? [Y / (H - 1), X - (W - 1)] : side === 2 ? [X / (W - 1), Y - (H - 1)] : [Y / (H - 1), X]; return { k: p.k, s, o, w: p.w }; }), D, side % 2 ? H - 1 : W - 1));
}
// 바깥 색 검사: 변마다 바깥 1.2·2% 띠의 색 중앙값 → 한 변만 나머지 셋과 30 넘게 다르면 그 변(모서리를 잘못 잡은 표시)
function epOutside(lab, Q) {
  const lsc = lab.sc, q = Q.map((p) => [p[0] * lsc, p[1] * lsc]), D = Math.max(lab.W, lab.H), cx = q.reduce((a, p) => a + p[0] / 4, 0), cy = q.reduce((a, p) => a + p[1] / 4, 0);
  const atL = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, lab.H - 1)) * lab.W + Math.round(clamp(x, 0, lab.W - 1))); return [lab.L[i] * 0.6, lab.L[i + 1], lab.L[i + 2]]; };
  const med = (vs) => [0, 1, 2].map((k) => vs.map((v) => v[k]).sort((a, b) => a - b)[vs.length >> 1]), dd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const cols = [0, 1, 2, 3].map((i) => { const a = q[i], b = q[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let n = [(a[1] - b[1]) / l, (b[0] - a[0]) / l]; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((cx - m[0]) * n[0] + (cy - m[1]) * n[1] > 0) n = [-n[0], -n[1]];
    const vs = []; for (let s = 0.2; s <= 0.8; s += 0.05) for (const k of [0.012, 0.02]) vs.push(atL(a[0] + (b[0] - a[0]) * s + n[0] * k * D, a[1] + (b[1] - a[1]) * s + n[1] * k * D)); return med(vs); });
  const diff = cols.map((c, i) => dd(c, med(cols.filter((_, j) => j !== i)))); let odd = -1, big = 0; diff.forEach((v, i) => { if (v > big) { big = v; odd = i; } });
  return { odd: big > 30 ? odd : -1, diff: diff.map((v) => Math.round(v)) };
}
// ①② 그림 쪽 모서리 다듬기: rgb = 그 사진(Q와 같은 좌표), 돌려줌 = 새 사각형(나을 때만) 또는 Q 그대로
function picWalk(rgb, Q0) {
  if (self.NO_PICWALK || !Q0) return Q0;
  const t0 = performance.now(), Q = orderQuad(Q0), PW = rgb.cols, PH = rgb.rows, { lab, labW } = picLab(rgb), lsc = lab.sc;
  const s0 = epSides(lab, Q), o0 = epOutside(lab, Q), nOk = (s) => s.filter((f) => f.ok).length, score = (s, o) => nOk(s) + (o.odd < 0 ? 1 : 0);
  const log = self.PICWALK_LOG = { s0: s0.map((f) => f.ok ? "O" : f.why), o0: o0.diff, walked: false };
  // 따라가기는 사각형이 분명히 의심스러울 때만: 변이 '너무 큼'·'한쪽만'·'점 적음'이거나 곡선 위 비율이 65% 아래, 또는 한 변만 바깥 색이 다르면서 검사에 걸린 변도 있을 때
  // (네 변이 모두 매끈하게 맞으면 바깥 색만으로는 따라가지 않음: 표지 18번 - 깔판 끝 색이 달라 걸렸고, 엔진 스레드에서는 새 사각형이 더 나빴음 1.18 → 2.83%)
  const bad = s0.some((f) => !f.ok && (!(f.frac >= 0) || f.frac < 0.65 || /너무 큼|한쪽만|점 적음|변이 안 보임/.test(f.why))) || (o0.odd >= 0 && nOk(s0) < 4);
  if (!bad) { log.ms = Math.round(performance.now() - t0); return Q0; }
  const { L, W, H } = labW, D = Math.max(W, H), q = Q.map((p) => [p[0] * lsc, p[1] * lsc]);
  const at = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [L[i] * 0.6, L[i + 1], L[i + 2]]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), unit = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
  const cx = q.reduce((a, p) => a + p[0] / 4, 0), cy = q.reduce((a, p) => a + p[1] / 4, 0);
  const inward = (p, dir) => { let n = [-dir[1], dir[0]]; if ((cx - p[0]) * n[0] + (cy - p[1]) * n[1] < 0) n = [-n[0], -n[1]]; return n; };
  // 가장자리 자리: 법선(안쪽) ±w 안에서 안쪽 2~4px 평균과 바깥 2~4px 평균의 색 차이가 가장 큰 곳 (바깥 색이 책상 색에서 멀면 깎음)
  const stepAt = (p, n, w, desk) => { let best = -1, bo = 0, bout = null, bin = null;
    for (let o = -w; o <= w; o++) { const ins = [0, 0, 0], outs = [0, 0, 0];
      for (const e of [2, 3, 4]) { const a = at(p[0] + n[0] * (o + e), p[1] + n[1] * (o + e)), b = at(p[0] + n[0] * (o - e), p[1] + n[1] * (o - e)); for (let k = 0; k < 3; k++) { ins[k] += a[k] / 3; outs[k] += b[k] / 3; } }
      let s = dist(ins, outs); if (desk) s -= 0.5 * Math.max(0, dist(outs, desk) - 12); if (s > best) { best = s; bo = o; bout = outs; bin = ins; } }
    return { s: best, o: bo, out: bout, ins: bin }; };
  // 따라가기: p에서 dir로 가장자리를 붙잡은 채 끝(색 차이가 사라지거나 안쪽이 책상 색)까지 → 마지막으로 붙잡은 점
  const follow = (p, dir, maxLen, deskIn) => {
    const h = Math.max(2, 0.004 * D), w = Math.max(3, Math.round(0.005 * D)); let cur = p, went = 0, miss = 0, last = null, desk = deskIn || null; const ss = [], outs = [], pts = []; let n = 0;
    while (went < maxLen) {
      const nn = inward(cur, dir), qp = [cur[0] + dir[0] * h, cur[1] + dir[1] * h]; went += h;
      const r = stepAt(qp, nn, w, desk), med = ss.length >= 8 ? ss.slice(-30).sort((a, b) => a - b)[Math.floor(Math.min(30, ss.length) / 2)] : null, thr = med ? Math.max(8, 0.4 * med) : 12;
      if (r.s < thr || (desk && dist(r.ins, desk) < 14)) { if (++miss >= 5) break; cur = qp; continue; }
      miss = 0; const np = [qp[0] + nn[0] * r.o, qp[1] + nn[1] * r.o]; pts.push(np);
      if (pts.length >= 6) { const a = pts[Math.max(0, pts.length - 12)], nd = unit([np[0] - a[0], np[1] - a[1]]); if (nd[0] * dir[0] + nd[1] * dir[1] > 0.5) dir = unit([dir[0] * 0.5 + nd[0] * 0.5, dir[1] * 0.5 + nd[1] * 0.5]); }
      ss.push(r.s); outs.push(r.out); if (outs.length >= 6) { const rc = outs.slice(-15); desk = [0, 1, 2].map((k) => rc.map((v) => v[k]).sort((a, b) => a - b)[rc.length >> 1]); }
      last = np; cur = np; n++;
    }
    return { end: last, desk, n };
  };
  let b = 0, bf = -1; for (let i = 0; i < 4; i++) { const f = (s0[i].frac || 0) + (s0[i].ok ? 1 : 0); if (f > bf) { bf = f; b = i; } }   // 바탕 변: 검사를 통과한, 곡선 위 비율이 가장 큰 변
  const A = q[b], B = q[(b + 1) % 4], ab = unit([B[0] - A[0], B[1] - A[1]]);
  const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], n0 = inward(mid, ab), m0 = stepAt(mid, n0, Math.round(0.015 * D)), M = [mid[0] + n0[0] * m0.o, mid[1] + n0[1] * m0.o];
  const fa = follow(M, [-ab[0], -ab[1]], 1.6 * D), fb = follow(M, ab, 1.6 * D);
  const done = (why) => { log.walk = why; log.ms = Math.round(performance.now() - t0); return Q0; };
  if (!fa.end || !fb.end) return done("바탕 변 못 따라감");
  // 옆 변: 그 모서리에서 조금 들어가 넓게 붙잡은 뒤 끝까지 (책상 색은 변마다 새로 - 빛이 고르지 않음); 원래 옆 변 방향과 바탕 변에 수직 방향 중 더 길게 간 쪽
  const side = (E, dir0) => { const p0 = [E[0] + dir0[0] * 0.02 * D, E[1] + dir0[1] * 0.02 * D], nn = inward(p0, dir0), r = stepAt(p0, nn, Math.round(0.015 * D), null); return follow([p0[0] + nn[0] * r.o, p0[1] + nn[1] * r.o], dir0, 1.6 * D, null); };
  const C = q[(b + 2) % 4], Dq = q[(b + 3) % 4], longer = (f1, f2) => (f2.n > f1.n ? f2 : f1);
  const fc = longer(side(fb.end, unit([C[0] - B[0], C[1] - B[1]])), side(fb.end, n0)), fd = longer(side(fa.end, unit([Dq[0] - A[0], Dq[1] - A[1]])), side(fa.end, n0));
  const plen = (f) => f.n * Math.max(2, 0.004 * D), base = plen(fa) + plen(fb);
  let ce = fc.end, de = fd.end;                         // 옆 변이 짧게 끊기면 반대쪽 변(바탕 변과 거의 나란함)을 다른 모서리에서 따라감
  const shortC = !fc.end || plen(fc) < 0.5 * Math.max(plen(fd), 0.3 * base), shortD = !fd.end || plen(fd) < 0.5 * Math.max(plen(fc), 0.3 * base);
  if (shortC && fd.end && !shortD) { const fe = side(fd.end, ab); if (fe.end && plen(fe) > 0.5 * base) ce = fe.end; }
  if (shortD && fc.end && !shortC) { const fe = side(fc.end, [-ab[0], -ab[1]]); if (fe.end && plen(fe) > 0.5 * base) de = fe.end; }
  if (!ce || !de) return done("옆 변 못 따라감");
  const nq = []; nq[b] = fa.end; nq[(b + 1) % 4] = fb.end; nq[(b + 2) % 4] = ce; nq[(b + 3) % 4] = de;
  const Q1 = orderQuad(nq.map((p) => [clamp(p[0] / lsc, 0, PW - 1), clamp(p[1] / lsc, 0, PH - 1)]));
  const s1 = epSides(lab, Q1), o1 = epOutside(lab, Q1), area = (P) => Math.abs(P.reduce((a, p, i) => { const r = P[(i + 1) % 4]; return a + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2;
  log.walked = true; log.s1 = s1.map((f) => f.ok ? "O" : f.why);
  if (score(s1, o1) > score(s0, o0) && area(Q1) > 0.02 * PW * PH) { log.used = true; log.ms = Math.round(performance.now() - t0); return Q1; }
  return done("새 사각형이 낫지 않음");
}
function picWalkSafe(src, Q) {                           // (캔버스에서) 실패하면 Q 그대로
  if (self.NO_PICWALK || !Q) return Q;
  let rgb = null; try { const rgba = CV.imread(src); rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); return picWalk(rgb, Q); }
  catch (e) { console.warn("picwalk", e); return Q; } finally { if (rgb) rgb.delete(); }
}
// ③ 휜 변에 맞춘 면: 한 방향으로만 굽은 면(원통꼴, 늘어나지 않음) - 굽는 방향의 두 변이 면의 단면 모양 → 높이 z(τ) = L τ(1-τ)(a + b(2τ-1))의 a, b를 맞춤
//    n = 편 면(결과 화소) → 사진 원근 행렬, m = 그 반대, f = 초점 거리(px)
function epBend(sides, n, m, W, H, PW, PH, f) {
  const sg = (i) => sides[i].ok ? Math.abs(sides[i].c[2]) / 4 / (i % 2 ? H - 1 : W - 1) : 0;
  const alongX = Math.max(sg(0), sg(2)) >= Math.max(sg(1), sg(3)), use = (alongX ? [0, 2] : [1, 3]).filter((i) => sides[i].ok); if (!use.length) return null;
  const cx = PW / 2, cy = PH / 2, col = (j) => [(n[j] - cx * n[6 + j]) / f, (n[3 + j] - cy * n[6 + j]) / f, n[6 + j]], h1 = col(0), h2 = col(1), h3 = col(2);
  const cr = [h1[1] * h2[2] - h1[2] * h2[1], h1[2] * h2[0] - h1[0] * h2[2], h1[0] * h2[1] - h1[1] * h2[0]], cl = Math.hypot(...cr), nr = cr.map((v) => v / cl);
  const L = alongX ? W - 1 : H - 1, sc = Math.hypot(...(alongX ? h1 : h2)), N = 200;
  const shape = (a, b) => { const I = new Float64Array(N + 1), z = new Float64Array(N + 1); let pg = 0;
    for (let k = 0; k <= N; k++) { const t = k / N, d = (1 - 2 * t) * (a + b * (2 * t - 1)) + 2 * b * t * (1 - t), g = Math.sqrt(Math.max(0, 1 - d * d)); if (k) I[k] = I[k - 1] + (g + pg) / 2 / N; pg = g; z[k] = t * (1 - t) * (a + b * (2 * t - 1)); }
    const Lp = L / I[N]; return { xs: I.map((v) => v * Lp), zs: z.map((v) => v * Lp), Lp }; };
  const P = (xr, yr, z) => { const X = h3[0] + xr * h1[0] + yr * h2[0] + z * sc * nr[0], Y = h3[1] + xr * h1[1] + yr * h2[1] + z * sc * nr[1], Z = h3[2] + xr * h1[2] + yr * h2[2] + z * sc * nr[2]; return [f * X / Z + cx, f * Y / Z + cy]; };
  const fw = (h, x, y) => { const z = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; };
  const edge = (S, i, k) => { const al = S.xs[k], [xr, yr] = alongX ? [al, i === 0 ? 0 : H - 1] : [i === 1 ? W - 1 : 0, al], q = fw(m, ...P(xr, yr, S.zs[k]));
    return alongX ? [q[0] / (W - 1), q[1] - yr] : [q[1] / (H - 1), q[0] - xr]; };
  const resid = (a, b) => { const S = shape(a, b), r = []; for (const i of use) for (let k = 20; k <= 180; k += 8) { const [s, off] = edge(S, i, k), c = sides[i].c; r.push(off - c[2] * (s * s - s)); } return r; };
  let a = 0, b = 0;
  for (let it = 0; it < 8; it++) { const r0 = resid(a, b), e = 1e-3, ra = resid(a + e, b), rb = resid(a, b + e); let Jaa = 1e-9, Jab = 0, Jbb = 1e-6, ga = 0, gb = 0;
    for (let k = 0; k < r0.length; k++) { const ja = (ra[k] - r0[k]) / e, jb = (rb[k] - r0[k]) / e; Jaa += ja * ja; Jab += ja * jb; Jbb += jb * jb; ga += ja * r0[k]; gb += jb * r0[k]; }
    const det = Jaa * Jbb - Jab * Jab; if (Math.abs(det) < 1e-12) break; a -= (Jbb * ga - Jab * gb) / det; b -= (Jaa * gb - Jab * ga) / det; a = clamp(a, -0.4, 0.4); b = clamp(b, -0.3, 0.3); }
  const S = shape(a, b), r = resid(a, b), rms = Math.sqrt(r.reduce((q, v) => q + v * v, 0) / r.length);
  // 맞춘 면이 그리는 변과 실제 변의 남은 차이(모서리 어긋남 등) → 변마다 21칸 (Coons로 안쪽에 나눠 줌)
  const rest = [0, 1, 2, 3].map((i) => { if (!sides[i].ok) return null; const c = sides[i].c, obs = (s) => c[0] + c[1] * s + c[2] * s * s, isProf = alongX ? i % 2 === 0 : i % 2 === 1;
    if (!isProf) return Array.from({ length: 21 }, (_, k) => obs(k / 20));
    const pts = []; for (let k = 0; k <= N; k += 4) pts.push(edge(S, i, k));
    return Array.from({ length: 21 }, (_, k) => { const s = k / 20; let j = 0; while (j < pts.length - 2 && pts[j + 1][0] < s) j++; const t = clamp((s - pts[j][0]) / Math.max(pts[j + 1][0] - pts[j][0], 1e-9), 0, 1); return obs(s) - (pts[j][1] * (1 - t) + pts[j + 1][1] * t); }); });
  return { alongX, a, b, S, P, rest, N, fit: rms / Math.max(W, H) * 100, sag: a / 4 * 100 };
}
// 편 결과(W×H) → 사진 좌표 지도 (테두리로 펴기): 휜 변이 없거나 면이 맞지 않으면 null (= 지금처럼 원근만)
function picFlatMap(rgb, Q, W, H, f35) {
  if (self.NO_EDGEFLAT || !Q) return null;
  const t0 = performance.now(), PW = rgb.cols, PH = rgb.rows, f = (f35 || 25) / 43.27 * Math.hypot(PW, PH), D = Math.max(W, H), { lab } = picLab(rgb);
  const sp = CV.matFromArray(4, 1, CV.CV_32FC2, Q.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
  const Mp = CV.getPerspectiveTransform(sp, dp), Mi = CV.getPerspectiveTransform(dp, sp), m = Mp.data64F.slice(), n = Mi.data64F.slice(); del(sp, dp, Mp, Mi);
  const sides = epSides(lab, Q, W, H), log = self.EDGEFLAT_LOG = { sides: sides.map((s) => s.ok ? s.sag : s.why), apply: false };
  const at = (i, s) => { const g = sides[i]; return g.ok ? g.c[0] + g.c[1] * s + g.c[2] * s * s : 0; };
  let big = 0; for (let i = 0; i < 4; i++) for (let k = 0; k <= 20; k++) big = Math.max(big, Math.abs(at(i, k / 20)));
  const bent = sides.some((g) => g.ok && Math.abs(g.sag) >= (self.EP_SAG || 1.0));   // 휜 변(처짐이 그 변 길이의 1% 넘음)이 하나라도 있어야 폄
  if (!bent || big < 0.0015 * D) { log.ms = Math.round(performance.now() - t0); return null; }
  const bf = epBend(sides, n, m, W, H, PW, PH, f);
  if (!bf || bf.fit > 0.3) { log.why = "면 맞춤 안 됨"; log.ms = Math.round(performance.now() - t0); return null; }
  const MX = new CV.Mat(H, W, CV.CV_32FC1), MY = new CV.Mat(H, W, CV.CV_32FC1), mx = MX.data32F, my = MY.data32F;   // (배열은 Mat를 다 만든 뒤에 읽음)
  const tab = (v, s) => { if (!v) return 0; const q = clamp(s, 0, 1) * 20, k = Math.min(19, Math.floor(q)), r = q - k; return v[k] * (1 - r) + v[k + 1] * r; };
  const lut = (arr, t) => { const q = clamp(t, 0, 1) * bf.N, k = Math.min(bf.N - 1, Math.floor(q)), r = q - k; return arr[k] * (1 - r) + arr[k + 1] * r; };
  const tu = new Float32Array(W), bu = new Float32Array(W), ax = new Float32Array(W), az = new Float32Array(W);
  for (let x = 0; x < W; x++) { const u = x / (W - 1); tu[x] = tab(bf.rest[0], u); bu[x] = tab(bf.rest[2], u); if (bf.alongX) { ax[x] = lut(bf.S.xs, u); az[x] = lut(bf.S.zs, u); } }
  for (let y = 0; y < H; y++) { const v = y / (H - 1), lv = tab(bf.rest[3], v), rv = tab(bf.rest[1], v), row = y * W, yy = bf.alongX ? y : lut(bf.S.xs, v), zz = bf.alongX ? 0 : lut(bf.S.zs, v);
    for (let x = 0; x < W; x++) { const u = x / (W - 1), q = bf.P((bf.alongX ? ax[x] : x) + (1 - u) * lv + u * rv, yy + (1 - v) * tu[x] + v * bu[x], bf.alongX ? az[x] : zz); mx[row + x] = q[0]; my[row + x] = q[1]; } }
  Object.assign(log, { apply: true, sag: +bf.sag.toFixed(2), fit: +bf.fit.toFixed(3), ms: Math.round(performance.now() - t0) });
  return { MX, MY };
}
/* 밝은 바탕 한 가지 색이 차지하는 넓이 (0~1): 사진 src의 사각형 q 안(q가 없으면 사진 가운데 40%)에서, 밝은 화소(밝기 130 넘음)의 가장 많은
   색(빛깔 ±0.08 안)에 드는 화소의 비율 - 표지 색 처리가 흰 바탕을 재는 것과 같은 정의. 종이 문서는 흰 종이든 색지든 0.65~1.0,
   색 있는 표지·그림·포스터는 0.3 아래. 사각형을 감싸는 네모만 긴 변 128px로 줄여 96×128곳을 봄 */
function lightShare(src, q, px, rel) {                                 // (px: 이미 읽어 둔 사진 화소 { data, W, H } - 엔진 안에서는 이것으로, 사진을 한 번만 읽게)
  const SW = px ? px.W : src.width, SH = px ? px.H : src.height, Q0 = q ? orderQuad(q) : [[0.3 * SW, 0.3 * SH], [0.7 * SW, 0.3 * SH], [0.7 * SW, 0.7 * SH], [0.3 * SW, 0.7 * SH]];
  const x0 = clamp(Math.floor(Math.min(...Q0.map((p) => p[0]))), 0, SW - 2), y0 = clamp(Math.floor(Math.min(...Q0.map((p) => p[1]))), 0, SH - 2);
  const bw = clamp(Math.ceil(Math.max(...Q0.map((p) => p[0]))) - x0, 2, SW - x0), bh = clamp(Math.ceil(Math.max(...Q0.map((p) => p[1]))) - y0, 2, SH - y0);
  const s = Math.min(1, 128 / Math.max(bw, bh)), W = Math.max(8, Math.round(bw * s)), H = Math.max(8, Math.round(bh * s)); let D;
  if (px) {                                                         // 감싸는 네모를 W×H로: 칸마다 화소 평균 (캔버스로 줄인 것과 같은 뜻)
    D = new Uint8ClampedArray(4 * W * H); const S = px.data, fx = bw / W, fy = bh / H, st = Math.max(1, Math.floor(Math.min(fx, fy) / 4));   // (칸 안에서 4×4곳쯤)
    for (let Y = 0; Y < H; Y++) { const ya = y0 + Math.floor(Y * fy), yb = Math.max(ya + 1, Math.min(SH, y0 + Math.floor((Y + 1) * fy)));
      for (let X = 0; X < W; X++) { const xa = x0 + Math.floor(X * fx), xb = Math.max(xa + 1, Math.min(SW, x0 + Math.floor((X + 1) * fx))); let r = 0, g = 0, b = 0, n = 0;
        for (let y = ya; y < yb; y += st) for (let x = xa, k = 4 * (y * SW + xa); x < xb; x += st, k += 4 * st) { r += S[k]; g += S[k + 1]; b += S[k + 2]; n++; }
        const o = 4 * (Y * W + X); D[o] = r / n; D[o + 1] = g / n; D[o + 2] = b / n; } }
  } else {
    const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
    const g = c.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "medium"; g.drawImage(src, x0, y0, bw, bh, 0, 0, W, H); D = g.getImageData(0, 0, W, H).data;
  }
  const Q = Q0.map(([x, y]) => [(x - x0) * W / bw, (y - y0) * H / bh]);
  const NU = 96, NV = 128, hist = new Float32Array(31 * 31), U = new Float32Array(NU * NV), V = new Float32Array(NU * NV); let n = 0, tot = 0; const gl = rel && [];
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const u = 0.03 + 0.94 * (i + 0.5) / NU, v = 0.03 + 0.94 * (j + 0.5) / NV;       // (가장자리 3%는 뺌)
    const tx = Q[0][0] + (Q[1][0] - Q[0][0]) * u, ty = Q[0][1] + (Q[1][1] - Q[0][1]) * u, bx = Q[3][0] + (Q[2][0] - Q[3][0]) * u, by = Q[3][1] + (Q[2][1] - Q[3][1]) * u;
    const X = Math.floor(tx + (bx - tx) * v), Y = Math.floor(ty + (by - ty) * v); if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const k = 4 * (Y * W + X), r = D[k], gg = D[k + 1], b = D[k + 2], l = 0.299 * r + 0.587 * gg + 0.114 * b; tot++;
    if (rel) { gl.push(l, (r - gg) / Math.max(1, l), (b - gg) / Math.max(1, l)); continue; }
    if (l <= 130) continue;
    const uu = (r - gg) / l, vv = (b - gg) / l; U[n] = uu; V[n] = vv; n++;
    hist[31 * clamp(Math.floor((uu + 0.31) / 0.02), 0, 30) + clamp(Math.floor((vv + 0.31) / 0.02), 0, 30)]++;
  }
  if (rel && tot) {   /* (12-25 19:48 사용자) 카메라가 화면 전체에서 찾을 때: 가장 밝은 곳(위 2%)의 70%가 넘는 점 */
    const hb = new Int32Array(256); for (let i = 0; i < gl.length; i += 3) hb[Math.min(255, gl[i] | 0)]++; let c = 0, t = 255; for (; t > 0; t--) { c += hb[t]; if (c >= 0.02 * tot) break; } if (t < 21) return 0;
    for (let i = 0; i < gl.length; i += 3) if (gl[i] > 0.7 * t) { U[n] = gl[i + 1]; V[n] = gl[i + 2]; n++; hist[31 * clamp(Math.floor((gl[i + 1] + 0.31) / 0.02), 0, 30) + clamp(Math.floor((gl[i + 2] + 0.31) / 0.02), 0, 30)]++; } }
  if (!tot || n < 0.02 * tot) return 0;
  // 가장 많은 색: 이웃 칸까지 더한 값이 가장 큰 칸 (칸 경계에 걸린 색이 사진의 작은 차이로 다른 칸에 잡히지 않게)
  let bi = 0, bs = -1;
  for (let a = 0; a < 31; a++) for (let b = 0; b < 31; b++) { let t = 0; for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) { const aa = a + da, bb = b + db; if (aa >= 0 && bb >= 0 && aa < 31 && bb < 31) t += hist[31 * aa + bb]; } if (t > bs) { bs = t; bi = 31 * a + b; } }
  const u0 = (Math.floor(bi / 31) + 0.5) * 0.02 - 0.31, v0 = (bi % 31 + 0.5) * 0.02 - 0.31; let mem = 0;
  for (let k = 0; k < n; k++) if (Math.abs(U[k] - u0) <= 0.08 && Math.abs(V[k] - v0) <= 0.08) mem++;
  return mem / tot;
}

const QS_H = [new Int32Array(256), new Int32Array(256), new Int32Array(256)];
function histNth(h, k) { let c = 0; for (let v = 0; v < 256; v++) { c += h[v]; if (c > k) return v; } return 255; }   // the k-th smallest (0-based)
function histMedian(h, n) { if (!n) return 0; const pos = (n - 1) / 2, lo = Math.floor(pos), hi = Math.ceil(pos), a = histNth(h, lo), b = histNth(h, hi); return a + (b - a) * (pos - lo); }   // = percentile(…, 50)
// one side's samples that do not depend on the candidate's inside (the same numbers, in the same order, as quadScore
// takes them): the steps across it, the gradient support, the colour steps; and where the inside is compared
function sideRaw(pm, p0, dx, dy, nx, ny, del_, CS) {
  const { W, H, P, gx, gy, AA, BB } = pm, at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return (xi < 0 || yi < 0 || xi >= W || yi >= H) ? -1 : P[yi * W + xi]; };
  let nsm = 0, off = 0; const gs = [], st = [], sa = [], sb = [], bk = [], pv = [], pk = [];
  for (let j = 0; j < 24; j++) {
    const t = 0.06 + 0.88 * j / 23, x = p0[0] + dx * t, y = p0[1] + dy * t;
    if (x < 1 || y < 1 || x > W - 2 || y > H - 2) {
      off++;
      const xi = clamp(Math.round(x + nx * 2), 0, W - 1), yi = clamp(Math.round(y + ny * 2), 0, H - 1); bk.push(yi * W + xi);
      continue;
    }
    nsm++;
    let g = 0;
    for (let o = -2; o <= 2; o++) {
      const xi = Math.round(x + o * nx), yi = Math.round(y + o * ny);
      if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
      const gg = gx[yi * W + xi] * nx + gy[yi * W + xi] * ny;
      if (Math.abs(gg) > Math.abs(g)) g = gg;
    }
    gs.push(g);
    const pin = at(x + nx * del_, y + ny * del_), pout = at(x - nx * del_, y - ny * del_);
    if (pin >= 0 && pout >= 0) {
      st.push(pin - pout);
      if (CS) { const ia = Math.round(y + ny * del_) * W + Math.round(x + nx * del_), ob = Math.round(y - ny * del_) * W + Math.round(x - nx * del_); sa.push(3 * (AA[ia] - AA[ob])); sb.push(3 * (BB[ia] - BB[ob])); }
    }
    if (pin >= 0) { pv.push(pin); pk.push(Math.round(y + ny * del_) * W + Math.round(x + nx * del_)); }
    const xi = Math.round(x + nx * 2), yi = Math.round(y + ny * 2);
    if (xi >= 0 && yi >= 0 && xi < W && yi < H) bk.push(yi * W + xi);
  }
  const sum = st.reduce((a, b) => a + b, 0), sg = sum >= 0 ? 1 : -1;
  const supF = gs.filter((g) => g * sg > 25).length / Math.max(1, nsm);
  const conM = st.length ? Math.abs(sum) / st.length : 0;
  const agree = st.length ? st.filter((v) => v * sg > 4).length / st.length : 0;
  const col = [];
  for (const cs of CS ? [sa, sb] : []) {
    if (!cs.length) continue;
    const sum2 = cs.reduce((a, b) => a + b, 0), sg2 = sum2 >= 0 ? 1 : -1, ag2 = cs.filter((v) => v * sg2 > 8).length / cs.length;
    col.push(ag2 * ag2 * clamp(Math.abs(sum2) / cs.length / 25, 0, 1));
  }
  return { off, nsm, sg, supF, conM, agree, col, bk, pv, pk };
}
function quadScore(pm, q, borders, keys) {
  const { W, H, P, gx, gy, AA, BB } = pm, D = Math.max(W, H), del_ = Math.max(3, Math.round(0.012 * D)), CS = !self.TUNE_NOCS && AA;
  // geometry checks
  const area = Math.abs(polyArea(q)) / (W * H);
  if (area < 0.06) return null;
  let angpen = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cr = v1[0] * v2[1] - v1[1] * v2[0];
    if (i === 0 && cr === 0) return null;
    const ang = Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2) + 1e-9), -1, 1)) * 180 / Math.PI;
    angpen = Math.max(angpen, Math.abs(ang - 90));
  }
  if (angpen > 40) return null;
  for (const [x, y] of q) if (x < -0.03 * W || y < -0.03 * H || x > 1.03 * W || y > 1.03 * H) return null;
  const at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return (xi < 0 || yi < 0 || xi >= W || yi >= H) ? -1 : P[yi * W + xi]; };
  // interior samples (bilinear over the quad)
  // (byte values: their order statistics by counting - the same numbers as sorting, without the sorts)
  const hP = QS_H[0].fill(0), hA = QS_H[1].fill(0), hB = QS_H[2].fill(0); let nIn = 0;
  for (let u = 0.12; u < 0.9; u += 0.0833) for (let v = 0.12; v < 0.9; v += 0.0833) {
    const x = (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]);
    const y = (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]);
    const p = at(x, y); if (p >= 0) { hP[p]++; nIn++; if (CS) { const i = Math.round(y) * W + Math.round(x); hA[AA[i]]++; hB[BB[i]]++; } }
  }
  const mA = CS ? histMedian(hA, nIn) : 0, mB = CS ? histMedian(hB, nIn) : 0;
  if (nIn < 20) return null;
  const med = histNth(hP, nIn >> 1);
  let nU = 0; for (let v = Math.max(0, med - 27); v <= Math.min(255, med + 27); v++) nU += hP[v];
  const unif = nU / nIn;
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  let sideProd = 1, minSide = 1, sides = [];
  for (let i = 0; i < 4; i++) {
    const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) + 1e-9;
    let nx = -dy / L, ny = dx / L; const flip = (cx - p0[0]) * nx + (cy - p0[1]) * ny < 0;
    if (flip) { nx = -nx; ny = -ny; }                                             // inward normal
    if (keys && !self.QS_NOCACHE) {                                              // a side shared by many candidates: its samples taken once
      const ck = keys[i] + (flip ? "-" : "+"); let R = pm.sideCache.get(ck); if (!R) { R = sideRaw(pm, p0, dx, dy, nx, ny, del_, CS); pm.sideCache.set(ck, R); }
      const inS = (k) => Math.abs(P[k] - med) < 30 && (!CS || (Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24));
      let bc = 0, cons = 0; const bn = R.bk.length;
      for (let a = 0; a < bn; a++) if (inS(R.bk[a])) bc++;
      for (let a = 0; a < R.pv.length; a++) { const pin = R.pv[a]; if (Math.abs(pin - med) < 30) { const k = R.pk[a]; if (!CS || self.TUNE_NOCC || (Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24)) cons++; } }
      let s;
      if (R.off > 16 || borders[i]) { s = 0.06; if (CS && !self.TUNE_NOBC) s *= clamp((bc / Math.max(1, bn) - 0.3) / 0.5, 0.1, 1); }
      else {
        const consF = cons / Math.max(1, R.nsm);
        s = R.supF * clamp(R.conM / 25, 0, 1) * (0.4 + 0.6 * consF) * (R.sg > 0 ? 1 : 0.8) * R.agree;
        for (const t2 of R.col) s = Math.max(s, t2 * (0.4 + 0.6 * consF) * (self.TUNE_CW2 || 0.5));
      }
      sides.push(s); sideProd *= (0.005 + s); minSide = Math.min(minSide, s); continue;
    }
    let nsm = 0, off = 0, cons = 0, bn = 0, bc = 0; const gs = [], st = [], sa = [], sb = [];
    for (let j = 0; j < 24; j++) {
      const t = 0.06 + 0.88 * j / 23, x = p0[0] + dx * t, y = p0[1] + dy * t;
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) {
        off++;
        const xi = clamp(Math.round(x + nx * 2), 0, W - 1), yi = clamp(Math.round(y + ny * 2), 0, H - 1), k = yi * W + xi; bn++;
        if (Math.abs(P[k] - med) < 30 && (!CS || (Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24))) bc++;
        continue;
      }
      nsm++;
      let g = 0;
      for (let o = -2; o <= 2; o++) {
        const xi = Math.round(x + o * nx), yi = Math.round(y + o * ny);
        if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
        const gg = gx[yi * W + xi] * nx + gy[yi * W + xi] * ny;               // >0: brighter inside
        if (Math.abs(gg) > Math.abs(g)) g = gg;
      }
      gs.push(g);
      const pin = at(x + nx * del_, y + ny * del_), pout = at(x - nx * del_, y - ny * del_);
      if (pin >= 0 && pout >= 0) {
        st.push(pin - pout);
        if (CS) { const ia = Math.round(y + ny * del_) * W + Math.round(x + nx * del_), ob = Math.round(y - ny * del_) * W + Math.round(x - nx * del_); sa.push(3 * (AA[ia] - AA[ob])); sb.push(3 * (BB[ia] - BB[ob])); }
      }
      if (pin >= 0 && Math.abs(pin - med) < 30) {
        const k = Math.round(y + ny * del_) * W + Math.round(x + nx * del_);
        if (!CS || self.TUNE_NOCC || (Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24)) cons++;
      }
      // just inside the side: does it look like the rest of the sheet (brightness and colour)?
      const xi = Math.round(x + nx * 2), yi = Math.round(y + ny * 2);
      if (xi >= 0 && yi >= 0 && xi < W && yi < H) { bn++; const k = yi * W + xi; if (Math.abs(P[k] - med) < 30 && (!CS || (Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24))) bc++; }
    }
    let s;
    if (off > 16 || borders[i]) {                                                // side lies on / beyond the photo edge
      s = 0.06;
      // the sheet runs off the photo only if it still looks like the sheet along that photo edge
      if (CS && !self.TUNE_NOBC) s *= clamp((bc / Math.max(1, bn) - 0.3) / 0.5, 0.1, 1);
    } else {
      const sum = st.reduce((a, b) => a + b, 0), sg = sum >= 0 ? 1 : -1;
      const supF = gs.filter((g) => g * sg > 25).length / Math.max(1, nsm);
      const conM = st.length ? Math.abs(sum) / st.length : 0;
      const agree = st.length ? st.filter((v) => v * sg > 4).length / st.length : 0;
      const consF = cons / Math.max(1, nsm);
      s = supF * clamp(conM / 25, 0, 1) * (0.4 + 0.6 * consF) * (sg > 0 ? 1 : 0.8) * agree;
      // a colour step (blue-white paper on grey, green paper on wood): judged the same way, without the gradient support
      for (const cs of CS ? [sa, sb] : []) {
        if (!cs.length) continue;
        const sum2 = cs.reduce((a, b) => a + b, 0), sg2 = sum2 >= 0 ? 1 : -1, ag2 = cs.filter((v) => v * sg2 > 8).length / cs.length;
        s = Math.max(s, ag2 * ag2 * clamp(Math.abs(sum2) / cs.length / 25, 0, 1) * (0.4 + 0.6 * consF) * (self.TUNE_CW2 || 0.5));
      }
    }
    sides.push(s); sideProd *= (0.005 + s); minSide = Math.min(minSide, s);
  }
  const sl = [0, 1, 2, 3].map((i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]));
  const asp = Math.max(sl[0] + sl[2], sl[1] + sl[3]) / Math.max(1e-6, Math.min(sl[0] + sl[2], sl[1] + sl[3]));
  const aspF = asp <= 2.3 ? 1 : Math.max(0.2, 1 - (asp - 2.3) * 0.6);                // sheets are rarely thinner than 1:2.3
  const score = Math.pow(sideProd, 0.25) * Math.pow(area, 0.35) * unif * clamp((med - 60) / 120, 0, 1) * aspF;
  return { score, area, med, unif, sides };
}
function polyArea(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; }

function refineOnMap(pm, q) {
  // snap each side to the strongest bright-inside step of the paper map nearby, robust line fit
  const { W, H, P } = pm, D = Math.max(W, H), band = Math.max(4, Math.round(0.015 * D)), w = Math.max(2, Math.round(0.004 * D));
  const at = (x, y) => P[clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1)];
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy);
    const tx = dx / L, ty = dy / L; let nx = -ty, ny = tx;
    if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const pts = [];
    for (let j = 0; j < 50; j++) {
      const s = 0.06 + 0.88 * j / 49, x = p0[0] + dx * s, y = p0[1] + dy * s;
      if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
      let best = 0, bo = 0;
      for (let o = -band; o <= band; o++) {
        let a = 0, b = 0;
        for (let k = 1; k <= w; k++) { a += at(x + (o + k) * nx, y + (o + k) * ny); b += at(x + (o - k) * nx, y + (o - k) * ny); }
        const st = (a - b) / w;
        if (st > best) { best = st; bo = o; }
      }
      if (best > 12) pts.push([x + bo * nx, y + bo * ny]);
    }
    lines.push(pts.length < 12 ? [p0, [tx, ty]] : fitLineRobust(pts));
  }
  return [0, 1, 2, 3].map((i) => {
    const [pa, da] = lines[(i + 3) % 4], [pb, db] = lines[i];
    const det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (Math.abs(det) < 1e-9) return q[i];
    const rx = pb[0] - pa[0], ry = pb[1] - pa[1], s = (rx * (-db[1]) - (-db[0]) * ry) / det;
    const c = [pa[0] + s * da[0], pa[1] + s * da[1]];
    return Math.hypot(c[0] - q[i][0], c[1] - q[i][1]) > 3 * band ? q[i] : c;
  });
}

/* the object lying on the table, whatever its colour: the table is what the photo's border shows, so every
   colour seen along the border and connected to it is background, the rest is the object. Finds dark or
   two-tone covers that the "white paper" scoring above does not see as one sheet. */
// corners where each side's line meets the next (a side whose lines run parallel keeps the corner it had)
function meetLines(lines, q) {
  return [0, 1, 2, 3].map((i) => {
    const [pa, da] = lines[(i + 3) % 4], [pb, db] = lines[i], det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (Math.abs(det) < 1e-9) return q[i];
    const s = ((pb[0] - pa[0]) * (-db[1]) - (-db[0]) * (pb[1] - pa[1])) / det;
    return [pa[0] + s * da[0], pa[1] + s * da[1]];
  });
}
// an object's quad from its outline's straight runs: for each side of the rough quad, the longest straight piece of the
// outline running its way (within 15 deg, at least a quarter of it, nearer it than the opposite side), fitted
function straightQuad(cnt, q, D) {
  const ap = new CV.Mat(); CV.approxPolyDP(cnt, ap, 0.008 * D, true); const V = matPts(ap); ap.delete();
  const n = V.length; if (n < 4) return null;
  const pts = matPts(cnt), dl = (m, a, b) => { const ux = b[0] - a[0], uy = b[1] - a[1]; return Math.abs((m[0] - a[0]) * uy - (m[1] - a[1]) * ux) / (Math.hypot(ux, uy) + 1e-9); };
  const lines = [];
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4], d = q[(i + 3) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-9, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    let run = null, rl = 0;
    for (let j = 0; j < n; j++) {
      const p = V[j], r = V[(j + 1) % n], ex = r[0] - p[0], ey = r[1] - p[1], el = Math.hypot(ex, ey);
      if (el < 0.25 * L || Math.abs(ex * dx + ey * dy) / el < 0.966) continue;
      const m = [(p[0] + r[0]) / 2, (p[1] + r[1]) / 2]; if (dl(m, a, b) > dl(m, c, d)) continue;
      if (el > rl) { rl = el; run = [p, r]; }
    }
    if (!run) return null;
    const [p, r] = run, ex = r[0] - p[0], ey = r[1] - p[1];
    const near = pts.filter(([x, y]) => { const t = ((x - p[0]) * ex + (y - p[1]) * ey) / (rl * rl); return t > 0.05 && t < 0.95 && Math.abs((x - p[0]) * ey - (y - p[1]) * ex) / rl < 0.01 * D; });
    lines.push(near.length > 20 ? fitLineRobust(near) : [p, [ex / rl, ey / rl]]);
  }
  const q2 = orderQuad(meetLines(lines, q));
  return q2.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)) ? q2 : null;
}
// the share of a quad covered by a 0/255 mask (a 40 x 40 grid of points across it)
function fillIn(F, W, H, q) {
  let n = 0, on = 0;
  for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) {
    const u = (i + 0.5) / 40, v = (j + 0.5) / 40, x = (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), y = (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]);
    const xi = Math.round(x), yi = Math.round(y); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; n++; if (F[yi * W + xi]) on++;
  }
  return n ? on / n : 0;
}
function objectQuad(rgb, W, H, sm0) {                      // sm0: 이미 이 크기로 줄여 둔 사진(있으면 다시 줄이지 않음)
  const sm = new CV.Mat(); if (sm0) CV.GaussianBlur(sm0, sm, new CV.Size(5, 5), 0); else { CV.resize(rgb, sm, new CV.Size(W, H), 0, 0, CV.INTER_AREA); CV.GaussianBlur(sm, sm, new CV.Size(5, 5), 0); }
  const lab = new CV.Mat(); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); sm.delete();
  const LB = Float32Array.from(lab.data), N = W * H, D = Math.max(W, H); lab.delete();
  // colours along the border: a small k-means (table, its shadow, whatever else reaches the edge)
  const fw = Math.max(3, Math.round(0.02 * D)), smp = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < fw || y < fw || x >= W - fw || y >= H - fw) { if (((x * 7 + y * 13) & 3) === 0) smp.push(y * W + x); }
  const K = 4, C = []; for (let k = 0; k < K; k++) { const i = smp[Math.floor((k + 0.5) * smp.length / K)]; C.push([LB[3 * i], LB[3 * i + 1], LB[3 * i + 2]]); }
  const lab3 = (i) => [LB[3 * i], LB[3 * i + 1], LB[3 * i + 2]], d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  let asg = new Int8Array(smp.length);
  for (let it = 0; it < 12; it++) {
    const S = C.map(() => [0, 0, 0, 0]);
    smp.forEach((i, j) => { const v = lab3(i); let bk = 0, bd = 1e18; for (let k = 0; k < K; k++) { const d = d2(v, C[k]); if (d < bd) { bd = d; bk = k; } } asg[j] = bk; const s = S[bk]; s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; s[3]++; });
    S.forEach((s, k) => { if (s[3]) C[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const rms = C.map(() => [0, 0]); smp.forEach((i, j) => { const r = rms[asg[j]]; r[0] += d2(lab3(i), C[asg[j]]); r[1]++; });
  const T2 = rms.map(([s, n]) => n < smp.length * 0.03 ? -1 : clamp(2.5 * Math.sqrt(s / Math.max(n, 1)), 12, 28) ** 2);   // stray specks are no background
  // background = pixels of one border colour joined to the border through that same colour (a dark cover is not
  // background just because a dark shadow reaches some other part of the border)
  const fg = new CV.Mat(H, W, CV.CV_8U), F = fg.data; F.fill(255);
  const bgl = new CV.Mat(H, W, CV.CV_8U), BG = bgl.data;
  for (let kk = 0; kk < K; kk++) {
    if (T2[kk] < 0) continue;
    const ck = C[kk], t2 = T2[kk];
    for (let i = 0; i < N; i++) BG[i] = d2(lab3(i), ck) < t2 ? 255 : 0;
    const cc = ccStats(bgl), L = cc.lab.data32S, edgeLab = new Uint8Array(cc.n);
    for (let x = 0; x < W; x++) { edgeLab[L[x]] = 1; edgeLab[L[(H - 1) * W + x]] = 1; }
    for (let y = 0; y < H; y++) { edgeLab[L[y * W]] = 1; edgeLab[L[y * W + W - 1]] = 1; }
    edgeLab[0] = 0;
    for (let i = 0; i < N; i++) if (edgeLab[L[i]]) F[i] = 0;
    del(cc.lab, cc.st);
  }
  bgl.delete();
  const k = Math.max(3, Math.round(0.012 * D)) | 1, se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(k, k));
  CV.morphologyEx(fg, fg, CV.MORPH_OPEN, se); se.delete();
  if (self.OBJ_DBG) self.OBJ_MASK = { W, H, F: Array.from(fg.data), BG: Array.from(fg.data), C, T2 };
  const cs = new CV.MatVector(), hi = new CV.Mat(); CV.findContours(fg, cs, hi, CV.RETR_EXTERNAL, CV.CHAIN_APPROX_NONE);
  let best = null, ba = 0; for (let i = 0; i < cs.size(); i++) { const c = cs.get(i), a = CV.contourArea(c); if (a > ba) { ba = a; best = c; } }
  let out = null;
  if (best && ba / N > 0.08 && ba / N < 0.95) {
    let q = orderQuad(quadFromContour(best));
    { // each side fitted to the outline points along it: a chipped corner or a bump does not tilt the side
      const pts = matPts(best), lines = [];
      for (let i = 0; i < 4; i++) {
        const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], Ls = Math.hypot(dx, dy) + 1e-9;
        const near = pts.filter(([x, y]) => { const t = ((x - p0[0]) * dx + (y - p0[1]) * dy) / (Ls * Ls), d = Math.abs((x - p0[0]) * dy - (y - p0[1]) * dx) / Ls; return t > 0.1 && t < 0.9 && d < 0.03 * D; });
        lines.push(near.length > 20 ? fitLineRobust(near) : [p0, [dx / Ls, dy / Ls]]);
      }
      q = meetLines(lines, q);
    }
    let qa = Math.abs(polyArea(q)), fill = ba / Math.max(qa, 1); const F2 = fg.data;
    const sidesOf = (q) => { const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4, dd = Math.max(3, Math.round(0.012 * D));
     return [0, 1, 2, 3].map((i) => {                 // object just inside, background just outside, all along the side
      const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], Ls = Math.hypot(dx, dy) + 1e-9; let nx = -dy / Ls, ny = dx / Ls;
      if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
      let ok = 0; const n = 30;
      for (let j = 0; j < n; j++) {
        const t = 0.08 + 0.84 * j / (n - 1), x = p0[0] + dx * t, y = p0[1] + dy * t;
        const xi = Math.round(x + nx * dd), yi = Math.round(y + ny * dd), xo = Math.round(x - nx * dd), yo = Math.round(y - ny * dd);
        if (xo < 0 || yo < 0 || xo >= W || yo >= H || xi < 0 || yi < 0 || xi >= W || yi >= H) continue;
        if (F2[yi * W + xi] && !F2[yo * W + xo]) ok++;
      }
      return ok / n;
    }); };
    let sides = sidesOf(q);
    // something joined to the object on one side (a cup's shadow beside a cover) bends the outline there and tilts
    // that side off the object: its sides taken instead from the outline's longest straight runs
    if (Math.min(...sides) < 0.45 && !self.NO_STRAIGHTQ) {
      const q2 = straightQuad(best, q, D), s2 = q2 && sidesOf(q2), a2 = q2 && Math.abs(polyArea(q2));
      if (q2 && a2 / N > 0.08 && Math.min(...s2) >= Math.min(...sides) + 0.15) {
        const f2 = fillIn(F2, W, H, q2);                   // (the joined thing lies outside: the share of the quad that is object)
        self.STRAIGHTQ_LOG = { sides: s2.map((v) => +v.toFixed(2)), was: sides.map((v) => +v.toFixed(2)), fill: +f2.toFixed(2) };
        if (f2 >= 0.85) { q = q2; sides = s2; qa = a2; fill = f2; self.STRAIGHTQ_LOG.used = true; }
      }
    }
    out = { q, area: qa / N, fill, sides };
  }
  for (let i = 0; i < cs.size(); i++) cs.get(i).delete();
  del(cs, hi, fg);
  return out;
}
/* sides of a found object: snap to the sharpest straight edge just inside, when that edge is clearly sharper
   than the outline (a book's cast shadow joins it to the cover in the colour mask, but its edge is soft) */
function snapObjectSides(rgb, q) {
  const g = new CV.Mat(), gx = new CV.Mat(), gy = new CV.Mat();
  CV.cvtColor(rgb, g, CV.COLOR_RGB2GRAY); CV.GaussianBlur(g, g, new CV.Size(5, 5), 0);
  CV.Sobel(g, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(g, gy, CV.CV_32F, 0, 1, 3);
  const W = rgb.cols, H = rgb.rows, D = Math.max(W, H), GX = gx.data32F, GY = gy.data32F, GV = g.data;
  const near = Math.max(4, Math.round(0.01 * D)), deep = Math.round(0.12 * D), tol = 0.004 * D, k0 = Math.max(2, Math.round(0.002 * D)), k1 = Math.max(4, Math.round(0.005 * D));
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4, lines = [], LOG = [];
  for (let i = 0; i < 4; i++) {
    const p0 = q[i], p1 = q[(i + 1) % 4], dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) + 1e-9, tx = dx / L, ty = dy / L;
    let nx = -ty, ny = tx; if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const at = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi < 0 || yi < 0 || xi >= W || yi >= H ? 0 : Math.abs(GX[yi * W + xi] * nx + GY[yi * W + xi] * ny); };
    const gv = (x, y) => GV[clamp(Math.round(y), 0, H - 1) * W + clamp(Math.round(x), 0, W - 1)];
    const ptsOut = [], ptsIn = [], g0s = [], g1s = [];
    for (let j = 0; j < 60; j++) {
      const t = 0.1 + 0.8 * j / 59, x = p0[0] + dx * t, y = p0[1] + dy * t;
      let b0 = -1, o0 = 0, b1 = -1, o1 = 0, mx = 0; const vs = [];
      for (let o = -near; o <= deep; o++) { const v = at(x + o * nx, y + o * ny); vs.push(v); if (o <= near) { if (v > b0) { b0 = v; o0 = o; } } else mx = Math.max(mx, v); }
      for (let o = near + 1; o <= deep; o++) {                // the first sharp step inward (not a thin crease line, not lines further in)
        const v = vs[o + near]; if (v < 0.6 * mx || v < 100) continue;
        let a = 0, b = 0; for (let k = k0; k <= k1; k++) { a += gv(x + (o + k) * nx, y + (o + k) * ny); b += gv(x + (o - k) * nx, y + (o - k) * ny); }
        if (Math.abs(a - b) / (k1 - k0 + 1) >= 35) { b1 = v; o1 = o; break; }
      }
      if (b1 < 0) { b1 = 0; o1 = 0; }
      ptsOut.push([x + o0 * nx, y + o0 * ny]); ptsIn.push([x + o1 * nx, y + o1 * ny]); g0s.push(b0); g1s.push(b1);
    }
    const fit = (pts) => {                                 // the line through most points (two thirds may lie on it, the rest elsewhere)
      const on = (c, d) => pts.filter((p) => Math.abs((p[0] - c[0]) * d[1] - (p[1] - c[1]) * d[0]) < tol);
      let best = pts;
      for (let a = 0; a < pts.length; a += 2) for (let b = a + 6; b < pts.length; b += 2) {
        const dx2 = pts[b][0] - pts[a][0], dy2 = pts[b][1] - pts[a][1], l = Math.hypot(dx2, dy2); if (l < 1) continue;
        const sel = on(pts[a], [dx2 / l, dy2 / l]); if (sel.length > (best === pts ? 0 : best.length)) best = sel;
      }
      const [c, d] = fitLineRobust(best.length >= 6 ? best : pts); return [c, d, on(c, d).length / pts.length];
    };
    const [c0, d0] = fit(ptsOut), [c1, d1, in1] = fit(ptsIn), m0 = median(g0s), m1 = median(g1s);
    const ang = Math.acos(Math.min(1, Math.abs(d1[0] * tx + d1[1] * ty))) * 180 / Math.PI;
    const take = in1 >= 0.6 && m1 > 1.6 * m0 && ang < 8;
    LOG.push({ in1: +in1.toFixed(2), m0: Math.round(m0), m1: Math.round(m1), ang: +ang.toFixed(1), take });
    lines.push(take ? [c1, d1] : [c0, d0]);
  }
  del(g, gx, gy); self.SNAP_LOG = LOG;
  return [0, 1, 2, 3].map((i) => {
    const [pa, da] = lines[(i + 3) % 4], [pb, db] = lines[i], det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (Math.abs(det) < 1e-9) return q[i];
    const s = ((pb[0] - pa[0]) * (-db[1]) - (-db[0]) * (pb[1] - pa[1])) / det;
    return [pa[0] + s * da[0], pa[1] + s * da[1]];
  });
}
const inQuad = (q, p, tol) => {                         // p inside quad q, or within tol of it
  let inside = true;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) + 1e-9;
    if (((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < -tol) inside = false; }
  return inside;
};
// a sheet found that is one band of a bigger object (a white cover top over a dark photo): its two neighbouring sides
// run on past its corners as edges as clear as along the sheet (the same way, a third as strong or more), and stop
// at a line that is itself such an edge - the quad taken out to that line
function extendSheet(rgb, pm, q, horiz, vert, dbg) {
  const { W, H } = pm, D = Math.max(W, H);
  const sm = new CV.Mat(); if (pm.sm0) CV.GaussianBlur(pm.sm0, sm, new CV.Size(3, 3), 0); else { CV.resize(rgb, sm, new CV.Size(W, H), 0, 0, CV.INTER_AREA); CV.GaussianBlur(sm, sm, new CV.Size(3, 3), 0); }
  const lab = new CV.Mat(); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); sm.delete();
  const ch = new CV.MatVector(); CV.split(lab, ch); lab.delete();
  const G = [];                                          // per channel (L, a x2, b x2): Sobel x, y
  for (let c = 0; c < 3; c++) { const m = ch.get(c), gx = new CV.Mat(), gy = new CV.Mat(); CV.Sobel(m, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(m, gy, CV.CV_32F, 0, 1, 3); G.push([gx.data32F.slice(), gy.data32F.slice(), c ? 2 : 1]); del(gx, gy, m); }
  ch.delete();
  const tol = Math.max(2, Math.round(0.005 * D));
  const across = (x, y, nx, ny) => {                    // the strongest edge running along the line, within tol of it
    let best = 0;
    for (let t = -tol; t <= tol; t++) { const xi = Math.round(x + nx * t), yi = Math.round(y + ny * t); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; const i = yi * W + xi;
      for (const [gx, gy, k] of G) { const p = Math.abs(gx[i] * nx + gy[i] * ny), m = Math.hypot(gx[i], gy[i]); if (p >= 0.8 * m && p * k > best) best = p * k; } }
    return best;
  };
  const samples = (a, b, from = 0, to = 1, n = 40) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) + 1e-9, nx = -dy / L, ny = dx / L, out = [];
    for (let k = 0; k < n; k++) { const t = from + (to - from) * (k + 0.5) / n, x = a[0] + dx * t, y = a[1] + dy * t; if (x < 0 || y < 0 || x >= W || y >= H) continue; out.push(across(x, y, nx, ny)); } return out; };
  const med = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[s.length >> 1] : 0; };
  const meet = (l, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], den = l.nx * dx + l.ny * dy; if (Math.abs(den) < 1e-9) return null; const t = (l.rho - l.nx * a[0] - l.ny * a[1]) / den; return [a[0] + dx * t, a[1] + dy * t, t]; };
  const out = []; let best = null;
  for (let s = 0; s < 4; s++) {                          // side s moved out; its neighbours Pa->A and Pb->B run on
    const A = q[s], B = q[(s + 1) % 4], Pa = q[(s + 3) % 4], Pb = q[(s + 2) % 4];
    const refA = med(samples(Pa, A, 0.1, 0.9)), refB = med(samples(Pb, B, 0.1, 0.9)), floor = 12;
    if (refA < floor || refB < floor) continue;
    const sup = (v, ref) => v.length ? v.filter((x) => x >= Math.max(floor, 0.33 * ref)).length / v.length : 0;
    const sideDir = [B[0] - A[0], B[1] - A[1]], hor = Math.abs(sideDir[0]) > Math.abs(sideDir[1]);
    for (const l of (hor ? horiz : vert)) {
      const na = meet(l, Pa, A), nb = meet(l, Pb, B); if (!na || !nb) continue;
      if (na[2] < 1.12 || nb[2] < 1.12) continue;
      const sa = sup(samples(A, na), refA), sb = sup(samples(B, nb), refB), ta = sup(samples(A, na, 0.7, 1), refA), tb = sup(samples(B, nb, 0.7, 1), refB);
      const sn = sup(samples(na, nb, 0.05, 0.95), (refA + refB) / 2);
      const row = { s, t: +((na[2] + nb[2]) / 2).toFixed(2), sa: +sa.toFixed(2), sb: +sb.toFixed(2), ta: +ta.toFixed(2), tb: +tb.toFixed(2), sn: +sn.toFixed(2), score: (ta + tb) / 2 + sn };
      if (dbg) out.push(row);
      // (thresholds from 30 GT photos and the white-band cover: on the GT ones no side runs on from both corners - at
      // most one, the other's end 0.05 - the cover's 0.53 / 1 along, 0.35 / 1 at the end, its new side 0.93)
      if ((sa + sb) / 2 >= 0.7 && Math.min(sa, sb) >= 0.45 && (ta + tb) / 2 >= 0.6 && Math.min(ta, tb) >= 0.25 && sn >= 0.85
        && [na, nb].every(([x, y]) => x > -0.03 * W && y > -0.03 * H && x < 1.03 * W && y < 1.03 * H)
        && (!best || row.score > best.score + 0.05 || (Math.abs(row.score - best.score) <= 0.05 && row.t < best.t))) {
        const nq = q.slice(); nq[s] = [na[0], na[1]]; nq[(s + 1) % 4] = [nb[0], nb[1]]; best = { ...row, q: nq }; }
    }
  }
  for (const g of G) { g[0] = g[1] = null; }
  if (dbg) self.EXT_LOG = out;
  return best;
}
function stripSide(pm, cands) {                        // see detectPaper: { c, log } or null
  const { W, H, P, AA, BB } = pm, D = Math.max(W, H), best = cands[0], LOG = { tried: [] };
  const bil = (q, u, v) => [(1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1])];
  const px = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return xi < 0 || yi < 0 || xi >= W || yi >= H ? -1 : yi * W + xi; };
  for (const c of cands.slice(1, 12)) {
    if (c.score < 0.6 * best.score) break;
    const same = [0, 1, 2, 3].map((i) => Math.hypot(c.q[i][0] - best.q[i][0], c.q[i][1] - best.q[i][1]) < 0.015 * D);
    const side = [0, 1, 2, 3].find((i) => !same[i] && !same[(i + 1) % 4] && same[(i + 2) % 4] && same[(i + 3) % 4]); if (side == null) continue;
    const a = side, b = (side + 1) % 4, ia = (a + 3) % 4, ib = (b + 1) % 4;   // corners moved: a, b; their neighbours kept: ia (next to a), ib (next to b)
    const inA = Math.hypot(c.q[a][0] - best.q[a][0], c.q[a][1] - best.q[a][1]), inB = Math.hypot(c.q[b][0] - best.q[b][0], c.q[b][1] - best.q[b][1]);
    // the runner-up's side lies inside (towards the kept corners), 3-20% of the photo in
    const inside = (k, kk) => { const L0 = Math.hypot(best.q[k][0] - best.q[kk][0], best.q[k][1] - best.q[kk][1]), L1 = Math.hypot(c.q[k][0] - best.q[kk][0], c.q[k][1] - best.q[kk][1]); return L1 < L0; };
    if (!inside(a, ia) || !inside(b, ib) || Math.min(inA, inB) < 0.03 * D || Math.max(inA, inB) > 0.2 * D) continue;
    // the sheet's look: inside the runner-up; the band: between the two sides
    const sh = [], sa = [], sb = []; for (let u = 0.15; u < 0.86; u += 0.07) for (let v = 0.15; v < 0.86; v += 0.07) { const k = px(...bil(c.q, u, v)); if (k >= 0) { sh.push(P[k]); if (AA) { sa.push(AA[k]); sb.push(BB[k]); } } }
    const mP = median(sh), mA = AA ? median(sa) : 0, mB = AA ? median(sb) : 0; let n = 0, like = 0;
    for (let t = 0.1; t < 0.91; t += 0.04) {
      const p0 = [c.q[a][0] + (c.q[b][0] - c.q[a][0]) * t, c.q[a][1] + (c.q[b][1] - c.q[a][1]) * t], p1 = [best.q[a][0] + (best.q[b][0] - best.q[a][0]) * t, best.q[a][1] + (best.q[b][1] - best.q[a][1]) * t];
      for (let f = 0.2; f < 0.81; f += 0.15) { const k = px(p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f); if (k < 0) continue; n++;
        if (AA ? Math.abs(AA[k] - mA) * 3 < 24 && Math.abs(BB[k] - mB) * 3 < 24 : Math.abs(P[k] - mP) < 30) like++; }   // (by colour: a page's own shadow - the fold of a book - is darker, not another colour)
    }
    const fr = n ? like / n : 1; LOG.tried.push({ side, s: +c.score.toFixed(3), b: +best.score.toFixed(3), fr: +fr.toFixed(2), d: +(Math.max(inA, inB) / D * 100).toFixed(1) });
    if (n >= 20 && fr < (self.STRIP_FR ?? 0.15)) { LOG.used = LOG.tried.length - 1; return { c, log: LOG }; }
  }
  self.STRIP_LOG = LOG; return null;
}
function detectPaper(rgb) {                                 // (640으로 줄인 사진 한 장을 안에서 같이 쓰고 끝나면 지움)
  const SH = { sm: null, ok: false }; try { return detectPaper0(rgb, SH); } finally { if (SH.sm) { try { SH.sm.delete(); } catch (e) {} SH.sm = null; } }
}
function detectPaper0(rgb, SH) {
  const DT = self.DP_T; let dt0 = performance.now(); const lap = (k) => { if (!DT) return; const n2 = performance.now(); DT[k] = Math.round((DT[k] || 0) + n2 - dt0); dt0 = n2; };
  const pm = paperMap(rgb, self.DPL || 640, null, self.DP_NOSHARE ? null : SH); pm.sm0 = SH.ok ? SH.sm : null; pm.sideCache = new Map(); lap('map'); const LITE = !!self.DP_LITE && ST.mode === "3d", { horiz, vert } = LITE ? { horiz: [], vert: [] } : lineCandidates(pm), { W, H } = pm; lap('lines');
  const cands = []; let nq = 0;
  for (let a = 0; a < horiz.length; a++) for (let b = a + 1; b < horiz.length; b++) {
    for (let c = 0; c < vert.length; c++) for (let d = c + 1; d < vert.length; d++) {
      let h1 = horiz[a], h2 = horiz[b], v1 = vert[c], v2 = vert[d];
      const yAt = (l) => (l.rho - l.nx * W / 2) / l.ny, xAt = (l) => (l.rho - l.ny * H / 2) / l.nx;
      if (yAt(h1) > yAt(h2)) [h1, h2] = [h2, h1];
      if (xAt(v1) > xAt(v2)) [v1, v2] = [v2, v1];
      if (yAt(h2) - yAt(h1) < 0.2 * H || xAt(v2) - xAt(v1) < 0.2 * W) continue;
      const q = [intersect(h1, v1), intersect(h1, v2), intersect(h2, v2), intersect(h2, v1)];
      if (q.some((p) => !p)) continue;
      const ia = horiz.indexOf(h1), ib = horiz.indexOf(h2), ic = vert.indexOf(v1), id = vert.indexOf(v2);   // (each side: its line, from, to)
      const r = quadScore(pm, q, [h1.border, v2.border, h2.border, v1.border], [`h${ia}|${ic}|${id}`, `v${id}|${ia}|${ib}`, `h${ib}|${id}|${ic}`, `v${ic}|${ib}|${ia}`]); nq++;
      if (r) cands.push({ q, ...r });
    }
  }
  lap('pairs'); if (DT) DT.nq = (DT.nq || 0) + nq;
  // big bright blobs: opening wider than pattern cells keeps the sheet, drops white checks / tiles
  for (const kf of [0.03, 0.06, 0.1]) {
    const k = Math.max(3, Math.round(kf * Math.max(W, H))) | 1, se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(k, k));
    const o = new CV.Mat(), m = new CV.Mat(); CV.morphologyEx(pm.mat, o, CV.MORPH_OPEN, se);
    CV.threshold(o, m, 0, 255, CV.THRESH_BINARY + CV.THRESH_OTSU);
    const cs = new CV.MatVector(), hi = new CV.Mat(); CV.findContours(m, cs, hi, CV.RETR_EXTERNAL, CV.CHAIN_APPROX_NONE);
    const list = []; for (let i = 0; i < cs.size(); i++) { const c = cs.get(i); list.push([CV.contourArea(c), c]); }
    list.sort((a, b) => b[0] - a[0]);
    for (const [ar, c] of list.slice(0, 3)) {
      if (ar / (W * H) < 0.06) continue;
      const q = orderQuad(quadFromContour(c));
      const r = quadScore(pm, q, [false, false, false, false]);
      if (r) cands.push({ q, ...r, blob: kf });
    }
    list.forEach(([, c]) => c.delete()); del(se, o, m, cs, hi);
  }
  lap('blobs');
  // candidates from the colour-mask method as well
  const mq = LITE ? [] : (findPaper(rgb, true) || []); lap('mask');
  for (const q0 of mq) {
    const q = q0.map(([x, y]) => [x * pm.sc, y * pm.sc]);
    const r = quadScore(pm, q, [false, false, false, false]);
    if (r) cands.push({ q, ...r, mask: true });
  }
  cands.sort((x, y) => y.score - x.score);
  // a side out on the desk: the best sheet takes in, along one side, a band unlike the sheet (the desk between it and
  // something beside it - a keyboard's edge). A runner-up the same on the other three sides, that side inside, wins
  let stripPick = null; if (!self.NO_STRIP && cands.length > 1) { try { const s2 = stripSide(pm, cands); if (s2) { self.STRIP_LOG = s2.log; stripPick = s2.c; } } catch (e) { console.warn("strip", e); } }
  del(pm.mat, pm.matA, pm.matB);
  // the whole object on the table, when it is clearly bounded on all four sides and holds the best "sheet" found
  // (a dark cover, a white cover with a coloured band): the sheet scoring only sees its light, even part
  lap('maskq'); let obj = null; try { obj = (self.NO_OBJQ || LITE) ? null : objectQuad(rgb, W, H, pm.sm0); } catch (e) { console.warn("objq", e); } lap('object');
  self.OBJ_LOG = obj && { sides: obj.sides.map((v) => +v.toFixed(2)), fill: +obj.fill.toFixed(2), area: +obj.area.toFixed(2) };
  if (obj && Math.min(...obj.sides) >= 0.45 && obj.sides.reduce((a, b) => a + b, 0) / 4 >= 0.8 && obj.fill >= 0.85) {
    const top = cands[0], weak = !top || top.score < 0.1 || top.sides.filter((v) => v <= 0.06).length >= 2;
    const holds = top && top.q.every((p) => inQuad(obj.q, p, 0.02 * Math.max(W, H)));
    if (weak || (holds && obj.area > top.area * 1.08)) {
      self.OBJ_LOG.used = true;
      const q = snapObjectSides(rgb, orderQuad(obj.q.map(([x, y]) => [x / pm.sc, y / pm.sc])));
      return { corners: orderQuad(q), info: { object: true, sides: obj.sides, uncertain: false } };
    }
  }
  if (!cands.length) return { corners: null, info: { reason: 'none' } };
  const best = stripPick || cands[0];
  // refine on a sharper paper map (PAPER_ROUGH skips it: 0.66 s faster in 책, but a spread was misjudged - kept on)
  let out;
  if (self.PAPER_ROUGH || LITE) out = best.q.map(([x, y]) => [x / pm.sc, y / pm.sc]);
  else {
    const L2 = self.PM2 || 1400, sc2 = Math.min(1, L2 / Math.max(rgb.rows, rgb.cols)), f0 = sc2 / pm.sc, W2 = Math.round(rgb.cols * sc2), H2 = Math.round(rgb.rows * sc2);
    const q0 = best.q.map(([x, y]) => [clamp(x * f0, 0, W2 - 1), clamp(y * f0, 0, H2 - 1)]);
    const pm2 = paperMap(rgb, L2, q0), f = pm2.sc / pm.sc;
    let q = best.q.map(([x, y]) => [clamp(x * f, 0, pm2.W - 1), clamp(y * f, 0, pm2.H - 1)]);
    lap('map2'); q = refineOnMap(pm2, q); lap('refine');
    out = q.map(([x, y]) => [x / pm2.sc, y / pm2.sc]);
    if (pm2.mat) del(pm2.mat, pm2.matA, pm2.matB);
  }
  // 문서: the sheet found may be one band of a cover (its white top over a dark photo): taken out to the whole thing
  let ext = null;
  if (ST.mode !== "3d" && !self.NO_EXTEND && !best.blob) {
    try { ext = extendSheet(rgb, pm, best.q, horiz, vert); } catch (e) { console.warn("extend", e); }
    self.EXT_USED = ext && { s: ext.s, t: ext.t, sa: ext.sa, sb: ext.sb, ta: ext.ta, tb: ext.tb, sn: ext.sn };
    if (ext) { out = out.slice(); out[ext.s] = ext.q[ext.s].map((v) => v / pm.sc); out[(ext.s + 1) % 4] = ext.q[(ext.s + 1) % 4].map((v) => v / pm.sc); }
  }
  const second = cands.find((c) => c.q.some((p, i) => Math.hypot(p[0] - best.q[i][0], p[1] - best.q[i][1]) > 0.05 * Math.max(W, H)));
  const info = { score: +best.score.toFixed(3), second: second ? +second.score.toFixed(3) : 0, sides: best.sides.map((s) => +s.toFixed(2)), n: cands.length, mask: !!best.mask, extended: !!ext };
  info.uncertain = best.score < 0.1 || best.sides.filter((s) => s <= 0.06).length >= 2 || best.sides.some((s) => s < 0.04);
  return { corners: orderQuad(out), info };
}

/* ------------------------------------------------------------ 3. detection of guides */
/* fast binary morphology (van Herk / Gil-Werman): ~3 ops per pixel whatever the kernel size */
function mmRows(src, out, W, H, k, isMin) {          // 1-D min/max along rows, window k, anchor k>>1
  const a = k >> 1, m = W + k - 1, pad = isMin ? 255 : 0, g = new Uint8Array(m), h = new Uint8Array(m), row = new Uint8Array(m);
  row.fill(pad);
  for (let y = 0; y < H; y++) {
    const o = y * W; row.set(src.subarray(o, o + W), a);
    for (let b0 = 0; b0 < m; b0 += k) {
      const b1 = Math.min(m, b0 + k);
      let v = row[b0]; g[b0] = v;
      for (let j = b0 + 1; j < b1; j++) { const r = row[j]; v = isMin ? (r < v ? r : v) : (r > v ? r : v); g[j] = v; }
      v = row[b1 - 1]; h[b1 - 1] = v;
      for (let j = b1 - 2; j >= b0; j--) { const r = row[j]; v = isMin ? (r < v ? r : v) : (r > v ? r : v); h[j] = v; }
    }
    for (let i = 0; i < W; i++) { const x = h[i], z = g[i + k - 1]; out[o + i] = isMin ? (x < z ? x : z) : (x > z ? x : z); }
  }
}
function mmCols(src, out, W, H, k, isMin) {          // same along columns, processed a whole row at a time
  const a = k >> 1, m = H + k - 1, pad = isMin ? 255 : 0;
  const G = new Uint8Array(m * W), Hh = new Uint8Array(m * W);
  const rowAt = (j, dst, off) => { const idx = j - a; if (idx < 0 || idx >= H) dst.fill(pad, off, off + W); else dst.set(src.subarray(idx * W, idx * W + W), off); };
  for (let b0 = 0; b0 < m; b0 += k) {
    const b1 = Math.min(m, b0 + k);
    rowAt(b0, G, b0 * W);
    for (let j = b0 + 1; j < b1; j++) {
      rowAt(j, G, j * W); const o = j * W, p = o - W;
      for (let x = 0; x < W; x++) { const r = G[o + x], v = G[p + x]; G[o + x] = isMin ? (r < v ? r : v) : (r > v ? r : v); }
    }
    rowAt(b1 - 1, Hh, (b1 - 1) * W);
    for (let j = b1 - 2; j >= b0; j--) {
      rowAt(j, Hh, j * W); const o = j * W, p = o + W;
      for (let x = 0; x < W; x++) { const r = Hh[o + x], v = Hh[p + x]; Hh[o + x] = isMin ? (r < v ? r : v) : (r > v ? r : v); }
    }
  }
  for (let i = 0; i < H; i++) {
    const o = i * W, q = (i + k - 1) * W, d = i * W;
    for (let x = 0; x < W; x++) { const u = Hh[o + x], z = G[q + x]; out[d + x] = isMin ? (u < z ? u : z) : (u > z ? u : z); }
  }
}
/* the same 1-D min / max for a 0/255 mask, by its runs of ink: a run [s, e] eroded by a window k (anchor a) keeps
   [s + a, e - (k - 1 - a)], dilated covers [s - (k - 1 - a), e + a]; outside the photo counts as ink for erosion and
   as paper for dilation (as mmRows / mmCols pad). Exactly their output, a fraction of the work: one look at each
   pixel, the rest native fills. Every mask the guides are found from is 0/255. */
function rlRows(src, out, W, H, k, isMin) {
  const a = k >> 1, b = k - 1 - a;
  out.fill(0);
  for (let y = 0; y < H; y++) {
    const o = y * W; let x = 0;
    while (x < W) {
      while (x < W && !src[o + x]) x++;
      if (x >= W) break;
      const s = x; while (x < W && src[o + x]) x++; const e = x - 1;
      let lo, hi;
      if (isMin) { lo = s === 0 ? 0 : s + a; hi = e === W - 1 ? W - 1 : e - b; }
      else { lo = Math.max(0, s - b); hi = Math.min(W - 1, e + a); }
      if (hi >= lo) out.fill(255, o + lo, o + hi + 1);
    }
  }
}
function rlCols(src, out, W, H, k, isMin) {          // down each column, row by row: how many rows of ink (min) or of paper (max) end here
  const a = k >> 1, b = k - 1 - a, cnt = new Int32Array(W), on = isMin ? 255 : 0, off = 255 - on;
  const emit = (y, r) => {                             // row y from the counts at row r: rows y-a .. r all ink (min) / all paper (max)?
    const need = r - Math.max(y - a, 0) + 1, o = y * W;
    for (let x = 0; x < W; x++) out[o + x] = cnt[x] >= need ? on : off;
  };
  for (let r = 0; r < H; r++) {
    const o = r * W;
    if (isMin) for (let x = 0; x < W; x++) cnt[x] = src[o + x] ? cnt[x] + 1 : 0;
    else for (let x = 0; x < W; x++) cnt[x] = src[o + x] ? 0 : cnt[x] + 1;
    const y = r - b; if (y >= 0) emit(y, r);
  }
  for (let y = Math.max(0, H - b); y < H; y++) emit(y, H - 1);
}
function mmRect(src, W, H, kw, kh, isMin) {
  kw = Math.max(1, kw | 0); kh = Math.max(1, kh | 0);
  let cur = src;
  if (kw > 1) { const t = new Uint8Array(W * H); mmRows(cur, t, W, H, kw, isMin); cur = t; }
  if (kh > 1) { const t = new Uint8Array(W * H); mmCols(cur, t, W, H, kh, isMin); cur = t; }
  return cur === src ? Uint8Array.from(src) : cur;
}
/* the same min/max over a kw x kh box, each direction done the faster way: a short window by OpenCV (compiled; its
   cost grows with the window), a long one by mmRows / mmCols (cost the same whatever the window). OpenCV's
   rectangle with the anchor at k>>1 and the border left out (min: as if 255, max: as if 0) gives exactly what
   mmRect gives. One Mat carries the data through the OpenCV steps */
const MM_CVMAX = 18;
function mmBox(src, W, H, kw, kh, ops) {            // ops: "e" / "d" / "ed" (open) / "de" (close)
  kw = Math.max(1, kw | 0); kh = Math.max(1, kh | 0);
  if (self.MM_JS || !CV || !CV.erode) { let cur = src; for (const op of ops) cur = mmRect(cur, W, H, kw, kh, op === "e"); return cur === src ? Uint8Array.from(src) : cur; }
  if (self.MM_RLALL) {                                 // (test) all by the runs: slower than the engine for short windows (285 vs 215 ms)
    let cur = src;
    for (const op of ops) { const isMin = op === "e";
      if (kw > 1) { const t = new Uint8Array(W * H); rlRows(cur, t, W, H, kw, isMin); cur = t; }
      if (kh > 1) { const t = new Uint8Array(W * H); rlCols(cur, t, W, H, kh, isMin); cur = t; } }
    return cur === src ? Uint8Array.from(src) : cur; }
  let cur = src, m = null;
  const toMat = () => { if (!m) { m = new CV.Mat(H, W, CV.CV_8U); m.data.set(cur); } }, toArr = () => { if (m) { cur = m.data.slice(); m.delete(); m = null; } };
  const bv = CV.morphologyDefaultBorderValue(), anc = new CV.Point(-1, -1);
  const cvPass = (w, h, isMin) => { toMat(); const se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(w, h)); if (isMin) CV.erode(m, m, se, anc, 1, CV.BORDER_CONSTANT, bv); else CV.dilate(m, m, se, anc, 1, CV.BORDER_CONSTANT, bv); se.delete(); };
  for (const op of ops) { const isMin = op === "e";
    if (kw <= MM_CVMAX && kh <= MM_CVMAX) { if (kw > 1 || kh > 1) cvPass(kw, kh, isMin); continue; }
    if (kw > 1) { if (kw <= MM_CVMAX) cvPass(kw, 1, isMin); else { toArr(); const t = new Uint8Array(W * H); (self.MM_NORL ? mmRows : rlRows)(cur, t, W, H, kw, isMin); cur = t; } }
    if (kh > 1) { if (kh <= MM_CVMAX) cvPass(1, kh, isMin); else { toArr(); const t = new Uint8Array(W * H); (self.MM_NORL ? mmCols : rlCols)(cur, t, W, H, kh, isMin); cur = t; } } }
  toArr(); return cur === src ? Uint8Array.from(src) : cur;
}
const erodeR = (a, W, H, kw, kh) => mmBox(a, W, H, kw, kh, "e");
const dilateR = (a, W, H, kw, kh) => mmBox(a, W, H, kw, kh, "d");
const openR = (a, W, H, kw, kh) => mmBox(a, W, H, kw, kh, "ed");
const closeR = (a, W, H, kw, kh) => mmBox(a, W, H, kw, kh, "de");
function u8Mat(arr, W, H) { const m = new CV.Mat(H, W, CV.CV_8U); m.data.set(arr); return m; }

function inkMask(gray, xh, weak) {                     // returns Uint8Array 0/255 (weak: { t } → weak.a = 옅은 잉크까지, 책 글줄 따라가기용)
  const blk = (Math.max(31, (xh || 20) * 3) | 0) | 1, W = gray.cols, H = gray.rows;
  const sm = new CV.Mat(); CV.resize(gray, sm, new CV.Size(0, 0), 0.25, 0.25, CV.INTER_LINEAR);
  const med = new CV.Mat(); CV.medianBlur(sm, med, Math.max(3, ((blk / 4) | 0) | 1));
  const gs = new CV.Mat(); CV.GaussianBlur(sm, gs, new CV.Size(0, 0), blk / 24);      // = sigma blk/6 at full size
  const bg = new CV.Mat(), bg2 = new CV.Mat();
  CV.resize(med, bg, new CV.Size(W, H), 0, 0, CV.INTER_LINEAR); CV.resize(gs, bg2, new CV.Size(W, H), 0, 0, CV.INTER_LINEAR);
  const O = new Uint8Array(W * H), G = gray.data, B = bg.data, B2 = bg2.data;
  if (!self.NO_CVINK && (!weak || (weak.t || 0.9) === 0.9) && CV.compare && CV.max) {   /* (③-1 오픈CV: 밝기/바탕 < 0.8 ⇔ 5·밝기 < 4·바탕, 0.9 ⇔ 10·밝기 < 9·바탕 - 정수라 똑같음) */
    const b = new CV.Mat(), one = new CV.Mat(H, W, CV.CV_8U, new CV.Scalar(1)), g16 = new CV.Mat(), b16 = new CV.Mat(), o = new CV.Mat();
    CV.max(bg, bg2, b); CV.max(b, one, b);
    gray.convertTo(g16, CV.CV_16U, 5, 0); b.convertTo(b16, CV.CV_16U, 4, 0); CV.compare(g16, b16, o, CV.CMP_LT); O.set(o.data);
    if (weak) { const O2 = weak.a = new Uint8Array(W * H); gray.convertTo(g16, CV.CV_16U, 10, 0); b.convertTo(b16, CV.CV_16U, 9, 0); CV.compare(g16, b16, o, CV.CMP_LT); O2.set(o.data); }
    del(b, one, g16, b16, o, sm, med, gs, bg, bg2); return O;
  }
  if (weak) { const O2 = weak.a = new Uint8Array(W * H), wt = weak.t || 0.9; for (let i = 0; i < O.length; i++) { const b = Math.max(B[i], B2[i], 1), q = G[i] / b; O[i] = q < 0.8 ? 255 : 0; if (q < wt) O2[i] = 255; } }
  else for (let i = 0; i < O.length; i++) { const b = Math.max(B[i], B2[i], 1); O[i] = G[i] / b < 0.8 ? 255 : 0; }
  del(sm, med, gs, bg, bg2); return O;
}
function ccStats(mask) {
  const lab = new CV.Mat(), st = new CV.Mat(), ce = new CV.Mat();
  const n = CV.connectedComponentsWithStats(mask, lab, st, ce, 8, CV.CV_32S); ce.delete();
  return { n, lab, st, S: st.data32S };
}
function textHeight(inkArr, W, H) {
  const ink = u8Mat(inkArr, W, H); const { n, lab, st, S } = ccStats(ink), hs = []; ink.delete();
  const cs = [];
  for (let k = 1; k < n; k++) { const ww = S[5 * k + 2], hh = S[5 * k + 3], ar = S[5 * k + 4]; if (hh > 6 && hh < H / 15 && ww < W / 10 && ar > 20) cs.push([S[5 * k], S[5 * k + 1], ww, hh]); }
  del(lab, st);
  // letters stand in rows next to letters of about the same size; specks and grain on a textured sheet
  // (metal foil labels, recycled paper) are scattered: keep only shapes with such a neighbour
  if (!self.TUNE_NONB && cs.length >= 20) {
    cs.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < cs.length; i++) {
      const [x, y, w, h] = cs[i], cy = y + h / 2; let nb = false;
      for (let j = i + 1; j < cs.length && cs[j][0] <= x + w + 1.2 * h && !nb; j++) {
        const [, y2, , h2] = cs[j];
        if (h2 > 0.65 * h && h2 < 1.55 * h && Math.abs(y2 + h2 / 2 - cy) < 0.35 * Math.max(h, h2)) nb = true;
      }
      for (let j = i - 1; j >= 0 && cs[j][0] + cs[j][2] >= x - 1.2 * h && !nb; j--) {
        const [x2, y2, w2, h2] = cs[j];
        if (x2 + w2 <= x + w && h2 > 0.65 * h && h2 < 1.55 * h && Math.abs(y2 + h2 / 2 - cy) < 0.35 * Math.max(h, h2)) nb = true;
      }
      if (nb) hs.push(h);
    }
    // used only when the specks clearly dominate (all shapes: 12 px, letters in rows: 72 px on a foil label);
    // on ordinary pages both agree within ~2.6x and the plain estimate is kept as before
    const plain = percentile(cs.map((c) => c[3]), 60), rowed = hs.length >= 20 ? percentile(hs, 60) : 0;
    self.XH_LOG = [hs.length / cs.length, Math.round(plain), Math.round(rowed)];
    if (rowed >= (self.TUNE_XHR || 3) * plain) return rowed;
    hs.length = 0;
  }
  for (const c of cs) hs.push(c[3]);
  return hs.length < 20 ? Math.max(12, H / 80) : percentile(hs, 60);
}
function curvesFromMask(arr, W, H, horizontal, minlen, maxthick) {
  const mask = u8Mat(arr, W, H); const { n, lab, st, S } = ccStats(mask), L = lab.data32S, out = []; mask.delete();
  for (let k = 1; k < n; k++) {
    const x = S[5 * k], y = S[5 * k + 1], ww = S[5 * k + 2], hh = S[5 * k + 3];
    const len = horizontal ? ww : hh, th = horizontal ? hh : ww;
    // (문서 3D: a long text line bowed in the photo is taller than its letters as a whole box; it is judged by its
    // thickness along its length instead, so the bent lines by the fold of a book are kept)
    if (len < minlen || (th > maxthick && !(self.THICK_ALONG && maxthick > 2 * minlen / 7 && th < 4 * maxthick))) continue;
    const pos = [], cen = [], ths = [];
    if (horizontal) {
      for (let cx = x; cx < x + ww; cx++) {
        let top = -1, bot = -1;
        for (let cy = y; cy < y + hh; cy++) if (L[cy * W + cx] === k) { if (top < 0) top = cy; bot = cy; }
        if (top >= 0) { pos.push(cx); cen.push((top + bot) / 2); ths.push(bot - top + 1); }
      }
    } else {
      for (let cy = y; cy < y + hh; cy++) {
        let lf = -1, rt = -1; const row = cy * W;
        for (let cx = x; cx < x + ww; cx++) if (L[row + cx] === k) { if (lf < 0) lf = cx; rt = cx; }
        if (lf >= 0) { pos.push(cy); cen.push((lf + rt) / 2); ths.push(rt - lf + 1); }
      }
    }
    if (th > maxthick) { const s2 = ths.slice().sort((a, b) => a - b); if (s2[Math.floor(0.9 * (s2.length - 1))] > maxthick) continue; }
    if (pos.length >= 10) out.push({ p: pos, c: cen, th: median(ths), t: ths });
  }
  del(lab, st); return out;
}
/* follow a ruled line beyond the ends of its detected piece, through bends the straight
   morphology filter cuts off (curled corners, sharply bent edges) */
function traceRule(ink, W, H, r, horizontal, xh) {
  const L = horizontal ? W : H, at = horizontal ? (p, c) => ink[c * W + p] : (p, c) => ink[p * W + c], CL = horizontal ? H : W;
  const edge = Math.max(6, 0.4 * xh), th0 = r.th || 3, maxTh = Math.max(2 * th0, th0 + 4), win = Math.max(3, 0.2 * xh), maxGap = Math.max(4, 0.8 * xh), maxPass = 1.5 * xh;
  const ext = (dir) => {
    const n = r.p.length, m = Math.min(n, Math.max(8, (2 * xh) | 0)), ps = [], cs = [];
    for (let i = 0; i < m; i++) { const k = dir > 0 ? n - 1 - i : i; ps.push(r.p[k]); cs.push(r.c[k]); }
    const f = polyfit(ps, cs, 1); let slope = (f(ps[0] + dir) - f(ps[0])) * dir, p = r.p[dir > 0 ? n - 1 : 0], c = f(p);
    const slope0 = slope, maxTurn = self.TUNE_TURN || 0.35;
    const outP = [], outC = [], clut = []; let gap = 0, pass = 0, hist = [];
    while (true) {
      p += dir; if (p < 2 || p > L - 3) break;
      const pred = c + slope * dir;
      let best = null;
      for (let q = Math.max(0, Math.floor(pred - win)); q <= Math.min(CL - 1, Math.ceil(pred + win)); q++) {
        if (!at(p, q)) continue;
        let a = q, b = q; while (a > 0 && at(p, a - 1) && q - a < 2 * xh) a--; while (b < CL - 1 && at(p, b + 1) && b - q < 2 * xh) b++;
        const cc = (a + b) / 2, t = b - a + 1;
        if (!best || Math.abs(cc - pred) < Math.abs(best[0] - pred)) best = [cc, t];
        q = b;
      }
      if (best && best[1] <= maxTh) {
        c = best[0]; gap = 0; pass = 0; outP.push(p); outC.push(c); hist.push([p, c]);
        // a ruled line has clear paper just above and below it; writing around the trace means it wandered off
        const h0 = best[1] / 2 + 2, h1 = h0 + 0.35 * xh; let ink = 0, tot = 0;
        for (let q = Math.round(c - h1); q <= Math.round(c - h0); q++) if (q >= 0) { tot++; if (at(p, q)) ink++; }
        for (let q = Math.round(c + h0); q <= Math.round(c + h1); q++) if (q < CL) { tot++; if (at(p, q)) ink++; }
        clut.push(ink > 0.15 * tot ? 1 : 0); if (clut.length > xh) clut.shift();
        if (clut.length >= xh / 2 && clut.reduce((a, b) => a + b, 0) > (self.TUNE_CLUT || 0.4) * clut.length) {
          const cut = Math.min(outP.length, clut.length); outP.length -= cut; outC.length -= cut; break;
        }
        if (hist.length >= 6) {                         // slope from the last ~xh traced points
          if (hist.length > xh) hist.shift();
          const h0 = hist[0], h1 = hist[hist.length - 1], ns = (h1[1] - h0[1]) / (h1[0] - h0[0]);
          if (Math.abs(ns - slope) > 0.25 || Math.abs(ns - slope0) > maxTurn) break;   // a kink: not this line any more
          slope = ns;
        }
      } else if (best) { if (++pass > maxPass) break; c = pred; }   // crossing line: carry on straight
      else { if (++gap > maxGap) break; c = pred; }
      if (Math.abs(slope) > 0.45 || c < edge || c > CL - 1 - edge) break;
    }
    // keep the traced part only while it stays a smooth thin line: a pen stroke or a jump to another line breaks it
    const w = Math.max(10, (1.5 * xh) | 0), tol = Math.max(1.5, (self.TUNE_TOL || 0.1) * xh);
    const P = r.p.slice(dir > 0 ? -w : 0, dir > 0 ? undefined : w), C = r.c.slice(dir > 0 ? -w : 0, dir > 0 ? undefined : w);
    const seqP = dir > 0 ? P.concat(outP) : P.slice().reverse().concat(outP), seqC = dir > 0 ? C.concat(outC) : C.slice().reverse().concat(outC);
    let keep = outP.length;
    for (let i = P.length; i < seqP.length; i += 2) {
      const a = Math.max(0, i - w), ps = seqP.slice(a, i + 1), cs = seqC.slice(a, i + 1), f = polyfit(ps, cs, 1);
      if (cs.some((v, j) => Math.abs(v - f(ps[j])) > tol)) { keep = Math.max(0, i - P.length - (w >> 1)); break; }
    }
    return [outP.slice(0, keep), outC.slice(0, keep)];
  };
  const [aP, aC] = ext(-1), [bP, bC] = ext(1);
  if (aP.length + bP.length < 3) return r;
  return { p: aP.reverse().concat(r.p, bP), c: aC.reverse().concat(r.c, bC), th: r.th, ext: aP.length + bP.length };
}
function dedupeRules(rs, xh) {                         // traced pieces of one line overlap: keep the longest
  rs.sort((a, b) => b.p.length - a.p.length); const kept = [];
  for (const r of rs) {
    const dup = kept.some((k) => {
      const lo = Math.max(r.p[0], k.p[0]), hi = Math.min(r.p[r.p.length - 1], k.p[k.p.length - 1]);
      if (hi - lo < 0.6 * (r.p[r.p.length - 1] - r.p[0])) return false;
      const mid = (lo + hi) / 2, ci = (g) => { let j = 0; while (j < g.p.length - 1 && g.p[j] < mid) j++; return g.c[j]; };
      return Math.abs(ci(r) - ci(k)) < 0.3 * xh;
    });
    if (!dup) kept.push(r);
  }
  return kept;
}
function smoothRule(cv_, xh) {
  let c = medianFilter(cv_.c, 9); c = gauss1d(c, Math.max(2, xh * 0.25));
  const p = [], cc = []; for (let i = 0; i < c.length; i += 3) { p.push(cv_.p[i]); cc.push(c[i]); }
  return { p, c: cc };
}
function robustFit(p, y, deg, xh) {
  const c = medianFilter(y, (Math.max(9, 2 * xh) | 0) | 1);
  let w = new Float64Array(c.length).fill(1), f = null;
  for (let it = 0; it < 5; it++) {
    f = polyfit(p, c, deg, w);
    const r = Array.from(c, (v, i) => v - f(p[i])), s = 1.4826 * median(r.map(Math.abs)) + 0.5;
    w = Float64Array.from(r, (v) => 1 / (1 + (v / (2.5 * s)) ** 2));
  }
  return { f, resid: median(Array.from(c, (v, i) => Math.abs(v - f(p[i])))) };
}
/* the foot of a text line (bottom of the letters; descenders are outliers of the robust fit): unlike the
   middle of the band it does not rise where a capital or a tall letter starts the line */
function textBase(cv_, s, xh) {
  if (!cv_.t) return null;
  const p = cv_.p, L = p[p.length - 1] - p[0], deg = clamp((L / (10 * xh)) | 0, 1, 4);
  const f = robustFit(p, cv_.c.map((v, i) => v + (cv_.t[i] - 1) / 2), deg, xh);
  if (f.resid > 0.2 * xh) return null;
  return s.p.map((x) => f.f(x));
}
function smoothText(cv_, xh) {
  const p = cv_.p, L = p[p.length - 1] - p[0], deg = clamp((L / (10 * xh)) | 0, 1, 4);
  const c = medianFilter(cv_.c, (Math.max(9, 2 * xh) | 0) | 1);
  let w = new Float64Array(c.length).fill(1), f = null;
  for (let it = 0; it < 5; it++) {
    f = polyfit(p, c, deg, w);
    const r = Array.from(c, (v, i) => v - f(p[i])), s = 1.4826 * median(r.map(Math.abs)) + 0.5;
    w = Float64Array.from(r, (v) => 1 / (1 + (v / (2.5 * s)) ** 2));
  }
  const resid = median(Array.from(c, (v, i) => Math.abs(v - f(p[i]))));
  const step = Math.max(3, (xh / 2) | 0), pp = [], cc = [];
  for (let i = 0; i < p.length; i += step) { pp.push(p[i]); cc.push(f(p[i])); }
  return { p: pp, c: cc, resid };
}
function straightish(r, xh) {
  if (r.p.length < 6) return false;
  const f = polyfit(r.p, r.c, 3);
  return percentile(r.c.map((v, i) => Math.abs(v - f(r.p[i]))), 90) < (self.TUNE_STRAIGHT || 0.25) * xh;
}
/* the outline of a filled shape (a pie slice, a bar, a coloured box) looks like a ruled line; made straight,
   it bends the round shape. A ruled line has paper on both sides (letters allowed): reject a line with a
   colour or a dark fill along one side. */
function edgeOfFill(rgb, W, H, r, hor, xh) {
  const D = rgb.data, d0 = Math.round((r.th || 3) / 2 + 0.3 * xh), d1 = Math.round(d0 + 0.6 * xh), d2 = Math.round(d1 + 2 * xh);
  const ds = Math.max(1, Math.round((d1 - d0) / 5)), dsf = Math.max(1, Math.round((d2 - d1) / 6)), step = Math.max(3, Math.round(xh / 3));
  const hist = new Uint32Array(256), sg = [], sc = [], sd = [];      // side samples: gray, chroma, which side
  let tot = 0;
  for (let i = 0; i < r.p.length; i += step) {
    const p = r.p[i], c = r.c[i];
    for (let d = d0; d <= d2; d += d <= d1 ? ds : dsf) for (let sgn = 0; sgn < 2; sgn++) {
      const q = Math.round(sgn ? c + d : c - d), x = hor ? p : q, y = hor ? q : p;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = 3 * (y * W + x), R = D[k], G = D[k + 1], B = D[k + 2], g = (77 * R + 150 * G + 29 * B) >> 8;
      hist[g]++; tot++;
      if (d <= d1) { sg.push(g); sc.push(Math.max(R, G, B) - Math.min(R, G, B)); sd.push(sgn); }
    }
  }
  if (tot < 20) return false;
  let ref = 255; for (let b = 255, acc = 0; b >= 0; b--) { acc += hist[b]; if (acc >= 0.1 * tot) { ref = b; break; } }
  const n = [0, 0], bad = [0, 0];
  for (let k = 0; k < sg.length; k++) { n[sd[k]]++; if (sg[k] < 0.7 * ref || sc[k] > 90) bad[sd[k]]++; }
  const f0 = n[0] ? bad[0] / n[0] : 0, f1 = n[1] ? bad[1] / n[1] : 0;
  if (self.DBG_SIDE) self.DBG_SIDE.push([hor ? "H" : "V", Math.round(median(r.c)), r.p[0], r.p[r.p.length - 1], +f0.toFixed(2), +f1.toFixed(2)]);
  return Math.max(f0, f1) > (self.TUNE_SOLID || 0.6);
}
function detect(rgb) {
  const PT = self.DET_PROF ? (self.DET_T = self.DET_T || {}) : null; let pt = performance.now(); const lap = (k) => { if (!PT) return; const n = performance.now(); PT[k] = (PT[k] || 0) + n - pt; pt = n; };
  if (PT) { PT.calls = (PT.calls || 0) + 1; PT.px = (PT.px || 0) + rgb.cols * rgb.rows; const st = (new Error().stack || "").split("\n")[2] || ""; const m = st.match(/at ([\w.$]+)/); (self.DET_WHO = self.DET_WHO || []).push((m ? m[1] : "?") + " " + rgb.cols + "x" + rgb.rows + " @" + Math.round(performance.now())); }
  const W = rgb.cols, H = rgb.rows, gray = new CV.Mat(); CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY);
  const xh = textHeight(inkMask(gray), W, H); lap("xh"); const ink = inkMask(gray, xh); gray.delete(); lap("ink");
  const hk = (3.2 * xh) | 0, vk = (3.2 * xh) | 0;
  const hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3);
  const vt = closeR(openR(ink, W, H, 1, vk), W, H, 3, 1.5 * xh); lap("morphHV");
  const rules = (mask, hor, minlen) => {
    const CL = hor ? H : W, edge = Math.max(6, 0.4 * xh);       // lines hugging the photo border are its edge, not content
    let rs = curvesFromMask(mask, W, H, hor, minlen, 0.9 * xh).filter((c) => { const m = median(c.c); return m > edge && m < CL - 1 - edge; }).filter((c) => straightish(smoothRule(c, xh), xh));
    if (!self.TUNE_NOSOLID) rs = rs.filter((c) => !edgeOfFill(rgb, W, H, c, hor, xh));
    if (!self.TUNE_NOTRACE) rs = dedupeRules(rs.map((c) => traceRule(ink, W, H, c, hor, xh)), xh);
    return rs.map((c) => smoothRule(c, xh));
  };
  const rulesH = rules(hz, true, Math.max(W * 0.10, 8 * xh)), rulesV = rules(vt, false, Math.max(H * 0.06, 6 * xh)); lap("rules");
  const both = new Uint8Array(W * H); for (let i = 0; i < both.length; i++) both[i] = hz[i] | vt[i];
  const bd = dilateR(both, W, H, 5, 5), txt0 = new Uint8Array(W * H);
  for (let i = 0; i < txt0.length; i++) txt0[i] = ink[i] && !bd[i] ? 255 : 0;
  const txt = openR(txt0, W, H, 2, 2);
  const blob = openR(closeR(txt, W, H, 1.6 * xh, 1), W, H, 0.8 * xh, Math.max(2, (0.3 * xh) | 0));
  const vd = dilateR(vt, W, H, ((0.3 * xh) | 0) | 1, 3);
  for (let i = 0; i < blob.length; i++) if (vd[i]) blob[i] = 0; lap("blob");
  const tlines = [];
  const pieces = self.TUNE_CHAIN === 0 ? curvesFromMask(blob, W, H, true, 7 * xh, 2.6 * xh) : chainText(curvesFromMask(blob, W, H, true, 2.5 * xh, 2.6 * xh), vt, W, H, xh);
  if (self.TUNE_LETTERS === 0) {
    for (const c of pieces) {
      const s = smoothText(c, xh); if (s.resid < 0.35 * xh) tlines.push({ p: s.p, c: s.c, base: textBase(c, s, xh) });
    }
  } else { lap("pieces"); textLinesFromLetters(pieces, txt, W, H, xh, tlines); lap("letters"); }
  const rowlines = self.TUNE_NOROWS ? [] : rowLines(blob, ink, rgb, W, H, xh, rulesH); lap("rowlines");
  return { xh, rulesH, rulesV, tlines, rowlines };
}
/* a text line read from its letters, not from the smeared band: along the line, every letter-wide window gives
   the top and the foot of the ink actually there (gaps between words give nothing). Hangul fills a square:
   the tops of the letters (or their feet) usually run straighter than the middle of the band, which jumps with
   brackets, marks and final consonants. Which edge is steadiest is decided per page from all its lines; each
   line is then a low curve through that edge (its fine shape is left to the page surface, which sees the
   neighbouring lines too - a line alone curls at its ends). */
function textLinesFromLetters(pieces, txt, W, H, xh, out) {
  const win = Math.max(4, Math.round(0.9 * xh)), stepW = Math.max(2, Math.round(0.45 * xh)), half = 0.95 * xh;
  const L = [];
  for (const c of pieces) {
    const s = smoothText(c, xh); if (s.resid >= 0.35 * xh) continue;
    const mid = (x) => { const p = s.p; if (x <= p[0]) return s.c[0]; if (x >= p[p.length - 1]) return s.c[p.length - 1]; let i = 0; while (p[i + 1] < x) i++; const t = (x - p[i]) / (p[i + 1] - p[i]); return s.c[i] * (1 - t) + s.c[i + 1] * t; };
    const xs = [], tops = [], foots = [];
    // ink counts along each row of the band, summed once (a window's count is then a difference)
    const xa = Math.max(0, Math.floor(c.p[0])), xb = Math.min(W, Math.ceil(c.p[c.p.length - 1]) + 1), bw = xb - xa + 1;
    let ylo = Infinity, yhi = -Infinity; for (const v of s.c) { ylo = Math.min(ylo, v); yhi = Math.max(yhi, v); }
    const Y0 = Math.max(0, Math.floor(ylo - half)), Y1 = Math.min(H - 1, Math.ceil(yhi + half)), PS = new Int32Array((Y1 - Y0 + 1) * bw);
    for (let y = Y0; y <= Y1; y++) { const o = y * W, r = (y - Y0) * bw; let acc = 0; PS[r] = 0; for (let x = xa; x < xb; x++) { if (txt[o + x]) acc++; PS[r + x - xa + 1] = acc; } }
    for (let x0 = xa; x0 + win <= xb; x0 += stepW) {
      const yc = mid(x0 + win / 2), ya = Math.max(Y0, Math.floor(yc - half)), yb = Math.min(Y1, Math.ceil(yc + half));
      let top = -1, bot = -1, n = 0; const i0 = x0 - xa, i1 = i0 + win;
      for (let y = ya; y <= yb; y++) { const r = (y - Y0) * bw, row = PS[r + i1] - PS[r + i0]; if (row) { n += row; if (top < 0) top = y; bot = y; } }
      if (n < 0.06 * win * xh || bot - top < 0.35 * xh) continue;          // a gap, a dot or a dash
      xs.push(x0 + win / 2); tops.push(top); foots.push(bot + 1);
    }
    if (xs.length < 6) { out.push({ p: s.p, c: s.c, base: textBase(c, s, xh), txt: true }); continue; }
    L.push({ c, s, xs, tops, foots });
  }
  const deg = self.TUNE_TDEG ?? 2;
  const fitOf = (xs, ys, d) => { let w = new Float64Array(ys.length).fill(1), f = null;
    for (let it = 0; it < 6; it++) { f = polyfit(xs, ys, d, w); const r = ys.map((v, i) => v - f(xs[i])), sg = 1.4826 * median(r.map(Math.abs)) + 0.3; w = Float64Array.from(r, (v) => 1 / (1 + (v / (2.5 * sg)) ** 2)); }
    return { f, resid: median(ys.map((v, i) => Math.abs(v - f(xs[i])))) }; };
  // which edge runs steadiest on this page
  const score = { top: [], foot: [], mid: [] };
  for (const l of L) { const dg = Math.min(deg, Math.max(1, Math.floor((l.xs[l.xs.length - 1] - l.xs[0]) / (8 * xh))));
    score.top.push(fitOf(l.xs, l.tops, dg).resid); score.foot.push(fitOf(l.xs, l.foots, dg).resid); score.mid.push(fitOf(l.xs, l.tops.map((t, i) => (t + l.foots[i]) / 2), dg).resid); }
  let edge = self.TUNE_TEDGE || "mid", best = Infinity;
  if (!self.TUNE_TEDGE && L.length) for (const k of ["top", "foot", "mid"]) { const m = median(score[k]); if (m < best) { best = m; edge = k; } }
  self.TEDGE_LOG = { edge, top: L.length ? +median(score.top).toFixed(2) : null, foot: L.length ? +median(score.foot).toFixed(2) : null, mid: L.length ? +median(score.mid).toFixed(2) : null, n: L.length };
  const step = Math.max(3, (xh / 2) | 0);
  for (const l of L) {
    const ys = edge === "top" ? l.tops : edge === "foot" ? l.foots : l.tops.map((t, i) => (t + l.foots[i]) / 2);
    const dg = Math.min(deg, Math.max(1, Math.floor((l.xs[l.xs.length - 1] - l.xs[0]) / (8 * xh))));
    const f = fitOf(l.xs, ys, dg); if (f.resid > 0.25 * xh) continue;
    const fb = fitOf(l.xs, l.foots, dg), pp = [], cc = [], bb = [];
    for (let x = l.xs[0]; x <= l.xs[l.xs.length - 1]; x += step) { pp.push(x); cc.push(f.f(x)); bb.push(fb.f(x)); }
    out.push({ p: pp, c: cc, base: fb.resid <= 0.2 * xh ? bb : null, txt: true });
  }
}
/* one text row is one line even where wide word spacing (justified text) cuts it into words: the words of a
   row are chained when they sit at the same height (within a third of a letter) with a gap of a few letters,
   never across a ruled upright. A row seen whole bends the page as one line; seen as scattered words each
   piece is levelled on its own and the row comes out in small steps (a wave). */
function chainText(pcs, vt, W, H, xh) {
  const maxGap = (self.TUNE_CHAINGAP || 5) * xh, tol = (self.TUNE_CHAINTOL || 0.35) * xh, minLen = 7 * xh;
  const P = pcs.map((c) => {
    const n = c.p.length, m = Math.min(n, Math.max(6, (1.5 * xh) | 0));
    const fl = polyfit(c.p.slice(0, m), c.c.slice(0, m), 0), fr = polyfit(c.p.slice(n - m), c.c.slice(n - m), 0);
    return { c, x0: c.p[0], x1: c.p[n - 1], y0: fl(c.p[0]), y1: fr(c.p[n - 1]), th: c.th };
  }).sort((a, b) => a.x0 - b.x0);
  const chains = [];
  const crossesUpright = (xa, xb, y) => { const yy = Math.round(y); if (yy < 0 || yy >= H) return false; for (let x = Math.max(0, xa | 0); x <= Math.min(W - 1, xb | 0); x++) if (vt[yy * W + x]) return true; return false; };
  for (const q of P) {
    let best = null, bd = Infinity;
    for (const ch of chains) {
      const l = ch[ch.length - 1], gap = q.x0 - l.x1;
      if (gap < 0 || gap > maxGap) continue;
      const dy = Math.abs(q.y0 - l.y1); if (dy > tol) continue;
      if (Math.max(q.th, l.th) > 1.6 * Math.min(q.th, l.th)) continue;          // another size of letters: another line
      if (crossesUpright(l.x1, q.x0, (q.y0 + l.y1) / 2)) continue;
      if (dy < bd) { bd = dy; best = ch; }
    }
    if (best) best.push(q); else chains.push([q]);
  }
  const out = [];
  for (const ch of chains) {
    if (ch[ch.length - 1].x1 - ch[0].x0 < minLen) continue;
    const p = [], c = [], t = [];
    for (const q of ch) { for (let i = 0; i < q.c.p.length; i++) { p.push(q.c.p[i]); c.push(q.c.c[i]); t.push(q.c.t[i]); } }
    out.push({ p, c, th: median(t), t });
  }
  return out;
}
/* short printed labels in one table row (월일 · 품목 · 단가 · 공급가액 ...): each is too short to be a
   guide, but together they are one line of text. Used only by the finishing pass, to line them up. */
function rowLines(blob, ink, rgb, W, H, xh, rulesH) {
  const at = (r, x) => { if (x < r.p[0] || x > r.p[r.p.length - 1]) return null; let k = 0; while (k < r.p.length - 2 && r.p[k + 1] < x) k++; const a = r.p[k], b = r.p[k + 1] ?? a, t = b > a ? (x - a) / (b - a) : 0; return r.c[k] * (1 - t) + (r.c[k + 1] ?? r.c[k]) * t; };
  const RGB = rgb.data, nch = rgb.channels(), P = [];
  for (const pc of curvesFromMask(blob, W, H, true, 1.2 * xh, 2.6 * xh)) {
    const n = pc.p.length, x0 = pc.p[0], x1 = pc.p[n - 1], xm = (x0 + x1) / 2;
    const c0 = median(pc.c);
    let up = null, dn = null;                                    // the table row it sits in
    for (const r of rulesH) {
      const a = at(r, x0), b = at(r, x1), m = at(r, xm); if (a == null || b == null || m == null) continue;
      if (m < c0 && (!up || m > up.m)) up = { r, m }; if (m > c0 && (!dn || m < dn.m)) dn = { r, m };
    }
    if (!up || !dn || dn.m - up.m > 3.5 * xh) continue;
    // where the letters are: first and last ink rows of the piece inside the row (the blob centre
    // depends on letter shapes, the letter box does not)
    const ya = Math.ceil(up.m + 0.15 * xh), yb = Math.floor(dn.m - 0.15 * xh), need = Math.max(2, (0.04 * (x1 - x0)) | 0);
    let top = -1, bot = -1;
    for (let y = ya; y <= yb; y++) { let k = 0; for (let x = x0 | 0; x <= x1; x++) if (ink[y * W + x]) k++; if (k >= need) { if (top < 0) top = y; bot = y; } }
    if (top < 0 || bot - top < 0.5 * xh) continue;
    const cm = (top + bot) / 2, f = { f: () => cm };
    let cs = 0, cn = 0;                                          // printed ink (dark, colourless), not pen
    for (let i = 0; i < n; i += 2) {
      const x = pc.p[i] | 0;
      for (let y = Math.max(0, (pc.c[i] - 0.5 * xh) | 0); y <= Math.min(H - 1, (pc.c[i] + 0.5 * xh) | 0); y++) {
        const o = (y * W + x) * nch, R0 = RGB[o], G0 = RGB[o + 1], B0 = RGB[o + 2];
        if (R0 + G0 + B0 < 420) { cs += Math.max(R0, G0, B0) - Math.min(R0, G0, B0); cn++; }
      }
    }
    if (cn < 10 || cs / cn > (self.TUNE_CHROMA || 55)) continue;
    P.push({ f: f.f, x0, x1, cm, th: bot - top, up: up.r, dn: dn.r });
  }
  P.sort((a, b) => a.x0 - b.x0);
  const chains = [];
  for (const q of P) {
    let best = null;
    for (const ch of chains) {
      const l = ch[ch.length - 1], d = Math.abs(q.cm - l.cm);
      if (l.up !== q.up || l.dn !== q.dn || q.x0 <= l.x1 || q.x0 - l.x1 > 12 * xh) continue;
      if (d < 0.35 * xh && q.th < 1.4 * l.th && q.th > 0.7 * l.th && (!best || d < best.d)) best = { ch, d };
    }
    if (best) best.ch.push(q); else chains.push([q]);
  }
  const out = [], step = Math.max(3, (xh / 2) | 0);
  for (const ch of chains) {
    if (ch.length < 2 || ch[ch.length - 1].x1 - ch[0].x0 < 6 * xh) continue;
    const T = median(ch.map((q) => q.cm));
    const keep = ch.filter((q) => Math.abs(q.cm - T) < 0.3 * xh); if (keep.length < 2) continue;
    // two guides through the upper and lower part of the letters: the whole label moves, not just its middle
    const hh = 0.35 * median(keep.map((q) => q.th)), p = [], c = [];
    for (const q of keep) for (let x = q.x0; x <= q.x1; x += step) { p.push(x); c.push(q.f(x)); }
    out.push({ p, c: c.map((v) => v - hh), T: T - hh, weak: true }, { p, c: c.map((v) => v + hh), T: T + hh, weak: true });
  }
  return out;
}
function wobble(curves) {
  const v = [];
  for (const { p, c } of curves) { if (p.length < 5) continue; const f = polyfit(p, c, 1); const r = c.map((y, i) => y - f(p[i])); v.push(percentile(r, 97) - percentile(r, 3)); }
  return v.length ? v : null;
}
function stageRow(d) {
  const row = {};
  for (const [key, name] of [["rulesH", "h"], ["rulesV", "v"], ["tlines", "t"]]) {
    const w = wobble(d[key]);
    row[name] = w ? { n: w.length, med: median(w), max: key === "tlines" ? percentile(w, 90) : Math.max(...w) } : null;
  }
  return row;
}

/* ------------------------------------------------------------ dewarp surface (B-spline + per-guide offsets) */
function bspl(x, n, L) {
  const seg = n - 3, u = clamp(x / L * seg, 0, seg - 1e-9), i = Math.floor(u), t = u - i;
  return [i, (1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6];
}
function cholSolve(A, b, N) {                          // in-place Cholesky, A dense row-major SPD (row offsets kept: the same sums)
  for (let j = 0; j < N; j++) {
    const oj = j * N;
    let s = A[oj + j]; for (let k = 0; k < j; k++) { const v = A[oj + k]; s -= v * v; }
    const d = Math.sqrt(Math.max(s, 1e-12)); A[oj + j] = d;
    for (let i = j + 1; i < N; i++) { const oi = i * N; let v = A[oi + j]; for (let k = 0; k < j; k++) v -= A[oi + k] * A[oj + k]; A[oi + j] = v / d; }
  }
  const y = new Float64Array(N);
  for (let i = 0; i < N; i++) { const oi = i * N; let v = b[i]; for (let k = 0; k < i; k++) v -= A[oi + k] * y[k]; y[i] = v / A[oi + i]; }
  for (let i = N - 1; i >= 0; i--) { let v = y[i]; for (let k = i + 1; k < N; k++) v -= A[k * N + i] * y[k]; y[i] = v / A[i * N + i]; }
  return y;
}
/* the same solve with the unknowns taken in another order (perm: new -> old) and the zeros before each row's first
   entry skipped (they stay zero: a Cholesky factor keeps its matrix's envelope). The 3D page model orders its surface
   grid point by point and its few unknowns that touch everything last: a band plus a short dense tail. */
function cholSolveEnv(A, b, N, perm) {
  const M = new Float64Array(N * N), first = new Int32Array(N);
  for (let i = 0; i < N; i++) { const oi = perm[i] * N, ni = i * N; let f = -1; for (let j = 0; j <= i; j++) { const v = A[oi + perm[j]]; M[ni + j] = v; if (f < 0 && v !== 0) f = j; } first[i] = f < 0 ? i : f; }
  for (let j = 0; j < N; j++) {
    const oj = j * N, fj = first[j];
    let s = M[oj + j]; for (let k = fj; k < j; k++) { const v = M[oj + k]; s -= v * v; }
    const d = Math.sqrt(Math.max(s, 1e-12)); M[oj + j] = d;
    for (let i = j + 1; i < N; i++) { const fi = first[i]; if (fi > j) continue; const oi = i * N; let v = M[oi + j]; for (let k = fi > fj ? fi : fj; k < j; k++) v -= M[oi + k] * M[oj + k]; M[oi + j] = v / d; }
  }
  const y = new Float64Array(N);
  for (let i = 0; i < N; i++) { const oi = i * N; let v = b[perm[i]]; for (let k = first[i]; k < i; k++) v -= M[oi + k] * y[k]; y[i] = v / M[oi + i]; }
  for (let i = N - 1; i >= 0; i--) { let v = y[i]; for (let k = i + 1; k < N; k++) if (first[k] <= i) v -= M[k * N + i] * y[k]; y[i] = v / M[i * N + i]; }
  const x = new Float64Array(N); for (let i = 0; i < N; i++) x[perm[i]] = y[i];
  return x;
}
function d2tD2(n) { const P = new Float64Array(n * n); for (let r = 0; r < n - 2; r++) { const v = [1, -2, 1]; for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) P[(r + a) * n + (r + c)] += v[a] * v[c]; } return P; }
/* the shared slant of the across-lines of a flat page (px per px), weighted by length with outliers let go.
   Null when there is too little to go by, the lines do not agree, or there is nothing worth correcting. */
function flatSlant(d, W, H) {
  const G = d.rulesH.map((g) => [g, self.TUNE_RULEW ?? 3]).concat(d.tlines.map((g) => [g, 1])).filter(([g]) => g.p.length >= 10 && g.p[g.p.length - 1] - g.p[0] >= 0.15 * W);
  if (G.length < 3) return null;
  // a ruled line is drawn straight by the printer; a text line's middle wobbles with the letters: rules count triple
  const S = G.map(([g, k]) => { const f = polyfit(g.p, g.c, 1), x0 = g.p[0], x1 = g.p[g.p.length - 1]; return { s: (f(x1) - f(x0)) / (x1 - x0), w: k * (x1 - x0) }; });
  let a = 0, wt = S.map((q) => q.w);
  for (let it = 0; it < 6; it++) {
    let sw = 0, ss = 0; S.forEach((q, i) => { sw += wt[i]; ss += wt[i] * q.s; }); a = ss / sw;
    const r = S.map((q) => Math.abs(q.s - a)), sc = 1.4826 * median(r) + 1e-4;
    wt = S.map((q, i) => q.w / (1 + (r[i] / (2 * sc)) ** 2));
  }
  const tot = S.reduce((t, q) => t + q.w, 0), agree = S.reduce((t, q) => t + (Math.sign(q.s) === Math.sign(a) ? q.w : 0), 0) / tot;
  const most = Math.abs(a) * W / 2, SM = self.TUNE_SLANTMAX ?? 3, cap = SM ? Math.tan(SM * Math.PI / 180) * W / 2 : 0.006 * Math.max(W, H);   // a print up to 3° crooked on its sheet
  if (agree < 0.7 || most < 1.5 || most > cap) return null;
  // the upright lines: a print turned on the sheet leans them the other way (a turn); ruled uprights that stand
  // straight say the print is only sheared. No uprights to go by: a turn, the usual reason a print sits crooked.
  let av = SM ? -a : 0;
  if (SM) {
    const V = d.rulesV.filter((g) => g.p.length >= 10 && g.p[g.p.length - 1] - g.p[0] >= 0.15 * H).map((g) => { const f = polyfit(g.p, g.c, 1), y0 = g.p[0], y1 = g.p[g.p.length - 1]; return (f(y1) - f(y0)) / (y1 - y0); });
    if (V.length >= 2) { const m = median(V); av = Math.abs(m + a) < 0.5 * Math.abs(a) ? m : (Math.abs(m) < 0.5 * Math.abs(a) ? 0 : -a); }
  }
  return { a: +a.toFixed(5), av: +av.toFixed(5), agree: +agree.toFixed(2), most: +most.toFixed(2) };
}
/* a page lying flat (on a table or the floor) bends only gently: the lens bows its lines a little and the
   sheet may sag - a smooth low-order surface (a cubic across the page) covers that. The free surface (a grid
   of patches a few letters wide) is for curled corners and bent sheets; on a flat page it follows the small
   wobble of letter heights and puts waves into the lines. Which one a page needs is decided by lines the fit
   did not see: the lines are split in two halves (every other line); a surface fitted to one half must
   straighten the other. The smooth surface is used unless the free one does clearly better. */
function polyBasis(u, v, horizontal) {          // cubic terms that bend a line; a term in the height alone only moves lines apart
  return horizontal ? [u, u * u, u * u * u, u * v, u * u * v, u * v * v] : [v, v * v, v * v * v, u * v, u * v * v, u * u * v];
}
function fitPoly(guides, horizontal, xh, W, H, px = 1) {
  if (guides.length < (horizontal ? 3 : 2)) return null;
  const NB = 6, K = guides.length, N = NB + K, rows = [];
  guides.forEach((g, k) => {
    const n = g.p.length, m = Math.min(n, 60);
    for (let j = 0; j < m; j++) {
      const i = m === 1 ? 0 : Math.floor(j * (n - 1) / (m - 1)), x = horizontal ? g.p[i] : g.c[i], y = horizontal ? g.c[i] : g.p[i];
      rows.push({ b: polyBasis(2 * x / W - 1, 2 * y / H - 1, horizontal), k, c: g.c[i], bw: g.txt ? 1 : (self.TUNE_RULEW_SURF ?? 3) });
    }
  });
  let w = new Float64Array(rows.length).fill(1), sol = null;
  for (let it = 0; it < 5; it++) {
    const A = new Float64Array(N * N), rhs = new Float64Array(N);
    rows.forEach((r, ri) => {
      const w2 = w[ri] * w[ri] * r.bw, idx = [0, 1, 2, 3, 4, 5, NB + r.k], val = [...r.b, 1];
      for (let a = 0; a < 7; a++) { rhs[idx[a]] += w2 * val[a] * r.c; for (let c = 0; c < 7; c++) A[idx[a] * N + idx[c]] += w2 * val[a] * val[c]; }
    });
    for (let i = 0; i < NB; i++) A[i * N + i] += 1e-3 * rows.length;
    sol = cholSolve(A, rhs, N);
    const res = rows.map((r) => { let v = sol[NB + r.k]; for (let a = 0; a < NB; a++) v += sol[a] * r.b[a]; return r.c - v; });
    const sg = 1.4826 * median(res.map(Math.abs)) + 0.3 * px;
    w = Float64Array.from(res, (v) => 1 / Math.sqrt(1 + (v / (2.5 * sg)) ** 2));
  }
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (const g of guides) for (let i = 0; i < g.p.length; i++) { const x = horizontal ? g.p[i] : g.c[i], y = horizontal ? g.c[i] : g.p[i]; xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); }
  return { coef: sol.slice(0, NB), horizontal, xmin, xmax, ymin, ymax };
}
function polyField(m, W, H) {
  // the surface is trusted where the lines are; beyond them it is held at its edge value (a cubic must not
  // run away into the margins) and faded to nothing at the photo border, like the free surface
  const F = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { const v = 2 * clamp(y, m.ymin, m.ymax) / H - 1; for (let x = 0; x < W; x++) { const b = polyBasis(2 * clamp(x, m.xmin, m.xmax) / W - 1, v, m.horizontal); let s = 0; for (let a = 0; a < 6; a++) s += m.coef[a] * b[a]; F[y * W + x] = s; } }
  // what the surface does the same all along a line is not asked for by any line (each line is only made
  // straight, wherever it sits): that part would only move lines up or down and stretch the page - taken out
  if (m.horizontal) { const x0 = Math.max(0, m.xmin | 0), x1 = Math.min(W - 1, Math.ceil(m.xmax)); for (let y = 0; y < H; y++) { const o = y * W; let a = 0, n = 0; for (let x = x0; x <= x1; x += 2) { a += F[o + x]; n++; } a /= Math.max(1, n); for (let x = 0; x < W; x++) F[o + x] -= a; } }
  else { const y0 = Math.max(0, m.ymin | 0), y1 = Math.min(H - 1, Math.ceil(m.ymax)), g = new Float64Array(W); let n = 0; for (let y = y0; y <= y1; y += 2) { const o = y * W; for (let x = 0; x < W; x++) g[x] += F[o + x]; n++; } for (let y = 0; y < H; y++) { const o = y * W; for (let x = 0; x < W; x++) F[o + x] -= g[x] / Math.max(1, n); } }
  const ty = new Float32Array(H), tx = new Float32Array(W);
  for (let y = 0; y < H; y++) ty[y] = y < m.ymin ? clamp(y / Math.max(1, m.ymin), 0, 1) : y > m.ymax ? clamp((H - 1 - y) / Math.max(1, H - 1 - m.ymax), 0, 1) : 1;
  for (let x = 0; x < W; x++) tx[x] = x < m.xmin ? clamp(x / Math.max(1, m.xmin), 0, 1) : x > m.xmax ? clamp((W - 1 - x) / Math.max(1, W - 1 - m.xmax), 0, 1) : 1;
  for (let y = 0; y < H; y++) { const o = y * W, a = ty[y]; for (let x = 0; x < W; x++) F[o + x] *= a * tx[x]; }
  return F;
}
function surfaceStiffness(guides, xh, W, H) {
  const G = guides.filter((g) => g.p.length >= 10).slice().sort((a, b) => median(a.c) - median(b.c));
  if (G.length < 8) return { mode: "free", why: "few" };
  const folds = [G.filter((g, i) => i % 2 === 0), G.filter((g, i) => i % 2 === 1)];
  const heldOut = (predict) => { let tot = 0, n = 0;
    for (const g of predict.lines) { const r = []; for (let i = 0; i < g.p.length; i += 2) r.push(g.c[i] - predict.at(g.p[i], g.c[i])); const md = median(r); for (const v of r) { tot += Math.min(Math.abs(v - md), xh); n++; } }
    return [tot, n]; };
  const err = {};
  for (const mode of ["flat", "smooth", "free"]) {
    let tot = 0, n = 0;
    for (let f = 0; f < 2; f++) {
      let at;
      if (mode === "flat") {                                  // no bending at all: one shared slant (a card, a flat sheet)
        const sl = folds[f].map((g) => { const q = polyfit(g.p, g.c, 1); return (q(g.p[g.p.length - 1]) - q(g.p[0])) / Math.max(1, g.p[g.p.length - 1] - g.p[0]); });
        const k = median(sl); at = (x) => k * (x - W / 2);
      } else if (mode === "smooth") { const m = fitPoly(folds[f], true, xh, W, H); if (!m) { tot = Infinity; break; } at = (x, y) => { const b = polyBasis(2 * x / W - 1, 2 * y / H - 1, true); let s = 0; for (let a = 0; a < 6; a++) s += m.coef[a] * b[a]; return s; }; }
      else { self.SURF_ONLYMODEL = true; let m = null; try { m = fitSurface(folds[f], true, xh, W, H); } finally { self.SURF_ONLYMODEL = false; } if (!m) { tot = Infinity; break; }
        at = (x, y) => { const bx = bspl(clamp(x, 0, W - 1), m.nx, W), by = bspl(clamp(y, 0, H - 1), m.ny, H); let v = 0; for (let a = 0; a < 4; a++) for (let c = 0; c < 4; c++) v += m.sol[(by[0] + a) * m.nx + bx[0] + c] * by[1 + a] * bx[1 + c]; return v; }; }
      const [t, k] = heldOut({ lines: folds[1 - f], at }); tot += t; n += k;
    }
    err[mode] = n ? tot / n : Infinity;
  }
  // the stiffest model that a bendier one does not clearly beat on the lines it did not see: a card or a sheet
  // lying flat gets no bending at all (curved security lines, logos and letter wobble do not bend it)
  const tol = self.SURF_TOL || 1.15, beats = (x, y) => err[x] < err[y] / tol - 0.05;
  let mode = self.TUNE_NOFLATMODE ? "smooth" : "flat";
  if (mode === "flat" ? err.smooth < err.flat / (self.SURF_TOLFLAT || 1.05) - 0.02 : beats("smooth", mode)) mode = "smooth";
  if (beats("free", mode)) mode = "free";
  return { mode, flat: +err.flat.toFixed(2), smooth: +err.smooth.toFixed(2), free: +err.free.toFixed(2) };
}
function fitSurface(guides, horizontal, xh, W, H, px = 1) {   // px: this copy's size over the full page's (the noise floor is in full-size px)
  if (guides.length < (horizontal ? 3 : 2)) return null;
  // a printed rule is drawn straight to the last pixel; a text line only on the whole: rules count more
  const X = [], Y = [], KK = [], B = [], BW = [], RW = self.TUNE_RULEW_SURF ?? 3;
  guides.forEach((g, k) => {
    const n = g.p.length, m = Math.min(n, 80);
    for (let j = 0; j < m; j++) {
      const idx = m === 1 ? 0 : Math.floor(j * (n - 1) / (m - 1));
      const p = g.p[idx], c = g.c[idx];
      X.push(horizontal ? p : c); Y.push(horizontal ? c : p); KK.push(k); B.push(c); BW.push(g.txt ? 1 : RW);
    }
  });
  const K = guides.length, ks = 4, nmin = 6, nx = Math.trunc(clamp(W / (ks * xh), nmin, 18)), ny = Math.trunc(clamp(H / (ks * xh), nmin, 22));
  const NS = nx * ny, N = NS + K, R = B.length;
  const rowsIdx = new Int32Array(R * 17), rowsVal = new Float64Array(R * 17);
  for (let r = 0; r < R; r++) {
    const bx = bspl(X[r], nx, W), by = bspl(Y[r], ny, H); let q = 0;
    for (let a = 0; a < 4; a++) for (let c = 0; c < 4; c++) { rowsIdx[r * 17 + q] = (by[0] + a) * nx + (bx[0] + c); rowsVal[r * 17 + q] = by[1 + a] * bx[1 + c]; q++; }
    rowsIdx[r * 17 + 16] = NS + KK[r]; rowsVal[r * 17 + 16] = 1;
  }
  const lam = (self.TUNE_LAM || 0.2) * Math.sqrt(R / NS), l2 = lam * lam;
  const RtR = new Float64Array(N * N), Px = d2tD2(nx), Py = d2tD2(ny);
  for (let j = 0; j < ny; j++) for (let a = 0; a < nx; a++) for (let c = 0; c < nx; c++) RtR[(j * nx + a) * N + (j * nx + c)] += l2 * Px[a * nx + c];
  for (let a = 0; a < ny; a++) for (let c = 0; c < ny; c++) { const v = l2 * Py[a * ny + c]; if (v) for (let i = 0; i < nx; i++) RtR[(a * nx + i) * N + (c * nx + i)] += v; }
  for (let i = 0; i < NS; i++) RtR[i * N + i] += 0.0004;
  let w = new Float64Array(R).fill(1), sol = null;
  for (let it = 0; it < 5; it++) {
    const A = Float64Array.from(RtR), rhs = new Float64Array(N);
    for (let r = 0; r < R; r++) {
      const w2 = w[r] * w[r] * BW[r], o = r * 17;
      for (let a = 0; a < 17; a++) {
        const ia = rowsIdx[o + a], va = rowsVal[o + a] * w2; rhs[ia] += va * B[r];
        for (let c = 0; c < 17; c++) A[ia * N + rowsIdx[o + c]] += va * rowsVal[o + c];
      }
    }
    sol = cholSolve(A, rhs, N);
    const res = new Float64Array(R);
    for (let r = 0; r < R; r++) { let v = 0; for (let a = 0; a < 17; a++) v += rowsVal[r * 17 + a] * sol[rowsIdx[r * 17 + a]]; res[r] = B[r] - v; }
    const sg = 1.4826 * median(Array.from(res, Math.abs)) + 0.3 * px;
    w = Float64Array.from(res, (v) => 1 / Math.sqrt(1 + (v / (2.5 * sg)) ** 2));
  }
  if (self.SURF_ONLYMODEL) return { sol, nx, ny, W, H, K };
  let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
  for (let r = 0; r < R; r++) { xmin = Math.min(xmin, X[r]); xmax = Math.max(xmax, X[r]); ymin = Math.min(ymin, Y[r]); ymax = Math.max(ymax, Y[r]); }
  const Gm = new Float64Array(ny * W);
  for (let x = 0; x < W; x++) {
    const bx = bspl(clamp(x, xmin, xmax), nx, W);
    for (let j = 0; j < ny; j++) { let v = 0; for (let c = 0; c < 4; c++) v += sol[j * nx + bx[0] + c] * bx[1 + c]; Gm[j * W + x] = v; }
  }
  const F = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const by = bspl(clamp(y, ymin, ymax), ny, H), o = y * W;
    const g0 = (by[0]) * W, g1 = g0 + W, g2 = g1 + W, g3 = g2 + W;
    for (let x = 0; x < W; x++) F[o + x] = by[1] * Gm[g0 + x] + by[2] * Gm[g1 + x] + by[3] * Gm[g2 + x] + by[4] * Gm[g3 + x];
  }
  const smp = []; for (let i = 0; i < F.length; i += 97) smp.push(F[i]);
  const md = median(smp); for (let i = 0; i < F.length; i++) F[i] -= md;
  // beyond the guides, fade the correction to zero at the photo border: margin content is never pulled out of frame
  if (!self.TUNE_NOTAPER) {
    const ty = new Float32Array(H), tx = new Float32Array(W);
    for (let y = 0; y < H; y++) ty[y] = y < ymin ? clamp(y / Math.max(1, ymin), 0, 1) : y > ymax ? clamp((H - 1 - y) / Math.max(1, H - 1 - ymax), 0, 1) : 1;
    for (let x = 0; x < W; x++) tx[x] = x < xmin ? clamp(x / Math.max(1, xmin), 0, 1) : x > xmax ? clamp((W - 1 - x) / Math.max(1, W - 1 - xmax), 0, 1) : 1;
    for (let y = 0; y < H; y++) { const o = y * W, a = ty[y]; for (let x = 0; x < W; x++) F[o + x] *= a * tx[x]; }
  }
  return F;
}

/* finishing pass: the smooth surface cannot bend fast enough for a sharply curled corner or a last
   line right at a bent paper edge, so each remaining line is straightened exactly where it is and the
   correction is interpolated between neighbouring lines (faded out beyond the first and last line) */
// text lines enter the finishing pass by their foot, and give way to a ruled line close by
const finishText = (tl) => self.TUNE_MIDTEXT ? tl : tl.filter((g) => g.base).map((g) => ({ p: g.p, c: g.base, weak: "foot" }));
function localField(guides, horizontal, xh, W, H) {
  const LT = self.LF_T, lt0 = performance.now(); let ltp = lt0; const lap = (k) => { if (!LT) return; const n = performance.now(); LT[k] = Math.round((LT[k] || 0) + n - ltp); ltp = n; };
  const L = horizontal ? W : H, M = horizontal ? H : W, step = 4, NC = Math.ceil(L / step) + 1;
  const taper = (self.TUNE_TAPER ?? 5) * xh, ext = 1.0 * xh, fadeLen = 1.5 * xh, maxR = (self.TUNE_LMAX || 0.6) * xh, G = [];
  for (const g of guides) {
    if (g.p.length < 5) continue;
    const T = g.T ?? median(g.c), res = g.c.map((v) => v - T);
    if (Math.max(...res.map(Math.abs)) > maxR) continue;        // not a clean line: leave it to the surface
    const arr = new Float32Array(NC).fill(NaN), wt = new Float32Array(NC).fill(1), p0 = g.p[0], p1 = g.p[g.p.length - 1];
    let k = 0;
    for (let j = 0; j < NC; j++) {
      const x = j * step, out = Math.max(p0 - x, x - p1, 0);
      if (taper > 0) { if (out >= taper) continue; wt[j] = 1 - out / taper; }   // past its end a line hands over to its neighbours gradually
      else if (x < p0 - ext || x > p1 + ext) continue;
      const xc = clamp(x, p0, p1); while (k < g.p.length - 2 && g.p[k + 1] < xc) k++;
      const a = g.p[k], b = g.p[k + 1], t = b > a ? clamp((xc - a) / (b - a), 0, 1) : 0;
      arr[j] = res[k] * (1 - t) + res[k + 1] * t;
    }
    G.push({ T, arr, wt, weak: g.weak ? (g.weak === "foot" ? (self.TUNE_FOOTD || 1.0) : 0.6) : 0 });
  }
  if (!G.length) return null;
  G.sort((a, b) => a.T - b.T);
  const col = new Float32Array(NC * M), split = horizontal ? (self.TUNE_SPLIT ?? 1.5) : 0, colR = split ? new Float32Array(NC * M) : null;
  const fill = (pts, arr, o) => {
    let k = 0;
    for (let y = 0; y < M; y++) {
      let v;
      if (y <= pts[0][0]) v = pts[0][1] * Math.max(0, 1 - (pts[0][0] - y) / fadeLen);
      else if (y >= pts[pts.length - 1][0]) { const l = pts[pts.length - 1]; v = l[1] * Math.max(0, 1 - (y - l[0]) / fadeLen); }
      else { while (pts[k + 1][0] < y) k++; const a = pts[k], b = pts[k + 1], t = (y - a[0]) / (b[0] - a[0]); v = a[1] * (1 - t) + b[1] * t; }
      arr[o + y] = v;
    }
  };
  for (let j = 0; j < NC; j++) {
    let pts = [];
    for (const g of G) if (!Number.isNaN(g.arr[j])) pts.push([g.T, g.arr[j], g.weak, g.wt[j]]);
    if (taper > 0 && pts.some((q) => q[3] < 1)) {               // a fading line: its pull blends into what its neighbours say there
      const full = pts.filter((q) => q[3] >= 1), at = (y) => {
        if (!full.length) return 0;
        if (y <= full[0][0]) return full[0][1] * Math.max(0, 1 - (full[0][0] - y) / fadeLen);
        const l = full[full.length - 1]; if (y >= l[0]) return l[1] * Math.max(0, 1 - (y - l[0]) / fadeLen);
        let i = 0; while (full[i + 1][0] < y) i++; const a = full[i], b = full[i + 1], t = (y - a[0]) / (b[0] - a[0]); return a[1] * (1 - t) + b[1] * t;
      };
      pts = pts.map((q) => q[3] >= 1 ? q : [q[0], q[3] * q[1] + (1 - q[3]) * at(q[0]), q[2], q[3]]);
    }
    // a row-label guide never moves a ruled line or a full text line: near one of those it is dropped
    pts = pts.filter((q) => !q[2] || !pts.some((o) => !o[2] && Math.abs(o[0] - q[0]) < q[2] * xh));
    const mg = [];                                               // lines closer than half a letter: one line
    for (const q of pts) { const l = mg[mg.length - 1]; if (l && q[0] - l[0] < 0.5 * xh) { l[0] = (l[0] * l[2] + q[0]) / (l[2] + 1); l[1] = (l[1] * l[2] + q[1]) / (l[2] + 1); l[2]++; if (!q[2]) l[3] = 0; } else mg.push([q[0], q[1], 1, q[2] ? 1 : 0]); }
    pts = mg; if (!pts.length) continue;
    if (split) {                                                  // the ruled lines on their own (kept sharp)
      const rp = []; for (const g of G) if (!g.weak && !Number.isNaN(g.arr[j]) && g.wt[j] >= 1) rp.push([g.T, g.arr[j]]);
      if (rp.length) fill(rp, colR, j * M);
    }
    // a text line's own reading can be thrown by a stretch of small raised or lowered letters (subscripts,
    // a smaller font): paper bends the same way under neighbouring lines, so each text line takes the
    // median of itself and up to two lines on either side (within a few lines' distance). Ruled lines keep their own.
    if (!self.TUNE_NOMED && pts.length >= 3) {
      const v0 = pts.map((q) => q[1]);
      for (let i = 0; i < pts.length; i++) {
        if (pts[i][3] === 0) continue;
        const near = [];
        for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k++) if (Math.abs(pts[k][0] - pts[i][0]) < 8 * xh) near.push(v0[k]);
        if (near.length >= 3) pts[i][1] = median(near);
      }
    }
    fill(pts, col, j * M);
  }
  lap('cols');
  if (split) {
    // letters are rigid: what the text lines add on top of the ruled lines is smoothed along the line (over a
    // letter or two), so a text line that ends or splits mid-row cannot bend the letter it ends on; ruled
    // lines keep their sharp bends (a notebook's lines at the spine)
    const sg = split * xh / step, r = Math.ceil(2.5 * sg), wk = []; let ws = 0;
    for (let i = -r; i <= r; i++) { const w = Math.exp(-0.5 * (i / sg) ** 2); wk.push(w); ws += w; }
    const T = new Float32Array(NC * M); for (let i = 0; i < T.length; i++) T[i] = col[i] - colR[i];
    if (self.LF_JSSPLIT) for (let j = 0; j < NC; j++) for (let y = 0; y < M; y++) {
      let a = 0, wsum = 0; for (let i = -r; i <= r; i++) { const jj = j + i; if (jj < 0 || jj >= NC) continue; a += wk[i + r] * T[jj * M + y]; wsum += wk[i + r]; }
      col[j * M + y] = colR[j * M + y] + a / wsum;
    }
    else {                                                        // the same weighted sum by OpenCV (zeros outside, each column over its own weights)
      const tm = f32Mat(T, NC, M), o = new CV.Mat(), kx = CV.matFromArray(1, 1, CV.CV_32F, [1]), ky = CV.matFromArray(2 * r + 1, 1, CV.CV_32F, wk);
      CV.sepFilter2D(tm, o, CV.CV_32F, kx, ky, new CV.Point(-1, -1), 0, CV.BORDER_CONSTANT); const O = o.data32F;
      for (let j = 0; j < NC; j++) { let wsum = 0; for (let i = -r; i <= r; i++) { const jj = j + i; if (jj >= 0 && jj < NC) wsum += wk[i + r]; }
        for (let y = 0, o2 = j * M; y < M; y++) col[o2 + y] = colR[o2 + y] + O[o2 + y] / wsum; }
      del(tm, o, kx, ky);
    }
  }
  lap('split');
  const al = self.TUNE_LFALONG ?? 0;                     // along the line: a letter is rigid, the shift may not change inside one
  let out;
  if (self.LF_JSF || al > 0) {
    const F = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const pp = horizontal ? x : y, m = horizontal ? y : x, u = pp / step, j = Math.min(NC - 2, u | 0), t = u - j;
      F[y * W + x] = col[j * M + m] * (1 - t) + col[(j + 1) * M + m] * t;
    }
    lap('F');
    out = al > 0 ? blurXY(F, W, H, (horizontal ? al : 0.15) * xh, (horizontal ? 0.15 : al) * xh) : blurF(F, W, H, Math.max(1, 0.15 * xh));
  } else {
    // the same field by OpenCV: the columns stretched along the line (every page px between two columns 4 px apart:
    // weights of a quarter, exact in OpenCV's fixed-point steps), then the same blur
    const cm = f32Mat(col, NC, M), src = horizontal ? new CV.Mat() : cm; if (horizontal) CV.transpose(cm, src);
    const Mt = CV.matFromArray(2, 3, CV.CV_64F, horizontal ? [1 / step, 0, 0, 0, 1, 0] : [1, 0, 0, 0, 1 / step, 0]), F = new CV.Mat();
    CV.warpAffine(src, F, Mt, new CV.Size(W, H), CV.INTER_LINEAR | CV.WARP_INVERSE_MAP, CV.BORDER_REPLICATE, new CV.Scalar());
    lap('F');
    const sg = Math.max(1, 0.15 * xh), B = new CV.Mat(); CV.GaussianBlur(F, B, new CV.Size(0, 0), sg); out = Float32Array.from(B.data32F);
    del(Mt, F, B, cm); if (src !== cm) src.delete();
  }
  lap('blur');
  if (self.LF_STATS) {                                      // how much the shift changes across one letter width (debug)
    const k = Math.max(1, Math.round(xh)), d = []; for (let y = 0; y < H; y += 3) for (let x = 0; x + k < W; x += 3) { const i = y * W + x; d.push(Math.abs(horizontal ? out[i + k] - out[i] : (y + k < H ? out[i + k * W] - out[i] : 0))); }
    d.sort((u, v) => u - v); self.LF_STATS.push({ hor: horizontal, xh, p99: +d[Math.floor(0.99 * d.length)].toFixed(2), p999: +d[Math.floor(0.999 * d.length)].toFixed(2), max: +d[d.length - 1].toFixed(2) });
  }
  return out;
}
function blurXY(arr, W, H, sx, sy) { const m = f32Mat(arr, H, W), o = new CV.Mat(); CV.GaussianBlur(m, o, new CV.Size(0, 0), Math.max(0.5, sx), Math.max(0.5, sy)); const r = Float32Array.from(o.data32F); del(m, o); return r; }

/* ------------------------------------------------------------ 4/5. background + tone */
function background(ch, xh) {                          // ch: CV_8U single channel
  const f = Math.min(1, Math.max(0.12, 4 / Math.max(4, xh * 0.5)));
  const sm = new CV.Mat(); CV.resize(ch, sm, new CV.Size(0, 0), f, f, CV.INTER_AREA);
  const k = (Math.max(5, 1.6 * xh * f) | 0) | 1;
  const se = CV.getStructuringElement(CV.MORPH_ELLIPSE, new CV.Size(k, k));
  CV.morphologyEx(sm, sm, CV.MORPH_CLOSE, se); se.delete();
  CV.medianBlur(sm, sm, k);
  const fl = new CV.Mat(); sm.convertTo(fl, CV.CV_32F); CV.GaussianBlur(fl, fl, new CV.Size(0, 0), k / 2);
  const out = new CV.Mat(); CV.resize(fl, out, new CV.Size(ch.cols, ch.rows), 0, 0, CV.INTER_CUBIC);
  const a = Float32Array.from(out.data32F); del(sm, fl, out); return a;
}
/* 컬러본: every colour kept as printed; only the light is divided out, and the light is measured on bare
   paper alone (the 컬러본 divides each spot by its own surroundings, which bleaches big colour fills).
   Returns RGBA bytes, or null on failure. */
/* 편 그림(색 입히기 전)을 JPEG으로 따로 둠: 결과 화면 [그림]이 사진을 다시 열어 펴지 않고 이것에 그림 색만 입힘. 문서 경로와 3차원 펴기 경로가
   모두 trueColor로 끝나므로 거기서 한 번 (화소를 캔버스에 옮기는 것까지만 여기서, 압축은 색 처리와 나란히). 엔진의 문서 스캔 작업만 켬 (RSX.keep) */
const RSX = { keep: false, flatP: null };
function flatJpeg(cur) {
  try {
    const a4 = new CV.Mat(); CV.cvtColor(cur, a4, CV.COLOR_RGB2RGBA);
    const oc = new OffscreenCanvas(a4.cols, a4.rows); oc.getContext("2d").putImageData(new ImageData(typeof SharedArrayBuffer !== "undefined" && a4.data.buffer instanceof SharedArrayBuffer ? new Uint8ClampedArray(a4.data) : new Uint8ClampedArray(a4.data.buffer, a4.data.byteOffset, a4.data.length), a4.cols, a4.rows), 0, 0); a4.delete();
    return oc.convertToBlob({ type: "image/jpeg", quality: 0.92 }).catch(() => null);
  } catch (e) { return null; }
}
async function picFromFlat(blob) {                        // 편 그림 → 그림 색: { W, H, rgba, bw8 }
  const bm = await createImageBitmap(blob), oc = new OffscreenCanvas(bm.width, bm.height); oc.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0); bm.close();
  const rgba = CV.imread(oc), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); oc.width = oc.height = 1;
  const W = rgb.cols, H = rgb.rows, out = photoFinish(rgb, self.COVER_FIN || "fit"); rgb.delete();
  return { W, H, rgba: out.rgba, bw8: out.bw8 };
}
function trueColor(cur, xh, black) {
  if (RSX.keep && !RSX.flatP && typeof OffscreenCanvas !== "undefined") RSX.flatP = flatJpeg(cur);
  let tcT = performance.now(); const TCL = (k) => { const n2 = performance.now(); (self.TC_T = self.TC_T || {})[k] = ((self.TC_T || {})[k] || 0) + n2 - tcT; tcT = n2; };
  const W = cur.cols, H = cur.rows, N = W * H, f = Math.min(1, 512 / Math.max(W, H));
  const mats = [];
  try {
    const sm = new CV.Mat(); mats.push(sm); CV.resize(cur, sm, new CV.Size(0, 0), f, f, CV.INTER_AREA);
    const w = sm.cols, h = sm.rows, n = w * h, S = sm.data;
    const g = new CV.Mat(); mats.push(g); CV.cvtColor(sm, g, CV.COLOR_RGB2GRAY);
    const g3 = new CV.Mat(); mats.push(g3); let se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(3, 3)); CV.erode(g, g3, se); se.delete();   // thin lines are not paper
    // bright envelope at ~1/12 page: where the paper would be under this light
    const kb = (Math.max(9, Math.max(w, h) / 12) | 0) | 1, env = new CV.Mat(); mats.push(env);
    se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(kb, kb)); CV.dilate(g3, env, se); se.delete();
    CV.blur(env, env, new CV.Size(kb, kb));
    const G = g3.data, E = env.data, M = new Float32Array(n); let cnt = 0;
    // overall tint of the light (warm lamp, blue shade): paper is judged colourless after taking it out
    const tint = [0, 0, 0]; let tn = 0;
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      const r = S[j], gg = S[j + 1], b = S[j + 2], mx = Math.max(r, gg, b);
      if (G[i] >= 0.9 * E[i] && G[i] > 40 && mx - Math.min(r, gg, b) <= 0.3 * mx + 10) { tint[0] += r; tint[1] += gg; tint[2] += b; tn++; }
    }
    const tm = tn ? Math.max(...tint) : 1, ti = tint.map((v) => (tn && v > 0 ? tm / v : 1));
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      const r = S[j] * ti[0], gg = S[j + 1] * ti[1], b = S[j + 2] * ti[2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      if (G[i] >= 0.9 * E[i] && G[i] > 40 && mx - mn <= 0.1 * mx + 10) { M[i] = 1; cnt++; }
    }
    if (cnt >= 0.02 * n) {
      // a light grey fill can pass as paper next to brighter fills; drop candidates clearly darker than the
      // paper around them (measured coarsely, so a small patch cannot vouch for itself)
      const gm = new Float32Array(n); for (let i = 0; i < n; i++) gm[i] = M[i] * G[i];
      const sgc = Math.max(w, h) / 16, a1 = blurWide(gm, w, h, sgc), b1 = blurWide(M, w, h, sgc);
      for (let i = 0; i < n; i++) if (M[i] && b1[i] > 1e-4 && G[i] < 0.9 * a1[i] / b1[i]) { M[i] = 0; cnt--; }
      // shadows: paper that darkens gradually is still paper. Grow from the sure paper into colourless
      // neighbours whose brightness changes only a little per step; a printed grey area or a picture
      // starts with a sharp edge and is not entered.
      if (!self.TUNE_NOGROW) {
        const Q = new Int32Array(n); let qh = 0, qt = 0;
        for (let i = 0; i < n; i++) if (M[i]) Q[qt++] = i;
        const ok = (i) => { const j = 3 * i, r = S[j] * ti[0], gg = S[j + 1] * ti[1], b = S[j + 2] * ti[2], mx = Math.max(r, gg, b); return G[i] > 40 && mx - Math.min(r, gg, b) <= 0.1 * mx + 10; };
        while (qh < qt) {                                // (the four neighbours: left, right, up, down)
          const i = Q[qh++], x = i % w, gi = G[i], tol = Math.max(2, 0.025 * gi);
          let j = i - 1; if (x > 0 && !M[j] && Math.abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
          j = i + 1; if (x < w - 1 && !M[j] && Math.abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
          j = i - w; if (j >= 0 && !M[j] && Math.abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
          j = i + w; if (j < n && !M[j] && Math.abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
        }
      }
    }
    TCL('mask');
    const L = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    if (cnt < 0.02 * n) {                              // hardly any bare paper: fall back to the envelope
      for (let i = 0; i < n; i++) L[0][i] = L[1][i] = L[2][i] = Math.max(E[i], 1);
    } else {
      // normalised convolution, coarse to fine: each finer scale takes over only where it sees enough paper
      const big = Math.max(w, h), sg = [big / 4, big / 16, big / 60], need = [0, 0.25, 0.3];
      const ms = M.map((v, i) => v * S[3 * i]), msg = M.map((v, i) => v * S[3 * i + 1]), msb = M.map((v, i) => v * S[3 * i + 2]), MC = [ms, msg, msb];
      for (let s = 0; s < 3; s++) {
        const d = blurWide(M, w, h, sg[s]), q = MC.map((a) => blurWide(a, w, h, sg[s]));
        for (let i = 0; i < n; i++) {
          if (d[i] < 1e-6) { if (!s) L[0][i] = L[1][i] = L[2][i] = Math.max(E[i], 1); continue; }
          const t = s ? clamp((d[i] - need[s]) / need[s], 0, 1) : 1, k = t * t * (3 - 2 * t);
          for (let c = 0; c < 3; c++) L[c][i] += k * (Math.max(q[c][i] / d[i], 1) - L[c][i]);
        }
      }
    }
    TCL('light');
    if (gpuGL() && Math.max(W, H) <= GPU.max && !self.CV_JSTC && !self.TC_ONEPASS) {   // (test switch) the full-size part on the graphics chip
      const lo = self.TC_LO ?? 0.04, hi = self.TC_HI ?? 0.96;
      try { const o = gpuTrue(cur, GPU.cur && GPU.cur.m === cur ? GPU.cur.tex : null, L, w, h, 0.2, lo, 255 / (hi - lo), inkTable(black), new Uint8ClampedArray(4 * N)); TCL('gpu'); return o; }
      catch (e) { gpuFail(e); }
    }
    // light sharpening of the full picture (the warp softens a little)
    const sh = new CV.Mat(), a = 0.2, kr = CV.matFromArray(3, 3, CV.CV_32F, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0]); mats.push(sh, kr);
    if (self.CV_JSTC) CV.filter2D(cur, sh, -1, kr, new CV.Point(-1, -1), 0, CV.BORDER_REPLICATE);
    const D = sh.data, out = new Uint8ClampedArray(4 * N), lo = self.TC_LO ?? 0.04, hi = self.TC_HI ?? 0.96, sc = 255 / (hi - lo);
    TCL('sharpen');
    if (!self.CV_JSTC) {                               // sharpened and divided by the light in one float pass, by OpenCV
      const lv = new CV.MatVector(); for (let c = 0; c < 3; c++) { const lm = f32Mat(L[c], h, w); lv.push_back(lm); lm.delete(); }
      const l3 = new CV.Mat(), up = new CV.Mat(), fl = new CV.Mat(), q = new CV.Mat(), rgba = new CV.Mat(); CV.merge(lv, l3); lv.delete();
      CV.resize(l3, up, new CV.Size(W, H), 0, 0, CV.INTER_LINEAR); l3.delete();
      CV.filter2D(cur, fl, CV.CV_32F, kr, new CV.Point(-1, -1), 0, CV.BORDER_REPLICATE); CV.divide(fl, up, fl); fl.convertTo(q, CV.CV_8U, sc, -lo * sc); del(up, fl);
      CV.cvtColor(q, rgba, CV.COLOR_RGB2RGBA); out.set(rgba.data); del(q, rgba);
    } else for (let c = 0; c < 3; c++) {
      const lm = f32Mat(L[c], h, w), up = new CV.Mat(); CV.resize(lm, up, new CV.Size(W, H), 0, 0, CV.INTER_LINEAR); lm.delete();
      const U = up.data32F; for (let i = 0; i < N; i++) out[4 * i + c] = (D[3 * i + c] / U[i] - lo) * sc;
      up.delete();
    }
    TCL('divide');
    // ink as dark as on the 흑백/컬러 scans: the page's ink level becomes black (brightness only, hue kept);
    // strongly coloured areas take a quarter of it, so fills keep their printed shade
    const R = inkTable(black);
    // (one pass with the next step: near-white, colourless specks of paper texture -> white)
    if (self.TC_ONEPASS) for (let j = 0; j < 4 * N; j += 4) {
      let r = out[j], gg = out[j + 1], b = out[j + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      const f = R[((77 * r + 150 * gg + 29 * b) >> 8) * 8 + Math.min(7, (mx - mn) / 20 | 0)];
      if (f < 0.999) { out[j] = r * f; out[j + 1] = gg * f; out[j + 2] = b * f; r = out[j]; gg = out[j + 1]; b = out[j + 2]; mx = Math.max(r, gg, b); mn = Math.min(r, gg, b); }
      out[j + 3] = 255;
      if (mn > 212 && mx - mn < 22) { const t = Math.min(1, (mn - 212) / 28); out[j] += (255 - r) * t; out[j + 1] += (255 - gg) * t; out[j + 2] += (255 - b) * t; }
    }
    else {
      for (let j = 0; j < 4 * N; j += 4) {
        const r = out[j], gg = out[j + 1], b = out[j + 2], y = (77 * r + 150 * gg + 29 * b) >> 8, ch = Math.min(7, (Math.max(r, gg, b) - Math.min(r, gg, b)) / 20 | 0), f = R[y * 8 + ch];
        if (f < 0.999) { out[j] = r * f; out[j + 1] = gg * f; out[j + 2] = b * f; }
      }
      for (let i = 0, j = 0; i < N; i++, j += 4) {
        out[j + 3] = 255; const r = out[j], gg = out[j + 1], b = out[j + 2], mn = Math.min(r, gg, b);
        if (mn > 212 && Math.max(r, gg, b) - mn < 22) { const t = Math.min(1, (mn - 212) / 28); out[j] += (255 - r) * t; out[j + 1] += (255 - gg) * t; out[j + 2] += (255 - b) * t; }
      }
    }
    TCL('ink');
    return out;
  } catch (e) { console.warn("trueColor", e); return null; } finally { del(...mats); }
}
/* GPU (WebGL 2), a test switch (GPU_ON, chosen in the footer). The page's full-size per-pixel steps at the end -
   the final cut (photo -> flattened page) and the 컬러본's light division, sharpening and ink - are drawn by the
   graphics chip instead of the engine, with the engine's own arithmetic (its fixed-point cubic weights and its
   rounding): 14 test pages came out the same but for a level here and there (mean difference 0.02 of 255).
   Anything the chip cannot do, or any error: the usual path (and the chip is not tried again) */
const GPU = { tried: false, gl: null, bad: false, P: {}, used: 0, ms: 0 };
function gpuGL() {
  if (!self.GPU_ON || GPU.bad) return null;
  if (GPU.tried) return GPU.gl;
  GPU.tried = true;
  try {
    if (typeof OffscreenCanvas === "undefined") return null;
    const c = new OffscreenCanvas(1, 1), gl = c.getContext("webgl2", { antialias: false, depth: false, stencil: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) return null;
    if (c.addEventListener) c.addEventListener("webglcontextlost", () => { GPU.bad = true; });
    const vd = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    GPU.max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), vd[0], vd[1]);
    GPU.vao = gl.createVertexArray(); GPU.fb = gl.createFramebuffer(); GPU.c = c; GPU.gl = gl; GPU.P = {};
    GPU.tab = gpuTex(16, 1024, gl.R32I, gl.RED_INTEGER, gl.INT, cubicTab());
  } catch (e) { console.warn("gpu", e); GPU.gl = null; GPU.bad = true; }
  return GPU.gl;
}
function gpuFail(e) { console.warn("gpu off", e); GPU.bad = true; }
function gpuFree() { const gl = GPU.gl; if (gl) { if (GPU.ph) gl.deleteTexture(GPU.ph); if (GPU.cur) gl.deleteTexture(GPU.cur.tex); } GPU.ph = GPU.cur = null; }
function gpuTex(w, h, ifmt, fmt, type, data) {
  // made on a unit no sampler reads (a texture left bound where a sampler looks is read by it - the drawn one too)
  const gl = GPU.gl, t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindTexture(gl.TEXTURE_2D, null); return t;
}
const gpuRGB = (m) => gpuTex(m.cols, m.rows, GPU.gl.RGB8, GPU.gl.RGB, GPU.gl.UNSIGNED_BYTE, m.data);       // an RGB Mat
const gpuF32 = (a, w, h) => gpuTex(w, h, GPU.gl.R32F, GPU.gl.RED, GPU.gl.FLOAT, a);
// OpenCV's INTER_CUBIC weights for 8-bit pictures (initInterTab2D, fixed point): 32 x 32 sub-pixel steps, 16 each
function cubicTab() {
  const f = Math.fround, A = f(-0.75), t1 = new Float32Array(128), rndE = (v) => { const r = Math.round(v); return r - v === 0.5 && r % 2 ? r - 1 : r; };
  for (let i = 0; i < 32; i++) {
    const x = f(i / 32), x1 = f(x + 1), y = f(1 - x), c = 4 * i;
    t1[c] = f(f(f(f(f(f(A * x1) - f(5 * A)) * x1) + f(8 * A)) * x1) - f(4 * A));
    t1[c + 1] = f(f(f(f(f(f(A + 2) * x) - f(A + 3)) * x) * x) + 1);
    t1[c + 2] = f(f(f(f(f(f(A + 2) * y) - f(A + 3)) * y) * y) + 1);
    t1[c + 3] = f(f(f(1 - t1[c]) - t1[c + 1]) - t1[c + 2]);
  }
  const out = new Int32Array(1024 * 16), k0 = self.GPU_TABK ?? 2;
  for (let i = 0; i < 32; i++) for (let j = 0; j < 32; j++) {
    const o = (i * 32 + j) * 16; let isum = 0;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) { const v = clamp(rndE(f(t1[4 * i + a] * t1[4 * j + b]) * 32768), -32768, 32767); out[o + 4 * a + b] = v; isum += v; }
    if (isum !== 32768) {
      const diff = isum - 32768; let M1 = k0, M2 = k0, m1 = k0, m2 = k0;
      for (let a = k0; a < k0 + 2; a++) for (let b = k0; b < k0 + 2; b++) {
        if (out[o + 4 * a + b] < out[o + 4 * m1 + m2]) { m1 = a; m2 = b; } else if (out[o + 4 * a + b] > out[o + 4 * M1 + M2]) { M1 = a; M2 = b; }
      }
      if (diff < 0) out[o + 4 * M1 + M2] -= diff; else out[o + 4 * m1 + m2] -= diff;
    }
  }
  return out;
}
const GLSL_HEAD = "#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D; precision highp isampler2D;\n";
function gpuProg(name, fs) {
  if (GPU.P[name]) return GPU.P[name];
  const gl = GPU.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(name + ": " + gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, GLSL_HEAD + "void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }"));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, GLSL_HEAD + fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ": " + gl.getProgramInfoLog(p));
  const u = {}, smp = [], n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); if (a.type === gl.SAMPLER_2D || a.type === gl.INT_SAMPLER_2D) smp.push([a.name, a.type === gl.INT_SAMPLER_2D]); }
  return (GPU.P[name] = { p, u, smp });
}
// draw prog into a new W x H RGBA8 texture; set(u, gl) gives the uniforms, texs [[uniform, texture, int?]] the inputs
function gpuDraw(pr, W, H, texs, set) {
  const gl = GPU.gl, out = gpuTex(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, GPU.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, out, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteTexture(out); throw new Error("framebuffer"); }
  gl.useProgram(pr.p); gl.bindVertexArray(GPU.vao); gl.viewport(0, 0, W, H);
  texs.forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pr.u[name], i); });
  // samplers given nothing this time (the map in a one-step cut): an empty unit of their own
  let k = texs.length; for (const [name] of pr.smp) if (!texs.some((x) => x[0] === name)) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); gl.uniform1i(pr.u[name], k++); }
  set(pr.u, gl); gl.drawArrays(gl.TRIANGLES, 0, 3);
  for (let i = 0; i < k; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
  const err = gl.getError(); if (err !== gl.NO_ERROR) { gl.deleteTexture(out); throw new Error("draw " + err); }
  return out;
}
// the texture drawn last, read into an RGB Mat (or, rgba given, into those RGBA bytes)
function gpuRead(W, H, rgba) {
  const gl = GPU.gl; gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  if (rgba) { gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, rgba); if (gl.getError() !== gl.NO_ERROR) throw new Error("readPixels"); return rgba; }
  const m4 = new CV.Mat(H, W, CV.CV_8UC4), out = new CV.Mat();
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, m4.data); const err = gl.getError();
  if (err !== gl.NO_ERROR) { m4.delete(); out.delete(); throw new Error("readPixels " + err); }
  CV.cvtColor(m4, out, CV.COLOR_RGBA2RGB); m4.delete(); return out;
}
// the cut: each page pixel taken from the photo by the engine's cubic remap (BORDER_CONSTANT cval / REPLICATE).
// mode 1: one perspective step (warpPerspective's arithmetic: x32 before rounding); mode 0: the page's small map
// brought to full size (resize INTER_LINEAR), to the page as cut (convertTo), out of it -> cval, then the step
const GPU_CUT = `
uniform sampler2D uPh, uMX, uMY; uniform isampler2D uTab; uniform ivec2 uPS, uMS; uniform int uMode, uBorder;
uniform vec3 uR0, uR1, uR2, uCval; uniform vec2 uSc, uHi; uniform vec4 uCv;
out vec4 o;
ivec3 px(int x, int y) { return ivec3(texelFetch(uPh, ivec2(x, y), 0).rgb * 255.0 + 0.5); }
float lin(sampler2D t, int x0, int y0, float fx, float fy) {
  int x1 = min(x0 + 1, uMS.x - 1), y1 = min(y0 + 1, uMS.y - 1);
  float a = texelFetch(t, ivec2(x0, y0), 0).r * (1.0 - fx) + texelFetch(t, ivec2(x1, y0), 0).r * fx;
  float b = texelFetch(t, ivec2(x0, y1), 0).r * (1.0 - fx) + texelFetch(t, ivec2(x1, y1), 0).r * fx;
  return a * (1.0 - fy) + b * fy;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); vec2 q32;
  if (uMode == 0) {
    float fx = (float(p.x) + 0.5) * uSc.x - 0.5, fy = (float(p.y) + 0.5) * uSc.y - 0.5;
    int x0 = int(floor(fx)), y0 = int(floor(fy)); fx -= float(x0); fy -= float(y0);
    if (x0 < 0) { x0 = 0; fx = 0.0; } if (x0 >= uMS.x - 1) { x0 = uMS.x - 1; fx = 0.0; }
    if (y0 < 0) { y0 = 0; fy = 0.0; } if (y0 >= uMS.y - 1) { y0 = uMS.y - 1; fy = 0.0; }
    float bx = lin(uMX, x0, y0, fx, fy) * uCv.x + uCv.y, by = lin(uMY, x0, y0, fx, fy) * uCv.z + uCv.w;
    if (!(bx >= -0.5 && bx <= uHi.x && by >= -0.5 && by <= uHi.y)) { o = vec4(uCval / 255.0, 1.0); return; }
    float w = uR2.x * bx + uR2.y * by + uR2.z;
    if (abs(w) <= 1.1920929e-7) q32 = vec2(0.0);
    else { w = 1.0 / w; q32 = vec2((uR0.x * bx + uR0.y * by + uR0.z) * w, (uR1.x * bx + uR1.y * by + uR1.z) * w) * 32.0; }
  } else {
    float X = float(p.x), Y = float(p.y), w = uR2.x * X + uR2.y * Y + uR2.z; w = w != 0.0 ? 32.0 / w : 0.0;
    q32 = vec2((uR0.x * X + uR0.y * Y + uR0.z) * w, (uR1.x * X + uR1.y * Y + uR1.z) * w);
  }
  vec2 r = roundEven(clamp(q32, -2.0e9, 2.0e9)); int X = int(r.x), Y = int(r.y);
  int sx = clamp(X >> 5, -32768, 32767) - 1, sy = clamp(Y >> 5, -32768, 32767) - 1, a = (Y & 31) * 32 + (X & 31);
  if (uBorder == 0 && (sx >= uPS.x || sx + 4 <= 0 || sy >= uPS.y || sy + 4 <= 0)) { o = vec4(uCval / 255.0, 1.0); return; }
  ivec3 cv = ivec3(uCval), s = ivec3(0);
  for (int i = 0; i < 4; i++) {
    int y = sy + i; bool yo = y < 0 || y >= uPS.y; int yc = clamp(y, 0, uPS.y - 1);
    for (int j = 0; j < 4; j++) {
      int x = sx + j, w = texelFetch(uTab, ivec2(i * 4 + j, a), 0).r;
      s += w * ((uBorder == 0 && (yo || x < 0 || x >= uPS.x)) ? cv : px(clamp(x, 0, uPS.x - 1), yc));
    }
  }
  o = vec4(vec3(clamp((s + 16384) >> 15, 0, 255)) / 255.0, 1.0);
}`;
// photo texture ph (pw x ph), homography rows H (page px -> photo px), cval (null: replicate); map: {MX, MY, W, H, cv: [ax, bx, ay, by], hi: [x, y]}
function gpuCut(ph, pw, phh, W, H, Hm, cval, map) {
  const t0 = performance.now(), gl = GPU.gl, pr = gpuProg("cut", GPU_CUT), tex = [["uPh", ph], ["uTab", GPU.tab]];
  let tx = null, ty = null;
  if (map) { tx = gpuF32(map.MX.data32F, map.W, map.H); ty = gpuF32(map.MY.data32F, map.W, map.H); tex.push(["uMX", tx], ["uMY", ty]); }
  try {
    const out = gpuDraw(pr, W, H, tex, (u) => {
      gl.uniform2i(u.uPS, pw, phh); gl.uniform1i(u.uMode, map ? 0 : 1); gl.uniform1i(u.uBorder, cval ? 0 : 1);
      gl.uniform3f(u.uR0, Hm[0], Hm[1], Hm[2]); gl.uniform3f(u.uR1, Hm[3], Hm[4], Hm[5]); gl.uniform3f(u.uR2, Hm[6], Hm[7], Hm[8]);
      const c = cval || [0, 0, 0]; gl.uniform3f(u.uCval, Math.round(c[0]), Math.round(c[1]), Math.round(c[2]));
      if (map) { gl.uniform2i(u.uMS, map.W, map.H); gl.uniform2f(u.uSc, map.W / W, map.H / H); gl.uniform4f(u.uCv, ...map.cv); gl.uniform2f(u.uHi, ...map.hi); }
      else { gl.uniform2i(u.uMS, 1, 1); }
    });
    const m = gpuRead(W, H); GPU.used++; GPU.ms += performance.now() - t0;
    return { m, tex: out };
  } finally { if (tx) gl.deleteTexture(tx); if (ty) gl.deleteTexture(ty); }
}
// 컬러본: sharpened (3 x 3, replicate, the engine's tap order), divided by the light (w x h, bilinear as resize),
// to 8 bits (lo..hi), then the ink step and the near-white specks - as trueColor's loops
const GPU_TRUE = `
uniform sampler2D uCur, uL, uInk; uniform ivec2 uS, uLS; uniform vec2 uLsc; uniform float uA, uC, uSc, uB;
out vec4 o;
vec3 at(int x, int y) { return floor(texelFetch(uCur, ivec2(clamp(x, 0, uS.x - 1), clamp(y, 0, uS.y - 1)), 0).rgb * 255.0 + 0.5); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 f = vec3(0.0); f += uA * at(p.x, p.y - 1); f += uA * at(p.x - 1, p.y); f += uC * at(p.x, p.y); f += uA * at(p.x + 1, p.y); f += uA * at(p.x, p.y + 1);
  float fx = (float(p.x) + 0.5) * uLsc.x - 0.5, fy = (float(p.y) + 0.5) * uLsc.y - 0.5;
  int x0 = int(floor(fx)), y0 = int(floor(fy)); fx -= float(x0); fy -= float(y0);
  if (x0 < 0) { x0 = 0; fx = 0.0; } if (x0 >= uLS.x - 1) { x0 = uLS.x - 1; fx = 0.0; }
  if (y0 < 0) { y0 = 0; fy = 0.0; } if (y0 >= uLS.y - 1) { y0 = uLS.y - 1; fy = 0.0; }
  int x1 = min(x0 + 1, uLS.x - 1), y1 = min(y0 + 1, uLS.y - 1);
  vec3 l = (texelFetch(uL, ivec2(x0, y0), 0).rgb * (1.0 - fx) + texelFetch(uL, ivec2(x1, y0), 0).rgb * fx) * (1.0 - fy) + (texelFetch(uL, ivec2(x0, y1), 0).rgb * (1.0 - fx) + texelFetch(uL, ivec2(x1, y1), 0).rgb * fx) * fy;
  ivec3 q = clamp(ivec3(roundEven(f / l * uSc + uB)), 0, 255);
  int y = (77 * q.r + 150 * q.g + 29 * q.b) >> 8, mx = max(q.r, max(q.g, q.b)), mn = min(q.r, min(q.g, q.b));
  float k = texelFetch(uInk, ivec2(min(7, (mx - mn) / 20), y), 0).r;
  if (k < 0.999) q = clamp(ivec3(roundEven(vec3(q) * k)), 0, 255);
  mx = max(q.r, max(q.g, q.b)); mn = min(q.r, min(q.g, q.b));
  if (mn > 212 && mx - mn < 22) { float t = min(1.0, float(mn - 212) / 28.0); q = clamp(ivec3(roundEven(vec3(q) + vec3(ivec3(255) - q) * t)), 0, 255); }
  o = vec4(vec3(q) / 255.0, 1.0);
}`;
function gpuTrue(cur, curTex, L, w, h, a, lo, sc, R, out) {
  const t0 = performance.now(), gl = GPU.gl, W = cur.cols, H = cur.rows, pr = gpuProg("true", GPU_TRUE);
  const il = new Float32Array(3 * w * h); for (let i = 0; i < w * h; i++) { il[3 * i] = L[0][i]; il[3 * i + 1] = L[1][i]; il[3 * i + 2] = L[2][i]; }
  const own = !curTex, ct = curTex || gpuRGB(cur), lt = gpuTex(w, h, gl.RGB32F, gl.RGB, gl.FLOAT, il), it = gpuF32(R, 8, 256);
  let res = null;
  try {
    res = gpuDraw(pr, W, H, [["uCur", ct], ["uL", lt], ["uInk", it]], (u) => {
      gl.uniform2i(u.uS, W, H); gl.uniform2i(u.uLS, w, h); gl.uniform2f(u.uLsc, w / W, h / H);
      gl.uniform1f(u.uA, Math.fround(-a)); gl.uniform1f(u.uC, Math.fround(1 + 4 * a)); gl.uniform1f(u.uSc, Math.fround(sc)); gl.uniform1f(u.uB, Math.fround(-lo * sc));
    });
    gpuRead(W, H, new Uint8Array(out.buffer, out.byteOffset, out.byteLength)); GPU.used++; GPU.ms += performance.now() - t0;
    return out;
  } finally { if (own) gl.deleteTexture(ct); gl.deleteTexture(lt); gl.deleteTexture(it); if (res) gl.deleteTexture(res); }
}
function inkTable(black) {                               // trueColor's ink step: [256 brightness x 8 colourfulness] factors
  const bk = self.TC_INK === 0 ? 0 : clamp(0.85 * black, 0, 0.6), R = new Float32Array(256 * 8);
  for (let y = 0; y < 256; y++) for (let c = 0; c < 8; c++) {
    const yy = Math.max(y, 1) / 255, y2 = clamp((yy - bk) / (1 - bk), 0, 1), k = c < 2 ? 1 : Math.max(0.25, 1 - (c - 1) / 3);
    R[y * 8 + c] = (yy + (y2 - yy) * k) / yy;
  }
  return R;
}
function histPercentile(vals, mask, q) {               // percentile of vals[mask] on [0,1.2] via histogram
  const NB = 4096, h = new Uint32Array(NB); let n = 0;
  for (let i = 0; i < vals.length; i++) if (mask(vals[i])) { h[Math.min(NB - 1, (vals[i] / 1.2 * NB) | 0)]++; n++; }
  if (!n) return null; const t = n * q / 100; let s = 0;
  for (let b = 0; b < NB; b++) { s += h[b]; if (s >= t) return (b + 0.5) / NB * 1.2; }
  return 1.2;
}
function blurWide(arr, W, H, sigma) {                  // smooth fields only: blur a shrunken copy
  if (sigma <= 4) return blurF(arr, W, H, sigma);
  const f = 3 / sigma, w = Math.max(2, Math.round(W * f)), h = Math.max(2, Math.round(H * f));
  const m = f32Mat(arr, H, W), s = new CV.Mat(), o = new CV.Mat();
  CV.resize(m, s, new CV.Size(w, h), 0, 0, CV.INTER_AREA); CV.GaussianBlur(s, s, new CV.Size(0, 0), sigma * w / W);
  CV.resize(s, o, new CV.Size(W, H), 0, 0, CV.INTER_LINEAR); const r = Float32Array.from(o.data32F); del(m, s, o); return r;
}
function blurF(arr, W, H, sigma) { const m = f32Mat(arr, H, W), o = new CV.Mat(); CV.GaussianBlur(m, o, new CV.Size(0, 0), sigma); const r = Float32Array.from(o.data32F); del(m, o); return r; }
function renderToneFull(res, strength) {   // reference implementation (strength applied before sharpening)
  // strength = gamma on the ink tones (연하게 0.6 / 보통 1 / 진하게 1.8); near-white paper (> 0.85) is
  // blended back to the 보통 curve so stains and shadows never turn grey. No thickening of strokes.
  const { W, H, ng, nc, black, xh } = res, N = W * H, white = 0.9, gam = strength;
  const RT = self.RT_T; let rt = performance.now(); const lap = (k) => { if (!RT) return; const n2 = performance.now(); RT[k] = Math.round((RT[k] || 0) + n2 - rt); rt = n2; };
  const bw = new Float32Array(N), col = nc ? [new Float32Array(N), new Float32Array(N), new Float32Array(N)] : null;
  for (let i = 0; i < N; i++) {
    const y0 = clamp((ng[i] - black) / (white - black), 0, 1);
    let y = y0;
    if (gam !== 1) { const t = clamp((y0 - 0.85) / 0.15, 0, 1), w = t * t * (3 - 2 * t); y = (1 - w) * Math.pow(y0, gam) + w * y0; }
    bw[i] = y;
    if (col) { const lum = Math.max(ng[i], 1e-3); for (let c = 0; c < 3; c++) col[c][i] = y > 0.995 ? 1 : clamp(nc[c][i] / lum * y, 0, 1); }
  }
  const sig = Math.max(0.8, xh * 0.06);
  // unsharp mask done inside OpenCV (1.6·x − 0.6·blur), no extra JS copies of the plane
  const m = new CV.Mat(H, W, CV.CV_8U), MD = m.data;
  const sharpen = (x, mask) => {
    const a = f32Mat(x, H, W), b = new CV.Mat(); CV.GaussianBlur(a, b, new CV.Size(0, 0), sig); CV.addWeighted(a, 1.6, b, -0.6, 0, b);
    const B = b.data32F;
    if (mask) for (let i = 0; i < N; i++) { const v = B[i] < 0 ? 0 : B[i] > 1 ? 1 : B[i]; x[i] = v; MD[i] = v < 0.6 ? 255 : 0; }
    else for (let i = 0; i < N; i++) x[i] = B[i] < 0 ? 0 : B[i] > 1 ? 1 : B[i];
    del(a, b);
  };
  lap('tone'); sharpen(bw, true); if (col) col.forEach((c) => sharpen(c, false)); lap('sharpen');
  // despeckle: tiny isolated dark dots
  let cc = ccStats(m); const amin = Math.max(4, (0.004 * xh * xh) | 0), kill = new Uint8Array(cc.n);
  for (let k = 1; k < cc.n; k++) if (cc.S[5 * k + 4] < amin) kill[k] = 1;
  const T = res.tru, MK = res.mask, white1 = (i) => { bw[i] = 1; if (col) col[0][i] = col[1][i] = col[2][i] = 1; if (T) T[4 * i] = T[4 * i + 1] = T[4 * i + 2] = 255; if (MK) MK[i] = 1; };
  let LB = cc.lab.data32S; for (let i = 0; i < N; i++) if (kill[LB[i]]) white1(i);
  del(cc.lab, cc.st, m); lap('speck');
  // border leftovers (desk, frame, shadow strips) inside a thin outer band. Such a blob lies wholly in one
  // band strip, so each strip is labelled on its own (a strip blob that does not reach the strip's inner
  // edge is a whole blob of the page) - the same result as labelling the whole page, at a seventh of the work
  const band = (0.035 * Math.max(W, H)) | 0, e = Math.max(2, (0.004 * Math.max(W, H)) | 0);
  const strips = [[0, 0, W, Math.min(H, band + 1), "b"], [0, Math.max(0, H - band - 1), W, H, "t"], [0, 0, Math.min(W, band + 1), H, "r"], [Math.max(0, W - band - 1), 0, W, H, "l"]];
  for (const [sx0, sy0, sx1, sy1, cut] of strips) {
    const w = sx1 - sx0, h = sy1 - sy0, sm = new CV.Mat(h, w, CV.CV_8U), SD = sm.data;
    for (let y = 0; y < h; y++) { const o = (sy0 + y) * W + sx0, q = y * w; for (let x = 0; x < w; x++) SD[q + x] = bw[o + x] < 0.85 ? 255 : 0; }
    const c2 = ccStats(sm); sm.delete(); const kill2 = new Uint8Array(c2.n); let any = false;
    for (let k = 1; k < c2.n; k++) {
      const lx = c2.S[5 * k], ly = c2.S[5 * k + 1], lw = c2.S[5 * k + 2], lh = c2.S[5 * k + 3];
      // reaching the strip's inner edge: may run on past the strip, judged by another strip or not at all
      if ((cut === "b" && ly + lh >= h && sy1 < H) || (cut === "t" && ly <= 0 && sy0 > 0) || (cut === "r" && lx + lw >= w && sx1 < W) || (cut === "l" && lx <= 0 && sx0 > 0)) continue;
      const x0 = sx0 + lx, y0 = sy0 + ly, x1 = x0 + lw, y1 = y0 + lh;
      const tTop = y0 <= 1, tBot = y1 >= H - 1, tL = x0 <= 1, tR = x1 >= W - 1;
      const inband = y1 <= band || y0 >= H - band || x1 <= band || x0 >= W - band;
      // only strips that run along the border (desk, frame, shadow) - not letters cut by the paper edge
      const along = Math.max((tTop || tBot) ? x1 - x0 : 0, (tL || tR) ? y1 - y0 : 0);
      if ((tTop || tBot || tL || tR) && inband && (self.TUNE_OLDJUNK || along >= 3 * xh)) { kill2[k] = 1; any = true; }
    }
    if (any) { const L2 = c2.lab.data32S; for (let y = 0; y < h; y++) { const o = (sy0 + y) * W + sx0, q = y * w; for (let x = 0; x < w; x++) if (kill2[L2[q + x]]) white1(o + x); } }
    del(c2.lab, c2.st);
  }
  lap('border');
  for (let y = 0; y < H; y++) {                          // a thin frame all round
    const o = y * W;
    if (y < e || y >= H - e) { for (let x = 0; x < W; x++) white1(o + x); continue; }
    for (let x = 0; x < e; x++) { white1(o + x); white1(o + W - 1 - x); }
  }
  lap('frame');
  return { bw, col };
}
/* Tone without redoing the heavy work: sharpening and the speck / border clean-up are done once at
   보통 and kept as 16-bit planes; a strength change is then just a lookup table per pixel. */
function toneCache(res) {
  if (res.tc) return res.tc;
  const t = renderToneFull(res, 1), N = res.W * res.H, q = (a) => { const u = new Uint16Array(N); for (let i = 0; i < N; i++) u[i] = Math.round(a[i] * 65535); return u; };
  res.tc = { bw: q(t.bw), col: t.col ? t.col.map(q) : null };
  res.ng = res.nc = null;                               // no longer needed: free ~85 MB
  return res.tc;
}
function toneLUT(gam) {
  const bw = new Uint8ClampedArray(65536), ratio = new Float32Array(65536);
  for (let v = 0; v < 65536; v++) {
    const y0 = v / 65535; let y = y0;
    if (gam !== 1) { const t = clamp((y0 - 0.85) / 0.15, 0, 1), w = t * t * (3 - 2 * t); y = (1 - w) * Math.pow(y0, gam) + w * y0; }
    bw[v] = Math.round(y * 255); ratio[v] = gam === 1 ? 1 : Math.min(8, y / Math.max(y0, 1 / 65535));
  }
  return { bw, ratio };
}
function toneFill(res, strength, kind, D) {              // RGBA bytes of the 흑백본 or 컬러본
  const tc = toneCache(res), L = toneLUT(strength), N = res.W * res.H, B = tc.bw;
  if (kind === "bw") { for (let i = 0, j = 0; i < N; i++, j += 4) { const v = L.bw[B[i]]; D[j] = D[j + 1] = D[j + 2] = v; D[j + 3] = 255; } return; }
  if (!tc.col) { for (let i = 0, j = 0; i < N; i++, j += 4) { const v = L.bw[B[i]]; D[j] = D[j + 1] = D[j + 2] = v; D[j + 3] = 255; } return; }
  const [C0, C1, C2] = tc.col, k = 255 / 65535;
  for (let i = 0, j = 0; i < N; i++, j += 4) { const r = L.ratio[B[i]] * k; D[j] = C0[i] * r; D[j + 1] = C1[i] * r; D[j + 2] = C2[i] * r; D[j + 3] = 255; }
}
/* JPEG encoding finishes on the page's drawing step. A phone's web view that has nothing moving on screen
   stops drawing, so the encode sat waiting until the screen was touched (the picture then appeared at once on
   a scroll). While an encode runs, the page is kept drawing with a 1 px scroll nudge every 80 ms. */
self.SHOW_TIMING = self.SHOW_TIMING ?? false;             // test builds: time chip over the result picture
let PUMPS = 0, PUMP_T = 0;
function pumped(p) {
  if (!p || typeof p.then !== "function" || self.NO_PUMP) return p;
  if (PUMPS++ === 0) PUMP_T = setInterval(() => { try { kickPaint(); } catch (e) {} }, 80);
  const done = () => { if (--PUMPS === 0) clearInterval(PUMP_T); };
  p.then(done, done); return p;
}
const jpeg = (oc, q) => pumped(oc.convertToBlob({ type: "image/jpeg", quality: q }));
/* share of the page in clear colour (saturation > 0.3, not dark). Documents on white or tinted paper: 0-1.4 %
   (28 test pages), a business card with a coloured name 3.6 %, an ID card 12 %, covers and charts 16-33 %. */
function colourShare(T, W, H) {
  let n = 0, k = 0;
  for (let y = 0; y < H; y += 4) for (let x = 0; x < W; x += 4) {
    const j = 4 * (y * W + x), r = T[j], g = T[j + 1], b = T[j + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    n++; if (mx > 64 && mx - mn > 0.3 * mx) k++;
  }
  return n ? k / n : 0;
}
function rgbaBlob(T, W, H) {                             // RGBA bytes already in hand: no second copy
  if (typeof OffscreenCanvas !== "undefined" && !self.NO_OFFSCREEN) {
    try { const oc = new OffscreenCanvas(W, H); oc.getContext("2d").putImageData(new ImageData(T, W, H), 0, 0); return jpeg(oc, 0.95); } catch (e) { /* fall back */ }
  }
  return toBlob(W, H, (D) => D.set(T));
}
function toBlob(W, H, fill) {
  // OffscreenCanvas.convertToBlob does not wait for idle time on the page (canvas.toBlob can, on phones)
  if (typeof OffscreenCanvas !== "undefined" && !self.NO_OFFSCREEN) {
    try {
      const oc = new OffscreenCanvas(W, H), ctx = oc.getContext("2d"), im = ctx.createImageData(W, H); fill(im.data);
      ctx.putImageData(im, 0, 0);
      return jpeg(oc, 0.95);
    } catch (e) { /* fall back */ }
  }
  const cvs = document.createElement("canvas"); cvs.width = W; cvs.height = H;
  const ctx = cvs.getContext("2d"), im = ctx.createImageData(W, H), D = im.data; fill(D);
  ctx.putImageData(im, 0, 0);
  return pumped(new Promise((r) => cvs.toBlob(r, "image/jpeg", 0.95)));
}

/* true width : height of the sheet from its four corners, for a phone camera of known focal length
   (EXIF 35 mm equivalent, else a typical main camera, 25 mm; principal point at the photo centre).
   The plain average of the side lengths stretches a sheet photographed at a slant: circles come out oval. */
function metricAspect(corners, PW, PH, f35) {
  const [tl, tr, br, bl] = corners, h3 = (p) => [p[0], p[1], 1];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = h3(tl), m2 = h3(tr), m3 = h3(bl), m4 = h3(br);
  const k2 = dt(cr(m1, m4), m3) / dt(cr(m2, m4), m3), k3 = dt(cr(m1, m4), m2) / dt(cr(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  const f = (f35 > 8 && f35 < 300 ? f35 : 25) / 43.27 * Math.hypot(PW, PH), u0 = PW / 2, v0 = PH / 2;
  const q = (n) => { const x = (n[0] - u0 * n[2]) / f, y = (n[1] - v0 * n[2]) / f; return x * x + y * y + n[2] * n[2]; };
  const r = Math.sqrt(q(n2) / q(n3)); return Number.isFinite(r) && r > 0 ? r : null;
}

/* lean of the upright strokes over the page -> a sideways shift per pixel that makes them stand alike everywhere.
   Measured on a small copy from edge directions (an upright edge has a sideways gradient; its slope is -gy/gx);
   fitted by a low surface (lean = a + b v + c v^2 + d u + e u v); used only when the half of the samples the
   fit did not see agree (the lean really changes over the page, not just from letter to letter). */
function uprightShift(rgb, W, H) {
  const k = Math.min(1, 1000 / Math.max(W, H)), sm = new CV.Mat(), g = new CV.Mat(), gx = new CV.Mat(), gy = new CV.Mat();
  if (k < 1) CV.resize(rgb, sm, new CV.Size(0, 0), k, k, CV.INTER_AREA); else rgb.copyTo(sm);
  CV.cvtColor(sm, g, CV.COLOR_RGB2GRAY); CV.Sobel(g, gx, CV.CV_32F, 1, 0, 3); CV.Sobel(g, gy, CV.CV_32F, 0, 1, 3);
  const w = g.cols, h = g.rows, X = gx.data32F, Y = gy.data32F; del(sm, g, gx, gy);
  const mags = []; for (let i = 0; i < w * h; i += 7) mags.push(Math.abs(X[i]) + Math.abs(Y[i]));
  mags.sort((a, b) => a - b); const thr = Math.max(40, mags[Math.floor(0.95 * mags.length)]);
  const S = [];
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, ax = Math.abs(X[i]), ay = Math.abs(Y[i]);
    if (ax + ay < thr || ax < 4 * ay) continue;
    S.push([2 * x / w - 1, 2 * y / h - 1, -Y[i] / X[i]]);
  }
  if (S.length < 3000) return { log: { n: S.length } };
  const basis = (u, v) => [1, v, v * v, u, u * v];
  const fit = (P) => { let wt = P.map(() => 1), c = null;
    for (let it = 0; it < 6; it++) { const A = new Float64Array(25), r = new Float64Array(5);
      P.forEach((p, j) => { const b = basis(p[0], p[1]), q = wt[j]; for (let a = 0; a < 5; a++) { r[a] += q * b[a] * p[2]; for (let e = 0; e < 5; e++) A[a * 5 + e] += q * b[a] * b[e]; } });
      for (let a = 0; a < 5; a++) A[a * 5 + a] += 1e-6 * P.length;
      c = cholSolve(A, r, 5); const res = P.map((p) => { const b = basis(p[0], p[1]); let v = 0; for (let a = 0; a < 5; a++) v += c[a] * b[a]; return p[2] - v; });
      const sg = 1.4826 * median(res.map(Math.abs)) + 1e-3; wt = res.map((v) => 1 / (1 + (v / (2 * sg)) ** 2)); }
    return c; };
  // held out: tiles in a checkerboard, a fit on one colour must explain the other better than one constant lean
  const tile = (p) => ((Math.floor((p[0] + 1) * 4) + Math.floor((p[1] + 1) * 4)) & 1);
  const A0 = S.filter((p) => tile(p) === 0), A1 = S.filter((p) => tile(p) === 1);
  const score = (c, P) => { const r = P.map((p) => { const b = basis(p[0], p[1]); let v = 0; for (let a = 0; a < 5; a++) v += c[a] * b[a]; return Math.abs(p[2] - v); }); return median(r); };
  const cst = (P) => [median(P.map((p) => p[2])), 0, 0, 0, 0];
  const e1 = score(fit(A0), A1) + score(fit(A1), A0), e0 = score(cst(A0), A1) + score(cst(A1), A0);
  const c = fit(S), m = median(S.map((p) => { const b = basis(p[0], p[1]); let v = 0; for (let a = 0; a < 5; a++) v += c[a] * b[a]; return v; }));
  // the shift: D(x, y) = integral of (lean - page lean) down from the middle row, in full-size pixels
  const D = new Float32Array(W * H), lean = (u, v) => { const b = basis(u, v); let s = 0; for (let a = 0; a < 5; a++) s += c[a] * b[a]; return s - m; };
  let most = 0;
  for (let x = 0; x < W; x += 1) {
    const u = 2 * x / W - 1; let acc = 0; const mid = H >> 1;
    for (let y = mid; y < H; y++) { D[y * W + x] = acc; acc += lean(u, 2 * y / H - 1); }
    acc = 0; for (let y = mid - 1; y >= 0; y--) { acc -= lean(u, 2 * (y + 1) / H - 1); D[y * W + x] = acc; }
  }
  for (let i = 0; i < D.length; i += 13) most = Math.max(most, Math.abs(D[i]));
  const log = { n: S.length, e0: +e0.toFixed(4), e1: +e1.toFixed(4), most: +most.toFixed(1), c: c.map((v) => +v.toFixed(4)) };
  if (!(e1 < e0 * (self.TUNE_UPR_GAIN ?? 0.97)) || most < (self.TUNE_UPR_MIN ?? 1.5) || most > 0.04 * Math.max(W, H)) return { log };
  log.applied = true;
  return { D: self.TUNE_UPR_SIGN === -1 ? D.map((v) => -v) : D, log };
}
/* the frame from the page itself. The four corners set the first frame; if they sit a little off (a corner
   hidden under another sheet, set on a ruled line, a sheet not quite flat at its edge) the print comes out
   turned, sheared or fanned - and fanned means letters wider on one side. Bending cannot mend that (it only
   moves pixels across the lines); the frame itself is put right: a small perspective change (turn, shear and the
   two tilts) that makes the ruled lines and text lines level and parallel and the upright rules upright.
   Returns the 3x3 map (base px -> corrected px) or null when the page needs none. */
function refineFrame(d, W, H) {
  const s = Math.max(W, H) / 2, cx = W / 2, cy = H / 2, obs = [];
  const take = (g, w, hor) => { const n = g.p.length, m = Math.min(n, 40); const pts = [];
    for (let j = 0; j < m; j++) { const i = Math.floor(j * (n - 1) / Math.max(1, m - 1)); const X = hor ? g.p[i] : g.c[i], Y = hor ? g.c[i] : g.p[i]; pts.push([(X - cx) / s, (Y - cy) / s]); }
    obs.push({ hor, w: w / m, pts }); };
  for (const g of d.rulesH) if (g.p.length >= 10 && g.p[g.p.length - 1] - g.p[0] >= 0.2 * W) take(g, 3, true);
  const nRH = obs.length;
  for (const g of d.tlines) if (g.p.length >= 10 && g.p[g.p.length - 1] - g.p[0] >= 0.2 * W) take(g, 1, true);
  const nH = obs.length;
  for (const g of d.rulesV) if (g.p.length >= 10 && g.p[g.p.length - 1] - g.p[0] >= 0.15 * H) take(g, 3, false);
  const nV = obs.length - nH;
  if (nH < 4) return null;
  // unknowns: a (upright lean), b (level), g, h (the two tilts), then one height per line
  const K = obs.length, N = 4 + K, rows = [];
  obs.forEach((o, k) => { for (const [x, y] of o.pts) rows.push(o.hor ? { v: [0, x, -x * y, -y * y], k, r: -y, w: o.w } : { v: [y, 0, -x * x, -x * y], k, r: -x, w: o.w }); });
  let rw = rows.map(() => 1), sol = null;
  for (let it = 0; it < 5; it++) {
    const A = new Float64Array(N * N), rhs = new Float64Array(N);
    rows.forEach((r, i) => { const w = r.w * rw[i], idx = [0, 1, 2, 3, 4 + r.k], val = [...r.v, -1];
      for (let p = 0; p < 5; p++) { rhs[idx[p]] += w * val[p] * r.r; for (let q = 0; q < 5; q++) A[idx[p] * N + idx[q]] += w * val[p] * val[q]; } });
    const tw = rows.reduce((t, r) => t + r.w, 0);
    // priors: with no upright rules, a print sits turned (a = -b) and not tilted sideways (h = 0); small ridge on all
    const pa = nV >= 2 ? 0 : 50 * tw; A[0] += pa; A[1] += pa; A[N] += pa; A[N + 1] += pa;   // (a + b)^2
    if (nV < 2) A[3 * N + 3] += 50 * tw;
    // the sideways tilt (letters wider on one side) is read only from ruled lines spread over the page: text
    // lines and handwriting wander too much to tell a fan from their own wobble
    if (nRH < 3) A[2 * N + 2] += 50 * tw;
    for (let i = 0; i < 4; i++) A[i * N + i] += 1e-4 * tw;
    sol = cholSolve(A, rhs, N);
    const res = rows.map((r) => { let v = -sol[4 + r.k]; for (let p = 0; p < 4; p++) v += sol[p] * r.v[p]; return (v - r.r) * s; });
    const sg = 1.4826 * median(res.map(Math.abs)) + 0.5;
    rw = res.map((v) => 1 / Math.sqrt(1 + (v / (2.5 * sg)) ** 2));
  }
  const [a, b, g, h] = sol;
  const lim = Math.tan(3 * Math.PI / 180);
  if (![a, b].every((v) => Math.abs(v) <= lim) || Math.abs(g) > 0.08 || Math.abs(h) > 0.08) return null;
  // worth it? the largest move of a page corner
  let most = 0; for (const [x, y] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([X, Y]) => [X / s, Y / s])) {
    const dd = 1 + g * x + h * y, u = (x + a * y) / dd, v = (b * x + y) / dd; most = Math.max(most, Math.hypot(u - x, v - y) * s); }
  self.REFRAME_LOG = { a: +a.toFixed(5), b: +b.toFixed(5), g: +g.toFixed(5), h: +h.toFixed(5), nH, nRH, nV, most: +most.toFixed(1) };
  if (most < (self.TUNE_REFRAME_MIN ?? 2)) return null;
  // as a pixel map: T^-1 * M * T with T = (shift to centre, scale s)
  const T = [s, 0, cx, 0, s, cy, 0, 0, 1], Ti = [1 / s, 0, -cx / s, 0, 1 / s, -cy / s, 0, 0, 1];
  return mul3(T, mul3([1, a, 0, b, 1, 0, g, h, 1], Ti));
}
function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}
const mul3 = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; };
/* A book page curls down into the binding: there the letters are seen at a slant and come out narrower
   even after the lines are straight. Hangul syllables are all set at one width, so their measured width
   across the page shows the squeeze directly; letter HEIGHT stays even (a different font size would change
   both). Returns, for each output column, the column to take it from (null when nothing to correct). */
function gutterStretch(rgb, xh) {
  const W = rgb.cols, H = rgb.rows, g = new CV.Mat(); CV.cvtColor(rgb, g, CV.COLOR_RGB2GRAY);
  const ink = inkMask(g, xh); g.delete();
  const k = Math.max(3, Math.round(0.12 * xh)), m = u8Mat(closeR(ink, W, H, k, k), W, H), cc = ccStats(m); m.delete();
  const C = []; for (let i = 1; i < cc.n; i++) { const w = cc.S[5 * i + 2], h = cc.S[5 * i + 3]; if (h > 0.6 * xh && h < 2.2 * xh && w > 0.4 * h && w < 1.6 * h) C.push([cc.S[5 * i] + w / 2, w, h]); }
  del(cc.lab, cc.st);
  if (C.length < 150) return null;
  const hm = median(C.map((c) => c[2])), S = C.filter((c) => c[2] > 0.8 * hm && c[2] < 1.25 * hm && c[1] > 0.7 * hm && c[1] < 1.3 * hm);
  if (S.length < 100) return null;
  const xs = S.map((c) => c[0]), X0 = percentile(xs, 2), X1 = percentile(xs, 98), BW = (X1 - X0) / 20;     // bins over the text, not the margins
  const NB = 20, wAll = median(S.map((c) => c[1])), hAll = median(S.map((c) => c[2])), wr = [], hr = [];
  for (let b = 0; b < NB; b++) {
    const mid = X0 + (b + 0.5) * BW, half = Math.max(BW * 0.5, 0.06 * (X1 - X0)), in_ = S.filter((c) => Math.abs(c[0] - mid) <= half);   // overlapping windows
    wr.push(in_.length >= 12 ? median(in_.map((c) => c[1])) / wAll : NaN); hr.push(in_.length >= 12 ? median(in_.map((c) => c[2])) / hAll : NaN);
  }
  self.GUT_LOG = { wr: wr.map((v) => +v.toFixed(3)), hr: hr.map((v) => +v.toFixed(3)), n: S.length };
  const valid = wr.map((v, i) => Number.isFinite(v) ? i : -1).filter((i) => i >= 0);
  if (valid.length < 6) return null;
  const c = wr.map((v) => Number.isFinite(v) ? clamp(v, 0.75, 1) : NaN);
  const edgeOk = (ids) => { const [a, b, d] = ids; return c[a] < 0.93 && c[a] <= c[b] + 0.02 && c[b] <= c[d] + 0.03; };    // narrowest at the edge, widening inward
  // where letters are narrower but not shorter, the page turns away; a smaller font would be shorter too
  const flatH = (lo, hi) => valid.filter((i) => i >= lo && i < hi).every((i) => Math.abs(hr[i] - 1) <= 0.06);
  const L = edgeOk(valid.slice(0, 3)) && flatH(0, NB * 0.35), R = edgeOk(valid.slice(-3).reverse()) && flatH(NB * 0.65, NB);
  if (!L && !R) return null;
  for (let i = 0; i < NB; i++) {                                // only the outer third on the squeezed side(s)
    const nearL = L && i < NB * 0.35, nearR = R && i >= NB * 0.65;
    if (!Number.isFinite(c[i]) || (!nearL && !nearR) || c[i] > 0.96) c[i] = 1;
  }
  if (c.every((v) => v === 1)) return null;
  // density 1/c over the source columns; output position F(x) = cumulative density, scaled to keep the width
  const F = new Float64Array(W + 1), cx = (i) => X0 + (i + 0.5) * BW;
  const cAt = (x) => { if (x <= cx(0)) return c[0]; if (x >= cx(NB - 1)) return c[NB - 1]; const i = Math.min(NB - 2, Math.floor((x - X0) / BW - 0.5)), t = clamp((x - cx(i)) / BW, 0, 1); return c[i] * (1 - t) + c[i + 1] * t; };
  for (let x = 0; x < W; x++) F[x + 1] = F[x] + 1 / cAt(x + 0.5);
  const sc = W / F[W], src = new Float32Array(W); let j = 0;
  for (let xo = 0; xo < W; xo++) { const tgt = xo + 0.5; while (j < W - 1 && F[j + 1] * sc < tgt) j++; const a = F[j] * sc, b = F[j + 1] * sc; src[xo] = j + clamp((tgt - a) / Math.max(b - a, 1e-6), 0, 1) - 0.5; }
  self.GUT_LOG.c = c.map((v) => +v.toFixed(3));
  return src;
}

/* a cover or picture page: levels and a mild white balance over the whole page, a light sharpening; no local changes */
function photoFinish(rgb, how) {
  const W = rgb.cols, H = rgb.rows, N = W * H, D = rgb.data, sample = [[], [], []], soft = how === "soft";
  if (how === "none") { const rgba = new Uint8ClampedArray(4 * N), bw8 = new Uint8Array(N); for (let i = 0, j = 0, k = 0; i < N; i++, j += 3, k += 4) { rgba[k] = D[j]; rgba[k + 1] = D[j + 1]; rgba[k + 2] = D[j + 2]; rgba[k + 3] = 255; bw8[i] = (77 * D[j] + 150 * D[j + 1] + 29 * D[j + 2]) >> 8; } return { rgba, bw8 }; }   // (시험: 펴기만)
  for (let i = 0; i < N; i += 7) for (let c = 0; c < 3; c++) sample[c].push(D[3 * i + c]);
  // soft (앞표지): 사진의 색과 밝기를 거의 그대로 - 검은 쪽을 조금 내리고(최대 25), 밝기는 최대 1.12배, 흰 맞춤 최대 6%
  const lo = Math.min(soft ? 25 : 50, ...sample.map((a) => percentile(a, 0.5))), hi = sample.map((a) => percentile(a, 99.5)), top = Math.max(...hi);
  const gain = clamp(250 / Math.max(top - lo, 1), 1, soft ? (self.COVER_GAIN || 1.12) : 1.6);
  // white balance only where the page has a near-white part to balance on, and never more than 20 % per channel
  const wb = hi.map((h) => Math.min(...hi) > 150 ? clamp(top / Math.max(h, 1), 1, soft ? 1.06 : 1.2) : 1);
  /* fit (앞표지): 사진 방식의 밝기 맞춤(검은 쪽 최대 50 내림, 밝기 최대 1.6배)에서 채널별 흰 맞춤을 뺌 (흰 부분이 하늘색으로
     치우침). 흰 바탕 표지(바탕 색이 쪽의 30% 넘음, 40%부터 온전히)는 바탕을 희게: 칸마다 잰 바탕 밝기로 나눠 조명 얼룩을
     펴고, 바탕 색(조명 색)을 18%까지 무채색으로 - 색은 같은 배율로 밝아질 뿐 지워지지 않음 (문서 방식은 옅은 색을 지움) */
  const fit = how === "fit"; let bgG = null, GW = 0, GH = 0, cs = 1, wW = 0, kc = [1, 1, 1], pm = 200;
  if (fit) {
    cs = Math.max(8, Math.round(Math.max(W, H) / 48)); GW = Math.ceil(W / cs); GH = Math.ceil(H / cs);
    // 흰 바탕 찾기: 밝은 곳(밝기 130 넘음)의 색을 (R-G)/밝기, (B-G)/밝기 칸(0.02)으로 세어 가장 많은 색 = 바탕 후보. 조명 때문에
    // 흰 종이가 보랏빛·누런빛으로 찍히므로 무채색만 찾지 않음. 그 색이 옅고(채도 0.2 안) 쪽의 30%를 넘으며(40%부터 온전히), 그보다 더
    // 무채색인 밝은 면이 따로 없을 때(쪽의 10% 안)만 흰 바탕 - 더 무채색인 면이 있으면 그 색은 조명이 아니라 표지의 색
    const HB = 31, hist = new Float32Array(HB * HB), bin = (u) => Math.round(u / 0.02) + 15; let nt = 0;
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const j = 3 * (y * W + x), r = D[j], g = D[j + 1], b = D[j + 2], l = 0.299 * r + 0.587 * g + 0.114 * b; nt++;
      if (l <= 130) continue; const bu = bin((r - g) / l), bv = bin((b - g) / l); if (bu >= 0 && bv >= 0 && bu < HB && bv < HB) hist[bv * HB + bu]++; }
    let bi = 0, bt = -1; for (let v = 1; v < HB - 1; v++) for (let u = 1; u < HB - 1; u++) { let t = 0; for (let dv = -1; dv <= 1; dv++) for (let du = -1; du <= 1; du++) t += hist[(v + dv) * HB + u + du]; if (t > bt) { bt = t; bi = v * HB + u; } }
    const u0 = ((bi % HB) - 15) * 0.02, v0 = (((bi / HB) | 0) - 15) * 0.02, c3 = [1 + u0, 1, 1 + v0], s0 = (Math.max(...c3) - Math.min(...c3)) / Math.max(...c3), sN = Math.max(0.03, s0 - 0.06);
    const cells = Array.from({ length: GW * GH }, () => []), sr = [], sg = [], sb = [], sl = []; let nn = 0, nNeu = 0;
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) { const j = 3 * (y * W + x), r = D[j], g = D[j + 1], b = D[j + 2], l = 0.299 * r + 0.587 * g + 0.114 * b; if (l <= 130) continue;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (Math.abs((r - g) / l - u0) < 0.08 && Math.abs((b - g) / l - v0) < 0.08) { nn++; cells[((y / cs) | 0) * GW + ((x / cs) | 0)].push(l); if (nn % 5 === 0) { sr.push(r); sg.push(g); sb.push(b); sl.push(l); } }
      else if (mx - mn < sN * mx) nNeu++; }
    const fW = nn / Math.max(nt, 1), fN = nNeu / Math.max(nt, 1);
    wW = s0 <= 0.2 && (s0 < 0.07 || fN < 0.1) ? clamp((fW - 0.3) / 0.1, 0, 1) : 0; self.COVER_TONE = { paper: +fW.toFixed(2), sat: +s0.toFixed(2), neutral: +fN.toFixed(2), w: +wW.toFixed(2) };
    if (wW > 0 && sl.length > 50) {
      pm = percentile(sl, 50); const md = [percentile(sr, 50), percentile(sg, 50), percentile(sb, 50)], mean = (md[0] + md[1] + md[2]) / 3; kc = md.map((v) => clamp(mean / Math.max(v, 1), 0.82, 1.18));
      bgG = new Float32Array(GW * GH).fill(NaN); const need = 0.15 * (cs / 3) * (cs / 3);
      for (let i = 0; i < GW * GH; i++) if (cells[i].length >= need) bgG[i] = Math.max(percentile(cells[i], 70), 0.85 * pm);   // (바탕보다 15% 넘게 어두운 회색 면은 바탕으로 보지 않음)
      for (let pass = 0; pass < GW + GH; pass++) { let left = 0; const nx = bgG.slice();          // 바탕이 안 보이는 칸: 이웃 칸에서
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if (!isNaN(bgG[i])) continue; let t = 0, n = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= GH || xx >= GW) continue; const v = bgG[yy * GW + xx]; if (!isNaN(v)) { t += v; n++; } }
          if (n) nx[i] = t / n; else left++; }
        bgG = nx; if (!left) break; }
      for (let rpt = 0; rpt < 2; rpt++) { const nx = bgG.slice();                                   // 부드럽게
        for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { let t = 0, n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= GH || xx >= GW) continue; t += bgG[yy * GW + xx]; n++; } nx[y * GW + x] = t / n; }
        bgG = nx; }
    } else wW = 0;
  }
  const m = new CV.Mat(H, W, CV.CV_8UC3), O = m.data, D2 = rgb.data;   // (rgb.data read again: making m can grow the engine's memory, and a view taken before it then reads nothing - the cover came out dark)
  if (fit && wW > 0) {
    const loW = Math.min(30, lo), row = new Float32Array(W), xi = new Int32Array(W), xf = new Float32Array(W);
    for (let x = 0; x < W; x++) { const gx = clamp((x + 0.5) / cs - 0.5, 0, GW - 1); xi[x] = Math.min(GW - 2 < 0 ? 0 : GW - 2, gx | 0); xf[x] = gx - xi[x]; }
    for (let y = 0; y < H; y++) {
      const gy = clamp((y + 0.5) / cs - 0.5, 0, GH - 1), y0 = Math.min(Math.max(GH - 2, 0), gy | 0), fy = gy - y0, r0 = y0 * GW, r1 = Math.min(GH - 1, y0 + 1) * GW;
      for (let x = 0; x < W; x++) { const a = xi[x], b2 = Math.min(GW - 1, a + 1), f = xf[x]; row[x] = (bgG[r0 + a] * (1 - f) + bgG[r0 + b2] * f) * (1 - fy) + (bgG[r1 + a] * (1 - f) + bgG[r1 + b2] * f) * fy; }
      for (let x = 0, i = 3 * y * W; x < W; x++, i += 3) { const gw = clamp(265 / row[x], 1, 1.9);   // (칸의 바탕 밝기보다 6% 어두운 데까지 흰색: 종이 결·얕은 그늘)
        for (let c = 0; c < 3; c++) { const d = D2[i + c], vb = (d - lo) * gain, vw = (d * gw * kc[c] - loW) * 250 / (250 - loW), v = vb + (vw - vb) * wW; O[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; } }
    }
  } else for (let i = 0; i < 3 * N; i += 3) for (let c = 0; c < 3; c++) { const v = (D2[i + c] - lo) * gain * (fit ? 1 : wb[c]); O[i + c] = v < 0 ? 0 : v > 255 ? 255 : v; }
  const b = new CV.Mat(); CV.GaussianBlur(m, b, new CV.Size(0, 0), Math.max(0.8, Math.max(W, H) / 2800));
  CV.addWeighted(m, soft ? 1.2 : 1.35, b, soft ? -0.2 : -0.35, 0, m); b.delete();
  const S = m.data, rgba = new Uint8ClampedArray(4 * N), bw8 = new Uint8Array(N);
  for (let i = 0, j = 0, k = 0; i < N; i++, j += 3, k += 4) {
    rgba[k] = S[j]; rgba[k + 1] = S[j + 1]; rgba[k + 2] = S[j + 2]; rgba[k + 3] = 255;
    bw8[i] = (77 * S[j] + 150 * S[j + 1] + 29 * S[j + 2]) >> 8;
  }
  m.delete();
  return { rgba, bw8 };
}

/* ------------------------------------------------------------ full pipeline */
const TIMES = {}; const tick = (k, t0) => { TIMES[k] = (TIMES[k] || 0) + performance.now() - t0; };
async function runScan(srcCanvas, corners, longSide, progress, opts = {}) {
  let rsT = performance.now(); const RSL = (k) => { const n = performance.now(); (self.RS_T = self.RS_T || {})[k] = ((self.RS_T || {})[k] || 0) + n - rsT; rsT = n; };
  const src0 = srcCanvas, corners0 = corners;
  // the page is cut from the photo at its own resolution, not from the 2600 px working copy: a 12 MP photo
  // holds the page at ~2400-2900 px, the copy at ~1600, and enlarging that again to 2800 blurs the letters
  const fullCanvas = (cap = 4096) => {
    if (src0 !== ST.src || !ST.img || self.NO_FULLRES) return null;
    const im = ST.img, f = Math.min(1, cap / Math.max(im.naturalWidth, im.naturalHeight)), r = ST.rot % 360;
    const w = Math.round(im.naturalWidth * f), h = Math.round(im.naturalHeight * f);
    if (Math.max(w, h) <= Math.max(src0.width, src0.height) * 1.05) return null;
    const c = document.createElement("canvas"); c.width = (r % 180) ? h : w; c.height = (r % 180) ? w : h;
    const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(r * Math.PI / 180); ctx.drawImage(im, -w / 2, -h / 2, w, h);
    const k = c.width / src0.width; return { c, q: corners0.map((p) => [p[0] * k, p[1] * k]) };
  };
  { const fc = fullCanvas(); if (fc) { srcCanvas = fc.c; corners = fc.q; } }
  RSL('fullCanvas');
  const rgba = CV.imread(srcCanvas), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete();
  progress(8, "원근 보정");  RSL('imread');

  await nextFrame();
  const [tl, tr, br, bl] = corners, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
  if (!self.TUNE_NAIVEASP) {
    const a = metricAspect(corners, srcCanvas.width, srcCanvas.height, ST.f35), n = w0 / h0;
    if (a && a / n > 0.85 && a / n < 1.18) { const s = Math.sqrt(w0 * h0); w0 = s * Math.sqrt(a); h0 = s / Math.sqrt(a); }
  }
  if (self.TUNE_ASPJIT) h0 *= 1 + self.TUNE_ASPJIT;
  const sc = longSide / Math.max(w0, h0);
  let W = Math.round(w0 * sc), H = Math.round(h0 * sc);
  const sp = CV.matFromArray(4, 1, CV.CV_32FC2, corners.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
  const Mp = CV.getPerspectiveTransform(sp, dp), MpA = Array.from(Mp.data64F); let warped = null;
  gpuFree();
  // (test, off) the first cut on the graphics chip too: its few px a hair off (~0.1 %, float coordinates) change the
  // lines found after it, and some pages then came out a little differently shaped (3 of 14) - so only the steps
  // at the end, whose small differences go nowhere, are drawn there
  if (self.GPU_WARP && gpuGL() && Math.max(rgb.cols, rgb.rows, W, H) <= GPU.max) {
    try { GPU.ph = gpuRGB(rgb); const g = gpuCut(GPU.ph, rgb.cols, rgb.rows, W, H, inv3(MpA), null, null); GPU.gl.deleteTexture(g.tex); warped = g.m; }
    catch (e) { gpuFail(e); gpuFree(); }
  }
  if (!warped && opts.flat) {                            // 그림: 휜 변이 있으면 테두리 곡선에 맞춘 면으로 폄 (picFlatMap - 없으면 null)
    let pf = null; try { pf = picFlatMap(rgb, corners, W, H, ST.f35); } catch (e) { console.warn("edgeflat", e); pf = null; }
    if (pf) { warped = new CV.Mat(); CV.remap(rgb, warped, pf.MX, pf.MY, CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar()); del(pf.MX, pf.MY); }
  }
  if (!warped) { warped = new CV.Mat(); CV.warpPerspective(rgb, warped, Mp, new CV.Size(W, H), CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar()); }
  RSL('warp');
  del(sp, dp, Mp); const PW0 = srcCanvas.width, PH0 = srcCanvas.height; if (srcCanvas !== src0) { srcCanvas.width = srcCanvas.height = 1; }   // the full-size canvas is not needed again
  const photo = rgb; let HiA = inv3(MpA);                       // kept: the final picture is cut from the photo in one step
  const trim = (0.004 * Math.max(W, H)) | 0;
  let base = warped.roi(new CV.Rect(trim, trim, W - 2 * trim, H - 2 * trim)).clone(); warped.delete();
  W = base.cols; H = base.rows; let N = W * H;
  // paper colour for pixels pulled from outside the photo
  const BD = base.data, gs = []; for (let i = 0; i < N; i += 13) gs.push(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
  const g60 = percentile256(gs, 60), pr = [], pg = [], pb = [];
  for (let i = 0, j = 0; i < N; i += 13, j++) if (gs[j] >= g60) { pr.push(BD[3 * i]); pg.push(BD[3 * i + 1]); pb.push(BD[3 * i + 2]); }
  const paperRGB = [percentile256(pr, 50), percentile256(pg, 50), percentile256(pb, 50)], paper = new CV.Scalar(paperRGB[0], paperRGB[1], paperRGB[2], 255);
  RSL('paper');
  // not a sheet of paper with print on it (a book cover, a poster, a photo): the commonest tone of the page is far
  // darker than its light parts. Such pages are only cut out and straightened, with a light overall colour
  // correction - no paper whitening, no ink darkening. Documents, white or coloured paper, measure 0.83-0.98, a dark cover 0.28.
  { const hb = new Float32Array(64); for (const v of gs) hb[Math.min(63, v >> 2)]++;
    let mb = 0, best = -1; for (let b = 0; b < 64; b++) { let t = 0; for (let k = -2; k <= 2; k++) { const j = b + k; if (j >= 0 && j < 64) t += hb[j] * (3 - Math.abs(k)); } if (t > best) { best = t; mb = b; } }
    const p95 = percentile256(gs, 95), ratio = (mb * 4 + 2) / Math.max(p95, 1);
    self.LAST_BG = { mode: mb * 4 + 2, p95: Math.round(p95), ratio: +ratio.toFixed(2) };
    const cover = opts.flat && !self.COVER_DOC;            // 앞표지: 밝은 표지도 종이처럼 희게 만들지 않음 (빛을 세게 비춘 듯 바래던 것)
    if (!self.NO_PHOTOMODE && (self.PHOTOMODE || ratio < 0.6 || cover)) {
      progress(84, "색 보정 중"); await nextFrame();
      photo.delete();
      const out = photoFinish(base, cover || opts.picTone ? (self.COVER_FIN || "fit") : "photo"); base.delete();   // (picTone: 결과 화면 [그림] - 종이가 아닌 쪽도 그림 색으로)
      return { W, H, ng: null, nc: null, black: 0, xh: 20, rows: [{}], guides: { rulesH: [], tlines: [], rulesV: [] }, tru: out.rgba, bw8: out.bw8, photo: true };
    } }

  // the lines are found and the page's shape worked out on a smaller copy (like the 책 pages: a fraction of the
  // pixels, the same lines); only the final picture is cut at full size, from the photo in one step
  const DS = self.DOC_S ?? 0.5; let WF0 = W, HF0 = H, baseF = null, sx2 = 1, sy2 = 1, carryRules = false;
  if (DS < 1 && Math.max(W, H) * DS >= 900) {
    const sm = new CV.Mat();
    if (self.DOC_MINPOOL) {                                // (test) dark-keeping shrink: each small pixel the darkest of its block, so thin faint rules keep their ink
      const kk = self.DOC_MINPOOL | 0, ker = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(kk, kk)), er = new CV.Mat();
      CV.erode(base, er, ker, new CV.Point(-1, -1), 1, CV.BORDER_REPLICATE, new CV.Scalar()); ker.delete();
      CV.resize(er, sm, new CV.Size(Math.round(W * DS), Math.round(H * DS)), 0, 0, CV.INTER_AREA); er.delete();
    } else CV.resize(base, sm, new CV.Size(Math.round(W * DS), Math.round(H * DS)), 0, 0, CV.INTER_AREA);
    baseF = base; sx2 = sm.cols / W; sy2 = sm.rows / H; base = sm; W = sm.cols; H = sm.rows; N = W * H;
  }
  let pxs = baseF ? (sx2 + sy2) / 2 : 1;                   // px thresholds below are full-size px
  // which way up: a page photographed on its side or upside down (and not turned by hand) is set upright on the page
  // already cut - turned by a quarter or a half with the map to the photo turned along; nothing is cut or read again.
  // On its side is told first (from the small copy), so the lines are looked for once, the right way up; upside down
  // is told from that first look's lines, and they are turned along with the page.
  const orientOn = !opts.noOrient && !self.NO_DOCORIENT; let orientDeg = 0, oSide = false;
  const turnPage = (deg) => {
    const k = deg / 90, code = [0, CV.ROTATE_90_CLOCKWISE, CV.ROTATE_180, CV.ROTATE_90_COUNTERCLOCKWISE][k];
    const Wu = WF0 + 2 * trim, Hu = HF0 + 2 * trim;      // the page as cut, before its edge was trimmed (the photo's map starts there)
    HiA = mul3(HiA, k === 1 ? [0, 1, 0, -1, 0, Hu - 1, 0, 0, 1] : k === 2 ? [-1, 0, Wu - 1, 0, -1, Hu - 1, 0, 0, 1] : [0, -1, Wu - 1, 1, 0, 0, 0, 0, 1]);
    const rot = (m) => { const o = new CV.Mat(); CV.rotate(m, o, code); m.delete(); return o; };
    base = rot(base); if (baseF) baseF = rot(baseF);
    if (k % 2) { [WF0, HF0] = [HF0, WF0]; [sx2, sy2] = [sy2, sx2]; }
    W = base.cols; H = base.rows; N = W * H; orientDeg = (orientDeg + deg) % 360;
  };
  if (orientOn) {
    const sd = docSide(base, () => longLines(detect(base), W).length);
    self.ORIENT_LOG = sd.log; oSide = sd.side;
    if (sd.deg) { progress(18, "바로 세우는 중"); await nextFrame(); turnPage(sd.deg); }
    RSL('orient');
  }
  progress(18, "표선·글자줄 찾는 중");
  await nextFrame();
  // the first look at full size: what the page is (flat or bent, its frame put right) is judged from it - on the
  // small copy the lines' few px of noise weigh as much as a slight bend. The passes after it work on the copy.
  const lookAt = (img, k) => {                            // (test DOC_D0S) the first look on a copy k times the size, its lines in full-size px
    const sm = new CV.Mat(); CV.resize(img, sm, new CV.Size(Math.round(img.cols * k), Math.round(img.rows * k)), 0, 0, CV.INTER_AREA);
    const kx = sm.cols / img.cols, ky = sm.rows / img.rows, ds = detect(sm); sm.delete();
    const up = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) / (hor ? kx : ky) - 0.5), c: g.c.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5) });
    return { ...ds, xh: ds.xh / ((kx + ky) / 2), rulesH: ds.rulesH.map((g) => up(g, true)), tlines: ds.tlines.map((g) => up(g, true)), rulesV: ds.rulesV.map((g) => up(g, false)), rowlines: (ds.rowlines || []).map((g) => up(g, true)) }; };
  let t0 = performance.now(); const d0 = baseF && self.DOC_D0S ? lookAt(baseF, self.DOC_D0S) : detect(baseF || base); tick('detect', t0); const rows = [stageRow(d0)];
  RSL('detect0');
  const rowF = (r) => { if (!baseF) return r; for (const k of ["h", "v", "t"]) if (r[k]) r[k] = { ...r[k], med: r[k].med / pxs, max: r[k].max / pxs }; return r; };   // in full-size px
  // (old, off) faint thin rules (a notebook's lines) the small copy loses: the page was worked at full size. The
  // stretched top it was for came from the surface fit's noise floor, which is now set in full-size px (fitSurface px)
  if (baseF && self.DOC_FULLFALLBACK && d0.rulesH.length + d0.rulesV.length >= 3) { const nr = (x) => x.rulesH.length + x.rulesV.length, dS0 = detect(base);
    self.DOC_NR = [d0.rulesH.length, d0.rulesV.length, dS0.rulesH.length, dS0.rulesV.length, d0.tlines.length, dS0.tlines.length];
    if (nr(d0) >= 3 && nr(dS0) < 0.8 * nr(d0)) { if (!self.DOC_CARRY) { base.delete(); base = baseF; baseF = null; W = WF0; H = HF0; N = W * H; sx2 = sy2 = 1; pxs = 1; } else carryRules = true; self.DOC_FULL = [nr(d0), nr(dS0)]; } }
  const toS = (dd) => { if (!baseF) return dd; const dn = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) * (hor ? sx2 : sy2) - 0.5), c: g.c.map((v) => (v + 0.5) * (hor ? sy2 : sx2) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) * (hor ? sy2 : sx2) - 0.5) });
    return { ...dd, xh: dd.xh * pxs, rulesH: dd.rulesH.map((g) => dn(g, true)), tlines: dd.tlines.map((g) => dn(g, true)), rulesV: dd.rulesV.map((g) => dn(g, false)), rowlines: (dd.rowlines || []).map((g) => dn(g, true)) }; };
  if (!self.NO_REFRAME) {
    const F = refineFrame(d0, WF0, HF0);
    if (F) {
      // the page is turned / un-tilted in one perspective step; the lines found are carried along (not searched
      // again) and the final picture is still cut from the photo in one step (the fix is folded into its map)
      const Sd = [sx2, 0, 0, 0, sy2, 0, 0, 0, 1], Fs = baseF ? mul3(Sd, mul3(F, inv3(Sd))) : F;
      const Fm = CV.matFromArray(3, 3, CV.CV_64F, Fs), b2 = new CV.Mat();
      CV.warpPerspective(base, b2, Fm, new CV.Size(W, H), CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar()); Fm.delete();
      base.data.set(b2.data); b2.delete();
      const Fi = inv3(F), Tt = [1, 0, trim, 0, 1, trim, 0, 0, 1], Tti = [1, 0, -trim, 0, 1, -trim, 0, 0, 1];
      HiA = mul3(HiA, mul3(Tt, mul3(Fi, Tti)));
      const mv = (x, y) => { const z = F[6] * x + F[7] * y + F[8]; return [(F[0] * x + F[1] * y + F[2]) / z, (F[3] * x + F[4] * y + F[5]) / z]; };
      const carry = (L, hor) => L.forEach((g) => {
        const q = g.p.map((p, i) => mv(hor ? p : g.c[i], hor ? g.c[i] : p)), o = q.map((_, i) => i).sort((a, b) => (hor ? q[a][0] - q[b][0] : q[a][1] - q[b][1]));
        g.p = o.map((i) => hor ? q[i][0] : q[i][1]); g.c = o.map((i) => hor ? q[i][1] : q[i][0]); if (g.t) g.t = o.map((i) => g.t[i]);
      });
      carry(d0.rulesH, true); carry(d0.tlines, true); carry(d0.rulesV, false); if (d0.rowlines) carry(d0.rowlines, true);
      rows[0] = stageRow(d0); self.REFRAME_LOG.applied = true;
    }
  }
  let d = toS(d0);
  if (orientOn && !oSide && !orientDeg) {
    // upside down: the page (already put right) and its lines turned by a half
    const f = docFlip(base, d);
    self.ORIENT_LOG = { ...self.ORIENT_LOG, ...f.log };
    if (f.deg === 180) {
      turnPage(180);
      const flip = (L, hor) => L.map((g) => {
        const n = g.p.length, P = (hor ? WF0 : HF0) - 1, C = (hor ? HF0 : WF0) - 1, o = { ...g, p: g.p.map((_, i) => P - g.p[n - 1 - i]), c: g.c.map((_, i) => C - g.c[n - 1 - i]) };
        if (g.base) o.base = g.base.map((_, i) => 2 * o.c[i] - (C - g.base[n - 1 - i]));   // the letters' foot: the band's other edge
        if (g.t) o.t = g.t.slice().reverse(); if (g.T != null) o.T = C - g.T;
        return o; });
      Object.assign(d0, { rulesH: flip(d0.rulesH, true), tlines: flip(d0.tlines, true), rulesV: flip(d0.rulesV, false), rowlines: flip(d0.rowlines || [], true) });
      rows[0] = stageRow(d0); d = toS(d0);
    }
    RSL('orient');
  }
  if (self.ORIENT_STOP) { del(base, baseF, photo); return { orientOnly: true, orient: orientDeg, log: self.ORIENT_LOG }; }
  const xh = d.xh, d0S = d;
  // faint thin rules seen at full size only (the small copy loses them): carried through each pass's map to where
  // they now lie on the flattened copy and added to what that pass found there - the passes keep the page's rules
  const withRules = (dd) => {
    if (!carryRules || !MX) return dd;
    const X = MX.data32F, Y = MY.data32F, at = (A, x, y) => { const fx = clamp(x, 0, W - 1.001), fy = clamp(y, 0, H - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * W + i; return (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + W] * (1 - u) + A[k + W + 1] * u) * v; };
    const fwd = (bx, by) => { let x = bx, y = by; for (let it = 0; it < 8; it++) { const ex = bx - at(X, x, y), ey = by - at(Y, x, y); x += ex; y += ey; if (Math.abs(ex) + Math.abs(ey) < 0.05) break; } return [x, y]; };
    const move = (g, hor) => { const q = g.p.map((v, i) => fwd(hor ? v : g.c[i], hor ? g.c[i] : v)).sort((a, b) => hor ? a[0] - b[0] : a[1] - b[1]); return { ...g, p: q.map((v) => hor ? v[0] : v[1]), c: q.map((v) => hor ? v[1] : v[0]) }; };
    const add = (mine, old, hor) => { const out = mine.slice();
      for (const g of old) { const m = move(g, hor), mc = median(m.c), a = m.p[0], b = m.p[m.p.length - 1];
        if (!mine.some((h) => Math.abs(median(h.c) - mc) < 0.6 * dd.xh && Math.min(b, h.p[h.p.length - 1]) - Math.max(a, h.p[0]) > 0.3 * (b - a))) out.push(m); }
      return out; };
    if (self.DOC_CARRYALL) return { ...d0S, rulesH: d0S.rulesH.map((g) => move(g, true)), rulesV: d0S.rulesV.map((g) => move(g, false)), tlines: d0S.tlines.map((g) => move(g, true)), rowlines: (d0S.rowlines || []).map((g) => move(g, true)) };
    return { ...dd, rulesH: add(dd.rulesH, d0S.rulesH, true), rulesV: add(dd.rulesV, d0S.rulesV, false) }; };
  RSL('stiff');
  // strongly bent or curled sheets (lines bowed by more than ~1.2 % of the page) go to the 3D page model,
  // which also restores letter size where the paper tilted away; everything else stays on this path
  { const r0 = rows[0], w0 = Math.max(r0.h ? r0.h.max : 0, r0.v ? r0.v.max : 0);
    self.LAST_W0 = w0 / Math.max(WF0, HF0);
    if (!opts.flat && !self.NO_HYB && self.runScanHyb && w0 > (self.HYB_T || 0.012) * Math.max(WF0, HF0)) {
      base.delete(); if (baseF) baseF.delete();
      const h = HiA, k3 = orientDeg / 90, turnQ = (q) => [0, 1, 2, 3].map((i) => q[(i - k3 + 4) % 4]);
      if (self.HYB_REREAD) {                             // (old) the photo read again at 3400 px
        photo.delete();
        const fc = fullCanvas(self.CAP3D || 3400), pre = self.NO_HYBPRE ? null : { d: d0, W: WF0, k: (fc ? fc.c.width : src0.width) / PW0, toPhoto: (x, y) => { const X = x + trim, Y = y + trim, w = h[6] * X + h[7] * Y + h[8]; return [(h[0] * X + h[1] * Y + h[2]) / w, (h[3] * X + h[4] * Y + h[5]) / w]; } };
        const res = await self.runScanHyb(fc ? fc.c : src0, turnQ(fc ? fc.q : corners0), longSide, progress, pre); res.engine = "3d"; res.orient = orientDeg; res.net = null;
        if (fc) fc.c.width = fc.c.height = 1;
        return res;
      }
      // the photo already read is handed over (3400 px at most, the size the 3D model works at) - not read again
      const k3s = Math.min(1, (self.CAP3D || 3400) / Math.max(photo.cols, photo.rows)); let ph3 = photo;
      if (k3s < 1) { ph3 = new CV.Mat(); CV.resize(photo, ph3, new CV.Size(Math.round(photo.cols * k3s), Math.round(photo.rows * k3s)), 0, 0, CV.INTER_AREA); photo.delete(); }
      const kq = ph3.cols / PW0, pre = self.NO_HYBPRE ? null : { d: d0, W: WF0, k: kq, toPhoto: (x, y) => { const X = x + trim, Y = y + trim, w = h[6] * X + h[7] * Y + h[8]; return [(h[0] * X + h[1] * Y + h[2]) / w, (h[3] * X + h[4] * Y + h[5]) / w]; } };
      const res = await self.runScanHyb(ph3, turnQ(corners.map((p) => [p[0] * kq, p[1] * kq])), longSide, progress, pre); res.engine = "3d"; res.orient = orientDeg;
      if (res.net) { const kn = src0.width / PW0 / kq; res.net = { q: corners0.map((p) => [Math.round(p[0]), Math.round(p[1])]), L: res.net.map((l) => l.map((p) => [+(p[0] * kn).toFixed(1), +(p[1] * kn).toFixed(1)])), M: res.net.map((l) => !!l.mj) }; }   // 그물: 받은 사진·모서리 기준으로
      return res;
    } }
  // a card (licence, ID, bank card: all one size, 85.6 x 54 mm, shot lying flat on its long side) never bends: only
  // the frame is put right (see below) - its surface is not weighed at all
  const isCard = !self.TUNE_NOCARD && W > H && W / H >= 1.55 && W / H <= 1.63;
  const stiff = isCard || opts.flat ? { mode: "flat" } : self.TUNE_NOCV ? { mode: "free" } : surfaceStiffness(d0.rulesH.concat(d0.tlines), d0.xh, WF0, HF0); self.CV_LOG = stiff;   // (after the 3D check: not needed there)
  RSL('surfstiff');
  let MX = null, MY = null, cur = base;
  if (!MX) {
    MX = new CV.Mat(H, W, CV.CV_32F); MY = new CV.Mat(H, W, CV.CV_32F);
    const AX = MX.data32F, AY = MY.data32F;             // views taken once (each .data32F read makes a new one), after both Mats exist
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { AX[i] = x; AY[i] = y; }
  }
  // passes until the lines are nearly straight (the finishing pass takes the last few px): plain pages
  // stop after 1 or 2, curled or bent ones go on while they still improve (up to 7)
  // a card (licence, ID, bank card: all one size, 85.6 x 54 mm, shot lying flat on its long side) never bends: only
  // the frame is put right. Its curved security lines and the photo would otherwise lead the held-out test to a
  // bent surface whenever the corners sit a few px off - the same card came out flat or bent by a 13 px corner.
  const card = isCard;
  if (card) { stiff.card = true; stiff.mode = "flat"; }
  const forceFlat = stiff.mode === "flat", MAXP = forceFlat ? 0 : (self.TUNE_PASSES || 7), worst = (r) => Math.max(r.h ? r.h.max : 0, r.v ? r.v.max : 0, !r.h && r.t ? r.t.max : 0);
  // (a page whose lines are within 3 px after the first pass stops there: a second pass moved them < 1 px on 56 test pages)
  const PS = self.PASS_STOP || {}; self.PASS_LOG = [];
  for (let it = 0; it < MAXP; it++) {
    if (it === 0 && PS.skip !== false && worst(rows[0]) <= (PS.px ?? 3)) break;   // ① 처음 잰 줄이 이미 3px 안: 반복 안 함 (30장 중 4장, 장당 1.0~2.3초 줄고 끝 휨 0~0.6px 차이, 모두 3px 안)
    if (it >= (PS.from ?? self.PASS_FROM ?? 1)) {
      const a = worst(rows[rows.length - 2]), b = worst(rows[rows.length - 1]);
      if (b <= (PS.px ?? 3) || (it >= (PS.rfrom ?? 3) && b > (PS.r ?? 0.8) * a)) break;
    }
    const tP = performance.now();
    progress(Math.round(70 - 45 * Math.pow(0.6, it)), `굴곡 펴는 중 (${it + 1}회차)`);
    await nextFrame();
    t0 = performance.now(); const smooth = stiff.mode === "smooth", pm = (g, hor) => { const m = fitPoly(g, hor, d.xh, W, H, pxs); return m ? polyField(m, W, H) : null; };
    const dy = smooth ? pm(d.rulesH.concat(d.tlines), true) : fitSurface(d.rulesH.concat(d.tlines), true, d.xh, W, H, pxs), dx = smooth ? pm(d.rulesV, false) : fitSurface(d.rulesV, false, d.xh, W, H, pxs); tick('fit', t0); t0 = performance.now();
    if (!dy && !dx) break;
    const rx = new CV.Mat(H, W, CV.CV_32F), ry = new CV.Mat(H, W, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; RX[i] = x + (dx ? dx[i] : 0); RY[i] = y + (dy ? dy[i] : 0); }
    const MX2 = new CV.Mat(), MY2 = new CV.Mat();
    CV.remap(MX, MX2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
    CV.remap(MY, MY2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
    const pMX = MX, pMY = MY, pCur = cur, pD = d; del(rx, ry); MX = MX2; MY = MY2;     // ③ 직전 것은 이번 회 결과를 잴 때까지 둠
    const nxt = new CV.Mat(); CV.remap(base, nxt, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); cur = nxt;
    tick('remap', t0); t0 = performance.now(); d = withRules(detect(cur)); tick('detect', t0); rows.push(rowF(stageRow(d)));
    if (PS.worse !== false && worst(rows[rows.length - 1]) > worst(rows[rows.length - 2])) {   // ③ 이번 회에 줄이 더 휘었으면 직전 것으로 되돌리고 멈춤 (손글씨 줄처럼 반복으로 안 줄어드는 장)
      del(MX, MY); if (cur !== base) cur.delete(); MX = pMX; MY = pMY; cur = pCur; d = pD; rows.pop(); break;
    }
    del(pMX, pMY); if (pCur !== base) pCur.delete();
    self.PASS_LOG.push([+worst(rows[rows.length - 1]).toFixed(1), Math.round(performance.now() - tP)]);
  }
  RSL('passes');
  if (!self.TUNE_NOLOCAL && (stiff.mode === "free" || self.TUNE_LOCALALWAYS)) {
    progress(72, "세부 굴곡 다듬는 중"); await nextFrame();
    const dy = localField(d.rulesH.concat(finishText(d.tlines), d.rowlines || []), true, d.xh, W, H), dx = localField(d.rulesV, false, d.xh, W, H);
    if (dy || dx) {
      const rx = new CV.Mat(H, W, CV.CV_32F), ry = new CV.Mat(H, W, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; RX[i] = x + (dx ? dx[i] : 0); RY[i] = y + (dy ? dy[i] : 0); }
      const MX2 = new CV.Mat(), MY2 = new CV.Mat();
      CV.remap(MX, MX2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      CV.remap(MY, MY2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      del(MX, MY, rx, ry); MX = MX2; MY = MY2;
      const nxt = new CV.Mat(); CV.remap(base, nxt, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper);
      if (cur !== base) cur.delete(); cur = nxt;
      d = withRules(detect(cur)); rows.push(rowF(stageRow(d)));
    }
  }
  RSL('local');
  progress(80, "반듯하게 잘라내는 중"); await nextFrame();      // the keep-or-not check, the letters' lean, the final cut from the photo
  // a page that was nearly flat to begin with (lines within ~0.4 % of the page) and that the passes did not make
  // measurably straighter (a card's curved security lines, big display letters): keep it as it was. On such pages the passes only chase noise - on a cover with big
  // display letters they bend the letters themselves.
  let flatKept = false;
  if ((rows.length > 1 || forceFlat) && !self.TUNE_NOFLATKEEP) {
    // before / after measured alike: on the small copy when the passes ran there (its lines are noisier than the
    // full-size first look's - a page that was straightened would otherwise look as if the passes gained nothing)
    const w0 = baseF && rows.length > 1 ? worst(rowF(stageRow(detect(base)))) : worst(rows[0]), w1 = worst(rows[rows.length - 1]);
    // or: only a handful of lines to go by at all (a business card: two sides of a small box, a few short text
    // lines). Their few px of noise point every which way, and the passes bend the page to fit the noise.
    // Only when those lines already lie level: a few lines that are tilted mean the page still needs work.
    const nG = d0.rulesH.length + d0.rulesV.length + d0.tlines.length;
    const tiltOf = (L) => L.filter((g) => g.p.length >= 10).map((g) => { const f = polyfit(g.p, g.c, 1), a = g.p[0], b = g.p[g.p.length - 1]; return Math.abs(f(b) - f(a)); });
    const tH = tiltOf(d0.rulesH.concat(d0.tlines)), tV = tiltOf(d0.rulesV), lim = 0.004 * Math.max(WF0, HF0);
    const level = (!tH.length || median(tH) <= lim) && (!tV.length || median(tV) <= lim);
    const few = nG <= 15 && level && !self.TUNE_NOFEW;
    // a page on the smooth surface is not judged by its own lines' worst spot (a rule's end, a few letters) - the
    // held-out lines already said the smooth fit is right; only a handful of lines keeps it as it was
    const gainless = stiff.mode === "smooth" && !self.TUNE_SMOOTHKEEP ? false : w0 - w1 < Math.max(1, 0.3 * w0);
    if (forceFlat || (w0 > 0 && w0 <= lim && (gainless || few))) {   // (0: nothing measured, not flat)
      flatKept = true; if (cur !== base) cur.delete(); cur = base; d = toS(d0); rows.splice(1);
      // a flat page whose print sits a hair crooked on the sheet (a business card cut a little off, corners a
      // hair off): its lines are levelled by one shared slant - one number, so a few noisy lines cannot bend it
      if (!self.TUNE_NODESKEW) {
        const ks = flatSlant(d0, WF0, HF0);
        if (ks) {
          const rx = new CV.Mat(H, W, CV.CV_32F), ry = new CV.Mat(H, W, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; RX[i] = x + ks.av * (y - H / 2); RY[i] = y + ks.a * (x - W / 2); }
          del(MX, MY); MX = rx; MY = ry;
          cur = new CV.Mat(); CV.remap(base, cur, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper);
          if (self.FLAT_REDETECT) d = detect(cur);
          else {                                         // the lines already found, carried through the slant (not looked for again)
            const mv = (g, hor) => { const q = g.p.map((v, i) => { const x = hor ? v : g.c[i], y = hor ? g.c[i] : v; return [x - ks.av * (y - H / 2), y - ks.a * (x - W / 2)]; });
              return { ...g, p: q.map((v) => hor ? v[0] : v[1]), c: q.map((v) => hor ? v[1] : v[0]), base: g.base && g.base.map((v, i) => hor ? v - ks.a * (g.p[i] - W / 2) : v) }; };
            d = { ...d, rulesH: d.rulesH.map((g) => mv(g, true)), tlines: d.tlines.map((g) => mv(g, true)), rulesV: d.rulesV.map((g) => mv(g, false)), rowlines: (d.rowlines || []).map((g) => mv(g, true)) };
          }
          rows.push(rowF(stageRow(d)));
        }
        self.FLAT_LOG_KS = ks;
      }
    }
    self.FLAT_LOG = { w0: +w0.toFixed(2), w1: +w1.toFixed(2), nG, few, kept: flatKept };
  }
  RSL('flatkeep');
  for (let gi = 0; gi < (self.TUNE_NOGUT || flatKept ? 0 : 2); gi++) {   // a second look takes what the first left
    let sx = null;
    try {                                                   // measured on a half-size copy: letter widths are plenty there
      const k = Math.min(1, 1500 / Math.max(W, H));
      if (k < 1) { const sm = new CV.Mat(); CV.resize(cur, sm, new CV.Size(0, 0), k, k, CV.INTER_AREA); const s2 = gutterStretch(sm, xh * k), w2 = sm.cols; sm.delete();
        if (s2) { sx = new Float32Array(W); for (let x = 0; x < W; x++) { const u = clamp((x + 0.5) * k - 0.5, 0, w2 - 1), i = Math.min(w2 - 2, Math.floor(u)), t = u - i; sx[x] = ((s2[i] * (1 - t) + s2[i + 1] * t) + 0.5) / k - 0.5; } } }
      else sx = gutterStretch(cur, xh);
    } catch (e) { console.warn("gutter", e); }
    if (!sx) break;
    {
      const rx = new CV.Mat(H, W, CV.CV_32F), ry = new CV.Mat(H, W, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; RX[i] = sx[x]; RY[i] = y; }
      const MX2 = new CV.Mat(), MY2 = new CV.Mat();
      CV.remap(MX, MX2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      CV.remap(MY, MY2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      del(MX, MY, rx, ry); MX = MX2; MY = MY2;
      const nxt = new CV.Mat(); CV.remap(base, nxt, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper);
      if (cur !== base) cur.delete(); cur = nxt;
    }
  }
  RSL('gutter');
  if (!self.NO_UPRIGHT) {
    // the upright strokes of the letters (ㅣ ㅏ ㅓ, numbers, the sides of boxes) stand straight in print; where they
    // lean more at the bottom than at the top (a sheet that lifts at an edge, the lens near a corner) the page is
    // sheared there - "italic" words. Their lean across the page is measured, and what changes over the page is
    // undone by moving rows sideways; the page's overall lean is left as the frame set it (a slanted font stays).
    const U = uprightShift(cur, W, H);
    self.UPRIGHT_LOG = U && U.log;
    if (U && U.D) {
      const D = U.D, rx = new CV.Mat(H, W, CV.CV_32F), ry = new CV.Mat(H, W, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; RX[i] = x + D[i]; RY[i] = y; }
      const MX2 = new CV.Mat(), MY2 = new CV.Mat();
      CV.remap(MX, MX2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      CV.remap(MY, MY2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      del(MX, MY, rx, ry); MX = MX2; MY = MY2;
      const nxt = new CV.Mat(); CV.remap(base, nxt, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper);
      if (cur !== base) cur.delete(); cur = nxt;
    }
  }
  RSL('upright');
  if (baseF) {
    // the small copy's map (or none: the page as cut) brought to full size, then the picture cut from the photo once
    // (every Mat made first, the arrays taken after: a new Mat can move the engine's memory under an array taken earlier)
    const WF = baseF.cols, HF = baseF.rows, h = HiA, Hm = mul3(h, [1, 0, trim, 0, 1, trim, 0, 0, 1]); let one = new CV.Mat();
    let onG = false;
    if (gpuGL() && Math.max(WF, HF, photo.cols, photo.rows) <= GPU.max && !self.CV_JSMAP) {   // (test switch) the cut on the graphics chip
      try { if (!GPU.ph) GPU.ph = gpuRGB(photo); const g = gpuCut(GPU.ph, photo.cols, photo.rows, WF, HF, Hm, paperRGB, cur === base ? null : { MX, MY, W, H, cv: [1 / sx2, 0.5 / sx2 - 0.5, 1 / sy2, 0.5 / sy2 - 0.5], hi: [WF - 0.5, HF - 0.5] });
        one.delete(); one = g.m; GPU.cur = { tex: g.tex, m: g.m }; onG = true; } catch (e) { gpuFail(e); }
    }
    if (onG) {}
    else if (cur === base && !self.CV_JSMAP) {                // the page as cut: one perspective step from the photo
      const Hmat = CV.matFromArray(3, 3, CV.CV_64F, Hm); CV.warpPerspective(photo, one, Hmat, new CV.Size(WF, HF), CV.INTER_CUBIC + CV.WARP_INVERSE_MAP, CV.BORDER_CONSTANT, paper); Hmat.delete();
    } else if (!self.CV_JSMAP) {                         // the small copy's map at full size, carried to the photo by OpenCV
      const MXF = new CV.Mat(), MYF = new CV.Mat(); CV.resize(MX, MXF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR); CV.resize(MY, MYF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR);
      MXF.convertTo(MXF, CV.CV_32F, 1 / sx2, 0.5 / sx2 - 0.5); MYF.convertTo(MYF, CV.CV_32F, 1 / sy2, 0.5 / sy2 - 0.5);
      // outside the page as cut: no picture (as the per-pixel loop did)
      const okx = new CV.Mat(), oky = new CV.Mat(), lo = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(-0.5)), hix = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(WF - 0.5)), hiy = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(HF - 0.5));
      CV.inRange(MXF, lo, hix, okx); CV.inRange(MYF, lo, hiy, oky); CV.bitwise_and(okx, oky, okx); del(oky, lo, hix, hiy);
      const vec = new CV.MatVector(); vec.push_back(MXF); vec.push_back(MYF); const xy = new CV.Mat(); CV.merge(vec, xy); vec.delete(); del(MXF, MYF);
      const Hmat = CV.matFromArray(3, 3, CV.CV_64F, Hm), pq = new CV.Mat(); CV.perspectiveTransform(xy, pq, Hmat); del(Hmat, xy);
      const bad = new CV.Mat(); CV.bitwise_not(okx, bad); pq.setTo(new CV.Scalar(-1e5, -1e5), bad); del(okx, bad);
      CV.remap(photo, one, pq, new CV.Mat(), CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); pq.delete();
    } else {
      let MXF = null, MYF = null;
      if (cur !== base) { MXF = new CV.Mat(); MYF = new CV.Mat(); CV.resize(MX, MXF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR); CV.resize(MY, MYF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR); }
      const B0 = WF, B1 = HF, PX = new CV.Mat(HF, WF, CV.CV_32F), PY = new CV.Mat(HF, WF, CV.CV_32F), A = PX.data32F, Bv = PY.data32F, X0 = MXF ? MXF.data32F : null, Y0 = MYF ? MYF.data32F : null;
      for (let y = 0, i = 0; y < HF; y++) for (let x = 0; x < WF; x++, i++) {
        const bx = X0 ? (X0[i] + 0.5) / sx2 - 0.5 : x, by = Y0 ? (Y0[i] + 0.5) / sy2 - 0.5 : y;
        if (bx < -0.5 || by < -0.5 || bx > B0 - 0.5 || by > B1 - 0.5) { A[i] = Bv[i] = -1e5; continue; }
        const X = bx + trim, Y = by + trim, w = h[6] * X + h[7] * Y + h[8]; A[i] = (h[0] * X + h[1] * Y + h[2]) / w; Bv[i] = (h[3] * X + h[4] * Y + h[5]) / w;
      }
      if (MXF) del(MXF, MYF);
      CV.remap(photo, one, PX, PY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); del(PX, PY);
    }
    if (cur !== base) cur.delete(); base.delete(); base = baseF; cur = one; W = WF; H = HF; N = W * H;
  }
  else if (cur !== base && !self.NO_ONESTEP) {
    // one resampling from the photo instead of two (photo -> straightened page -> flattened page)
    const B0 = base.cols, B1 = base.rows, Wc = cur.cols, Hc = cur.rows, PX = new CV.Mat(Hc, Wc, CV.CV_32F), PY = new CV.Mat(Hc, Wc, CV.CV_32F), A = PX.data32F, Bv = PY.data32F, X0 = MX.data32F, Y0 = MY.data32F, h = HiA;
    for (let i = 0; i < Wc * Hc; i++) {
      const bx = X0[i], by = Y0[i];
      if (bx < -0.5 || by < -0.5 || bx > B0 - 0.5 || by > B1 - 0.5) { A[i] = Bv[i] = -1e5; continue; }
      const X = bx + trim, Y = by + trim, w = h[6] * X + h[7] * Y + h[8]; A[i] = (h[0] * X + h[1] * Y + h[2]) / w; Bv[i] = (h[3] * X + h[4] * Y + h[5]) / w;
    }
    const one = new CV.Mat(); CV.remap(photo, one, PX, PY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); del(PX, PY);
    cur.delete(); cur = one;
  }
  photo.delete(); if (GPU.ph) { GPU.gl.deleteTexture(GPU.ph); GPU.ph = null; }
  del(MX, MY);
  RSL('onestep');
  if (opts.picTone) {                                    // (결과 화면 [그림]: 문서로 편 모양 그대로, 색만 그림 방식)
    progress(84, "색 보정 중"); await nextFrame();
    const out = photoFinish(cur, self.COVER_FIN || "fit"); if (cur !== base) cur.delete(); base.delete();
    return { W, H, ng: null, nc: null, black: 0, xh: xh / pxs, rows, guides: { rulesH: [], tlines: [], rulesV: [] }, tru: out.rgba, bw8: out.bw8, photo: true, orient: orientDeg };
  }
  progress(84, "그림자·얼룩 지우는 중");
  await nextFrame();
  const xhF = xh / pxs;
  if (baseF) {                                           // the lines found on the small copy, in full-size px (the 보정한 선 overlay)
    const up = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) / (hor ? sx2 : sy2) - 0.5), c: g.c.map((v) => (v + 0.5) / (hor ? sy2 : sx2) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) / (hor ? sy2 : sx2) - 0.5) });
    d = { ...d, xh: xhF, rulesH: d.rulesH.map((g) => up(g, true)), tlines: d.tlines.map((g) => up(g, true)), rulesV: d.rulesV.map((g) => up(g, false)), rowlines: (d.rowlines || []).map((g) => up(g, true)) };
  }
  const gray = new CV.Mat(); CV.cvtColor(cur, gray, CV.COLOR_RGB2GRAY);
  const bgg = background(gray, xhF), G = gray.data, ng = new Float32Array(N);
  for (let i = 0; i < N; i++) ng[i] = clamp(G[i] / Math.max(bgg[i], 1), 0, 1.2);
  gray.delete();
  let nc = null;                                         // the old 컬러본 (each channel over its own background): test only
  if (self.OLD_COLOR) { const chans = new CV.MatVector(); CV.split(cur, chans); nc = [];
    for (let c = 0; c < 3; c++) { const ch = chans.get(c), bg = background(ch, xhF), D = ch.data, a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = clamp(D[i] / Math.max(bg[i], 1), 0, 1.2); nc.push(a); ch.delete(); }
    chans.delete(); }
  const black = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3;
  RSL('bgnorm');
  if (opts.split && !nc) opts.split(ng, black, xhF, W, H);      // (engines) the 흑백 plane made by a free engine while this one makes the 컬러본
  const tru = self.NO_TRUE ? null : trueColor(cur, xhF, black); gpuFree();
  RSL('truecolor');
  if (cur !== base) cur.delete(); base.delete();
  return { W, H, ng, nc, black, xh: xhF, rows, guides: d, tru, orient: orientDeg };
}

/* the corner points pulled onto the sheet's own tips (moved here from the corner screen: the workers use it too) */
/* ---------- 책: 재봉선 · 옆쪽 · 잘린 글 · 밝기 맞추기 (안드로이드 엔진 bd_samp.h · bd_spread.cpp 와 같은 셈, v2.9.29) ---------- */
// 사진 전체를 줄이지 않고 볼 점만 읽는 Lab 값: 줄인 사진(긴 변 L)의 한 점 = 작업본에서 그 자리 둘레 9점의 평균. 색 계산은 OpenCV 8비트 RGB → Lab 과 같은 정수 표
const LABT = { g: null, c: null, M: null };
function labTab() {
  if (LABT.g) return LABT; const g = new Int32Array(256), c = new Int32Array(3072), m = [0.412453, 0.357580, 0.180423, 0.212671, 0.715160, 0.072169, 0.019334, 0.119193, 0.950227], w = [1 / 0.950456, 1, 1 / 1.088754];
  for (let i = 0; i < 256; i++) { const x = i / 255; g[i] = Math.round(255 * 8 * (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); }
  for (let i = 0; i < 3072; i++) { const x = i / (255 * 8); c[i] = Math.min(65535, Math.round(32768 * (x < 0.008856 ? x * 7.787 + 0.13793103448275862 : Math.cbrt(x)))); }
  LABT.M = Int32Array.from(m.map((v, i) => Math.round(4096 * v * w[(i / 3) | 0]))); LABT.c = c; LABT.g = g; return LABT;
}
function labOf(r, gg, b, o) { const T = labTab(), g = T.g, c = T.c, M = T.M, R = g[r], G = g[gg], B = g[b], X = c[(R * M[0] + G * M[1] + B * M[2] + 2048) >> 12], Y = c[(R * M[3] + G * M[4] + B * M[5] + 2048) >> 12], Z = c[(R * M[6] + G * M[7] + B * M[8] + 2048) >> 12];
  const L = (296 * Y - 1336934 + 16384) >> 15, A = (500 * (X - Y) + 4194304 + 16384) >> 15, Bb = (200 * (Y - Z) + 4194304 + 16384) >> 15; o[0] = L < 0 ? 0 : L > 255 ? 255 : L; o[1] = A < 0 ? 0 : A > 255 ? 255 : A; o[2] = Bb < 0 ? 0 : Bb > 255 ? 255 : Bb; }
function labSamp(rgb, longSide) {
  const d = rgb.data, cols = rgb.cols, rows = rgb.rows, n = rgb.channels(), sc = Math.min(1, longSide / Math.max(cols, rows)), W = Math.round(cols * sc), H = Math.round(rows * sc), q = 1 / sc / 3, o = new Int32Array(3);
  const raw = (x, y) => { const X = (Math.round(clamp(x, 0, W - 1)) + 0.5) * cols / W - 0.5, Y = (Math.round(clamp(y, 0, H - 1)) + 0.5) * rows / H - 0.5; let r = 0, g = 0, b = 0;
    for (let j = -1; j <= 1; j++) { const yi = Math.min(Math.max((Y + j * q + 0.5) | 0, 0), rows - 1) * cols; for (let i = -1; i <= 1; i++) { const p = (yi + Math.min(Math.max((X + i * q + 0.5) | 0, 0), cols - 1)) * n; r += d[p]; g += d[p + 1]; b += d[p + 2]; } }
    labOf(((r + 4) / 9) | 0, ((g + 4) / 9) | 0, ((b + 4) / 9) | 0, o); };
  return { sc, W, H, D: Math.max(W, H), at: (x, y) => { raw(x, y); return [o[0] * 0.6, o[1], o[2]]; }, Lat: (x, y) => { raw(x, y); return o[0]; }, inImg: (p) => p[0] >= 1 && p[1] >= 1 && p[0] <= W - 2 && p[1] <= H - 2 };
}
// 어둡거나 뿌옇게 찍힌 사진만 종이 밝기를 보통 사진과 같게 늘림. 종이 · 재봉선 · 글 상자를 찾을 때만 씀 - 결과는 원래 사진에서
function fitTab(m) {
  const d = m.data, cols = m.cols, rows = m.rows, ch = m.channels(), h = new Int32Array(256), st = Math.max(1, (Math.max(cols, rows) / 160) | 0); let n = 0, s = 0, lo = 0, hi = 0;
  for (let y = st >> 1; y < rows; y += st) for (let x = st >> 1; x < cols; x += st) { const p = ch * (y * cols + x); h[Math.max(d[p], d[p + 1], d[p + 2])]++; n++; }
  for (let i = 0; i < 256; i++) { s += h[i]; if (s <= 0.01 * n) lo = i + 1; if (s <= 0.98 * n) hi = i + 1; }
  self.FIT_LOG = { on: 0, lo, hi }; if (self.NO_FITR || !(hi < 175 && hi - lo > 12)) return null;
  const b = Math.min(lo, 0.5 * hi), k = Math.min(4, 222 / Math.max(1, hi - b)), T = new Uint8Array(256); for (let i = 0; i < 256; i++) { const v = (i - b) * k; T[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v); } self.FIT_LOG.on = 1; return T;
}
function fitRange(rgb) { const T = fitTab(rgb); if (!T) return rgb; const out = new CV.Mat(rgb.rows, rgb.cols, CV.CV_8UC3), o = out.data, e = rgb.data; for (let i = 0; i < e.length; i++) o[i] = T[e[i]]; return out; }   // (맞췄으면 새 사본, 아니면 그대로 돌려줌)
function imreadFit(c) { const m = CV.imread(c), T = fitTab(m); if (T) { const e = m.data; for (let i = 0; i < e.length; i += 4) { e[i] = T[e[i]]; e[i + 1] = T[e[i + 1]]; e[i + 2] = T[e[i + 2]]; } } return m; }   // (캔버스에서 읽되 어두우면 맞춘 것으로)
// 종이와 글자의 밝기 차이(쪽마다, 어두운 종이에 밝은 글이면 반대로 잼)
function toneOf(h, n) { const T = { gap: 0, paper: 0, inv: false }; if (!n) return T; let s = 0, q0 = 0, q25 = 0, q50 = 0, q75 = 0, q1 = 0;
  for (let i = 0; i < 256; i++) { s += h[i]; if (s <= n * 0.005) q0 = i; if (s <= n * 0.25) q25 = i; if (s <= n * 0.5) q50 = i; if (s <= n * 0.75) q75 = i; if (s <= n * 0.995) q1 = i; }
  T.inv = q1 - q50 >= 25 && q1 - q50 > 1.5 * (q50 - q0); T.gap = T.inv ? q1 - q25 : q75 - q0; T.paper = T.inv ? q25 : q75; return T; }
function inkGap(px, q) {
  const { data: D, cols, rows } = px, ch = px.ch || px.channels(), h = [new Int32Array(256), new Int32Array(256)], n = [0, 0], [a, b, c, d] = q;
  for (let y = 0; y < 100; y++) { const v = 0.1 + 0.8 * (y + 0.5) / 100; for (let x = 0; x < 180; x++) { const u = 0.07 + 0.86 * (x + 0.5) / 180, X = (1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), Y = (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1]), xi = X | 0, yi = Y | 0;
    if (xi < 0 || yi < 0 || xi >= cols || yi >= rows) continue; const k = u >= 0.5 ? 1 : 0; h[k][D[(yi * cols + xi) * ch + 1]]++; n[k]++; } }
  const t = [toneOf(h[0], n[0]), toneOf(h[1], n[1])], gap = Math.max(0, t[0].gap, t[1].gap), paper = Math.max(0, t[0].paper, t[1].paper);
  return { gap, paper, t, seamTh: gap >= 25 ? Math.max(1, 0.03 * gap) : Math.max(1, 0.02 * paper), textTh: gap >= 25 ? 0.10 * gap : 0.07 * paper };
}
// 글이 사진 끝에서 잘렸는지: 재봉선(a→b)에서 바깥으로 사진 끝까지. 글 있는 띠 수 · 사진 끝에 닿은 띠 수 · 보이는 폭
function cutText(rgb, a, b, inside, cell, th) {
  const R = { tx: 0, hit: 0, vis: 0, inv: false }, H = 240, L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 20 || cell <= 0) return R; const cols = rgb.cols, rows = rgb.rows, D = rgb.data, d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; let n = [-d[1], d[0]]; if ((inside[0] - a[0]) * n[0] + (inside[1] - a[1]) * n[1] > 0) n = [-n[0], -n[1]];
  const dist = (p) => { let t = 1e9; if (n[0] < -1e-9) t = Math.min(t, (p[0] - 1) / -n[0]); if (n[0] > 1e-9) t = Math.min(t, (cols - 2 - p[0]) / n[0]); if (n[1] < -1e-9) t = Math.min(t, (p[1] - 1) / -n[1]); if (n[1] > 1e-9) t = Math.min(t, (rows - 2 - p[1]) / n[1]); return Math.max(0, t); };
  const last = new Int32Array(H), P0 = [], vis = []; let K = 0; for (let y = 0; y < H; y++) { const v = 0.1 + 0.8 * (y + 0.5) / H; P0.push([a[0] + d[0] * L * v, a[1] + d[1] * L * v]); const Dd = dist(P0[y]); vis.push(Dd); last[y] = (Dd / cell) | 0; K = Math.max(K, last[y]); } R.vis = median(vis); if (K < 20 || K > 4000) return R;
  const Em = CV.Mat.zeros(H, K, CV.CV_8U), V = new Uint8Array(H * K), h = new Int32Array(256), cum = new Int32Array(K + 2); let nh = 0;
  for (let y = 0; y < H; y++) { const N = last[y], g = y * K, px = P0[y][0], py = P0[y][1]; for (let i = 0; i < N; i++) { let t = 0; for (let k = 0; k < 3; k++) { const o = (i + (k + 0.5) / 3) * cell, X = Math.min(Math.max((px + n[0] * o) | 0, 0), cols - 1), Y = Math.min(Math.max((py + n[1] * o) | 0, 0), rows - 1); t += D[(Y * cols + X) * 3 + 1]; } const v = (t / 3) | 0; V[g + i] = v; if (i >= 20 && i < 0.95 * N) { h[v]++; nh++; } } }
  const T = toneOf(h, nh); R.inv = T.inv; if (T.inv) th = 0.10 * T.gap;   // 어두운 종이에 밝은 글: 둘레보다 밝은 것을 글로
  { const E = Em.data; for (let y = 0; y < H; y++) { const N = last[y], g = y * K; cum[0] = 0; for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + V[g + i];
    for (let i = 0; i < N; i++) { const p = Math.max(0, i - 12), r = Math.min(N, i + 13); E[g + i] = (T.inv ? (V[g + i] - th) * (r - p) > cum[r] - cum[p] : (V[g + i] + th) * (r - p) < cum[r] - cum[p]) ? 1 : 0; } } }
  const S = (w, hh) => CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(w, hh)), k1 = S(3, 1), k2 = S(1, 11), k3 = S(3, 3), fat = new CV.Mat(), lng = new CV.Mat(); CV.dilate(Em, fat, k1); CV.morphologyEx(fat, lng, CV.MORPH_OPEN, k2); CV.dilate(lng, lng, k3);   // 세로로 길게 이어진 것(종이 가장자리 · 표 세로줄)은 글이 아님
  const E = Em.data, G = lng.data; for (let y = 0; y < H; y += 4) { let ink = 0, hit = false; for (let j = y; j < y + 4; j++) { let t = -99; const N = last[j]; for (let i = 12; i < N; i++) if (E[j * K + i] && !G[j * K + i]) { ink++; t = i; } if (N - 1 - t <= 6) hit = true; } if (ink >= 2) { R.tx++; if (hit) R.hit++; } }
  k1.delete(); k2.delete(); k3.delete(); fat.delete(); lng.delete(); Em.delete(); return R;
}
// 그 쪽을 살릴지: 글이 있으면 사진 끝에 닿은 글 25% 밑, 글이 거의 없으면 보이는 폭이 반대쪽의 75% 이상
const keepCut = (c, own) => c.tx >= 20 ? c.hit < 0.25 * c.tx && c.vis >= 0.5 * own : c.vis >= 0.75 * own;
// 재봉선: 책 폭 25~75% 를 400칸 x 100줄로 읽어 흑백으로 만든 뒤, 세로로 가장 길게 이어진 줄. 모든 값이 책 크기의 비율
function seamLine(rgb, q) {
  const ig = inkGap(rgb, q), th16 = Math.floor(ig.seamTh * 16 + 0.5), W = 400, H = 100, PAD = 224, R0 = 5, R1 = 95, N = R1 - R0, TM = 200, WP = W + 2 * PAD, lg = { score: 0, tried: 0, table: 0, endT: 0, endB: 0, ok: false, line: null };
  const G = new Uint8Array(W * H), E = new Uint8Array(H * WP), Dv = new Uint8Array(W * H), [a, b, c, d] = q, D = rgb.data, cols = rgb.cols, rows = rgb.rows, cum = new Int32Array(W + 1), raw = new Uint8Array(W + 2);
  for (let y = 0; y < H; y++) { const v = (y + 0.5) / H, lx = (1 - v) * a[0] + v * d[0], ly = (1 - v) * a[1] + v * d[1], rx = (1 - v) * b[0] + v * c[0], ry = (1 - v) * b[1] + v * c[1], sx = (rx - lx) * 0.5 / (W * 3), sy = (ry - ly) * 0.5 / (W * 3);
    let fx = Math.floor((lx + (rx - lx) * 0.25 + sx * 0.5) * 65536 + 0.5), fy = Math.floor((ly + (ry - ly) * 0.25 + sy * 0.5) * 65536 + 0.5); const dx = Math.floor(sx * 65536 + 0.5), dy = Math.floor(sy * 65536 + 0.5), g = y * W; cum[0] = 0;
    for (let i = 0; i < W; i++) { let t = 0; for (let k = 0; k < 3; k++) { const X = Math.min(Math.max(fx >> 16, 0), cols - 1), Y = Math.min(Math.max(fy >> 16, 0), rows - 1); t += D[(Y * cols + X) * 3 + 1]; fx += dx; fy += dy; } const w = (t / 3) | 0; G[g + i] = w; cum[i + 1] = cum[i] + w; }
    const e = y * WP + PAD; for (let i = 0; i < W; i++) { const p = Math.max(0, i - 12), r = Math.min(W, i + 13); raw[i + 1] = (G[g + i] * 16 + th16) * (r - p) < (cum[r] - cum[p]) * 16 ? 1 : 0; Dv[g + i] = (i < 2 || i >= W - 2) ? 0 : Math.min(25, Math.abs(G[g + i + 2] - G[g + i - 2])); }
    for (let i = 0; i < W; i++) E[e + i] = raw[i] | raw[i + 1] | raw[i + 2]; }
  const on = (y, x) => x >= 0 && x < W && E[y * WP + PAD + x], bs = new Uint8Array(W), bt = new Int32Array(W), s = new Uint8Array(W);
  const E4 = [0, 1, 2, 3].map((k) => { const u = new Uint8Array((H * WP + 7) & ~3); u.set(k ? E.subarray(k) : E); return new Uint32Array(u.buffer); }), s4 = new Uint32Array(s.buffer), W4 = W >> 2;   // (네 칸을 한 번에 더함: 한 칸의 합은 90 이하라 넘치지 않음)
  for (let t = -TM; t <= TM; t += 2) { s4.fill(0); for (let y = 0; y < N; y++) { const e = (y + R0) * WP + PAD + Math.floor(t * y / (N - 1) + 0.5), v = E4[e & 3], b = e >> 2; for (let x = 0; x < W4; x++) s4[x] += v[b + x]; }
    const at = Math.abs(t); for (let x = 0; x < W; x++) if (s[x] > bs[x] || (s[x] === bs[x] && at < Math.abs(bt[x]))) { bs[x] = s[x]; bt[x] = t; } }
  for (let it = 0; it < 12; it++) {
    let bx = 0; for (let x = 1; x < W; x++) if (bs[x] > bs[bx]) bx = x; if (!it) lg.score = bs[bx] / N; if (bs[bx] < 0.75 * N) return lg; lg.tried++; const top = bs[bx];
    let db = -1, A = bx, C = bx + bt[bx];   // 자리: 둘레 12칸에서 밝기가 가장 급히 꺾이는 줄
    for (let p = Math.max(3, bx - 12); p < Math.min(W - 3, bx + 13); p++) for (let r = Math.max(3, bx + bt[bx] - 12); r < Math.min(W - 3, bx + bt[bx] + 13); r++) { let k = 0, z = 0, f = p * 65536 + 32768; const st = Math.trunc((r - p) * 65536 / (N - 1)); for (let y = 0; y < N; y++, f += st) { const X = f >> 16; k += E[(y + R0) * WP + PAD + X]; z += Dv[(y + R0) * W + X]; } if (k * 5 >= top * 4 && z > db) { db = z; A = p; C = r; } }
    // 표의 세로줄: 줄이 끝난 뒤에도 흰 종이가 위아래 모두 남음
    const xa = (y) => Math.min(W - 16, Math.max(15, Math.floor(bx + bt[bx] * (y - R0) / (N - 1) + 0.5))), mean = (y, x0, x1) => { let t = 0; for (let x = x0; x < x1; x++) t += G[y * W + x]; return t / (x1 - x0); };
    const lf = [], rt = []; for (let y = 0; y < H; y++) { lf.push(mean(y, xa(y) - 14, xa(y) - 6)); rt.push(mean(y, xa(y) + 6, xa(y) + 14)); } const Ll = median(lf.slice(R0, R1)), Lr = median(rt.slice(R0, R1));
    const rest = (flip) => { let n = 0; for (let i = 0; i < 15; i++) { const at = (j) => flip ? H - 1 - j : j; if (on(at(i), xa(at(i))) && on(at(i + 1), xa(at(i + 1))) && on(at(i + 2), xa(at(i + 2)))) break; const y = at(i); if (!on(y, xa(y)) && lf[y] >= 0.85 * Ll && rt[y] >= 0.85 * Lr) n++; } return n; };
    lg.endT = rest(false); lg.endB = rest(true); if (lg.endT > 2 && lg.endB > 2) { lg.table++; for (let x = Math.max(0, bx - 8); x < Math.min(W, bx + 9); x++) bs[x] = 0; continue; }
    lg.score = top / N; const at = (x, v) => { const u = 0.25 + 0.5 * (x + 0.5) / W; return [(1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])]; };
    const v0 = (R0 + 0.5) / H, v1 = (R1 - 0.5) / H, sl = (C - A) / (v1 - v0); lg.line = [at(A - sl * v0, 0), at(C + sl * (1 - v1), 1)]; lg.ok = true; return lg;
  }
  return lg;
}
// 옆쪽을 붙인 길에서도 가운데 줄은 새 재봉선으로: 두 끝을 그 줄 위로 옮김 (못 찾으면 null)
function seamFix(rgb, q, g) { const lg = seamLine(rgb, orderQuad(q)); if (!lg.ok) return null; const [s0, s1] = lg.line, dx = s1[0] - s0[0], dy = s1[1] - s0[1], L2 = dx * dx + dy * dy; return g.map((p) => { const t = ((p[0] - s0[0]) * dx + (p[1] - s0[1]) * dy) / L2; return [s0[0] + dx * t, s0[1] + dy * t]; }); }
// (12-23 사용자) 옆변 바로잡기: 네모의 위 · 아래 변은 그대로 두고 옆변 둘레(폭의 ±절반)에서 재봉선을 찾아, 옆변이 어긋났으면 그 줄로 옮김.
// 서로 확인: 줄은 네모의 위아래를 75% 넘게 이어야 하고(seamLine) 양옆이 모두 종이여야 함(자 · 책 끝은 떨어짐). 옮긴 네모는 옆변끼리 더 나란해야 함. 양쪽에 다 있으면 바깥에 글이 있는 쪽이 재봉선.
// 돌려줌: { hit 옮김, near 이미 가까움, side 재봉선이 있는 옆변(0 왼 · 1 오른, 없으면 -1), q 고친 네모, nq 그 줄에 딱 맞춘 네모 }
function sideSeam(rgb, q) {
  const o = orderQuad(q), I = labSamp(rgb, 800), sc = I.sc, R = { hit: false, near: false, side: -1, q, nq: null };
  const ang = (a, b) => Math.atan2(b[0] - a[0], b[1] - a[1]) * 57.29577951308232, skew = (k) => Math.abs(ang(k[0], k[3]) - ang(k[1], k[2]));
  const cross = (a, b, c, d) => { const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]); if (Math.abs(den) < 1e-9) return null; const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; };
  const on = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], uOf = (a, b, p) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; return L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; };
  const s0 = skew(o), wd = Math.hypot((o[1][0] + o[2][0] - o[0][0] - o[3][0]) / 2, (o[1][1] + o[2][1] - o[0][1] - o[3][1]) / 2); if (wd < 40) return R; const F = [null, null], D = rgb.data, cols = rgb.cols, rows = rgb.rows;
  for (let s = 0; s < 2; s++) {
    let c0 = s, c1 = s;                              // 찾는 폭의 가운데: 그 옆변. 옆변이 많이 비스듬하면 반대쪽 옆변과 나란하게 세운 줄
    if (s0 > 5) { const m = on(on(o[0], o[1], s), on(o[3], o[2], s), 0.5), rT = o[s ? 0 : 1], rB = o[s ? 3 : 2], m2 = [m[0] + (rB[0] - rT[0]), m[1] + (rB[1] - rT[1])], T = cross(o[0], o[1], m, m2), B = cross(o[3], o[2], m, m2); if (T && B) { c0 = uOf(o[0], o[1], T); c1 = uOf(o[3], o[2], B); } }
    const lg = seamLine(rgb, [on(o[0], o[1], c0 - 1), on(o[0], o[1], c0 + 1), on(o[3], o[2], c1 + 1), on(o[3], o[2], c1 - 1)]); if (!lg.ok) continue; const l = lg.line;
    const T = cross(o[0], o[1], l[0], l[1]), B = cross(o[3], o[2], l[0], l[1]); if (!T || !B) continue; let uT = uOf(o[0], o[1], T), uB = uOf(o[3], o[2], B); if (s) { uT = 1 - uT; uB = 1 - uB; }
    if (Math.min(uT, uB) > 0.15) continue;         // 네모 안쪽 줄 = 펼침면의 가운데 줄(지금 길이 맡음)
    const ins = []; for (let u = 0.5; u <= 0.91; u += 0.05) for (let v = 0.15; v <= 0.86; v += 0.05) { const w = s ? 1 - u : u, p = on(on(o[0], o[1], w), on(o[3], o[2], w), v); ins.push(I.at(p[0] * sc, p[1] * sc)); } const pp = [0, 1, 2].map((k) => median(ins.map((x) => x[k])));
    const L = Math.hypot(B[0] - T[0], B[1] - T[1]); if (L < 20) continue; const n = [(B[1] - T[1]) / L, -(B[0] - T[0]) / L], pr = [0, 0];   // n = 오른쪽
    for (let z = 0; z < 2; z++) { let k = 0, m = 0; for (let v = 0.1; v <= 0.91; v += 0.04) for (let d = 0.05; d <= 0.131; d += 0.02) { const b = on(T, B, v), e = (z ? d : -d) * wd, p = [b[0] + n[0] * e, b[1] + n[1] * e]; if (p[0] < 1 || p[1] < 1 || p[0] > cols - 2 || p[1] > rows - 2) continue; const c = I.at(p[0] * sc, p[1] * sc); m++; if (Math.abs(c[1] - pp[1]) < 10 && Math.abs(c[2] - pp[2]) < 12 && c[0] > pp[0] - 45 && c[0] < pp[0] + 25) k++; } pr[z] = m > 20 ? k / m : 0; }
    if (Math.min(pr[0], pr[1]) < 0.6) continue;
    let hit = 0, rw = 0; const nn = s ? n : [-n[0], -n[1]], M = 60, g = new Int32Array(M);                           // 줄 바깥(8~32%)에 글이 있나: 가로 한 줄에서 밝기가 여러 번 오르내리는 줄의 몫
    for (let y = 0; y < 90; y++) { const b = on(T, B, 0.1 + 0.8 * (y + 0.5) / 90); let cnt = 0, mx = 0; for (let x = 0; x < M; x++) { const d = (0.08 + 0.24 * x / M) * wd, X = (b[0] + nn[0] * d) | 0, Y = (b[1] + nn[1] * d) | 0; if (X < 1 || Y < 1 || X > cols - 2 || Y > rows - 2) break; g[cnt++] = D[(Y * cols + X) * 3 + 1]; mx = Math.max(mx, g[cnt - 1]); }
      if (cnt < 20) continue; rw++; let turns = 0, dir = 0, last = g[0]; const th = Math.max(8, (mx / 12) | 0); for (let x = 1; x < cnt; x++) { if (g[x] > last + th && dir !== 1) { dir = 1; turns++; last = g[x]; } else if (g[x] < last - th && dir !== -1) { dir = -1; turns++; last = g[x]; } else if ((dir === 1 && g[x] > last) || (dir === -1 && g[x] < last)) last = g[x]; } if (turns * 60 >= 6 * cnt) hit++; }
    if (!(rw > 20 && hit / rw >= 0.1)) continue;   // 바깥에 글이 없으면 옆쪽이 아니라 책상 위 다른 종이일 수 있음
    const nq = o.map((p) => p.slice()); if (s) { nq[1] = T; nq[2] = B; } else { nq[0] = T; nq[3] = B; } F[s] = { nq, sk: skew(nq), dv: Math.max(Math.abs(uT), Math.abs(uB)), ev: rw > 20 ? hit / rw : 0 };
  }
  const [a, b] = F, s = a && b ? (Math.abs(a.ev - b.ev) > 0.1 ? (a.ev > b.ev ? 0 : 1) : (a.dv < 0.06 || b.dv < 0.06 ? -1 : (a.sk <= b.sk ? 0 : 1))) : a ? 0 : b ? 1 : -1; if (s < 0) return R;
  const f = F[s]; R.side = s; R.nq = f.nq; if (!quadShapeOk(f.nq) || f.sk > 10) return R; if (f.dv < 0.06) R.near = true; else if (s0 - f.sk >= 2 || f.dv >= 0.2) { R.q = f.nq; R.hit = true; } return R;
}
// 글이 사진 끝에서 잘린 쪽: 비트 1 왼쪽 · 2 오른쪽. 바깥 변이 사진 끝에 붙은 쪽만 봄(버리지 않고 알리기만 함). getRgb: 볼 일이 있을 때만 사진을 읽음
function cutPages(Wd, Hd, q, g, getRgb) {
  const o = orderQuad(q), md = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; let t, b; if (g) { [t, b] = g; if (t[1] > b[1]) [t, b] = [b, t]; } else { t = md(o[0], o[1]); b = md(o[3], o[2]); }
  const nr = 0.01 * Math.max(Wd, Hd), ml = md(o[0], o[3]), mr = md(o[1], o[2]), el = ml[0] < nr, er = mr[0] > Wd - 1 - nr; if (!el && !er) return 0;
  const rgb = getRgb(); try { const mg = md(t, b), wl = Math.hypot(ml[0] - mg[0], ml[1] - mg[1]), wr = Math.hypot(mr[0] - mg[0], mr[1] - mg[1]), cell = 0.0025 * Math.max(wl, wr) * (g ? 1 : 2), ig = inkGap(rgb, o); let R = 0;
    if (el) { const c = cutText(rgb, t, b, mr, cell, ig.textTh); if (c.tx >= 12 && c.hit >= 0.25 * c.tx) R |= 1; }
    if (er) { const c = cutText(rgb, t, b, ml, cell, ig.textTh); if (c.tx >= 12 && c.hit >= 0.25 * c.tx) R |= 2; } return R; } finally { rgb.delete(); }
}
// 상자 밖으로 한 줄 띠(p0-p1 에서 q0-q1 까지) 안에 글자가 있는지: 있으면 글자가 끝나는 자리(0~1), 없으면 0. 종이와 색이 다른 곳(손 · 물건)과 그 둘레는 뺌
function inkIn(px, p0, p1, q0, q1, th, light) {
  const N = 400, M = 16, G = new Uint8Array(N * M), C = new Uint8Array(N * M), { data: D, cols, rows, ch } = px;
  for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) { const v = (j + 0.5) / M, u = (i + 0.5) / N, X = (1 - v) * ((1 - u) * p0[0] + u * p1[0]) + v * ((1 - u) * q0[0] + u * q1[0]), Y = (1 - v) * ((1 - u) * p0[1] + u * p1[1]) + v * ((1 - u) * q0[1] + u * q1[1]), k = (Math.min(Math.max(Y | 0, 0), rows - 1) * cols + Math.min(Math.max(X | 0, 0), cols - 1)) * ch, r = D[k], g = D[k + 1], b = D[k + 2]; G[j * N + i] = g; C[j * N + i] = Math.max(r, g, b) - Math.min(r, g, b); }
  const c0 = median(Array.from(C)) + 30, bad = new Uint8Array(N); for (let i = 0; i < N; i++) { let n = 0; for (let j = 0; j < M; j++) if (C[j * N + i] > c0) n++; if (n >= 3) for (let k = Math.max(0, i - 10); k < Math.min(N, i + 11); k++) bad[k] = 1; }
  let ink = 0, rw = 0, last = -1; const cum = new Int32Array(N + 1); for (let j = 0; j < M; j++) { const g = j * N; for (let i = 0; i < N; i++) cum[i + 1] = cum[i] + G[g + i]; let n = 0; for (let i = 4; i < N - 4; i++) { if (bad[i]) continue; const a = Math.max(0, i - 12), b = Math.min(N, i + 13), m = (cum[b] - cum[a]) / (b - a); if (light ? G[g + i] > m + th : G[g + i] < m - th) n++; } if (n >= 3) { rw++; last = j; } ink += n; }
  return rw >= 3 && ink >= 0.003 * N * M ? (last + 1) / M : 0;
}
// 글자가 가려졌는지: 쪽을 60 x 90 칸으로 보고, 종이 색이 아닌 칸(손 · 펜 · 물건)이 쪽 가장자리에서 이어져 글 상자 안까지 들어왔으면 그 칸 수(상자 칸에 대한 %)
function coverPct(px, pg, box) {
  const W = 60, H = 90, { data: D, cols, rows, ch } = px, C = new Int32Array(3 * W * H), o = [0, 0, 0], num = (a, b) => a - b, bil = (q, u, v) => [(1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1])], Ls = [], As = [], Bs = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = [[], [], []]; for (let j = 0; j < 5; j++) { const p = bil(pg, (x + 0.1 + 0.2 * j) / W, (y + 0.1 + 0.2 * ((j * 3) % 5)) / H), k = (Math.min(Math.max(p[1] | 0, 0), rows - 1) * cols + Math.min(Math.max(p[0] | 0, 0), cols - 1)) * ch; for (let c = 0; c < 3; c++) r[c].push(D[k + c]); }
    for (const e of r) e.sort(num); labOf(r[0][3], r[1][3], r[2][3], o); const i = 3 * (y * W + x); C[i] = o[0]; C[i + 1] = o[1]; C[i + 2] = o[2]; if (x > 8 && x < W - 8 && y > 8 && y < H - 8) { Ls.push(o[0]); As.push(o[1]); Bs.push(o[2]); } }
  const pL = percentile(Ls, 60), pA = median(As), pB = median(Bs), off = new Uint8Array(W * H), ins = new Uint8Array(W * H), vis = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) off[i] = Math.hypot(C[3 * i + 1] - pA, C[3 * i + 2] - pB) > 14 || C[3 * i] < 0.25 * pL ? 1 : 0;
  let nb = 0, n = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = bil(pg, (x + 0.5) / W, (y + 0.5) / H); let ok = 1, sg = 0; for (let i = 0; i < 4; i++) { const a = box[i], b = box[(i + 1) % 4], z = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (!sg) sg = z; else if (z * sg < 0) ok = 0; } ins[y * W + x] = ok; nb += ok; }
  const st = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x < 1 || y < 1 || x >= W - 1 || y >= H - 1) && off[y * W + x]) { st.push(y * W + x); vis[y * W + x] = 1; }
  while (st.length) { const c = st.pop(); if (ins[c]) n++; const x = c % W, y = (c / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const k = Y * W + X; if (off[k] && !vis[k]) { vis[k] = 1; st.push(k); } } }
  return nb ? 100 * n / nb : 0;
}
// 종이보다 밝은 글인지(어두운 종이): 가로 둘레 평균에서 벗어난 값의 치우침
function lightText(g) {
  const W = g.cols, H = g.rows, p = g.data, r = Math.max(8, Math.round(0.012 * Math.max(W, H))), cum = new Int32Array(W + 1), x0 = (0.06 * W) | 0, x1 = (0.94 * W) | 0; let s3 = 0, sa = 0, n = 0;
  for (let y = (0.06 * H) | 0; y < 0.94 * H; y += 4) { const k = y * W; for (let x = 0; x < W; x++) cum[x + 1] = cum[x] + p[k + x]; for (let x = Math.max(x0, r); x < Math.min(x1, W - r - 1); x += 2) { const d = p[k + x] - (cum[x + r + 1] - cum[x - r]) / (2 * r + 1), a = Math.abs(d); if (a < 4) continue; s3 += d * a * a; sa += a * a * a; n++; } }
  return (sa > 0 && n > 200 ? s3 / sa : 0) > 0.15;
}
function cornerTips(rgb, q, skip) {
  const D0 = Math.max(rgb.cols, rgb.rows), sc = Math.min(1, 1000 / D0), sm = new CV.Mat(); rsz(rgb, sm, sc);
  const lab = new CV.Mat(); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); sm.delete();
  const W = lab.cols, H = lab.rows, L = lab.data, D = Math.max(W, H), out = [], log = [];
  const at = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [L[i] * 0.6, L[i + 1], L[i + 2]]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const u = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
  const Q = q.map((p) => [p[0] * sc, p[1] * sc]);
  for (let i = 0; i < 4; i++) {
    const c = Q[i], keep = (why) => { log.push(why); out.push(q[i]); };
    if (skip && skip.includes(i)) { keep("gutter"); continue; }   // 책스캔: the page edge there curls into the binding, no tip to follow
    if (c[0] < 0.01 * D || c[1] < 0.01 * D || c[0] > W - 1 - 0.01 * D || c[1] > H - 1 - 0.01 * D) { keep("edge"); continue; }
    const sides = [Q[(i + 3) % 4], Q[(i + 1) % 4]].map((p) => u([p[0] - c[0], p[1] - c[1]]));
    const inS = []; for (let a = 0.025; a <= 0.07; a += 0.009) for (let b = 0.025; b <= 0.07; b += 0.009) inS.push(at(c[0] + (sides[0][0] * a + sides[1][0] * b) * D, c[1] + (sides[0][1] * a + sides[1][1] * b) * D));
    const paper = [0, 1, 2].map((k) => median(inS.map((v) => v[k]))), spread = percentile(inS.map((v) => dist(v, paper)), 80), need = Math.max(12, 2.5 * spread);
    // the edge step at p across normal n (n into the page), best offset within +-w of o0
    // (the inside of a followed edge must be this very paper: a light wall or a second sheet beside it is not)
    const stepAt = (p, n, o0, w, inMax = need) => { let best = 0, bo = o0;
      for (let o = o0 - w; o <= o0 + w; o++) { let ins = 0, outs = 0;
        for (const e of [2, 3, 4]) { ins += dist(at(p[0] + n[0] * (o + e), p[1] + n[1] * (o + e)), paper); outs += dist(at(p[0] + n[0] * (o - e), p[1] + n[1] * (o - e)), paper); }
        const st = (outs - ins) / 3; if (st > best && ins / 3 < inMax) { best = st; bo = o; } }
      return [best, bo]; };
    // how clearly each side's own edge is there at the corner: a side whose edge stands right at the corner closes
    // it - the other side does not run on past it (a book page's corner against the stack of pages beside it)
    const nOf = (k) => { const d = sides[k], other = sides[1 - k]; let n = [-d[1], d[0]]; if (n[0] * other[0] + n[1] * other[1] < 0) n = [-n[0], -n[1]]; return n; };
    const atCorner = [0, 1].map((k) => stepAt([c[0] + sides[k][0] * 0.02 * D, c[1] + sides[k][1] * 0.02 * D], nOf(k), 0, Math.round(0.01 * D), Math.max(self.TIP_INMAX || 8, 1.5 * spread))[0]);
    const ends = [];
    for (let k = 0; k < 2; k++) {
      if (atCorner[1 - k] >= (self.TIP_CLOSE || 0.5) * need) { ends.push(null); continue; }
      const d = sides[k], other = sides[1 - k];
      let n = [-d[1], d[0]]; if (n[0] * other[0] + n[1] * other[1] < 0) n = [-n[0], -n[1]];
      // the edge must be there at the corner itself (a little way in along the side) to be followed out
      const s0 = stepAt([c[0] + d[0] * 0.02 * D, c[1] + d[1] * 0.02 * D], n, 0, Math.round(0.01 * D));
      if (s0[0] < need) { ends.push(null); continue; }
      let p = [c[0] + d[0] * 0.02 * D + n[0] * s0[1], c[1] + d[1] * 0.02 * D + n[1] * s0[1]], dir = [-d[0], -d[1]], nn = n, last = null, miss = 0, h = Math.max(2, 0.005 * D), went = 0; const insideD = [];
      while (went < 0.14 * D) {
        const q2 = [p[0] + dir[0] * h, p[1] + dir[1] * h]; went += h;
        const [st, o] = stepAt(q2, nn, 0, Math.max(2, Math.round(0.004 * D)), Math.max(self.TIP_INMAX || 8, 1.5 * spread));
        if (st < need) { if (++miss >= 2) break; p = q2; continue; }
        miss = 0; const np = [q2[0] + nn[0] * o, q2[1] + nn[1] * o];
        insideD.push(dist(at(np[0] + nn[0] * 5, np[1] + nn[1] * 5), paper));
        const nd = u([np[0] - p[0], np[1] - p[1]]);
        if (nd[0] * -d[0] + nd[1] * -d[1] < Math.cos(25 * Math.PI / 180)) break;      // a sharp turn: another edge, not this one running on
        dir = u([dir[0] * 0.7 + nd[0] * 0.3, dir[1] * 0.7 + nd[1] * 0.3]); nn = [-dir[1], dir[0]]; if (nn[0] * n[0] + nn[1] * n[1] < 0) nn = [-nn[0], -nn[1]];
        p = np; last = np;
      }
      const runOut = last ? (last[0] - c[0]) * -d[0] + (last[1] - c[1]) * -d[1] : 0;   // how far past the corner along this side
      // the paper it runs on along is this sheet's own paper all the way (not a stack of pages of nearly its colour)
      const same = insideD.length && median(insideD) <= Math.max(3.5, 1.3 * spread);
      ends.push(last && runOut > 0.012 * D && same ? { p: last, run: runOut } : null);
    }
    const e = ends.filter(Boolean).sort((a, b) => b.run - a.run)[0];
    if (!e) { keep("ends here"); continue; }
    const tip = e.p, mv = Math.hypot(tip[0] - c[0], tip[1] - c[1]);
    log.push("tip " + (mv / D * 100).toFixed(1) + "%");
    out.push([tip[0] / sc, tip[1] / sc]);
  }
  lab.delete(); self.TIP_LOG = log;
  return out;
}
function thumb16(c) {                                     // a 16 x 16 grey thumbnail: which way up a photo was opened
  const t = new OffscreenCanvas(16, 16), x = t.getContext("2d", { willReadFrequently: true }); x.drawImage(c, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data, g = new Uint8Array(256); for (let i = 0; i < 256; i++) g[i] = (d[4 * i] * 77 + d[4 * i + 1] * 150 + d[4 * i + 2] * 29) >> 8; return g;
}
/* 문서: which way up the page lies, on the small squared-up copy and the lines already found there.
   On its side (lines run down the page): the lightness swings little going down, and turned a quarter the page shows
   many more lines across (8 or more, 2.5 times as many). Which quarter, and upside down, are told by two things that
   hold for Korean and English pages set left to right: lines start at one left edge and end raggedly on the right, and
   full stops and commas sit low on a line; on its side also by the letters themselves (Hangul puts more ink in the left
   half of a letter). Only a clear answer turns the page: an unsure one leaves it as photographed. */
function inkPieces(ink, W, H) { const m = u8Mat(ink, W, H), cc = ccStats(m); m.delete(); return cc; }   // (the mask given back)
function orientAxis(ink, W, H) {                         // > 1: lines across, < 1: lines down
  const cv = (rowsDown) => { let s2 = 0, n = 0; const A = rowsDown ? H : W, B = rowsDown ? W : H, strips = 8;
    for (let k = 0; k < strips; k++) { const b0 = Math.round(B * (0.08 + 0.84 * k / strips)), b1 = Math.round(B * (0.08 + 0.84 * (k + 1) / strips)), pr = [];
      for (let a = Math.round(0.06 * A); a < 0.94 * A; a++) { let m = 0; if (rowsDown) { const o = a * W; for (let b = b0; b < b1; b++) if (ink[o + b]) m++; } else for (let b = b0; b < b1; b++) if (ink[b * W + a]) m++; pr.push(m); }
      const mean = pr.reduce((x, y) => x + y, 0) / pr.length; if (mean < 0.02 * (b1 - b0)) continue;
      const sd = Math.sqrt(pr.reduce((x, y) => x + (y - mean) ** 2, 0) / pr.length); s2 += sd / mean; n++; }
    return n ? s2 / n : 0; };
  const down = cv(true), acr = cv(false); return acr > 0 ? down / acr : 1;
}
const longLines = (d, W) => d.tlines.filter((g) => g.p.length >= 4 && g.p[g.p.length - 1] - g.p[0] > 0.12 * W);
function orientCues(d, ink, W, H, cc0) {                 // > 0: the right way up; < 0: upside down (cc0: the ink's pieces, if counted already)
  const xh = d.xh, rows = longLines(d, W).map((g) => ({ x0: g.p[0], x1: g.p[g.p.length - 1], at: (x) => { let i = 0; while (i < g.p.length - 2 && g.p[i + 1] < x) i++; return g.c[i] + (g.c[i + 1] - g.c[i]) * (x - g.p[i]) / ((g.p[i + 1] - g.p[i]) || 1); } }));
  if (rows.length < 3) return { n: rows.length, score: 0 };
  const mL = percentile(rows.map((r) => r.x0), 15), mR = percentile(rows.map((r) => r.x1), 85);
  const gR = rows.filter((r) => mR - r.x1 > 4 * xh).length, gL = rows.filter((r) => r.x0 - mL > 4 * xh).length, para = (gR - gL) / Math.max(4, gR + gL);
  const cc = cc0 || inkPieces(ink, W, H), S = cc.S; let lo = 0, hi = 0;
  for (let c = 1; c < cc.n; c++) { const w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (w > 0.35 * xh || h > 0.35 * xh || a < 3 || a < 0.4 * w * h) continue;
    const cx = S[5 * c] + w / 2, cy = S[5 * c + 1] + h / 2; for (const r of rows) { if (cx < r.x0 - xh || cx > r.x1 + xh) continue; const dy = (cy - r.at(cx)) / xh; if (Math.abs(dy) > 0.8) continue; if (dy > 0.2) lo++; else if (dy < -0.2) hi++; break; } }
  if (!cc0) del(cc.lab, cc.st);
  const punct = (lo - hi) / Math.max(10, lo + hi);
  return { n: rows.length, para: +para.toFixed(2), punct: +punct.toFixed(2), score: para + punct, lo, hi, gR, gL };
}
function glyphTilt(ink, W, H, lr, cc0) {                 // letters' ink: top half against bottom half (lr: left half against right half)
  const cc = cc0 || inkPieces(ink, W, H), S = cc.S, L = [];
  for (let c = 1; c < cc.n; c++) { const x = S[5 * c], y = S[5 * c + 1], w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (h < 5 || h > H / 12 || w > W / 8 || a < 8) continue; L.push([x, y, w, h]); }
  if (!cc0) del(cc.lab, cc.st); if (L.length < 30) return 0;
  const hs = L.map((l) => (lr ? l[2] : l[3])).sort((a, b) => a - b), hm = hs[hs.length >> 1]; let t = 0, b = 0;
  for (const [x, y, w, h] of L) { const e = lr ? w : h; if (e < 0.6 * hm || e > 1.6 * hm) continue;
    if (lr) { const xm = x + (w - 1) / 2; for (let yy = y; yy < y + h; yy++) { const o = yy * W; for (let xx = x; xx < x + w; xx++) if (xx !== xm && ink[o + xx]) { if (xx < xm) t++; else b++; } } }
    else { const ym = y + (h - 1) / 2; for (let yy = y; yy < y + h; yy++) { if (yy === ym) continue; const o = yy * W; let n = 0; for (let xx = x; xx < x + w; xx++) if (ink[o + xx]) n++; if (yy < ym) t += n; else b += n; } } }
  return (t - b) / Math.max(1, t + b);
}
// printed Hangul puts more ink in the right half of a letter (the long vowel strokes): turned on its side that half is
// at the top or the bottom, upside down it is on the left. Handwriting does not keep to it, so the lines' cues can overrule.
function orientInk(img, xh) {                          // the ink of a page copy (xh: letter height, else measured as detect does)
  const W = img.cols, H = img.rows, gray = new CV.Mat(); CV.cvtColor(img, gray, CV.COLOR_RGB2GRAY);
  const x = xh || textHeight(inkMask(gray), W, H), ink = inkMask(gray, x); gray.delete(); return { ink, xh: x };
}
// on its side: which quarter (0, 90 or 270 degrees to turn clockwise). nAf: the page's long lines as it lies (counted
// only when needed). Done before the first full-size look, so a page on its side is turned before its lines are found.
function docSide(img, nAf) {
  // which way the lines run, from a plain ink mask (the letters' size is measured only when the page may lie on its side)
  const W = img.cols, H = img.rows, gray = new CV.Mat(); CV.cvtColor(img, gray, CV.COLOR_RGB2GRAY);
  const ink0 = inkMask(gray), ax = orientAxis(ink0, W, H), log = { ax: +ax.toFixed(2) }; let deg = 0;
  const turned = (m, code) => { const o = new CV.Mat(); CV.rotate(m, o, code); return o; };
  if (ax >= (self.OR_AX ?? 1.0)) gray.delete();
  else {
    const ink = inkMask(gray, textHeight(ink0, W, H)); gray.delete();
    const iA = turned(img, CV.ROTATE_90_CLOCKWISE), dA = detect(iA), nR = longLines(dA, iA.cols).length; log.nR = nR;
    // the lines as it lies are counted only when the answer depends on them (it does not when they run clearly down,
    // or when turned there are too few lines for either test)
    const nA = self.OR_FORCE || ax < 0.7 || nR < 5 ? 0 : nAf(); log.nA = nA;
    if (self.OR_FORCE || ax < 0.7 || nR >= Math.max(8, 2.5 * nA) || (ax < 0.85 && nR >= Math.max(5, 2 * nA))) {   // on its side: which quarter
      const km = u8Mat(ink, W, H), kA = turned(km, CV.ROTATE_90_CLOCKWISE), inkA = Uint8Array.from(kA.data); km.delete(); kA.delete();
      const cA = orientCues(dA, inkA, iA.cols, iA.rows);
      const iB = turned(iA, CV.ROTATE_180), dB = detect(iB), inkB = Uint8Array.from(inkA).reverse(), cB = orientCues(dB, inkB, iB.cols, iB.rows); iB.delete();
      const diff = cA.score - cB.score, tb = glyphTilt(ink, W, H), g = tb >= 0.02 ? 1 : tb <= -0.02 ? -1 : 0;
      Object.assign(log, { side: true, sA: +cA.score.toFixed(2), sB: +cB.score.toFixed(2), tb: +tb.toFixed(3), cA: [cA.n, cA.gR, cA.gL, cA.lo, cA.hi], cB: [cB.n, cB.gR, cB.gL, cB.lo, cB.hi] });
      // the letters' tilt first (a strong opposite word from the lines leaves the page as it is); without it, the lines -
      // clearly, or a little less clearly when many marks (full stops, commas) were counted
      // (marks: a few per line, as full stops and commas are - dozens per line are the dots and accents of other scripts)
      const marks = Math.max(cA.lo + cA.hi || 0, cB.lo + cB.hi || 0), perLine = marks / Math.max(1, cA.n, cB.n);
      const pick = g ? (diff * g <= -0.8 ? 0 : g) : (Math.abs(diff) >= 1 || (Math.abs(diff) >= 0.6 && marks >= 30 && perLine <= 8) ? Math.sign(diff) : 0);
      deg = pick > 0 ? 90 : pick < 0 ? 270 : 0;
    }
    iA.delete();
  }
  log.deg = deg; return { deg, side: !!log.side || ax < 1, log };   // side: the page lies across or unsure - not looked at for upside down
}
// upside down (0 or 180), from the lines of the first look (d, on img's scale)
function docFlip(img, d, ink0) {
  const W = img.cols, H = img.rows, ink = ink0 || orientInk(img, d.xh).ink, nA = longLines(d, W).length;
  const cc = inkPieces(ink, W, H), lr = glyphTilt(ink, W, H, true, cc), c0 = nA >= 3 ? orientCues(d, ink, W, H, cc) : { score: 0 }; del(cc.lab, cc.st);
  const log = { nA, lr: +lr.toFixed(3), s0: +c0.score.toFixed(2) };
  const deg = (lr >= 0.02 && c0.score < 0.3) || (Math.abs(lr) < 0.02 && nA >= 12 && c0.para <= -0.4 && c0.punct <= -0.4) ? 180 : 0;
  log.deg = deg; return { deg, log };
}
function docOrient(img, d) {                             // (the two together, for tests) degrees to turn the page clockwise
  const s = docSide(img, () => longLines(d, img.cols).length);
  if (s.deg || s.side) return { deg: s.deg, log: s.log };
  const f = docFlip(img, d); return { deg: f.deg, log: { ...s.log, ...f.log } };
}


"use strict";
/* (v2.7.19 ① 사진 한 번만 읽기) 책 한 장을 처리하는 동안 작업본(ST.src)은 한 번만 읽고(그 화소의 사본을 줌), 쪽 펴기의 원본 해상도
   사진은 한 번만 만들어 두 쪽이 같이 씀. 처리가 끝나면 버림. 끄기 self.NO_RDC */
const RDC = { on: 0, a: null, full: null, orig: null };
function rdcStart() {
  if (self.NO_RDC || typeof CV === "undefined" || !CV || !CV.imread) return; if (RDC.on++) return;
  const f = RDC.orig = CV.imread;
  CV.imread = (c) => { if (!c || c !== ST.src) return f(c);
    const e = RDC.a; if (e && e.c === c && e.w === c.width && e.h === c.height) return e.m.clone();
    const m = f(c); if (RDC.a) RDC.a.m.delete(); RDC.a = { c, w: c.width, h: c.height, m: m.clone() }; return m; };
}
function rsz(rgb, sm, sc) {                         /* (29-⑥) 줄이기: 책 처리 중 작업본에서 온 사진이면 1000짜리를 한 번만 */
  if (RDC.on && !self.NO_RSTEP && typeof ST !== "undefined" && ST.src && rgb.cols === ST.src.width && rgb.rows === ST.src.height && rgb.type() === CV.CV_8UC3) {
    const D0 = Math.max(rgb.cols, rgb.rows), s1 = Math.min(1, 1000 / D0);
    if (s1 < 1 && (sc === s1 || (self.RSTEP_ALL && sc < s1))) {   /* 1000 그대로 쓰는 곳만(같은 결과). 640·800·900까지 줄이는 것은 시험(RSTEP_ALL): 18장 모두 바뀌고 사진 11이 옆으로 돌아 뺌 */
      const d = rgb.data, n = d.length; let fp = ""; for (let k = 0; k <= 96; k++) fp += d[Math.floor(k * (n - 1) / 96)] + ",";   // 같은 사진인지(표본 97곳)
      let e = RDC.small; if (!e || e.fp !== fp || e.w !== rgb.cols || e.h !== rgb.rows) { if (e) e.m.delete(); const m = new CV.Mat(); CV.resize(rgb, m, new CV.Size(0, 0), s1, s1, CV.INTER_AREA); e = RDC.small = { fp, w: rgb.cols, h: rgb.rows, s1, m }; }
      if (sc === e.s1) { e.m.copyTo(sm); return; }
      CV.resize(e.m, sm, new CV.Size(Math.round(rgb.cols * sc), Math.round(rgb.rows * sc)), 0, 0, CV.INTER_AREA); return;
    }
  }
  CV.resize(rgb, sm, new CV.Size(0, 0), sc, sc, CV.INTER_AREA);
}
function rdcEnd() {
  if (!RDC.on || --RDC.on) return;
  if (RDC.orig) CV.imread = RDC.orig; RDC.orig = null;
  if (RDC.a) { RDC.a.m.delete(); RDC.a = null; } if (RDC.full) { RDC.full.m.delete(); RDC.full = null; } if (RDC.small) { RDC.small.m.delete(); RDC.small = null; }
}
/* ---- 1. the 3D page model that 문서 uses for strongly bent sheets (lines bowed more than ~1.2 % of the page);
   kept exactly as released in v2.4 so 문서 does not change ---- */
/* =====================================================================
   EXPERIMENT: 3D page model.  camera (rotation, position, focal length from the photo size)
   + paper surface X(s,t) = (s + a, t + b, z) on a B-spline grid over flat page coordinates (s,t).
   Paper does not stretch: |X_s| = |X_t| = 1, X_s . X_t = 0 (soft).  Ruled lines and text lines are
   lines of constant t (horizontal) or s (vertical) on the flat page.  Fitted to the detected lines
   in the ORIGINAL photo by Levenberg-Marquardt; the per-point position along its line is eliminated
   (Schur complement).  The flat page is then rendered straight from the photo in one remap.
   ===================================================================== */
(function () {
  const S3 = { log: [] };            // (its own; the EXIF reader is the one below)
  const rod = (w) => {
    const th = Math.hypot(w[0], w[1], w[2]); if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const k0 = w[0] / th, k1 = w[1] / th, k2 = w[2] / th, c = Math.cos(th), s = Math.sin(th), v = 1 - c;
    return [c + k0 * k0 * v, k0 * k1 * v - k2 * s, k0 * k2 * v + k1 * s, k1 * k0 * v + k2 * s, c + k1 * k1 * v, k1 * k2 * v - k0 * s, k2 * k0 * v - k1 * s, k2 * k1 * v + k0 * s, c + k2 * k2 * v];
  };
  const mm3 = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; };
  function bb(x, n, L) {                                 // uniform cubic B-spline: index, weights, d/dx weights
    const seg = n - 3, u = clamp(x / L * seg, 0, seg - 1e-9), i = Math.floor(u), t = u - i, k = seg / L;
    return [i, (1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t ** 2 + 4) / 6, (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6, t ** 3 / 6,
      -((1 - t) ** 2) / 2 * k, (1.5 * t * t - 2 * t) * k, (-1.5 * t * t + t + 0.5) * k, t * t / 2 * k];
  }

  class Model {
    constructor(Wp, Hp, nu, nv, f, cx, cy) {
      Object.assign(this, { Wp, Hp, Lt: Hp, nu, nv, f, cx, cy }); this.nc = nu * nv;
      this.R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; this.T = [0, 0, 1];
      this.A = new Float64Array(this.nc); this.B = new Float64Array(this.nc); this.Z = new Float64Array(this.nc);
    }
    // surface point, its s- and t-derivatives, and the 16 control indices/weights (value, d/ds, d/dt)
    surf(s, t) {
      const bs = bb(s, this.nu, this.Wp), bt = bb(t, this.nv, this.Lt), idx = [], w = [], ws = [], wt = [];
      const X = [s, t, 0], Xs = [1, 0, 0], Xt = [0, 1, 0];
      for (let c = 0; c < 4; c++) for (let a = 0; a < 4; a++) {
        const j = (bt[0] + c) * this.nu + bs[0] + a, v = bs[1 + a] * bt[1 + c], vs = bs[5 + a] * bt[1 + c], vt = bs[1 + a] * bt[5 + c];
        idx.push(j); w.push(v); ws.push(vs); wt.push(vt);
        X[0] += v * this.A[j]; X[1] += v * this.B[j]; X[2] += v * this.Z[j];
        Xs[0] += vs * this.A[j]; Xs[1] += vs * this.B[j]; Xs[2] += vs * this.Z[j];
        Xt[0] += vt * this.A[j]; Xt[1] += vt * this.B[j]; Xt[2] += vt * this.Z[j];
      }
      return { X, Xs, Xt, idx, w, ws, wt };
    }
    proj(X) {
      const R = this.R, T = this.T;
      const x = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + T[0], y = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + T[1], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + T[2];
      return [this.f * x / z + this.cx, this.f * y / z + this.cy, x, y, z];
    }
    clone() { const m = new Model(this.Wp, this.Hp, this.nu, this.nv, this.f, this.cx, this.cy); m.Lt = this.Lt; m.R = this.R.slice(); m.T = this.T.slice(); m.A = Float64Array.from(this.A); m.B = Float64Array.from(this.B); m.Z = Float64Array.from(this.Z); return m; }
  }

  /* pose from the plane homography page -> photo (K known) */
  function poseFromH(Hm, f, cx, cy) {
    const Ki = [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1], M = mm3(Ki, Hm);
    const m1 = [M[0], M[3], M[6]], m2 = [M[1], M[4], M[7]], m3 = [M[2], M[5], M[8]];
    let lam = 2 / (Math.hypot(...m1) + Math.hypot(...m2)); if (m3[2] * lam < 0) lam = -lam;
    const r1 = m1.map((v) => v * lam), r2 = m2.map((v) => v * lam), T = m3.map((v) => v * lam);
    const n1 = Math.hypot(...r1), a = r1.map((v) => v / n1), d = a[0] * r2[0] + a[1] * r2[1] + a[2] * r2[2];
    let b = r2.map((v, i) => v - d * a[i]); const n2 = Math.hypot(...b); b = b.map((v) => v / n2);
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    return { R: [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]], T };
  }

  /* observations: {hor, k (guide), q (free coordinate along the line), px, py (photo), w} + corners */
  function fit(model, obs, corners, nK, kInit, opt) { return self.F3_OLDFIT || self.F3_DENSE ? fitOld(model, obs, corners, nK, kInit, opt) : fitFast(model, obs, corners, nK, kInit, opt); }
  // the same fit, its sums made without temporary arrays: each observation's Jacobian into fixed buffers, the
  // per-point unknown eliminated in the same pass that adds the point in, and only the half of the (symmetric)
  // normal matrix the solve reads (each block's unknowns come in the solve's order, so that half is "b <= a")
  function fitFast(model, obs, corners, nK, kInit, opt) {
    const nc = model.nc, iA = 6, iB = 6 + nc, iZ = 6 + 2 * nc, iH = 6 + 3 * nc, iK = iH + 1, G = iK + nK, No = obs.length;
    const perm = new Int32Array(G); { let n = 0; for (let j = 0; j < nc; j++) { perm[n++] = iA + j; perm[n++] = iB + j; perm[n++] = iZ + j; } for (let k = 0; k < nK; k++) perm[n++] = iK + k; perm[n++] = iH; for (let k = 0; k < 6; k++) perm[n++] = k; }
    const kv = Float64Array.from(kInit), q = Float64Array.from(obs.map((o) => o.q));
    const wIso = opt.wIso ?? 60, lam = opt.lam ?? 0.3, iters = opt.iters ?? 25, tol = opt.tol ?? 1e-4;
    const iso = []; const ns = 2 * model.nu, nt = 2 * model.nv;
    for (let a = 0; a <= ns; a++) for (let c = 0; c <= nt; c++) iso.push([a / ns * model.Wp, c / nt * model.Hp]);
    const OH = new Uint8Array(No), OK = new Int32Array(No), OW = new Float64Array(No), OX = new Float64Array(No), OY = new Float64Array(No);
    obs.forEach((o, i) => { OH[i] = o.hor ? 1 : 0; OK[i] = o.k; OW[i] = o.w; OX[i] = o.px; OY[i] = o.py; });
    // scratch: a surface point (value, d/ds, d/dt, its 16 control points) and its projection
    const BS = new Float64Array(8), BT = new Float64Array(8), SP = { X: new Float64Array(3), Xs: new Float64Array(3), Xt: new Float64Array(3), idx: new Int32Array(16), w: new Float64Array(16), ws: new Float64Array(16), wt: new Float64Array(16) }, PR = new Float64Array(5);
    const bbI = (x, n, L, o) => { const seg = n - 3, u = clamp(x / L * seg, 0, seg - 1e-9), i = Math.floor(u), t = u - i, k = seg / L;
      o[0] = (1 - t) ** 3 / 6; o[1] = (3 * t ** 3 - 6 * t ** 2 + 4) / 6; o[2] = (-3 * t ** 3 + 3 * t ** 2 + 3 * t + 1) / 6; o[3] = t ** 3 / 6;
      o[4] = -((1 - t) ** 2) / 2 * k; o[5] = (1.5 * t * t - 2 * t) * k; o[6] = (-1.5 * t * t + t + 0.5) * k; o[7] = t * t / 2 * k; return i; };
    const surfI = (m, s, t, deriv) => {
      const i0 = bbI(s, m.nu, m.Wp, BS), j0 = bbI(t, m.nv, m.Lt, BT), A = m.A, B = m.B, Z = m.Z, nu = m.nu, r = SP;
      let X0 = s, X1 = t, X2 = 0, S0 = 1, S1 = 0, S2 = 0, T0 = 0, T1 = 1, T2 = 0, n = 0;
      for (let c = 0; c < 4; c++) for (let a = 0; a < 4; a++, n++) {
        const j = (j0 + c) * nu + i0 + a, v = BS[a] * BT[c]; r.idx[n] = j; r.w[n] = v;
        X0 += v * A[j]; X1 += v * B[j]; X2 += v * Z[j];
        if (deriv) { const vs = BS[4 + a] * BT[c], vt = BS[a] * BT[4 + c]; r.ws[n] = vs; r.wt[n] = vt; S0 += vs * A[j]; S1 += vs * B[j]; S2 += vs * Z[j]; T0 += vt * A[j]; T1 += vt * B[j]; T2 += vt * Z[j]; }
      }
      r.X[0] = X0; r.X[1] = X1; r.X[2] = X2; if (deriv) { r.Xs[0] = S0; r.Xs[1] = S1; r.Xs[2] = S2; r.Xt[0] = T0; r.Xt[1] = T1; r.Xt[2] = T2; }
    };
    const projI = (m, X) => { const R = m.R, T = m.T, x = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + T[0], y = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + T[1], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + T[2];
      PR[0] = m.f * x / z + m.cx; PR[1] = m.f * y / z + m.cy; PR[2] = x; PR[3] = y; PR[4] = z; };
    // one 2D residual's Jacobian: the 16 control points (A, B, Z each), an extra unknown (a line's offset or the page
    // height; extraId < 0: none) along dX, then the pose - in the solve's order
    const IDS = new Int32Array(64), JX = new Float64Array(64), JY = new Float64Array(64), EV = new Float64Array(64), QB = new Float64Array(6);
    const fillJ = (m, extraId, dX) => {
      const f = m.f, x = PR[2], y = PR[3], z = PR[4], R = m.R, P0 = f / z, P2 = -f * x / (z * z), P4 = f / z, P5 = -f * y / (z * z);
      const Q0 = P0 * R[0] + P2 * R[6], Q1 = P0 * R[1] + P2 * R[7], Q2 = P0 * R[2] + P2 * R[8], Q3 = P4 * R[3] + P5 * R[6], Q4 = P4 * R[4] + P5 * R[7], Q5 = P4 * R[5] + P5 * R[8];
      QB[0] = Q0; QB[1] = Q1; QB[2] = Q2; QB[3] = Q3; QB[4] = Q4; QB[5] = Q5;
      let n = 0; const idx = SP.idx, w = SP.w, X = SP.X;
      for (let a = 0; a < 16; a++) { const j = idx[a], v = w[a];
        IDS[n] = iA + j; JX[n] = Q0 * v; JY[n] = Q3 * v; n++; IDS[n] = iB + j; JX[n] = Q1 * v; JY[n] = Q4 * v; n++; IDS[n] = iZ + j; JX[n] = Q2 * v; JY[n] = Q5 * v; n++; }
      if (extraId >= 0) { IDS[n] = extraId; JX[n] = Q0 * dX[0] + Q1 * dX[1] + Q2 * dX[2]; JY[n] = Q3 * dX[0] + Q4 * dX[1] + Q5 * dX[2]; n++; }
      IDS[n] = 0; JX[n] = -(Q1 * X[2] - Q2 * X[1]); JY[n] = -(Q4 * X[2] - Q5 * X[1]); n++;
      IDS[n] = 1; JX[n] = -(Q2 * X[0] - Q0 * X[2]); JY[n] = -(Q5 * X[0] - Q3 * X[2]); n++;
      IDS[n] = 2; JX[n] = -(Q0 * X[1] - Q1 * X[0]); JY[n] = -(Q3 * X[1] - Q4 * X[0]); n++;
      IDS[n] = 3; JX[n] = P0; JY[n] = 0; n++; IDS[n] = 4; JX[n] = 0; JY[n] = P4; n++; IDS[n] = 5; JX[n] = P2; JY[n] = P5; n++;
      return n;
    };
    let robust = new Float64Array(No).fill(1);
    const sOf = (i, kv_, q_) => OH[i] ? q_[i] : kv_[OK[i]], tOf = (i, kv_, q_) => OH[i] ? kv_[OK[i]] : q_[i];
    const costRest = (m) => {
      let e = 0;
      for (const c of corners) { surfI(m, c.s, c.tb ? m.Hp : 0, false); projI(m, SP.X); e += c.w * ((PR[0] - c.px) ** 2 + (PR[1] - c.py) ** 2); }
      const w2 = wIso * wIso;
      for (const [s, t] of iso) { surfI(m, s, t, true); const Xs = SP.Xs, Xt = SP.Xt, e1 = Xs[0] ** 2 + Xs[1] ** 2 + Xs[2] ** 2 - 1, e2 = Xt[0] ** 2 + Xt[1] ** 2 + Xt[2] ** 2 - 1, e3 = Xs[0] * Xt[0] + Xs[1] * Xt[1] + Xs[2] * Xt[2]; e += w2 * (e1 * e1 + e2 * e2 + e3 * e3); }
      for (const Arr of [m.A, m.B, m.Z]) e += lam * lam * smooth2(Arr, m.nu, m.nv);
      return e;
    };
    const cost = (m, kv_, q_) => {
      let e = 0;
      for (let i = 0; i < No; i++) { surfI(m, sOf(i, kv_, q_), tOf(i, kv_, q_), false); projI(m, SP.X); e += robust[i] * OW[i] * ((PR[0] - OX[i]) ** 2 + (PR[1] - OY[i]) ** 2); }
      return e + costRest(m);
    };
    const resid = (m) => { const r = new Float64Array(No); for (let i = 0; i < No; i++) { surfI(m, sOf(i, kv, q), tOf(i, kv, q), false); projI(m, SP.X); r[i] = Math.hypot(PR[0] - OX[i], PR[1] - OY[i]); } return r; };
    let mu = 1e-3, cur = cost(model, kv, q), lastGood = cur;
    const t0 = performance.now(), NE = 56, EIi = new Int32Array(No * NE), EIv = new Float64Array(No * NE), EIn = new Uint8Array(No), cI = new Float64Array(No), dI = new Float64Array(No);
    const S = new Float64Array(G * G), g = new Float64Array(G), j1 = new Float64Array(48), j2 = new Float64Array(48), j3 = new Float64Array(48), ii = new Int32Array(48);
    for (let it = 0; it < iters; it++) { S3._its = it + 1;
      // robust weights from the current residuals (the cost at them from the same residuals)
      const res = resid(model), sg = 1.4826 * median(Array.from(res)) + 0.5;
      robust = Float64Array.from(res, (r) => 1 / (1 + (r / (2.5 * sg)) ** 2));
      { let e = 0; for (let i = 0; i < No; i++) e += robust[i] * OW[i] * res[i] * res[i]; cur = e + costRest(model); }
      S.fill(0); g.fill(0);
      for (let i = 0; i < No; i++) {
        const hor = OH[i], s = hor ? q[i] : kv[OK[i]], t = hor ? kv[OK[i]] : q[i];
        surfI(model, s, t, true); projI(model, SP.X);
        const dXq = hor ? SP.Xs : SP.Xt, dXk = hor ? SP.Xt : SP.Xs, n = fillJ(model, iK + OK[i], dXk);
        const qx = QB[0] * dXq[0] + QB[1] * dXq[1] + QB[2] * dXq[2], qy = QB[3] * dXq[0] + QB[4] * dXq[1] + QB[5] * dXq[2];
        const w = robust[i] * OW[i], rx = PR[0] - OX[i], ry = PR[1] - OY[i], c = w * (qx * qx + qy * qy) + 1e-6, d = w * (qx * rx + qy * ry), o = i * NE;
        for (let a = 0; a < n; a++) { const v = w * (JX[a] * qx + JY[a] * qy); EV[a] = v; EIi[o + a] = IDS[a]; EIv[o + a] = v; }
        EIn[i] = n; cI[i] = c; dI[i] = d;
        // this point's rows, with its own coordinate along the line eliminated: J'WJ - e e'/c, J'Wr - e d/c
        for (let a = 0; a < n; a++) {
          const ia = IDS[a], ax = w * JX[a], ay = w * JY[a], ea = EV[a] / c; g[ia] += ax * rx + ay * ry - ea * d;
          const row = ia * G; for (let b = 0; b <= a; b++) S[row + IDS[b]] += ax * JX[b] + ay * JY[b] - ea * EV[b];
        }
      }
      for (const c of corners) {
        const t = c.tb ? model.Hp : 0; surfI(model, c.s, t, true); projI(model, SP.X);
        const n = fillJ(model, c.tb ? iH : -1, SP.Xt), rx = PR[0] - c.px, ry = PR[1] - c.py, w = c.w;
        for (let a = 0; a < n; a++) { const ia = IDS[a], ax = w * JX[a], ay = w * JY[a]; g[ia] += ax * rx + ay * ry; const row = ia * G; for (let b = 0; b <= a; b++) S[row + IDS[b]] += ax * JX[b] + ay * JY[b]; }
      }
      const w2 = wIso * wIso;
      for (const [s, t] of iso) {                             // isometry, three scalar residuals
        surfI(model, s, t, true); const Xs = SP.Xs, Xt = SP.Xt;
        const e1 = Xs[0] ** 2 + Xs[1] ** 2 + Xs[2] ** 2 - 1, e2 = Xt[0] ** 2 + Xt[1] ** 2 + Xt[2] ** 2 - 1, e3 = Xs[0] * Xt[0] + Xs[1] * Xt[1] + Xs[2] * Xt[2];
        let n = 0;
        for (let a = 0; a < 16; a++) { const j = SP.idx[a], vs = SP.ws[a], vt = SP.wt[a];
          ii[n] = iA + j; j1[n] = 2 * Xs[0] * vs; j2[n] = 2 * Xt[0] * vt; j3[n] = Xt[0] * vs + Xs[0] * vt; n++;
          ii[n] = iB + j; j1[n] = 2 * Xs[1] * vs; j2[n] = 2 * Xt[1] * vt; j3[n] = Xt[1] * vs + Xs[1] * vt; n++;
          ii[n] = iZ + j; j1[n] = 2 * Xs[2] * vs; j2[n] = 2 * Xt[2] * vt; j3[n] = Xt[2] * vs + Xs[2] * vt; n++; }
        for (let a = 0; a < n; a++) {
          const ia = ii[a], a1 = w2 * j1[a], a2 = w2 * j2[a], a3 = w2 * j3[a]; g[ia] += a1 * e1 + a2 * e2 + a3 * e3;
          const row = ia * G; for (let b = 0; b <= a; b++) S[row + ii[b]] += a1 * j1[b] + a2 * j2[b] + a3 * j3[b];
        }
      }
      const l2 = lam * lam;
      for (const off of [iA, iB, iZ]) addSmooth(S, g, G, off, off === iA ? model.A : off === iB ? model.B : model.Z, model.nu, model.nv, l2);
      let accepted = false;
      for (let tries = 0; tries < 6 && !accepted; tries++) {
        const A2 = Float64Array.from(S); for (let i = 0; i < G; i++) A2[i * G + i] += mu * (S[i * G + i] + 1e-6) + 1e-9;
        const dg = cholSolveEnv(A2, g.map((v) => -v), G, perm);
        const m2 = model.clone(); m2.R = mm3(model.R, rod([dg[0], dg[1], dg[2]])); m2.T = [model.T[0] + dg[3], model.T[1] + dg[4], model.T[2] + dg[5]];
        for (let j = 0; j < nc; j++) { m2.A[j] += dg[iA + j]; m2.B[j] += dg[iB + j]; m2.Z[j] += dg[iZ + j]; }
        m2.Hp = model.Hp + dg[iH];
        const kv2 = kv.map((v, k) => v + dg[iK + k]);
        const q2 = new Float64Array(No); for (let i = 0; i < No; i++) { const o = i * NE, n = EIn[i]; let s2 = dI[i]; for (let a = 0; a < n; a++) s2 += EIv[o + a] * dg[EIi[o + a]]; q2[i] = q[i] - s2 / cI[i]; }
        const c2 = cost(m2, kv2, q2);
        if (c2 < cur) { Object.assign(model, { R: m2.R, T: m2.T, A: m2.A, B: m2.B, Z: m2.Z, Hp: m2.Hp }); kv.set(kv2); q.set(q2); mu = Math.max(1e-7, mu / 3); accepted = true; lastGood = c2; }
        else mu *= 5;
      }
      if (!accepted) break;
      if (it > 2 && (cur - lastGood) / cur < tol) break;
    }
    const res = Array.from(resid(model));
    S3.log.push({ its: S3._its, fitMs: Math.round(performance.now() - t0), G, n: No, medRes: +median(res).toFixed(2), p90: +percentile(res, 90).toFixed(2), Hp: +model.Hp.toFixed(1), zMax: +Math.max(...model.Z.map(Math.abs)).toFixed(1) });
    return { kv, q };
  }
  function fitOld(model, obs, corners, nK, kInit, opt) {
    const nc = model.nc, iA = 6, iB = 6 + nc, iZ = 6 + 2 * nc, iH = 6 + 3 * nc, iK = iH + 1, G = iK + nK;
    // the solve's order: each grid point's three numbers together, grid row by grid row (a band), then the lines'
    // offsets, the page height and the camera pose (each touches much of the page)
    const perm = new Int32Array(G); { let n = 0; for (let j = 0; j < nc; j++) { perm[n++] = iA + j; perm[n++] = iB + j; perm[n++] = iZ + j; } for (let k = 0; k < nK; k++) perm[n++] = iK + k; perm[n++] = iH; for (let k = 0; k < 6; k++) perm[n++] = k; }
    const kv = Float64Array.from(kInit);
    const q = Float64Array.from(obs.map((o) => o.q));
    const wIso = opt.wIso ?? 60, lam = opt.lam ?? 0.3, iters = opt.iters ?? 25, tol = opt.tol ?? 1e-4;
    // isometry samples
    const iso = []; const ns = 2 * model.nu, nt = 2 * model.nv;
    for (let a = 0; a <= ns; a++) for (let c = 0; c <= nt; c++) iso.push([a / ns * model.Wp, c / nt * model.Hp]);
    let robust = new Float64Array(obs.length).fill(1);
    const cost = (m, kv_, q_) => {
      let e = 0;
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i], s = o.hor ? q_[i] : kv_[o.k], t = o.hor ? kv_[o.k] : q_[i];
        const p = m.proj(m.surf(s, t).X); e += robust[i] * o.w * ((p[0] - o.px) ** 2 + (p[1] - o.py) ** 2);
      }
      for (const c of corners) { const p = m.proj(m.surf(c.s, c.tb ? m.Hp : 0).X); e += c.w * ((p[0] - c.px) ** 2 + (p[1] - c.py) ** 2); }
      for (const [s, t] of iso) { const r = m.surf(s, t), e1 = r.Xs[0] ** 2 + r.Xs[1] ** 2 + r.Xs[2] ** 2 - 1, e2 = r.Xt[0] ** 2 + r.Xt[1] ** 2 + r.Xt[2] ** 2 - 1, e3 = r.Xs[0] * r.Xt[0] + r.Xs[1] * r.Xt[1] + r.Xs[2] * r.Xt[2]; e += wIso * wIso * (e1 * e1 + e2 * e2 + e3 * e3); }
      for (const Arr of [m.A, m.B, m.Z]) e += lam * lam * smooth2(Arr, m.nu, m.nv);
      return e;
    };
    let mu = 1e-3, cur = cost(model, kv, q), lastGood = cur;
    const t0 = performance.now();
    for (let it = 0; it < iters; it++) { S3._its = it + 1;
      // robust weights from the current residuals
      const res = obs.map((o, i) => { const s = o.hor ? q[i] : kv[o.k], t = o.hor ? kv[o.k] : q[i]; const p = model.proj(model.surf(s, t).X); return Math.hypot(p[0] - o.px, p[1] - o.py); });
      const sg = 1.4826 * median(res) + 0.5; robust = Float64Array.from(res, (r) => 1 / (1 + (r / (2.5 * sg)) ** 2));
      cur = cost(model, kv, q);
      const S = new Float64Array(G * G), g = new Float64Array(G), cI = new Float64Array(obs.length), dI = new Float64Array(obs.length), eI = [];
      const addJ = (ids, jx, jy, rx, ry, w, jq) => {           // one 2D residual; jq = [dx/dq, dy/dq] or null
        const n = ids.length;
        for (let a = 0; a < n; a++) {
          const ia = ids[a], ax = jx[a] * w, ay = jy[a] * w; g[ia] += ax * rx + ay * ry;
          const row = ia * G; for (let b = 0; b < n; b++) S[row + ids[b]] += ax * jx[b] + ay * jy[b];
        }
      };
      for (let i = 0; i < obs.length; i++) {
        const o = obs[i], s = o.hor ? q[i] : kv[o.k], t = o.hor ? kv[o.k] : q[i], r = model.surf(s, t), pr = model.proj(r.X);
        const { ids, jx, jy, Q } = jac(model, r, pr, iA, iB, iZ);
        const dXq = o.hor ? r.Xs : r.Xt, dXk = o.hor ? r.Xt : r.Xs;
        ids.push(iK + o.k); jx.push(Q[0] * dXk[0] + Q[1] * dXk[1] + Q[2] * dXk[2]); jy.push(Q[3] * dXk[0] + Q[4] * dXk[1] + Q[5] * dXk[2]);
        const qx = Q[0] * dXq[0] + Q[1] * dXq[1] + Q[2] * dXq[2], qy = Q[3] * dXq[0] + Q[4] * dXq[1] + Q[5] * dXq[2];
        const w = robust[i] * o.w, rx = pr[0] - o.px, ry = pr[1] - o.py;
        addJ(ids, jx, jy, rx, ry, w);
        const e = new Map(); for (let a = 0; a < ids.length; a++) e.set(ids[a], (e.get(ids[a]) || 0) + w * (jx[a] * qx + jy[a] * qy));
        cI[i] = w * (qx * qx + qy * qy) + 1e-6; dI[i] = w * (qx * rx + qy * ry); eI.push(e);
      }
      for (const c of corners) {
        const t = c.tb ? model.Hp : 0, r = model.surf(c.s, t), pr = model.proj(r.X), { ids, jx, jy, Q } = jac(model, r, pr, iA, iB, iZ);
        if (c.tb) { ids.push(iH); jx.push(Q[0] * r.Xt[0] + Q[1] * r.Xt[1] + Q[2] * r.Xt[2]); jy.push(Q[3] * r.Xt[0] + Q[4] * r.Xt[1] + Q[5] * r.Xt[2]); }
        addJ(ids, jx, jy, pr[0] - c.px, pr[1] - c.py, c.w);
      }
      for (const [s, t] of iso) {                             // isometry, three scalar residuals
        const r = model.surf(s, t), Xs = r.Xs, Xt = r.Xt;
        const e1 = Xs[0] ** 2 + Xs[1] ** 2 + Xs[2] ** 2 - 1, e2 = Xt[0] ** 2 + Xt[1] ** 2 + Xt[2] ** 2 - 1, e3 = Xs[0] * Xt[0] + Xs[1] * Xt[1] + Xs[2] * Xt[2];
        const ids = [], j1 = [], j2 = [], j3 = [];
        for (let a = 0; a < 16; a++) {
          const j = r.idx[a], vs = r.ws[a], vt = r.wt[a];
          for (const [off, d] of [[iA, 0], [iB, 1], [iZ, 2]]) { ids.push(off + j); j1.push(2 * Xs[d] * vs); j2.push(2 * Xt[d] * vt); j3.push(Xt[d] * vs + Xs[d] * vt); }
        }
        const w2 = wIso * wIso, n = ids.length;
        for (let a = 0; a < n; a++) {
          const ia = ids[a]; g[ia] += w2 * (j1[a] * e1 + j2[a] * e2 + j3[a] * e3);
          const row = ia * G; for (let b = 0; b < n; b++) S[row + ids[b]] += w2 * (j1[a] * j1[b] + j2[a] * j2[b] + j3[a] * j3[b]);
        }
      }
      // smoothness (second differences) on the three control grids
      const l2 = lam * lam;
      for (const off of [iA, iB, iZ]) addSmooth(S, g, G, off, off === iA ? model.A : off === iB ? model.B : model.Z, model.nu, model.nv, l2);
      // eliminate the per-point coordinates: S - sum e e^T / c,  g - sum e d / c
      for (let i = 0; i < obs.length; i++) {
        const e = eI[i], c = cI[i], d = dI[i], ks = [...e.keys()], vs = ks.map((k) => e.get(k));
        for (let a = 0; a < ks.length; a++) { const ia = ks[a], va = vs[a] / c; g[ia] -= va * d; const row = ia * G; for (let b = 0; b < ks.length; b++) S[row + ks[b]] -= va * vs[b]; }
      }
      let accepted = false;
      for (let tries = 0; tries < 6 && !accepted; tries++) {
        const A2 = Float64Array.from(S); for (let i = 0; i < G; i++) A2[i * G + i] += mu * (S[i * G + i] + 1e-6) + 1e-9;
        const dg = self.F3_DENSE ? cholSolve(A2, g.map((v) => -v), G) : cholSolveEnv(A2, g.map((v) => -v), G, perm);
        const m2 = model.clone(); m2.R = mm3(model.R, rod([dg[0], dg[1], dg[2]])); m2.T = [model.T[0] + dg[3], model.T[1] + dg[4], model.T[2] + dg[5]];
        for (let j = 0; j < nc; j++) { m2.A[j] += dg[iA + j]; m2.B[j] += dg[iB + j]; m2.Z[j] += dg[iZ + j]; }
        m2.Hp = model.Hp + dg[iH];
        const kv2 = kv.map((v, k) => v + dg[iK + k]);
        const q2 = Float64Array.from(q, (v, i) => { const e = eI[i]; let s = dI[i]; for (const [k, val] of e) s += val * dg[k]; return v - s / cI[i]; });
        const c2 = cost(m2, kv2, q2);
        if (c2 < cur) { Object.assign(model, { R: m2.R, T: m2.T, A: m2.A, B: m2.B, Z: m2.Z, Hp: m2.Hp }); kv.set(kv2); q.set(q2); mu = Math.max(1e-7, mu / 3); accepted = true; lastGood = c2; }
        else mu *= 5;
      }
      if (!accepted) break;
      if (it > 2 && (cur - lastGood) / cur < tol) break;
    }
    const res = obs.map((o, i) => { const s = o.hor ? q[i] : kv[o.k], t = o.hor ? kv[o.k] : q[i]; const p = model.proj(model.surf(s, t).X); return Math.hypot(p[0] - o.px, p[1] - o.py); });
    S3.log.push({ its: S3._its, fitMs: Math.round(performance.now() - t0), G, n: obs.length, medRes: +median(res).toFixed(2), p90: +percentile(res, 90).toFixed(2), Hp: +model.Hp.toFixed(1), zMax: +Math.max(...model.Z.map(Math.abs)).toFixed(1) });
    return { kv, q };
  }
  function jac(model, r, pr, iA, iB, iZ) {
    const f = model.f, x = pr[2], y = pr[3], z = pr[4], R = model.R;
    const P = [f / z, 0, -f * x / (z * z), 0, f / z, -f * y / (z * z)];
    const Q = [P[0] * R[0] + P[2] * R[6], P[0] * R[1] + P[2] * R[7], P[0] * R[2] + P[2] * R[8], P[4] * R[3] + P[5] * R[6], P[4] * R[4] + P[5] * R[7], P[4] * R[5] + P[5] * R[8]];
    const X = r.X;                                            // d/dw of R exp(w) X = -Q [X]x
    const cx = (q0, q1, q2) => [-(q1 * X[2] - q2 * X[1]), -(q2 * X[0] - q0 * X[2]), -(q0 * X[1] - q1 * X[0])];
    const wx = cx(Q[0], Q[1], Q[2]), wy = cx(Q[3], Q[4], Q[5]);
    const ids = [0, 1, 2, 3, 4, 5], jx = [wx[0], wx[1], wx[2], P[0], P[1], P[2]], jy = [wy[0], wy[1], wy[2], P[3], P[4], P[5]];
    for (let a = 0; a < 16; a++) {
      const j = r.idx[a], v = r.w[a];
      ids.push(iA + j, iB + j, iZ + j); jx.push(Q[0] * v, Q[1] * v, Q[2] * v); jy.push(Q[3] * v, Q[4] * v, Q[5] * v);
    }
    return { ids, jx, jy, Q };
  }
  function smooth2(Arr, nu, nv) {
    let e = 0;
    for (let c = 0; c < nv; c++) for (let a = 1; a < nu - 1; a++) { const j = c * nu + a; e += (Arr[j - 1] - 2 * Arr[j] + Arr[j + 1]) ** 2; }
    for (let c = 1; c < nv - 1; c++) for (let a = 0; a < nu; a++) { const j = c * nu + a; e += (Arr[j - nu] - 2 * Arr[j] + Arr[j + nu]) ** 2; }
    return e;
  }
  function addSmooth(S, g, G, off, Arr, nu, nv, l2) {
    const term = (js) => { const v = [1, -2, 1], r = v[0] * Arr[js[0]] + v[1] * Arr[js[1]] + v[2] * Arr[js[2]]; for (let a = 0; a < 3; a++) { g[off + js[a]] += l2 * v[a] * r; for (let b = 0; b < 3; b++) S[(off + js[a]) * G + off + js[b]] += l2 * v[a] * v[b]; } };
    for (let c = 0; c < nv; c++) for (let a = 1; a < nu - 1; a++) { const j = c * nu + a; term([j - 1, j, j + 1]); }
    for (let c = 1; c < nv - 1; c++) for (let a = 0; a < nu; a++) { const j = c * nu + a; term([j - nu, j, j + nu]); }
  }

  /* guides (in some image) -> observations in photo coordinates; toPhoto maps image (x,y) -> photo (x,y) */
  function observations(d, toPhoto, pageOf, maxPts) {
    const obs = [], kInit = []; let K = 0;
    const all = [...d.rulesH.map((g) => [g, true, 1]), ...d.tlines.map((g) => [g, true, 0.5]), ...d.rulesV.map((g) => [g, false, 1])];
    const total = all.reduce((a, [g]) => a + g.p.length, 0), stride = Math.max(1, Math.ceil(total / maxPts));
    for (const [g, hor, w] of all) {
      const pts = [];
      for (let i = 0; i < g.p.length; i += stride) { const x = hor ? g.p[i] : g.c[i], y = hor ? g.c[i] : g.p[i], ph = toPhoto(x, y); if (ph) pts.push([x, y, ph]); }
      if (pts.length < 4) continue;
      const pg = pts.map(([x, y]) => pageOf(x, y));
      kInit.push(median(pg.map((p) => hor ? p[1] : p[0])));
      for (let i = 0; i < pts.length; i++) obs.push({ hor, k: K, q: hor ? pg[i][0] : pg[i][1], px: pts[i][2][0], py: pts[i][2][1], w });
      K++;
    }
    return { obs, kInit, K };
  }

  /* flat page -> photo coordinates for every output pixel (computed on a 4 px grid, interpolated) */
  function pageMaps(model, W, H, sx, sy, ox, oy) {       // output pixel (x, y) shows page point (x sx + ox, y sy + oy)
    const g = 4, gw = Math.ceil((W - 1) / g) + 1, gh = Math.ceil((H - 1) / g) + 1, GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const p = model.proj(model.surf(i * g * sx + ox, j * g * sy + oy).X); GX[j * gw + i] = p[0]; GY[j * gw + i] = p[1]; }
    const MX = new CV.Mat(H, W, CV.CV_32F), MY = new CV.Mat(H, W, CV.CV_32F), X = MX.data32F, Y = MY.data32F;
    for (let y = 0; y < H; y++) {
      const fy = y / g, j = Math.min(gh - 2, fy | 0), ty = fy - j;
      for (let x = 0; x < W; x++) {
        const fx = x / g, i = Math.min(gw - 2, fx | 0), tx = fx - i, a = j * gw + i;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty, o = y * W + x;
        X[o] = GX[a] * w00 + GX[a + 1] * w10 + GX[a + gw] * w01 + GX[a + gw + 1] * w11;
        Y[o] = GY[a] * w00 + GY[a + 1] * w10 + GY[a + gw] * w01 + GY[a + gw + 1] * w11;
      }
    }
    return { MX, MY };
  }
  const bil = (A, W, H, x, y) => { if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return null; const i = Math.min(W - 2, x | 0), j = Math.min(H - 2, y | 0), tx = x - i, ty = y - j, o = j * W + i; return A[o] * (1 - tx) * (1 - ty) + A[o + 1] * tx * (1 - ty) + A[o + W] * (1 - tx) * ty + A[o + W + 1] * tx * ty; };

  self.runScanHyb = async function (src, corners, longSide, progress, pre) {
    S3.log = []; const T0 = performance.now(), tm = {};
    // the photo: handed over already read (the 문서 path's, an RGB Mat this takes over), or read from a canvas
    let photo = src; if (typeof src.cols !== "number") { const rgba = CV.imread(src); photo = new CV.Mat(); CV.cvtColor(rgba, photo, CV.COLOR_RGBA2RGB); rgba.delete(); }
    tm.read = performance.now() - T0;
    // focal length: from the photo's EXIF (35 mm equivalent) when present, else a typical phone main camera (~26 mm)
    const PW = photo.cols, PH = photo.rows, cx = PW / 2, cy = PH / 2;
    const f = self.F3_FOCAL ? self.F3_FOCAL * Math.max(PW, PH) : ST.f35 ? ST.f35 / 43.27 * Math.hypot(PW, PH) : 0.72 * Math.max(PW, PH);
    S3.focal = { f: Math.round(f), f35: ST.f35 || null };
    progress(8, "원근 보정"); await nextFrame();
    const [tl, tr, br, bl] = corners, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2, sc = longSide / Math.max(w0, h0);
    let W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const sp = CV.matFromArray(4, 1, CV.CV_32FC2, corners.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
    const Mp = CV.getPerspectiveTransform(sp, dp), Mi = CV.getPerspectiveTransform(dp, sp), M = Array.from(Mp.data64F), Minv = Array.from(Mi.data64F);
    const warped = new CV.Mat(); CV.warpPerspective(photo, warped, Mp, new CV.Size(W, H), CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar());
    del(sp, dp, Mp, Mi);
    // paper colour
    const BD = warped.data, gs = []; for (let i = 0; i < W * H; i += 13) gs.push(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
    const g60 = percentile256(gs, 60), pr = [], pgc = [], pb = [];
    for (let i = 0, j = 0; i < W * H; i += 13, j++) if (gs[j] > g60) { pr.push(BD[3 * i]); pgc.push(BD[3 * i + 1]); pb.push(BD[3 * i + 2]); }
    const paper = new CV.Scalar(percentile256(pr, 50), percentile256(pgc, 50), percentile256(pb, 50), 255);
    progress(18, "표선·글자줄 찾는 중"); await nextFrame();
    // the lines the 문서 path already found at full size (it sent the page here) are used, not looked for again
    const toPhotoPre = pre && ((x, y) => { const q = pre.toPhoto(x, y); return q && [q[0] * pre.k, q[1] * pre.k]; }), toPageM = (q) => { const z = M[6] * q[0] + M[7] * q[1] + M[8]; return [(M[0] * q[0] + M[1] * q[1] + M[2]) / z, (M[3] * q[0] + M[4] * q[1] + M[5]) / z]; };
    let t = performance.now(); let d = pre ? pre.d : detect(warped); tm.detect0 = performance.now() - t; warped.delete();
    const rows = [stageRow(d)], xh = pre ? pre.d.xh * W / pre.W : d.xh;
    // the later looks (on the page as rendered) on a half-size copy, the lines brought back to full size - unless
    // the copy loses rules the full-size look found (faint thin ones): then at full size
    const nR0 = d.rulesH.length + d.rulesV.length;
    const look = (img) => { const DS = self.F3_DS ?? 0.5; if (DS >= 1 || Math.max(img.cols, img.rows) * DS < 900) return detect(img);
      const sm = new CV.Mat(); CV.resize(img, sm, new CV.Size(Math.round(img.cols * DS), Math.round(img.rows * DS)), 0, 0, CV.INTER_AREA); const kx = sm.cols / img.cols, ky = sm.rows / img.rows, ds = detect(sm); sm.delete();
      if (nR0 >= 3 && ds.rulesH.length + ds.rulesV.length < 0.8 * nR0) { tm.full = (tm.full || 0) + 1; return detect(img); }
      const up = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) / (hor ? kx : ky) - 0.5), c: g.c.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5) });
      return { ...ds, xh: ds.xh / ((kx + ky) / 2), rulesH: ds.rulesH.map((g) => up(g, true)), tlines: ds.tlines.map((g) => up(g, true)), rulesV: ds.rulesV.map((g) => up(g, false)), rowlines: (ds.rowlines || []).map((g) => up(g, true)) }; };
    const toPhoto0 = (x, y) => { const z = Minv[6] * x + Minv[7] * y + Minv[8]; return [(Minv[0] * x + Minv[1] * y + Minv[2]) / z, (Minv[3] * x + Minv[4] * y + Minv[5]) / z]; };
    // model, initial pose from the corner homography (page units = warped pixels)
    const Wp = W - 1, Hp = H - 1, gd = self.F3_GRID || 4.5, cap = Math.sqrt(Math.min(1, (self.F3_NCMAX || 280) / ((W / (gd * xh)) * (H / (gd * xh))))),
      nu = self.F3_NU || Math.round(clamp(cap * W / (gd * xh), 6, 16)), nv = self.F3_NV || Math.round(clamp(cap * H / (gd * xh), 7, 22));
    const model = new Model(Wp, Hp, nu, nv, f, cx, cy); model.Lt = Hp * 1.04;
    const pose = poseFromH(Minv, f, cx, cy); model.R = pose.R; model.T = pose.T;
    const cw = self.F3_CW ?? 4;
    const cornersObs = [{ s: 0, tb: false, px: tl[0], py: tl[1], w: cw }, { s: Wp, tb: false, px: tr[0], py: tr[1], w: cw }, { s: Wp, tb: true, px: br[0], py: br[1], w: cw }, { s: 0, tb: true, px: bl[0], py: bl[1], w: cw }];
    const opt = { wIso: self.F3_WISO ?? 20, lam: self.F3_LAM ?? 0.05, iters: self.F3_IT ?? 25, tol: self.F3_TOL ?? 1e-3 };
    progress(35, "종이 모양 계산 중 (1/2)"); await nextFrame();
    let o = pre ? observations(d, toPhotoPre, (x, y) => toPageM(toPhotoPre(x, y)), self.F3_PTS || 3000) : observations(d, toPhoto0, (x, y) => [x, y], self.F3_PTS || 3000);
    t = performance.now(); fit(model, o.obs, cornersObs, o.K, o.kInit, opt); tm.fit1 = performance.now() - t;
    // render, detect again on the (nearly) flat page, refit. The page is rendered and looked at on a half-size copy
    // (cut from a half-size photo: a quarter of the pixels, the same lines - as the 문서 path works), and the
    // finishing passes work there too; only the final picture is cut at full size, from the photo, once.
    const DS = self.F3_DS ?? 0.5;
    let photoH = null, kpx = 1, kpy = 1;
    if (DS < 1 && Math.max(Math.round(model.Wp) + 1, Math.round(model.Hp) + 1) * DS >= 900) {
      t = performance.now(); photoH = new CV.Mat(); CV.resize(photo, photoH, new CV.Size(Math.round(PW * DS), Math.round(PH * DS)), 0, 0, CV.INTER_AREA);
      kpx = photoH.cols / PW; kpy = photoH.rows / PH; tm.photoH = performance.now() - t;
    }
    // G: the grid the page is worked on (full size, or the half-size copy): maps to the photo (full-size photo px)
    let G = null;
    const mapsAt = (full) => {                           // (the page's size as the model has it now: its height is fitted)
      const Wo = Math.round(model.Wp) + 1, Ho = Math.round(model.Hp) + 1;
      if (full || !photoH) { const m = pageMaps(model, Wo, Ho, 1, 1, 0, 0); return { ...m, Wo, Ho, Wr: Wo, Hr: Ho, kx: 1, ky: 1 }; }
      const Wr = Math.round(Wo * DS), Hr = Math.round(Ho * DS), kx = Wr / Wo, ky = Hr / Ho;
      return { ...pageMaps(model, Wr, Hr, 1 / kx, 1 / ky, 0.5 / kx - 0.5, 0.5 / ky - 0.5), Wo, Ho, Wr, Hr, kx, ky };
    };
    // the grid's picture. On the half-size grid: cut from the half-size photo (quick; enough for the shape fits), or
    // (viaFull, for the finishing passes, whose lines must sit to a fraction of a px) cut at full size and shrunk -
    // a picture cut straight from the small photo places thin lines less exactly (measured: rules 0.15 px less
    // straight). The full-size picture is kept: when the grid does not change again it is the final picture.
    let lastFull = null;
    const dropFull = () => { if (lastFull) { lastFull.delete(); lastFull = null; } };
    const renderG = (viaFull) => {
      const out = new CV.Mat();
      if (G.kx === 1) { CV.remap(photo, out, G.MX, G.MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); return out; }
      if ((viaFull && !self.F3_HALFONLY) || self.F3_HALFVIAFULL) {
        const A = new CV.Mat(), B = new CV.Mat(), f = new CV.Mat(); CV.resize(G.MX, A, new CV.Size(G.Wo, G.Ho), 0, 0, CV.INTER_LINEAR); CV.resize(G.MY, B, new CV.Size(G.Wo, G.Ho), 0, 0, CV.INTER_LINEAR);
        CV.remap(photo, f, A, B, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); CV.resize(f, out, new CV.Size(G.Wr, G.Hr), 0, 0, CV.INTER_AREA); del(A, B); dropFull(); lastFull = f; return out; }
      const ax = new CV.Mat(), ay = new CV.Mat(); G.MX.convertTo(ax, CV.CV_32F, kpx, 0.5 * kpx - 0.5); G.MY.convertTo(ay, CV.CV_32F, kpy, 0.5 * kpy - 0.5);
      CV.remap(photoH, out, ax, ay, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); del(ax, ay); return out;
    };
    const gridToFull = () => {                           // the half-size maps brought to full size (the page as the grid has it)
      dropFull(); if (G.kx === 1) return; const A = new CV.Mat(), B = new CV.Mat(), Wo = G.Wo, Ho = G.Ho;
      CV.resize(G.MX, A, new CV.Size(Wo, Ho), 0, 0, CV.INTER_LINEAR); CV.resize(G.MY, B, new CV.Size(Wo, Ho), 0, 0, CV.INTER_LINEAR);
      del(G.MX, G.MY); G = { MX: A, MY: B, Wo, Ho, Wr: Wo, Hr: Ho, kx: 1, ky: 1 };
    };
    const upD = (ds, kx, ky) => { const up = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) / (hor ? kx : ky) - 0.5), c: g.c.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) / (hor ? ky : kx) - 0.5) });
      return { ...ds, xh: ds.xh / ((kx + ky) / 2), rulesH: ds.rulesH.map((g) => up(g, true)), tlines: ds.tlines.map((g) => up(g, true)), rulesV: ds.rulesV.map((g) => up(g, false)), rowlines: (ds.rowlines || []).map((g) => up(g, true)) }; };
    const downD = (dd, kx, ky) => { const dn = (g, hor) => ({ ...g, p: g.p.map((v) => (v + 0.5) * (hor ? kx : ky) - 0.5), c: g.c.map((v) => (v + 0.5) * (hor ? ky : kx) - 0.5), base: g.base && g.base.map((v) => (v + 0.5) * (hor ? ky : kx) - 0.5) });
      return { ...dd, xh: dd.xh * (kx + ky) / 2, rulesH: dd.rulesH.map((g) => dn(g, true)), tlines: dd.tlines.map((g) => dn(g, true)), rulesV: dd.rulesV.map((g) => dn(g, false)), rowlines: (dd.rowlines || []).map((g) => dn(g, true)) }; };
    // the lines on the grid's picture (img), in full-size page px; a half-size look that loses rules the first
    // full-size look found (faint thin ones) sends the work to full size
    const lookG = () => {                                // (cur: the grid's picture)
      if (G.kx === 1) return look(cur);
      const ds = detect(cur);
      if (nR0 >= 3 && ds.rulesH.length + ds.rulesV.length < 0.8 * nR0) { tm.full = (tm.full || 0) + 1; gridToFull(); cur.delete(); cur = renderG(); return detect(cur); }
      return upD(ds, G.kx, G.ky);
    };
    const toPhotoG = () => { const mx = G.MX.data32F, my = G.MY.data32F, { Wr, Hr, kx, ky } = G;
      return (x, y) => { const u = (x + 0.5) * kx - 0.5, v = (y + 0.5) * ky - 0.5, a = bil(mx, Wr, Hr, u, v), b = bil(my, Wr, Hr, u, v); return a == null ? null : [a, b]; }; };
    const full0 = !!self.F3_FULLRENDER;
    t = performance.now(); G = mapsAt(full0); let cur = renderG(); tm.render1 = performance.now() - t;
    const ROUNDS = self.F3_ROUNDS ?? 2;
    for (let round = 2; round <= ROUNDS; round++) {
      progress(55, `종이 모양 계산 중 (${round}/2)`); await nextFrame();
      t = performance.now(); d = lookG(); tm['detect' + round] = performance.now() - t; rows.push(stageRow(d));
      o = observations(d, toPhotoG(), (x, y) => [x, y], self.F3_PTS || 3000);
      t = performance.now(); fit(model, o.obs, cornersObs, o.K, o.kInit, opt); tm['fit' + round] = performance.now() - t;
      const wasFull = G.kx === 1; del(cur, G.MX, G.MY); dropFull(); t = performance.now(); G = mapsAt(full0 || wasFull); cur = renderG(round === ROUNDS); tm['render' + round] = performance.now() - t;
    }
    W = G.Wo; H = G.Ho;
    if (self.F3_FINISHFULL && G.kx !== 1) { cur.delete(); gridToFull(); cur = renderG(); }   // (test) the finishing passes at full size
    t = performance.now(); d = lookG(); tm.detectF = performance.now() - t; rows.push(stageRow(d));
    // polish with the v2 passes (line straightening on the flat page), then the v2 finishing pass - on the grid
    const apply = (dy, dx) => {                          // dy, dx on the grid, in its px
      const Wr = G.Wr, Hr = G.Hr, rx = new CV.Mat(Hr, Wr, CV.CV_32F), ry = new CV.Mat(Hr, Wr, CV.CV_32F), RX = rx.data32F, RY = ry.data32F;
      for (let y = 0, i = 0; y < Hr; y++) for (let x = 0; x < Wr; x++, i++) { RX[i] = x + (dx ? dx[i] : 0); RY[i] = y + (dy ? dy[i] : 0); }
      const A2 = new CV.Mat(), B2 = new CV.Mat();
      CV.remap(G.MX, A2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar()); CV.remap(G.MY, B2, rx, ry, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar());
      if (keepPrev) { del(rx, ry); PV = { G, cur, lastFull, d }; lastFull = null; } else { del(rx, ry, G.MX, G.MY, cur); dropFull(); }   // ③ 다듬기 회: 직전 것은 이번 회를 잴 때까지 둠
      G = { ...G, MX: A2, MY: B2 }; cur = renderG(true);
      const t1 = performance.now(); d = lookG(); tm.detectP = (tm.detectP || 0) + performance.now() - t1; rows.push(stageRow(d));
    };
    let PV = null, keepPrev = false;
    const dropPV = () => { if (PV) { del(PV.G.MX, PV.G.MY, PV.cur); if (PV.lastFull) PV.lastFull.delete(); PV = null; } };
    const onG = () => G.kx === 1 ? d : downD(d, G.kx, G.ky), pxG = () => (G.kx + G.ky) / 2;
    const worst = (r) => Math.max(r.h ? r.h.max : 0, r.v ? r.v.max : 0, !r.h && r.t ? r.t.max : 0);
    const P = self.F3_POLISH ?? 4; let np = 0;
    for (let it = 0; it < P; it++) {
      const b = worst(rows[rows.length - 1]), a = rows.length > 1 ? worst(rows[rows.length - 2]) : Infinity;
      if (b <= (self.F3_STOPB ?? 3) || (it >= 2 && b > 0.8 * a)) break;
      progress(Math.min(78, 62 + it * 5), `굴곡 다듬는 중 (${it + 1}회차)`); await nextFrame();
      const g = onG(), dy = fitSurface(g.rulesH.concat(g.tlines), true, g.xh, G.Wr, G.Hr, pxG()), dx = fitSurface(g.rulesV, false, g.xh, G.Wr, G.Hr, pxG());
      if (!dy && !dx) break; keepPrev = !self.F3_NOWORSE; apply(dy, dx); keepPrev = false; np++;
      if (PV) {                                          // ③ 이번 회에 더 휘었으면 직전 것으로 되돌리고 멈춤 (합성 휜 문서: 3.1 → 7.4 px이던 장)
        if (worst(rows[rows.length - 1]) > worst(rows[rows.length - 2])) { del(G.MX, G.MY, cur); dropFull(); G = PV.G; cur = PV.cur; lastFull = PV.lastFull; d = PV.d; PV = null; rows.pop(); tm.worse = 1; break; }
        dropPV();
      }
    }
    tm.polishPasses = np;
    if (self.F3_FINISH ?? 1) {
      progress(79, "세부 굴곡 다듬는 중"); await nextFrame();
      t = performance.now(); const g = onG(), dy = localField(g.rulesH.concat(finishText(g.tlines), g.rowlines || []), true, g.xh, G.Wr, G.Hr), dx = localField(g.rulesV, false, g.xh, G.Wr, G.Hr); tm.local = performance.now() - t;
      if (dy || dx) apply(dy, dx);
    }
    // the final picture: the grid's map at full size, the page cut from the photo once
    t = performance.now();
    if (G.kx !== 1) { cur.delete(); if (lastFull) { cur = lastFull; lastFull = null; } else { gridToFull(); cur = renderG(); } }
    dropFull(); if (photoH) photoH.delete(); tm.renderF = performance.now() - t;
    let MX = G.MX, MY = G.MY;
    del(MX, MY, photo);
    // trim the outer 0.4 % like v2
    const trim = (0.004 * Math.max(W, H)) | 0, base = cur.roi(new CV.Rect(trim, trim, W - 2 * trim, H - 2 * trim)).clone(); cur.delete(); cur = base;
    W = cur.cols; H = cur.rows; const N = W * H;
    d = { ...d, rulesH: d.rulesH.map((g) => ({ p: g.p.map((v) => v - trim), c: g.c.map((v) => v - trim) })), rulesV: d.rulesV.map((g) => ({ p: g.p.map((v) => v - trim), c: g.c.map((v) => v - trim) })), tlines: d.tlines.map((g) => ({ p: g.p.map((v) => v - trim), c: g.c.map((v) => v - trim) })) };
    progress(84, "그림자·얼룩 지우는 중"); await nextFrame();
    const gray = new CV.Mat(); CV.cvtColor(cur, gray, CV.COLOR_RGB2GRAY);
    const bgg = background(gray, xh), G0 = gray.data, ng = new Float32Array(N);
    for (let i = 0; i < N; i++) ng[i] = clamp(G0[i] / Math.max(bgg[i], 1), 0, 1.2);
    gray.delete();
    let nc = null;
    if (self.OLD_COLOR) { const chans = new CV.MatVector(); CV.split(cur, chans); nc = [];
      for (let c = 0; c < 3; c++) { const ch = chans.get(c), bg = background(ch, xh), D = ch.data, a = new Float32Array(N); for (let i = 0; i < N; i++) a[i] = clamp(D[i] / Math.max(bg[i], 1), 0, 1.2); nc.push(a); ch.delete(); }
      chans.delete(); }
    const black = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3;
    const tru = self.NO_TRUE || typeof trueColor !== "function" ? null : trueColor(cur, xh, black); cur.delete();
    S3.times = Object.fromEntries(Object.entries(tm).map(([k, v]) => [k, Math.round(v)])); S3.times.total = Math.round(performance.now() - T0); self.HYB_T3 = S3.times;
    // [수정] 화면에 그릴 종이 면의 그물: 찾은 면 위의 고른 간격 선(긴 변에 40칸, 다섯 칸마다 굵은 선 mj)을 사진 좌표로 (테두리 네 선은 뺌)
    let net = null; try { const mx = Math.max(model.Wp, model.Hp), nu = Math.max(5, Math.round(40 * model.Wp / mx)), nv = Math.max(5, Math.round(40 * model.Hp / mx)), at = (s, t) => { const p = model.proj(model.surf(s, t).X); return [p[0], p[1]]; };
      net = []; for (let i = 1; i < nu; i++) { const l = []; for (let j = 0; j <= 24; j++) l.push(at(i / nu * model.Wp, j / 24 * model.Hp)); l.mj = i % 5 === 0; net.push(l); }
      for (let j = 1; j < nv; j++) { const l = []; for (let i = 0; i <= 24; i++) l.push(at(i / 24 * model.Wp, j / nv * model.Hp)); l.mj = j % 5 === 0; net.push(l); }
      if (net.some((l) => l.some((p) => !isFinite(p[0]) || !isFinite(p[1])))) net = null; } catch (e) { net = null; }
    return { W, H, ng, nc, black, xh, rows, guides: d, tru, net };
  };
  S3.Model = Model; S3.jac = jac; S3.rod = rod; S3.mm3 = mm3;
  /* EXIF: FocalLengthIn35mmFilm (0xA405) from a JPEG, or null */
  S3.exifF35 = function (buf) {
    try {
      const v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null;
      let o = 2;
      while (o + 4 < v.byteLength) {
        const m = v.getUint16(o), len = v.getUint16(o + 2);
        if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
          const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = (p) => v.getUint16(t + p, le), u32 = (p) => v.getUint32(t + p, le);
          const ifd = (p, want) => { const n = u16(p); for (let i = 0; i < n; i++) { const e = p + 2 + 12 * i; if (u16(e) === want) return e; } return -1; };
          const e0 = ifd(u32(4), 0x8769); if (e0 < 0) return null;
          const e1 = ifd(u32(e0 + 8), 0xA405); if (e1 < 0) return null;
          const val = u16(e1 + 8); return val > 5 && val < 400 ? val : null;
        }
        if ((m & 0xFF00) !== 0xFF00) break; o += 2 + len;
      }
    } catch (e) {}
    return null;
  };
})();

/* ---- 2. 문서 3D (v2.5) ---- */
/* =====================================================================
   문서 3D (v2.5): the page as a sheet of paper in front of a camera.
   Paper bends but does not stretch, and a page lying on a table or in a book bends one way only: across
   the page, along a curve whose tangent turns by theta(a), while the lines at right angles to it (the
   "generators": the spine of a book, the axis of a curl) stay straight. So the sheet is
       X(a, b) = (La * xn(t), b, La * zn(t))      t = a / La,  xn' = cos theta,  zn' = sin theta
   (or with the two page axes swapped when it curls the other way), placed before the camera by a rotation
   R and a shift T and seen through the lens (focal length from the photo's EXIF).  a is the length along
   the paper itself, so unrolling the sheet at that length gives every letter its own size back - also the
   letters that lean away in the fold of a book.
   What is fitted to the photo: every point of every text line and ruled line found (a printed line is a
   line of constant height on the flat page, an upright rule one of constant width), and the page corners.
   flat / bent across / bent along is decided by the lines the fit did not see (half of them held back).
   ===================================================================== */
(function () {
  const D3 = self.D3 = { log: null };
  const S3 = self.S3 = { log: [] };                      // the EXIF reader below is also used by the 문서 mode
  const rod = (w) => {
    const th = Math.hypot(w[0], w[1], w[2]); if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const k0 = w[0] / th, k1 = w[1] / th, k2 = w[2] / th, c = Math.cos(th), s = Math.sin(th), v = 1 - c;
    return [c + k0 * k0 * v, k0 * k1 * v - k2 * s, k0 * k2 * v + k1 * s, k1 * k0 * v + k2 * s, c + k1 * k1 * v, k1 * k2 * v - k0 * s, k2 * k0 * v - k1 * s, k2 * k1 * v + k0 * s, c + k2 * k2 * v];
  };
  const mm3 = (A, B) => { const C = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; };
  const NT = 600;

  /* the sheet: axis "v" = bent across the page (generators upright, a book held upright), "u" = bent along */
  class Sheet {
    constructor(axis, La, Lb, K, f, cx, cy) {
      Object.assign(this, { axis, La, Lb, K, f, cx, cy });
      this.c = new Float64Array(K); this.R = [1, 0, 0, 0, 1, 0, 0, 0, 1]; this.T = [0, 0, 1]; this.build();
    }
    clone() { const s = new Sheet(this.axis, this.La, this.Lb, this.K, this.f, this.cx, this.cy); s.c = Float64Array.from(this.c); s.R = this.R.slice(); s.T = this.T.slice(); s.corr = this.corr && this.corr.map((v) => v.slice()); s.sideCorr = this.sideCorr && this.sideCorr.map((a) => a && a.map((v) => v.slice())); s.build(); return s; }
    // the point in the photo, with the corners pinned: a rigid sheet seen through a lens of a guessed focal length
    // cannot always reach four corners set anywhere; what it misses there is spread over the page (bilinear), so
    // the border runs through the corners exactly and the inside moves by less than that
    pt(t, b) {
      const p = this.proj(this.at(t, b).X); if (!this.corr) return [p[0], p[1]];
      // near each corner only (gone a third of the way in): the lines inside keep the sheet's own shape
      const [u, v] = this.uv(t, b), [W, H] = this.size(), s = clamp(u / W, 0, 1), r = clamp(v / H, 0, 1), F = self.D3_CORRF || 0.35;
      const fo = (ds, dr) => { const d = Math.hypot(ds, dr) / F; return d >= 1 ? 0 : (1 - d) * (1 - d); };
      const w = [(1 - s) * (1 - r) * fo(s, r), s * (1 - r) * fo(1 - s, r), s * r * fo(1 - s, 1 - r), (1 - s) * r * fo(s, 1 - r)];
      let x = p[0] + w.reduce((a, wi, i) => a + wi * this.corr[i][0], 0), y = p[1] + w.reduce((a, wi, i) => a + wi * this.corr[i][1], 0);
      if (this.sideCorr) {                   // each side onto the paper's own edge, fading out a quarter of the way in
        const G = self.D3_SIDEF || 0.1,   // only the margins follow the traced edge: the text keeps to the sheet (no wobble from a ragged edge)
        fd = (d) => d >= G ? 0 : (1 - d / G) * (1 - d / G);
        const pos = [[s, r], [r, 1 - s], [1 - s, 1 - r], [1 - r, s]];   // per side: (along it, distance in from it)
        for (let i = 0; i < 4; i++) { const sc2 = this.sideCorr[i]; if (!sc2) continue; const [al, dn] = pos[i], f = fd(dn); if (!f) continue;
          const k = al * (sc2.length - 1), j = Math.min(sc2.length - 2, k | 0), t2 = k - j, e = [sc2[j][0] * (1 - t2) + sc2[j + 1][0] * t2, sc2[j][1] * (1 - t2) + sc2[j + 1][1] * t2];
          x += f * e[0]; y += f * e[1]; }
      }
      return [x, y];
    }
    phi(t, k) { const K = this.K; return K < 2 ? 0 : Math.max(0, 1 - Math.abs(t * (K - 1) - k)); }
    build() {                                             // tables of the unrolled curve and its derivatives
      const K = this.K, N = NT, th = new Float64Array(N + 1), xn = new Float64Array(N + 1), zn = new Float64Array(N + 1), dx = new Float64Array((N + 1) * K), dz = new Float64Array((N + 1) * K);
      for (let j = 0; j <= N; j++) { const t = j / N; let v = 0; for (let k = 0; k < K; k++) v += this.c[k] * this.phi(t, k); th[j] = v; }
      for (let j = 1; j <= N; j++) {
        const h = 1 / N, c0 = Math.cos(th[j - 1]), c1 = Math.cos(th[j]), s0 = Math.sin(th[j - 1]), s1 = Math.sin(th[j]);
        xn[j] = xn[j - 1] + (c0 + c1) / 2 * h; zn[j] = zn[j - 1] + (s0 + s1) / 2 * h;
        for (let k = 0; k < K; k++) { const p0 = this.phi((j - 1) / N, k), p1 = this.phi(j / N, k);
          dx[j * K + k] = dx[(j - 1) * K + k] - (s0 * p0 + s1 * p1) / 2 * h; dz[j * K + k] = dz[(j - 1) * K + k] + (c0 * p0 + c1 * p1) / 2 * h; }
      }
      Object.assign(this, { th, xn, zn, dx, dz });
    }
    // the point at (t along the bend, b along the generators) and its derivatives
    at(t, b, need) {
      const N = NT, K = this.K, La = this.La;
      let xn, zn, th, j = 0, w = 0, ext = 0;
      if (t <= 0) { th = this.th[0]; xn = t * Math.cos(th); zn = t * Math.sin(th); j = 0; w = 0; ext = t; }
      else if (t >= 1) { th = this.th[N]; xn = this.xn[N] + (t - 1) * Math.cos(th); zn = this.zn[N] + (t - 1) * Math.sin(th); j = N; w = 0; ext = t - 1; }
      else { const u = t * N; j = Math.min(N - 1, u | 0); w = u - j; th = this.th[j] * (1 - w) + this.th[j + 1] * w; xn = this.xn[j] * (1 - w) + this.xn[j + 1] * w; zn = this.zn[j] * (1 - w) + this.zn[j + 1] * w; }
      const X = this.axis === "v" ? [La * xn, b, La * zn] : [b, La * xn, La * zn];
      if (!need) return { X };
      const ct = Math.cos(th), st = Math.sin(th), put = (p, q) => this.axis === "v" ? [p, 0, q] : [0, p, q];
      const dt = put(La * ct, La * st), db = this.axis === "v" ? [0, 1, 0] : [1, 0, 0], dL = put(xn, zn), dc = [];
      for (let k = 0; k < K; k++) {
        let gx, gz;
        if (t > 0 && t < 1) { gx = this.dx[j * K + k] * (1 - w) + this.dx[(j + 1) * K + k] * w; gz = this.dz[j * K + k] * (1 - w) + this.dz[(j + 1) * K + k] * w; }
        else { const jj = t <= 0 ? 0 : N, ph = this.phi(t <= 0 ? 0 : 1, k); gx = this.dx[jj * K + k] - ext * st * ph; gz = this.dz[jj * K + k] + ext * ct * ph; }
        dc.push(put(La * gx, La * gz));
      }
      return { X, dt, db, dL, dc };
    }
    proj(X) {
      const R = this.R, T = this.T;
      const x = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + T[0], y = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + T[1], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + T[2];
      return [this.f * x / z + this.cx, this.f * y / z + this.cy, x, y, z];
    }
    // flat page (u, v) in page px  <->  (t, b)
    tb(u, v) { return this.axis === "v" ? [u / this.La, v] : [v / this.La, u]; }
    uv(t, b) { return this.axis === "v" ? [t * this.La, b] : [b, t * this.La]; }
    size() { return this.axis === "v" ? [this.La, this.Lb] : [this.Lb, this.La]; }
  }

  /* pose from the plane homography page px -> photo (K known) */
  function poseFromH(Hm, f, cx, cy) {
    const Ki = [1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1], M = mm3(Ki, Hm);
    const m1 = [M[0], M[3], M[6]], m2 = [M[1], M[4], M[7]], m3 = [M[2], M[5], M[8]];
    let lam = 2 / (Math.hypot(...m1) + Math.hypot(...m2)); if (m3[2] * lam < 0) lam = -lam;
    const r1 = m1.map((v) => v * lam), r2 = m2.map((v) => v * lam), T = m3.map((v) => v * lam);
    const n1 = Math.hypot(...r1), a = r1.map((v) => v / n1), d = a[0] * r2[0] + a[1] * r2[1] + a[2] * r2[2];
    let b = r2.map((v, i) => v - d * a[i]); const n2 = Math.hypot(...b); b = b.map((v) => v / n2);
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    return { R: [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]], T };
  }

  /* one point's residual and Jacobians: d/d(rotation 3, shift 3, bend K, La) and d/d(the line's constant), d/d(free) */
  function pointJ(m, t, b, px, py) {
    const r = m.at(t, b, true), pr = m.proj(r.X), f = m.f, x = pr[2], y = pr[3], z = pr[4], R = m.R;
    const P = [f / z, 0, -f * x / (z * z), 0, f / z, -f * y / (z * z)];
    const Q = [P[0] * R[0] + P[2] * R[6], P[0] * R[1] + P[2] * R[7], P[0] * R[2] + P[2] * R[8], P[4] * R[3] + P[5] * R[6], P[4] * R[4] + P[5] * R[7], P[4] * R[5] + P[5] * R[8]];
    const X = r.X, q2 = (v) => [Q[0] * v[0] + Q[1] * v[1] + Q[2] * v[2], Q[3] * v[0] + Q[4] * v[1] + Q[5] * v[2]];
    // rotation R exp(w): d/dw = -Q [X]x ; columns of [X]x are (0, X2, -X1), (-X2, 0, X0), (X1, -X0, 0)
    const w0 = q2([0, X[2], -X[1]]), w1 = q2([-X[2], 0, X[0]]), w2 = q2([X[1], -X[0], 0]);
    const jx = [-w0[0], -w1[0], -w2[0], P[0], P[1], P[2]], jy = [-w0[1], -w1[1], -w2[1], P[3], P[4], P[5]];
    for (const v of r.dc) { const a = q2(v); jx.push(a[0]); jy.push(a[1]); }
    const L = q2(r.dL); jx.push(L[0]); jy.push(L[1]);
    return { rx: pr[0] - px, ry: pr[1] - py, jx, jy, Jt: q2(r.dt), Jb: q2(r.db) };
  }

  /* observations: guides found in an image -> points in the photo, with their page coordinates */
  function observations(d, toPhoto, pageOf, m, maxPts) {
    const lines = [], all = [...d.rulesH.map((g) => [g, true, 1]), ...d.tlines.map((g) => [g, true, 0.5]), ...d.rulesV.map((g) => [g, false, 1])];
    const total = all.reduce((a, [g]) => a + g.p.length, 0), stride = Math.max(1, Math.ceil(total / maxPts));
    for (const [g, hor, w] of all) {
      const pts = [];
      for (let i = 0; i < g.p.length; i += stride) { const x = hor ? g.p[i] : g.c[i], y = hor ? g.c[i] : g.p[i], ph = toPhoto(x, y); if (ph) pts.push({ pg: pageOf(x, y), px: ph[0], py: ph[1] }); }
      if (pts.length < 4) continue;
      // a horizontal line has a constant v: on the "v" sheet that is b (free t), on the "u" sheet t (free b)
      const constT = hor ? m.axis === "u" : m.axis === "v";
      const tbs = pts.map((p) => m.tb(p.pg[0], p.pg[1]));
      lines.push({ hor, w, constT, k: median(tbs.map((v) => constT ? v[0] : v[1])), pts: pts.map((p, i) => ({ px: p.px, py: p.py, q: constT ? tbs[i][1] : tbs[i][0] })) });
    }
    return lines;
  }

  /* Levenberg-Marquardt over pose, bend, length and the line constants; the free coordinate of every point is
     eliminated (each point slides along its own line) */
  function fit(m, lines, corners, opt) {
    const K = m.K, NG = 6 + K + 1, L = lines.length, G = NG + L, iters = opt.iters ?? 30;
    const lamS = opt.smooth ?? 3, lamM = opt.mean ?? 1, cw = opt.cw ?? 20;
    let robust = lines.map((l) => new Float64Array(l.pts.length).fill(1));
    const evalCost = (mm, ks, qs) => {
      let e = 0;
      lines.forEach((l, li) => l.pts.forEach((p, i) => { const t = l.constT ? ks[li] : qs[li][i], b = l.constT ? qs[li][i] : ks[li], pr = mm.proj(mm.at(t, b).X); e += robust[li][i] * l.w * (p.w || 1) * ((pr[0] - p.px) ** 2 + (pr[1] - p.py) ** 2); }));
      for (const c of corners) { const pr = mm.proj(mm.at(c.t, c.b).X); e += cw * ((pr[0] - c.px) ** 2 + (pr[1] - c.py) ** 2); }
      for (let k = 1; k < K - 1; k++) e += lamS * lamS * (mm.c[k - 1] - 2 * mm.c[k] + mm.c[k + 1]) ** 2 * 1e4;
      if (K) { let s = 0; for (let k = 0; k < K; k++) s += mm.c[k]; e += lamM * lamM * (s / K) ** 2 * 1e4; }
      return e;
    };
    let ks = Float64Array.from(lines.map((l) => l.k)), qs = lines.map((l) => Float64Array.from(l.pts.map((p) => p.q)));
    let mu = 1e-3, cur = Infinity;
    for (let it = 0; it < iters; it++) {
      // robust weights from the residuals
      const res = []; lines.forEach((l, li) => l.pts.forEach((p, i) => { const t = l.constT ? ks[li] : qs[li][i], b = l.constT ? qs[li][i] : ks[li], pr = m.proj(m.at(t, b).X); res.push(Math.hypot(pr[0] - p.px, pr[1] - p.py)); }));
      const sg = 1.4826 * median(res) + 0.5; let n = 0;
      robust = lines.map((l) => Float64Array.from(l.pts, (p) => { const r = res[n++]; return p.hard ? 1 : 1 / (1 + (r / (2.5 * sg)) ** 2); }));   // a point set by hand counts in full
      cur = evalCost(m, ks, qs);
      const S = new Float64Array(G * G), g = new Float64Array(G), back = [];
      const add = (ids, jx, jy, rx, ry, w) => { for (let a = 0; a < ids.length; a++) { const ia = ids[a], ax = jx[a] * w, ay = jy[a] * w; g[ia] += ax * rx + ay * ry; const row = ia * G; for (let b = 0; b < ids.length; b++) S[row + ids[b]] += ax * jx[b] + ay * jy[b]; } };
      const gl = Array.from({ length: NG }, (_, i) => i);
      lines.forEach((l, li) => {
        const bl = [];
        l.pts.forEach((p, i) => {
          const t = l.constT ? ks[li] : qs[li][i], b = l.constT ? qs[li][i] : ks[li], J = pointJ(m, t, b, p.px, p.py), w = robust[li][i] * l.w * (p.w || 1);
          const Jk = l.constT ? J.Jt : J.Jb, Jq = l.constT ? J.Jb : J.Jt;
          const ids = l.fixed ? gl : gl.concat([NG + li]), jx = l.fixed ? J.jx : J.jx.concat([Jk[0]]), jy = l.fixed ? J.jy : J.jy.concat([Jk[1]]);
          add(ids, jx, jy, J.rx, J.ry, w);
          // Schur: subtract e e^T / c with e = J^T Jq w, c = Jq.Jq w
          const c = w * (Jq[0] * Jq[0] + Jq[1] * Jq[1]) + 1e-9, dd = w * (Jq[0] * J.rx + Jq[1] * J.ry), e = ids.map((_, a) => w * (jx[a] * Jq[0] + jy[a] * Jq[1]));
          for (let a = 0; a < ids.length; a++) { const va = e[a] / c; g[ids[a]] -= va * dd; const row = ids[a] * G; for (let b = 0; b < ids.length; b++) S[row + ids[b]] -= va * e[b]; }
          bl.push({ ids, e, c, dd });
        });
        back.push(bl);
      });
      for (const c of corners) { const J = pointJ(m, c.t, c.b, c.px, c.py); add(gl, J.jx, J.jy, J.rx, J.ry, cw); }
      // priors on the bend: smooth (second differences) and no overall turn (that is the pose's)
      const pri = (ids, vals, r, w) => { for (let a = 0; a < ids.length; a++) { g[ids[a]] += w * vals[a] * r; for (let b = 0; b < ids.length; b++) S[ids[a] * G + ids[b]] += w * vals[a] * vals[b]; } };
      for (let k = 1; k < K - 1; k++) pri([6 + k - 1, 6 + k, 6 + k + 1], [1, -2, 1], m.c[k - 1] - 2 * m.c[k] + m.c[k + 1], lamS * lamS * 1e4);
      if (K) { let s = 0; for (let k = 0; k < K; k++) s += m.c[k]; pri(Array.from({ length: K }, (_, k) => 6 + k), new Array(K).fill(1 / K), s / K, lamM * lamM * 1e4); }
      if (!K) S[6 * G + 6] += 1e6;                         // a flat sheet keeps its length (the corners hold it)
      lines.forEach((l, li) => { if (l.fixed) S[(NG + li) * G + NG + li] += 1e9; });   // a border's constant is known
      let ok = false;
      for (let tries = 0; tries < 8 && !ok; tries++) {
        const A2 = Float64Array.from(S); for (let i = 0; i < G; i++) A2[i * G + i] += mu * (S[i * G + i] + 1e-6) + 1e-9;
        const dg = cholSolve(A2, g.map((v) => -v), G);
        const m2 = m.clone(); m2.R = mm3(m.R, rod([dg[0], dg[1], dg[2]])); m2.T = [m.T[0] + dg[3], m.T[1] + dg[4], m.T[2] + dg[5]];
        for (let k = 0; k < K; k++) m2.c[k] += dg[6 + k];
        m2.La = Math.max(0.5 * m.La, m.La + dg[6 + K]); m2.build();
        const ks2 = ks.map((v, li) => v + dg[NG + li]);
        const qs2 = qs.map((qq, li) => Float64Array.from(qq, (v, i) => { const B = back[li][i]; let s = B.dd; for (let a = 0; a < B.ids.length; a++) s += B.e[a] * dg[B.ids[a]]; return v - s / B.c; }));
        const c2 = evalCost(m2, ks2, qs2);
        if (c2 < cur) { Object.assign(m, { R: m2.R, T: m2.T, c: m2.c, La: m2.La }); m.build(); ks = ks2; qs = qs2; mu = Math.max(1e-7, mu / 3); ok = true; if ((cur - c2) / cur < (opt.tol ?? 1e-5)) it = iters; cur = c2; }
        else mu *= 6;
      }
      if (!ok) break;
    }
    lines.forEach((l, li) => { l.k = ks[li]; l.pts.forEach((p, i) => { p.q = qs[li][i]; }); });
    const res = []; lines.forEach((l) => l.pts.forEach((p) => { const t = l.constT ? l.k : p.q, b = l.constT ? p.q : l.k, pr = m.proj(m.at(t, b).X); res.push(Math.hypot(pr[0] - p.px, pr[1] - p.py)); }));
    return { med: res.length ? median(res) : 0, n: res.length };
  }

  /* a line the fit did not see: its own constant and points slide to fit the sheet as it is; how far it stays off */
  function heldOut(m, l) {
    let k = l.k; const q = Float64Array.from(l.pts.map((p) => p.q));
    for (let it = 0; it < 8; it++) {
      let H = 0, gg = 0; const parts = [];
      l.pts.forEach((p, i) => {
        const t = l.constT ? k : q[i], b = l.constT ? q[i] : k, J = pointJ(m, t, b, p.px, p.py), Jk = l.constT ? J.Jt : J.Jb, Jq = l.constT ? J.Jb : J.Jt;
        const c = Jq[0] ** 2 + Jq[1] ** 2 + 1e-9, e = Jk[0] * Jq[0] + Jk[1] * Jq[1], dd = Jq[0] * J.rx + Jq[1] * J.ry;
        H += Jk[0] ** 2 + Jk[1] ** 2 - e * e / c; gg += Jk[0] * J.rx + Jk[1] * J.ry - e * dd / c; parts.push({ c, e, dd });
      });
      const dk = H > 1e-12 ? -gg / H : 0; k += dk; parts.forEach((P, i) => { q[i] -= (P.dd + P.e * dk) / P.c; });
    }
    const r = l.pts.map((p, i) => { const t = l.constT ? k : q[i], b = l.constT ? q[i] : k, pr = m.proj(m.at(t, b).X); return Math.hypot(pr[0] - p.px, pr[1] - p.py); });
    return median(r);
  }

  /* flat page px -> photo for every output pixel (on a 4 px grid, interpolated) */
  function pageMaps(m, Wo, Ho, s) {
    const g = 4, gw = Math.ceil((Wo - 1) / g) + 1, gh = Math.ceil((Ho - 1) / g) + 1, GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const [t, b] = m.tb((i * g) / s, (j * g) / s), p = m.pt(t, b); GX[j * gw + i] = p[0]; GY[j * gw + i] = p[1]; }
    const MX = new CV.Mat(Ho, Wo, CV.CV_32F), MY = new CV.Mat(Ho, Wo, CV.CV_32F), X = MX.data32F, Y = MY.data32F;
    for (let y = 0; y < Ho; y++) {
      const fy = y / g, j = Math.min(gh - 2, fy | 0), ty = fy - j;
      for (let x = 0; x < Wo; x++) {
        const fx = x / g, i = Math.min(gw - 2, fx | 0), tx = fx - i, a = j * gw + i, o = y * Wo + x;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        X[o] = GX[a] * w00 + GX[a + 1] * w10 + GX[a + gw] * w01 + GX[a + gw + 1] * w11;
        Y[o] = GY[a] * w00 + GY[a + 1] * w10 + GY[a + gw] * w01 + GY[a + gw + 1] * w11;
      }
    }
    return { MX, MY };
  }
  const bil = (A, W, H, x, y) => { if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return null; const i = Math.min(W - 2, x | 0), j = Math.min(H - 2, y | 0), tx = x - i, ty = y - j, o = j * W + i; return A[o] * (1 - tx) * (1 - ty) + A[o + 1] * tx * (1 - ty) + A[o + W] * (1 - tx) * ty + A[o + W + 1] * tx * ty; };

  /* the sheet's grid in photo coordinates (for drawing over the photo) */
  D3.grid = function (m, nu, nv) {
    const [Wp, Hp] = m.size(), L = [];
    for (let i = 0; i <= nu; i++) { const u = i / nu * Wp, pts = []; for (let j = 0; j <= 40; j++) { const [t, b] = m.tb(u, j / 40 * Hp); pts.push(m.pt(t, b)); } L.push(pts); }
    for (let j = 0; j <= nv; j++) { const v = j / nv * Hp, pts = []; for (let i = 0; i <= 40; i++) { const [t, b] = m.tb(i / 40 * Wp, v); pts.push(m.pt(t, b)); } L.push(pts); }
    return L;
  };

  /* fit one kind of sheet to the lines (copies of them), from the corner plane */
  function fitSheet(kind, base, linesOf, corners, K, opt) {
    const m = new Sheet(kind === "u" ? "u" : "v", 0, 0, kind === "flat" ? 0 : K, base.f, base.cx, base.cy);
    const [W0, H0] = base.size0; m.La = m.axis === "v" ? W0 : H0; m.Lb = m.axis === "v" ? H0 : W0; m.R = base.R.slice(); m.T = base.T.slice(); m.build();
    const lines = linesOf(m), cs = corners.map((c) => { const [t, b] = m.tb(c.u, c.v); return { t, b, px: c.px, py: c.py }; });
    return { m, lines, cs };
  }
  // the corners slide with the sheet's length: (u at the far side) = the whole length
  const cornerTB = (m, c) => { const [W, H] = m.size(); return m.tb(c.u > 0 ? W : 0, c.v > 0 ? H : 0); };

  D3.choose = function (base, linesOf, corners, opt) {
    const K = opt.K ?? 14, kinds = opt.kinds || ["flat", "v", "u"], out = {};
    for (const kind of kinds) {
      // held-out: two folds over the lines (alternate in their order down / across the page)
      let tot = 0, n = 0;
      for (let f = 0; f < 2; f++) {
        const { m, lines } = fitSheet(kind, base, linesOf, corners, K, opt);
        const ord = lines.map((l, i) => i).sort((a, b) => lines[a].k - lines[b].k), train = [], test = [];
        ord.forEach((i, r) => (r % 2 === f ? test : train).push(lines[i]));
        if (train.length < 3 || test.length < 2) { tot = Infinity; break; }
        const cs = corners.map((c) => { const [t, b] = cornerTB(m, c); return { t, b, px: c.px, py: c.py }; });
        fit(m, train, cs, opt);
        for (const l of test) { const e = heldOut(m, l); tot += e * l.pts.length; n += l.pts.length; }
      }
      out[kind] = n ? tot / n : Infinity;
    }
    const tol = opt.tol ?? 1.05; let best = "flat";
    for (const k of ["v", "u"]) if (out[k] < out[best] / tol - 0.03) best = k;
    return { best, err: out };
  };

  /* raw evidence: guides found in an image -> points in the photo with their flat-page coordinates (any sheet) */
  function rawLines(d, toPhoto, pageOf, maxPts) {
    const out = [], all = [...d.rulesH.map((g) => [g, true, 1]), ...d.tlines.map((g) => [g, true, 0.5]), ...d.rulesV.map((g) => [g, false, 1])];
    const total = all.reduce((a, [g]) => a + g.p.length, 0), stride = Math.max(1, Math.ceil(total / maxPts));
    for (const [g, hor, w] of all) {
      const pts = [];
      for (let i = 0; i < g.p.length; i += stride) { const x = hor ? g.p[i] : g.c[i], y = hor ? g.c[i] : g.p[i], ph = toPhoto(x, y); if (ph) pts.push({ pg: pageOf(x, y), px: ph[0], py: ph[1] }); }
      if (pts.length >= 4) out.push({ hor, w, pts });
    }
    return out;
  }
  // the same lines as unknowns of one sheet: a horizontal line has a constant v (b on the "v" sheet, t on the "u" sheet)
  function modelLines(raw, m) {
    return raw.map((l) => {
      const constT = l.hor ? m.axis === "u" : m.axis === "v", tbs = l.pts.map((p) => m.tb(p.pg[0], p.pg[1]));
      return { hor: l.hor, w: l.w, constT, k: median(tbs.map((v) => constT ? v[0] : v[1])), pts: l.pts.map((p, i) => ({ px: p.px, py: p.py, q: constT ? tbs[i][1] : tbs[i][0] })) };
    });
  }
  // a point the page's border passes through (a corner pulled, a border handle set by hand): a line of the border
  // with its constant known (v = 0 for the top ...), sliding along it
  function borderLines(m, pins) {
    const [Wp, Hp] = m.size(), out = [];
    for (const side of [0, 1, 2, 3]) {
      const pts = pins.filter((p) => p.side === side); if (!pts.length) continue;
      const hor = side % 2 === 0, uv = (sv) => side === 0 ? [sv * Wp, 0] : side === 1 ? [Wp, sv * Hp] : side === 2 ? [(1 - sv) * Wp, Hp] : [0, (1 - sv) * Hp];
      const constT = hor ? m.axis === "u" : m.axis === "v", tb0 = m.tb(...uv(0.5));
      out.push({ hor, w: 1, constT, fixed: true, k: constT ? tb0[0] : tb0[1], pts: pts.map((p) => { const tb = m.tb(...uv(p.s)); return { px: p.px, py: p.py, q: constT ? tb[1] : tb[0], w: p.w || self.D3_PINW || 60, hard: !p.w }; }) });
    }
    return out;
  }
  const inQuad = (q, x, y, pad) => {      // inside the corner frame (pushed out by pad px)
    let c = q.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]);
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], nx = b[1] - a[1], ny = a[0] - b[0], L = Math.hypot(nx, ny) || 1, sc = ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny) > 0 ? 1 : -1;
      if (sc * ((x - a[0]) * nx + (y - a[1]) * ny) / L < -pad) return false; }
    return true;
  };
  /* along each side of the predicted border: the strongest paper-to-background step within a short search across
     it (brighter inside); kept where it agrees with its neighbours (a keyboard edge or a shadow nearby does not) */
  function findEdges(m, G, PW, PH, corners) {
    const D = Math.max(PW, PH), r = Math.round((self.D3_EDGER || 0.025) * D), out = [], px = (x, y) => { const i = Math.round(x), j = Math.round(y); return i < 0 || j < 0 || i >= PW || j >= PH ? -1 : G[j * PW + i]; };
    const cx = corners.reduce((a, p) => a + p[0] / 4, 0), cy = corners.reduce((a, p) => a + p[1] / 4, 0);
    for (let side = 0; side < 4; side++) {
      const found = [];
      for (let k = 2; k <= 18; k++) {
        const sv = k / 20, p = D3.edgeAt(m, side, sv), q2 = D3.edgeAt(m, side, sv + 0.01);
        let tx = q2[0] - p[0], ty = q2[1] - p[1]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
        let nx = -ty, ny = tx; if ((cx - p[0]) * nx + (cy - p[1]) * ny < 0) { nx = -nx; ny = -ny; }   // n points into the page
        let best = 0, bo = 0;
        for (let o = -r; o <= r; o++) {
          const a = px(p[0] + nx * (o + 2), p[1] + ny * (o + 2)), b = px(p[0] + nx * (o - 2), p[1] + ny * (o - 2));
          if (a < 0 || b < 0) continue; const step = a - b;        // inside brighter than outside
          if (step > best) { best = step; bo = o; }
        }
        if (best >= (self.D3_EDGEMIN || 18)) found.push({ side, s: sv, off: bo, px: p[0] + nx * bo, py: p[1] + ny * bo, w: self.D3_EDGEW || 3 });
      }
      if (found.length < 5) continue;
      // agree with the neighbours: offsets that run smoothly (a median of three, off by little)
      const keep = found.filter((f, i) => { const nb = found.slice(Math.max(0, i - 2), i + 3).map((g) => g.off); return Math.abs(f.off - median(nb)) <= 0.004 * D; });
      if (keep.length >= 5) out.push(...keep);
    }
    return out;
  }
  /* the paper's edge between two corners: along the straight line from one to the next, the strongest step from the
     paper's colour (taken just inside) to the background, within a short way across it; kept where neighbours
     agree. Returns per side the points found, each with its place along the side (0 at the side's first corner). */
  function traceSides(lab, corners) {
    const { L, W, H, sc } = lab, D = Math.max(W, H), Q = corners.map((p) => [p[0] * sc, p[1] * sc]), out = [];
    const at = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [L[i] * 0.6, L[i + 1], L[i + 2]]; };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const cx = Q.reduce((a, p) => a + p[0] / 4, 0), cy = Q.reduce((a, p) => a + p[1] / 4, 0), r = Math.round((self.D3_TRACER || 0.03) * D);
    for (let i = 0; i < 4; i++) {
      const a = Q[i], b = Q[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      let n = [-d[1], d[0]]; if ((cx - a[0]) * n[0] + (cy - a[1]) * n[1] < 0) n = [-n[0], -n[1]];
      const inS = []; for (let sv = 0.2; sv <= 0.8; sv += 0.05) for (const k of [0.03, 0.045, 0.06]) inS.push(at(a[0] + d[0] * sv * len + n[0] * k * D, a[1] + d[1] * sv * len + n[1] * k * D));
      const paper = [0, 1, 2].map((k) => median(inS.map((v) => v[k]))), spread = percentile(inS.map((v) => dist(v, paper)), 80), need = Math.max(12, 2.5 * spread);
      const pts = [];
      for (let k = 1; k < 40; k++) {
        const sv = k / 40, p = [a[0] + d[0] * sv * len, a[1] + d[1] * sv * len]; let best = 0, bo = 0;
        for (let o = -r; o <= r; o++) { let ins = 0, outs = 0;
          for (const e of [2, 3, 4]) { ins += dist(at(p[0] + n[0] * (o + e), p[1] + n[1] * (o + e)), paper); outs += dist(at(p[0] + n[0] * (o - e), p[1] + n[1] * (o - e)), paper); }
          const st = (outs - ins) / 3; if (st > best && ins / 3 < need) { best = st; bo = o; } }
        if (best >= need) pts.push({ sv, o: bo });
      }
      const keep = pts.filter((q, j) => { const nb = pts.slice(Math.max(0, j - 2), j + 3).map((g) => g.o); return nb.length >= 3 && Math.abs(q.o - median(nb)) <= Math.max(2, 0.006 * D); });
      out.push(keep.length >= 8 ? keep.map((q) => ({ side: i, s: q.sv, px: (a[0] + d[0] * q.sv * len + n[0] * q.o) / sc, py: (a[1] + d[1] * q.sv * len + n[1] * q.o) / sc, w: self.D3_TRACEW || 3 })) : []);
    }
    return out;
  }
  // how far each side of the sheet (as drawn, corners pinned) stays off the traced edge, along that side: 21 steps
  function sideResiduals(m, trace, D) {
    return [0, 1, 2, 3].map((side) => {
      const pts = trace[side]; if (!pts || pts.length < 8) return null;
      const border = []; for (let k = 0; k <= 100; k++) border.push(D3.edgeAt(m, side, k / 100));
      const bins = Array.from({ length: 21 }, () => []);
      for (const p of pts) { let bk = 0, bd = Infinity; for (let k = 0; k <= 100; k++) { const dd = (border[k][0] - p.px) ** 2 + (border[k][1] - p.py) ** 2; if (dd < bd) { bd = dd; bk = k; } }
        if (Math.sqrt(bd) > 0.03 * D) continue; bins[Math.round(bk / 5)].push([p.px - border[bk][0], p.py - border[bk][1]]); }
      // near a corner the traced edge turns (a rounded corner, a curl, the next edge): it is not followed there -
      // the border runs straight into the corner, no hook
      const val = bins.map((b, k) => b.length && k > 2 && k < 18 ? [median(b.map((v) => v[0])), median(b.map((v) => v[1]))] : null);
      val[0] = val[20] = [0, 0];                       // the corners are pinned already
      for (let k = 1; k < 20; k++) if (!val[k]) { let a = k - 1, b = k + 1; while (!val[b]) b++; const t = (k - a) / (b - a); val[k] = [val[a][0] * (1 - t) + val[b][0] * t, val[a][1] * (1 - t) + val[b][1] * t]; }
      return val.map((v, k) => k === 0 || k === 20 ? v : [(val[k - 1][0] + 2 * v[0] + val[k + 1][0]) / 4, (val[k - 1][1] + 2 * v[1] + val[k + 1][1]) / 4]);
    });
  }
  D3.border = function (m, n) {          // the sheet's outline in the photo, TL -> TR -> BR -> BL
    const out = []; for (let side = 0; side < 4; side++) for (let k = 0; k < n; k++) out.push(D3.edgeAt(m, side, k / n)); return out;
  };
  D3.edgeAt = function (m, side, sv) {
    const [Wp, Hp] = m.size(), [u, v] = side === 0 ? [sv * Wp, 0] : side === 1 ? [Wp, sv * Hp] : side === 2 ? [(1 - sv) * Wp, Hp] : [0, (1 - sv) * Hp];
    const [t, b] = m.tb(u, v); return m.pt(t, b);
  };

  /* the surface: lines found on the page put the sheet in place. Runs on the working copy, before the scan, so
     the grid can be shown over the photo and the border set by hand; the scan then only unrolls it. */
  D3.analyze = async function (src, corners, opt0 = {}) {
    const T0 = performance.now(), tm = {}, aLong = opt0.long || self.D3_ALONG || 2000, step = opt0.step || (() => {});
    const thick0 = self.THICK_ALONG; self.THICK_ALONG = self.D3_THICK ?? false;   // (measuring bowed lines by their thickness along them: tried, no gain - off)
    try {
      const rgba = CV.imread(src), photo = new CV.Mat(); CV.cvtColor(rgba, photo, CV.COLOR_RGBA2RGB); rgba.delete();
      const PW = photo.cols, PH = photo.rows, cx = PW / 2, cy = PH / 2, f35 = ST.f35;
      const f = self.D3_FOCAL ? self.D3_FOCAL * Math.hypot(PW, PH) : (f35 > 8 && f35 < 300 ? f35 : 25) / 43.27 * Math.hypot(PW, PH);
      const [tl, tr, br, bl] = corners, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
      let w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
      { const a = metricAspect(corners, PW, PH, f35), n = w0 / h0; if (a && a / n > 0.85 && a / n < 1.18) { const s = Math.sqrt(w0 * h0); w0 = s * Math.sqrt(a); h0 = s / Math.sqrt(a); } }
      const sc = aLong / Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
      const sp = CV.matFromArray(4, 1, CV.CV_32FC2, corners.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
      const Mp = CV.getPerspectiveTransform(sp, dp), Mi = CV.getPerspectiveTransform(dp, sp), Minv = Array.from(Mi.data64F);
      const warped = new CV.Mat(); CV.warpPerspective(photo, warped, Mp, new CV.Size(W, H), CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar());
      del(sp, dp, Mp, Mi);
      // a cover / poster / photo: no surface to find (as in 문서)
      { const BD = warped.data, gs = []; for (let i = 0; i < W * H; i += 13) gs.push(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
        const hb = new Float32Array(64); for (const v of gs) hb[Math.min(63, v >> 2)]++;
        let mb = 0, best = -1; for (let b = 0; b < 64; b++) { let tt = 0; for (let k = -2; k <= 2; k++) { const j = b + k; if (j >= 0 && j < 64) tt += hb[j] * (3 - Math.abs(k)); } if (tt > best) { best = tt; mb = b; } }
        if (!self.NO_PHOTOMODE && (self.PHOTOMODE || (mb * 4 + 2) / Math.max(percentile(gs, 95), 1) < 0.6)) { warped.delete(); photo.delete(); return { photo: true, kind: "flat", PW, PH }; } }
      step("표선·글자줄 찾는 중"); await nextFrame();
      let t = performance.now(), d = detect(warped); tm.detect1 = performance.now() - t; warped.delete();
      const toPhoto0 = (x, y) => { const z = Minv[6] * x + Minv[7] * y + Minv[8]; return [(Minv[0] * x + Minv[1] * y + Minv[2]) / z, (Minv[3] * x + Minv[4] * y + Minv[5]) / z]; };
      const pose = poseFromH(Minv, f, cx, cy), base = { f, cx, cy, R: pose.R, T: pose.T, size0: [W - 1, H - 1] };
      const cornerObs = [[0, 0, tl], [1, 0, tr], [1, 1, br], [0, 1, bl]].map(([u, v, p]) => ({ u, v, px: p[0], py: p[1] }));
      const opt = { K: self.D3_K || 24, iters: self.D3_IT || 30, smooth: self.D3_SMOOTH ?? 1, mean: 1, cw: self.D3_CW ?? 20, tol: self.D3_TOL || 1.05 }, maxPts = self.D3_PTS || 2500;
      let raw = rawLines(d, toPhoto0, (x, y) => [x, y], maxPts);
      step("종이 모양 살피는 중"); await nextFrame();
      t = performance.now();
      const ch = self.D3_KIND ? { best: self.D3_KIND, err: {} } : D3.choose(base, (m) => modelLines(raw, m), cornerObs, opt); tm.choose = performance.now() - t;
      t = performance.now();
      const { m } = fitSheet(ch.best, base, (mm) => modelLines(raw, mm), cornerObs, opt.K, opt);
      const csOf = (mm) => cornerObs.map((c) => { const [tt, b] = cornerTB(mm, c); return { t: tt, b, px: c.px, py: c.py }; });
      let fr = fit(m, modelLines(raw, m), csOf(m), opt); tm.fit1 = performance.now() - t;
      // a second look on the unrolled page (lines the bent photo hid are found there), refit from those
      if (ch.best !== "flat" && (self.D3_ROUNDS ?? 2) >= 2) {
        step("종이 모양 다시 계산 중"); await nextFrame();
        const [Wp, Hp] = m.size(), s = aLong / Math.max(Wp, Hp), Wo = Math.round(Wp * s), Ho = Math.round(Hp * s);
        t = performance.now(); const mp = pageMaps(m, Wo, Ho, s), out = new CV.Mat(); CV.remap(photo, out, mp.MX, mp.MY, CV.INTER_CUBIC, CV.BORDER_REPLICATE, new CV.Scalar());
        d = detect(out); out.delete(); tm.detect2 = performance.now() - t;
        const mx = mp.MX.data32F, my = mp.MY.data32F;
        raw = rawLines(d, (x, y) => { const a = bil(mx, Wo, Ho, x, y), b = bil(my, Wo, Ho, x, y); return a == null ? null : [a, b]; }, (x, y) => [x / s, y / s], maxPts);
        del(mp.MX, mp.MY);
        t = performance.now(); fr = fit(m, modelLines(raw, m), csOf(m), opt); tm.fit2 = performance.now() - t;
      }
      // the paper's own edges near the border the sheet predicts: points where the photo steps from paper to background
      t = performance.now();
      const lsc = Math.min(1, 1000 / Math.max(PW, PH)), smc = new CV.Mat(); CV.resize(photo, smc, new CV.Size(0, 0), lsc, lsc, CV.INTER_AREA);
      const blr = new CV.Mat(); CV.GaussianBlur(smc, blr, new CV.Size(3, 3), 0); smc.delete();
      const labM = new CV.Mat(); CV.cvtColor(blr, labM, CV.COLOR_RGB2Lab); blr.delete();
      const lab = { L: Uint8Array.from(labM.data), W: labM.cols, H: labM.rows, sc: lsc }; labM.delete(); tm.lab = performance.now() - t;
      photo.delete();
      const res = { lab, edges: [], kind: ch.best, err: Object.fromEntries(Object.entries(ch.err).map(([k, v]) => [k, +v.toFixed(2)])), m, raw, PW, PH, f, med: +fr.med.toFixed(2), n: fr.n, corners: corners.map((p) => p.slice()), pins: [],
        times: Object.fromEntries(Object.entries(tm).map(([k, v]) => [k, Math.round(v)])), total: Math.round(performance.now() - T0) };
      return self.D3_NOHARD ? res : D3.refit(res, corners, []);
    } finally { self.THICK_ALONG = thick0; }
  };

  /* the frame moved by hand (corners, border handles): the same lines, the sheet put in place again - quick,
     nothing is searched again. A border bowed by hand turns a flat sheet into a bent one (across for the top or
     bottom border, along for the sides). */
  /* ---- 책 2D: a page of a book set straight by its own print, no model of the paper's shape.
     1. its corners square it up (the camera's perspective, as in 문서);
     2. its lines of text, followed from the first to the last, are drawn straight (each line's own curve);
     3. Hangul is set on a fixed em, so the glyph pitch along a line is the paper's own measure: where the page
        rolls into the gutter the glyphs crowd - the page is stretched there until the pitch is even again;
     4. down the page the line spacing, against the pitch where the paper lies flat, gives the height.
     The block's sides are where the lines start and end (smoothed); the margins, the running head and the page
     number are carried along with the first / last line's curve. ---- */
  // a grid of values every g2 px, spread to every px between its nodes (bilinear) by OpenCV: an output px at x reads
  // the grid at x / g2 exactly (the same as the per-px loop it replaces, many times faster)
  function upGrid(G, gw, gh, Wo, Ho, g2) {
    const g = new CV.Mat(gh, gw, CV.CV_32F); g.data32F.set(G); const out = new CV.Mat(), M = CV.matFromArray(2, 3, CV.CV_64F, [1 / g2, 0, 0, 0, 1 / g2, 0]);
    CV.warpAffine(g, out, M, new CV.Size(Wo, Ho), CV.INTER_LINEAR | CV.WARP_INVERSE_MAP, CV.BORDER_REPLICATE, new CV.Scalar()); g.delete(); M.delete(); return out;
  }
  D3.page2d = async function (srcCanvas, quad, longSide, progress = () => {}, opts = {}) {
    const T0 = performance.now(), tm = {}; let t = T0;
    const rgbaS = CV.imread(srcCanvas), photoS = new CV.Mat(); CV.cvtColor(rgbaS, photoS, CV.COLOR_RGBA2RGB); rgbaS.delete();
    const PW = photoS.cols, PH = photoS.rows, [tl, tr, br, bl] = quad, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
    { const a = typeof metricAspect === "function" ? metricAspect(quad, PW, PH, ST.f35) : null, n = w0 / h0; if (a && a / n > 0.85 && a / n < 1.18) { const s2 = Math.sqrt(w0 * h0); w0 = s2 * Math.sqrt(a); h0 = s2 / Math.sqrt(a); } }
    const sc = (self.B2_LONG || 2000) / Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const sp = CV.matFromArray(4, 1, CV.CV_32FC2, quad.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
    const Mp = CV.getPerspectiveTransform(sp, dp), Mi = CV.getPerspectiveTransform(dp, sp), Hinv = Array.from(Mi.data64F), Hf = Array.from(Mp.data64F);
    const I1 = new CV.Mat(); CV.warpPerspective(photoS, I1, Mp, new CV.Size(W, H), CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar()); del(sp, dp, Mp, Mi, photoS);
    if (opts.inv) CV.bitwise_not(I1, I1);                   /* (색 있는 쪽: 뒤집은 그림으로 글줄·펴는 지도 - 마지막 그림은 원래 사진에서) */
    const toPhoto = (x, y) => { const z = Hinv[6] * x + Hinv[7] * y + Hinv[8]; return [(Hinv[0] * x + Hinv[1] * y + Hinv[2]) / z, (Hinv[3] * x + Hinv[4] * y + Hinv[5]) / z]; }, toPhotoC = toPhoto;
    tm.warp = performance.now() - t; t = performance.now();
    progress(20, "글줄 찾는 중"); await nextFrame();
    // the lines found on this page when its box was looked for (carried here from the photo) - found once, not again
    let d = null;
    const FIGS = ((opts.lines && opts.lines.fb) || []).map((f) => { const P = f.map((p) => { const z = Hf[6] * p[0] + Hf[7] * p[1] + Hf[8]; return [(Hf[0] * p[0] + Hf[1] * p[1] + Hf[2]) / z, (Hf[3] * p[0] + Hf[4] * p[1] + Hf[5]) / z]; }); return [Math.min(...P.map((q) => q[0])), Math.min(...P.map((q) => q[1])), Math.max(...P.map((q) => q[0])), Math.max(...P.map((q) => q[1]))]; });   /* (CS) 글 상자 찾을 때 본 그림 테두리 상자들 */
    if (opts.lines && opts.lines.tl && opts.lines.tl.length >= 4) {
      const fw = (x, y) => { const z = Hf[6] * x + Hf[7] * y + Hf[8]; return [(Hf[0] * x + Hf[1] * y + Hf[2]) / z, (Hf[3] * x + Hf[4] * y + Hf[5]) / z]; };
      const c0 = toPhotoC(W / 2, H / 2), a1 = fw(c0[0] - 50, c0[1]), b1 = fw(c0[0] + 50, c0[1]), a2 = fw(c0[0], c0[1] - 50), b2 = fw(c0[0], c0[1] + 50);
      const s1 = Math.sqrt(Math.hypot(b1[0] - a1[0], b1[1] - a1[1]) * Math.hypot(b2[0] - a2[0], b2[1] - a2[1])) / 100;
      const tl = opts.lines.tl.map((g) => { const pc = g.p.map((x, i) => fw(x, g.c[i])).filter((q) => q[0] >= -50 && q[0] <= W + 50 && q[1] >= 0 && q[1] < H).sort((u, v) => u[0] - v[0]); return { p: pc.map((q) => q[0]), c: pc.map((q) => q[1]) }; }).filter((g) => g.p.length >= 6);
      const rh = (opts.lines.rh || []).map((g) => { const pc = g.p.map((x, i) => fw(x, g.c[i])).filter((q) => q[0] >= -50 && q[0] <= W + 50 && q[1] >= 0 && q[1] < H).sort((u, v) => u[0] - v[0]); return { p: pc.map((q) => q[0]), c: pc.map((q) => q[1]) }; }).filter((g) => g.p.length >= 6);
      d = { xh: opts.lines.xh * s1, tlines: tl, reused: tl.length, rulesH: rh };
    }
    if (!d) d = opts.block ? detectBow(I1) : detect(I1);
    const xh = d.xh; tm.detect = performance.now() - t; t = performance.now();
    const gray = new CV.Mat(); CV.cvtColor(I1, gray, CV.COLOR_RGB2GRAY); const G = gray.data;
    const log = { W, H, xh, reused: d.reused || 0 };
    try {
      const wkP = opts.block && !self.B2_NOFOLLOW ? { t: self.B2_WEAK ?? 0.9 } : null, inkP = opts.block ? inkMask(gray, xh, wkP) : null, weakP = wkP && wkP.a;
      // a line's true end: its ink followed on past where the line finder stopped (it stops a letter short at times,
      // most of all where the line curls into the gutter)
      const endOf = (r, dir, add) => { if (weakP) { if (r.hx == null) { const m = rowLetterH(r, inkP, W, H, xh); r.hx = m.h; r.dy = m.dy; }
          const bk = opts.block, f = followEnd(r, dir, inkP, weakP, W, H, r.hx, Math.max(4 * r.hx, dir < 0 ? r.x0 - (bk.x0 - 0.04) * W : (bk.x1 + 0.04) * W - r.x1), add); r[dir < 0 ? "ey0" : "ey1"] = f.y; return f.x; }
        const e = dir < 0 ? r.pts[0] : r.pts[r.pts.length - 1], x0 = dir < 0 ? r.x0 : r.x1; let last = x0, gap = 0, solid = 0, yc0 = e[1], sx = 0, sy = 0, sn = 0;
        for (let k = 1; k <= 4 * xh; k++) { const x = Math.round(x0 + dir * k); if (x < 0 || x >= W) break; let n = 0, m = 0, ys = 0;
          for (let y = Math.max(0, Math.round(yc0 - 0.55 * xh)); y <= Math.min(H - 1, Math.round(yc0 + 0.55 * xh)); y++) { m++; if (inkP[y * W + x]) { n++; ys += y; } }
          if (n > 0.85 * m) { if (++solid > 0.3 * xh) break; continue; } else solid = 0;
          if (n) { last = x; gap = 0; if (add) { sx += x; sy += ys / n; if (++sn >= Math.max(3, 0.5 * xh)) { const py = sy / sn; add.push([sx / sn, py]); yc0 = 0.5 * yc0 + 0.5 * py; sx = sy = sn = 0; } } else yc0 = 0.8 * yc0 + 0.2 * ys / n; }
          else if (++gap > 0.9 * xh) break; }
        return last; };
      // the whole measure from a set of text lines (squared-up page coordinates); null when the page holds no block
      let mixedPage = null;
      const build = (tls, rls) => {
        // rows: the text lines, pieces of one line joined
        let segs = tls.filter((g) => g.p.length >= 6).map((g) => { const o = g.p.map((x, i) => [x, g.c[i]]).sort((a, b) => a[0] - b[0]); return { pts: o, x0: o[0][0], x1: o[o.length - 1][0], ym: median(o.map((q) => q[1])) }; }).sort((a, b) => a.ym - b.ym);
        const rows = [];
        // a piece joins a row only where it carries it on: end to start, close across and at the same height there
        // (near the gutter neighbouring lines lie lower: a loose match would splice two lines into one)
        const joins = (r, sg) => { const L2 = sg.x0 >= r.x1 - 0.5 * xh ? [r.pts[r.pts.length - 1], sg.pts[0]] : sg.x1 <= r.x0 + 0.5 * xh ? [sg.pts[sg.pts.length - 1], r.pts[0]] : null;
          return L2 && L2[1][0] - L2[0][0] < 4 * xh && Math.abs(L2[1][1] - L2[0][1]) < 0.4 * xh; };
        for (const sg of segs) { const r0 = rows.find((r) => Math.abs(r.ym - sg.ym) < 1.2 * xh && joins(r, sg));
          if (r0) { r0.pts = r0.pts.concat(sg.pts).sort((a, b) => a[0] - b[0]); r0.x0 = Math.min(r0.x0, sg.x0); r0.x1 = Math.max(r0.x1, sg.x1); r0.ym = median(r0.pts.map((q) => q[1])); } else rows.push({ ...sg }); }
        rows.sort((a, b) => a.ym - b.ym);
        for (const r of rows) { r.bad = false; for (let i = 1; i < r.pts.length; i++) if (Math.abs(r.pts[i][1] - r.pts[i - 1][1]) > 0.5 * xh + 0.05 * Math.abs(r.pts[i][0] - r.pts[i - 1][0])) { r.bad = true; break; } }
        const long = rows.filter((r) => !r.bad && r.x1 - r.x0 >= 0.15 * W);
        if (long.length < 6) { log.why = "few lines " + long.length; return null; }
        const mode = (vals) => { const bw = 0.006 * W, h2 = new Map(); for (const v of vals) { const k = Math.round(v / bw); h2.set(k, (h2.get(k) || 0) + 1); }
          let bk = 0, bn = -1; for (const [k, n] of h2) { const nn = n + 0.5 * ((h2.get(k - 1) || 0) + (h2.get(k + 1) || 0)); if (nn > bn) { bn = nn; bk = k; } }
          const near = vals.filter((v) => Math.abs(v - bk * bw) <= 0.015 * W); return [median(near), near.length / vals.length]; };
        // the block set on the corner screen (its corners on the first and last line's ends) or found here
        const BK = opts.block; let [Lx, fl] = mode(long.map((r) => r.x0)), [Rx, fr] = mode(long.map((r) => r.x1));
        if (BK) { Lx = BK.x0 * W; Rx = BK.x1 * W; fl = fr = 1; }
        log.fl = +fl.toFixed(2); log.fr = +fr.toFixed(2);
        if (fl < 0.3 || fr < 0.25 || Rx - Lx < 0.4 * W) { log.why = "not a text block"; return null; }
        const body = rows.filter((r) => !r.bad && r.x0 >= Lx - 0.03 * W && r.x1 <= Rx + 0.03 * W && r.x1 - r.x0 >= 0.05 * W && (!BK || (r.ym >= BK.y0 * H - 2.5 * xh && r.ym <= BK.y1 * H + 2.5 * xh)));
        if (body.length < 6) { log.why = "few body lines"; return null; }
        // the lines carried on to their true ends, their height measured along the way (the curl into the gutter is
        // strongest just where the line finder stops)
        if (BK && inkP && weakP) { for (const r of body) { const add = [], a = endOf(r, -1, add), b = endOf(r, 1, add); r.add = add; r.tx0 = add.length ? Math.min(r.x0, a) : r.x0; r.tx1 = add.length ? Math.max(r.x1, b) : r.x1; }
          log.join = (log.join || 0) + joinRowPieces(body);
          for (const r of body) { if (r.add.length) r.pts = r.pts.concat(r.add).sort((p2, q2) => p2[0] - q2[0]); r.x0 = Math.min(r.x0, r.tx0); r.x1 = Math.max(r.x1, r.tx1); r.add = []; } }
        else if (BK && inkP) for (const r of body) { const add = [], a = endOf(r, -1, add), b = endOf(r, 1, add); if (add.length) { r.pts = r.pts.concat(add).sort((p2, q2) => p2[0] - q2[0]); r.x0 = Math.min(r.x0, a); r.x1 = Math.max(r.x1, b); } }
        // the block's sides: line starts / ends at the margins, a gentle curve down the page (quadratic, least squares)
        const fitQ = (pts, fb) => { if (pts.length < 3) return () => fb; const n = pts.length, ys = pts.map((q) => q[0]), ym = ys.reduce((a, b) => a + b, 0) / n, sy = Math.max(1, Math.sqrt(ys.reduce((a, b) => a + (b - ym) ** 2, 0) / n));
          const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [0, 0, 0]; for (const [y, x] of pts) { const u = (y - ym) / sy, f = [1, u, pts.length >= 6 ? u * u : 0]; for (let i = 0; i < 3; i++) { B[i] += f[i] * x; for (let j = 0; j < 3; j++) A[i][j] += f[i] * f[j]; } }
          if (A[2][2] === 0) A[2][2] = 1; const c = solve3(A, B); return (y) => { const u = (y - ym) / sy; return c[0] + c[1] * u + c[2] * u * u; }; };
        // the block's sides: the straight line through most line starts (ends) - as the magnet finds the text's edge;
        // indented first lines and short last lines fall off it
        const sideLine = (pts, fb, wantMin) => {
          if (pts.length < 4) return { f: () => fb, n: 0 };
          let best = null;
          for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
            const [ya, xa] = pts[i], [yb, xb] = pts[j]; if (Math.abs(yb - ya) < 0.15 * H) continue; const b = (xb - xa) / (yb - ya), a = xa - b * ya;
            const inl = pts.filter(([y, x]) => Math.abs(x - (a + b * y)) < 0.35 * xh), sc2 = inl.length + (wantMin ? -1e-4 : 1e-4) * (a + b * ymidG);
            if (!best || sc2 > best.sc) best = { sc: sc2, inl }; }
          if (!best || best.inl.length < 4) return { f: () => fb, n: 0 };
          const n = best.inl.length, my = best.inl.reduce((s2, q) => s2 + q[0], 0) / n, mx = best.inl.reduce((s2, q) => s2 + q[1], 0) / n;
          let sxy = 0, syy = 0; for (const [y, x] of best.inl) { sxy += (y - my) * (x - mx); syy += (y - my) ** 2; } const b = syy ? sxy / syy : 0;
          return { f: (y) => mx + b * (y - my), n };
        };
        const ymidG = median(body.map((r) => r.ym));
        // the box set on the corner screen: its sides hold the text; across, the text is set straight by the lines' own
        // ends (where the page curls into the gutter they do not stand in a straight line on the squared page: each
        // line is carried out to them, so a justified edge comes out straight)
        const endsSide = (pts, outer, fb) => {             // pts [y, x]; outer -1 the left side, 1 the right
          const ox = percentile(pts.map((q) => q[1]), outer < 0 ? 15 : 85); let use = pts.filter(([, x]) => Math.abs(x - ox) < 1.0 * xh), c = null; const fq = (y) => c[0] + c[1] * (y - H / 2) / H + c[2] * ((y - H / 2) / H) ** 2;
          for (let it = 0; it < 5 && use.length >= 5; it++) { const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B3 = [0, 0, 0];
            for (const [y, x] of use) { const u = (y - H / 2) / H, f = [1, u, u * u]; for (let a = 0; a < 3; a++) { B3[a] += f[a] * x; for (let b2 = 0; b2 < 3; b2++) A[a][b2] += f[a] * f[b2]; } }
            if (use.length < 8) { A[2][2] += 1e9; }   // few lines: a straight side
            c = solveN(A, B3); if (!c) return { f: () => fb, n: -1 };
            use = pts.filter(([y, x]) => { const d = (x - fq(y)) * outer; return d > -0.6 * xh && d < 1.5 * xh; }); }   // indents, short last lines: inside; stray marks: far outside
          return c && use.length >= 5 ? { f: fq, n: -use.length } : { f: () => fb, n: -1 }; };
        const sl = BK ? endsSide(body.map((r) => [r.ym, endOf(r, -1)]), -1, Lx) : sideLine(body.map((r) => [r.ym, r.x0]), Lx, true), sr = BK ? endsSide(body.map((r) => [r.ym, endOf(r, 1)]), 1, Rx) : sideLine(body.map((r) => [r.ym, r.x1]), Rx, false); let fL = sl.f, fR = sr.f;
        // (책 고침 ①) 그림·표가 섞인 쪽(본문 줄이 상자의 위·가운데를 5줄, 아래를 6줄 넘게 비움): 옆선은 문단 끝선을 지나는 직선 하나를
        // 상자 전체에 - 글줄 끝에 맞춘 곡선을 글줄 없는 구간까지 늘려 쓰면 거기서 휘어 그림 상자가 기움
        log.mixed = 0; log.straight = null;
        if (BK && inkP && !self.B2_NOSTRAIGHT) { const para = body.filter((r) => r.x1 - r.x0 >= 0.5 * (Rx - Lx)).sort((a, b) => a.ym - b.ym);
          if (para.length >= 4) { const gp = para.slice(1).map((r, i) => r.ym - para[i].ym), sp1 = median(gp) || 2.5 * xh;
            // (두 번째 볼 때도 첫 번째와 같은 판단으로 - 편 뒤에 줄이 조금 달리 잡혀 판단이 뒤집히지 않게)
            const gTop = (para[0].ym - BK.y0 * H) / sp1, gBot = (BK.y1 * H - para[para.length - 1].ym) / sp1, gIn = Math.max(...gp) / sp1; if (!log.gaps) log.gaps = [gTop, gBot, gIn].map((v) => +v.toFixed(1));
            if (mixedPage == null) mixedPage = gTop > (self.B2_MIXT ?? 5) || gBot > (self.B2_MIXB ?? 6) || gIn > (self.B2_MIXI ?? 5);
            if (mixedPage) { log.mixed = 1;
              const st = (outer) => { const pts = para.map((r) => [r.ym, endOf(r, outer)]); let best = null;
                for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const [ya, xa] = pts[i], [yb, xb] = pts[j]; if (Math.abs(yb - ya) < 0.15 * H) continue; const b = (xb - xa) / (yb - ya); if (Math.abs(b) > 0.08) continue; const a = xa - b * ya;
                  const inl = pts.filter(([y, x]) => Math.abs(x - (a + b * y)) < 0.4 * xh), sc2 = inl.length + 1e-4 * outer * (a + b * ymidG); if (!best || sc2 > best.sc) best = { sc: sc2, inl }; }
                if (!best || best.inl.length < Math.max(4, 0.4 * pts.length)) return null;
                const n = best.inl.length, my = best.inl.reduce((s2, q) => s2 + q[0], 0) / n, mx = best.inl.reduce((s2, q) => s2 + q[1], 0) / n; let sxy = 0, syy = 0; for (const [y, x] of best.inl) { sxy += (y - my) * (x - mx); syy += (y - my) ** 2; }
                const b = syy ? sxy / syy : 0; return { f: (y) => mx + b * (y - my), n }; };
              const a = st(-1), b = st(1); if (a) fL = a.f; if (b) fR = b.f; log.straight = [a ? a.n : 0, b ? b.n : 0]; } } }
        log.sides = [sl.n, sr.n]; log.sideX = [[Lx, Rx].map(Math.round), [0.1, 0.5, 0.9].map((t) => Math.round(fL(t * H))), [0.1, 0.5, 0.9].map((t) => Math.round(fR(t * H)))];
        // each row's curve over the whole width: where the row is short (a paragraph's last line) the nearest full
        // row's shape carries it on
        const gs = 4, nx = Math.ceil(W / gs) + 1, full = body.filter((r) => r.x1 - r.x0 >= 0.6 * (Rx - Lx));
        if (full.length < 3) { log.why = "few full lines"; return null; }
        // each line's height across the whole width, from one surface fitted to the raw ink of all the lines (the
        // curl into the gutter within the last letters included; a short or broken line takes its neighbours' shape)
        // (책 고침 ④) 그림 상자·표·도표 축의 가로선: 종이 위에서 곧은 선이므로 글줄처럼 면의 휨을 알려 줌 (글줄이 없는 구간의 근거).
        // 글줄 바로 곁의 선(밑줄 따위)은 그 글줄이 이미 알려 주므로 뺌
        log.rules = 0;
        if (BK && inkP && rls && rls.length && !self.B2_NORULE) { const bs = body.slice().sort((a, b) => a.ym - b.ym), spb = median(bs.slice(1).map((r, i) => r.ym - bs[i].ym).filter((v) => v > 0.6 * xh)) || 2.5 * xh, add = [];
          for (const g of rls) { if (!g.p || g.p.length < 6) continue; const o = g.p.map((x, i) => [x, g.c[i]]).filter((q) => isFinite(q[0]) && isFinite(q[1])).sort((a, b) => a[0] - b[0]); if (o.length < 6) continue;
            const x0 = o[0][0], x1 = o[o.length - 1][0], ym = median(o.map((q) => q[1]));
            if (x1 - x0 < 0.3 * (Rx - Lx) || x0 < Lx - 0.06 * W || x1 > Rx + 0.06 * W || ym < BK.y0 * H - xh || ym > BK.y1 * H + xh) continue;
            if (add.some((r) => Math.abs(r.ym - ym) < 0.6 * xh)) continue; { const nearR = body.filter((r) => !r.rule && Math.abs(r.ym - ym) < 0.7 * spb && Math.min(r.x1, x1) - Math.max(r.x0, x0) > 0); if (nearR.length) { if (self.B2_RULEOLD || x1 - x0 < 0.6 * (Rx - Lx) || ((self.B2_FIG ?? 2) && !((self.B2_FIG ?? 2) === 2 && inFig(FIGS, (x0 + x1) / 2, ym, xh)))) continue; for (const r of nearR) r.weak = true; } }
            add.push({ pts: o, x0, x1, ym, rule: true, bad: false }); }
          for (const r of add) body.push(r); log.rules = add.length; }
        if ((self.B2_FIG ?? 2)) { const nw = figWeak(FIGS, body, xh); log.figW = [FIGS.length, nw, body.filter((r) => !r.rule).length]; }
        const SF = inkP && !self.B2_OLDCURVE ? (() => { for (const r of body) { if (r.rule) continue; const big = r.hx > xh, rl = rawLine(big ? { ...r, pts: r.pts.map((q) => [q[0], q[1] + (r.dy || 0)]) } : r, inkP, W, H, big ? r.hx : xh); r.pts = rl.pts; } return fitSurface(body, W, H, xh); })() : null;
        log.surface = !!SF;
        if (SF && BK && !self.B2_NOSAMELINE) { let n = 0;
          for (let again = true; again;) { again = false;
            outer2: for (let i = 0; i < body.length; i++) for (let j = i + 1; j < body.length; j++) { const a = body[i], b = body[j]; if (a.rule || b.rule || a.v == null || b.v == null) continue;
              if (Math.abs(a.v - b.v) >= 0.4 * xh || Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0) continue;
              const la = a.x1 - a.x0, lb = b.x1 - b.x0; a.v = (a.v * la + b.v * lb) / (la + lb); a.pts = a.pts.concat(b.pts).sort((p2, q2) => p2[0] - q2[0]); a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.ym = median(a.pts.map((q2) => q2[1]));
              body.splice(j, 1); n++; again = true; break outer2; } }
          log.sameLine = n; }
        if (SF) { for (const r of body) { const c = new Float32Array(nx); for (let i = 0; i < nx; i++) c[i] = r.v + SF.gC(i * gs, r.v); r.cv = c; }
          for (const r of body) r.cvS = Float32Array.from(r.cv);    // the smooth surface alone (the page above / below the text follows it)
          // a line's own wave on top of the surface: only where the next line shows it too (mode 3) and without small
          // letters - a short title, a Latin name in smaller type, a blurred line made steps in the print as waves of their own
          if (!self.B2_NOWAVE) { const t0 = performance.now(); log.wave = localWave(body, SF, gs, nx, xh); log.waveMs = Math.round(performance.now() - t0); } }
        else {
        // a row's own points: a running median (a tall or a low letter, a piece of the next line caught in, is not
      // the line's height), then the curve through them
      const robust = (P) => { const hw = (self.B2_MED ?? 1.5) * xh, out = []; let a = 0, b = 0;
        for (let i = 0; i < P.length; i++) { while (P[a][0] < P[i][0] - hw) a++; while (b < P.length - 1 && P[b + 1][0] <= P[i][0] + hw) b++; out.push([P[i][0], median(P.slice(a, b + 1).map((q) => q[1]))]); }
        return out; };
      const curveOf = (r) => { const c = new Float32Array(nx).fill(NaN), P = robust(r.pts); let k = 0;
          for (let i = 0; i < nx; i++) { const x = i * gs; if (x < r.x0 || x > r.x1) continue; while (k < P.length - 2 && P[k + 1][0] < x) k++; const a = P[k], b = P[k + 1] || a, tt = b[0] > a[0] ? (x - a[0]) / (b[0] - a[0]) : 0; c[i] = a[1] + (b[1] - a[1]) * clamp(tt, 0, 1); }
          return c; };
        // where a row was not seen (it broke off as it curled into the gutter, or it is a short line), it takes the
        // shape of the nearest rows that were seen there - their bow, not a straight guess
        for (const r of body) r.cv = curveOf(r);
        const seenAt = (r, i) => !isNaN(r.cv[i]);
        for (const r of body) {
          const i0 = Math.ceil(r.x0 / gs), i1 = Math.floor(r.x1 / gs), out2 = new Float32Array(r.cv);
          for (let i = 0; i < nx; i++) {
            if (seenAt(r, i)) continue; const e = i < i0 ? i0 : i1;
            let best = null; for (const q of body) if (q !== r && seenAt(q, i) && seenAt(q, e)) { const dd = Math.abs(q.ym - r.ym); if (!best || dd < best.dd) best = { q, dd }; }
            if (best) { out2[i] = r.cv[e] + best.q.cv[i] - best.q.cv[e]; continue; }
            const k = Math.max(2, Math.round(0.03 * W / gs)), j = i < i0 ? Math.min(i1, i0 + k) : Math.max(i0, i1 - k), sl = (r.cv[j] - r.cv[e]) / ((j - e) || 1); out2[i] = r.cv[e] + sl * (i - e);
          }
          r.cv2 = out2;
        }
        for (const r of body) { r.cv = r.cv2; delete r.cv2; }
        // light smoothing of each curve (a letter's own ups and downs are not the paper's)
        const sm = Math.max(1, Math.round((self.B2_SM ?? 0.8) * xh / gs));
        for (const r of body) { const c2 = new Float32Array(nx); for (let i = 0; i < nx; i++) { let s2 = 0, n = 0; for (let j = Math.max(0, i - sm); j <= Math.min(nx - 1, i + sm); j++) { s2 += r.cv[j]; n++; } c2[i] = s2 / n; } r.cv = c2; }
        }
        // drop rows that cross a neighbour where both were actually seen (a mis-joined line); where a curve was only
        // carried on, it is kept below the one above (lines never cross)
        body.sort((a, b) => a.ym - b.ym);
        const keep = [body[0]]; for (const r of body.slice(1)) { const p = keep[keep.length - 1]; let ok = true;
          for (let i = Math.ceil(Math.max(r.x0, p.x0, Lx) / gs); i <= Math.floor(Math.min(r.x1, p.x1, Rx) / gs) && i < nx; i++) if (r.cv[i] - p.cv[i] < 0.5 * xh) { ok = false; break; } if (ok) keep.push(r); }
        const seen = (r, x) => x >= r.x0 && x <= r.x1;
        if (BK && !self.B2_NOSAMELINE) { const ds = keep.slice(1).map((r, i) => r.ym - keep[i].ym), md = median(ds);
          for (let i = keep.length - 1; i >= 1; i--) if (keep[i].ym - keep[i - 1].ym < 0.55 * md) keep.splice(i, 1); }
        for (let k = 1; k < keep.length; k++) { const a = keep[k - 1], b = keep[k], gap = Math.max(0.5 * xh, 0.6 * (b.ym - a.ym));
          for (let i = 0; i < nx; i++) { const x = i * gs; if (!seen(b, x) && b.cv[i] - a.cv[i] < gap) b.cv[i] = a.cv[i] + gap; } }
        for (let k = keep.length - 2; k >= 0; k--) { const a = keep[k], b = keep[k + 1], gap = Math.max(0.5 * xh, 0.6 * (b.ym - a.ym));   // and upward: a carried-on curve never runs below a seen one
          for (let i = 0; i < nx; i++) { const x = i * gs; if (!seen(a, x) && b.cv[i] - a.cv[i] < gap) a.cv[i] = b.cv[i] - gap; } }
        // a row much closer to the one above than lines are set (a caption, a mark, a line found twice) folds the page
        // between them: it is left out
        if (!(BK && !self.B2_NOSAMELINE)) { const ds = keep.slice(1).map((r, i) => r.ym - keep[i].ym), md = median(ds);
          for (let i = keep.length - 1; i >= 1; i--) if (keep[i].ym - keep[i - 1].ym < 0.55 * md) keep.splice(i, 1); }
        const R = keep; log.rows = R.length; log.body = body.length;
        if (R.length + (BK ? log.sameLine || 0 : 0) < 6) { log.why = "rows cross"; return null; }
        const cyAt = (r, x) => { const f = clamp(x / gs, 0, nx - 1.001), i = f | 0, tt = f - i; return r.cv[i] * (1 - tt) + r.cv[i + 1] * tt; };
        const cySAt = (r, x) => { const c = r.cvS || r.cv, f = clamp(x / gs, 0, nx - 1.001), i = f | 0, tt = f - i; return c[i] * (1 - tt) + c[i + 1] * tt; };
        // glyph pitch along each row: the period of the ink across it, window by window
        const samp = [];
        if (!self.B2_NOPITCH) for (const r of R) {
          const x0 = Math.max(0, Math.ceil(r.x0)), x1 = Math.min(W - 1, Math.floor(r.x1)); if (x1 - x0 < 14 * xh || r.rule) continue;
          const prof = new Float32Array(x1 - x0 + 1);
          for (let x = x0; x <= x1; x++) { const c = cyAt(r, x); let s2 = 0; for (let y = Math.round(c - 0.55 * xh); y <= Math.round(c + 0.55 * xh); y++) if (y >= 0 && y < H) s2 += 255 - G[y * W + x]; prof[x - x0] = s2; }
          const win = Math.round(12 * xh), step = Math.round(3 * xh), lo = Math.round(0.7 * xh), hi = Math.round(1.8 * xh);
          for (let a = 0; a + win <= prof.length; a += step) {
            let m = 0; for (let i = 0; i < win; i++) m += prof[a + i]; m /= win; let v0 = 0; for (let i = 0; i < win; i++) v0 += (prof[a + i] - m) ** 2; if (v0 <= 0) continue;
            const ac = new Float32Array(hi + 2); for (let L = lo - 1; L <= hi + 1; L++) { let s2 = 0; for (let i = 0; i + L < win; i++) s2 += (prof[a + i] - m) * (prof[a + i + L] - m); ac[L] = s2 / v0 * win / (win - L); }
            let bL = -1, bv = 0.2; for (let L = lo; L <= hi; L++) if (ac[L] > bv && ac[L] >= ac[L - 1] && ac[L] >= ac[L + 1]) { bv = ac[L]; bL = L; }
            if (bL < 0) continue; const den = ac[bL - 1] - 2 * ac[bL] + ac[bL + 1], off = den < 0 ? 0.5 * (ac[bL - 1] - ac[bL + 1]) / den : 0;
            const xc = x0 + a + win / 2; samp.push([xc, cyAt(r, xc), bL + off, r]);
          }
        }
        tm.pitch = performance.now() - t; t = performance.now();
        // the pitch across (h, binned along the block) and down (g, a straight trend) the page: p(x, y) = h(x) g(y)
        const NB = 12, bx = (x) => clamp(Math.floor((x - Lx) / ((Rx - Lx) / NB)), 0, NB - 1), ymid = (R[0].ym + R[R.length - 1].ym) / 2;
        let h = new Array(NB).fill(1), gA = 0, gB = 0; const gOf = (y) => Math.exp(gA + gB * (y - ymid) / H);
        if (inkP && !self.B2_NOFONT && samp.length) { const hr = new Map(); for (const q of samp) if (!hr.has(q[3])) hr.set(q[3], rowLetterH(q[3], inkP, W, H, xh).raw);
          const hs = samp.map((q) => hr.get(q[3])).filter((v) => v > 0).sort((a, b) => a - b), dom = hs.length ? hs[hs.length >> 1] : 0; log.font = [samp.length, 0, dom];
          if (dom) samp.splice(0, samp.length, ...samp.filter((q) => { const v = hr.get(q[3]); return v > 0.8 * dom && v < 1.25 * dom; })); log.font[1] = samp.length; }
        /* (같은 글씨만) 글자 간격이 가장 많이 몰린 값의 ±10 % 안 표본만 - 표 글씨와 본문 글씨는 글자 높이가 비슷해도 간격이 다름(사진 7: 표 22~26, 본문 30).
           원근으로 생기는 차이(쪽 위아래 ±8 % 안)는 남고, 다른 글씨는 빠짐 */
        if (inkP && !self.B2_NOFONT && samp.length >= 8) { const ps = samp.map((q) => q[2]); let bc = 0, bn = -1; for (const c of ps) { const n = ps.filter((v) => Math.abs(v - c) <= 0.1 * c).length; if (n > bn) { bn = n; bc = c; } }
          const cm = median(ps.filter((v) => Math.abs(v - bc) <= 0.1 * bc)); samp.splice(0, samp.length, ...samp.filter((q) => Math.abs(q[2] - cm) <= 0.1 * cm)); if (log.font) log.font[3] = samp.length; }
        const medP = samp.length ? median(samp.map((q) => q[2])) : 1.3 * xh; samp.splice(0, samp.length, ...samp.filter((q) => Math.abs(q[2] - medP) < 0.25 * medP));
        { const ys = samp.map((q) => q[1]); log.span = ys.length ? +((percentile(ys, 90) - percentile(ys, 10)) / H).toFixed(2) : 0; }
        log.samples = samp.length;
        const usePitch = samp.length >= 20;
        if (usePitch) for (let it = 0; it < 3; it++) {
          for (let k = 0; k < NB; k++) { const v = samp.filter((q) => bx(q[0]) === k).map((q) => q[2] / gOf(q[1])); h[k] = v.length >= 3 ? median(v) : NaN; }
          for (let k = 0; k < NB; k++) if (isNaN(h[k])) { let a = k - 1, b = k + 1; while (a >= 0 && isNaN(h[a])) a--; while (b < NB && isNaN(h[b])) b++; h[k] = a < 0 && b >= NB ? medP : a < 0 ? h[b] : b >= NB ? h[a] : h[a] + (h[b] - h[a]) * (k - a) / (b - a); }
          let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0; for (const q of samp) { const u = (q[1] - ymid) / H, v = Math.log(q[2] / h[bx(q[0])]); sx += u; sy += v; sxx += u * u; sxy += u * v; n++; }
          gB = n > 2 ? (n * sxy - sx * sy) / Math.max(1e-9, n * sxx - sx * sx) : 0; gA = n ? (sy - gB * sx) / n : 0; gB = clamp(gB, -1.5, 1.5); if (inkP && !self.B2_NOFONT) { const kS = clamp(((log.span || 0) - 0.2) / 0.2, 0, 1); if (kS < 1) { gB *= kS; gA = n ? (sy - gB * sx) / n : 0; } }
        } else h = new Array(NB).fill(medP);
        // h along x: smoothed; a bin measured by few windows only leans toward the flat size (the measure is less sure)
        { const h2 = h.map((v, k) => (h[Math.max(0, k - 1)] + 2 * v + h[Math.min(NB - 1, k + 1)]) / 4); h = h2; }
        if (usePitch) { const top = percentile(h, 85), all = Math.min(1, samp.length / 60);
          h = h.map((v, k) => { const n = samp.filter((q) => bx(q[0]) === k).length; return top + (v - top) * Math.min(1, n / 8) * all; }); }
        const hAt = (x) => { const f = clamp((x - Lx) / ((Rx - Lx) / NB) - 0.5, 0, NB - 1.001), i = f | 0, tt = f - i; return h[i] * (1 - tt) + h[Math.min(NB - 1, i + 1)] * tt; };
        const H0 = percentile(h, 85);                            // the pitch where the paper lies flat: the true size
        log.h = h.map((v) => +(v / H0).toFixed(3)); log.g = +gB.toFixed(3);
        // horizontal: the cumulative "glyphs crossed" from the left of the page, Hx(x) = integral of 1 / h
        const Hx = new Float64Array(nx); for (let i = 1; i < nx; i++) Hx[i] = Hx[i - 1] + gs / (self.B2_NOHOR ? H0 : hAt((i - 0.5) * gs));
        const HxAt = (x) => { const f = x / gs; if (f <= 0) return f * gs / hAt(0); if (f >= nx - 1) return Hx[nx - 1] + (f - nx + 1) * gs / hAt(W); const i = f | 0, tt = f - i; return Hx[i] * (1 - tt) + Hx[i + 1] * tt; };
        const HxInv = (v) => { if (v <= 0) return v * hAt(0); if (v >= Hx[nx - 1]) return (nx - 1) * gs + (v - Hx[nx - 1]) * hAt(W); let a = 0, b = nx - 1; while (b - a > 1) { const m2 = (a + b) >> 1; if (Hx[m2] <= v) a = m2; else b = m2; } return (a + (v - Hx[a]) / ((Hx[b] - Hx[a]) || 1)) * gs; };
        const Wb = H0 * (HxAt(fR(ymid)) - HxAt(fL(ymid)));       // the block's width in output px (glyphs of pitch H0)
        const xOf = (X, y) => { const a = HxAt(fL(y)), b = HxAt(fR(y)); return HxInv(a + X / Wb * (b - a)); };
        // vertical: rows at their own spacing, scaled by the pitch down the page (perspective)
        const xf = (() => { let k = 0; for (let i = 1; i < NB; i++) if (h[i] > h[k]) k = i; return Lx + (k + 0.5) * (Rx - Lx) / NB; })();   // the flattest column
        const Y = [0]; for (let i = 1; i < R.length; i++) { const yA = cyAt(R[i - 1], xf), yB = cyAt(R[i], xf); Y.push(Y[i - 1] + (yB - yA) / (self.B2_NOVER ? 1 : gOf((yA + yB) / 2))); }
        const Hb = Y[Y.length - 1];
        // the page around the block: margins in output px (from the squared-up page's own borders)
        const gT = gOf(R[0].ym), gBt = gOf(R[R.length - 1].ym);
        // (a little inside the page's corners: past them the table shows where the edge dips into the gutter)
        const mL = clamp(0.9 * (fL(ymid) - 0) * Wb / Math.max(1, fR(ymid) - fL(ymid)), 0.03 * Wb, 0.25 * Wb), mR = clamp(0.9 * (W - fR(ymid)) * Wb / Math.max(1, fR(ymid) - fL(ymid)), 0.03 * Wb, 0.25 * Wb);
        const capV = BK && !self.B2_CAP30 ? Infinity : 0.3 * Hb;   // (책 고침 ②) 글줄 위·아래의 그림·쪽 번호가 글 높이의 30%를 넘으면 잘리던 것
        const mT = clamp(0.88 * cyAt(R[0], xf) / gT, 0.03 * Hb, capV), mB = clamp(0.88 * (H - cyAt(R[R.length - 1], xf)) / gBt, 0.03 * Hb, capV);
        // output -> squared-up page: between two rows, the curves mixed; above the first / below the last, their curve
        // carried on (head and number move with the block)
        const yOf = (X, Yv) => {
          let i = 0; while (i < Y.length - 2 && Y[i + 1] <= Yv) i++;
          let x = xOf(X, i === 0 && Yv < 0 ? cyAt(R[0], xf) : cyAt(R[i], xf)), y = 0;
          for (let it = 0; it < 2; it++) {
            // past the first / last row: the surface's slope carried on (not one row's own wave, which would grow with the
            // distance); the row's wave fades out within a line spacing
            if (Yv < 0) { const j = Math.min(2, R.length - 1), a2 = cyAt(R[0], x), aS = cySAt(R[0], x), bS = cySAt(R[j], x), dY = Y[j] - Y[0], f = Math.max(0, 1 + Yv / ((dY || 1) / Math.max(1, j))); y = aS + f * (a2 - aS) + Yv * (bS - aS) / (dY || 1); }
            else if (Yv > Hb) { const n2 = R.length - 1, j = Math.max(0, n2 - 2), a2 = cyAt(R[n2], x), aS = cySAt(R[n2], x), bS = cySAt(R[j], x), dY = Y[n2] - Y[j], f = Math.max(0, 1 - (Yv - Hb) / ((dY || 1) / Math.max(1, n2 - j))); y = aS + f * (a2 - aS) + (Yv - Hb) * (aS - bS) / (dY || 1); }
            else { const tt = (Yv - Y[i]) / ((Y[i + 1] - Y[i]) || 1); y = cyAt(R[i], x) * (1 - tt) + cyAt(R[i + 1], x) * tt; }
            x = xOf(X, y);
          }
          return [x, y];
        };
        return { R, Y, Wb, Hb, mL, mR, mT, mB, yOf, HxAt, fL, fR, ymid };
      };
      // the grid of a map: output px -> where in the squared-up page (or, through toXY, the photo)
      const mapsFor = (M, Wo, Ho, so, toXY, sq) => {
        const g2 = 4, gw = Math.ceil((Wo - 1) / g2) + 1, gh = Math.ceil((Ho - 1) / g2) + 1, GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh), SX = sq ? new Float32Array(gw * gh) : null, SY = sq ? new Float32Array(gw * gh) : null;
        for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const [x, y] = M.yOf(i * g2 / so - M.mL, j * g2 / so - M.mT), q = toXY(x, y); GX[j * gw + i] = q[0]; GY[j * gw + i] = q[1]; if (sq) { SX[j * gw + i] = x; SY[j * gw + i] = y; } }
        if (sq) Object.assign(sq, { SX, SY, gw, gh, g2 }); self.MAPS_T = (self.MAPS_T || []).concat([[gw * gh]]);
        const tG = performance.now();
        if (!self.B2_CVMAPS) {
          const MX = new CV.Mat(Ho, Wo, CV.CV_32F), MY = new CV.Mat(Ho, Wo, CV.CV_32F), X = MX.data32F, Yd = MY.data32F;
          if (!self.NO_MAPFAST) {                             /* (③-2 같은 식·같은 순서, 열마다 칸 번호·칸 안 위치는 한 번만) */
            const CI = new Int32Array(Wo), CT = new Float64Array(Wo), CU = new Float64Array(Wo);
            for (let x = 0; x < Wo; x++) { const fx = x / g2, i = Math.min(gw - 2, fx | 0), tx = fx - i; CI[x] = i; CT[x] = tx; CU[x] = 1 - tx; }
            for (let y = 0; y < Ho; y++) { const fy = y / g2, j = Math.min(gh - 2, fy | 0), ty = fy - j, vy = 1 - ty, row = j * gw, o0 = y * Wo;
              for (let x = 0; x < Wo; x++) { const tx = CT[x], ux = CU[x], a2 = row + CI[x], o = o0 + x, w00 = ux * vy, w10 = tx * vy, w01 = ux * ty, w11 = tx * ty;
                X[o] = GX[a2] * w00 + GX[a2 + 1] * w10 + GX[a2 + gw] * w01 + GX[a2 + gw + 1] * w11; Yd[o] = GY[a2] * w00 + GY[a2 + 1] * w10 + GY[a2 + gw] * w01 + GY[a2 + gw + 1] * w11; } }
            return { MX, MY };
          }
          for (let y = 0; y < Ho; y++) { const fy = y / g2, j = Math.min(gh - 2, fy | 0), ty = fy - j;
            for (let x = 0; x < Wo; x++) { const fx = x / g2, i = Math.min(gw - 2, fx | 0), tx = fx - i, a2 = j * gw + i, o = y * Wo + x, w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
              X[o] = GX[a2] * w00 + GX[a2 + 1] * w10 + GX[a2 + gw] * w01 + GX[a2 + gw + 1] * w11; Yd[o] = GY[a2] * w00 + GY[a2 + 1] * w10 + GY[a2 + gw] * w01 + GY[a2 + gw + 1] * w11; } }
          return { MX, MY };
        }
        const r2 = { MX: upGrid(GX, gw, gh, Wo, Ho, g2), MY: upGrid(GY, gw, gh, Wo, Ho, g2) }; self.MAPS_T[self.MAPS_T.length - 1].push(Math.round(performance.now() - tG)); return r2;
      };
      let M = build(d.tlines, d.rulesH); if (!M) return null;
      // a second look: the page set straight once, its lines are found there (the curled ones the first look broke
      // up or missed), carried back, and the measure taken again from all of them
      const look2 = !self.B2_ONEROUND && !(self.B2_LOOK2SKIP && opts.lines && opts.lines.n && M.R.length >= 0.9 * opts.lines.n);   // kept: measured, skipping it lost a little straightness
      log.look2 = look2;
      if (look2) {
        t = performance.now();
        const OW1 = M.Wb + M.mL + M.mR, OH1 = M.Hb + M.mT + M.mB, s1 = Math.min(1, (self.B2_LOOK2 || 1600) / Math.max(OW1, OH1)), W1 = Math.round(OW1 * s1), H1 = Math.round(OH1 * s1);
        const mp = mapsFor(M, W1, H1, s1, (x, y) => [x, y]), it = new CV.Mat(); CV.remap(I1, it, mp.MX, mp.MY, CV.INTER_LINEAR, CV.BORDER_REPLICATE, new CV.Scalar()); del(mp.MX, mp.MY);
        const d2 = opts.block ? detectBow(it) : detect(it); it.delete();
        const back = d2.tlines.map((g) => { const ps = [], cs = []; for (let i = 0; i < g.p.length; i++) { const q = M.yOf(g.p[i] / s1 - M.mL, g.c[i] / s1 - M.mT); ps.push(q[0]); cs.push(q[1]); } return { p: ps, c: cs }; });
        const backR = (d2.rulesH || []).map((g) => { const ps = [], cs = []; for (let i = 0; i < g.p.length; i++) { const q = M.yOf(g.p[i] / s1 - M.mL, g.c[i] / s1 - M.mT); ps.push(q[0]); cs.push(q[1]); } return { p: ps, c: cs }; });
        const M2 = build(back, backR); log.round2 = M2 ? M2.R.length : "-";
        if (M2 && M2.R.length >= M.R.length) M = M2;
        tm.look2 = performance.now() - t; t = performance.now();
      }
      const { R, Y, Wb, Hb, mL, mR, mT, mB, yOf, HxAt, fL, fR, ymid } = M;
      // render from the photo at its own resolution
      progress(40, "본문 펴는 중"); await nextFrame();
      let src = srcCanvas, k = 1, photoK = null, fkey = null;
      if (srcCanvas === ST.src && ST.img && !self.NO_FULLRES) {
        const im = ST.img, fr2 = Math.min(1, 4096 / Math.max(im.naturalWidth, im.naturalHeight)), rr = ST.rot % 360, w = Math.round(im.naturalWidth * fr2), hh = Math.round(im.naturalHeight * fr2);
        if (Math.max(w, hh) > Math.max(srcCanvas.width, srcCanvas.height) * 1.05) {
          const fk = RDC.on ? RDC.full : null; if (RDC.on) fkey = { im, rr, w, h: hh };
          if (fk && fk.im === im && fk.rr === rr && fk.w === w && fk.h === hh) { photoK = fk.m; k = ((rr % 180) ? hh : w) / srcCanvas.width; }   /* (① 두 번째 쪽: 만들어 둔 것) */
          else { const c = document.createElement("canvas"); c.width = (rr % 180) ? hh : w; c.height = (rr % 180) ? w : hh;
          const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(rr * Math.PI / 180); ctx.drawImage(im, -w / 2, -hh / 2, w, hh); k = c.width / srcCanvas.width; src = c; } }
      }
      tm.r_canvas = performance.now() - t;
      let photo; if (photoK) photo = photoK;
      else { const rgba = CV.imread(src); photo = new CV.Mat(); CV.cvtColor(rgba, photo, CV.COLOR_RGBA2RGB); rgba.delete(); if (src !== srcCanvas) src.width = src.height = 1;
        if (fkey && src !== srcCanvas) { if (RDC.full) RDC.full.m.delete(); RDC.full = { ...fkey, m: photo }; } }
      tm.r_imread = performance.now() - t - tm.r_canvas;
      const OW = Wb + mL + mR, OH = Hb + mT + mB, so = longSide / Math.max(OW, OH); let Wo = Math.round(OW * so), Ho = Math.round(OH * so);
      const tMF = performance.now(), sq = opts.shape ? {} : null, { MX, MY } = mapsFor(M, Wo, Ho, so, (x, y) => { const q = toPhoto(x, y); return [q[0] * k, q[1] * k]; }, sq);
      tm.r_mapsFor = performance.now() - tMF;
      // the box set on the corner screen: only what lies inside it is kept (the rest white), the page cut to it
      let keep = null, cut = [0, 0];
      if (sq) {
        const fw = (p) => { const z = Hf[6] * p[0] + Hf[7] * p[1] + Hf[8]; return [(Hf[0] * p[0] + Hf[1] * p[1] + Hf[2]) / z, (Hf[3] * p[0] + Hf[4] * p[1] + Hf[5]) / z]; };
        const poly = opts.shape.map(fw), mk = CV.Mat.zeros(H, W, CV.CV_8U), pts = CV.matFromArray(poly.length, 1, CV.CV_32SC2, poly.flatMap((p) => [Math.round(p[0]), Math.round(p[1])])), mv = new CV.MatVector();
        mv.push_back(pts); CV.fillPoly(mk, mv, new CV.Scalar(255)); mv.delete(); pts.delete(); const MK = mk.data.slice(); mk.delete();
        if (opts.keep && opts.keep.length) {                    // only what is printed inside the box is kept (a thumb, a shadow reaching in: white)
          const kk = CV.Mat.zeros(H, W, CV.CV_8U);                // each piece filled on its own (filled together, overlaps would cancel)
          for (const pq of opts.keep) { const pp = CV.matFromArray(pq.length, 1, CV.CV_32SC2, pq.map(fw).flatMap((p) => [Math.round(p[0]), Math.round(p[1])])), kv = new CV.MatVector(); kv.push_back(pp); CV.fillPoly(kk, kv, new CV.Scalar(255)); kv.delete(); pp.delete(); }
          const KD = kk.data; for (let i = 0; i < MK.length; i++) if (!KD[i]) MK[i] = 0; kk.delete(); }
        const { SX, SY, gw, g2 } = sq; let kp, xa = Wo, xb = -1, ya = Ho, yb = -1;
        if (!self.B2_CVMAPS && !self.NO_MAPFAST) { kp = new Uint8Array(Wo * Ho);   /* (③-2 같은 식, 열마다 값은 한 번만) */
          const CI = new Int32Array(Wo), CT = new Float64Array(Wo), CU = new Float64Array(Wo);
          for (let x = 0; x < Wo; x++) { const fx = x / g2, i = Math.min(gw - 2, fx | 0), tx = fx - i; CI[x] = i; CT[x] = tx; CU[x] = 1 - tx; }
          /* (③-5) 칸(4×4 화소)마다: 네 모서리가 가리키는 곳이 모두 표시 안쪽 깊이(테두리에서 10화소 넘게)면 칸 전체가 안쪽, 모두 바깥
             멀리면 칸 전체가 바깥 - 칸 안의 점은 네 모서리의 볼록 껍질 안이라(가중치 0~1) 반올림까지 쳐도 모서리에서 (칸 폭 + 1)화소 안.
             경계 칸만 화소마다 셈. 결과 같음. 끄기 self.NO_KEEPCELL */
          const R = 10, FL = new Uint8Array(gw * sq.gh).fill(2);
          if (!self.NO_KEEPCELL) {
            const mm = new CV.Mat(H, W, CV.CV_8U), er = new CV.Mat(), dl = new CV.Mat(), ke = CV.Mat.ones(2 * R + 1, 2 * R + 1, CV.CV_8U); mm.data.set(MK);
            CV.erode(mm, er, ke, new CV.Point(-1, -1), 1, CV.BORDER_CONSTANT, new CV.Scalar(0)); CV.dilate(mm, dl, ke, new CV.Point(-1, -1), 1, CV.BORDER_CONSTANT, new CV.Scalar(0));
            const ED = er.data, DD = dl.data;
            for (let j = 0; j < sq.gh - 1; j++) for (let i = 0; i < gw - 1; i++) { const a2 = j * gw + i, cs = [a2, a2 + 1, a2 + gw, a2 + gw + 1];
              let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const c of cs) { const u = SX[c], v = SY[c]; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
              if (!(x1 - x0 <= R - 2 && y1 - y0 <= R - 2)) continue; let ins = 0, out = 0, bad = false;
              for (const c of cs) { const rx = Math.round(SX[c]), ry = Math.round(SY[c]); if (!(rx >= 0 && ry >= 0 && rx < W && ry < H)) { bad = true; break; } const o = ry * W + rx; if (ED[o]) ins++; if (!DD[o]) out++; }
              if (!bad) FL[a2] = ins === 4 ? 1 : out === 4 ? 0 : 2; }
            del(mm, er, dl, ke);
          }
          for (let y = 0; y < Ho; y++) { const fy = y / g2, j = Math.min(sq.gh - 2, fy | 0), ty = fy - j, vy = 1 - ty, row = j * gw, o0 = y * Wo;
            for (let x = 0; x < Wo; x++) { const a2 = row + CI[x], fl = FL[a2]; if (fl === 1) { kp[o0 + x] = 1; continue; } if (fl === 0) continue;
              const tx = CT[x], ux = CU[x], w00 = ux * vy, w10 = tx * vy, w01 = ux * ty, w11 = tx * ty;
              const sx = Math.round(SX[a2] * w00 + SX[a2 + 1] * w10 + SX[a2 + gw] * w01 + SX[a2 + gw + 1] * w11), sy = Math.round(SY[a2] * w00 + SY[a2 + 1] * w10 + SY[a2 + gw] * w01 + SY[a2 + gw + 1] * w11);
              if (sx >= 0 && sy >= 0 && sx < W && sy < H && MK[sy * W + sx]) kp[o0 + x] = 1; } }
        } else if (!self.B2_CVMAPS) { kp = new Uint8Array(Wo * Ho);
          for (let y = 0; y < Ho; y++) { const fy = y / g2, j = Math.min(sq.gh - 2, fy | 0), ty = fy - j;
            for (let x = 0; x < Wo; x++) { const fx = x / g2, i = Math.min(gw - 2, fx | 0), tx = fx - i, a2 = j * gw + i, w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
              const sx = Math.round(SX[a2] * w00 + SX[a2 + 1] * w10 + SX[a2 + gw] * w01 + SX[a2 + gw + 1] * w11), sy = Math.round(SY[a2] * w00 + SY[a2 + 1] * w10 + SY[a2 + gw] * w01 + SY[a2 + gw + 1] * w11);
              if (sx >= 0 && sy >= 0 && sx < W && sy < H && MK[sy * W + sx]) kp[y * Wo + x] = 1; } }
        } else {                                                 // the box's mask carried onto the output by OpenCV (nearest px)
          const sxm = upGrid(SX, gw, sq.gh, Wo, Ho, g2), sym = upGrid(SY, gw, sq.gh, Wo, Ho, g2), mkm = new CV.Mat(H, W, CV.CV_8U), km = new CV.Mat(); mkm.data.set(MK);
          CV.remap(mkm, km, sxm, sym, CV.INTER_NEAREST, CV.BORDER_CONSTANT, new CV.Scalar(0)); kp = km.data.slice(); del(sxm, sym, mkm, km); }
        for (let y = 0; y < Ho; y++) { const o = y * Wo; let any = false; for (let x = 0; x < Wo; x++) if (kp[o + x]) { any = true; if (x < xa) xa = x; break; }
          if (!any) continue; for (let x = Wo - 1; x >= 0; x--) if (kp[o + x]) { if (x > xb) xb = x; break; } if (y < ya) ya = y; yb = y; }
        if (xb > xa + 8 && yb > ya + 8) { const cw = xb - xa + 1, chh = yb - ya + 1; keep = new Uint8Array(cw * chh); for (let y = 0; y < chh; y++) keep.set(kp.subarray((y + ya) * Wo + xa, (y + ya) * Wo + xa + cw), y * cw); cut = [xa, ya, cw, chh]; }
        log.cut = keep ? cut : "none"; log.out0 = [Wo, Ho];
      }
      const P0 = photo.data, pr = [], pg = [], pb = []; for (let i = 0; i < photo.rows * photo.cols; i += 97) { pr.push(P0[3 * i]); pg.push(P0[3 * i + 1]); pb.push(P0[3 * i + 2]); }
      tm.r_maps = performance.now() - t - tm.r_canvas - tm.r_imread;
      const pct = self.NO_P256B ? percentile : percentile256;   /* (③-4 같은 값, 빠르게) */
      let cur = new CV.Mat(); CV.remap(photo, cur, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, new CV.Scalar(pct(pr, 85), pct(pg, 85), pct(pb, 85), 255)); del(MX, MY); if (!RDC.full || RDC.full.m !== photo) photo.delete();
      if (keep) { const c2 = cur.roi(new CV.Rect(cut[0], cut[1], cut[2], cut[3])).clone(); cur.delete(); cur = c2; Wo = cut[2]; Ho = cut[3]; }
      tm.render = performance.now() - t; t = performance.now();
      let r;
      if (opts.inv && typeof photoFinish === "function") {      /* (색 있는 쪽: 그림 방식 색 - 종이 희게 하지 않음) */
        progress(84, "색 보정 중"); await nextFrame(); const out = photoFinish(cur, self.COVER_FIN || "fit"); cur.delete();
        r = { W: Wo, H: Ho, ng: null, nc: null, black: 0, xh: Math.max(6, xh * so), rows: [{}], guides: { rulesH: [], tlines: [], rulesV: [] }, tru: out.rgba, bw8: out.bw8, photo: true };
      } else if (self.B2_POLISH) {                                      // the 문서 passes once more (slow; the lines are straight already)
        const rgbaO = new CV.Mat(); CV.cvtColor(cur, rgbaO, CV.COLOR_RGB2RGBA); cur.delete(); const cv2 = document.createElement("canvas"); CV.imshow(cv2, rgbaO); rgbaO.delete();
        r = await runScan2D(cv2, [[0, 0], [Wo - 1, 0], [Wo - 1, Ho - 1], [0, Ho - 1]], longSide, (p, msg) => progress(50 + Math.round(p * 0.48), msg), { noOrient: true }); cv2.width = cv2.height = 1;
      } else {                                                  // the page's tone only: white paper, true colour
        progress(84, "그림자·얼룩 지우는 중"); await nextFrame();
        const N = Wo * Ho, xo = Math.max(6, xh * so), gr = new CV.Mat(); CV.cvtColor(cur, gr, CV.COLOR_RGB2GRAY);
        const bgg = background(gr, xo), GG = gr.data, ng = new Float32Array(N); for (let i = 0; i < N; i++) ng[i] = clamp(GG[i] / Math.max(bgg[i], 1), 0, 1.2); gr.delete();
        const black = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3, tru = self.NO_TRUE ? null : trueColor(cur, xo, black);
        if (keep) { for (let i = 0; i < N; i++) if (!keep[i]) { ng[i] = 1; if (tru) tru[4 * i] = tru[4 * i + 1] = tru[4 * i + 2] = 255; } }   // outside the box: white
        else { // the table beyond the page's edge, the stack of pages, a hand: not paper-white, reaching in from the border
          // (the page's own print never touches it: its margins are white) - set to white
          const cs = 6, cw2 = Math.ceil(Wo / cs), ch2 = Math.ceil(Ho / cs), CD = cur.data, off = new Uint8Array(cw2 * ch2), st2 = [];
          const notPaper = (ci) => { const x0 = (ci % cw2) * cs, y0 = ((ci / cw2) | 0) * cs; let n = 0, k2 = 0; for (let y = y0; y < Math.min(Ho, y0 + cs); y += 2) for (let x = x0; x < Math.min(Wo, x0 + cs); x += 2) { const o2 = y * Wo + x, c3 = 3 * o2; k2++; if (ng[o2] < 0.8 || Math.max(CD[c3], CD[c3 + 1], CD[c3 + 2]) - Math.min(CD[c3], CD[c3 + 1], CD[c3 + 2]) > 40) n++; } return n > 0.5 * k2; };
          for (let j = 0; j < ch2; j++) for (let i = 0; i < cw2; i++) if ((i === 0 || j === 0 || i === cw2 - 1 || j === ch2 - 1)) { const ci = j * cw2 + i; if (notPaper(ci)) { off[ci] = 1; st2.push(ci); } }
          while (st2.length) { const ci = st2.pop(), i = ci % cw2, j = (ci / cw2) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a2 = i + di, b2 = j + dj; if (a2 < 0 || b2 < 0 || a2 >= cw2 || b2 >= ch2) continue; const cj = b2 * cw2 + a2; if (!off[cj] && notPaper(cj)) { off[cj] = 1; st2.push(cj); } } }
          let nOff = 0; for (let ci = 0; ci < cw2 * ch2; ci++) if (off[ci]) { nOff++; const x0 = (ci % cw2) * cs, y0 = ((ci / cw2) | 0) * cs; for (let y = y0; y < Math.min(Ho, y0 + cs); y++) for (let x = x0; x < Math.min(Wo, x0 + cs); x++) { const o2 = y * Wo + x; ng[o2] = 1; if (tru) { tru[4 * o2] = tru[4 * o2 + 1] = tru[4 * o2 + 2] = 255; } } }
          log.edgeOff = +(nOff / (cw2 * ch2) * 100).toFixed(1);
        }
        cur.delete();
        // its lines, straight now, where they were set (for the layout that follows)
        const tl = R.map((row, i) => { if (row.rule) return null; const Xa = Wb * (HxAt(row.x0) - HxAt(fL(row.ym))) / Math.max(1e-6, HxAt(fR(row.ym)) - HxAt(fL(row.ym))), Xb = Wb * (HxAt(row.x1) - HxAt(fL(row.ym))) / Math.max(1e-6, HxAt(fR(row.ym)) - HxAt(fL(row.ym)));
          const pp = [], cc = []; for (let k2 = 0; k2 <= 10; k2++) { pp.push((mL + Xa + (Xb - Xa) * k2 / 10) * so - (keep ? cut[0] : 0)); cc.push((mT + Y[i]) * so - (keep ? cut[1] : 0)); } return { p: pp, c: cc, th: xh * so }; }).filter(Boolean);
        r = { W: Wo, H: Ho, ng, nc: null, black, xh: xo, rows: [{}], guides: { rulesH: [], tlines: tl, rulesV: [] }, tru };
      }
      tm.polish = performance.now() - t;
      const fx = r.W / OW, fy = r.H / OH;
      r.frame = keep ? { L: 0, R: r.W, T: 0, B: r.H } : { L: mL * fx, R: (mL + Wb) * fx, T: mT * fy, B: (mT + Hb) * fy };
      log.rho = +((fR(ymid) - fL(ymid)) / W).toFixed(3);                  // the block's share of the page's width (for a partner page with little text)
      log.times = Object.fromEntries(Object.entries(tm).map(([k2, v]) => [k2, Math.round(v)])); log.total = Math.round(performance.now() - T0);
      D3.log = { kind: "2d", book2d: log, total: log.total };
      return r;
    } finally { gray.delete(); if (!I1.isDeleted()) I1.delete(); D3.page2dLog = log; }
  };
  /* 책: the region of a page that is scanned, shown on the corner screen exactly as the scan takes it. Its top and
     bottom follow the first and the last line as they bend (their curves, a little outside the letters), its sides
     run straight outside every line's start and end. A figure or a few lines standing close above or below the
     text, or wider than it, are taken in. A page without running text: the box round its ink; a blank page: none.
     Returned on the photo: q = [TL, TR, BR, BL], bow = the top / bottom edge's bend off its chord, mag = the lines'
     top and bottom curves (the magnet for the box's edges) */
  const NSB = 24;
  D3.bowOf = function (pts) {                // a polyline's bend off its chord, at even steps along the chord
    const a = pts[0], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L;
    const pr = pts.map((p) => [((p[0] - a[0]) * tx + (p[1] - a[1]) * ty) / L, ((p[0] - a[0]) * -ty + (p[1] - a[1]) * tx) / L]).sort((u, v) => u[0] - v[0]), out = [];
    for (let k = 0; k <= NSB; k++) { const t = k / NSB; let j = 0; while (j < pr.length - 2 && pr[j + 1][0] < t) j++; const u = pr[j], v = pr[j + 1] || u, f = v[0] > u[0] ? clamp((t - u[0]) / (v[0] - u[0]), 0, 1) : 0; out.push(+(u[1] + (v[1] - u[1]) * f).toFixed(5)); }
    out[0] = 0; out[NSB] = 0; return out;
  };
  D3.edgePts = function (a, b, bow) {        // a box edge from a to b, bent as its bow says
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]), ny = b[0] - a[0], n = bow ? bow.length - 1 : 1, out = [];
    for (let k = 0; k <= n; k++) { const t = k / n, o = bow ? bow[k] : 0; out.push([a[0] + (b[0] - a[0]) * t + nx * o, a[1] + (b[1] - a[1]) * t + ny * o]); }
    return L > 0 ? out : [a, b];
  };
  D3.blockOutline = function (b) {            // the box as scanned: TL -> TR along the top, BR -> BL along the bottom
    const q = b.q, bw = b.bow || {}, top = D3.edgePts(q[0], q[1], bw.t), bot = D3.edgePts(q[3], q[2], bw.b);
    return top.concat(bot.reverse());
  };
  /* a text line's own points, straight from its ink: the centre of the ink in a band that follows the line, every half
     x-height (the line finder hands each line as a polynomial through it: that does not bend with a curl at the line's
     end, where the page goes into the gutter); past its ends the ink is followed on while it lasts */
  /* (책 고침 2차) 줄의 제 글자 높이: 줄을 따라 위아래 ±2.2 글자 안의 잉크를 높이별로 모아, 가운데 봉우리의 폭. 쪽 전체 값(xh)보다 1.25배
     넘게 클 때만 그 값을 씀(작은 표 글씨에 맞춰진 쪽의 본문 줄) - 보통 쪽은 그대로 xh. dy: 줄 점(글자 윗변·아랫변일 수 있음)에서 글자 가운데까지 */
  function rowLetterH(r, ink, W, H, xh) {
    const R = Math.round(2.2 * xh), prof = new Float32Array(2 * R + 1), P = r.pts; let k = 0;
    for (let x = Math.max(0, Math.round(r.x0)); x <= Math.min(W - 1, r.x1); x += 2) { while (k < P.length - 2 && P[k + 1][0] < x) k++;
      const y0 = Math.round(P.length > 1 ? P[k][1] + (P[k + 1][1] - P[k][1]) * clamp((x - P[k][0]) / ((P[k + 1][0] - P[k][0]) || 1), 0, 1) : P[0][1]);
      for (let dy = -R; dy <= R; dy++) { const y = y0 + dy; if (y >= 0 && y < H && ink[y * W + x]) prof[dy + R]++; } }
    const c = Math.round(0.7 * xh); let pi = R; for (let i = R - c; i <= R + c; i++) if (prof[i] > prof[pi]) pi = i; const pk = prof[pi]; if (!pk) return { h: xh, dy: 0, raw: 0 };
    let a = pi, b = pi; while (a > 0 && prof[a - 1] >= 0.3 * pk) a--; while (b < 2 * R && prof[b + 1] >= 0.3 * pk) b++;
    const raw = b - a + 1, open = a === 0 || b === 2 * R;     /* (창 끝까지 이어짐: 줄이 붙었거나 그림 - 못 잼) */
    return { h: !open && raw > 1.25 * xh ? raw : xh, dy: open ? 0 : clamp((a + b) / 2 - R, -0.7 * xh, 0.7 * xh), raw: open ? 0 : raw }; }
  /* 줄 끝에서 바깥으로: 띠(줄 글자 높이의 ±0.55)가 잉크를 따라 움직이며, 진한 잉크 또는 옅은 잉크 2점 이상인 칸은 글씨. 빈 칸이 gapK 글자를
     넘거나, 꽉 찬 띠(접힌 곳 그늘·종이 끝)가 이어지거나, lim 칸을 가면 멈춤. add: 따라간 곳의 줄 높이 점 */
  function followEnd(r, dir, ink, weak, W, H, hx, lim, add) {
    const e = dir < 0 ? r.pts[0] : r.pts[r.pts.length - 1], x0 = Math.round(dir < 0 ? r.x0 : r.x1), half = 0.55 * hx, gmax = (self.B2_GAPK ?? 1.2) * hx, sN = Math.max(3, 0.5 * hx);
    let last = x0, gap = 0, solid = 0, yc0 = e[1] + (r.dy || 0), sx = 0, sy = 0, sn = 0;
    /* (줄이 가던 방향에서 크게 벗어나지 않게: 도표의 곡선·비스듬한 선을 글줄인 줄 알고 타고 가지 않도록 - 접힌 곳에서 휘는 만큼은 허용) */
    const P = r.pts, near = P.filter((q) => Math.abs(q[0] - x0) <= 8 * hx); let s0 = 0; if (near.length >= 4) { const mx = near.reduce((a, q) => a + q[0], 0) / near.length, my = near.reduce((a, q) => a + q[1], 0) / near.length; let sxy = 0, sxx = 0; for (const q of near) { sxy += (q[0] - mx) * (q[1] - my); sxx += (q[0] - mx) ** 2; } s0 = clamp(sxx ? sxy / sxx : 0, -0.15, 0.15); }
    const y00 = yc0;
    for (let k = 1; k <= lim; k++) { const x = x0 + dir * k; if (x < 0 || x >= W) break; let n = 0, nw = 0, m = 0, ys = 0;
      for (let y = Math.max(0, Math.round(yc0 - half)); y <= Math.min(H - 1, Math.round(yc0 + half)); y++) { m++; const i = y * W + x; if (ink[i]) { n++; nw++; ys += y; } else if (weak && weak[i]) { nw++; ys += y; } }
      if (nw > 0.85 * m) { if (++solid > 0.3 * hx) break; continue; } else solid = 0;
      if (n || nw >= 2) { last = x; gap = 0; sx += x; sy += ys / nw; if (++sn >= sN) { const py = sy / sn; if (add) add.push([sx / sn, py - (r.dy || 0)]); yc0 = 0.5 * yc0 + 0.5 * py; const pr = y00 + s0 * dir * k, lm = 0.6 * hx + 0.12 * k; yc0 = clamp(yc0, pr - lm, pr + lm); sx = sy = sn = 0; } }
      else if (++gap > gmax) break; }
    return { x: last, y: yc0 }; }
  /* 끝까지 따라간 뒤: 같은 높이에서 서로 닿는(빈 칸 gapK 글자 안) 조각은 한 줄. r.tx0·tx1 = 따라간 끝, r.ey0·ey1 = 그 끝의 줄 가운데 높이 */
  function joinRowPieces(body) { let n = 0; const gk = self.B2_GAPK ?? 1.2;
    const yAt = (r, x) => { const P = r.pts, d = r.dy || 0; if (x <= P[0][0]) return P[0][1] + d; if (x >= P[P.length - 1][0]) return P[P.length - 1][1] + d; let k = 0; while (k < P.length - 2 && P[k + 1][0] < x) k++; return d + P[k][1] + (P[k + 1][1] - P[k][1]) * (x - P[k][0]) / ((P[k + 1][0] - P[k][0]) || 1); };
    for (let again = true; again;) { again = false; body.sort((a, b) => a.tx0 - b.tx0);
      outer: for (let i = 0; i < body.length; i++) for (let j = i + 1; j < body.length; j++) { const a = body[i], b = body[j], hx = Math.max(a.hx, b.hx);
        if (a.rule || b.rule || b.tx0 - a.tx1 > gk * hx) continue;
        const xj = clamp(a.tx1, b.pts[0][0], b.pts[b.pts.length - 1][0]); if (Math.abs((a.tx1 <= b.pts[b.pts.length - 1][0] ? a.ey1 : yAt(a, xj)) - yAt(b, xj)) > 0.45 * hx) continue;
        /* (줄 점의 기준 - 글자 윗변/가운데 - 이 조각마다 다를 수 있어 b를 a의 기준으로 옮겨 붙임) */
        const sh = (b.dy || 0) - (a.dy || 0); a.pts = a.pts.concat(b.pts.map((q) => [q[0], q[1] + sh])).sort((p, q) => p[0] - q[0]); a.add = (a.add || []).concat((b.add || []).map((q) => [q[0], q[1] + sh]));
        if (b.tx1 > a.tx1) { a.tx1 = b.tx1; a.ey1 = b.ey1; } a.x0 = Math.min(a.x0, b.x0); a.x1 = Math.max(a.x1, b.x1); a.hx = hx; a.ym = median(a.pts.map((q) => q[1])); a.joined = (a.joined || 1) + (b.joined || 1);
        body.splice(j, 1); n++; again = true; break outer; } }
    body.sort((a, b) => a.ym - b.ym); return n; }
  /* (책 고침 3차) 휜 글줄: 띠의 두께를 줄을 따라 재서 판단 (네모 높이로는 재봉선 쪽으로 휜 긴 줄이 빠짐) */
  function detectBow(img) { if (self.B2_NOBOW) return detect(img); const t0 = self.THICK_ALONG; self.THICK_ALONG = true; try { return detect(img); } finally { self.THICK_ALONG = t0; } }
  function rawLine(r, inkA, W, H, xh) {
    const P = r.pts, h = Math.max(2, Math.round(0.5 * xh)), half = 0.55 * xh, out = [];
    const guide = (x) => { if (x <= P[0][0]) return P[0][1]; if (x >= P[P.length - 1][0]) return P[P.length - 1][1]; let k = 0; while (k < P.length - 2 && P[k + 1][0] < x) k++; return P[k][1] + (P[k + 1][1] - P[k][1]) * (x - P[k][0]) / ((P[k + 1][0] - P[k][0]) || 1); };
    // each window: the ink's centre and how tall the ink is (small letters - a Latin name in smaller type, a
    // superscript - sit lower or higher than the line's own letters: their centre is no bend of the paper)
    const cell = (x0, yc) => { let n = 0, ys = 0, m = 0, y0 = Infinity, y1 = -Infinity; const ya = Math.max(0, Math.round(yc - half)), yb = Math.min(H - 1, Math.round(yc + half));
      for (let x = Math.max(0, x0); x < Math.min(W, x0 + h); x++) for (let y = ya; y <= yb; y++) { m++; if (inkA[y * W + x]) { n++; ys += y; if (y < y0) y0 = y; if (y > y1) y1 = y; } } return { n, m, y: n ? ys / n : yc, e: n ? y1 - y0 + 1 : 0 }; };
    for (let x = Math.round(r.x0); x + h <= r.x1; x += h) { const c = cell(x, guide(x + h / 2)); if (c.n > 0.04 * c.m && c.n < 0.85 * c.m) out.push([x + h / 2, c.y, c.e]); }
    const follow = (dir) => { let x = dir > 0 ? Math.round(r.x1) : Math.round(r.x0) - h, yc = guide(dir > 0 ? r.x1 : r.x0), gap = 0, last = dir > 0 ? r.x1 : r.x0;
      for (let k = 0; k < 8 && x >= 0 && x + h <= W; k++, x += dir * h) { const c = cell(x, yc); if (c.n >= 0.85 * c.m) break;
        if (c.n > 0.04 * c.m) { out.push([x + h / 2, c.y, c.e]); yc = 0.5 * yc + 0.5 * c.y; last = dir > 0 ? x + h : x; gap = 0; } else if ((gap += h) > 0.9 * xh) break; }
      return last; };
    const tx1 = follow(1), tx0 = follow(-1);
    out.sort((p, q) => p[0] - q[0]);
    return { pts: out.length >= 4 ? out : P, tx0, tx1 };
  }
  /* a page is not only a cylinder: a finger pressing it, a corner lifting, make a local wave a few letters wide over
     a few lines. What the lines show beyond the smooth surface - each line's own points less the surface, a running
     median along it (a raised mark or a superscript, narrower than 2 x-heights, does not count) - is kept where the
     next line shows it too (a wave runs over lines; one line's own wobble does not), and added to its curve */
  // a line's points without its small letters (ink much shorter than the line's own: smaller type, a superscript)
  function fullSize(P) { if (self.B2_NOGLYPH || !P.length || P[0].length < 3) return P; const es = P.map((q) => q[2]).filter((v) => v > 0).sort((a, b) => a - b); if (es.length < 6) return P;
    const me = es[Math.floor(0.6 * es.length)]; return P.filter((q) => q[2] >= 0.75 * me); }
  function localWave(body, SF, gs, nx, xh) {
    const mode = self.B2_WAVE ?? 3, hw = (self.B2_WHW ?? 1.5) * xh;
    const rows = body.slice().sort((a, b) => a.v - b.v), R = rows.map((r) => {
      const e = fullSize(r.pts).map(([x, y]) => [x, y - r.v - SF.g(x, r.v)]).filter((q) => Math.abs(q[1]) < 0.8 * xh), out = new Float32Array(nx).fill(NaN);
      if (e.length < 6) return out; let a = 0, b = 0;
      for (let i = 0; i < nx; i++) { const x = i * gs; if (x < e[0][0] || x > e[e.length - 1][0]) continue; while (a < e.length && e[a][0] < x - hw) a++; while (b < e.length - 1 && e[b + 1][0] <= x + hw) b++;
        if (b - a >= 3) out[i] = median(e.slice(a, b + 1).map((q) => q[1])); }
      const sm = Math.max(1, Math.round(1.0 * xh / gs)), o2 = new Float32Array(nx).fill(NaN);   // and a running mean, so the wave has no steps
      for (let i = 0; i < nx; i++) { if (isNaN(out[i])) continue; let s2 = 0, n = 0; for (let j = Math.max(0, i - sm); j <= Math.min(nx - 1, i + sm); j++) if (!isNaN(out[j])) { s2 += out[j]; n++; } o2[i] = s2 / n; }
      // held to the line's last letters, then let go over 3 x-heights past its ends (no step in the paper beside it)
      let i0 = -1, i1 = -1; for (let i = 0; i < nx; i++) if (!isNaN(o2[i])) { if (i0 < 0) i0 = i; i1 = i; }
      const tp = Math.max(1, Math.round(3 * xh / gs)); if (i0 >= 0) for (let k = 1; k <= tp; k++) { const f = 1 - k / (tp + 1); if (i0 - k >= 0) o2[i0 - k] = o2[i0] * f; if (i1 + k < nx) o2[i1 + k] = o2[i1] * f; }
      return o2; });
    let used = 0, peak = 0; const dv = rows.slice(1).map((r, k) => r.v - rows[k].v).filter((d) => d > 0.5 * xh), sp = dv.length ? median(dv) : 3 * xh;
    rows.forEach((r, k) => { const me = R[k];
      // mode 4: a line with no other line close by (a title over a chart) takes no wave - one short line's letters are no wave
      if (mode === 4 && !rows.some((o) => o !== r && Math.abs(o.v - r.v) > 0.5 * xh && Math.abs(o.v - r.v) < 2.5 * sp)) return;
      for (let i = 0; i < nx; i++) { const m = me[i]; if (isNaN(m)) continue; let w = m;
        if (mode === 1 || mode === 3) { const near = (j) => R[j] && (mode === 1 || Math.abs(rows[j].v - r.v) < 2.5 * sp);   // mode 3: only a line close by (a title over a chart has none)
          const nb = [near(k - 1) && R[k - 1][i], near(k + 1) && R[k + 1][i]].filter((v) => v != null && v !== false && !isNaN(v)); if (!nb.length) continue;
          const n0 = nb.reduce((a, v) => Math.abs(v - m) < Math.abs(a - m) ? v : a); if (Math.sign(n0) !== Math.sign(m)) continue; w = Math.sign(m) * Math.min(Math.abs(m), Math.abs(n0) * 1.5); }
        const a0 = Math.min(Math.abs(w), 0.6 * xh) - 0.03 * xh; if (a0 <= 0) continue; w = Math.sign(w) * a0;   // small ones shrunk away smoothly
        r.cv[i] += w; used++; peak = Math.max(peak, Math.abs(w)); } });
    const dbg = self.B2_WDBG ? rows.slice(0, 4).map((r, k) => { const me = R[k], v = []; for (let i = 0; i < nx; i += Math.round(4 * xh / gs)) if (!isNaN(me[i])) v.push(Math.round(i * gs) + ':' + me[i].toFixed(1)); return Math.round(r.v) + ' x' + Math.round(r.x0) + '-' + Math.round(r.x1) + ' n' + r.pts.length + ' [' + v.join(' ') + ']'; }) : null;
    return { used, peak: +(peak / xh).toFixed(2), dbg };
  }
  D3.rawLine = rawLine;
  /* the lines' shape, one smooth surface for the whole page: each line at its level v (its height at the middle),
     y = v + g(x, v). Across the page g is a cubic spline over the text's width, its knots closer together toward both
     ends (a curl into the gutter bends hard within a few letters); down the page its bend changes evenly (a cylinder
     or a cone). Fitted to every point of every line at once: a short line, a title or a missed line takes the shape
     of the lines around it, no line's jitter shows, and the edges past the first and the last line carry it on */
  function inFig(F, x, y, pad) { return !!F && F.some((f) => x >= f[0] && x <= f[2] && y >= f[1] - pad && y <= f[3] + pad); }
  function figWeak(F, body, xh) { let n = 0; if (!F || !F.length) return 0; const bs = body.filter((r) => !r.rule).map((r) => r.ym).sort((x, y) => x - y), ds = bs.slice(1).map((v, i) => v - bs[i]).filter((v) => v > 0.6 * xh).sort((x, y) => x - y), sp = ds.length ? ds[ds.length >> 1] : 2.5 * xh;
    for (const f of F) { const ins = body.filter((r) => !r.rule && inFig([f], (r.x0 + r.x1) / 2, r.ym, -0.5 * xh)); if (!ins.length) continue;
      const longN = ins.filter((r) => r.x1 - r.x0 >= 0.5 * (f[2] - f[0])).length; if (self.FIGDBG) self.FIGDBG.push([f.map(Math.round), ins.length, longN, Math.round(sp), Math.round(xh)]);   // (줄 수로 테두리 친 글 상자를 가르는 것은 안 됨 - 그래프 눈금 줄도 길게 이어져 잡힘: 12-13 시험. 상자 안은 인쇄선이 이끎)
      for (const r of ins) { r.weak = true; n++; } } return n; }
  function fitSurface(body, W, H, xh) {
    const xc = W / 2, yc = H / 2, NV = 1, NK = self.FB_NK ?? 12;
    // a "line" that is not straight-ish on its own (a chart's curve, a row of labels run together) is no text line
    for (let i = body.length - 1; i >= 0 && body.length > 6; i--) { const P2 = body[i].pts; if (P2.length < 5) continue;
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B3 = [0, 0, 0], xm = (body[i].x0 + body[i].x1) / 2, sx = Math.max(1, (body[i].x1 - body[i].x0) / 2);
      for (const [x, y] of P2) { const u = (x - xm) / sx, f = [1, u, u * u]; for (let a = 0; a < 3; a++) { B3[a] += f[a] * y; for (let b2 = 0; b2 < 3; b2++) A[a][b2] += f[a] * f[b2]; } }
      const c3 = solveN(A, B3); if (!c3) continue; const e = median(P2.map(([x, y]) => { const u = (x - xm) / sx; return Math.abs(y - c3[0] - c3[1] * u - c3[2] * u * u); }));
      if (e > (self.FB_QTOL ?? 0.3) * xh) { if (self.FB_DROP) self.FB_DROP.push([Math.round(median(P2.map((q) => q[1]))), Math.round(body[i].x0), Math.round(body[i].x1), +(e / xh).toFixed(2)]); body.splice(i, 1); } }
    if (body.length < 3) return null;
    const xsAll = body.flatMap((r) => r.pts.map((q) => q[0])), kxa = Math.min(...xsAll) - 1, kxb = Math.max(...xsAll) + 1;
    const knots = Array.from({ length: NK + 1 }, (_, i) => kxa + (kxb - kxa) * (0.5 - 0.5 * Math.cos(Math.PI * i / NK)));
    const bsp = (x) => { const xx = clamp(x, kxa, kxb); let s0 = 0; while (s0 < NK - 1 && xx > knots[s0 + 1]) s0++;
      const t = (xx - knots[s0]) / ((knots[s0 + 1] - knots[s0]) || 1), out = new Array(NK + 3).fill(0), t2 = t * t, t3 = t2 * t;
      out[s0] = (1 - t) ** 3 / 6; out[s0 + 1] = (3 * t3 - 6 * t2 + 4) / 6; out[s0 + 2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; out[s0 + 3] = t3 / 6; return out; };
    const b0 = bsp(xc), nB = NK + 3, nT = nB * (NV + 1);
    const basis = (x, v) => { const V = (v - yc) / (H / 2), bb = bsp(x), out = new Array(nT); for (let i = 0; i < nB; i++) { const f = bb[i] - b0[i]; out[2 * i] = f; out[2 * i + 1] = f * V; } return out; };
    let coef = new Array(nT).fill(0);
    /* (③-3) 한 점의 기저는 0 아닌 것이 많아야 16개(스플라인 4칸 × 가운데 기준 4칸, 각 2개): 그 범위만, 같은 값을 같은 순서로.
       0을 더하는 것은 합을 바꾸지 않음(합은 +0에서 시작). 계수에 유한하지 않은 값이 있으면 예전 길로 */
    const FAST = !self.NO_FSFAST, s0b = (() => { const xx = clamp(xc, kxa, kxb); let s = 0; while (s < NK - 1 && xx > knots[s + 1]) s++; return s; })();
    const FK = new Int32Array(2 * nB), FV = new Float64Array(2 * nB); let FN = 0;
    const basisF = (x, v) => { const V = (v - yc) / (H / 2), xx = clamp(x, kxa, kxb); let s0 = 0; while (s0 < NK - 1 && xx > knots[s0 + 1]) s0++;
      const t = (xx - knots[s0]) / ((knots[s0 + 1] - knots[s0]) || 1), t2 = t * t, t3 = t2 * t, c = [(1 - t) ** 3 / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6];
      const lo = Math.min(s0, s0b), hi = Math.max(s0, s0b) + 3; FN = 0;
      for (let i = lo; i <= hi; i++) { const bi = i >= s0 && i <= s0 + 3 ? c[i - s0] : 0, f = bi - b0[i]; FK[FN] = 2 * i; FV[FN++] = f; FK[FN] = 2 * i + 1; FV[FN++] = f * V; } };
    let coefOK = true;
    const g = (x, v) => { if (FAST && coefOK) { basisF(x, v); let s2 = 0; for (let n = 0; n < FN; n++) s2 += coef[FK[n]] * FV[n]; return s2; }
      const f = basis(x, v); let s2 = 0; for (let k = 0; k < nT; k++) s2 += coef[k] * f[k]; return s2; };
    // a long line tells the page's shape far better than a short one (a title, a label, a paragraph's last words)
    for (const r of body) { r.v = median(r.pts.map((q) => q[1])); r.lw = clamp((r.x1 - r.x0) / (0.6 * W), 0.1, 1) ** 2 / Math.max(1, r.pts.length / 40) * (r.weak ? (self.B2_WEAKW ?? 0.1) : 1); r.w = r.pts.map(() => 1); }
    for (let it = 0; it < 6; it++) {
      const A = Array.from({ length: nT }, () => new Array(nT).fill(0)), Bv = new Array(nT).fill(0);
      let wsum = 0;
      if (FAST) for (const r of body) r.pts.forEach(([x, y], i) => { const w = r.w[i] * r.lw; if (!w) return; wsum += w; basisF(x, r.v); const t = y - r.v;
        for (let p = 0; p < FN; p++) { const fa = FV[p]; if (!fa) continue; const a = FK[p], Aa = A[a]; Bv[a] += w * fa * t; for (let q = 0; q < FN; q++) Aa[FK[q]] += w * fa * FV[q]; } });
      else for (const r of body) r.pts.forEach(([x, y], i) => { const w = r.w[i] * r.lw; if (!w) return; wsum += w; const f = basis(x, r.v), t = y - r.v; for (let a = 0; a < nT; a++) { if (!f[a]) continue; Bv[a] += w * f[a] * t; for (let b2 = 0; b2 < nT; b2++) A[a][b2] += w * f[a] * f[b2]; } });
      // the bend changes smoothly along the line (second differences of the spline kept small), more so in how it
      // changes down the page; a little damping keeps an empty stretch calm
      const lam = (self.FB_LAM ?? 0.02) * wsum / nB;
      for (let j = 0; j <= NV; j++) for (let i = 1; i < nB - 1; i++) { const id = [2 * (i - 1) + j, 2 * i + j, 2 * (i + 1) + j], wv = [1, -2, 1], l2 = lam * (j ? 4 : 1);
        for (let a = 0; a < 3; a++) for (let b2 = 0; b2 < 3; b2++) A[id[a]][id[b2]] += l2 * wv[a] * wv[b2]; }
      for (let a = 0; a < nT; a++) A[a][a] += 1e-4 * wsum / nT;
      const c2 = solveN(A, Bv); if (!c2) return null; coef = c2; coefOK = coef.every((v) => Number.isFinite(v));
      for (const r of body) { r.v = median(r.pts.map(([x, y]) => y - g(x, r.v))); r.w = r.pts.map(([x, y]) => { const e = Math.abs(y - r.v - g(x, r.v)); return e < 0.3 * xh ? 1 : e > 1.2 * xh ? 0 : 0.3 * xh / e; }); }
      // a "line" that does not run along the others (a chart's curve, its labels, a line found twice) is left out
      if (it === 2) for (let i = body.length - 1; i >= 0; i--) { const r = body[i], e = median(r.pts.map(([x, y]) => Math.abs(y - r.v - g(x, r.v)))); if (e > 0.25 * xh && body.length > 6) body.splice(i, 1); }
    }
    // far above the first or below the last line (a figure over the text) the shape is carried on only 2 line spacings;
    // beside the lines (a figure wider than the text) it runs on straight, at the slope it has at their ends
    const vs = body.map((r) => r.v), v0 = Math.min(...vs), v1 = Math.max(...vs), sp0 = (v1 - v0) / Math.max(1, body.length - 1);
    const xa = percentile(xsAll, 0.5), xb = percentile(xsAll, 99.5), dx = (self.FB_DX ?? 0.06) * W;   // carried on at the slope over its last 6 % (the very end's slope is unsure)
    const gC = (x, v) => { const vv = clamp(v, v0 - 2 * sp0, v1 + 2 * sp0);
      if (x < xa) { const a = g(xa, vv); return a + (a - g(xa + dx, vv)) / dx * (xa - x); }
      if (x > xb) { const b = g(xb, vv); return b + (b - g(xb - dx, vv)) / dx * (x - xb); }
      return g(x, vv); };
    return { g, gC, v0, v1 };
  }
  /* 책: which way up the book was photographed - 0, 90, 180 or 270 degrees to turn the photo clockwise. Lines of text
     run across a page standing upright (a sideways photo shows them running down); upside down is told by three
     things that hold for Korean, English and most books set left to right: a paragraph's first line is indented a
     little at its left and its last line ends short at its right (upside down: the long gaps are on the left);
     full stops and commas sit low on a line; and Latin letters reach up (b d h k l t, capitals) more than down. */
  /* which way up the lines are: chunk by chunk along each line, how far its ink reaches above and below the line's own
     ink middle. Measured on these 19 book photos (Korean, some English): the right way up the reach upward and downward
     vary about alike (spread ratio 0.8-1.4) and the ink above and below balance (0.1-0.4); upside down the reach above
     varies far more (1.3-3.4) and the ink sits above (0.4-1.0). z > 0: upside down */
  function upsideScore(rows, ink, Wd, Hd, xh) {
    const cAt = (P, x) => { if (x <= P[0][0]) return P[0][1]; if (x >= P[P.length - 1][0]) return P[P.length - 1][1]; let i = 0; while (i < P.length - 2 && P[i + 1][0] < x) i++; return P[i][1] + (P[i + 1][1] - P[i][1]) * (x - P[i][0]) / ((P[i + 1][0] - P[i][0]) || 1); };
    const tops = [], bots = []; let up = 0, dn = 0; const step = Math.max(2, Math.round(0.5 * xh));
    for (const r of rows) { const P = r.pts; if (!P || P.length < 4) continue;
      for (let x = Math.round(P[0][0]); x + step < P[P.length - 1][0]; x += step) { const c = cAt(P, x + step / 2); let t = null, b = null;
        for (let xx = x; xx < x + step; xx++) for (let y = Math.round(c - 1.2 * xh); y <= c + 1.2 * xh; y++) { if (y < 0 || y >= Hd || !ink[y * Wd + xx]) continue; if (t == null || y < t) t = y; if (b == null || y > b) b = y; const dy = y - c; if (dy < -0.5 * xh) up++; else if (dy > 0.5 * xh) dn++; }
        if (t != null) { tops.push((t - c) / xh); bots.push((b - c) / xh); } } }
    if (tops.length < 40) return null;
    const mad = (v) => { const m = median(v); return median(v.map((q) => Math.abs(q - m))); };
    const ratio = mad(tops) / Math.max(1e-3, mad(bots)), upDn = (up - dn) / Math.max(1, up + dn);
    return { ratio: +ratio.toFixed(2), upDn: +upDn.toFixed(2), z: +((ratio - 1.3) / 0.3 + (upDn - 0.5) / 0.2).toFixed(2), n: tops.length };
  }
  D3.upsideScore = upsideScore;
  // features telling up from down on an upright-ish (lines across) page image: measured against each line's own ink
  D3.orientFeat = function (img) {
    const d = detect(img), Wd = img.cols, Hd = img.rows, xh = d.xh, gray = new CV.Mat(); CV.cvtColor(img, gray, CV.COLOR_RGB2GRAY); const ink = inkMask(gray, xh); gray.delete();
    const rows = d.tlines.filter((g) => g.p.length >= 6 && g.p[g.p.length - 1] - g.p[0] > 0.2 * Wd).map((g) => { const o = g.p.map((x, i) => [x, g.c[i]]); const r = { pts: o, x0: o[0][0], x1: o[o.length - 1][0] }; const rl = rawLine(r, ink, Wd, Hd, xh); r.raw = rl.pts; return r; });
    if (rows.length < 4) return null;
    const cAt = (r, x) => { const P = r.raw; if (x <= P[0][0]) return P[0][1]; if (x >= P[P.length - 1][0]) return P[P.length - 1][1]; let i = 0; while (i < P.length - 2 && P[i + 1][0] < x) i++; return P[i][1] + (P[i + 1][1] - P[i][1]) * (x - P[i][0]) / ((P[i + 1][0] - P[i][0]) || 1); };
    // tops and bottoms of the ink, chunk by chunk along each line, against the line's own middle
    const tops = [], bots = []; let up = 0, dn = 0;
    for (const r of rows) for (let x = Math.round(r.x0); x + 0.5 * xh < r.x1; x += Math.round(0.5 * xh)) { const c = cAt(r, x + 0.25 * xh); let t = null, b = null;
      for (let xx = x; xx < x + 0.5 * xh; xx++) for (let y = Math.round(c - 1.2 * xh); y <= c + 1.2 * xh; y++) { if (y < 0 || y >= Hd || !ink[y * Wd + xx]) continue; if (t == null || y < t) t = y; if (b == null || y > b) b = y; const dy = y - c; if (dy < -0.5 * xh) up++; else if (dy > 0.5 * xh) dn++; }
      if (t != null) { tops.push((t - c) / xh); bots.push((b - c) / xh); } }
    const mad = (v) => { const m = median(v); return median(v.map((q) => Math.abs(q - m))); };
    // small marks beside the line
    const cc = ccStats(u8Mat(ink, Wd, Hd)), S = cc.S; let lo = 0, hi = 0;
    for (let c = 1; c < cc.n; c++) { const w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (w > 0.35 * xh || h > 0.35 * xh || a < 3) continue;
      const cx = S[5 * c] + w / 2, cy = S[5 * c + 1] + h / 2; for (const r of rows) { if (cx < r.x0 - xh || cx > r.x1 + xh) continue; const dy = (cy - cAt(r, cx)) / xh; if (Math.abs(dy) > 0.9) continue; if (dy > 0.2) lo++; else if (dy < -0.2) hi++; break; } }
    del(cc.lab, cc.st);
    const mL = percentile(rows.map((r) => r.x0), 15), mR = percentile(rows.map((r) => r.x1), 85);
    return { n: rows.length, madTop: +mad(tops).toFixed(3), madBot: +mad(bots).toFixed(3), medTop: +median(tops).toFixed(2), medBot: +median(bots).toFixed(2), upDn: +((up - dn) / Math.max(1, up + dn)).toFixed(2), lo, hi,
      gR: rows.filter((r) => mR - r.x1 > 4 * xh).length, gL: rows.filter((r) => r.x0 - mL > 4 * xh).length };
  };
  /* which way the lines of text run on the page, cheaply (a small squared-up copy): lines across make the lightness
     swing from line to gap going down the page and hardly going across it. > 1: across (upright or upside down),
     < 1: down (the photo lies on its side) */
  D3.textAxis = function (srcCanvas, quad) { const rgba = imreadFit(srcCanvas), g0 = new CV.Mat(); CV.cvtColor(rgba, g0, CV.COLOR_RGBA2GRAY); rgba.delete(); return textAxisG(g0, quad); };
  D3.textAxisM = function (rgb, quad) { const g0 = new CV.Mat(); CV.cvtColor(rgb, g0, CV.COLOR_RGB2GRAY); return textAxisG(g0, quad); };   // (이미 읽은 사진에서)
  const textAxisG = function (g0, quad) {
    const T0 = performance.now(), [tl, tr, br, bl] = quad, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
    const sc = Math.min((self.AX_LONG || 1000) / Math.max(w0, h0), 1.3), LS = sc * Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);   // (실시간의 작은 화면은 크게 늘리지 않음)
    const sp0 = CV.matFromArray(4, 1, CV.CV_32FC2, quad.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]), Mp = CV.getPerspectiveTransform(sp0, dp);
    const g = new CV.Mat(); CV.warpPerspective(g0, g, Mp, new CV.Size(W, H), CV.INTER_AREA, CV.BORDER_REPLICATE, new CV.Scalar()); del(sp0, dp, Mp, g0);
    if (lightText(g)) CV.bitwise_not(g, g);
    const ink0 = inkMask(g, 12 * LS / 1000), ink = Uint8Array.from(ink0); g.delete();
    { // 길게 이어진 선(쌓인 쪽 끝 · 재봉선 · 표 · 그래프)은 글줄이 아님: 가로나 세로로 4% 넘게 이어진 것을 지움
      const R = (0.04 * Math.max(W, H)) | 0; for (let y = 0; y < H; y++) { const o = y * W; let a = -1; for (let x = 0; x <= W; x++) { if (x < W && ink0[o + x]) { if (a < 0) a = x; } else if (a >= 0) { if (x - a > R) ink.fill(0, o + a, o + x); a = -1; } } }
      const st = new Int32Array(W).fill(-1); for (let y = 0; y <= H; y++) { const o = y * W; for (let x = 0; x < W; x++) { if (y < H && ink0[o + x]) { if (st[x] < 0) st[x] = y; } else if (st[x] >= 0) { if (y - st[x] > R) for (let k = st[x]; k < y; k++) ink[k * W + x] = 0; st[x] = -1; } } } }
    // the ink counted along each row (column) of a strip: lines of text running across leave empty rows between them
    // (the count swings), while across the page every column of a strip of lines holds some ink
    const cv = (rowsDown) => { let s2 = 0, n = 0; const A = rowsDown ? H : W, B = rowsDown ? W : H, strips = 8;
      for (let k = 0; k < strips; k++) { const b0 = Math.round(B * (0.08 + 0.84 * k / strips)), b1 = Math.round(B * (0.08 + 0.84 * (k + 1) / strips)), pr = [];
        for (let a = Math.round(0.06 * A); a < 0.94 * A; a++) { let m = 0; for (let b = b0; b < b1; b++) if (rowsDown ? ink[a * W + b] : ink[b * W + a]) m++; pr.push(m); }
        const mean = pr.reduce((x, y) => x + y, 0) / pr.length; if (mean < 0.02 * (b1 - b0)) continue;
        const sd = Math.sqrt(pr.reduce((x, y) => x + (y - mean) ** 2, 0) / pr.length); s2 += sd / mean; n++; }
      return n ? s2 / n : 0; };
    const down = cv(true), acr = cv(false);
    D3.axisLog = { down: +down.toFixed(2), across: +acr.toFixed(2), ms: Math.round(performance.now() - T0) };
    return acr > 0 ? down / acr : 1;
  };
  D3.orient = function (srcCanvas, quad, sideOnly) {
    const T0 = performance.now(), rgbaS = CV.imread(srcCanvas), photoS = new CV.Mat(); CV.cvtColor(rgbaS, photoS, CV.COLOR_RGBA2RGB); rgbaS.delete();
    const [tl, tr, br, bl] = quad, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
    const sc = (self.OR_LONG || 1400) / Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const sp0 = CV.matFromArray(4, 1, CV.CV_32FC2, quad.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]), Mp = CV.getPerspectiveTransform(sp0, dp);
    const I0 = new CV.Mat(); CV.warpPerspective(photoS, I0, Mp, new CV.Size(W, H), CV.INTER_AREA, CV.BORDER_REPLICATE, new CV.Scalar()); del(sp0, dp, Mp, photoS);
    const look = (img) => { const d = detect(img), Wd = img.cols; return { d, lines: d.tlines.filter((g) => g.p.length >= 6 && g.p[g.p.length - 1] - g.p[0] > 0.2 * Wd) }; };
    let base = 0, img = I0, L = look(I0); const log = { across: L.lines.length };
    if (L.lines.length < (self.OR_MIN || 10)) { const I9 = new CV.Mat(); CV.rotate(I0, I9, CV.ROTATE_90_CLOCKWISE); const L9 = look(I9); log.down = L9.lines.length;
      if (L9.lines.length > Math.max(6, 1.5 * L.lines.length)) { base = 90; img = I9; L = L9; I0.delete(); } else I9.delete(); }
    if (sideOnly) { img.delete(); D3.orientLog = { ...log, base, ms: Math.round(performance.now() - T0) }; return { deg: base, sure: base === 90 }; }
    const Wd = img.cols, Hd = img.rows, xh = L.d.xh, gray = new CV.Mat(); CV.cvtColor(img, gray, CV.COLOR_RGB2GRAY); const ink = inkMask(gray, xh); gray.delete(); img.delete();
    const rows = L.lines.map((g) => ({ x0: g.p[0], x1: g.p[g.p.length - 1], at: (x) => { let i = 0; while (i < g.p.length - 2 && g.p[i + 1] < x) i++; return g.c[i] + (g.c[i + 1] - g.c[i]) * (x - g.p[i]) / ((g.p[i + 1] - g.p[i]) || 1); } }));
    if (rows.length < 5) { D3.orientLog = { ...log, why: "few lines", ms: Math.round(performance.now() - T0) }; return { deg: base, sure: false }; }
    // 1. paragraphs: long gaps at a line's right end (short last lines) against long gaps at its left
    const mL = percentile(rows.map((r) => r.x0), 15), mR = percentile(rows.map((r) => r.x1), 85);
    const gR = rows.filter((r) => mR - r.x1 > 4 * xh).length, gL = rows.filter((r) => r.x0 - mL > 4 * xh).length, para = (gR - gL) / Math.max(3, gR + gL);
    // 2. small marks (full stops, commas) beside the line: below its middle or above
    const cc = ccStats(u8Mat(ink, Wd, Hd)), S = cc.S; let lo = 0, hi = 0;
    for (let c = 1; c < cc.n; c++) { const w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (w > 0.35 * xh || h > 0.35 * xh || a < 3 || a < 0.4 * w * h) continue;
      const cx = S[5 * c] + w / 2, cy = S[5 * c + 1] + h / 2; for (const r of rows) { if (cx < r.x0 - xh || cx > r.x1 + xh) continue; const dy = (cy - r.at(cx)) / xh; if (Math.abs(dy) > 0.8) continue; if (dy > 0.2) lo++; else if (dy < -0.2) hi++; break; } }
    del(cc.lab, cc.st); const punct = (lo - hi) / Math.max(10, lo + hi);
    // 3. ink reaching above the letters' middle band against below it
    let up = 0, dn = 0; for (const r of rows) for (let x = Math.round(r.x0); x < r.x1; x += 2) { const c = r.at(x);
      for (let y = Math.round(c - 1.1 * xh); y < c - 0.55 * xh; y++) if (y >= 0 && ink[y * Wd + x]) up++;
      for (let y = Math.round(c + 0.55 * xh); y < c + 1.1 * xh; y++) if (y < Hd && ink[y * Wd + x]) dn++; }
    const asc = (up - dn) / Math.max(1, up + dn);
    const score = para + punct + (Math.abs(asc) > 0.15 ? asc : 0);
    D3.orientLog = { ...log, base, para: +para.toFixed(2), gR, gL, punct: +punct.toFixed(2), lo, hi, asc: +asc.toFixed(2), score: +score.toFixed(2), ms: Math.round(performance.now() - T0) };
    return { deg: (base + (score < -0.35 ? 180 : 0)) % 360, sure: Math.abs(score) > 0.35 };
  };
  // hint: the facing page's text was found (its x-height and line spacing): this page is looked at again with looser
  // tests - the same book sets both pages alike, so a text block of that size is taken, anything else is not
  D3.findBlock2d = function (srcCanvas, quad, again, hint) {
    const t00 = performance.now(); if (!again) self.B2_EXL = self.B2_EXR = undefined;
    const rgbaS = CV.imread(srcCanvas), photoS = new CV.Mat(); CV.cvtColor(rgbaS, photoS, CV.COLOR_RGBA2RGB); rgbaS.delete();
    const PW = photoS.cols, PH = photoS.rows, [tl, tr, br, bl] = quad, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
    { const a = typeof metricAspect === "function" ? metricAspect(quad, PW, PH, ST.f35) : null, n = w0 / h0; if (a && a / n > 0.85 && a / n < 1.18) { const s2 = Math.sqrt(w0 * h0); w0 = s2 * Math.sqrt(a); h0 = s2 / Math.sqrt(a); } }
    const sc = (self.FB_LONG || 1600) / Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const sp0 = CV.matFromArray(4, 1, CV.CV_32FC2, quad.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
    const Mp = CV.getPerspectiveTransform(sp0, dp), Mi = CV.getPerspectiveTransform(dp, sp0), Hi = Array.from(Mi.data64F);
    const I1 = new CV.Mat(); CV.warpPerspective(photoS, I1, Mp, new CV.Size(W, H), CV.INTER_AREA, CV.BORDER_REPLICATE, new CV.Scalar()); del(sp0, dp, Mp, Mi, photoS);
    const toPh = (x, y) => { const z = Hi[6] * x + Hi[7] * y + Hi[8]; return [(Hi[0] * x + Hi[1] * y + Hi[2]) / z, (Hi[3] * x + Hi[4] * y + Hi[5]) / z]; };
    let inv = false; if (!self.B2_NOINV) { const g0 = new CV.Mat(); CV.cvtColor(I1, g0, CV.COLOR_RGB2GRAY); const G0 = g0.data, sm = []; for (let i = 0; i < G0.length; i += 97) sm.push(G0[i]); g0.delete(); if (median(sm) < 110) { CV.bitwise_not(I1, I1); inv = true; } }   /* (어두운 바탕에 밝은 글씨) */
    const tA = performance.now(), d = detectBow(I1), xh = d.xh, tB = performance.now();
    // the ink as blobs (letters run together): figures, a few words, a page with no running text. Blobs touching the
    // page's border are the page's edge, the desk, the stack of pages or a hand - not print
    let dbgImg = null; if (self.FB_DBG_ON) { const c = document.createElement("canvas"), rg = new CV.Mat(); CV.cvtColor(I1, rg, CV.COLOR_RGB2RGBA); CV.imshow(c, rg); rg.delete(); dbgImg = c.toDataURL("image/jpeg", 0.85); }
    const gray = new CV.Mat(); CV.cvtColor(I1, gray, CV.COLOR_RGB2GRAY); const wkF = self.B2_NOFOLLOW ? null : { t: self.B2_WEAK ?? 0.9 }, inkA = inkMask(gray, xh, wkF), weakA = wkF && wkF.a, grayA = gray.data.slice(); gray.delete(); I1.delete();
    const blobs = []; {
      const dl = dilateR(inkA, W, H, Math.max(3, Math.round(0.9 * xh)) | 1, Math.max(3, Math.round(0.5 * xh)) | 1), m = u8Mat(dl, W, H), cc = ccStats(m); m.delete();
      const S = cc.S, bd = 0.02 * Math.max(W, H), bdy = 0.035 * Math.max(W, H);   // top / bottom: as for lines - the paper's own edge, the desk peeping in where the page curls
      for (let c = 1; c < cc.n; c++) { const x = S[5 * c], y = S[5 * c + 1], w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4];
        if (a < 0.3 * xh * xh) continue;
        // near the page's border, or small: kept aside - only taken as a page number its partner page shows
        if (x <= bd || y <= bdy || x + w >= W - bd || y + h >= H - bdy || a < 1.0 * xh * xh) {
          const e2 = 0.004 * Math.max(W, H); if (x > e2 && y > e2 && x + w < W - e2 && y + h < H - e2 && h <= 2.5 * xh && w <= 0.3 * W) blobs.push({ x0: x, y0: y, x1: x + w, y1: y + h, a, c, edge: true }); continue; }
        if (w > 0.9 * W || h > 0.9 * H || (h > 0.25 * H && w < 0.04 * W)) continue;          // the stack of pages, the gutter's fold: tall thin lines
        blobs.push({ x0: x, y0: y, x1: x + w, y1: y + h, a, c }); }
      // each blob's own top and bottom outline, column by column (a sloping line's box is far taller than the line)
      const idx = new Int32Array(cc.n).fill(-1); blobs.forEach((b, i) => { idx[b.c] = i; b.tp = new Float32Array(Math.ceil(b.x1 / 8) - Math.floor(b.x0 / 8) + 1).fill(Infinity); b.bt = new Float32Array(b.tp.length).fill(-Infinity); });
      for (const b of blobs) { b.gs = 0; b.gn = 0; }
      const L = cc.lab.data32S; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = idx[L[y * W + x]]; if (j < 0) continue; if (inkA[y * W + x]) { blobs[j].gs += grayA[y * W + x]; blobs[j].gn++; } const b = blobs[j], k = (x >> 3) - (b.x0 >> 3); if (y < b.tp[k]) b.tp[k] = y; if (y > b.bt[k]) b.bt[k] = y; }
      for (const b of blobs) { b.prof = []; for (let k = 0; k < b.tp.length; k++) if (isFinite(b.tp[k])) b.prof.push([((b.x0 >> 3) + k) * 8 + 4, b.tp[k], b.bt[k]]); delete b.tp; delete b.bt; }
      del(cc.lab, cc.st);
    }
    const blobsAll = blobs.slice(); for (let i = blobs.length - 1; i >= 0; i--) if (blobs[i].edge) blobs.splice(i, 1);
    const RH0 = (d.rulesH || []).map((g) => { const o = (g.p || []).map((x, i) => [x, g.c[i]]).filter((q) => isFinite(q[0]) && isFinite(q[1])); return o.length < 6 ? null : { x0: Math.min(...o.map((q) => q[0])), x1: Math.max(...o.map((q) => q[0])), y: median(o.map((q) => q[1])) }; }).filter(Boolean);
    /* (CS) 그림 테두리 상자: 큰 잉크 덩어리(높이 6글자·폭 35% 넘게)이면서 안에 그 폭의 60% 넘는 인쇄 가로선(테두리·칸막이)이 있는 것. 그 안의 줄 절반 이상이 온 폭 줄이면(테두리 친 글 상자·뭉친 문단) 그림으로 안 봄(figWeak) */
    const FIGS = blobs.filter((b) => b.y1 - b.y0 >= 6 * xh && b.x1 - b.x0 >= 0.35 * W && (self.B2_FIGANY || RH0.some((r) => Math.min(r.x1, b.x1) - Math.max(r.x0, b.x0) >= 0.6 * (b.x1 - b.x0) && r.y > b.y0 - 1.5 * xh && r.y < b.y1 + 1.5 * xh))).map((b) => [b.x0, b.y0, b.x1, b.y1]);
    const P = (pts) => pts.map(([x, y]) => toPh(x, y).map((v) => +v.toFixed(1)));
    const inkBox = (why) => {                // no running text: the box round the page's ink (none: a blank page)
      const ink = blobs.reduce((s2, b) => s2 + b.a, 0);
      if ((!blobs.length || ink < 3 * xh * xh) && !self.B2_BLANKOLD) {   /* (쪽 번호 하나·글 한 줄이라도 있으면 빈 쪽이 아님 - 가장자리에 따로 둔 덩이까지) */
        const mk = blobsAll.filter((b) => b.a >= 0.6 * xh * xh && b.y1 - b.y0 >= 0.5 * xh && b.y1 - b.y0 <= 2.5 * xh && b.x1 - b.x0 <= 0.5 * W);
        if (mk.length) { const pad = 0.6 * xh, x0 = Math.max(1, Math.min(...mk.map((b) => b.x0)) - pad), x1 = Math.min(W - 2, Math.max(...mk.map((b) => b.x1)) + pad), y0 = Math.max(1, Math.min(...mk.map((b) => b.y0)) - pad), y1 = Math.min(H - 2, Math.max(...mk.map((b) => b.y1)) + pad);
          return { q: P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), bow: null, kind: "ink", mag: [], why: "few marks " + mk.length + (why ? " / " + why : "") }; } }
      if (!blobs.length || ink < 3 * xh * xh) {  // nothing printed - or a page in colour / a picture (no dark ink on light paper): the whole page
        let n = 0, m1 = 0, m2 = 0; for (let y = Math.round(0.1 * H); y < 0.9 * H; y += 7) for (let x = Math.round(0.1 * W); x < 0.9 * W; x += 7) { const v = grayA[y * W + x]; n++; m1 += v; m2 += v * v; }
        const sd = Math.sqrt(Math.max(0, m2 / n - (m1 / n) ** 2)), mean = m1 / n;
        return sd < 14 && mean > 120 ? { why: "blank" + (why ? " / " + why : "") } : { q: quad.map((p) => p.slice()), bow: null, kind: "page", mag: [], why: `picture (sd ${sd.toFixed(0)}, mean ${mean.toFixed(0)})` };
      }
      const pad = 0.6 * xh, x0 = Math.max(1, Math.min(...blobs.map((b) => b.x0)) - pad), x1 = Math.min(W - 2, Math.max(...blobs.map((b) => b.x1)) + pad), y0 = Math.max(1, Math.min(...blobs.map((b) => b.y0)) - pad), y1 = Math.min(H - 2, Math.max(...blobs.map((b) => b.y1)) + pad);
      return { q: P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]), bow: null, kind: "ink", mag: [], why };
    };
    const segs = d.tlines.filter((g) => g.p.length >= 6).map((g) => { const o = g.p.map((x, i) => [x, g.c[i]]).sort((a, b) => a[0] - b[0]); return { pts: o, x0: o[0][0], x1: o[o.length - 1][0], ym: median(o.map((q) => q[1])) }; }).sort((a, b) => a.ym - b.ym);
    const rows = [];
    const joins = (r, sg) => { const L2 = sg.x0 >= r.x1 - 0.5 * xh ? [r.pts[r.pts.length - 1], sg.pts[0]] : sg.x1 <= r.x0 + 0.5 * xh ? [sg.pts[sg.pts.length - 1], r.pts[0]] : null; return L2 && L2[1][0] - L2[0][0] < 4 * xh && Math.abs(L2[1][1] - L2[0][1]) < 0.4 * xh; };
    for (const sg of segs) { const r0 = rows.find((r) => Math.abs(r.ym - sg.ym) < 1.2 * xh && joins(r, sg)); if (r0) { r0.pts = r0.pts.concat(sg.pts).sort((a, b) => a[0] - b[0]); r0.x0 = Math.min(r0.x0, sg.x0); r0.x1 = Math.max(r0.x1, sg.x1); r0.ym = median(r0.pts.map((q) => q[1])); } else rows.push({ ...sg }); }
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].ym < 0.035 * H || rows[i].ym > 0.965 * H) rows.splice(i, 1);   // the page's own edge is no line
    const long = rows.filter((r) => r.x1 - r.x0 >= 0.15 * W);
    if (long.length < (hint ? 3 : 5)) return inkBox("few lines " + long.length);
    const mode = (vals) => { const bw = 0.006 * W, h2 = new Map(); for (const v of vals) { const k = Math.round(v / bw); h2.set(k, (h2.get(k) || 0) + 1); }
      let bk = 0, bn = -1; for (const [k, n] of h2) { const nn = n + 0.5 * ((h2.get(k - 1) || 0) + (h2.get(k + 1) || 0)); if (nn > bn) { bn = nn; bk = k; } }
      const near = vals.filter((v) => Math.abs(v - bk * bw) <= 0.015 * W); return [median(near), near.length / vals.length]; };
    // the sides: lines start (end) on a straight line - slanted when the page is, not only upright
    const onLine = (pts, outer) => { const tol = Math.max(1.0 * xh, 0.01 * W), ym = median(pts.map((q) => q[0])), cands = [];   // outer: -1 the left side, 1 the right
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const [ya, xa] = pts[i], [yb, xb] = pts[j]; if (Math.abs(yb - ya) < 0.1 * H) continue; const b = (xb - xa) / (yb - ya); if (Math.abs(b) > 0.15) continue; const a = xa - b * ya;
        cands.push({ n: pts.filter(([y, x]) => Math.abs(x - (a + b * y)) < tol).length, x: a + b * ym }); }
      if (!cands.length) return [median(pts.map((q) => q[1])), 0];
      // the side is the outermost line most lines reach (a paragraph's short last lines line up too, further in)
      const nb = Math.max(...cands.map((c) => c.n)), ok = cands.filter((c) => c.n >= 0.6 * nb).sort((p2, q2) => outer * (q2.x - p2.x) || q2.n - p2.n)[0];
      return [ok.x, nb / pts.length]; };
    let [Lx, fl] = onLine(long.map((r) => [r.ym, r.x0]), -1), [Rx, fr] = onLine(long.map((r) => [r.ym, r.x1]), 1);
    { const [a, b] = mode(long.map((r) => r.x0)), [c, e] = mode(long.map((r) => r.x1)); if (b > fl) { Lx = a; fl = b; } if (e > fr) { Rx = c; fr = e; } }
    if (hint ? Math.max(fl, fr) < 0.25 || Math.min(fl, fr) < 0.12 || Rx - Lx < 0.3 * W : Math.max(fl, fr) < 0.35 || Math.min(fl, fr) < 0.2 || Rx - Lx < 0.4 * W) return inkBox(`not a text block (${fl.toFixed(2)}, ${fr.toFixed(2)}, w ${((Rx - Lx) / W).toFixed(2)})`);
    let joinN = 0, hxs = [];
    if (!self.B2_NOFOLLOW) { for (const r of rows) { const m = rowLetterH(r, inkA, W, H, xh); r.hx = m.h; r.dy = m.dy; r.hraw = m.raw; const add = [];
        const a = followEnd(r, -1, inkA, weakA, W, H, r.hx, Math.max(4 * r.hx, r.x0 - (Lx - 0.06 * W)), add), b = followEnd(r, 1, inkA, weakA, W, H, r.hx, Math.max(4 * r.hx, Rx + 0.06 * W - r.x1), add);
        r.tx0 = Math.min(r.x0, a.x); r.tx1 = Math.max(r.x1, b.x); r.ey0 = a.y; r.ey1 = b.y; r.add = add; r.raw0 = r.x0; r.raw1 = r.x1; }
      joinN = joinRowPieces(rows);
      for (const r of rows) { if (r.add.length) r.pts = r.pts.concat(r.add).sort((p2, q2) => p2[0] - q2[0]); r.x0 = Math.min(r.x0, r.tx0); r.x1 = Math.max(r.x1, r.tx1); }
      const lg2 = rows.filter((r) => r.x1 - r.x0 >= 0.15 * W);
      if (lg2.length >= (hint ? 3 : 5)) { let [L2, f2] = onLine(lg2.map((r) => [r.ym, r.x0]), -1), [R2, g2] = onLine(lg2.map((r) => [r.ym, r.x1]), 1);
        { const [a, b] = mode(lg2.map((r) => r.x0)), [c, e] = mode(lg2.map((r) => r.x1)); if (b > f2) { L2 = a; f2 = b; } if (e > g2) { R2 = c; g2 = e; } }
        if (!(hint ? Math.max(f2, g2) < 0.25 || Math.min(f2, g2) < 0.12 || R2 - L2 < 0.3 * W : Math.max(f2, g2) < 0.35 || Math.min(f2, g2) < 0.2 || R2 - L2 < 0.4 * W)) { Lx = L2; Rx = R2; fl = f2; fr = g2; } } }
    if (!self.B2_NOCLIPROW && !self.B2_NOFOLLOW && Lx > 1.5 * xh && Rx < W - 1 - 1.5 * xh) for (const r of rows) { if (r.raw0 == null) continue;
      if (r.x0 < Lx - 0.03 * W && r.x0 <= xh && r.raw0 >= Lx - 0.03 * W && r.x1 - r.raw0 >= 0.15 * W) { r.pts = r.pts.filter((q) => q[0] >= Lx - 0.5 * xh); r.x0 = r.tx0 = Math.min(r.raw0, Lx); r.clipEnd = 1; }
      if (r.x1 > Rx + 0.03 * W && r.x1 >= W - 1 - xh && r.raw1 <= Rx + 0.03 * W && r.raw1 - r.x0 >= 0.15 * W) { r.pts = r.pts.filter((q) => q[0] <= Rx + 0.5 * xh); r.x1 = r.tx1 = Math.max(r.raw1, Rx); r.clipEnd = 1; } }
    const body = rows.filter((r) => r.x0 >= Lx - 0.03 * W && r.x1 <= Rx + 0.03 * W && r.x1 - r.x0 >= 0.05 * W).sort((a, b) => a.ym - b.ym);
    if (self.FB_ROWS) self.FB_ROWS.push({ W, H, xh, Lx: Math.round(Lx), Rx: Math.round(Rx), rows: rows.map((r) => [Math.round(r.ym), Math.round(r.x0), Math.round(r.x1)]), segs: d.tlines.length });
    if (body.length < 4) return inkBox("few body lines");
    // the sides: the straight line through most line starts / ends (as the magnet finds a text's edge), then moved
    // out past the lines that stick out of it (a letter squeezed into the gutter, a hanging mark)
    const side = (pts, fb) => { let best = null;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { const [ya, xa] = pts[i], [yb, xb] = pts[j]; if (Math.abs(yb - ya) < 0.15 * H) continue; const b = (xb - xa) / (yb - ya), a = xa - b * ya; if (Math.abs(b) > 0.06) continue;   // a page's side stands upright on the squared page
        const inl = pts.filter(([y, x]) => Math.abs(x - (a + b * y)) < 0.4 * xh); if (!best || inl.length > best.inl.length) best = { inl }; }
      if (!best || best.inl.length < 3) return [fb, 0];
      const n = best.inl.length, my = best.inl.reduce((s2, q) => s2 + q[0], 0) / n, mx = best.inl.reduce((s2, q) => s2 + q[1], 0) / n; let sxy = 0, syy = 0; for (const [y, x] of best.inl) { sxy += (y - my) * (x - mx); syy += (y - my) ** 2; }
      const b = clamp(syy ? sxy / syy : 0, -0.06, 0.06); return [mx - b * my, b]; };
    const nearS = (pts, fb) => { if (self.B2_NOREF) return pts; const p2 = pts.filter((q) => Math.abs(q[1] - fb) < 0.06 * W); return p2.length >= 3 ? p2 : pts; };
    let sl = side(nearS(body.map((r) => [r.ym, r.x0]), Lx), Lx), sr = side(nearS(body.map((r) => [r.ym, r.x1]), Rx), Rx);
    // each line's true ends: its ink followed on past the ends the line finder gave (it stops a letter short at times)
    const inkAt = (x, yc) => { x = Math.round(x); if (x < 0 || x >= W) return -1; let n = 0, m = 0; for (let y = Math.max(0, Math.round(yc - 0.45 * xh)); y <= Math.min(H - 1, Math.round(yc + 0.45 * xh)); y++) { m++; if (inkA[y * W + x]) n++; } return n / (m || 1); };
    // followed along its own ink (the band moves with the letters: near the gutter a line bends down or up), the line's
    // height recorded as it goes - the line finder stops short there, and the curl is strongest there
    const ext = (r, dir) => { const e = dir < 0 ? r.pts[0] : r.pts[r.pts.length - 1], x0 = dir < 0 ? r.x0 : r.x1; let last = x0, gap = 0, solid = 0, yc0 = e[1], sx = 0, sy = 0, sn = 0; const add = [];
      for (let k = 1; k <= 4 * xh; k++) { const x = Math.round(x0 + dir * k); if (x < 0 || x >= W) break; let n = 0, m = 0, ys = 0;
        for (let y = Math.max(0, Math.round(yc0 - 0.55 * xh)); y <= Math.min(H - 1, Math.round(yc0 + 0.55 * xh)); y++) { m++; if (inkA[y * W + x]) { n++; ys += y; } }
        if (n > 0.85 * m) { if (++solid > 0.3 * xh) break; continue; } else solid = 0;   // a solid band: the gutter's shadow, the page's edge
        if (n) { last = x; gap = 0; sx += x; sy += ys / n; sn++; if (sn >= Math.max(3, 0.5 * xh)) { const py = sy / sn; add.push([sx / sn, py]); yc0 = 0.5 * yc0 + 0.5 * py; sx = sy = sn = 0; } }
        else if (++gap > 0.9 * xh) break; }
      r.add = (r.add || []).concat(add); return last; };
    if (self.B2_NOFOLLOW) for (const r of body) { r.tx0 = ext(r, -1); r.tx1 = ext(r, 1); if (r.add.length) r.pts = r.pts.concat(r.add).sort((p2, q2) => p2[0] - q2[0]); }
    else hxs = body.map((r) => r.hx);
    for (const r of body) { const big = r.hx > xh, rl = rawLine(big ? { ...r, pts: r.pts.map((q) => [q[0], q[1] + (r.dy || 0)]) } : r, inkA, W, H, big ? r.hx : xh); r.pts = rl.pts; r.tx0 = Math.min(r.tx0, rl.tx0); r.tx1 = Math.max(r.tx1, rl.tx1); }
    // the text runs into the page's side (the gutter was put a little into the text): looked at again with the page
    // widened on that side
    if (!again) { const eL = percentile(body.map((r) => r.tx0), 10) < 1.5 * xh ? 0.06 : 0, eR = percentile(body.map((r) => r.tx1), 90) > W - 1 - 1.5 * xh ? 0.06 : 0;
      const eT = body[0].ym < 2.5 * xh ? 0.04 : 0, eB = body[body.length - 1].ym > H - 1 - 2.5 * xh ? 0.04 : 0;
      if (eL || eR || eT || eB) { const f2 = D3.findBlock2d(srcCanvas, D3.blockRegion(quad, eL, eR, eT, eB).quad, true); if (f2.q) { f2.widened = [eL, eR, eT, eB]; return f2; } } }
    // the sides as a hand sets them with the magnet: the straight line through as many line starts (ends) as can be,
    // that no line starts outside of. A list's bullets, numbered items, indented first lines and short last lines all
    // stand inside it and neither tilt it nor pull it in; a lone stray end may lie outside
    // a running head or a footer line ("5장 ... 131") set apart above or below the body does not set the sides: the
    // body does, and the box is then widened to take it in (the side moved out, not tilted)
    const apart = new Set(); { const bs = body.slice().sort((a, b) => a.ym - b.ym), gaps = bs.slice(1).map((r, i) => r.ym - bs[i].ym), md = median(gaps) || 2 * xh;
      for (let i = 0; i < Math.min(2, bs.length - 4) && gaps[i] > 1.8 * md; i++) apart.add(bs[i]);
      for (let i = bs.length - 1, k = 0; k < Math.min(2, bs.length - 4) && gaps[i - 1] > 1.8 * md; i--, k++) apart.add(bs[i]); }
    { const lg = body.filter((r) => r.tx1 - r.tx0 > 0.15 * W && !apart.has(r)), allow = Math.max(1, Math.round(0.05 * lg.length));
      const xs = self.B2_NOFOLLOW ? xh : Math.max(xh, median(lg.map((r) => r.hx || xh)) || xh);
      /* (참고선) 글 폭의 반을 넘는 가로선(표·상자의 선)의 두 끝, 긴 세로선의 기울기 */
      const refs = [], slopes = [0];
      if (!self.B2_NOREF) { for (const g of d.rulesH || []) { if (!g.p || g.p.length < 6) continue; const o = g.p.map((x, i) => [x, g.c[i]]).filter((q) => isFinite(q[0]) && isFinite(q[1])).sort((a, b) => a[0] - b[0]); if (o.length < 6) continue;
          const x0 = o[0][0], x1 = o[o.length - 1][0], ym = median(o.map((q) => q[1])); if (x1 - x0 < 0.5 * (Rx - Lx) || ym < 0.035 * H || ym > 0.965 * H) continue; refs.push({ ym, tx0: x0, tx1: x1 }); }
        for (const g of d.rulesV || []) { if (!g.p || g.p.length < 6) continue; const o = g.p.map((y, i) => [y, g.c[i]]).filter((q) => isFinite(q[0]) && isFinite(q[1])).sort((a, b) => a[0] - b[0]); if (o.length < 6 || o[o.length - 1][0] - o[0][0] < 0.12 * H) continue;
          const my = o.reduce((s2, q) => s2 + q[0], 0) / o.length, mx = o.reduce((s2, q) => s2 + q[1], 0) / o.length; let sxy = 0, syy = 0; for (const [y, x] of o) { sxy += (y - my) * (x - mx); syy += (y - my) ** 2; }
          const b = syy ? sxy / syy : 0; if (mx > Lx - 0.06 * W && mx < Rx + 0.06 * W && Math.abs(b) <= 0.1) slopes.push([b, mx, o[o.length - 1][0] - o[0][0]]); } }
      const refLog = { refs: refs.length, slopes: slopes.length - 1, used: [0, 0] };
      const supportLine = (key, dir) => { let best = null;     // dir -1: the left side (starts at or right of it), 1: the right side
        const tryLine = (a0, sl2, kind) => { let out = 0, on = 0, onR = 0; for (const r of lg) { const d = dir * (r[key] - a0 - sl2 * r.ym); if (d > 0.6 * xs) out++; else if (d > -0.8 * xs) on++; }
          if (out > allow || !on) return; for (const r of refs) if (Math.abs(r[key] - a0 - sl2 * r.ym) < 0.8 * xs) onR++;
          if (!best || on + onR > best.on) best = { on: on + onR, onT: on, onR, kind, c: [a0, sl2] }; };
        /* (선의 기울기는 글줄 끝 두 개로만 정함 - 가로선 끝은 그 선에 놓이면 힘만 보탬: 본문보다 좁은 도표 상자의 모서리와 글줄 끝을 이으면 옆선이 기욺) */
        const all = lg;
        /* (세로선과 나란히) 그 옆선 쪽 절반에 있는 긴 세로선(도표·표 상자의 옆 변, 쪽 높이의 15 % 이상)의 기울기가 기준: 글줄 끝 두 개가 정한
           기울기가 그것과 0.012 넘게 다르면 - 도표 안의 범례·눈금 글 끝과 본문 줄 끝을 이은 선 - 세로선과 나란한 선을 먼저 씀
           (그 선에 놓이는 끝이 기울기 제한 없이 찾은 선의 6할은 될 때; 글줄이 훨씬 많이 다른 기울기를 가리키면 글줄을 따름) */
        const mid = (Lx + Rx) / 2, sv0 = slopes.slice(1).filter((q) => q[2] >= 0.15 * H), svS = sv0.filter((q) => (dir < 0 ? q[1] < mid : q[1] > mid)), refS = self.B2_NOREF || self.B2_NOVREF || !svS.length ? null : median(svS.map((q) => q[0]));
        let bestP = null;
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j]; if (Math.abs(b.ym - a.ym) < 0.25 * H) continue;
          const sl2 = (b[key] - a[key]) / (b.ym - a.ym); if (Math.abs(sl2) > 0.1) continue; tryLine(a[key] - sl2 * a.ym, sl2, 0);
          if (refS != null && Math.abs(sl2 - refS) <= 0.012) { const keep = best; best = bestP; tryLine(a[key] - sl2 * a.ym, sl2, 0); bestP = best; best = keep; } }
        if (refS != null) { const keep = best; best = bestP; for (const a of lg) tryLine(a[key] - refS * a.ym, refS, 2); bestP = best; best = keep;
          if (bestP && bestP.on >= 3 && (!best || bestP.on >= 0.6 * best.on) && !(best && Math.abs(best.c[1] - refS) <= 0.012)) { refLog.used[dir < 0 ? 0 : 1] = -3; refLog.vref = (refLog.vref || []).concat([[dir, +refS.toFixed(4), best ? +best.c[1].toFixed(4) : null, bestP.on, best ? best.on : 0]]); return bestP.c; } }
        if (best && best.on >= 3) { if (best.onR) refLog.used[dir < 0 ? 0 : 1] = best.onR; return best.c; }
        if (self.B2_NOREF) return null;
        /* (글줄이 한데 몰려 두 끝으로 기울기를 못 정함) 세로선의 기울기 - 없으면 똑바로 - 로 글줄 끝을 지나는 선 */
        best = null; const sv = slopes.slice(1).map((q) => q[0]), smed = refS != null ? [refS] : sv.length ? [median(sv)] : [0]; for (const sl2 of smed) for (const a of lg) tryLine(a[key] - sl2 * a.ym, sl2, sv.length ? 2 : 1);
        if (best && best.onT >= Math.min(3, lg.length) && best.on >= 3) { refLog.used[dir < 0 ? 0 : 1] = -best.kind; return best.c; }
        return null; };
      /* (v2.7.33 바깥 무리 먼저) 옆선의 자리는 가장 바깥 줄 무리가 정함. 들여 쓴 인용·목록·문단 첫 줄은 안쪽이라 붙지 않아 선을 기울이지 못함.
         그림 가장자리(1.5글자 안)에 닿은 줄 끝은 진짜 끝이 아님(접힌 곳 그늘·옆 쪽 글) - 빼고 봄. 예전: self.B2_SIDE_OLD
         긴 무리(높이 1/4 넘게): 두 줄 끝을 잇는 선 가운데 밖으로 나가는 줄 ≤ allow, 0.35글자 안에 딱 붙는 줄 3줄 이상 - 가장 많은 것(같으면 덜 기운 것), 붙은 줄로 다시 맞춤
         짧은 무리(1/4 이하): 기울기를 빌려 옴 - ① 그 옆 쪽 절반의 긴 세로선(도표·표) ② 반대쪽 옆선(긴 무리로 정해졌을 때) ③ 안쪽 글줄 무리(1/4 넘게) ④ 똑바로;
         그 기울기로 가장 바깥 줄 끝(allow 줄은 넘어도 됨)을 지나는 선, 딱 붙는 줄 2줄 이상일 때. 바깥 무리가 없으면 예전 길 */
      let nl = null, nr = null; const bdE = 1.5 * xs, isEdge = (r, key) => (key === "tx0" ? r[key] <= bdE : r[key] >= W - 1 - bdE);
      const lsq = (T, key, sl0) => { const n = T.length, my = T.reduce((s2, r) => s2 + r.ym, 0) / n, mx = T.reduce((s2, r) => s2 + r[key], 0) / n; let sxy = 0, syy = 0; for (const r of T) { sxy += (r.ym - my) * (r[key] - mx); syy += (r.ym - my) ** 2; } const bb = syy ? clamp(sxy / syy, -0.1, 0.1) : sl0; return [mx - bb * my, bb]; };
      const groupOf = (key, dir, outer) => { const L = lg.filter((r) => !isEdge(r, key)); let ob = null;
        for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; if (Math.abs(b.ym - a.ym) < 0.25 * H) continue;
          const sl2 = (b[key] - a[key]) / (b.ym - a.ym); if (Math.abs(sl2) > 0.1) continue; const a0 = a[key] - sl2 * a.ym; let out = 0; const T = [];
          for (const r of L) { const dd = dir * (r[key] - a0 - sl2 * r.ym); if (dd > 0.6 * xs) out++; else if (Math.abs(dd) <= 0.35 * xs) T.push(r); }
          if ((outer && out > allow) || T.length < 3) continue; const ys = T.map((r) => r.ym); if (Math.max(...ys) - Math.min(...ys) < 0.25 * H) continue;
          if (!ob || T.length > ob.T.length || (T.length === ob.T.length && Math.abs(sl2) < Math.abs(ob.sl))) ob = { T, sl: sl2 }; }
        return ob ? lsq(ob.T, key, ob.sl) : null; };
      const shortOf = (key, dir, other) => { const L = lg.filter((r) => !isEdge(r, key)); if (L.length < 2) return null;
        const mid = (Lx + Rx) / 2, sv = slopes.slice(1).filter((q) => q[2] >= 0.15 * H && (dir < 0 ? q[1] < mid : q[1] > mid)), inner = groupOf(key, dir, false);
        const src = [[sv.length ? median(sv.map((q) => q[0])) : null, 1], [other ? other[1] : null, 2], [inner ? inner[1] : null, 3], [0, 4]].filter((q) => q[0] != null);
        for (const [b, k] of src) { const v = L.map((r) => r[key] - b * r.ym).sort((p2, q2) => dir < 0 ? p2 - q2 : q2 - p2), a0 = v[Math.min(v.length - 1, allow)];
          const T = L.filter((r) => Math.abs(r[key] - a0 - b * r.ym) <= 0.35 * xs); if (T.length >= 2) { refLog.short = (refLog.short || []).concat([[dir, k, T.length, +b.toFixed(4)]]); return [a0, b]; } }
        return null; };
      if (!self.B2_SIDE_OLD) { const gl = groupOf("tx0", -1, true), gr = groupOf("tx1", 1, true); nl = gl || shortOf("tx0", -1, gr); nr = gr || shortOf("tx1", 1, gl);
        refLog.outer = [gl ? 1 : nl ? 2 : 0, gr ? 1 : nr ? 2 : 0];
        if (nl && lg.some((r) => isEdge(r, "tx0"))) self.B2_EXL = bdE; if (nr && lg.some((r) => isEdge(r, "tx1"))) self.B2_EXR = W - 1 - bdE; }
      if (!nl) nl = supportLine("tx0", -1); if (!nr) nr = supportLine("tx1", 1); if (nl) sl = nl; if (nr) sr = nr;
      self.FB_SIDE = (self.FB_SIDE || []).concat([[nl, nr]]); self.FB_REF = refLog; }
    const exL = self.B2_EXL, exR = self.B2_EXR; self.B2_EXL = self.B2_EXR = undefined; const bL = exL != null ? body.filter((r) => r.tx0 > exL) : body, bR = exR != null ? body.filter((r) => r.tx1 < exR) : body;   /* (가장자리에 닿은 줄 끝은 옆선을 밀어내지 않음) */
    let offL = clamp(percentile((bL.length ? bL : body).map((r) => sl[0] + sl[1] * r.ym - r.tx0), 95), 0, 2.5 * xh) + 0.4 * xh, offR = clamp(percentile((bR.length ? bR : body).map((r) => r.tx1 - sr[0] - sr[1] * r.ym), 95), 0, 2.5 * xh) + 0.4 * xh;
    const offL0 = offL, offR0 = offR;
    const fL = (y) => sl[0] + sl[1] * y - offL, fR = (y) => sr[0] + sr[1] * y + offR;
    const tC = performance.now();
    if (!self.B2_NORULE) { const bs = body.slice().sort((a, b) => a.ym - b.ym), spb = median(bs.slice(1).map((r, i) => r.ym - bs[i].ym).filter((v) => v > 0.6 * xh)) || 2.5 * xh, add = [];
      for (const g of d.rulesH || []) { if (!g.p || g.p.length < 6) continue; const o = g.p.map((x, i) => [x, g.c[i]]).filter((q) => isFinite(q[0]) && isFinite(q[1])).sort((a, b) => a[0] - b[0]); if (o.length < 6) continue;
        const x0 = o[0][0], x1 = o[o.length - 1][0], ym = median(o.map((q) => q[1])), xm = (x0 + x1) / 2;
        if (x1 - x0 < 0.3 * (Rx - Lx) || x0 < Lx - 0.06 * W || x1 > Rx + 0.06 * W || ym < 0.035 * H || ym > 0.965 * H) continue;
        if (!blobs.some((b) => b.a >= 3 * xh * xh && xm >= b.x0 && xm <= b.x1 && ym >= b.y0 - 0.5 * xh && ym <= b.y1 + 0.5 * xh)) continue;
        if (add.some((r) => Math.abs(r.ym - ym) < 0.6 * xh)) continue; { const nearR = body.filter((r) => !r.rule && Math.abs(r.ym - ym) < 0.7 * spb && Math.min(r.x1, x1) - Math.max(r.x0, x0) > 0); if (nearR.length) { if (self.B2_RULEOLD || x1 - x0 < 0.6 * (Rx - Lx) || ((self.B2_FIG ?? 2) && !((self.B2_FIG ?? 2) === 2 && inFig(FIGS, (x0 + x1) / 2, ym, xh)))) continue; for (const r of nearR) r.weak = true; } }
        add.push({ pts: o, x0, x1, ym, rule: true }); }
      for (const r of add) body.push(r); }
    if ((self.B2_FIG ?? 2)) figWeak(FIGS, body, xh);
    const SF = fitSurface(body, W, H, xh); const ruleRows = body.filter((r) => r.rule); for (let i = body.length - 1; i >= 0; i--) if (body[i].rule) body.splice(i, 1);   // (면에만 쓰고, 글줄 목록에서는 다시 뺌)
    if (!SF) return inkBox("no surface");
    const gC = SF.gC, g = SF.g, yc = H / 2;
    const lineAt = (v, r, big) => { const rs = r && !self.B2_NOWAVE ? rowWave(r, big) : null; return (x) => v + gC(x, v) + (rs ? rs(x) : 0); }; const tD = performance.now();
    // a line's own wave beyond the smooth surface (as the scan takes it, see localWave): the box's top and bottom
    // and the magnet curves follow it too
    // big (the box's top and bottom): the first / last line followed where it really goes, a curl into a lifted corner
    // too (the scan's second look straightens it); a line with no other line close by (a title over a chart) keeps the
    // surface: one short line's letters are no wave
    // as the scan takes it (localWave): a wave counts where the next line shows it too, the same way and about as much
    // (a wave runs over lines; one line's small letters or blur do not); small letters left out
    const resOf = (r) => r._res || (r._res = fullSize(r.pts).map(([x, y]) => [x, y - r.v - g(x, r.v)]).filter((q) => Math.abs(q[1]) < 2 * xh).sort((a, b) => a[0] - b[0]));
    const medAt = (e, x) => { if (e.length < 6 || x < e[0][0] || x > e[e.length - 1][0]) return NaN; const w = e.filter((q) => Math.abs(q[0] - x) <= 1.5 * xh); return w.length < 4 ? NaN : median(w.map((q) => q[1])); };
    const rowWave = (r, big) => { const key = big ? "_rwb" : "_rw"; if (r[key]) return r[key];
      const nbs = body.filter((o) => o !== r && Math.abs(o.v - r.v) > 0.5 * xh && Math.abs(o.v - r.v) < 2.5 * sp);
      const e = nbs.length ? resOf(r) : []; if (e.length < 6) return (r[key] = () => 0);
      const xa2 = e[0][0], xb2 = e[e.length - 1][0], cap = (big ? 2 : 0.6) * xh;
      const at = (x) => { const xx = clamp(x, xa2, xb2), m = medAt(e, xx); if (isNaN(m)) return 0;
        const nv = nbs.map((o) => medAt(resOf(o), xx)).filter((v) => !isNaN(v)); if (!nv.length) return 0;
        const n0 = nv.reduce((a, v) => Math.abs(v - m) < Math.abs(a - m) ? v : a); if (Math.sign(n0) !== Math.sign(m)) return 0;
        const a0 = Math.min(Math.abs(m), 1.5 * Math.abs(n0), cap) - 0.03 * xh; if (a0 <= 0) return 0;
        const out = x < xa2 ? xa2 - x : x > xb2 ? x - xb2 : 0; return Math.sign(m) * a0 * Math.max(0, 1 - out / (3 * xh)); };
      return (r[key] = at); };
    const firstRow = () => body.reduce((a, b) => b.v < a.v ? b : a), lastRow = () => body.reduce((a, b) => b.v > a.v ? b : a);
    if (self.FB_RES) { const xsA = body.flatMap((r) => r.pts.map((q) => q[0])), xa0 = Math.min(...xsA), xb0 = Math.max(...xsA), bins = [[], [], [], [], []];
      for (const r of body) for (const [x, y] of r.pts) { const u = (x - xa0) / (xb0 - xa0), e = y - r.v - g(x, r.v); if (Math.abs(e) > xh) continue; bins[u < 0.06 ? 0 : u < 0.15 ? 1 : u > 0.94 ? 4 : u > 0.85 ? 3 : 2].push(e); }
      self.FB_RES.push(bins.map((b) => b.length ? [+(b.reduce((s2, v) => s2 + v, 0) / b.length).toFixed(2), +median(b.map(Math.abs)).toFixed(2)] : null)); }
    // the level whose curve passes at height y over column x
    const levelAt = (x, y) => { let v = y; for (let k = 0; k < 4; k++) v = y - gC(x, v); return v; };
    body.sort((a, b) => a.v - b.v);
    const sp = median(body.slice(1).map((r, i) => r.v - body[i].v).filter((v) => v > 0.6 * xh)) || 2 * xh, pad = 0.85 * xh;
    if (hint) { const rx = xh / sc / hint.xh, rs = sp / sc / hint.sp; if (!(rx > 0.75 && rx < 1.33 && rs > 0.75 && rs < 1.33)) return inkBox(`not like its partner (x-height ${rx.toFixed(2)}, spacing ${rs.toFixed(2)})`); }
    let vT = body[0].v - pad, vB = body[body.length - 1].v + pad;
    // a blob's outline over the box's levels: highest (lowest) level its top (bottom) reaches
    const topLv = (b) => Math.min(...b.prof.map(([x, t]) => levelAt(x, t))), botLv = (b) => Math.max(...b.prof.map(([x, , bt]) => levelAt(x, bt)));
    const overCols = (b, v, more) => { const cl = fL(v) - more, cr = fR(v) + more, ovx = Math.min(b.x1, cr) - Math.max(b.x0, cl); return ovx >= 0.5 * Math.min(b.x1 - b.x0, cr - cl); };
    // ink beyond the page's own edge (the desk, a keyboard peeping in where the page curls) is not print: the band just
    // past it, away from the text, is no paper (far darker than the page)
    let paperG = -1; const offPage = (b) => { if (self.FB_NOOFF || (b.y0 > 0.2 * H && b.y1 < 0.8 * H)) return false;
      if (paperG < 0) { const v = []; for (let y = Math.round(0.2 * H); y < 0.8 * H; y += 9) for (let x = Math.round(0.1 * W); x < 0.9 * W; x += 9) v.push(grayA[y * W + x]); v.sort((a, c) => a - c); paperG = v[Math.floor(0.8 * v.length)] || 255; }
      const up = (b.y0 + b.y1) / 2 < H / 2, g2 = Math.max(2, Math.round(0.3 * xh)), ya = up ? Math.max(0, b.y0 - g2 - xh) : b.y1 + g2, yb = up ? b.y0 - g2 : Math.min(H - 1, b.y1 + g2 + xh); if (yb - ya < 3) return true;   // the band just past it
      const v = []; for (let y = ya; y <= yb; y += 2) for (let x = b.x0; x <= b.x1; x += 3) v.push(grayA[y * W + x]); v.sort((a, c) => a - c);
      return v[v.length >> 1] < 0.7 * paperG; };
    // figures, a missed line, a title close by (within 2 line spacings): taken in
    for (let it = 0; it < 12; it++) {
      let grew = false;
      for (const b of blobs) {
        if (b.a < 3 * xh * xh || !overCols(b, (vT + vB) / 2, 0) || b.off || (b.off === undefined && (b.off = offPage(b)))) continue;               // specks, the page's grain: not taken in
        const lt = topLv(b), lb = botLv(b); if (lb < vT - 2 * sp || lt > vB + 2 * sp) continue;
        if (self.FB_GROW && (lt - 0.25 * xh < vT - 0.5 || lb + 0.25 * xh > vB + 0.5)) self.FB_GROW.push([b.x0, b.y0, b.x1, b.y1, Math.round(b.a / xh / xh), Math.round(vT), Math.round(lt)]);
        if (lt - 0.25 * xh < vT - 0.5) { vT = lt - 0.25 * xh; grew = true; } if (lb + 0.25 * xh > vB + 0.5) { vB = lb + 0.25 * xh; grew = true; }
        const ym = (b.y0 + b.y1) / 2; if (fL(ym) > b.x0 - 0.1 * xh + 0.5 && offL < offL0 + 0.25 * W) { offL = Math.min(offL0 + 0.25 * W, offL + fL(ym) - (b.x0 - 0.1 * xh)); grew = true; }
        if (fR(ym) < b.x1 + 0.1 * xh - 0.5 && offR < offR0 + 0.25 * W) { offR = Math.min(offR0 + 0.25 * W, offR + (b.x1 + 0.1 * xh) - fR(ym)); grew = true; }
      }
      if (!grew) break;
    }
    // the page number always comes along: the nearest short line of ink below the box (within 8 line spacings, over
    // the text's columns or a little beside them); a book that numbers its pages at the top: above it
    let pnInfo = null;
    const pageNo = (dir, list = blobs, far = 8, minA = 1.5) => {
      const cand = list.filter((b) => { if (b.y1 - b.y0 > 2.2 * xh + 0.1 * (b.x1 - b.x0) || !overCols(b, dir > 0 ? vB : vT, 0.1 * W)) return false; const gap = dir > 0 ? topLv(b) - vB : vT - botLv(b); return gap > 0 && gap < far * sp && !(b.off ?? (b.off = offPage(b))); });
      if (!cand.length) return 0;
      const gapOf = (b) => dir > 0 ? topLv(b) - vB : vT - botLv(b), nb = cand.reduce((a, b) => gapOf(b) < gapOf(a) ? b : a), l0 = (topLv(nb) + botLv(nb)) / 2;
      // the number's own line: blobs at its height, each within 3 x-heights of the next (not a thumb's tip further along)
      const lvl = cand.filter((b) => Math.abs((topLv(b) + botLv(b)) / 2 - l0) < 1.2 * xh), row = [nb];
      for (let grew = true; grew;) { grew = false; for (const b of lvl) if (!row.includes(b) && row.some((r) => Math.max(r.x0, b.x0) - Math.min(r.x1, b.x1) < 3 * xh)) { row.push(b); grew = true; } }
      if (row.reduce((s2, b) => s2 + b.x1 - b.x0, 0) < 1.5 * xh || row.every((b) => b.a < minA * xh * xh)) return 0;   // a speck is no page number
      { const xa = Math.min(...row.map((b) => b.x0)), xb = Math.max(...row.map((b) => b.x1)), ym = (nb.y0 + nb.y1) / 2;   // (두 쪽의 번호가 닮았는지 볼 때)
        pnInfo = { w: +(row.reduce((s2, b) => s2 + b.x1 - b.x0, 0) / xh).toFixed(1), xc: +(((xa + xb) / 2 - fL(ym)) / Math.max(1, fR(ym) - fL(ym))).toFixed(2), gap: +(gapOf(nb) / sp).toFixed(2) }; }
      for (const b of row) { b.isPno = true;
        if (dir > 0) vB = Math.max(vB, botLv(b) + 0.3 * xh); else vT = Math.min(vT, topLv(b) - 0.3 * xh);
        const ym = (b.y0 + b.y1) / 2; if (fL(ym) > b.x0 - 0.3 * xh) offL += fL(ym) - (b.x0 - 0.3 * xh); if (fR(ym) < b.x1 + 0.3 * xh) offR += (b.x1 + 0.3 * xh) - fR(ym);
      }
      return row.length;
    };
    let pno = self.BOOK_NOPAGENO ? 0 : pageNo(1) || -pageNo(-1);
    // (책 고침 ③나) 꼬리말·머리말 줄("… 책 이름")이 상자에 들어와 있고, 같은 줄에 쪽 번호가 따로 선 책(148 │ … 책 이름): 그 번호는 작아서
    // (3 글자칸 미만) '부스러기'로 버려지고, 상자가 이미 그 줄을 지나 있어 '상자 아래의 번호'로도 안 잡히던 것 - 같은 줄의 것으로 함께 둠
    if (!self.BOOK_NOPAGENO && !self.BOOK_NOSIDENO) { const mv = body.filter((r) => !apart.has(r)).map((r) => r.v), v0m = Math.min(...mv), v1m = Math.max(...mv); let nS = 0;
      const lvOf = (b) => (topLv(b) + botLv(b)) / 2, foot = blobs.filter((b) => b.a >= 3 * xh * xh && b.y1 - b.y0 <= 2.5 * xh && b.x1 - b.x0 >= 3 * xh && overCols(b, (vT + vB) / 2, 0)).map((b) => [b, lvOf(b)]).concat([...apart].map((r) => [r, r.v]));
      for (const b of blobsAll) { const bw = b.x1 - b.x0; if (b.isPno || b.a < 1.5 * xh * xh || b.a >= 3 * xh * xh || b.y1 - b.y0 > 2.2 * xh || bw > 8 * xh || bw < 0.8 * xh) continue;
        const lm = lvOf(b), ym = (b.y0 + b.y1) / 2, dn = lm > v1m + 0.8 * sp && lm < vB + 0.3 * xh, up = lm < v0m - 0.8 * sp && lm > vT - 0.3 * xh; if (!dn && !up) continue;
        if (!foot.some(([o, v]) => o !== b && Math.abs(v - lm) < 1.0 * xh)) continue;   // (꼬리말·머리말과 같은 줄에 선 것만 - 그림의 눈금 숫자 따위는 아님)
        const oL = fL(ym) - b.x0, oR = b.x1 - fR(ym); if (oL > 0.12 * W || oR > 0.12 * W) continue;
        if (b.off ?? (b.off = offPage(b))) continue;
        if (oL > -0.3 * xh) offL += oL + 0.3 * xh; if (oR > -0.3 * xh) offR += oR + 0.3 * xh; b.isPno = true; nS += dn ? 1 : -1; }
      if (nS && !pno) pno = Math.sign(nS); }
    // an edge sampled from side to side (its ends on the side lines), on the photo
    const edge = (f) => { let ya = f(fL(yc)), yb = f(fR(yc)); for (let k = 0; k < 3; k++) { ya = f(fL(ya)); yb = f(fR(yb)); }
      const xa = fL(ya), xb = fR(yb), pts = []; for (let k = 0; k <= NSB; k++) { const x = xa + (xb - xa) * k / NSB; pts.push([x, f(x)]); } return P(pts); };
    const rowNear = (v, r) => ruleRows.some((q) => (q.v - v) * (q.v - r.v) <= 0 || Math.abs(q.v - v) < 2 * sp) ? null : r;   // (그 글줄과 상자 선 사이·곁에 가로선이 있을 때만)
    const T = edge(lineAt(vT, rowNear(vT, firstRow()), true)), B = edge(lineAt(vB, rowNear(vB, lastRow()), true));
    if (self.FB_TOPDBG) { const r = firstRow(), r2 = body[1]; self.FB_TOPDBG.push({ W, H, xh, sp, v: r.v, x0: r.x0, x1: r.x1, n: r.pts.length, res: r.pts.filter((q, i) => i % 3 === 0).map(([x, y]) => [Math.round(x), +((y - r.v - g(x, r.v)) / xh).toFixed(2)]), res2: r2.pts.filter((q, i) => i % 3 === 0).map(([x, y]) => [Math.round(x), +((y - r2.v - g(x, r2.v)) / xh).toFixed(2)]), gcl: [0, 0.1, 0.2, 0.5, 0.8, 0.9, 1].map((f) => +(gC(r.x0 + f * (r.x1 - r.x0), r.v) / xh).toFixed(2)), vT, T: T.filter((q, i) => i % 3 === 0).map((q) => q.map(Math.round)), P: r.pts.filter((q, i) => i % 4 === 0).map((q) => q.map(Math.round)), rows: body.slice(0, 4).map((o) => [Math.round(o.v), Math.round(o.x0), Math.round(o.x1)]) }); }
    // what is printed inside the box: its blobs of ink (lines, figures, the number), a little round them. A thumb, the
    // shadow of a hand or the page's edge reach in from the border and are none of them: the scan leaves them white
    if (self.FB_GDBG) self.FB_GDBG.push(blobsAll.map((b) => [b.x0, b.y0, b.x1, b.y1, Math.round(b.gs / Math.max(1, b.gn)), +(b.a / xh / xh).toFixed(1), b.edge ? 1 : 0]));
    if (self.FB_KDBG) self.FB_KDBG.push(blobsAll.map((b) => [b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, +(b.a / xh / xh).toFixed(1), Math.round(b.gs / Math.max(1, b.gn)), Math.round(levelAt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) - Math.max(...body.map((r) => r.v)))]).filter((q) => q[6] > xh));
    const keepNow = () => { const m = 0.35 * xh, vs = body.map((r) => r.v), c0 = Math.max(vT, Math.min(...vs) - 1.1 * xh), c1 = Math.min(vB, Math.max(...vs) + 1.1 * xh);
      const k = [edge(lineAt(c0)).concat(edge(lineAt(c1)).reverse())];   // the text's own band whole (faint letters too); outside it, only its blobs
      for (const b of blobsAll) { const xm = (b.x0 + b.x1) / 2, ym = (b.y0 + b.y1) / 2, lv0 = levelAt(xm, ym); if (lv0 < vT - 0.5 * xh || lv0 > vB + 0.5 * xh || xm < fL(ym) - xh || xm > fR(ym) + xh) continue;
        if ((lv0 < c0 || lv0 > c1) && !b.isPno && b.a < 3 * xh * xh) continue;   // outside the text's band: a figure, a heading, the number - not a speck
        const x0 = b.x0 - m, y0 = b.y0 - m, x1 = b.x1 + m, y1 = b.y1 + m; k.push(P([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])); }
      return k; };
    // no page number found: the box as it would be with one found further off or close to the page's border - taken
    // when the facing page has its number (both pages of a book are set alike)
    let alt = null;
    if (self.FB_ALTDBG) self.FB_ALTDBG.push({ vB: Math.round(vB), sp: Math.round(sp), xh, W, H, near: blobsAll.filter((b) => b.y0 > vB - sp).map((b) => [b.x0, b.y0, b.x1, b.y1, b.a, !!b.edge, Math.round(topLv(b))]) });
    if (!pno && !self.BOOK_NOPAGENO) { const keep = [vT, vB, offL, offR], n2 = pageNo(1, blobsAll, 12, 0.5) || -pageNo(-1, blobsAll, 12, 0.5);
      if (n2) { const T2 = edge(lineAt(vT, rowNear(vT, firstRow()), true)), B2 = edge(lineAt(vB, rowNear(vB, lastRow()), true)); alt = { q: [T2[0], T2[NSB], B2[NSB], B2[0]], bow: { t: D3.bowOf(T2), b: D3.bowOf(B2) }, pno: n2, keep: keepNow(), info: pnInfo }; }
      [vT, vB, offL, offR] = keep; }
    if (self.FB_DBG_ON) (self.FB_DBG = self.FB_DBG || []).push({ W, H, xh, sp, img: dbgImg, vT, vB, pno,
      rows: body.map((r) => ({ pts: r.pts.map((q) => [Math.round(q[0]), +q[1].toFixed(1)]), cv: Array.from({ length: Math.ceil(W / 16) }, (_, i) => +(r.v + gC(i * 16, r.v)).toFixed(1)), v: r.v })),
      dbgs: { sl: sl.map((v) => +v.toFixed(3)), sr: sr.map((v) => +v.toFixed(3)), offL: Math.round(offL), offR: Math.round(offR), offL0: Math.round(offL0), offR0: Math.round(offR0), x0s: body.map((r) => Math.round(r.x0) + '/' + Math.round(r.tx0) + '@' + Math.round(r.ym)).join(' ') }, edges: [vT, vB].map((v) => Array.from({ length: Math.ceil(W / 16) }, (_, i) => +(v + gC(i * 16, v)).toFixed(1))), side: [fL(yc), fR(yc)], blobs: blobs.map((b) => [b.x0, b.y0, b.x1, b.y1]) });
    // the magnet for the box's top and bottom: each line's top and bottom curve; and the curves between (every
    // quarter line spacing, a little past the box) that a side bar follows as it is moved
    const mag = body.map((r) => ({ u: edge(lineAt(r.v - pad, r)), d: edge(lineAt(r.v + pad, r)) }));
    const lv = []; for (let v = Math.max(0, vT - 3 * sp); v <= Math.min(H, vB + 3 * sp); v += sp / 4) lv.push(edge(lineAt(v)));
    self.FB_T = (self.FB_T || []).concat([{ detect: Math.round(tB - tA), before: Math.round(tC - tB), fit: Math.round(tD - tC), after: Math.round(performance.now() - tD), total: Math.round(performance.now() - t00) }]);
    return { q: [T[0], T[NSB], B[NSB], B[0]], bow: { t: D3.bowOf(T), b: D3.bowOf(B) }, kind: "text", inv, mag, lv, pno, pinfo: pno ? pnInfo : null, alt, keep: keepNow(), lines: self.B2_REDETECT ? null : { ar: rows.filter((r) => !body.includes(r) && r.x1 - r.x0 >= 0.15 * W && r.pts.length >= 3).map((r) => P([r.pts[0], r.pts[r.pts.length >> 1], r.pts[r.pts.length - 1]])), ix: blobs.flatMap((b) => { const e = 0.4 * xh, ys = [b.y0 + 0.15 * (b.y1 - b.y0), (b.y0 + b.y1) / 2, b.y1 - 0.15 * (b.y1 - b.y0)]; return ys.map((y) => [toPh(Math.min(b.x0 + e, b.x1), y), toPh(Math.max(b.x1 - e, b.x0), y)]); }), fb: FIGS.map((f) => [toPh(f[0], f[1]), toPh(f[2], f[1]), toPh(f[2], f[3]), toPh(f[0], f[3])]), tl: d.tlines.map((g) => { const q = g.p.map((x, i) => toPh(x, g.c[i])); return { p: q.map((v) => +v[0].toFixed(1)), c: q.map((v) => +v[1].toFixed(1)) }; }), xh: xh / sc, n: body.length, rh: ruleRows.map((r) => { const q = r.pts.filter((p2, i) => i % 2 === 0 || i === r.pts.length - 1).map((p2) => toPh(p2[0], p2[1])); return { p: q.map((v) => +v[0].toFixed(1)), c: q.map((v) => +v[1].toFixed(1)) }; }) }, up: (() => { const t = performance.now(), u = upsideScore(body, inkA, W, H, xh); if (u) { const xsU = Math.max(xh, median(hxs) || xh), bw = body.filter((r) => !apart.has(r) && r.tx1 - r.tx0 > 0.15 * W); u.gR = bw.filter((r) => sr[0] + sr[1] * r.ym - r.tx1 > 3 * xsU).length; u.gL = bw.filter((r) => r.tx0 - sl[0] - sl[1] * r.ym > 3 * xsU).length; u.nb = bw.length; u.ms = +(performance.now() - t).toFixed(1); } return u; })(), rows: body.length, fl: +fl.toFixed(2), fr: +fr.toFixed(2), xhP: xh / sc, spP: sp / sc, fol: self.B2_NOFOLLOW ? null : { join: joinN, hx: +(median(hxs) / xh).toFixed(2), big: hxs.filter((v) => v > xh).length, ref: self.FB_REF || null } };
  };
  // the page around a text block: the block's quad carried out by margins (in its own squared-up measure), and
  // where the block lies in it - for the scan
  D3.blockRegion = function (q, eL = 0.1, eR = 0.1, eT = 0.16, eB = 0.16) {
    const sp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, 1, 0, 1, 1, 0, 1]), dp = CV.matFromArray(4, 1, CV.CV_32FC2, q.flat());
    const M = CV.getPerspectiveTransform(sp, dp), h = Array.from(M.data64F); del(sp, dp, M);
    const at = (u, v) => { const z = h[6] * u + h[7] * v + h[8]; return [(h[0] * u + h[1] * v + h[2]) / z, (h[3] * u + h[4] * v + h[5]) / z]; };
    const quad = [at(-eL, -eT), at(1 + eR, -eT), at(1 + eR, 1 + eB), at(-eL, 1 + eB)], wx = 1 + eL + eR, wy = 1 + eT + eB;
    return { quad, block: { x0: eL / wx, x1: (1 + eL) / wx, y0: eT / wy, y1: (1 + eT) / wy } };
  };
  function solveN(A, B) {                    // Gauss-Jordan with pivoting; null when singular
    const n = B.length, M = A.map((r, i) => r.concat([B[i]]));
    for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const v = M[c][c]; if (Math.abs(v) < 1e-12) return null;
      for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / v; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
    return M.map((r, i) => r[n] / r[i]);
  }
  function solve3(A, B) {
    const M = A.map((r, i) => r.concat([B[i]]));
    for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]]; const v = M[c][c] || 1e-12;
      for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / v; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; } }
    return [M[0][3] / (M[0][0] || 1e-12), M[1][3] / (M[1][1] || 1e-12), M[2][3] / (M[2][2] || 1e-12)];
  }

  /* ---- 책: each page's text block - the body of the book's text, its lines straight, its sides set in line - is
     what the page's surface is found from (the paper's edges, the desk, a hand or the stack of pages beside it
     do not count). Found from the lines the analysis of the whole sheet saw, in the unrolled page's own measure. ---- */
  D3.findBlocks = function (an, gutter) {
    if (!an || an.photo || !an.m || !an.raw) return null;
    const m = an.m, [Wp, Hp] = m.size();
    let ug = null;                                        // the gutter across the unrolled sheet
    if (gutter && gutter.length === 2) {
      const us = gutter.map(([x, y]) => { let bu = 0, bd = Infinity; for (const side of [0, 2]) for (let k = 0; k <= 200; k++) { const sv = k / 200, e = D3.edgeAt(m, side, sv), d = Math.hypot(e[0] - x, e[1] - y); if (d < bd) { bd = d; bu = side === 2 ? 1 - sv : sv; } } return bu; });
      const u = (us[0] + us[1]) / 2; if (u > 0.2 && u < 0.8) ug = u * Wp;
    }
    const lines = an.raw.filter((l) => l.hor && l.w === 0.5 && l.pts.every((p) => p.pg)).map((l) => { const xs = l.pts.map((p) => p.pg[0]); return { x0: Math.min(...xs), x1: Math.max(...xs), y: median(l.pts.map((p) => p.pg[1])) }; });
    const regions = ug ? [[0, ug], [ug, Wp]] : [[0, Wp]], out = [];
    const mode = (vals, rw) => { const bw = 0.006 * rw, h2 = new Map(); for (const v of vals) { const k = Math.round(v / bw); h2.set(k, (h2.get(k) || 0) + 1); }
      let bk = 0, bn = -1; for (const [k, n] of h2) { const nn = n + 0.5 * ((h2.get(k - 1) || 0) + (h2.get(k + 1) || 0)); if (nn > bn) { bn = nn; bk = k; } }
      const near = vals.filter((v) => Math.abs(v - bk * bw) <= 0.015 * rw); return [median(near), near.length / vals.length]; };
    for (const [ra, rb] of regions) {
      const rw = rb - ra, ls = lines.filter((l) => l.x0 >= ra - 0.01 * Wp && l.x1 <= rb + 0.01 * Wp && l.x1 - l.x0 >= 0.15 * rw);
      let blk = null, why = "few lines " + ls.length;
      if (ls.length >= 5) {
        const [Lx, fl] = mode(ls.map((l) => l.x0), rw), [Rx, fr] = mode(ls.map((l) => l.x1), rw);
        const body = ls.filter((l) => l.x0 >= Lx - 0.03 * rw && l.x1 <= Rx + 0.03 * rw);
        const T = Math.min(...body.map((l) => l.y)), B = Math.max(...body.map((l) => l.y));
        // the block's frame a little outside the letters: the lines found start and end inside the first and last
        // letters, and the surface is only measured inside the frame (outside it, it is carried on, less sure)
        const ys = body.map((l) => l.y).sort((a, b) => a - b), pitch = median(ys.slice(1).map((y, i) => y - ys[i]).filter((v) => v > 0)) || 0.03 * Hp;
        if (fl >= 0.3 && fr >= 0.25 && Rx - Lx >= 0.4 * rw && B - T >= 0.15 * Hp && body.length >= 4) blk = { L: Lx - 0.8 * pitch, R: Rx + 0.8 * pitch, T: T - 0.7 * pitch, B: B + 0.7 * pitch, kind: "text", n: body.length, fl: +fl.toFixed(2), fr: +fr.toFixed(2), pitch };
        else why = `not a text block (${fl.toFixed(2)}, ${fr.toFixed(2)}, ${body.length})`;
      }
      out.push(blk ? { ...blk, ra, rb } : { kind: "none", why, ra, rb });
    }
    // a page with little text (a chart, a short page, tables) beside a text page: its block is its partner's,
    // mirrored across the gutter (facing pages carry blocks of one size at one height)
    if (out.length === 2) for (const [i, j] of [[0, 1], [1, 0]]) if (out[i].kind === "none" && out[j].kind === "text") {
      const t = out[j]; out[i] = { L: 2 * ug - t.R, R: 2 * ug - t.L, T: t.T, B: t.B, kind: "mirror", ra: out[i].ra, rb: out[i].rb };
      if (out[i].L < out[i].ra - 0.05 * Wp || out[i].R > out[i].rb + 0.05 * Wp) out[i] = { kind: "none", why: "mirror off the page", ra: out[i].ra, rb: out[i].rb };
    }
    const toPh = (u, v) => m.pt(...m.tb(u, v));
    for (const b of out) if (b.kind !== "none") b.q = [toPh(b.L, b.T), toPh(b.R, b.T), toPh(b.R, b.B), toPh(b.L, b.B)];
    return { blocks: out, ug, Wp, Hp };
  };
  // the surface of one text block: its lines (already found) and its four corners, fitted afresh - quick, so a
  // corner moved by hand puts it in place at once
  D3.analyzeBlock = function (an, q) {
    const { PW, PH, f } = an, cx = PW / 2, cy = PH / 2, D = Math.max(PW, PH), [tl, tr, br, bl] = q, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
    { const a = typeof metricAspect === "function" ? metricAspect(q, PW, PH, ST.f35) : null, n = w0 / h0; if (a && a / n > 0.85 && a / n < 1.18) { const s2 = Math.sqrt(w0 * h0); w0 = s2 * Math.sqrt(a); h0 = s2 / Math.sqrt(a); } }
    const sc = 2000 / Math.max(w0, h0), W = Math.round(w0 * sc), H = Math.round(h0 * sc);
    const sp = CV.matFromArray(4, 1, CV.CV_32FC2, q.flat()), dp = CV.matFromArray(4, 1, CV.CV_32FC2, [0, 0, W - 1, 0, W - 1, H - 1, 0, H - 1]);
    const Mp = CV.getPerspectiveTransform(sp, dp), Mi = CV.getPerspectiveTransform(dp, sp), Mf = Array.from(Mp.data64F), Minv = Array.from(Mi.data64F); del(sp, dp, Mp, Mi);
    const toBlk = (x, y) => { const z = Mf[6] * x + Mf[7] * y + Mf[8]; return [(Mf[0] * x + Mf[1] * y + Mf[2]) / z, (Mf[3] * x + Mf[4] * y + Mf[5]) / z]; };
    const raw = an.raw.map((l) => ({ hor: l.hor, w: l.w, pts: l.pts.filter((p) => inQuad(q, p.px, p.py, 0.006 * D)).map((p) => ({ px: p.px, py: p.py, pg: toBlk(p.px, p.py) })) })).filter((l) => l.pts.length >= 4);
    const pose = poseFromH(Minv, f, cx, cy), base = { f, cx, cy, R: pose.R, T: pose.T, size0: [W - 1, H - 1] };
    const cornerObs = [[0, 0, tl], [1, 0, tr], [1, 1, br], [0, 1, bl]].map(([u, v, p]) => ({ u, v, px: p[0], py: p[1] }));
    // a page of a book bends simply (flat at its outer edge, rolling into the gutter): a few, smooth knots - many
    // let the sheet ripple to follow every small error of the lines (the result waves)
    const opt = { K: self.BLK_K || 8, iters: self.D3_IT || 30, smooth: self.BLK_SMOOTH ?? 4, mean: 1, cw: self.D3_CW ?? 20, tol: self.D3_TOL || 1.05 };
    let kind = an.kind, err = {};
    if (raw.length >= 6 && !self.D3_KIND) { const ch = D3.choose(base, (mm) => modelLines(raw, mm), cornerObs, opt); kind = ch.best; err = ch.err; }
    const { m } = fitSheet(kind, base, (mm) => modelLines(raw, mm), cornerObs, opt.K, opt);
    const csOf = (mm) => cornerObs.map((c) => { const [t, b] = cornerTB(mm, c); return { t, b, px: c.px, py: c.py }; });
    fit(m, modelLines(raw, m), csOf(m), opt);
    const fr = fit(m, modelLines(raw, m), csOf(m), { ...opt, iters: 15, cw: self.D3_CWHARD ?? 2000, tol: 1e-9 });
    m.corr = cornerObs.map((c, i) => { const [t, b] = cornerTB(m, c), p = m.proj(m.at(t, b).X); return [q[i][0] - p[0], q[i][1] - p[1]]; }); m.sideCorr = null;
    return { m, kind, err: Object.fromEntries(Object.entries(err).map(([k, v]) => [k, +(+v).toFixed(2)])), raw, PW, PH, f, corners: q.map((p) => p.slice()), med: +fr.med.toFixed(2), n: fr.n, block: true };
  };
  // one page of a book, unrolled: the sheet of its text block (or, for a page with little text, the whole sheet's)
  // carried on past the block to the page around it, rendered at the photo's own resolution and cleaned like any
  // page; r.frame is where the block lies in it
  D3.renderBlock = async function (srcCanvas, model, region, frame, longSide, progress) {
    const T0 = performance.now();
    let src = srcCanvas, k = 1;
    if (srcCanvas === ST.src && ST.img && !self.NO_FULLRES) {
      const im = ST.img, fr = Math.min(1, 4096 / Math.max(im.naturalWidth, im.naturalHeight)), rr = ST.rot % 360;
      const w = Math.round(im.naturalWidth * fr), h = Math.round(im.naturalHeight * fr);
      if (Math.max(w, h) > Math.max(srcCanvas.width, srcCanvas.height) * 1.05) {
        const c = document.createElement("canvas"); c.width = (rr % 180) ? h : w; c.height = (rr % 180) ? w : h;
        const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(rr * Math.PI / 180); ctx.drawImage(im, -w / 2, -h / 2, w, h);
        k = c.width / srcCanvas.width; src = c;
      }
    }
    const rgba = CV.imread(src), photo = new CV.Mat(); CV.cvtColor(rgba, photo, CV.COLOR_RGBA2RGB); rgba.delete();
    if (src !== srcCanvas) src.width = src.height = 1;
    const m = model.clone(); m.f *= k; m.cx *= k; m.cy *= k; if (m.corr) m.corr = m.corr.map((v) => [v[0] * k, v[1] * k]); if (m.sideCorr) m.sideCorr = m.sideCorr.map((a) => a && a.map((v) => [v[0] * k, v[1] * k]));
    const P0 = photo.data, pr = [], pg = [], pb = []; for (let i = 0; i < photo.rows * photo.cols; i += 97) { pr.push(P0[3 * i]); pg.push(P0[3 * i + 1]); pb.push(P0[3 * i + 2]); }
    const paper = new CV.Scalar(percentile(pr, 85), percentile(pg, 85), percentile(pb, 85), 255);
    const rw = region.u1 - region.u0, rh = region.v1 - region.v0, s = longSide / Math.max(rw, rh), W = Math.round(rw * s), H = Math.round(rh * s);
    // the maps over the region (page units, the block's sheet carried past its edges)
    const g = 4, gw = Math.ceil((W - 1) / g) + 1, gh = Math.ceil((H - 1) / g) + 1, GX = new Float32Array(gw * gh), GY = new Float32Array(gw * gh);
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const [t, b] = m.tb(region.u0 + (i * g) / s, region.v0 + (j * g) / s), p = m.pt(t, b); GX[j * gw + i] = p[0]; GY[j * gw + i] = p[1]; }
    const MX = new CV.Mat(H, W, CV.CV_32F), MY = new CV.Mat(H, W, CV.CV_32F), X = MX.data32F, Y = MY.data32F;
    for (let y = 0; y < H; y++) { const fy = y / g, j = Math.min(gh - 2, fy | 0), ty = fy - j;
      for (let x = 0; x < W; x++) { const fx = x / g, i = Math.min(gw - 2, fx | 0), tx = fx - i, a = j * gw + i, o = y * W + x, w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        X[o] = GX[a] * w00 + GX[a + 1] * w10 + GX[a + gw] * w01 + GX[a + gw + 1] * w11; Y[o] = GY[a] * w00 + GY[a + 1] * w10 + GY[a + gw] * w01 + GY[a + gw + 1] * w11; } }
    const cur = new CV.Mat(); CV.remap(photo, cur, MX, MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); del(MX, MY, photo);
    const rgbaO = new CV.Mat(); CV.cvtColor(cur, rgbaO, CV.COLOR_RGB2RGBA); cur.delete();
    const cv2 = document.createElement("canvas"); CV.imshow(cv2, rgbaO); rgbaO.delete();
    const r = await runScan2D(cv2, [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], longSide, (p, msg) => progress(50 + Math.round(p * 0.48), msg), { noOrient: true });
    cv2.width = cv2.height = 1;
    const fx = r.W / rw, fy = r.H / rh;
    r.frame = { L: (frame.u0 - region.u0) * fx, R: (frame.u1 - region.u0) * fx, T: (frame.v0 - region.v0) * fy, B: (frame.v1 - region.v0) * fy };
    D3.log = { kind: model.axis + (model.K ? "" : "-flat"), block: true, total: Math.round(performance.now() - T0) };
    return r;
  };

  D3.refit = function (an, corners, pins = []) {
    if (!an || an.photo) return an;
    let m = an.m, kind = an.kind;
    const bowed = (side) => pins.filter((p) => p.side === side).some((p) => {
      const a = corners[side], b = corners[(side + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return Math.abs(((p.px - a[0]) * (b[1] - a[1]) - (p.py - a[1]) * (b[0] - a[0])) / L) > 0.006 * Math.max(an.PW, an.PH); });
    const want = kind !== "flat" ? kind : (bowed(0) || bowed(2)) ? "v" : (bowed(1) || bowed(3)) ? "u" : "flat";
    if (want !== kind) {                                    // a bent sheet from the flat one: the same pose, no bend yet
      const [W0, H0] = m.size(), m2 = new Sheet(want, want === "v" ? W0 : H0, want === "v" ? H0 : W0, self.D3_K || 24, m.f, m.cx, m.cy);
      m2.R = m.R.slice(); m2.T = m.T.slice(); m2.build(); m = m2; kind = want;
    } else m = m.clone();
    const D = Math.max(an.PW, an.PH), cornerObs = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v], i) => ({ u, v, px: corners[i][0], py: corners[i][1] }));
    const raw = an.raw.map((l) => ({ ...l, pts: l.pts.filter((p) => inQuad(corners, p.px, p.py, 0.01 * D)) })).filter((l) => l.pts.length >= 4);
    const cs = cornerObs.map((c) => { const [t, b] = cornerTB(m, c); return { t, b, px: c.px, py: c.py }; });
    const trace = an.lab && !self.D3_NOTRACE ? traceSides(an.lab, corners) : [[], [], [], []], ev = trace.flat();
    // the corners as set: the border runs through them (they are where the hand or the tip finder put them)
    const fr = fit(m, modelLines(raw, m).concat(borderLines(m, pins.concat(ev))), cs, { K: m.K, iters: self.D3_RIT || 15, smooth: self.D3_SMOOTH ?? 1, mean: 1, cw: self.D3_CWHARD ?? 2000, tol: 1e-9 });
    const atEdge = (p) => p[0] < 0.005 * D || p[1] < 0.005 * D || p[0] > an.PW - 1 - 0.005 * D || p[1] > an.PH - 1 - 0.005 * D;
    m.corr = null; m.sideCorr = null; m.corr = cornerObs.map((c, i) => { if (atEdge(corners[i])) return [0, 0]; const [t, b] = cornerTB(m, c), p = m.proj(m.at(t, b).X); return [corners[i][0] - p[0], corners[i][1] - p[1]]; });
    m.sideCorr = self.D3_NOSIDE ? null : sideResiduals(m, trace, D);
    return { ...an, m, kind, trace: trace.map((t) => t.length), med: +fr.med.toFixed(2), corners: corners.map((p) => p.slice()), pins: pins.map((p) => ({ ...p })), corr: Math.round(Math.max(...m.corr.map((v) => Math.hypot(v[0], v[1])))) };
  };

  /* ---- a book: its text block (the part of the page the printer set) is the same size and in the same place on
     every page. Found on the flattened page: the line starts and ends that line up (justified text), the rows of
     ink between the first and last line (figures included), a running head above and a page number below. Each
     page is then laid out the same way on an A5 sheet: one scale from the text block's width (so a page that ends
     early keeps its letter size), the block's first line always at the same height, head and number moved with it
     (they keep their place relative to the block, as in the book), everything outside the block left white. A
     spread (two blocks with the gutter between) becomes two pages, laid out with one scale. ---- */
  function bookBlocks(r) {
    const { W, H, ng, black } = r, thr = black + 0.45 * (0.9 - black);
    const L0 = (r.guides && r.guides.tlines || []).map((g) => { const ps = g.p.slice().sort((a, b) => a - b); return { x0: ps[0], x1: ps[ps.length - 1], y: median(g.c), h: g.th || 10 }; })
      .filter((l) => l.x1 - l.x0 >= 0.12 * W && l.y > 0.02 * H && l.y < 0.98 * H);
    const fewLines = L0.length < 8;
    // the ink in columns / rows (on a coarse grid: fast, and specks do not count)
    const g = 4, cw = Math.ceil(W / g), ch = Math.ceil(H / g), cell = new Uint16Array(cw * ch);
    for (let y = 0; y < H; y++) { const o = y * W, oc = (y / g | 0) * cw; for (let x = 0; x < W; x++) if (ng[o + x] < thr) cell[oc + (x / g | 0)]++; }
    // the page's own edge, a curl at a corner, the next page's edge, a thumb: dark things that run in from the
    // border of the flattened page (a printed page keeps its margins) - taken out of the count and the copy
    const junk = new Uint8Array(cw * ch), band = Math.round(0.04 * Math.max(cw, ch)), stack = [];
    const seed = Math.max(1, Math.round(0.012 * Math.max(cw, ch)));          // from the outermost 1.2 %: the stack's edges start a little in
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if ((x < seed || y < seed || x >= cw - seed || y >= ch - seed) && cell[y * cw + x] > 1) { junk[y * cw + x] = 1; stack.push(y * cw + x); }
    while (stack.length) { const i = stack.pop(), x = i % cw, y = (i / cw) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= cw || Y >= ch) continue;
        if (X > band && Y > band && X < cw - 1 - band && Y < ch - 1 - band) continue;
        const j = Y * cw + X; if (!junk[j] && cell[j] > 1) { junk[j] = 1; stack.push(j); } } }
    if (!self.BOOK_KEEPEDGE) for (let i = 0; i < cw * ch; i++) if (junk[i]) cell[i] = 0;
    const inkAt = (x0, x1, y0, y1) => { let n = 0; for (let y = Math.max(0, y0 / g | 0); y < Math.min(ch, Math.ceil(y1 / g)); y++) for (let x = Math.max(0, x0 / g | 0); x < Math.min(cw, Math.ceil(x1 / g)); x++) n += cell[y * cw + x]; return n; };
    // a spread: a wide empty column near the middle with text lines on both sides of it
    const colInk = new Float32Array(cw); for (let x = 0; x < cw; x++) { let n = 0; for (let y = Math.round(0.08 * ch); y < Math.round(0.92 * ch); y++) n += cell[y * cw + x]; colInk[x] = n; }
    const medC = percentile(Array.from(colInk.slice(Math.round(0.1 * cw), Math.round(0.9 * cw))), 50), gaps = [];
    let gs = -1; for (let x = Math.round(0.3 * cw); x <= Math.round(0.7 * cw); x++) { const low = colInk[x] <= 0.12 * medC; if (low && gs < 0) gs = x; if ((!low || x === Math.round(0.7 * cw)) && gs >= 0) { gaps.push([gs * g, x * g]); gs = -1; } }
    // 책: the block was set on the corner screen (its frame in this unrolled page) - only what lies about it is
    // looked for: a figure running on above or below the text, a running head, the page number
    if (r.frame) {
      const fr = r.frame, Lx = fr.L, Rx = fr.R;
      let ink = 0; for (let y = Math.max(0, fr.T / g | 0); y < Math.min(ch, fr.B / g + 1); y++) for (let x = Math.max(0, Lx / g | 0); x < Math.min(cw, Rx / g + 1); x++) if (cell[y * cw + x] > 2) ink += cell[y * cw + x];
      if (ink < 2 * r.xh * r.xh) return { why: "blank" };
      const ls = L0.filter((l) => l.x0 >= Lx - 0.03 * W && l.x1 <= Rx + 0.03 * W).sort((a, b) => a.y - b.y);
      const sp = (ls.length > 2 ? median(ls.slice(1).map((l, i) => l.y - ls[i].y).filter((v) => v > 0)) : 0) || 3 * r.xh, hh = ls.length ? median(ls.map((l) => l.h)) : 1.4 * r.xh;
      const rowInk = (y) => inkAt(Lx, Rx, y, y + g) > 0.002 * (Rx - Lx) * g;
      let top = fr.T, bot = fr.B;
      const dense = (y) => inkAt(Lx, Rx, y, y + g) > 0.5 * (Rx - Lx) * g;     // a dark band (the table beyond the page's edge), not print
      for (let y = top - g; y > 0.02 * H; y -= g) { let any = false; for (let k = 0; k < 3 * sp && y - k > 0; k += g) if (rowInk(y - k)) { any = true; break; } if (!any || dense(y)) break; if (rowInk(y)) top = y; }
      for (let y = bot + g; y < 0.98 * H; y += g) { let any = false; for (let k = 0; k < 3 * sp && y + k < H; k += g) if (rowInk(y + k)) { any = true; break; } if (!any || dense(y)) break; if (rowInk(y)) bot = y + g; }
      const rows = Math.max(1, (bot - top) / g), colAt = (x) => inkAt(x, x + g, top, bot) / (rows * g * g);
      const side = (x0, dir) => { let last = x0, gapN = 0; const lim = 0.08 * W, gmax = Math.max(2 * g, 2.5 * r.xh);
        for (let k = 0; k < lim; k += g) { const xx = x0 + dir * k; if (xx < 0 || xx + g > W) break; const c = colAt(xx); if (c > 0.6) break;
          if (c > 0.004) { last = dir < 0 ? xx : xx + g; gapN = 0; } else if ((gapN += g) > gmax) break; }
        return last; };
      const xa = Math.min(Lx, side(Lx, -1)), xb = Math.max(Rx, side(Rx - g, 1));
      const bandBox = (y0, y1) => { let ya = Infinity, yb = -1, xa2 = Infinity, xb2 = -1, n = 0;
        for (let y = Math.max(0, y0 / g | 0); y < Math.min(ch, y1 / g); y++) for (let x = Math.max(0, (xa - 0.02 * W) / g | 0); x < Math.min(cw, (xb + 0.02 * W) / g); x++) if (cell[y * cw + x] > 2) { n += cell[y * cw + x]; ya = Math.min(ya, y * g); yb = Math.max(yb, y * g + g); xa2 = Math.min(xa2, x * g); xb2 = Math.max(xb2, x * g + g); }
        return yb < 0 || yb - ya > 2.5 * sp || n > 0.3 * (yb - ya) * (xb2 - xa2) || ya < 0.025 * H || yb > 0.975 * H ? null : [xa2, ya, xb2, yb]; };   // not the page's edge (the table beyond it)
      const head = bandBox(Math.max(0.01 * H, top - 6 * sp), top - 1.2 * sp), foot = bandBox(bot + 1.2 * sp, Math.min(0.99 * H, bot + 6 * sp));
      return { blocks: [{ L: xa, R: xb, top, bot, head, foot, sp, n: ls.length, fl: 0, fr: 0, lost: 0, side: "", frame: true }], junk, g, cw, regions: 1, lost: 0, skipped: 0 };
    }
    // a spread: each page on its own. A page may be blank, covered by a hand, or only a strip of it in the photo:
    // it is left out and the other page still made
    let regions = [[0, W]];
    const gap = gaps.filter(([a, b]) => b - a >= 0.012 * W).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
    if (r.gutterU != null) regions = [[0, r.gutterU * W], [r.gutterU * W, W]];        // the gutter line on the corner screen: two pages
    else if (gap && !self.BOOK_GUTTERONLY) { const xm = (gap[0] + gap[1]) / 2; regions = [[0, xm], [xm, W]]; }
    const pad = 0.4 * r.xh, blocks = [], why = [], fails = [];
    for (const [ra, rb] of regions) {
      const out = pageBlock(ra, rb);
      if (out.why) { why.push(out.why); fails.push([ra, rb]); } else blocks.push(out);
    }
    if (!blocks.length) {
      // 책스캔 is for books only: a page without running text (a chart, a coloured page, tables) is still a page of
      // the book, laid out by its ink; a blank page or one under a hand is left out
      const ref = { top: 0.06 * H, bot: 0.94 * H, sp: 3 * r.xh, L: 0.1 * W, R: 0.9 * W };
      for (const [ra, rb] of regions) { const bx = boxBlock(ra, rb, ref, regions.length === 1); if (bx.why) why.push(bx.why); else blocks.push(bx); }
      if (!blocks.length) return { why: why.join(" / ") };
      return { blocks, junk, g, cw, regions: regions.length, lost: 0, skipped: regions.length - blocks.length, why: why.join(" / ") };
    }
    // the other page of a spread that is not plain text (tables, a figure, a short page): the book is known from
    // its partner, so the page is kept, its block taken from its ink; a blank page or one under a hand is left out
    if (regions.length === 2 && blocks.length === 1 && fails.length === 1) {
      const bx = boxBlock(fails[0][0], fails[0][1], blocks[0]);
      if (bx.why) why[0] += " · " + bx.why; else { blocks.push(bx); blocks.sort((a, b) => a.L - b.L); why.length = 0; }
    }
    return { blocks, junk, g, cw, regions: regions.length, lost: Math.max(...blocks.map((b) => b.lost)), skipped: regions.length - blocks.length, why: why.join(" / ") };

    function boxBlock(ra, rb, ref, alone) {
      const side0 = alone ? "" : ra === 0 ? "L" : "R", x0 = ra + (ra === 0 ? 0.02 * W : 0.005 * W), x1 = rb - (rb >= W - 1 ? 0.02 * W : 0.005 * W);
      const y0 = Math.max(0.02 * H, ref.top - 6 * ref.sp), y1 = Math.min(0.98 * H, ref.bot + 6 * ref.sp);
      // columns: runs of ink; the biggest, joined with its neighbours across gaps under 6 % of the width (table
      // columns, a figure beside text) unless the neighbour runs into the page's outer edge (page stack, a thumb)
      const runs = []; let cur = null;
      for (let x = x0; x + g <= x1; x += g) { const c = inkAt(x, x + g, y0, y1) / ((y1 - y0) * g), on = c > 0.004 && c < 0.35;   // not a page edge or the gutter's dark line
        if (on) { if (cur && x - cur[1] <= 2.5 * r.xh) { cur[1] = x + g; cur[2] += c; } else { cur = [x, x + g, c]; runs.push(cur); } } }
      // only a page with nothing on it is left out: a few words, a page number alone, still make it a page
      let any = 0; for (const q of runs) for (let y = y0 / g | 0; y < y1 / g; y++) for (let x = q[0] / g | 0; x < q[1] / g; x++) if (cell[y * cw + x] > 2) any += cell[y * cw + x];
      if (!runs.length || any < 2 * r.xh * r.xh) return { why: side0 + "blank" };
      let k = runs.reduce((bi, q, i) => q[2] > runs[bi][2] ? i : bi, 0), a = k, b = k;
      const edge = (q) => q[0] <= x0 + g || q[1] >= x1 - g;
      while (a > 0 && runs[a][0] - runs[a - 1][1] < 0.06 * W && !edge(runs[a - 1])) a--;
      while (b < runs.length - 1 && runs[b + 1][0] - runs[b][1] < 0.06 * W && !edge(runs[b + 1])) b++;
      const xa = runs[a][0], xb = runs[b][1];
      // rows: the ink in those columns, around the partner's block (the two blocks stand at the same height)
      let top = Infinity, bot = -1; for (let y = y0; y < y1; y += g) if (inkAt(xa, xb, y, y + g) > 0.002 * (xb - xa) * g) { top = Math.min(top, y); bot = Math.max(bot, y + g); }
      if (bot < 0 || xb - xa < 2.5 * r.xh) return { why: side0 + "blank" };   // a speck, the page's edge or the gutter's line is no writing
      // writing fills its rows (a word is many cells wide); a lone line, a page's edge, crosses each row in a cell or two
      const perRow = []; for (let y = top / g | 0; y < bot / g; y++) { let n = 0; for (let x = xa / g | 0; x < xb / g; x++) if (cell[y * cw + x] > 2) n++; if (n) perRow.push(n); }
      if (!perRow.length || percentile(perRow, 90) < 4) return { why: side0 + "blank (a line only)" };
      // a hand or a dark object over the page: many solid cells
      let solid = 0, all = 0; for (let y = top / g | 0; y < bot / g; y++) for (let x = xa / g | 0; x < xb / g; x++) { all++; if (cell[y * cw + x] >= 14) solid++; }
      if (solid > 0.3 * all) return { why: `${side0}covered (${(100 * solid / all).toFixed(0)}% solid)` };   // mostly under a hand
      return { L: xa, R: xb, top, bot, head: null, foot: null, sp: ref.sp, n: 0, fl: 0, fr: 0, lost: 0, side: side0, box: true };
    }
    function pageBlock(ra, rb) {
      const side0 = regions.length === 2 ? (ra === 0 ? "L" : "R") : "";
      const ls = L0.filter((l) => l.x0 >= ra - 2 && l.x1 <= rb + 2);
      if (fewLines || ls.length < 6) return { why: `${side0}${inkAt(ra + 0.05 * W, rb - 0.05 * W, 0.08 * H, 0.92 * H) < 0.002 * (rb - ra) * H ? "blank" : "few lines " + ls.length}` };
      const mode = (vals) => { const bw = 0.004 * W, h2 = new Map(); for (const v of vals) { const k = Math.round(v / bw); h2.set(k, (h2.get(k) || 0) + 1 + 0.5 * ((h2.get(k - 1) || 0) > 0) + 0.5 * ((h2.get(k + 1) || 0) > 0)); } let bk = 0, bn = -1; for (const [k, n] of h2) if (n > bn) { bn = n; bk = k; } const near = vals.filter((v) => Math.abs(v - bk * bw) <= 0.012 * W); return [median(near), near.length / vals.length]; };
      const [Lx, fl] = mode(ls.map((l) => l.x0)), [Rx, fr] = mode(ls.map((l) => l.x1));
      if (fl < 0.4 || fr < 0.3 || Rx - Lx < 0.25 * (rb - ra)) return { why: `${side0}not justified (${fl.toFixed(2)}, ${fr.toFixed(2)})` };
      const body = ls.filter((l) => l.x0 >= Lx - 0.03 * W && l.x1 <= Rx + 0.03 * W).sort((a, b) => a.y - b.y);
      const sp = median(body.slice(1).map((l, i) => l.y - body[i].y).filter((v) => v > 0)) || 3 * r.xh, hh = median(body.map((l) => l.h));
      // running text: the ink along a line is unbroken but for word spaces (a table's rows, a list of figures in
      // columns, are mostly gaps)
      const fill = median(body.map((l) => { let on = 0, n = 0; const y0 = l.y - 0.35 * hh, y1 = l.y + 0.35 * hh;
        for (let x = l.x0; x + g <= l.x1; x += g) { n++; if (inkAt(x, x + 3 * g, y0, y1) > 0) on++; } return n ? on / n : 0; }));
      if (fill < (self.BOOK_FILL || 0.75)) return { why: `${side0}not running text (fill ${fill.toFixed(2)})` };
      // rows of ink in the block's columns: the body runs on through gaps up to 3 line spacings (figures, headings)
      const rowInk = (y) => inkAt(Lx, Rx, y, y + g) > 0.002 * (Rx - Lx) * g;
      let top = body[0].y - 0.7 * hh, bot = body[body.length - 1].y + 0.7 * hh;
      for (let y = top - g; y > 0.02 * H; y -= g) { let any = false; for (let k = 0; k < 3 * sp && y - k > 0; k += g) if (rowInk(y - k)) { any = true; break; } if (!any) break; if (rowInk(y)) top = y; }
      for (let y = bot + g; y < 0.98 * H; y += g) { let any = false; for (let k = 0; k < 3 * sp && y + k < H; k += g) if (rowInk(y + k)) { any = true; break; } if (!any) break; if (rowInk(y)) bot = y + g; }
      // the block's sides from the ink in its rows: from the commonest line start / end outwards while the columns
      // still hold ink (a paragraph set flush left when the commonest start is a bullet's indent; the first letters
      // squeezed into the gutter), across gaps up to 2.5 x-heights, never into a solid band (page edge, gutter shadow)
      const rows = Math.max(1, (bot - top) / g), colAt = (x) => inkAt(x, x + g, top, bot) / (rows * g * g);
      const side = (x0, dir) => { let last = x0, gapN = 0; const lim = 0.1 * W, gmax = Math.max(2 * g, 2.5 * r.xh);
        for (let k = 0; k < lim; k += g) { const xx = x0 + dir * k; if (xx < ra || xx + g > rb) break; const c = colAt(xx); if (c > 0.6) break;
          if (c > 0.004) { last = dir < 0 ? xx : xx + g; gapN = 0; } else if ((gapN += g) > gmax) break; }
        return last; };
      const xa = Math.min(Lx, side(Lx, -1)), xb = Math.max(Rx, side(Rx - g, 1));
      // a running head above, a page number below: light ink (text, not a dark wedge of the desk or the page edge)
      // over the block's columns, within 6 line spacings of it and set apart from it
      const bandBox = (y0, y1) => { let ya = Infinity, yb = -1, xa2 = Infinity, xb2 = -1, ink = 0;
        for (let y = Math.max(0, y0 / g | 0); y < Math.min(ch, y1 / g); y++) for (let x = Math.max(0, (xa - 0.02 * W) / g | 0); x < Math.min(cw, (xb + 0.02 * W) / g); x++) if (cell[y * cw + x] > 2) { ink += cell[y * cw + x]; ya = Math.min(ya, y * g); yb = Math.max(yb, y * g + g); xa2 = Math.min(xa2, x * g); xb2 = Math.max(xb2, x * g + g); }
        return yb < 0 || yb - ya > 2.5 * sp || ink > 0.3 * (yb - ya) * (xb2 - xa2) ? null : [xa2, ya, xb2, yb]; };
      const head = bandBox(Math.max(0.01 * H, top - 6 * sp), top - 1.2 * sp), foot = bandBox(bot + 1.2 * sp, Math.min(0.99 * H, bot + 6 * sp));
      // nothing may be lost: a book page holds nothing outside its block, head and number (a form, a letter with a
      // logo or a stamp, a page of boxes does; so does a hand over the page), so the ink left outside them, above
      // and below the block in its own columns, must be a sliver of the ink inside
      const keep = [[xa - pad, top - pad, xb + pad, bot + pad]]; for (const x of [head, foot]) if (x) keep.push([x[0] - pad, x[1] - pad, x[2] + pad, x[3] + pad]);
      let inside = 0, outside = 0;
      for (let y = Math.round(0.03 * ch); y < Math.round(0.97 * ch); y++) for (let x = Math.max(0, (xa - 0.02 * W) / g | 0); x < Math.min(cw, (xb + 0.02 * W) / g); x++) {
        const n = cell[y * cw + x]; if (!n) continue; const X = x * g + g / 2, Y = y * g + g / 2;
        if (keep.some(([a, b2, c, d]) => X >= a && X <= c && Y >= b2 && Y <= d)) inside += n; else outside += n; }
      const lost = outside / Math.max(1, inside);
      if (lost > (self.BOOK_LOST || 0.03)) return { why: `${side0}ink outside the block ${(100 * lost).toFixed(1)}%` };
      return { L: xa, R: xb, top, bot, head, foot, sp, n: body.length, fl: +fl.toFixed(2), fr: +fr.toFixed(2), fill: +fill.toFixed(2), lost, side: side0 };
    }
  }
  D3.bookBlocks = bookBlocks;
  function bookPages(r, found) {
    // the paper: A4 for now (self.BOOK_PAPER = [w, h] in mm for A5, 신국판 …); the text block centred on it with even margins
    const { W, H, ng, tru } = r, blocks = found.blocks, paper = self.BOOK_PAPER || [210, 297], m = self.BOOK_MARGIN || 0.12;
    // the text pages set the frame; a page kept by its ink (tables, a figure) keeps its place relative to its partner
    const refs = blocks.some((b) => !b.box) ? blocks.filter((b) => !b.box) : blocks, ref0 = refs[0];
    let bwRef = Math.max(...refs.map((b) => b.R - b.L)), bhRef = Math.max(...refs.map((b) => b.bot - b.top));
    // no page of running text to set the frame (a chart, a few words): the paper as wide as the page photographed
    if (refs.every((b) => b.box)) { const pw = W / (found.regions || 1);
      if (r.refBlockFrac && found.regions === 1) bwRef = r.refBlockFrac * W;         // the partner page's block, as wide in this page as in its own
      else if (bwRef < 0.72 * pw) bwRef = 0.72 * pw; }
    const up = Math.max(0, ...blocks.map((b) => b.head ? b.top - b.head[1] : 0)), down = Math.max(0, ...blocks.map((b) => b.foot ? b.foot[3] - b.bot : 0));
    // a narrow block (a table's column, a few words) does not shrink the paper: it stays as wide as the page it is on
    const pw0 = W / (found.regions || 1), Pw = Math.round(bwRef < 0.5 * pw0 ? Math.max(bwRef / (1 - 2 * m), 0.85 * pw0) : bwRef / (1 - 2 * m)), Ph = Math.round(Pw * paper[1] / paper[0]), mg = m * Pw;     // the same margin (in mm) on all four sides
    let sc = Math.min(1, (Ph - 2 * mg) / bhRef);                                                           // a tall block: smaller, so the margins stay even
    const oyFor = (s) => (Ph - bhRef * s) / 2;
    while (sc > 0.3 && (oyFor(sc) - up * sc < 0.3 * mg || oyFor(sc) + (bhRef + down) * sc > Ph - 0.3 * mg)) sc *= 0.97;   // head and number stay on the paper
    const pad = 0.4 * r.xh, JK = self.BOOK_KEEPEDGE ? null : found.junk, JG = found.g, JW = found.cw;
    return blocks.map((b) => {
      // facing pages of a book carry text blocks of one width: a page the photo shows a little smaller (farther
      // from the camera, the model's scale not quite even) is brought to its partner's size - the letters match
      const twoText = blocks.length === 2 && blocks.every((x) => !x.box);
      const fit = twoText ? bwRef / Math.max(1, b.R - b.L) : 1, scP = Math.min(sc * (fit > 0.8 && fit < 1.25 ? fit : 1), (Ph - oyFor(sc) - 0.3 * mg) / Math.max(1, b.bot - b.top));
      // a page kept by its ink beside a text page: a few lines start where its partner's lines start; a lone figure
      // or a title is centred
      const bw = b.R - b.L, ox = b.box && refs !== blocks && bw < 0.98 * bwRef && bw >= 0.5 * bwRef ? (Pw - bwRef * sc) / 2 : (Pw - bw * scP) / 2, oy = b.box ? Math.min(Math.max(0.3 * mg, oyFor(sc) + (b.top - ref0.top) * scP), Ph - 0.3 * mg - (b.bot - b.top) * scP) : oyFor(sc), N = Pw * Ph, ng2 = new Float32Array(N).fill(1), tru2 = tru ? new Uint8ClampedArray(4 * N).fill(255) : null;
      const rects = [[b.L - pad, b.top - pad, b.R + pad, b.bot + pad]]; for (const x of [b.head, b.foot]) if (x) rects.push([x[0] - pad, x[1] - pad, x[2] + pad, x[3] + pad]);
      for (const [x0, y0, x1, y1] of rects) {
        const X0 = Math.max(0, Math.floor(ox + (x0 - b.L) * scP)), X1 = Math.min(Pw, Math.ceil(ox + (x1 - b.L) * scP)), Y0 = Math.max(0, Math.floor(oy + (y0 - b.top) * scP)), Y1 = Math.min(Ph, Math.ceil(oy + (y1 - b.top) * scP));
        for (let y = Y0; y < Y1; y++) { const sy = (y - oy) / scP + b.top; if (sy < 0 || sy > H - 1.001) continue; const j = sy | 0, ty = sy - j;
          for (let x = X0; x < X1; x++) { const sx = (x - ox) / scP + b.L; if (sx < 0 || sx > W - 1.001) continue; const i = sx | 0, tx = sx - i, o = j * W + i;
            if (JK && JK[((j / JG) | 0) * JW + ((i / JG) | 0)]) continue;                  // an edge or a curl run in from the border: left white
            const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty, k = y * Pw + x;
            ng2[k] = ng[o] * w00 + ng[o + 1] * w10 + ng[o + W] * w01 + ng[o + W + 1] * w11;
            if (tru2) for (let c = 0; c < 3; c++) tru2[4 * k + c] = tru[4 * o + c] * w00 + tru[4 * (o + 1) + c] * w10 + tru[4 * (o + W) + c] * w01 + tru[4 * (o + W + 1) + c] * w11; } }
      }
      const book = { sc: +scP.toFixed(3), paper, block: [Math.round(b.L), Math.round(b.top), Math.round(b.R), Math.round(b.bot)], head: !!b.head, foot: !!b.foot };
      if (!self.BOOK_A4PAGE) {                                 // 저장은 덩어리(본문 + 머리말·쪽 번호)만: 종이에서 잘라 냄, 맞춤 값(blk)을 실음
        let ux0 = Pw, uy0 = Ph, ux1 = 0, uy1 = 0;
        for (const [x0, y0, x1, y1] of rects) { ux0 = Math.min(ux0, Math.max(0, Math.floor(ox + (x0 - b.L) * scP))); ux1 = Math.max(ux1, Math.min(Pw, Math.ceil(ox + (x1 - b.L) * scP))); uy0 = Math.min(uy0, Math.max(0, Math.floor(oy + (y0 - b.top) * scP))); uy1 = Math.max(uy1, Math.min(Ph, Math.ceil(oy + (y1 - b.top) * scP))); }
        const cw2 = ux1 - ux0, ch2 = uy1 - uy0;
        if (cw2 > 8 && ch2 > 8) {
          const ng3 = new Float32Array(cw2 * ch2), tru3 = tru2 ? new Uint8ClampedArray(4 * cw2 * ch2) : null;
          for (let y = 0; y < ch2; y++) { ng3.set(ng2.subarray((y + uy0) * Pw + ux0, (y + uy0) * Pw + ux1), y * cw2); if (tru3) tru3.set(tru2.subarray(4 * ((y + uy0) * Pw + ux0), 4 * ((y + uy0) * Pw + ux1)), 4 * y * cw2); }
          if (tru3) for (let i = 3; i < tru3.length; i += 4) tru3[i] = 255;
          const tw = Math.round((twoText && fit > 0.8 && fit < 1.25 ? b.R - b.L : bwRef) * scP);
          book.blk = { W: cw2, H: ch2, tw: Math.max(1, tw), fl: b.box ? null : Math.max(0, Math.round(oy - uy0)), k: b.box ? "ink" : "text", xh: r.xh > 0 ? +(r.xh * scP).toFixed(1) : null };
          return { W: cw2, H: ch2, ng: ng3, nc: null, black: r.black, xh: r.xh * scP, rows: r.rows, guides: { rulesH: [], tlines: [], rulesV: [] }, tru: tru3, book };
        }
      }
      return { W: Pw, H: Ph, ng: ng2, nc: null, black: r.black, xh: r.xh * scP, rows: r.rows, guides: { rulesH: [], tlines: [], rulesV: [] }, tru: tru2, book };
    });
  }
  /* 책 (as shown): the region scanned is the page's content as it was boxed on the corner screen - it goes on the paper
     as it is, centred, with even margins. The paper is as wide as the widest text box of the spread plus its margins
     (o.refPaperPhoto, photo px; o.pxPhoto: photo px per px of this result), so facing pages come out at one size */
  D3.bookExact = function (r, o = {}) {
    if (!r || (!r.ng && !r.tru)) return null;
    const { W, H } = r, paper = self.BOOK_PAPER || [210, 297], m = self.BOOK_MARGIN || 0.12;
    let ng = r.ng, tru = r.tru;
    if (!ng) { ng = new Float32Array(W * H); for (let i = 0; i < W * H; i++) ng[i] = (0.299 * tru[4 * i] + 0.587 * tru[4 * i + 1] + 0.114 * tru[4 * i + 2]) / 255; }
    let Pw = o.refPaperPhoto && o.pxPhoto ? o.refPaperPhoto / o.pxPhoto : W / (1 - 2 * m);
    Pw = clamp(Pw, 0.5 * W, 8 * W); let Ph = Pw * paper[1] / paper[0];
    const f = (o.outLong || Math.min(3600, Math.max(Pw, Ph))) / Math.max(Pw, Ph); Pw = Math.round(Pw * f); Ph = Math.round(Ph * f);   // every page the same size in px
    const mg = m * Pw, sc = f * Math.min(1, (Pw - 2 * mg) / (W * f), (Ph - 2 * mg) / (H * f)), ox = (Pw - W * sc) / 2, oy = (Ph - H * sc) / 2;
    const N = Pw * Ph, ng2 = new Float32Array(N).fill(1), tru2 = tru ? new Uint8ClampedArray(4 * N).fill(255) : null;
    const X0 = Math.max(0, Math.floor(ox)), X1 = Math.min(Pw, Math.ceil(ox + W * sc)), Y0 = Math.max(0, Math.floor(oy)), Y1 = Math.min(Ph, Math.ceil(oy + H * sc));
    for (let y = Y0; y < Y1; y++) { const sy = clamp((y + 0.5 - oy) / sc - 0.5, 0, H - 1.001), j = sy | 0, ty = sy - j;
      for (let x = X0; x < X1; x++) { const sx = clamp((x + 0.5 - ox) / sc - 0.5, 0, W - 1.001), i = sx | 0, tx = sx - i, o2 = j * W + i, k = y * Pw + x;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        ng2[k] = ng[o2] * w00 + ng[o2 + 1] * w10 + ng[o2 + W] * w01 + ng[o2 + W + 1] * w11;
        if (tru2) { tru2[4 * k + 3] = 255; for (let c = 0; c < 3; c++) tru2[4 * k + c] = tru[4 * o2 + c] * w00 + tru[4 * (o2 + 1) + c] * w10 + tru[4 * (o2 + W) + c] * w01 + tru[4 * (o2 + W + 1) + c] * w11; } } }
    D3.bookLog = { exact: true, sc: +sc.toFixed(3), paper: [Pw, Ph], box: [W, H] };
    return { W: Pw, H: Ph, ng: ng2, nc: null, black: r.black || 0.3, xh: (r.xh || 20) * sc, rows: r.rows || [{}], guides: { rulesH: [], tlines: [], rulesV: [] }, tru: tru2, book: { sc: +sc.toFixed(3), paper, exact: true } };
  };
  D3.book = function (r) {
    if (!r || r.photo || !r.ng || self.NO_BOOK) return null;
    // 책스캔 is for books only: every page is taken as a book page (BOOK_NEEDBEND: only bent ones, as before)
    if (self.BOOK_NEEDBEND && !(D3.log && (D3.log.kind === "v" || D3.log.kind === "u"))) { D3.bookLog = { why: "flat" }; return null; }
    const f = bookBlocks(r); D3.bookLog = f.blocks ? { pages: f.blocks.length, skipped: f.skipped, why: f.why || undefined, lost: +(100 * f.lost).toFixed(2), blocks: f.blocks.map((b) => ({ L: Math.round(b.L), R: Math.round(b.R), top: Math.round(b.top), bot: Math.round(b.bot), head: !!b.head, foot: !!b.foot, n: b.n, fl: b.fl, fr: b.fr, fill: b.fill, side: b.side, box: b.box || undefined })) } : { why: f.why };
    if (!f.blocks) return null;
    return bookPages(r, f);
  };

  /* the scan: the sheet as set, unrolled from the photo at its own resolution, then the 문서 passes on what is left.
     A flat sheet is the 문서 engine itself (the plane frame adds nothing to it). */
  self.runScan3D = async function (srcCanvas, corners, longSide, progress, an) {
    const T0 = performance.now(), tm = {}; let t;
    if (!an) { progress(8, "종이 모양 살피는 중"); an = await D3.analyze(srcCanvas, corners, { step: (msg) => progress(30, msg) }); }
    D3.model = null; D3.photoSize = [an.PW, an.PH];
    if (an.photo || (an.kind === "flat" && !self.D3_FLAT3D)) {
      D3.log = { kind: "flat", photo: !!an.photo, err: an.err, via: "문서" };
      const r = await runScan2D(srcCanvas, corners, longSide, (p, msg) => progress(Math.max(35, p), msg), { noOrient: true });
      const g = (an.pins || []).filter((p) => p.gut);
      if (g.length && !an.photo) { const q = corners, us = g.map((p) => { const a = p.side === 2 ? q[3] : q[0], b = p.side === 2 ? q[2] : q[1], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1; return ((p.px - a[0]) * (b[0] - a[0]) + (p.py - a[1]) * (b[1] - a[1])) / L2; });
        const u = us.reduce((a, b) => a + b, 0) / us.length; if (u > 0.2 && u < 0.8) r.gutterU = u; }
      D3.log.total = Math.round(performance.now() - T0); return r;
    }
    progress(40, "종이 펴는 중"); await nextFrame();
    // the photo at its own resolution (as in 문서), the sheet scaled to it
    let src = srcCanvas, k = 1;
    if (srcCanvas === ST.src && ST.img && !self.NO_FULLRES) {
      const im = ST.img, fr = Math.min(1, 4096 / Math.max(im.naturalWidth, im.naturalHeight)), r = ST.rot % 360;
      const w = Math.round(im.naturalWidth * fr), h = Math.round(im.naturalHeight * fr);
      if (Math.max(w, h) > Math.max(srcCanvas.width, srcCanvas.height) * 1.05) {
        const c = document.createElement("canvas"); c.width = (r % 180) ? h : w; c.height = (r % 180) ? w : h;
        const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(r * Math.PI / 180); ctx.drawImage(im, -w / 2, -h / 2, w, h);
        k = c.width / srcCanvas.width; src = c;
      }
    }
    const rgba = CV.imread(src), photo = new CV.Mat(); CV.cvtColor(rgba, photo, CV.COLOR_RGBA2RGB); rgba.delete();
    if (src !== srcCanvas) src.width = src.height = 1;
    const m = an.m.clone(); m.f *= k; m.cx *= k; m.cy *= k; if (m.corr) m.corr = m.corr.map((v) => [v[0] * k, v[1] * k]); if (m.sideCorr) m.sideCorr = m.sideCorr.map((a) => a && a.map((v) => [v[0] * k, v[1] * k]));
    // paper colour for what falls outside the photo
    const P0 = photo.data, pr = [], pg = [], pb = []; for (let i = 0; i < photo.rows * photo.cols; i += 97) { pr.push(P0[3 * i]); pg.push(P0[3 * i + 1]); pb.push(P0[3 * i + 2]); }
    const paper = new CV.Scalar(percentile(pr, 85), percentile(pg, 85), percentile(pb, 85), 255);
    const [Wp, Hp] = m.size(), s = longSide / Math.max(Wp, Hp), W = Math.round(Wp * s), H = Math.round(Hp * s);
    t = performance.now(); const mp = pageMaps(m, W, H, s), cur = new CV.Mat(); CV.remap(photo, cur, mp.MX, mp.MY, CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); tm.render = performance.now() - t;
    del(mp.MX, mp.MY, photo);
    D3.model = an.m;
    const zs = []; for (let j = 0; j <= 20; j++) zs.push(m.at(j / 20, 0).X[2]);
    D3.log = { kind: an.kind, err: an.err, med: an.med, n: an.n, La: Math.round(m.La), depth: Math.round((Math.max(...zs) - Math.min(...zs)) / k), f: Math.round(an.f), f35: ST.f35 || null, pins: (an.pins || []).length, analysis: an.times };
    // what is left (a crease, a corner lifting, the lines' own small waves): the 문서 passes on the unrolled page
    const rgbaO = new CV.Mat(); CV.cvtColor(cur, rgbaO, CV.COLOR_RGB2RGBA); cur.delete();
    const cv2 = document.createElement("canvas"); CV.imshow(cv2, rgbaO); rgbaO.delete();
    t = performance.now();
    const r = await runScan2D(cv2, [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], longSide, (p, msg) => progress(50 + Math.round(p * 0.48), msg), { noOrient: true });
    tm.polish = performance.now() - t; cv2.width = cv2.height = 1;
    D3.log.polish = { cv: self.CV_LOG && self.CV_LOG.mode, flat: self.FLAT_LOG && self.FLAT_LOG.kept };
    D3.log.times = Object.fromEntries(Object.entries(tm).map(([k2, v]) => [k2, Math.round(v)])); D3.log.total = Math.round(performance.now() - T0);
    r.gutterU = gutterU(an, an.m); if (r.gutterU != null) D3.log.gutterU = +r.gutterU.toFixed(3);
    return r;
  };
  // where the gutter line set on the corner screen falls across the unrolled sheet (0 = its left side, 1 = right)
  function gutterU(an, m) {
    const g = (an.pins || []).filter((p) => p.gut); if (!g.length || !m) return null;
    const us = g.map((p) => { let bu = 0, bd = Infinity; for (let k = 0; k <= 400; k++) { const sv = k / 400, e = D3.edgeAt(m, p.side, sv), d = Math.hypot(e[0] - p.px, e[1] - p.py); if (d < bd) { bd = d; bu = p.side === 2 ? 1 - sv : sv; } } return bu; });
    const u = us.reduce((a, b) => a + b, 0) / us.length; return u > 0.2 && u < 0.8 ? u : null;
  }
  D3.gutterU = gutterU;

  D3.Sheet = Sheet; S3.rod = rod; S3.mm3 = mm3;
  /* EXIF: FocalLengthIn35mmFilm (0xA405) from a JPEG, or null */
  S3.exifF35 = function (buf) {
    try {
      const v = new DataView(buf); if (v.getUint16(0) !== 0xFFD8) return null;
      let o = 2;
      while (o + 4 < v.byteLength) {
        const m = v.getUint16(o), len = v.getUint16(o + 2);
        if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
          const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = (p) => v.getUint16(t + p, le), u32 = (p) => v.getUint32(t + p, le);
          const ifd = (p, want) => { const n = u16(p); for (let i = 0; i < n; i++) { const e = p + 2 + 12 * i; if (u16(e) === want) return e; } return -1; };
          const e0 = ifd(u32(4), 0x8769); if (e0 < 0) return null;
          const e1 = ifd(u32(e0 + 8), 0xA405); if (e1 < 0) return null;
          const val = u16(e1 + 8); return val > 5 && val < 400 ? val : null;
        }
        if ((m & 0xFF00) !== 0xFF00) break; o += 2 + len;
      }
    } catch (e) {}
    return null;
  };
  if (self.openPhoto) { const op = self.openPhoto; self.openPhoto = async (file) => { try { ST.f35 = S3.exifF35(await file.arrayBuffer()); } catch (e) { ST.f35 = null; } return op(file); }; }
  const runScan2D = self.runScan;                        // the 문서 engine, used for the finishing passes
  if (self.MODE3D) self.runScan = self.runScan3D;
})();


function bookOutline(src, oq, blocks) {
  const tb = (blocks || []).filter((b) => b.kind === "text" && b.q && !b.inv); if (!tb.length || !CV) return null;
  const ownL = blocks[0].kind === "text" && blocks[0].q ? blocks[0] : null, ownR = blocks[blocks.length - 1].kind === "text" && blocks[blocks.length - 1].q ? blocks[blocks.length - 1] : null;   // 바깥 옆 변은 그쪽 쪽의 글 상자가 있을 때만
  const rgba = CV.imread(src), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete();
  const D0 = Math.max(rgb.cols, rgb.rows), sc = Math.min(1, 1000 / D0), sm = new CV.Mat(); rsz(rgb, sm, sc); rgb.delete();
  const bl = new CV.Mat(); CV.GaussianBlur(sm, bl, new CV.Size(5, 5), 0); sm.delete(); const lab = new CV.Mat(); CV.cvtColor(bl, lab, CV.COLOR_RGB2Lab); bl.delete();
  const W = lab.cols, H = lab.rows, Lb = lab.data.slice(), D = Math.max(W, H); lab.delete();
  const at = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [Lb[i] * 0.6, Lb[i + 1], Lb[i + 2]]; };
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Q = (q) => q.map((p) => [p[0] * sc, p[1] * sc]);
  const log = { sides: [], n: [] }, mOff = Math.max(4, Math.round(0.006 * D));
  // 쪽마다 종이 색: 글 상자 안의 밝은 쪽 40 % (글줄 사이·여백)
  const paperOf = (q) => { const S = []; for (let u = 0.06; u < 0.96; u += 0.06) for (let v = 0.04; v < 0.98; v += 0.025) S.push(at((q[0][0] * (1 - u) + q[1][0] * u) * (1 - v) + (q[3][0] * (1 - u) + q[2][0] * u) * v, (q[0][1] * (1 - u) + q[1][1] * u) * (1 - v) + (q[3][1] * (1 - u) + q[2][1] * u) * v));
    const Ls = S.map((s) => s[0]).sort((a, b) => a - b), cut = Ls[Math.floor(0.6 * Ls.length)], br = S.filter((s) => s[0] >= cut), p = [0, 1, 2].map((k) => median(br.map((s) => s[k])));
    return { p, tol: Math.max(9, 2.5 * percentile(br.map((s) => dist(s, p)), 80)), tc: Math.max(4, 2.5 * percentile(br.map((s) => Math.hypot(s[1] - p[1], s[2] - p[2])), 80)) }; };   /* (tc: 종이 색조(밝기 뺀 색)의 너비) */
  const B = tb.map((b) => { const q = Q(b.q); return { q, c: [0, 1].map((j) => q.reduce((a, p) => a + p[j], 0) / 4), pp: paperOf(q), b }; });
  // 한 점에서 바깥으로: 여백(종이) 위에서 시작해(상자 선이 이미 종이 밖이면 안쪽으로 물러나 종이를 찾고) 종이 색이 끝나는 곳까지
  const walk = (b, p0, n) => { let o0 = null; const lim = 0.12 * Math.hypot(b.q[2][0] - b.q[0][0], b.q[2][1] - b.q[0][1]), xS = Math.max(4, ((b.b.lines && b.b.lines.xh) || 0.012 * D / sc) * sc), P0 = b.pp.p;
    if (!self.BO_START_OLD) for (let o = 0; o <= 1.5 * xS; o++) { const x = p0[0] + n[0] * o, y = p0[1] + n[1] * o; if (x < 1 || y < 1 || x > W - 2 || y > H - 2) break; if (dist(at(x, y), P0) < b.pp.tol) { o0 = o; break; } }
    if (o0 == null)
    for (let o = 0; o >= -lim; o--) if (dist(at(p0[0] + n[0] * o, p0[1] + n[1] * o), b.pp.p) < 2 * b.pp.tol) { o0 = o; break; }
    if (o0 == null) return null;
    if (!self.BO_START_OLD) { let bo = o0, bd = dist(at(p0[0] + n[0] * o0, p0[1] + n[1] * o0), P0); for (let o = o0 + 1; o <= o0 + xS; o++) { const dd = dist(at(p0[0] + n[0] * o, p0[1] + n[1] * o), P0); if (dd < bd) { bd = dd; bo = o; } } o0 = bo; }
    const AR = self.BO_NOJUMP ? [] : ((b.b.lines && b.b.lines.ar) || []), onRow = (x, y) => AR.some((r) => { for (let i = 0; i + 1 < r.length; i++) { const ax = r[i][0] * sc, ay = r[i][1] * sc, bx = r[i + 1][0] * sc, by = r[i + 1][1] * sc, L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2, 0, 1); if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < 1.3 * xS) return true; } return false; });
    let ref = at(p0[0] + n[0] * o0, p0[1] + n[1] * o0), last = o0, off = 0, edge = false, jumps = 0;
    /* (12-13 사용자: "그 쪽의 종이색은 이미 정해져 있잖아 - 그것과 비교") BO_PP: 그 쪽 종이 색(P0)에 가까우면 늘 종이, 서서히 변한 색(ref)은 색조가 종이 색조 안일 때만 종이.
       시작점이 글자에 반쯤 걸려 어두우면 ref를 종이 색으로 (예전: 그 어두운 점이 기준이 되어 바로 옆 깨끗한 종이에서 멈춤) */
    const PP = self.BO_PP, chr = (c) => Math.hypot(c[1] - P0[1], c[2] - P0[2]); if (PP && dist(ref, P0) > b.pp.tol) ref = P0.slice();
    for (let o = o0 + 1; ; o++) { const x = p0[0] + n[0] * o, y = p0[1] + n[1] * o; if (x < 1 || y < 1 || x > W - 2 || y > H - 2) { edge = true; last = o; break; }
      const c = at(x, y); if (PP ? (dist(c, P0) < b.pp.tol || (dist(c, ref) < b.pp.tol && (PP === 2 || chr(c) < 2 * b.pp.tc))) : dist(c, ref) < b.pp.tol) { last = o; off = 0; ref = [0, 1, 2].map((k) => 0.92 * ref[k] + 0.08 * c[k]); } else if (++off >= mOff) { if (jumps >= 3 || !onRow(x, y)) break; const need = Math.max(3, Math.round(0.5 * xS)); let run = 0, at0 = -1;
        for (let o2 = o + 1; o2 <= last + 3 * xS + need; o2++) { const x2 = p0[0] + n[0] * o2, y2 = p0[1] + n[1] * o2; if (x2 < 1 || y2 < 1 || x2 > W - 2 || y2 > H - 2) break; if (dist(at(x2, y2), P0) < b.pp.tol) { if (++run >= need) { at0 = o2 - run + 1; break; } } else run = 0; }
        if (at0 < 0) break; jumps++; o = at0 - 1; off = 0; ref = P0.slice(); } }
    return { p: [p0[0] + n[0] * last, p0[1] + n[1] * last], edge }; };
  // 변마다: 그 변을 가진 글 상자(위·아래 = 모든 쪽, 왼쪽 = 맨 왼쪽 쪽, 오른쪽 = 맨 오른쪽 쪽)의 그 변에서 14곳씩
  const E = [[0, 1], [1, 2], [3, 2], [0, 3]], lines = [];
  for (let s = 0; s < 4; s++) {
    const own = s === 3 ? B.filter((x) => x.b === ownL) : s === 1 ? B.filter((x) => x.b === ownR) : B, pts = [];
    for (const b of own) { const a = b.q[E[s][0]], e = b.q[E[s][1]], L = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1; let n = [-(e[1] - a[1]) / L, (e[0] - a[0]) / L];
      const m = [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2]; if ((m[0] - b.c[0]) * n[0] + (m[1] - b.c[1]) * n[1] < 0) n = [-n[0], -n[1]];
      for (let k = 0; k < 14; k++) { const t = 0.06 + 0.88 * k / 13, r = walk(b, [a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t], n); if (r) pts.push(r); } }
    // 직선: 가로 변은 y = a + b x, 세로 변은 x = a + b y. 가장 많은 점이 0.6 % 안에 놓이는 것, 그 점들로 다시 맞춘 뒤 종이를 깎지 않게 바깥으로
    const hor = s % 2 === 0, U = pts.filter((r) => !r.edge).map((r) => hor ? [r.p[0], r.p[1]] : [r.p[1], r.p[0]]), tol = 0.006 * D, out = s === 0 || s === 3 ? -1 : 1; let best = null;
    if (pts.length >= 6 && pts.filter((r) => r.edge).length > 0.5 * pts.length) { lines.push({ hor, a: out < 0 ? 0 : (hor ? H - 1 : W - 1), b: 0, n: pts.length, edge: true }); log.sides.push("edge"); continue; }   // 종이가 사진 밖까지
    for (let i = 0; i < U.length; i++) for (let j = i + 1; j < U.length; j++) { const du = U[j][0] - U[i][0]; if (Math.abs(du) < 0.08 * D) continue; const bb = (U[j][1] - U[i][1]) / du; if (Math.abs(bb) > 0.35) continue; const aa = U[i][1] - bb * U[i][0];
      const inl = U.filter((u) => Math.abs(u[1] - aa - bb * u[0]) < tol); if (!best || inl.length > best.length) best = inl; }
    if (!best || best.length < Math.max(5, 0.45 * U.length)) { lines.push(null); log.sides.push("keep " + (best ? best.length : 0) + "/" + U.length); continue; }
    const n = best.length, mu = best.reduce((a, u) => a + u[0], 0) / n, mv = best.reduce((a, u) => a + u[1], 0) / n; let suv = 0, suu = 0; for (const u of best) { suv += (u[0] - mu) * (u[1] - mv); suu += (u[0] - mu) ** 2; }
    const bb = suu ? suv / suu : 0, res = best.map((u) => out * (u[1] - mv - bb * (u[0] - mu))).sort((x, y) => x - y), sh = Math.max(0, res[Math.min(n - 1, Math.floor(0.9 * n))]);
    lines.push({ hor, a: mv - bb * mu + out * sh, b: bb, n }); log.sides.push(n + "/" + U.length);
  }
  // 못 잡은 변은 처음 테두리의 그 변 그대로
  const q0 = Q(oq), old = (s) => { const a = q0[E[s][0]], e = q0[E[s][1]], hor = s % 2 === 0; if (hor) { const bb = (e[1] - a[1]) / ((e[0] - a[0]) || 1e-9); return { hor, a: a[1] - bb * a[0], b: bb }; } const bb = (e[0] - a[0]) / ((e[1] - a[1]) || 1e-9); return { hor, a: a[0] - bb * a[1], b: bb }; };
  const Ln = lines.map((l, s) => l || old(s)); if (lines.every((l) => !l)) { self.OUTREF_LOG = log; return null; }
  const meet = (h, v) => { const y = (h.a + h.b * v.a) / (1 - h.b * v.b); return [v.a + v.b * y, y]; };   // y = ha + hb x, x = va + vb y
  const q2 = [meet(Ln[0], Ln[3]), meet(Ln[0], Ln[1]), meet(Ln[2], Ln[1]), meet(Ln[2], Ln[3])].map((p) => [clamp(p[0], 0, W - 1) / sc, clamp(p[1], 0, H - 1) / sc]);
  // 믿을 만한가: 글 상자의 가운데가 모두 안에 있고, 넓이가 처음의 0.45~2.2배
  const area = (q) => Math.abs(q.reduce((a, p, i) => { const r = q[(i + 1) % 4]; return a + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2, inQ = (q, p) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = q[i], e = q[(i + 1) % 4], c = (e[0] - a[0]) * (p[1] - a[1]) - (e[1] - a[1]) * (p[0] - a[0]); if (Math.abs(c) < 1e-6) continue; if (sg && Math.sign(c) !== sg) return false; sg = Math.sign(c); } return true; };
  const ar = area(q2) / Math.max(1, area(oq)); log.area = +ar.toFixed(2); log.move = q2.map((p, i) => Math.round(Math.hypot(p[0] - oq[i][0], p[1] - oq[i][1])));
  self.OUTREF_LOG = log;
  // (글 상자의 네 모서리까지 안에 있으라고 하면 안 됨: 처음 테두리가 틀려 글 상자가 종이 밖까지 잡힌 쪽이 바로 고쳐야 할 쪽 - 가운데만 봄)
  if (!(ar > 0.45 && ar < 2.2) || !tb.every((b) => inQ(q2, [0, 1].map((j) => b.q.reduce((a, p) => a + p[j], 0) / 4)))) { log.why = "not taken"; return null; }
  return q2;
}
function wipeEdge(r, textMode) {   /* (v2.7.33) textMode: 글 있는 쪽 - 글줄은 건드리지 않게, 색 있는 것(살색 등)이나 꽉 찬 검은 덩어리에서만 시작 */
  if (!r || !r.tru || r.photo || self.B2_NOWIPE) return null;
  const t0 = performance.now(), W = r.W, H = r.H, T = r.tru, NG = r.ng, cs = Math.max(4, Math.round(Math.max(W, H) / 350)), cw = Math.ceil(W / cs), ch = Math.ceil(H / cs), NC = cw * ch;
  const nS = new Uint32Array(NC), nW = new Uint32Array(NC), nK = new Uint32Array(NC), nN = new Uint32Array(NC), nC = new Uint32Array(NC);
  for (let y = 0; y < H; y++) { const cy = ((y / cs) | 0) * cw; for (let x = 0; x < W; x++) { const i = 4 * (y * W + x), R = T[i], G = T[i + 1], B = T[i + 2], L = (77 * R + 150 * G + 29 * B) >> 8, C = Math.max(R, G, B) - Math.min(R, G, B), c = cy + ((x / cs) | 0);
    nN[c]++; if (C > 40 && R > G && G > B && R - B > 40 && L > 60 && L < 235) nC[c]++;   /* (nC: 살색 - 빨강>초록>파랑) */ if (L < 200 || C > 40) nS[c]++; if (L < 240 || C > 14) nW[c]++; if (L < 150 && C < 35) nK[c]++; } }
  const strong = textMode ? (c) => nC[c] > 0.3 * nN[c] || nK[c] > 0.6 * nN[c] || nS[c] > 0.6 * nN[c] : (c) => nS[c] > 0.3 * nN[c], soft = (c) => nW[c] > 0.12 * nN[c] && nK[c] < 0.35 * nW[c], ink = (c) => nK[c] > 0.03 * nN[c];
  const off = new Uint8Array(NC), st = [];
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const d = Math.min(i, j, cw - 1 - i, ch - 1 - j); if (d > 1) continue; const c = j * cw + i;
    if ((textMode ? nC[c] > 0.4 * nN[c] : strong(c)) || (!textMode && soft(c) && nW[c] > 0.3 * nN[c]) || (!textMode && d === 0 && nW[c] > 0.15 * nN[c] && !ink(c))) { off[c] = 1; st.push(c); } }   /* (글 쪽: 색 있는 것(살색 등)에서만 시작 - 가장자리 그림자 속 글줄 보호) */
  while (st.length) { const c = st.pop(), i = c % cw, j = (c / cw) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= cw || b >= ch) continue; const c2 = b * cw + a; if (!off[c2] && (strong(c2) || soft(c2))) { off[c2] = 1; st.push(c2); } } }
  let n = 0; for (let c = 0; c < NC; c++) if (off[c]) n++;
  const log = { pct: +(n / NC * 100).toFixed(2), cells: n };
  if (n > 0.15 * NC) { log.skip = "too big"; log.ms = Math.round(performance.now() - t0); r.wipe = log; return log; }
  if (n) {
    const ring = new Uint8Array(NC), RR = self.B2_WIPERING ?? 5;   // 지운 칸 둘레: 바로 옆 한 칸은 검은 글씨만 빼고 다, 그 밖 RR칸까지는 글자 잉크가 없는 칸의 옅은 점(손가락 둘레에 흩뿌려진 살색·회색 점)
    for (let c = 0; c < NC; c++) if (off[c]) { const i = c % cw, j = (c / cw) | 0; for (let b = Math.max(0, j - RR); b <= Math.min(ch - 1, j + RR); b++) for (let a = Math.max(0, i - RR); a <= Math.min(cw - 1, i + RR); a++) { const c2 = b * cw + a; if (off[c2]) continue; const near = Math.abs(a - i) <= 1 && Math.abs(b - j) <= 1; if (near) ring[c2] = 1; else if (!ring[c2] && !ink(c2)) ring[c2] = 2; } }
    for (let c = 0; c < NC; c++) { if (!off[c] && !ring[c]) continue; const x0 = (c % cw) * cs, y0 = ((c / cw) | 0) * cs;
      for (let y = y0; y < Math.min(H, y0 + cs); y++) for (let x = x0; x < Math.min(W, x0 + cs); x++) { const p = y * W + x, i = 4 * p;
        if (ring[c]) { const R = T[i], G = T[i + 1], B = T[i + 2], L = (77 * R + 150 * G + 29 * B) >> 8, C = Math.max(R, G, B) - Math.min(R, G, B); if (L < 150 && C < 35) continue; if (ring[c] === 2 && !(L >= 150 && L < 245)) continue; }   // 둘레 칸의 검은 글씨는 둠 / 먼 둘레는 옅은 점만
        T[i] = T[i + 1] = T[i + 2] = 255; if (NG) NG[p] = 1; } }
  }
  log.ms = Math.round(performance.now() - t0); r.wipe = log; return log;
}
async function scanParts(P, oq, an, prog) {
  // 책: each page's text block unrolled on its own surface (found from its lines), the page around it carried along;
  // a page with little text on the whole sheet's surface, its block its partner's. Each becomes one page on the paper.
  let parts = null, r = null;
  // 책 2D: each page squared up by its corners, then set straight by its own lines and glyph pitch
  if (ST.mode === "3d" && !self.BOOK3D && D3.page2d && !P.blocks) { ST.corners = P.corners; ST.gutter = P.gutter; blocks2dNow(true); P.blocks = ST.blocks; }
  // 책 (2D) from the text blocks: each block carried out to its page (margins, running head, page number)
  if (ST.mode === "3d" && !self.BOOK3D && D3.page2d && P.blocks && P.blocks.length) {
    const res = [], logs = [];
    const only = P.half === "R" ? [1] : P.half === "L" ? [0] : P.blocks.map((b, k) => k);
    // what was boxed is what is scanned: each box unrolled, the rest of the page left out, then laid on the paper
    // at one size for both pages (the paper as wide as the widest text box and its margins)
    const wOf = (q) => (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2, mB = self.BOOK_MARGIN || 0.12;
    const texts = P.blocks.filter((b) => b.kind === "text" && !b.inv), refPaper = texts.length ? Math.max(...texts.map((b) => wOf(b.q))) / (1 - 2 * mB) : null;
    if (only.every((k) => P.blocks[k].kind === "blank")) throw Object.assign(new Error("blank page"), { blank: true });   // nothing on it: left out
    for (const k of only) {
      const b = P.blocks[k];
      if (b.kind === "blank") { logs.push({ why: "blank" }); continue; }
      try {
        prog(10 + 40 * k / P.blocks.length, (P.blocks.length > 1 ? (k ? "오른쪽 쪽 " : "왼쪽 쪽 ") : "") + "본문 펴는 중"); await nextFrame();
        let rk = null;
        if (b.kind === "text") { const reg = D3.blockRegion(b.q); rk = await D3.page2d(ST.src, reg.quad, ST.long, prog, { block: reg.block, shape: D3.blockOutline(b), keep: P.blocksEdited || self.NO_KEEP ? null : b.keep, lines: b.lines, inv: !!b.inv }); logs.push(D3.page2dLog);
          /* (v2.7.33 12-13 330쪽 손가락) 글 있는 쪽도 가장자리에 닿은 손가락·그림자·물체를 지움 - 글 쪽은 여백이 있어 가장자리에 닿는 것은 글이 아님. WIPE_TEXT_OFF = 안 함 */
          if (rk && self.WIPE_TEXT && !P.blocksEdited) {   /* (12-13 시험: 131쪽 그림자 속 글자까지 지워져 기본 끔 - 다음 판에서 글줄 보호와 함께) */ try { const w = wipeEdge(rk, true); if (w && logs.length) logs[logs.length - 1].wipe = w; } catch (e) { console.error(e); } } }
        else logs.push({ why: b.why || b.kind });
        const q = b.kind === "page" ? (b.page || b.q) : b.q;
        if (!rk) { rk = await runScan(ST.src, q, ST.long, prog, { noOrient: true }); if (b.kind === "page") { try { const w = wipeEdge(rk); if (w && logs.length) logs[logs.length - 1].wipe = w; } catch (e) { console.error(e); } } }   // (책: the photo is turned before, by its spread) squared up by its corners (a box round a figure, a few words)
        // 저장은 덩어리(본문 + 머리말·쪽 번호, 여백 없이) 그대로 - 책 전체 맞춤(글자 크기·칸·첫 줄)은 넘겨보기·PDF에서 (bookFit).
        // 그 맞춤에 쓰는 본문 폭: 펼침면의 넓은 본문 상자 기준 (그림·표만 있는 쪽도 옆 쪽 본문과 같은 비율로)
        if (!rk || (!rk.ng && !rk.tru)) continue;
        const px = wOf(q) / rk.W, tw = refPaper ? refPaper * (1 - 2 * mB) / px : b.page ? wOf(b.page) * (1 - 2 * mB) / px : rk.W;
        if (self.BOOK_A4PAGE) { const pk = D3.bookExact(rk, { pxPhoto: px, refPaperPhoto: refPaper || (b.page ? wOf(b.page) : null), outLong: Math.round(1.15 * ST.long) }); if (pk) res.push(pk); }   // (시험용: 예전처럼 A4 쪽으로)
        else { rk.book = { blk: blkOf(rk, tw, b.kind, b.ext) }; res.push(rk); }
      } catch (e) { console.error(e); }
    }
    self.B2_LOG = logs;
    if (res.length) { parts = res; r = res[0]; P.book = { pages: P.blocks.length, skipped: only.length - res.length, b2: logs, weak: P.blocks.map((b) => b.kind === "ink" || b.kind === "page"), blank: P.blocks.map((b) => b.kind === "blank") }; }
  }
  if (!parts && ST.mode === "3d" && !self.BOOK3D && D3.page2d) {
    const g = P.gutter && gutPins(oq, P.gutter, true).length === 2 ? P.gutter.slice().sort((a, b) => a[1] - b[1]) : null;
    // each page up to the gutter; its top and bottom on the spread's own top and bottom sides (the gutter's ends dip
    // into the fold: a page cut there would lose its first line near the gutter)
    const cross = (a, b, c, d2) => { const den = (b[0] - a[0]) * (d2[1] - c[1]) - (b[1] - a[1]) * (d2[0] - c[0]); if (Math.abs(den) < 1e-9) return null; const t2 = ((c[0] - a[0]) * (d2[1] - c[1]) - (c[1] - a[1]) * (d2[0] - c[0])) / den; return [a[0] + t2 * (b[0] - a[0]), a[1] + t2 * (b[1] - a[1])]; };
    const gt = g && (cross(oq[0], oq[1], g[0], g[1]) || g[0]), gb = g && (cross(oq[3], oq[2], g[0], g[1]) || g[1]);
    const quads = g ? [[oq[0], gt, gb, oq[3]], [gt, oq[1], oq[2], gb]] : [oq], res = [], logs = [];
    let failed = false;
    for (let k = 0; k < quads.length && !failed; k++) {
      try {
        prog(10 + 40 * k / quads.length, (quads.length > 1 ? (k ? "오른쪽 쪽 " : "왼쪽 쪽 ") : "") + "본문 펴는 중"); await nextFrame();
        const rk = await D3.page2d(ST.src, quads[k], ST.long, prog); logs.push(D3.page2dLog); res.push(rk);
        // a page with little text (a chart, a few lines, tables) beside a text page is boxed and set by its ink;
        // a page without its text block on its own fails the 2D pass
        if (!rk && !(quads.length === 2 && logs[k] && /few lines|not a text block|few body|few full/.test(logs[k].why || ""))) failed = true;
      } catch (e) { console.error(e); failed = true; }
    }
    const pages = [];
    if (!failed && res.some(Boolean)) for (let k = 0; k < quads.length; k++) {
      try {
        let rk = res[k];
        if (!rk) {                                              // squared up by its corners, its block as wide in the page as its partner's
          rk = await runScan(ST.src, quads[k], ST.long, prog, { noOrient: true }); const pl = logs[1 - k]; if (pl && pl.rho) rk.refBlockFrac = pl.rho;
        }
        const pk = D3.book(rk); if (pk && pk.length) pages.push(pk[0]);
      } catch (e) { console.error(e); }
    }
    self.B2_LOG = logs;
    if (pages.length) { parts = pages; r = pages[0]; P.book = { pages: pages.length, skipped: quads.length - pages.length, b2: logs }; }
  }
  if (!parts && ST.mode === "3d" && P.blocks && P.blocks.length && an && !an.photo && D3.renderBlock) {
    const pages = [], logs = [];
    for (let k = 0; k < P.blocks.length; k++) {
      try {
        const b = P.blocks[k], tag2 = P.blocks.length > 1 ? (k ? "오른쪽 쪽 " : "왼쪽 쪽 ") : ""; let model, region, frame;
        prog(35 + 30 * k / P.blocks.length, tag2 + "본문 펴는 중"); await nextFrame();
        if (b.kind === "mirror" || (self.BLK_PAPER && b.pg)) { if (!b.pg) continue; model = an.m; region = { u0: b.pg.ra, u1: b.pg.rb, v0: 0, v1: b.pg.Hp }; frame = { u0: b.pg.L, u1: b.pg.R, v0: b.pg.T, v1: b.pg.B }; }
        else {
          const ba = (P.bans && P.bans[k]) || D3.analyzeBlock(an, b.q); model = ba.m; const [Wb, Hb] = model.size();
          let eL = 0.12, eR = 0.12, eT = 0.18, eB = 0.18;
          if (b.pg) { const bw = b.pg.R - b.pg.L, bh = b.pg.B - b.pg.T; eL = clamp((b.pg.L - b.pg.ra) / bw, 0.03, 0.2); eR = clamp((b.pg.rb - b.pg.R) / bw, 0.03, 0.2); eT = clamp(b.pg.T / bh, 0.05, 0.18); eB = clamp((b.pg.Hp - b.pg.B) / bh, 0.05, 0.18); }
          region = { u0: -eL * Wb, u1: (1 + eR) * Wb, v0: -eT * Hb, v1: (1 + eB) * Hb }; frame = { u0: 0, u1: Wb, v0: 0, v1: Hb };
        }
        const rk = await D3.renderBlock(ST.src, model, region, frame, ST.long, prog), pk = D3.book(rk); logs.push(D3.bookLog);
        if (pk && pk.length) pages.push(pk[0]);
      } catch (e) { console.error(e); }
    }
    if (pages.length) { parts = pages; r = pages[0]; P.book = { pages: pages.length, skipped: P.blocks.length - pages.length, blocks: logs }; }
  }
  if (!parts && ST.mode === "3d" && !an && self.D3) {           // 책 2D did not hold: the surface after all
    an = await D3.analyze(ST.src, oq, { step: (msg) => prog(30, msg) }); an.rot = P.rot; an.frame0 = oq.map((p) => p.slice()); P.an = an;
  }
  if (!parts) {
    r = ST.mode === "3d" && self.runScan3D ? await self.runScan3D(ST.src, oq, ST.long, prog, an) : await runScan(ST.src, oq, ST.long, prog, { noOrient: !!P.handTurned, flat: !!P.flat, picTone: !!P.picTone });
    // a book page found on the whole sheet (no text blocks): laid out on the paper the same way
    if (ST.mode === "3d" && self.D3 && D3.book && !r.photo) { try { parts = D3.book(r); } catch (e) { console.error(e); parts = null; } }
    P.book = parts ? D3.bookLog : null;
  }
  return { parts, r, an };
}
function autoCorners(silent) {
  if (!CV || !ST.src) return;
  // 앞표지: 표지 찾기 (단순한 사각형 하나 - 종이 찾기보다 몇 배 빠름), 네 변이 덜 또렷하면 종이 찾기로
  const cov = ST.mode !== "3d" && ST.imgPage && (ST.imgPage.flat || ST.imgPage.picTone) && !self.NO_COVERQ ? coverQuadSafe(ST.src) : null;   // (그림인 쪽 - 평평한 그림이든 [그림]으로 바꾼 쪽이든 - 은 표지 찾기부터)
  const picP = ST.mode !== "3d" && ST.imgPage && ST.imgPage.flat;   // 그림인 쪽: 모서리 다듬기(테두리 따라가기)
  if (cov) { cornersSet(picP ? picWalkSafe(ST.src, cov) : cov, false, true, silent); return; }
  const CL = self.CORNER_L ?? 0, small = ST.mode !== "3d" && CL && ST.img && Math.max(ST.src.width, ST.src.height) > CL * 1.05 ? cornerCopy(CL) : null;
  const rgba = CV.imread(small || ST.src), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete();
  const ks = small ? ST.src.width / small.width : 1;           // copy px -> working-copy px
  let q;
  try { const r = detectPaper(rgb); q = r.corners; ST.uncertain = !q || r.info.uncertain; } catch (e) { console.error(e); q = null; ST.uncertain = true; }
  self.SPREAD_LOG = null;
  let gut = null;
  if (q && ST.mode === "3d" && !self.NO_SPREAD) {                      // 책스캔: both pages of an open book
    try { const q0 = orderQuad(q), sq = spreadQuad(rgb, q0); if (sq) q = sq; else if (self.SPREAD_LOG && self.SPREAD_LOG.gut) { q = q0; gut = self.SPREAD_LOG.gut; } } catch (e) { console.error(e); } }
  if (q && !self.NO_TIPS) { try { q = cornerTips(rgb, orderQuad(q), gut); } catch (e) { console.error(e); } }
  if (q && ks !== 1) q = q.map(([x, y]) => [(x + 0.5) * ks - 0.5, (y + 0.5) * ks - 0.5]);
  if (q && ST.mode === "3d" && self.BOOK_SNUG) { try { q = snugCorners(rgb, orderQuad(q)); } catch (e) { console.error(e); } }   // off: it moved sharp book corners in 1-3 %
  // 책스캔: the gutter line - the spread found by its pages, or a spread framed whole
  let gutter = null;
  if (q && ST.mode === "3d" && !self.NO_SPREAD) { try { gutter = self.SPREAD_LOG && self.SPREAD_LOG.used ? self.SPREAD_LOG.gutter : findGutter(rgb, orderQuad(q)); } catch (e) { console.error(e); } }
  rgb.delete();
  if (q && picP) q = picWalkSafe(ST.src, orderQuad(q));
  cornersSet(q, ST.uncertain, false, silent, gutter);
}
function cornersSet(q, uncertain, cover, silent, gutter) {
  const W = ST.src.width, H = ST.src.height; let msg;
  ST.found = !!q; ST.uncertain = !q || uncertain;
  if (!q) { q = [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]]; msg = "종이를 찾지 못해 사진 전체를 잡았습니다. 모서리 점을 직접 맞춰 주세요."; }
  else msg = ST.uncertain ? "종이 경계가 뚜렷하지 않아 확실하지 않습니다.\n모서리 점이나 막대 가운데를 끌어서 맞춰 주세요." : cover ? "표지를 자동으로 맞췄습니다.\n모서리 점이나 막대 가운데를 끌어서 수정할 수 있습니다." : "자동으로 맞췄습니다.\n모서리 점이나 막대 가운데를 끌어서 수정할 수 있습니다.";
  ST.corners = q.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]); ST.auto = ST.corners.map((p) => p.slice()); ST.pins = []; ST.an = null;
  ST.gutter = gutter ? gutter.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]) : null; ST.blocks = null; ST.bans = null; ST.blocksEdited = false;
  if (ST.mode === "3d" && !self.BOOK3D) { sideNow(); if (!silent) drawPreview(); blocks2dNow(false, true); }
  orientNow(silent);                                               // a book photographed sideways or upside down: turned
  if (!silent) analyzeSoon();
  if (silent) return;
  ADJN.textContent = msg; ADJN.className = ST.uncertain ? "note warn" : "note";
  drawHandles(); scheduleSnap();
}
function sideNow() {
  const P = ST.imgPage; if (ST.mode !== "3d" || self.BOOK3D || self.NO_ORIENT || !P || !ST.corners || !D3.textAxis || P.handTurned || P.axisDone) return;
  P.axisDone = true; let r = 1; try { r = D3.textAxis(ST.src, orderQuad(ST.corners)); } catch (e) { console.error(e); }
  self.ORIENT_LOG = (self.ORIENT_LOG || []).concat([{ axis: +r.toFixed(2), log: D3.axisLog }]);
  if (r < 0.8) { turnFound(90); P.orientPass = (P.orientPass || 0) + 1; }
}
function orientNow(silent) {
  const P = ST.imgPage; if (ST.mode !== "3d" || self.BOOK3D || self.NO_ORIENT || !P || !ST.corners || !D3.orient) return false;
  P.orientPass = (P.orientPass || 0) + 1; if (P.orientPass > 2 || P.handTurned) return false;
  let deg = 0; const T0 = performance.now();
  const ups = (ST.blocks || []).filter((b) => b.kind === "text" && b.up).map((b) => b.up.z);
  const ubs = (ST.blocks || []).filter((b) => b.kind === "text" && b.up); let zcs = null;
  if (ups.length && !self.NO_UPPARA && ubs.every((b) => b.up.gR != null)) { zcs = ubs.map((b) => +(b.up.z + 1.5 * (b.up.gL - b.up.gR) / Math.sqrt(b.up.gL + b.up.gR + 1)).toFixed(2)); const ws = ubs.map((b) => Math.max(1, b.up.nb || 1)), zm = zcs.reduce((a, z, i) => a + z * ws[i], 0) / ws.reduce((a, b) => a + b, 0); if (zm > 0.5) deg = 180; }   /* (쪽마다 따로 막지 않음: 도표 쪽은 도표 선이 글줄로 잡혀 값이 믿을 수 없음 - 줄 수 무게를 둔 평균으로만) */
  else if (ups.length) { const zm = ups.reduce((a, b) => a + b, 0) / ups.length; if (zm > 0.5 && ups.every((z) => z > 0)) deg = 180; }
  else { try { const o = D3.orient(ST.src, orderQuad(ST.corners), true); if (o.deg === 90) deg = 90; } catch (e) { console.error(e); } }   // no text found: lying on its side after all?
  self.ORIENT_LOG = (self.ORIENT_LOG || []).concat([{ pass: P.orientPass, ups, zcs, deg, ms: Math.round(performance.now() - T0) }]);
  if (!deg) return false;
  turnFound(deg);
  if (deg === 90) { blocks2dNow(true, true); orientNow(silent); }         // standing up now: maybe upside down
  if (!silent) drawPreview();
  return true;
}
function turnFound(deg) {                                          // the photo turned clockwise; what was found on it turns with it
  const P = ST.imgPage, W0 = ST.src.width, H0 = ST.src.height, f = deg === 180 ? (p) => [W0 - 1 - p[0], H0 - 1 - p[1]] : (p) => [H0 - 1 - p[1], p[0]];
  ST.rot = (ST.rot + deg) % 360; if (P) P.rot = ST.rot; makeSrc();
  ST.corners = orderQuad(ST.corners.map(f)); ST.auto = ST.auto ? orderQuad(ST.auto.map(f)) : null; if (ST.gutter) ST.gutter = ST.gutter.map(f);
  ST.pins = []; ST.an = null; ST.snap = []; ST.blocksEdited = false;
  if (deg === 180 && ST.blocks) {                                   // upside down: each box turned over, the pages swap sides
    const rev = (pts) => pts.map(f).reverse();
    ST.blocks = ST.blocks.slice().reverse().map((b) => { const bw = b.bow || {}, top = D3.edgePts(b.q[0], b.q[1], bw.t), bot = D3.edgePts(b.q[3], b.q[2], bw.b), nt = rev(bot), nb = rev(top), n = nt.length - 1;
      return { ...b, q: [nt[0], nt[n], nb[nb.length - 1], nb[0]], bow: b.bow ? { t: D3.bowOf(nt), b: D3.bowOf(nb) } : null, page: b.page ? orderQuad(b.page.map(f)) : b.page,
        mag: (b.mag || []).map((m) => ({ u: rev(m.d), d: rev(m.u) })), lv: b.lv ? b.lv.map(rev).reverse() : b.lv, keep: b.keep ? b.keep.map((pq) => pq.map(f)) : b.keep, lines: null, up: null, alt: null }; });
  } else {                                                          // sideways: the gutter and the boxes are found on the photo standing up
    if (ST.gutter && gutPins(ST.corners, ST.gutter).length < 2) ST.gutter = null;
    if (!ST.gutter && CV && !self.NO_SPREAD) { try { const rgba = CV.imread(ST.src), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); const g = findGutter(rgb, orderQuad(ST.corners)); rgb.delete(); if (g) ST.gutter = g; } catch (e) { console.error(e); } }
    ST.blocks = null;
  }
}
function makeSrc() {                                   // rotated, downscaled working copy
  const im = ST.img, s = Math.min(1, 2600 / Math.max(im.naturalWidth, im.naturalHeight));
  const w = Math.round(im.naturalWidth * s), h = Math.round(im.naturalHeight * s), r = ST.rot % 360;
  const c = document.createElement("canvas"); c.width = (r % 180) ? h : w; c.height = (r % 180) ? w : h;
  const ctx = c.getContext("2d"); ctx.translate(c.width / 2, c.height / 2); ctx.rotate(r * Math.PI / 180); ctx.drawImage(im, -w / 2, -h / 2, w, h);
  ST.src = c;
}
function blocks2dNow(force, refine) {
  const pnoAlike = (a, b) => !a || !b || (Math.abs(a.xc - 0.5) < 0.15 && Math.abs(b.xc - 0.5) < 0.15) || (Math.abs(a.xc + b.xc - 1) < 0.25 && Math.abs(a.xc - 0.5) >= 0.1);   /* 두 쪽의 번호 자리: 둘 다 가운데, 또는 서로 바깥쪽 */
  if (ST.mode !== "3d" || self.BOOK3D || !ST.corners || !ST.src || !CV || !D3.findBlock2d) return;
  if (ST.blocksEdited && ST.blocks && !force) return;
  const oq = orderQuad(ST.corners), g = ST.gutter && gutPins(oq, ST.gutter, true).length === 2 ? ST.gutter.slice().sort((a, b) => a[1] - b[1]) : null;
  const RAW = [], keepF = refine && typeof refine === "object" ? refine.keep : null; if (keepF) refine = false;   /* (29-④ 다시 찾지 않는 쪽: 처음 찾은 것) */
  const inner = (pq) => { const c = [0, 1].map((j) => pq.reduce((a, p) => a + p[j], 0) / 4); return pq.map((p) => [c[0] + 0.8 * (p[0] - c[0]), c[1] + 0.8 * (p[1] - c[1])]); };
  const blk = (f, pq) => f.q ? { inv: !!f.inv, q: f.q, bow: f.bow, mag: f.mag, lv: f.lv, kind: f.kind, page: pq, why: f.why, up: f.up, pno: f.pno, pinfo: f.pinfo, alt: f.alt, keep: f.keep, lines: f.lines, xhP: f.xhP, spP: f.spP } : { q: inner(pq), kind: "blank", page: pq, why: f.why };
  ST.blocks = pageQuads(oq, g).map((pq, i) => { try { const f = (keepF && keepF[i]) || D3.findBlock2d(ST.src, pq); RAW[i] = f; return blk(f, pq); } catch (e) { console.error(e); return { q: pq.map((p) => p.slice()), kind: "page", page: pq }; } });
  /* (v2.7.33 12-13 사용자 "글 상자 선이 제대로 섰으면 그 바깥은 그냥 여백") 옆선이 실제 글줄 끝보다 바깥(그림자·빈 곳)에 서 있으면 안으로:
     위·아래 4분의 1 안 글줄들의 시작(끝) 가운데 가장 바깥에서 글자 높이만큼만 띄운 자리까지 그 모서리를 윗변(아랫변)을 따라 당김. SIDE_NOCLAMP = 안 함 */
  if (!self.SIDE_NOCLAMP) { try { sideClampAll(ST.blocks); } catch (e) { console.error(e); } }
  // one page's text found, the other's not (a list, wide gaps, a page photographed at a slant): that page looked at
  // again with looser tests, taken if its text is set like its partner's; else it is only squared up (and said so)
  if (ST.blocks.length === 2) for (const [x, y] of [[ST.blocks[0], ST.blocks[1]], [ST.blocks[1], ST.blocks[0]]])
    if (x.kind === "text" && x.xhP && (y.kind === "ink" || y.kind === "page")) {
      try { const f = D3.findBlock2d(ST.src, y.page, false, { xh: x.xhP, sp: x.spP }); if (f.q && f.kind === "text") { Object.assign(y, blk(f, y.page)); y.why = "found again by its partner"; } else y.why2 = f.why; } catch (e) { console.error(e); }
    }
  // facing pages are set alike: one page's number found, the other's looked for further off (or close to the edge)
  if (ST.blocks.length === 2) for (const [x, y] of [[ST.blocks[0], ST.blocks[1]], [ST.blocks[1], ST.blocks[0]]])
    if (x.kind === "text" && y.kind === "text" && x.pno && !y.pno && y.alt && Math.sign(y.alt.pno) === Math.sign(x.pno) && (self.BOOK_NOALT2 || pnoAlike(x.pinfo, y.alt.info))) { y.q = y.alt.q; y.bow = y.alt.bow; y.pno = y.alt.pno; y.keep = y.alt.keep; y.why = "page number from its partner"; }
  // (책 고침 ③가) 두 쪽 다 번호가 찾은 쪽 가장자리에 바짝 붙어(테두리가 번호 높이에 잡힘) 따로 둔 것뿐일 때: 같은 쪽(위/아래)에 같은 높이로,
  // 자리도 닮았으면(둘 다 가운데, 또는 서로 바깥쪽) 둘 다 쪽 번호
  if (ST.blocks.length === 2 && !self.BOOK_NOALT2) { const [x, y] = ST.blocks, a = x.alt && x.alt.info, b = y.alt && y.alt.info;
    if (x.kind === "text" && y.kind === "text" && !x.pno && !y.pno && a && b && Math.sign(x.alt.pno) === Math.sign(y.alt.pno) && Math.abs(a.gap - b.gap) < 1.5 && a.w <= 8 && b.w <= 8 &&
        a.xc > -0.08 && a.xc < 1.08 && b.xc > -0.08 && b.xc < 1.08 && pnoAlike(a, b))
      for (const z of [x, y]) { z.q = z.alt.q; z.bow = z.alt.bow; z.pno = z.alt.pno; z.keep = z.alt.keep; z.why = "page number on both pages"; } }
  if (refine && !self.OUTREF_OFF && !self.NO_OUTREF) {      /* (v2.7.33 12-13 사용자 결정: 테두리 다시 잡기 끔 - 테두리는 글 상자 찾을 자리·쪽 나누기·수정 화면에만. OUTREF_ON = 예전) */ // (책 테두리 다시 잡기) 글 상자에서 밖으로 - 많이 옮겨졌으면 그 테두리로 글 상자를 한 번 더
    let q2 = null; try { q2 = bookOutline(ST.src, oq, ST.blocks); } catch (e) { console.error(e); }
    if (q2) { const Wd = ST.src.width, Hd = ST.src.height, mv = Math.max(...q2.map((p, i) => Math.hypot(p[0] - oq[i][0], p[1] - oq[i][1])));
      ST.corners = q2.map(([x, y]) => [clamp(x, 0, Wd - 1), clamp(y, 0, Hd - 1)]); ST.auto = ST.corners.map((p) => p.slice());
      if (mv > 0.012 * Math.max(Wd, Hd)) {
        let keep = null;
        if (!self.B2_REFALL) {                               /* (29-④ 쪽마다 다시 찾을지) */
          const D = Math.max(Wd, Hd), oq2 = orderQuad(ST.corners), g2 = ST.gutter && gutPins(oq2, ST.gutter, true).length === 2 ? ST.gutter.slice().sort((a, b) => a[1] - b[1]) : null;
          const P1 = pageQuads(oq, g), P2 = pageQuads(oq2, g2);
          const sd = (pq, s, p) => { const a = pq[s], b = pq[(s + 1) % 4], c = [0, 1].map((j) => pq.reduce((u, v) => u + v[j], 0) / 4), L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
            let nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; if ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - a[0]) * nx + (p[1] - a[1]) * ny; };   // 안쪽 +
          if (P1.length === P2.length && P1.length === RAW.length) keep = RAW.map((f, i) => {
            if (!f || !f.q || f.kind !== "text" || f.inv) return null;
            for (let s = 0; s < 4; s++) {
              if (Math.min(...f.q.map((p) => sd(P1[i], s, p))) < 0.015 * D || Math.min(...f.q.map((p) => sd(P2[i], s, p))) < 0.015 * D) return null;
              if ((s === 0 || s === 2) && Math.max(...[s, (s + 1) % 4].map((c) => -sd(P1[i], s, P2[i][c]))) > 0.025 * D) return null;   // 위·아래가 넓어짐
            }
            return f; });
          self.OUTREF_KEEP = keep ? keep.map((f) => f ? 1 : 0) : null;
        }
        blocks2dNow(force, keep && keep.some(Boolean) ? { keep } : false); if (ST.blocks && ST.blocks[0]) { ST.blocks[0].oref = self.OUTREF_LOG; if (self.OUTREF_KEEP) ST.blocks[0].orefKeep = self.OUTREF_KEEP; } return; } }
    if (ST.blocks[0]) ST.blocks[0].oref = self.OUTREF_LOG; }
  if (ST.blocks.length === 2 && ST.blocks.every((b) => b.page) && !ST.wholePage) {          /* (쪽 크기 맞추기 ㉮㉯) */
    const homog = (s, d) => { const A = [], bb = []; for (let i = 0; i < 4; i++) { const [x, y] = s[i], [u, v] = d[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); bb.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); bb.push(v); }
      for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
        for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; bb[r] -= f * bb[c]; } }
      const h = bb.map((v, i) => v / A[i][i]); return ([x, y]) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; }; };
    const U4 = [[0, 0], [1, 0], [1, 1], [0, 1]], H4 = (pq) => ({ f: homog(pq, U4), g: homog(U4, pq) }), cl01 = (v) => Math.min(1, Math.max(0, v));
    const [x0, x1] = ST.blocks;
    if (x0.kind === "text" && x1.kind === "text" && x0.q && x1.q && !x0.inv && !x1.inv && !self.B2_NOPAIR) {
      if (self.PAIR_PAGEFRAME) {                              /* (예전: 종이 테두리를 틀로) */
      const hs = [H4(x0.page), H4(x1.page)], us = [x0, x1].map((b, i) => b.q.map((p) => hs[i].f(p)));
      const top = Math.min(...us.map((u) => Math.min(u[0][1], u[1][1]))), bot = Math.max(...us.map((u) => Math.max(u[2][1], u[3][1])));
      [x0, x1].forEach((b, i) => { const u = us[i], t0 = Math.min(u[0][1], u[1][1]), b0 = Math.max(u[2][1], u[3][1]), ext = {};
        if (t0 - top > 0.015 && t0 - top < 0.3) { u[0][1] = u[1][1] = top; ext.t = 1; }
        if (bot - b0 > 0.015 && bot - b0 < 0.3) { u[2][1] = u[3][1] = bot; ext.b = 1; }
        if (ext.t || ext.b) { b.q = u.map((p) => hs[i].g(p)); b.keep = null; b.ext = ext; b.why = (b.why ? b.why + " / " : "") + "box set to its partner's height"; } });
      } else {
        /* (v2.7.33) 글 상자끼리: 한 쪽의 윗변(아랫변)을 옆 쪽까지 늘린 선과 옆 쪽 윗변(아랫변)의 거리 - 그 쪽 글 높이의 1.5~30%면
           모자란 쪽의 변을 그 선까지 (옆 변을 따라) 늘림. 종이 테두리를 쓰지 않음 */
        const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], cen = (q) => [0, 1].map((j) => q.reduce((a, p) => a + p[j], 0) / 4);
        const hOf = (q) => Math.hypot(...[0, 1].map((j) => mid(q[3], q[2])[j] - mid(q[0], q[1])[j])) || 1;
        const sd = (A, B, inside, p) => { const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; let nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; if ((inside[0] - A[0]) * nx + (inside[1] - A[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - A[0]) * nx + (p[1] - A[1]) * ny; };
        const meet = (A, B, C, D) => { const r = [B[0] - A[0], B[1] - A[1]], s = [D[0] - C[0], D[1] - C[1]], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return null; const t = ((C[0] - A[0]) * s[1] - (C[1] - A[1]) * s[0]) / den; return [A[0] + t * r[0], A[1] + t * r[1]]; };
        // e: 0 = 위 (q[0]-q[1], 옆 변 q[0]-q[3] / q[1]-q[2]), 2 = 아래 (q[3]-q[2])
        const fix = (y, x, e) => { const A = e === 0 ? x.q[0] : x.q[3], B = e === 0 ? x.q[1] : x.q[2], m = e === 0 ? mid(y.q[0], y.q[1]) : mid(y.q[3], y.q[2]);
          const dd = sd(A, B, cen(x.q), m), f = dd / hOf(y.q), xh = Math.max((x.lines && x.lines.xh) || 0, (y.lines && y.lines.xh) || 0);
          if (!(f > 0.015 && f < 0.3) || (!self.PAIR_ANYGAP && xh > 0 && dd < 2.5 * xh)) return false;    // (y의 그 변이 x의 선보다 안쪽 = 모자람; 한 줄(글자 높이 2.5배) 안쪽 차이는 사진 휨·원근 탓으로 봄)
          const i0 = e === 0 ? 0 : 3, i1 = e === 0 ? 1 : 2, o0 = e === 0 ? 3 : 0, o1 = e === 0 ? 2 : 1;
          const p0 = meet(A, B, y.q[i0], y.q[o0]), p1 = meet(A, B, y.q[i1], y.q[o1]); if (!p0 || !p1) return false;
          y.q = y.q.map((p, i) => (i === i0 ? p0 : i === i1 ? p1 : p.slice())); return true; };
        for (const [y, x] of [[x0, x1], [x1, x0]]) { const ext = {}; if (fix(y, x, 0)) ext.t = 1; if (fix(y, x, 2)) ext.b = 1;
          if (ext.t || ext.b) { y.keep = null; y.ext = Object.assign(y.ext || {}, ext); y.why = (y.why ? y.why + " / " : "") + "box set to its partner's height"; } }
      }
    }
    if (!self.B2_NOSPARSE) for (const [x, y] of [[x0, x1], [x1, x0]]) if (y.kind === "ink" && y.q) {
      if (x.inv) { y.q = y.page.map((p) => p.slice()); y.kind = "page"; y.bow = null; y.why = (y.why ? y.why + " / " : "") + "few marks: whole page"; continue; }
      const hy = H4(y.page), uy = y.q.map((p) => hy.f(p));
      if (x.kind === "text" && x.q) {
        const hx = H4(x.page), ux = x.q.map((p) => hx.f(p));
        const L = cl01(Math.min(1 - Math.max(ux[1][0], ux[2][0]), ...uy.map((p) => p[0]))), R = cl01(Math.max(1 - Math.min(ux[0][0], ux[3][0]), ...uy.map((p) => p[0])));
        const T = cl01(Math.min(ux[0][1], ux[1][1], ...uy.map((p) => p[1]))), B = cl01(Math.max(ux[2][1], ux[3][1], ...uy.map((p) => p[1])));
        y.q = [[L, T], [R, T], [R, B], [L, B]].map((p) => hy.g(p)); y.bow = null; y.mir = 1; y.why = (y.why ? y.why + " / " : "") + "few marks: its partner's box";
      } else { y.q = y.page.map((p) => p.slice()); y.kind = "page"; y.bow = null; y.why = (y.why ? y.why + " / " : "") + "few marks: whole page"; }
    }
  }
  for (const b of ST.blocks) if (b.inv && b.page) { b.q = b.page.map((p) => p.slice()); b.bow = null; b.keep = null; b.why = (b.why ? b.why + " / " : "") + "light print on colour: whole page"; }   /* (색 있는 쪽) */
  if (ST.blocks.length === 1 && ST.blocks[0].kind === "ink" && ST.blocks[0].page && !self.B2_NOSPARSE) { const y = ST.blocks[0]; y.q = y.page.map((p) => p.slice()); y.kind = "page"; y.bow = null; y.why = (y.why ? y.why + " / " : "") + "few marks: whole page"; }
  if (ST.wholePage && !self.TOC_BLOCKS) ST.blocks = ST.blocks.map((b) => b.kind === "blank" || !b.page ? b : { q: b.page.map((p) => p.slice()), kind: "page", page: b.page, why: "whole page", oref: b.oref });   /* (목차: 쪽 전체) */
  ST.bans = null; ST.blocksEdited = false; self.BLOCK2D_LOG = ST.blocks.map((b) => b.kind + (b.why ? ": " + b.why : ""));
  note3D(blocksNote());
}
function sideClamp(b) {
  if (!b || b.kind !== "text" || !b.q || b.inv || !b.lines || !b.lines.tl || b.lines.tl.length < 4) return;
  const xh = b.lines.xh || 0; if (!(xh > 0)) return; const q = b.q, pad = (self.SIDE_PAD ?? 1.0) * xh;
  const sd = (A, B, inside, p) => { const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; let nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; if ((inside[0] - A[0]) * nx + (inside[1] - A[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - A[0]) * nx + (p[1] - A[1]) * ny; };
  const cen = [0, 1].map((j) => q.reduce((a, p) => a + p[j], 0) / 4), ends = b.lines.tl.filter((l) => l.p && l.p.length > 1).map((l) => { const n = l.p.length - 1; return { L: [l.p[0], l.c[0]], R: [l.p[n], l.c[n]] }; });
  const tH = sd(q[0], q[1], cen, q[3]) || 1, log = [];
  // side 3 = 왼쪽 (q[0]-q[3]), 1 = 오른쪽 (q[1]-q[2]); 모서리 k를 그 모서리가 달린 윗변/아랫변을 따라 옮김
  for (const [side, top, bot, key] of [[3, 0, 3, "L"], [1, 1, 2, "R"]]) {
    for (const [k, other, upper] of [[top, side === 3 ? 1 : 0, true], [bot, side === 3 ? 2 : 3, false]]) {
      const near = ends.map((e) => e[key]).filter((p) => { const f = sd(q[0], q[1], cen, p) / tH; return upper ? f < 0.25 : f > 0.75; });
      if (near.length < 2) continue;
      const A = q[side === 3 ? 0 : 1], B = q[side === 3 ? 3 : 2], d = Math.min(...near.map((p) => sd(A, B, cen, p)));
      const mv = d - pad; if (!(mv > 0.4 * xh)) continue;                       // (글자 높이 0.4배 넘게 바깥에 섰을 때만)
      const o = q[other], L = Math.hypot(o[0] - q[k][0], o[1] - q[k][1]) || 1; if (mv > 0.2 * L) continue;   // (너무 많이는 옮기지 않음)
      // 모서리에서 그 변 방향 거리 mv만큼 안쪽이 되도록, 윗변/아랫변을 따라 옮김
      const ux = (o[0] - q[k][0]) / L, uy = (o[1] - q[k][1]) / L, per = sd(A, B, cen, [q[k][0] + ux, q[k][1] + uy]) - sd(A, B, cen, q[k]) || 1, t = mv / per;
      q[k] = [q[k][0] + ux * t, q[k][1] + uy * t]; log.push(`${key}${upper ? "t" : "b"}${Math.round(mv)}`);
    }
  }
  if (log.length) { b.keep = null; b.clamp = log.join(" "); }
}
function sideClamp2(b) {
  if (!b || b.kind !== "text" || !b.q || b.inv || !b.lines || !b.lines.tl) return;
  const xh = b.lines.xh || 0; if (!(xh > 0)) return; const q = b.q, pad = (self.SIDE_PAD ?? 1.0) * xh, W0 = boxW(q);
  const sd = (A, B, inside, p) => { const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1; let nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; if ((inside[0] - A[0]) * nx + (inside[1] - A[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - A[0]) * nx + (p[1] - A[1]) * ny; };
  const cen = [0, 1].map((j) => q.reduce((a, p) => a + p[j], 0) / 4);
  const seg = (l) => { const n = l.p.length - 1; return n > 0 ? { L: [l.p[0], l.c[0]], R: [l.p[n], l.c[n]] } : null; };
  const long = (e) => e && Math.hypot(e.R[0] - e.L[0], e.R[1] - e.L[1]) > (self.SIDE_LONG ?? 0.6) * W0;
  const ends = b.lines.tl.map(seg).filter(long).concat((b.lines.rh || []).map(seg).filter((e) => e && Math.hypot(e.R[0] - e.L[0], e.R[1] - e.L[1]) > 0.3 * W0));
  if (ends.length < 3) return;
  const tH = sd(q[0], q[1], cen, q[3]) || 1, log = [];
  for (const [side, top, bot, key] of [[3, 0, 3, "L"], [1, 1, 2, "R"]]) {
    for (const [k, other, upper] of [[top, side === 3 ? 1 : 0, true], [bot, side === 3 ? 2 : 3, false]]) {
      // (그 모서리 쪽 절반의 끝점; 셋 이상일 때만)
      const near = ends.map((e) => e[key]).filter((p) => { const f = sd(q[0], q[1], cen, p) / tH; return upper ? f < 0.5 : f > 0.5; });
      if (near.length < 3) continue;
      const A = q[side === 3 ? 0 : 1], B = q[side === 3 ? 3 : 2], d = Math.min(...near.map((p) => sd(A, B, cen, p)));
      // (어떤 줄 끝도 - 짧은 쪽 번호 줄까지 - 넘어 들어가지는 않음: 12-13 129쪽 '129 :'의 ':'가 잘림)
      const allE = b.lines.tl.map(seg).filter(Boolean).concat((b.lines.rh || []).map(seg).filter(Boolean)).map((e) => e[key]).filter((p) => { const f = sd(q[0], q[1], cen, p) / tH; return upper ? f < 0.5 : f > 0.5; });
      if (!self.SIDE_NOINK) for (const pr of b.lines.ix || []) { const p = pr[side === 3 ? 0 : 1], f = sd(q[0], q[1], cen, p) / tH; if (f > 0.02 && f < 0.98 && (upper ? f < 0.5 : f > 0.5) && sd(A, B, cen, p) > -0.5 * xh) allE.push(p); }   /* (잉크 덩어리: 글 상자 안쪽·옆선 근처의 것만) */
      const dAll = allE.length ? Math.min(...allE.map((p) => sd(A, B, cen, p))) : d;
      const mv = Math.min(d - pad, dAll - 0.3 * xh); if (!(mv > 0.4 * xh)) continue;
      const o = q[other], L = Math.hypot(o[0] - q[k][0], o[1] - q[k][1]) || 1; if (mv > 0.1 * L) continue;
      const ux = (o[0] - q[k][0]) / L, uy = (o[1] - q[k][1]) / L, per = sd(A, B, cen, [q[k][0] + ux, q[k][1] + uy]) - sd(A, B, cen, q[k]) || 1, t = mv / per;
      q[k] = [q[k][0] + ux * t, q[k][1] + uy * t]; log.push(`${key}${upper ? "t" : "b"}${Math.round(mv)}`);
    }
  }
  if (log.length) { b.keep = null; b.clamp = log.join(" "); }
}
function sideClampAll(blocks) {
  const T = blocks.filter((b) => b && b.kind === "text" && b.q && !b.inv), before = new Map(T.map((b) => [b, b.q.map((p) => p.slice())]));
  for (const b of T) sideClamp2(b);
  if (T.length === 2 && !self.SIDE_NOPAIR) for (const [b, o] of [[T[0], T[1]], [T[1], T[0]]]) {
    if (!b.clamp) continue; const wp = boxW(o.q), w0 = boxW(before.get(b)), w1 = boxW(b.q);
    if (Math.abs(w1 - wp) > Math.abs(w0 - wp) + 0.01 * wp && Math.abs(w1 - wp) > 0.03 * wp) { b.q = before.get(b); b.clamp += " (undone: partner " + Math.round(wp) + ")"; }
  }
}
function boxW(q) { return (Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + Math.hypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2; }
function spreadAxis(rgb, q0, g) {
  const q = orderQuad(q0), ax = (pq) => D3.textAxisM(rgb, pq); if (!g) return ax(q); let A, B;
  if (gutPins(q, g, true).length === 2) [A, B] = pageQuads(q, g.slice().sort((a, b) => a[1] - b[1]));
  else { const h = g.slice().sort((a, b) => a[0] - b[0]); if (Math.abs(h[1][0] - h[0][0]) < Math.abs(h[1][1] - h[0][1])) return ax(q); A = [q[0], q[1], h[1], h[0]]; B = [h[0], h[1], q[2], q[3]]; }   // 누운 책: 가운데 줄이 가로
  const a = ax(A), b = ax(B), far = (v) => Math.abs(Math.log(Math.max(1e-3, v))), v = far(a) >= far(b) ? a : b, o = v === a ? b : a; return v < 0.8 && o >= 0.8 && v > 0.65 ? o : v;
}
function spreadQuad(rgb, q) {
  const I = labSamp(rgb, 800), { sc, W, H, D, at, inImg } = I, log = {};
  try {
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const Q = q.map((p) => [p[0] * sc, p[1] * sc]), cen = [Q.reduce((a, p) => a + p[0], 0) / 4, Q.reduce((a, p) => a + p[1], 0) / 4];
    const bil = (u, v) => { const a = Q[0], b = Q[1], c = Q[2], d = Q[3]; return [(1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])]; };
    const inS = []; for (let u = 0.15; u <= 0.86; u += 0.05) for (let v = 0.15; v <= 0.86; v += 0.05) inS.push(at(...bil(u, v)));
    const paper = [0, 1, 2].map((k) => median(inS.map((x) => x[k]))), spread = percentile(inS.map((x) => dist(x, paper)), 60), tol = Math.max(16, 3 * spread);
    // paper here: this paper, or a little shaded (the other page bends away from the light), but no darker than that
    const isPaper = (x, y) => { const c = at(x, y); return dist(c, paper) < tol || (Math.abs(c[1] - paper[1]) < 8 && Math.abs(c[2] - paper[2]) < 10 && c[0] > paper[0] - 30 && c[0] < paper[0] + 12); };
    const side = (i) => { const a = Q[i], b = Q[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
      let n = [-d[1], d[0]]; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if ((cen[0] - m[0]) * n[0] + (cen[1] - m[1]) * n[1] > 0) n = [-n[0], -n[1]]; return { a, b, len, d, n }; };
    // across each side: the share of paper 4-9 % of the image beyond it (letters on the other page are thin: any of
    // three points side by side being paper counts)
    const cont = [0, 1, 2, 3].map((i) => { const s = side(i); let n = 0, k = 0;
      for (let t = 0.2; t <= 0.81; t += 0.05) for (const o of [0.04, 0.065, 0.09]) { const p = [s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D];
        if (!inImg(p)) continue; k++; if ([-1, 0, 1].some((e) => isPaper(p[0] + s.d[0] * e * 0.004 * D, p[1] + s.d[1] * e * 0.004 * D))) n++; }
      return k ? n / k : 0; });
    log.cont = cont.map((v) => +v.toFixed(2));
    let g = cont.indexOf(Math.max(...cont)), opp = (g + 2) % 4;
    // paper beyond both of two opposite sides: one may be the other page, the other only the edges of the pages
    // under it (a narrow band). Looked at further out (15-28 % of the image): the other page is still there
    if (cont[g] >= 0.6 && cont[opp] > 0.35) {
      const far = (i) => { const s = side(i); let n = 0, k = 0;
        for (let t = 0.2; t <= 0.81; t += 0.1) for (const o of [0.15, 0.2, 0.24, 0.28]) { const p = [s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D];
          if (!inImg(p)) continue; k++; if ([-1, 0, 1].some((e) => isPaper(p[0] + s.d[0] * e * 0.004 * D, p[1] + s.d[1] * e * 0.004 * D))) n++; }
        return k >= 6 ? n / k : 0; };
      const fg = far(g), fo = far(opp); log.far2 = [+fg.toFixed(2), +fo.toFixed(2)];
      if (fo >= 0.6 && fg < 0.3) { [g, opp] = [opp, g]; cont[opp] = 0; } else if (fg >= 0.6 && fo < 0.3) cont[opp] = 0;
    }
    // 옆쪽이 위 · 아래로 이어진 것으로 보임(재봉선이 가로): 글줄이 바로 서 있으면 재봉선일 수 없음(글줄과 직각에서 45도 안이어야 함)
    const upright = (i) => { if (i % 2) return false; if (log.axis === undefined) log.axis = typeof D3 !== "undefined" && D3.textAxisM ? D3.textAxisM(rgb, q) : 0; return log.axis >= 0.8; };
    if (cont[g] >= 0.6 && upright(g)) { log.why = "side above/below, lines upright"; return null; }
    // 짝 쪽의 바깥 변이 사진 밖(잘림): 글이 안 잘렸으면 사진 끝까지를 그 쪽으로 살림. needText: 색 있는 쪽은 책상일 수도 있어 글이 있을 때만
    const P1 = (p) => [p[0] / sc, p[1] / sc], wOf = (s, so) => Math.abs((so.a[0] + so.b[0]) / 2 * s.n[0] + (so.a[1] + so.b[1]) / 2 * s.n[1] - ((s.a[0] + s.b[0]) / 2 * s.n[0] + (s.a[1] + s.b[1]) / 2 * s.n[1]));
    const toBorder = (s, so, needText) => { const w = wOf(s, so), c = cutText(rgb, P1(s.a), P1(s.b), P1(cen), 0.0025 * w / sc, inkGap(rgb, q).textTh); log.border = { tx: c.tx, hit: c.hit, vis: +(c.vis * sc / w).toFixed(2) };
      if (!keepCut(c, w / sc) || (needText && !(c.tx >= 20 && c.vis <= 1.4 * w / sc))) return null;
      const far1 = (from) => { const tt = (from[0] - s.a[0]) * s.d[0] + (from[1] - s.a[1]) * s.d[1]; let p = [s.a[0] + s.d[0] * tt, s.a[1] + s.d[1] * tt]; for (let o = 0; o < 3 * w; o += 1) { const z = [p[0] + s.n[0], p[1] + s.n[1]]; if (z[0] < 1 || z[1] < 1 || z[0] > W - 2 || z[1] > H - 2) break; p = z; } return p; };
      const out = orderQuad([so.a, so.b, far1(so.b), far1(so.a)].map(P1)); log.gutter = gutterEnds(isPaper, inImg, s.a, s.b, D).map(P1); log.used = true; log.toBorder = true; return out; };
    if (cont[g] >= 0.6) log.gut = [g, (g + 1) % 4];         // the gutter side: its corners fold into the binding
    if (cont[g] < 0.6 && !self.NO_SPREADCOLOR) {             /* (짝 쪽이 색 있는 쪽: 한 가지 색 면이 이 쪽 폭만큼 이어짐) */
      const cand = [0, 1, 2, 3].map((i) => { const s = side(i), cs = [];
        for (let t = 0.2; t <= 0.81; t += 0.1) for (const o of [0.03, 0.06, 0.09, 0.13, 0.17]) { const p = [s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D]; if (inImg(p)) cs.push(at(p[0], p[1])); }
        if (cs.length < 20) return null; const cc = [0, 1, 2].map((k) => median(cs.map((x) => x[k]))), share = cs.filter((x) => dist(x, cc) < 18).length / cs.length;
        return share >= 0.7 && dist(cc, paper) > Math.max(30, 1.5 * tol) ? { i, cc, share } : null; }).filter(Boolean).sort((a, b) => b.share - a.share).filter((c) => !upright(c.i));   /* (위 · 아래의 천 · 책상 따위는 뺌) */
      log.color = cand.map((c) => [c.i, +c.share.toFixed(2)]);
      if (cand.length) {
        const c0 = cand[0], s = side(c0.i), so = side((c0.i + 2) % 4), h = 0.004 * D;
        const w = Math.abs((so.a[0] + so.b[0]) / 2 * s.n[0] + (so.a[1] + so.b[1]) / 2 * s.n[1] - ((s.a[0] + s.b[0]) / 2 * s.n[0] + (s.a[1] + s.b[1]) / 2 * s.n[1]));
        const ends = [];
        for (let t = 0.15; t <= 0.86; t += 0.05) { const p0 = [s.a[0] + s.d[0] * t * s.len, s.a[1] + s.d[1] * t * s.len]; let run = 0, e = -1;
          for (let o = 0.3 * w; o < 1.55 * w; o += h) { const p = [p0[0] + s.n[0] * o, p0[1] + s.n[1] * o]; if (!inImg(p)) { if (o >= 0.85 * w) e = o; break; }
            if ([0, -3, 3].every((e) => dist(at(p[0] + s.d[0] * e * h, p[1] + s.d[1] * e * h), c0.cc) > 25)) { if (++run >= 3) { e = o - 2 * h; break; } } else run = 0; }
          if (e >= 0.65 * w && e <= 1.4 * w) ends.push({ t, o: e }); }
        log.colorEnds = ends.length;
        if (ends.length >= 7) {
          const os = ends.map((e) => e.o).sort((a, b) => a - b), md = os[os.length >> 1], good = ends.filter((e) => Math.abs(e.o - md) < 0.05 * md);
          if (good.length >= 0.5 * ends.length) {
            const pts = good.map((e) => [s.a[0] + s.d[0] * e.t * s.len + s.n[0] * e.o, s.a[1] + s.d[1] * e.t * s.len + s.n[1] * e.o]);
            const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length; let sxx = 0, sxy = 0, syy = 0; for (const p of pts) { sxx += (p[0] - mx) ** 2; sxy += (p[0] - mx) * (p[1] - my); syy += (p[1] - my) ** 2; }
            const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); let dd = [Math.cos(th), Math.sin(th)]; if (dd[0] * s.d[0] + dd[1] * s.d[1] < 0) dd = [-dd[0], -dd[1]];
            const along = (p) => (p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1], onFar = (tt) => { const k = (tt - along([mx, my])) / (dd[0] * s.d[0] + dd[1] * s.d[1]); return [mx + dd[0] * k, my + dd[1] * k]; };
            const fa = onFar(along(so.b)), fb = onFar(along(so.a));
            log.used = true; log.colorPage = true; log.gutter = [s.a, s.b].map((p) => [p[0] / sc, p[1] / sc]);
            return orderQuad([so.a, so.b, fa, fb].map((p) => [p[0] / sc, p[1] / sc]));
          }
        }
        const tb = toBorder(s, so, true); if (tb) { log.colour = true; return tb; }
      }
    }
    if (cont[g] < 0.6 || cont[opp] > 0.35) { log.why = "no paper across a side"; return null; }
    const s = side(g), so = side(opp);
    const w = Math.abs((so.a[0] + so.b[0]) / 2 * s.n[0] + (so.a[1] + so.b[1]) / 2 * s.n[1] - ((s.a[0] + s.b[0]) / 2 * s.n[0] + (s.a[1] + s.b[1]) / 2 * s.n[1]));   // this page's width
    // the other page's outer edge, line by line across it: an open book is alike on both sides of its gutter, so
    // it is looked for 0.65-1.4 times this page's width out - the strongest step from the page's light down to
    // what is beyond it (the table, a shadow, or the edges of the pages under it, which are paper too)
    const h = 0.004 * D, Lat = I.Lat, ends = [];
    let cut = 0;
    for (let t = 0.15; t <= 0.86; t += 0.05) {
      const p0 = [s.a[0] + s.d[0] * t * s.len, s.a[1] + s.d[1] * t * s.len], prof = [];
      for (let o = 0.5 * w; o < 1.55 * w; o += h) { const p = [p0[0] + s.n[0] * o, p0[1] + s.n[1] * o]; if (!inImg(p)) break;
        let v = 0; for (const e of [-2, -1, 0, 1, 2]) v = Math.max(v, Lat(p[0] + s.d[0] * e * h, p[1] + s.d[1] * e * h)); prof.push([o, v]); }   // the lightest of five: letters do not count
      if (!prof.length || prof[prof.length - 1][0] < 0.65 * w) { cut++; ends.push({ t, o: -1 }); continue; }
      const k = Math.max(2, Math.round(0.012 * D / h)); let best = 0, bo = -1;
      for (let i = k; i + k < prof.length; i++) { const o = prof[i][0]; if (o < 0.65 * w || o > 1.4 * w) continue;
        let a1 = 0, b1 = 0; for (let j = 1; j <= k; j++) { a1 += prof[i - j][1]; b1 += prof[i + j][1]; } const st = (a1 - b1) / k; if (st > best) { best = st; bo = o; } }
      const last = prof[prof.length - 1][0], border = last < 1.4 * w;
      // no step, but the photo ends where the page should: the page reaches the photo's edge
      ends.push({ t, o: best >= 8 ? bo : border && last >= 0.85 * w ? last : -1, st: Math.round(best), border });
    }
    if (cut >= 0.5 * ends.length) { log.why = "other page cut by the photo"; return toBorder(s, so, false); }
    const os = ends.filter((e) => e.o > 0).map((e) => e.o);
    let med = 0, nb = 0; for (const v of os) { const n = os.filter((u) => Math.abs(u - v) <= 0.05 * v).length; if (n > nb || (n === nb && v < med)) { nb = n; med = v; } }
    const good = ends.filter((e) => e.o > 0 && Math.abs(e.o - med) <= 0.06 * med);
    log.w = Math.round(w); log.other = Math.round(med); log.consistent = good.length + "/" + ends.length; log.cut = cut;
    if (self.SPREAD_DBG) log.ends = ends.map((e) => [Math.round(e.o), e.st]);
    if (good.length < 0.4 * ends.length) { log.why = "other page's edge not found"; return toBorder(s, so, false); }
    // the far edge: a straight line through the ends (least squares, the few worst left out)
    const pts = good.map((e) => [s.a[0] + s.d[0] * e.t * s.len + s.n[0] * e.o, s.a[1] + s.d[1] * e.t * s.len + s.n[1] * e.o]);
    const fit = (P) => { const mx = P.reduce((a, p) => a + p[0], 0) / P.length, my = P.reduce((a, p) => a + p[1], 0) / P.length; let sxx = 0, sxy = 0, syy = 0;
      for (const p of P) { sxx += (p[0] - mx) ** 2; sxy += (p[0] - mx) * (p[1] - my); syy += (p[1] - my) ** 2; }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { m: [mx, my], d: [Math.cos(th), Math.sin(th)] }; };
    let ln = fit(pts); const res = (p) => Math.abs((p[0] - ln.m[0]) * -ln.d[1] + (p[1] - ln.m[1]) * ln.d[0]);
    const keep = pts.slice().sort((a, b) => res(a) - res(b)).slice(0, Math.max(3, Math.ceil(0.8 * pts.length))); ln = fit(keep);
    if (ln.d[0] * s.d[0] + ln.d[1] * s.d[1] < 0) ln.d = [-ln.d[0], -ln.d[1]];
    // its two corners: along the far edge from its middle, a little inside, until the paper ends
    const inw = [-s.n[0], -s.n[1]], corner = (dir) => { let last = null, gap = 0;
      for (let o = 0; o < 1.2 * s.len; o += h) { const p = [ln.m[0] + ln.d[0] * dir * o, ln.m[1] + ln.d[1] * dir * o]; if (!inImg(p)) { last = last || p; break; }
        const pi = [p[0] + inw[0] * 0.012 * D, p[1] + inw[1] * 0.012 * D];
        if (isPaper(pi[0], pi[1]) || isPaper(pi[0] + inw[0] * 0.01 * D, pi[1] + inw[1] * 0.01 * D)) { last = p; gap = 0; } else if ((gap += h) > 0.02 * D) break; }
      return last; };
    // or, where a hand or a thing on the page stops that walk, where this page's outer corners put them (an open
    // book is alike on both sides of its gutter): the far edge at the height of this page's outer corners
    const along = (p) => (p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1];
    const onFar = (tt) => { const k = (tt - along(ln.m)) / (ln.d[0] * s.d[0] + ln.d[1] * s.d[1]); return [ln.m[0] + ln.d[0] * k, ln.m[1] + ln.d[1] * k]; };
    const symA = onFar(along(so.b)), symB = onFar(along(so.a));                 // so runs the other way round: so.b is at s.a's end
    let fa = corner(-1), fb = corner(1); const tolA = 0.1 * s.len; log.walk = [!!fa && Math.round(along(fa) - along(symA)), !!fb && Math.round(along(fb) - along(symB))];
    if (!fa || Math.abs(along(fa) - along(symA)) > tolA) fa = symA;
    if (!fb || Math.abs(along(fb) - along(symB)) > tolA) fb = symB;
    if (!inImg(fa) && !inImg(fb)) { log.why = "far corners off the photo"; return toBorder(s, so, false); }
    { const m = [(fa[0] + fb[0]) / 2, (fa[1] + fb[1]) / 2], mx = Math.min(m[0], m[1], W - 1 - m[0], H - 1 - m[1]), w2 = Math.abs((m[0] - (s.a[0] + s.b[0]) / 2) * s.n[0] + (m[1] - (s.a[1] + s.b[1]) / 2) * s.n[1]);
      if (mx < 0.05 * D && w2 < 0.9 * w) { const c = cutText(rgb, P1(s.a), P1(s.b), P1(cen), 0.0025 * w / sc, inkGap(rgb, q).textTh); if (!keepCut(c, w / sc)) { log.why = "narrow side cut by the photo"; return null; } } }   // 바깥 변이 사진 끝 바로 앞이고 폭이 모자람: 글이 잘린 쪽이면 붙이지 않음
    const len2 = Math.hypot(fb[0] - fa[0], fb[1] - fa[1]);
    log.far = [Math.round(len2), Math.round(s.len)];
    if (len2 < 0.75 * s.len || len2 > 1.35 * s.len) { log.why = "far edge length"; return toBorder(s, so, false); }
    // the spread: this page's outer side and the other page's outer edge
    const out = orderQuad([so.a, so.b, fa, fb].map((p) => [p[0] / sc, p[1] / sc]));
    const ge = gutterEnds(isPaper, inImg, s.a, s.b, D); log.gutter = ge.map((p) => [p[0] / sc, p[1] / sc]);
    log.used = true; return out;
  } finally { self.SPREAD_LOG = log; }
}
function findGutter(rgb, q, rgbF) {
  const log = {}; try { const I = labSamp(rgbF || rgb, 800), sc = I.sc, Q = q.map((p) => [p[0] * sc, p[1] * sc]);
    const bil = (u, v) => { const a = Q[0], b = Q[1], c = Q[2], d = Q[3]; return [(1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])]; };
    const lg = seamLine(rgb, q); Object.assign(log, { score: +lg.score.toFixed(2), tried: lg.tried, table: lg.table, sure: lg.score >= 0.97 && lg.endT <= 2 && lg.endB <= 2 }); if (!lg.ok) { log.why = "no seam"; return null; }
    const all = []; for (let u = 0.1; u <= 0.9; u += 0.04) for (let v = 0.15; v <= 0.86; v += 0.05) all.push(I.at(...bil(u, v)));
    const paper = [0, 1, 2].map((k) => median(all.map((x) => x[k])));
    const isPaper = (x, y) => { const c = I.at(x, y); return Math.abs(c[1] - paper[1]) < 10 && Math.abs(c[2] - paper[2]) < 12 && c[0] > paper[0] - 30 && c[0] < paper[0] + 15; };
    return gutterEnds(isPaper, I.inImg, lg.line[0].map((v) => v * sc), lg.line[1].map((v) => v * sc), I.D).map((p) => [p[0] / sc, p[1] / sc]);
  } finally { self.GUTTER_LOG = log; }
}
function gutterEnds(isPaper, inImg, a, b, D) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], n = [-d[1], d[0]], h = 0.003 * D;
  const end = (p0, dir) => { const ends = [];
    for (const off of [-0.012, 0.012]) { const o = [p0[0] + n[0] * off * D, p0[1] + n[1] * off * D]; let last = null, gap = 0;
      for (let t = -0.15 * L; t < 0.1 * L; t += h) { const p = [o[0] + dir[0] * t, o[1] + dir[1] * t]; if (!inImg(p)) break;
        if (isPaper(p[0], p[1])) { last = t; gap = 0; } else if (last != null && (gap += h) > 0.012 * D) break; }
      if (last != null) ends.push(last); }
    const t = ends.length ? ends.reduce((x, y) => x + y, 0) / ends.length : 0; return [p0[0] + dir[0] * t, p0[1] + dir[1] * t]; };
  return [end(a, [-d[0], -d[1]]), end(b, d)];
}
function snugCorners(rgb, q) {
  const D0 = Math.max(rgb.cols, rgb.rows), sc = Math.min(1, 1000 / D0), sm = new CV.Mat(); rsz(rgb, sm, sc);
  const lab = new CV.Mat(); CV.cvtColor(sm, lab, CV.COLOR_RGB2Lab); sm.delete();
  const W = lab.cols, H = lab.rows, Lb = lab.data, D = Math.max(W, H), log = [];
  try {
    const at = (x, y) => { const i = 3 * (Math.round(clamp(y, 0, H - 1)) * W + Math.round(clamp(x, 0, W - 1))); return [Lb[i] * 0.6, Lb[i + 1], Lb[i + 2]]; };
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const Q = q.map((p) => [p[0] * sc, p[1] * sc]);
    return q.map((p0, i) => {
      const c = Q[i]; if (c[0] < 0.01 * D || c[1] < 0.01 * D || c[0] > W - 1 - 0.01 * D || c[1] > H - 1 - 0.01 * D) { log.push("edge"); return p0; }
      const u = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
      const s1 = u([Q[(i + 3) % 4][0] - c[0], Q[(i + 3) % 4][1] - c[1]]), s2 = u([Q[(i + 1) % 4][0] - c[0], Q[(i + 1) % 4][1] - c[1]]), bis = u([s1[0] + s2[0], s1[1] + s2[1]]);
      const inS = []; for (let a = 0.03; a <= 0.07; a += 0.01) for (let b = 0.03; b <= 0.07; b += 0.01) inS.push(at(c[0] + (s1[0] * a + s2[0] * b) * D, c[1] + (s1[1] * a + s2[1] * b) * D));
      const paper = [0, 1, 2].map((k) => median(inS.map((v) => v[k]))), spread = percentile(inS.map((v) => dist(v, paper)), 80), tol = Math.max(10, 2 * spread);
      const onPaper = (o) => { let n = 0; for (const e of [-1, 0, 1]) if (dist(at(c[0] + bis[0] * o + bis[1] * e * 2, c[1] + bis[1] * o - bis[0] * e * 2), paper) < tol) n++; return n >= 2; };
      if (onPaper(0.004 * D)) { log.push("on"); return p0; }
      for (let o = 0.004 * D; o <= 0.03 * D; o += 0.002 * D) if (onPaper(o) && onPaper(o + 0.004 * D)) { log.push("in " + (o / D * 100).toFixed(1) + "%"); return [(c[0] + bis[0] * o) / sc, (c[1] + bis[1] * o) / sc]; }
      log.push("kept"); return p0;
    });
  } finally { lab.delete(); self.SNUG_LOG = log; }
}
function gutPins(q, gutter, any) {
  if (!gutter || !q || (!self.BOOK_GUTPINS && !any)) return [];   // off: pinning the gutter made the pages wave more (p90 1.17 -> 1.61 px)
  return gutter.map(([x, y]) => { let best = null;
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], L2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1, t = clamp(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2, 0, 1);
      const d = Math.hypot(a[0] + t * (b[0] - a[0]) - x, a[1] + t * (b[1] - a[1]) - y); if (!best || d < best.d) best = { d, side: i, s: t }; }
    return { side: best.side, s: best.s, px: x, py: y, gut: true, j: 9, w: self.GUT_W || undefined }; }).filter((p) => p.side % 2 === 0 && p.s > 0.15 && p.s < 0.85);
}
function pageQuads(oq, g) {
  if (!g) return [oq];
  const cross = (a, b, c, d2) => { const den = (b[0] - a[0]) * (d2[1] - c[1]) - (b[1] - a[1]) * (d2[0] - c[0]); if (Math.abs(den) < 1e-9) return null; const t2 = ((c[0] - a[0]) * (d2[1] - c[1]) - (c[1] - a[1]) * (d2[0] - c[0])) / den; return [a[0] + t2 * (b[0] - a[0]), a[1] + t2 * (b[1] - a[1])]; };
  const gt = cross(oq[0], oq[1], g[0], g[1]) || g[0], gb = cross(oq[3], oq[2], g[0], g[1]) || g[1];
  return [[oq[0], gt, gb, oq[3]], [gt, oq[1], oq[2], gb]];
}
const allPins = (q, pins, gutter) => (pins || []).concat(gutPins(q, gutter));
const pinsKey = (pins) => pins && pins.length ? pins.map((p) => [p.side, p.j, Math.round(p.px), Math.round(p.py)]) : 0;
function blkOf(r, tw, kind, ext) {
  const bands = () => {                                    /* (결과 그림의 글줄 띠: 맨 아랫줄 밑선·꼬리말 여부·줄 간격·글 기둥 왼쪽 끝) */
    const W = r.W, H = r.H, N = r.ng, xh = Math.max(4, r.xh || 20); if (!N || N.length !== W * H) return null;
    const dk = new Uint16Array(H), need = Math.max(3, 0.002 * W); for (let y = 0; y < H; y++) { let n = 0; const o = y * W; for (let x = 0; x < W; x += 2) if (N[o + x] < 0.55) n++; dk[y] = n; }
    const bs = []; let s = -1, gap = 0; for (let y = 0; y <= H; y++) { const on = y < H && dk[y] >= need; if (on) { if (s < 0) s = y; gap = 0; } else if (s >= 0 && ++gap > 0.25 * xh) { const e = y - gap; if (e - s + 1 >= 0.4 * xh) bs.push({ y0: s, y1: e }); s = -1; gap = 0; } }
    if (s >= 0) bs.push({ y0: s, y1: H - 1 }); if (bs.length < 2) return null;
    const ln = bs.filter((b) => b.y1 - b.y0 >= 0.6 * xh && b.y1 - b.y0 <= 2.6 * xh), d = []; for (let i = 1; i < ln.length; i++) { const v = ln[i].y0 - ln[i - 1].y0; if (v > 0.8 * xh && v < 4 * xh) d.push(v); }
    const ls = d.length >= 2 ? median(d) : null, B = bs[bs.length - 1], A = bs[bs.length - 2], ft = ls ? (B.y0 - A.y0 > 1.6 * ls ? 1 : 0) : 0;
    const lefts = []; for (const b of ln) { let xl = -1; for (let x = 0; x < W && xl < 0; x += 2) for (let y = b.y0; y <= b.y1; y += 2) if (N[y * W + x] < 0.55) { xl = x; break; } let xr = -1; for (let x = W - 1; x >= 0 && xr < 0; x -= 2) for (let y = b.y0; y <= b.y1; y += 2) if (N[y * W + x] < 0.55) { xr = x; break; } if (xl >= 0 && xr - xl > 0.6 * W) lefts.push(xl); }
    return { bl: B.y1, ft, ls: ls ? Math.round(ls) : null, cl: lefts.length >= 3 ? Math.round(median(lefts)) : null };
  };
  let bd = null; try { bd = self.FIT_NOBL ? null : bands(); } catch (e) { bd = null; }
  const tl = (kind === "text" && r.guides && r.guides.tlines) || [];
  const ys = tl.filter((g) => g.c && g.c.length).map((g) => median(g.c) - 0.8 * (g.th || r.xh || 0)), fl = ys.length ? Math.max(0, Math.min(...ys)) : null;
  const o = { W: r.W, H: r.H, tw: Math.max(1, Math.round(tw)), fl: fl == null ? null : Math.round(fl), k: kind || "text", xh: r.xh > 0 ? +r.xh.toFixed(1) : null };
  if (bd) { o.bl = bd.bl; if (bd.ft) o.ft = 1; if (bd.ls) o.ls = bd.ls; if (bd.cl != null) o.cl = bd.cl; } if (ext && ext.b) o.ext = 1;
  return o;
}
function note3D() {}
function blocksNote() { return ""; }
function drawPreview() {}
function analyzeSoon() {}
function drawHandles() {}
function scheduleSnap() {}

// ---------------------------------------------------------------- 시험 화면: 실시간용 처음 테두리 (엔진의 단계를 작게)
const DEF = { PAPER_ROUGH: 0, NO_EXTEND: 1, PAPER_TOPN: 10, DPL: 400, FPL: 600, NO_TIPS: 1, NO_PUMP: true }; Object.assign(self, DEF);   /* (12-14 정답 49장면으로 다시 잼: 400칸·후보 10개·색 찾기 600칸·정밀 다듬기 켬 = 맞음 39/48, 어긋남 0.2 %, 217ms. 전 설정 480·10·900·다듬기 끔 = 36/48, 1.3 %, 286ms) */
const ready = new Promise((res) => { const chk = () => { const c = self.cv; if (c && c.Mat && c.getStructuringElement && c.connectedComponentsWithStats) { CV = c; res(); } else setTimeout(chk, 30); }; chk(); });
ready.then(() => postMessage({ type: "ready", ver: self.CT_VER }));

// 윤곽 찾기(흔한 문서 스캐너 방식): 색 경계(Lab 세 축 Canny) → 닫힌 윤곽 → 볼록 껍질 → 네 점. 표지 찾기가 놓치는 갈색 책상 위 색 안내지 등
function labBlur(img, L) { const s = L / Math.max(img.width, img.height), W = Math.round(img.width * s), H = Math.round(img.height * s);
  const src = CV.matFromImageData(img), sm = new CV.Mat(); CV.resize(src, sm, new CV.Size(W, H), 0, 0, CV.INTER_AREA); src.delete(); const rgb = new CV.Mat(); CV.cvtColor(sm, rgb, CV.COLOR_RGBA2RGB); sm.delete();
  const b5 = new CV.Mat(); CV.GaussianBlur(rgb, b5, new CV.Size(5, 5), 0); const lab = new CV.Mat(); CV.cvtColor(b5, lab, CV.COLOR_RGB2Lab); b5.delete();
  const b7 = new CV.Mat(); CV.GaussianBlur(rgb, b7, new CV.Size(7, 7), 0); rgb.delete(); const lab7 = new CV.Mat(); CV.cvtColor(b7, lab7, CV.COLOR_RGB2Lab); b7.delete(); const L7 = lab7.data.slice(); lab7.delete();
  return { lab, L7, W, H, s }; }
// (12-14 그림자·어두운 곳) 변 한 곳의 '안팎이 다른가': ① 어두운 곳은 기준을 낮춤(어두운 표지 ↔ 그림자 진 책상은 숫자 차이가 작음: 밝기 110/255 아래로 갈수록 0.55배까지)
// ② 그림자 경계는 변으로 안 침: 밝기만 바뀌고 빛깔은 그대로(Lab에서 (L*+16, a, b)가 같은 방향으로 줄기만 함)이면서 경계가 흐릿할 때(±2칸 차이가 ±off칸 차이의 절반도 안 됨). 날카로운 경계는 밝기만 달라도 그대로 인정(흰 종이 ↔ 밝은 책상)
function edgeHit(L7, W, H, px, py, nx, ny, off, thr) {   // 1 = 다름, 0 = 같음(또는 그림자 경계), -1 = 화면 밖
  const xi = Math.round(px - nx * off), yi = Math.round(py - ny * off), xo = Math.round(px + nx * off), yo = Math.round(py + ny * off);
  if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= W || xo >= W || yi >= H || yo >= H) return -1; const I = 3 * (yi * W + xi), O = 3 * (yo * W + xo);
  const d = Math.hypot(L7[I] - L7[O], L7[I + 1] - L7[O + 1], L7[I + 2] - L7[O + 2]); if (self.SH_OFF) return d > thr ? 1 : 0;
  const te = thr * Math.max(self.SH_DK ?? 0.55, Math.min(1, 0.45 + 0.55 * (L7[I] + L7[O]) / 2 / 110)); if (d <= te) return 0;
  const a = [L7[I] * 0.392 + 16, L7[I + 1] - 128, L7[I + 2] - 128], b = [L7[O] * 0.392 + 16, L7[O + 1] - 128, L7[O + 2] - 128], na = Math.hypot(a[0], a[1], a[2]), nb = Math.hypot(b[0], b[1], b[2]);
  const hi = na >= nb ? a : b, lo = na >= nb ? b : a, sc = Math.min(na, nb) / (Math.max(na, nb) || 1), r = Math.hypot(lo[0] - hi[0] * sc, lo[1] - hi[1] * sc, lo[2] - hi[2] * sc);   // 밝기 배율로 설명 안 되는 나머지 = 재질(빛깔) 차이
  if (r < (self.SH_R ?? 0)) {   /* (그림자 경계 빼기는 기본 끔: 시험에서 틀린 것 2개를 "못 찾음"으로 바꾸지만 맞던 것도 2개 잃음 - 켜려면 SH_R 6) */ const g = 2, x1 = Math.round(px - nx * g), y1 = Math.round(py - ny * g), x2 = Math.round(px + nx * g), y2 = Math.round(py + ny * g), I2 = 3 * (y1 * W + x1), O2 = 3 * (y2 * W + x2);
    const dn = Math.hypot(L7[I2] - L7[O2], L7[I2 + 1] - L7[O2 + 1], L7[I2 + 2] - L7[O2 + 2]); if (dn < (self.SH_SOFT ?? 0.5) * d) return 0; }   // 밝기만 다르고 흐릿함 = 그림자 경계
  return 1; }
function sideSupport(L7, W, H, q, off, thr) {          // 네 변마다: 변 안팎(off 칸)의 색 차이가 thr 넘는 곳의 비율
  const c = [q.reduce((a, p) => a + p[0], 0) / 4, q.reduce((a, p) => a + p[1], 0) / 4], out = [];
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], Ln = Math.hypot(dx, dy) || 1; let nx = dy / Ln, ny = -dx / Ln; if (((a[0] + b[0]) / 2 - c[0]) * nx + ((a[1] + b[1]) / 2 - c[1]) * ny < 0) { nx = -nx; ny = -ny; }
    let k = 0, t = 0; for (let j = 0; j < 16; j++) { const u = 0.1 + 0.8 * j / 15, e = edgeHit(L7, W, H, a[0] + dx * u, a[1] + dy * u, nx, ny, off, thr); if (e < 0) continue; t++; k += e; }
    out.push(t >= 6 ? k / t : 0); }
  return out; }
function refineQuad(L7, W, H, q, R, gap) {             // 변 다듬기: 변마다 20곳에서 수직으로 ±R 칸 안의 가장 센 색 경계로 옮긴 뒤 직선 맞추기 → 이웃 직선 만나는 곳이 새 꼭짓점 (그림자가 끌어당긴 꼭짓점 바로잡기)
  const c = [q.reduce((a, p) => a + p[0], 0) / 4, q.reduce((a, p) => a + p[1], 0) / 4], lines = [];
  const col = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= H) return null; const I = 3 * (y * W + x); return [L7[I], L7[I + 1], L7[I + 2]]; };
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], Ln = Math.hypot(dx, dy) || 1, tx = dx / Ln, ty = dy / Ln; let nx = ty, ny = -tx; if (((a[0] + b[0]) / 2 - c[0]) * nx + ((a[1] + b[1]) / 2 - c[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const pts = []; for (let j = 0; j < 20; j++) { const u = 0.08 + 0.84 * j / 19, px = a[0] + dx * u, py = a[1] + dy * u; let bt = null, bd = 14;
      for (let t = -R; t <= R; t++) { const A = col(px + nx * (t - gap), py + ny * (t - gap)), B = col(px + nx * (t + gap), py + ny * (t + gap)); if (!A || !B) continue; const d = Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]); if (d > bd) { bd = d; bt = t; } }
      if (bt !== null) pts.push([px + nx * bt, py + ny * bt]); }
    if (pts.length < 6) return q;
    let use = pts; for (let it = 0; it < 2; it++) { const mx = use.reduce((s, p) => s + p[0], 0) / use.length, my = use.reduce((s, p) => s + p[1], 0) / use.length; let sxx = 0, sxy = 0, syy = 0; use.forEach((p) => { const X = p[0] - mx, Y = p[1] - my; sxx += X * X; sxy += X * Y; syy += Y * Y; });
      const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(ang), uy = Math.sin(ang), L = { mx, my, ux, uy };
      if (it === 1) { lines.push(L); break; } const res = use.map((p) => Math.abs(-(p[0] - mx) * uy + (p[1] - my) * ux)); const keep = use.filter((p, k) => res[k] <= 2.5); if (keep.length < 6) { lines.push(L); break; } use = keep; } }
  const out = []; for (let i = 0; i < 4; i++) { const A = lines[(i + 3) % 4], B = lines[i], den = A.ux * B.uy - A.uy * B.ux; if (Math.abs(den) < 0.2) return q; const t = ((B.mx - A.mx) * B.uy - (B.my - A.my) * B.ux) / den; out.push([A.mx + A.ux * t, A.my + A.uy * t]); }
  const mv = Math.max(...out.map((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1]))); return mv > 3 * R ? q : out; }
// (12-15 1214z13) 제 방향에만 투표하는 곧은 선 뽑기 - 표지 찾기(coverQuad)가 너무 큰 함수라 그 안의 반복은 브라우저가 빠른 코드로 못 바꿈(같은 계산이 59ms) → 따로 떼어 둠
function dirHough(E, dL, dA, dB, W, H, NA, HDW, TH) {
      const NR = 2 * (W + H) + 1, RW = NR + 2, acc = new Int32Array((NA + 2) * RW), off = (NR - 1) / 2, wb = Math.max(1, Math.round(HDW / (180 / NA)));
      if (!self._hc || self._hc.length !== NA) { self._hc = new Float32Array(NA); self._hs = new Float32Array(NA); for (let t = 0; t < NA; t++) { self._hc[t] = Math.cos(t * Math.PI / NA); self._hs[t] = Math.sin(t * Math.PI / NA); } }
      const C = self._hc, S = self._hs, AB = 4;
      for (let y = 1; y < H - 1; y++) for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) { if (!E[i]) continue;
        const u = i - W, d = i + W;
        let gx = (dL[u + 1] + 2 * dL[i + 1] + dL[d + 1]) - (dL[u - 1] + 2 * dL[i - 1] + dL[d - 1]), gy = (dL[d - 1] + 2 * dL[d] + dL[d + 1]) - (dL[u - 1] + 2 * dL[u] + dL[u + 1]), m = gx * gx + gy * gy;
        const ax = (dA[u + 1] + 2 * dA[i + 1] + dA[d + 1]) - (dA[u - 1] + 2 * dA[i - 1] + dA[d - 1]), ay = (dA[d - 1] + 2 * dA[d] + dA[d + 1]) - (dA[u - 1] + 2 * dA[u] + dA[u + 1]), ma = AB * AB * (ax * ax + ay * ay); if (ma > m) { m = ma; gx = ax; gy = ay; }
        const bx = (dB[u + 1] + 2 * dB[i + 1] + dB[d + 1]) - (dB[u - 1] + 2 * dB[i - 1] + dB[d - 1]), by = (dB[d - 1] + 2 * dB[d] + dB[d + 1]) - (dB[u - 1] + 2 * dB[u] + dB[u + 1]), mb = AB * AB * (bx * bx + by * by); if (mb > m) { m = mb; gx = bx; gy = by; }
        let lo = 0, hi = NA - 1; if (m) { let ph = Math.atan2(gy, gx); if (ph < 0) ph += Math.PI; const t0 = Math.round(ph / Math.PI * NA) % NA; lo = t0 - wb; hi = t0 + wb; }
        for (let k = lo; k <= hi; k++) { const t = k < 0 ? k + NA : k >= NA ? k - NA : k; acc[(t + 1) * RW + ((x * C[t] + y * S[t] + off + 0.5) | 0) + 1]++; } }
      const pk = [];
      for (let t = 0; t < NA; t++) for (let r = 0, b = (t + 1) * RW + 1; r < NR; r++, b++) { const v = acc[b]; if (v > TH && v > acc[b - 1] && v >= acc[b + 1] && v > acc[b - RW] && v >= acc[b + RW]) pk.push(b); }
      pk.sort((p, q) => acc[q] - acc[p] || p - q); const n = Math.min(pk.length, 2000);
      const F = new Float32Array(2 * n); for (let k = 0; k < n; k++) { const b = pk[k], t = Math.floor(b / RW) - 1, r = b - (t + 1) * RW - 1; F[2 * k] = r - off; F[2 * k + 1] = t * Math.PI / NA; } return F; }
function labEdges(LB) {                                // (12-15 1214z11) 색 경계선(밝기·색 두 축의 Canny 합)은 윤곽 찾기와 덩어리 찾기가 똑같이 써서 한 번만 만들어 나눠 씀 - 쓰는 쪽은 clone, 끝나면 LB.E.delete()
  if (LB.E) return LB.E; const ch = new CV.MatVector(); CV.split(LB.lab, ch); const e = new CV.Mat(), t = new CV.Mat();
  [[30, 70], [8, 20], [8, 20]].forEach(([a, b], i) => { const m = ch.get(i); CV.Canny(m, i ? t : e, a, b); if (i) CV.bitwise_or(e, t, e); m.delete(); }); ch.delete(); t.delete(); LB.E = e; return e; }
function openDisk(M, W, H, r) {                      // (1214z11) 둥근 붓(반지름 r칸)으로 깎고 다시 붙이기 - OpenCV의 11×11 둥근 붓(느림: 덩어리 찾기 시간의 56 %) 대신 거리 두 번 훑기(3-4 어림 거리)로 같은 일을
  const N = W * H, D = new Uint16Array(N), T = 3 * r, pass = (D) => {
    for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { let d = D[i]; if (!d) continue; if (x > 0 && D[i - 1] + 3 < d) d = D[i - 1] + 3; if (y > 0) { if (D[i - W] + 3 < d) d = D[i - W] + 3; if (x > 0 && D[i - W - 1] + 4 < d) d = D[i - W - 1] + 4; if (x < W - 1 && D[i - W + 1] + 4 < d) d = D[i - W + 1] + 4; } D[i] = d; }
    for (let y = H - 1, i = N - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--, i--) { let d = D[i]; if (!d) continue; if (x < W - 1 && D[i + 1] + 3 < d) d = D[i + 1] + 3; if (y < H - 1) { if (D[i + W] + 3 < d) d = D[i + W] + 3; if (x < W - 1 && D[i + W + 1] + 4 < d) d = D[i + W + 1] + 4; if (x > 0 && D[i + W - 1] + 4 < d) d = D[i + W - 1] + 4; } D[i] = d; } };
  for (let i = 0; i < N; i++) D[i] = M[i] ? 60000 : 0; pass(D);                       // 바탕(0)까지 거리 → r칸 넘게 떨어진 곳만 남김(깎기)
  for (let i = 0; i < N; i++) D[i] = D[i] > T ? 0 : 60000; pass(D);                   // 남은 곳까지 거리 → r칸 안이면 다시 붙임
  for (let i = 0; i < N; i++) M[i] = D[i] <= T ? 255 : 0; }
function contourQuad(LB) {
  const { W, H } = LB, e = labEdges(LB).clone();
  const k3 = CV.Mat.ones(3, 3, CV.CV_8U), k5 = CV.Mat.ones(5, 5, CV.CV_8U); CV.dilate(e, e, k3); CV.morphologyEx(e, e, CV.MORPH_CLOSE, k5); k3.delete(); k5.delete();
  const cs = new CV.MatVector(), hi = new CV.Mat(); CV.findContours(e, cs, hi, CV.RETR_LIST, CV.CHAIN_APPROX_SIMPLE); e.delete(); hi.delete();
  const A = W * H, off = Math.max(3, Math.round(0.012 * Math.max(W, H))), out = [];
  for (let i = 0; i < cs.size(); i++) { const c = cs.get(i); if (CV.contourArea(c) < 0.02 * A) { c.delete(); continue; }
    let q = null; try { q = quadFromContour(c); } catch (er) { q = null; } c.delete(); if (!q) continue; q = orderQuad(q);
    const qa = Math.abs(polyArea(q)); if (qa < 0.03 * A || qa > 0.9 * A || q.some((p) => p[0] < -2 || p[1] < -2 || p[0] > W + 1 || p[1] > H + 1)) continue;
    out.push(q); }
  cs.delete(); return out; }
// (12-14 1214z3 사용자 생각: '덩어리 기준') 바탕(책상)과 맞닿지 않고 붙어 있는 영역은 한 물건. 색 경계(contourQuad와 같은 선)를 벽으로 두고 화면 가장자리에서 바탕을 채워 나감 → 바탕이 못 들어간 곳 = 물건(안쪽의 흰↔파랑 경계는 상관없음).
// 그 덩어리를 감싼 네모가 덩어리로 꽉 차 있을 때(넓이 비 BLOB_FILL 0.88 넘게)만 후보로 - 책 + 키보드처럼 붙은 것은 ㄱ자 모양이라 걸러짐
function stripShadow(L7, W, H, O, I) {              // 덩어리(O)가 안쪽 네모(I)보다 넓은 띠가 책상의 그림자인가: 띠의 색이 바로 바깥 책상 색을 어둡게만 한 것(빛깔 같음)이면 그림자
  const inQ = (Q, x, y) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4], cr = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]); if (Math.abs(cr) < 1e-9) continue; const s1 = Math.sign(cr); if (sg && s1 !== sg) return false; sg = s1; } return true; };
  const c = [O.reduce((a, p) => a + p[0], 0) / 4, O.reduce((a, p) => a + p[1], 0) / 4], O2 = O.map((p) => [c[0] + (p[0] - c[0]) * 1.08, c[1] + (p[1] - c[1]) * 1.08]), O0 = O.map((p) => [c[0] + (p[0] - c[0]) * 0.98, c[1] + (p[1] - c[1]) * 0.98]);
  const ci = [I.reduce((a, p) => a + p[0], 0) / 4, I.reduce((a, p) => a + p[1], 0) / 4], I2 = I.map((p) => [ci[0] + (p[0] - ci[0]) * 1.03, ci[1] + (p[1] - ci[1]) * 1.03]);
  const xs = O2.map((p) => p[0]), ys = O2.map((p) => p[1]), x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(W - 1, Math.ceil(Math.max(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(H - 1, Math.ceil(Math.max(...ys)));
  const st = Math.max(1, Math.round(Math.max(x1 - x0, y1 - y0) / 120)), S = [0, 0, 0, 0], D = [0, 0, 0, 0];
  for (let y = y0; y <= y1; y += st) for (let x = x0; x <= x1; x += st) { const k = 3 * (y * W + x); if (inQ(O0, x, y)) { if (!inQ(I2, x, y)) { S[0] += L7[k]; S[1] += L7[k + 1]; S[2] += L7[k + 2]; S[3]++; } } else if (!inQ(O, x, y) && inQ(O2, x, y)) { D[0] += L7[k]; D[1] += L7[k + 1]; D[2] += L7[k + 2]; D[3]++; } }
  if (S[3] < 20 || D[3] < 20) return false; const a = [S[0] / S[3] * 0.392 + 16, S[1] / S[3] - 128, S[2] / S[3] - 128], b = [D[0] / D[3] * 0.392 + 16, D[1] / D[3] - 128, D[2] / D[3] - 128];
  if (a[0] >= b[0]) return false; const na = Math.hypot(...a), nb = Math.hypot(...b), sc = na / (nb || 1), r = Math.hypot(a[0] - b[0] * sc, a[1] - b[1] * sc, a[2] - b[2] * sc);
  self.SHLOG = (self.SHLOG || []).concat([[+r.toFixed(1), +(a[0] - b[0]).toFixed(1)]]); return r < (self.STRIP_R ?? 8); }
function blobQuads(LB) {
  const { W, H } = LB, e = labEdges(LB).clone();
  const k5 = CV.Mat.ones(5, 5, CV.CV_8U); CV.morphologyEx(e, e, CV.MORPH_CLOSE, k5); k5.delete();
  const E = e.data, N = W * H, bg = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
  const push = (i) => { if (!bg[i] && !E[i]) { bg[i] = 1; st[sp++] = i; } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); } for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (sp) { const i = st[--sp], x = i % W; if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= W) push(i - W); if (i < N - W) push(i + W); }
  const m = new CV.Mat(H, W, CV.CV_8U); const M = m.data; for (let i = 0; i < N; i++) M[i] = bg[i] ? 0 : 255; e.delete();
  if (self.BLOB_SLOW) { const ko = CV.getStructuringElement(CV.MORPH_ELLIPSE, new CV.Size(11, 11)); CV.morphologyEx(m, m, CV.MORPH_OPEN, ko); ko.delete(); } else openDisk(M, W, H, 5);   // 벽(선)과 가는 다리를 걷어내 붙어 있던 다른 물건(키보드 등)과 떼어 놓음 - 5칸 깎고 다시 붙임
  const cs = new CV.MatVector(), hi = new CV.Mat(); CV.findContours(m, cs, hi, CV.RETR_EXTERNAL, CV.CHAIN_APPROX_SIMPLE); m.delete(); hi.delete(); const out = [];
  for (let i = 0; i < cs.size(); i++) { const c = cs.get(i), ca = CV.contourArea(c); if (ca < 0.03 * N || ca > 0.9 * N) { c.delete(); continue; }
    let q = null; try { q = quadFromContour(c); } catch (er) { q = null; } c.delete(); if (!q) continue; q = orderQuad(q); const qa = Math.abs(polyArea(q));
    if (!qa || ca / qa < (self.BLOB_FILL ?? 0.88) || !quadShapeOk(q) || q.some((p) => p[0] < -2 || p[1] < -2 || p[0] > W + 1 || p[1] > H + 1)) continue;
    { const r0 = self.SH_R; self.SH_R = self.BLOB_SH ?? 6; const sp = sideSupport(LB.L7, W, H, q, Math.max(3, Math.round(0.012 * Math.max(W, H))), 14); self.SH_R = r0; if (Math.min(...sp) < (self.BLOB_MN ?? 0.5)) continue; }   /* (덩어리의 네 변은 그림자 경계(밝기만 바뀌고 흐릿함)가 아니어야 - 책 + 옆 그림자가 한 덩어리로 묶이던 것) */
    out.push({ q, fill: ca / qa }); }
  cs.delete(); return out; }
function quadShapeOk(q) {                            // 네모 모양 확인: 볼록, 네 모서리 각 50~130°, 가장 짧은 변이 가장 긴 변의 15 % 넘게 (세모로 찌그러진 것 버림)
  let sg = 0; const L = [];
  for (let i = 0; i < 4; i++) { const a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4], ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1], cr = ux * vy - uy * vx, lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
    if (!lu || !lv) return false; const s1 = Math.sign(cr); if (sg && s1 !== sg) return false; sg = s1; const ang = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / lu / lv))) * 180 / Math.PI; if (ang < 50 || ang > 130) return false; L.push(lv); }
  return Math.min(...L) > 0.15 * Math.max(...L); }
function agree2(q, cands, W, H) {                     // (12-15 사용자 결정: 건너뛰기 기준) 고른 네모를 윤곽 후보와 덩어리 후보가 둘 다 같은 자리로 찾았나(네 모서리가 모두 긴 변의 AGREE 3 % 안) - 서로 다른 두 방법의 합의
  const d = (self.AGREE ?? 0.03) * Math.max(W, H), near = (a) => { for (let r = 0; r < 4; r++) { let ok = true; for (let i = 0; i < 4 && ok; i++) { const p = q[i], o = a[(i + r) % 4]; ok = Math.hypot(p[0] - o[0], p[1] - o[1]) <= d; } if (ok) return true; } return false; };
  return cands.some((c) => c && c.kind === "contour" && near(c.q)) && cands.some((c) => c && c.kind === "blob" && near(c.q)); }
function pickBest(LB, cands) { self.CQLOG = []; const all = [];                         // 후보들 가운데: 네 변 모두 안팎 색이 달라야(가장 약한 변 0.6 넘게), 그중 넓이 × 평균 또렷함 × 가운데 가까움이 큰 것
  const { L7, W, H } = LB, off = Math.max(3, Math.round(0.012 * Math.max(W, H))); let best = null;
  for (const c of cands) { if (!c || !c.q) continue; const q = self.NO_REFQ ? orderQuad(c.q) : orderQuad(refineQuad(L7, W, H, orderQuad(c.q), 10, 2)); if (!quadShapeOk(q)) continue; const sp = sideSupport(L7, W, H, q, off, 14), mn = Math.min(...sp), av = sp.reduce((a, v) => a + v, 0) / 4; all.push({ q, mn, av, kind: c.kind, a: Math.abs(polyArea(q)) }); self.CQLOG.push(c.kind.slice(0, 2) + ':' + (Math.abs(polyArea(q)) / W / H).toFixed(2) + '/' + sp.map((v) => v.toFixed(2)).join(',') + (self.CQ_Q ? '|' + q.map((p) => p.map(Math.round).join(' ')).join(';') : '')); if (mn < (self.CQ_MN ?? 0.5)) continue;
    const cx = q.reduce((a, p) => a + p[0], 0) / 4 / W, cy = q.reduce((a, p) => a + p[1], 0) / 4 / H, sc = Math.abs(polyArea(q)) * (sp.reduce((a, v) => a + v, 0) / 4) * (1 - 0.6 * Math.hypot(cx - 0.5, cy - 0.5));
    if (!best || sc > best.sc) best = { q, sc, kind: c.kind, mn, av, a: Math.abs(polyArea(q)) }; }
  if (best && !self.NO_STRIP) {                        // (1214z3) 덩어리 후보는 안쪽의 또렷한 다른 후보보다 넓은 띠가 책상 그림자면 버림 - 넓이로 이기던 것 막음
    const insideQ = (Q, p) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4], cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (Math.abs(cr) < 1e-9) continue; const s1 = Math.sign(cr); if (sg && s1 !== sg) return false; sg = s1; } return true; };
    const bad = new Set(all.filter((b) => b.kind === "blob" && all.some((c) => c !== b && c.kind !== "blob" && c.mn >= 0.6 && c.a < 0.95 * b.a && c.q.every((p) => insideQ(b.q.map((x) => x), p)) && stripShadow(L7, W, H, b.q, c.q))));
    if (bad.size) { all.splice(0, all.length, ...all.filter((c) => !bad.has(c))); best = null; for (const c of all) { const cx = c.q.reduce((a, p) => a + p[0], 0) / 4 / W, cy = c.q.reduce((a, p) => a + p[1], 0) / 4 / H, sc = c.a * c.av * (1 - 0.6 * Math.hypot(cx - 0.5, cy - 0.5)); if (!best || sc > best.sc) best = { q: c.q, sc, kind: c.kind, mn: c.mn, av: c.av, a: c.a }; } } }
  if (best) {                                          // 바깥 테두리 우선: 고른 것을 품은 더 큰 네모가 거의 또렷하면(가장 약한 변 0.45, 평균 0.8) 그것으로 - 안내지 속 사진 둘레를 잡는 잘못 막기
    const inside = (Q, p) => { let sg = 0; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4], cr = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (Math.abs(cr) < 1e-9) continue; const s1 = Math.sign(cr); if (sg && s1 !== sg) return false; sg = s1; } return true; };
    const shr = (Q, k) => { const cx = Q.reduce((a, p) => a + p[0], 0) / 4, cy = Q.reduce((a, p) => a + p[1], 0) / 4; return Q.map((p) => [cx + (p[0] - cx) * k, cy + (p[1] - cy) * k]); };
    let o = null; for (const c of all) if (c.mn >= 0.45 && c.av >= 0.8 && c.a > 1.2 * best.a && shr(best.q, 0.97).every((p) => inside(c.q, p)) && !(c.kind === "blob" && !self.NO_STRIP && stripShadow(L7, W, H, c.q, best.q)) && (!o || c.a > o.a)) o = c;
    if (o) best = { q: o.q, sc: 0, kind: o.kind, mn: o.mn, av: o.av, a: o.a, outer: 1 }; }
  return best; }
// 근처 다듬기(12-14): 잡은 네모 가까이에서만 경계에 다시 맞춤. ① 변마다 따로, 변을 나란히 ±12칸 옮겨 보며 안팎 색 차이가 가장 큰 자리(멀수록 감점: 가까운 경계 먼저) ② 옮긴 네 변이 만나는 곳으로 네모 다시 ③ 변마다 ±4칸 안 가장 센 경계로 직선 맞춤. 전체 찾기(수백 ms)와 달리 수 ms
function nearFit(LB, q0) {
  const { L7, W, H } = LB, off = Math.max(3, Math.round(0.012 * Math.max(W, H))), R = self.NEAR_R || 12, c = [q0.reduce((a, p) => a + p[0], 0) / 4, q0.reduce((a, p) => a + p[1], 0) / 4], L = [];
  for (let i = 0; i < 4; i++) { const a = q0[i], b = q0[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], Ln = Math.hypot(dx, dy) || 1; let nx = dy / Ln, ny = -dx / Ln; if (((a[0] + b[0]) / 2 - c[0]) * nx + ((a[1] + b[1]) / 2 - c[1]) * ny < 0) { nx = -nx; ny = -ny; }
    let best = -1, bt = 0; for (let t = -R; t <= R; t++) { let s = 0, n = 0; for (let j = 0; j < 14; j++) { const u = 0.12 + 0.76 * j / 13, px = a[0] + dx * u + nx * t, py = a[1] + dy * u + ny * t, xi = Math.round(px - nx * 2), yi = Math.round(py - ny * 2), xo = Math.round(px + nx * 2), yo = Math.round(py + ny * 2);
        if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= W || xo >= W || yi >= H || yo >= H) continue; const I = 3 * (yi * W + xi), O = 3 * (yo * W + xo); s += Math.min(40, Math.hypot(L7[I] - L7[O], L7[I + 1] - L7[O + 1], L7[I + 2] - L7[O + 2])); n++; }
      if (n < 7) continue; const v = s / n * (1 - (R > 12 ? 0.006 : 0.012) * Math.abs(t)); if (v > best) { best = v; bt = t; } }
    L.push({ x: a[0] + nx * bt, y: a[1] + ny * bt, ux: dx / Ln, uy: dy / Ln, t: bt }); }
  let q = []; for (let i = 0; i < 4; i++) { const A = L[(i + 3) % 4], B = L[i], den = A.ux * B.uy - A.uy * B.ux; if (Math.abs(den) < 0.2) { q = null; break; } const t = ((B.x - A.x) * B.uy - (B.y - A.y) * B.ux) / den; q.push([A.x + A.ux * t, A.y + A.uy * t]); }
  if (!q || !quadShapeOk(orderQuad(q))) q = q0; const r = refineQuad(L7, W, H, orderQuad(q), 4, 2); q = quadShapeOk(orderQuad(r)) ? orderQuad(r) : orderQuad(q);
  const sp = sideSupport(L7, W, H, q, off, 14); return { q, sup: [Math.min(...sp), sp.reduce((a, v) => a + v, 0) / 4], sh: L.map((l) => l.t) };
}
// 책 바깥 걷기(12-14): 모델·근처 맞추기는 책 속지(종이 면)에 붙기 쉬움 → 변마다 바깥쪽으로 0~R칸 걸어가며 경계 세기를 재고,
// 가장 센 경계의 OUT_K(0.6)배 넘는 경계 가운데 가장 바깥 것으로 옮김(속지 → 표지 → 책상 순이라 가장 바깥이 책 테두리). 옮긴 네 변이 만나는 곳으로 네모 다시
function outWalk(LB, q0, R) {
  const { L7, W, H } = LB, c = [q0.reduce((a, p) => a + p[0], 0) / 4, q0.reduce((a, p) => a + p[1], 0) / 4], L = [], K = self.OUT_K ?? 0.6;
  for (let i = 0; i < 4; i++) { const a = q0[i], b = q0[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], Ln = Math.hypot(dx, dy) || 1; let nx = dy / Ln, ny = -dx / Ln; if (((a[0] + b[0]) / 2 - c[0]) * nx + ((a[1] + b[1]) / 2 - c[1]) * ny < 0) { nx = -nx; ny = -ny; }
    const v = []; for (let t = -2; t <= R; t++) { let s = 0, n = 0; for (let j = 0; j < 14; j++) { const u = 0.15 + 0.7 * j / 13, px = a[0] + dx * u + nx * t, py = a[1] + dy * u + ny * t, xi = Math.round(px - nx * 2), yi = Math.round(py - ny * 2), xo = Math.round(px + nx * 2), yo = Math.round(py + ny * 2);
        if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= W || xo >= W || yi >= H || yo >= H) continue; const I = 3 * (yi * W + xi), O = 3 * (yo * W + xo); s += Math.min(40, Math.hypot(L7[I] - L7[O], L7[I + 1] - L7[O + 1], L7[I + 2] - L7[O + 2])); n++; }
      v.push(n >= 7 ? s / n : 0); }
    const mx = Math.max(...v); let bt = 0; if (mx >= 10) for (let k = v.length - 1; k >= 0; k--) { if (v[k] >= K * mx && (k === 0 || v[k] >= v[k - 1]) && (k === v.length - 1 || v[k] >= v[k + 1])) { bt = k - 2; break; } }
    L.push({ x: a[0] + nx * bt, y: a[1] + ny * bt, ux: dx / Ln, uy: dy / Ln, t: bt }); }
  const q = []; for (let i = 0; i < 4; i++) { const A = L[(i + 3) % 4], B = L[i], den = A.ux * B.uy - A.uy * B.ux; if (Math.abs(den) < 0.2) return null; const t = ((B.x - A.x) * B.uy - (B.y - A.y) * B.ux) / den; q.push([A.x + A.ux * t, A.y + A.uy * t]); }
  const r = refineQuad(L7, W, H, orderQuad(q), 3, 2), Q = quadShapeOk(orderQuad(r)) ? orderQuad(r) : orderQuad(q); return quadShapeOk(Q) ? { q: Q, sh: L.map((l) => l.t) } : null; }
onmessage = async (e) => { const d = e.data; if (!d) return; await ready;
  if (d.bmp) { const oc = new OffscreenCanvas(d.w, d.h), ox = oc.getContext("2d", { willReadFrequently: true }); ox.drawImage(d.bmp, 0, 0); d.bmp.close(); d.buf = ox.getImageData(0, 0, d.w, d.h).data.buffer; d.bmp = null; }   /* (12-14 1214k: 그림으로 받으면 여기서 칸 값으로) */
  if (d.type === "near") { const t0 = performance.now(), img = new ImageData(new Uint8ClampedArray(d.buf), d.w, d.h); let out = null, err = null;
    try { const LB = labBlur(img, 512), k = LB.s, F = (Q) => { const r = nearFit(LB, orderQuad(Q.map((p) => [p[0] * d.w * k, p[1] * d.h * k]))); return { q: r.q.map((p) => [p[0] / k / d.w, p[1] / k / d.h]), sup: r.sup, sh: r.sh }; };
      try { out = F(d.q); if (d.alt) { try { out.alt = F(d.alt); } catch (e2) { out.alt = null; } } } finally { LB.lab.delete(); } }   /* (alt = 모델이 지금 말하는 다른 네모: 같은 장면에서 같은 잣대로 둘 다 다듬어 또렷함을 견줌) */ catch (er) { err = String(er && er.message || er).slice(0, 200); }
    postMessage({ type: "near", id: d.id, ...(out || {}), err, ms: performance.now() - t0 }); return; }
  if (d.type !== "frame") return;
  Object.assign(self, DEF, d.cfg || {});   /* (시험: 크기·후보 수 바꿔 보기 - 매번 기본값에서 시작. 12-14 전에는 앞 시험의 설정이 남아 섞였음) */
  const { w, h, mode, buf, id } = d, data = new Uint8ClampedArray(buf), t0 = performance.now(); let out = null, err = null;
  try { out = d.seed ? findNear(data, w, h, mode, d) : findIn(data, w, h, mode, d); } catch (er) { err = String(er && er.message || er).slice(0, 200); }
  postMessage({ type: "res", id, ...(out || { q: null, kind: "none", ls: 0 }), seeded: !!d.seed, cq: self.CQLOG || null, ms: performance.now() - t0, err });
};
// 전체 찾기 (12-14 정리: 화면 전체에서 혼자 찾음 - 모델이 못 보는 그림·표지, 처음 찾기)
function findIn(data, w, h, mode, d) {
  let q = null, gutter = null, kind = "none", ls = 0, sup = null, hsup = null, cut = 0, seam = -1; const tm = {}; let tt = performance.now(); const lap = (k) => { const n = performance.now(); tm[k] = Math.round(n - tt); tt = n; };
    ls = lightShare(null, null, { data, W: w, H: h }, !d.seed);
    const img = new ImageData(data, w, h);
    if (mode !== "book" && ls < (d.autoTh || 0.55)) {                 // 그림(표지·색 있는 종이): 표지 찾기 + 윤곽 찾기 → 네 변이 또렷한 것 중 가장 좋은 것 (자동 모드의 그림 기준: 밝은 바탕 넓이 0.55)
      const c = new OffscreenCanvas(w, h); c.getContext("2d").putImageData(img, 0, 0); 
      /* (12-15 1214z12 사용자: 덩어리 찾기와 표지 찾기를 묶기) 윤곽·덩어리를 먼저 보고, 그 답의 네 변이 아주 또렷하면(가장 약한 변 CSKIP_MN 0.9, 평균 CSKIP_AV 0.97) 표지 찾기(가장 무거운 단계, 그림 쪽 시간의 절반 넘게)를 돌리지 않음. 아니면 전처럼 표지 찾기까지 돌려 셋 가운데 고름 */
      const LB = labBlur(img, 512), k = LB.s; try { const c0 = contourQuad(LB).map((q) => ({ q, kind: "contour" })).concat(self.NO_BLOB ? [] : blobQuads(LB).map((b) => ({ q: b.q, kind: "blob" }))); let b = self.NO_CSKIP ? null : pickBest(LB, c0);
        if (!(b && b.mn >= (self.CSKIP_MN ?? 0.9) && b.av >= (self.CSKIP_AV ?? 0.97) && (self.CSKIP_ONE || agree2(b.q, c0, LB.W, LB.H)))) {   /* (12-15 사용자 결정: 네 변이 또렷해도 윤곽·덩어리 둘 다 같은 네모일 때만 건너뜀 - 띠 두른 표지·펼친 공책의 한 부분만 잡던 것. CSKIP_ONE = 전처럼 또렷함만) */  self.COVER_CFG = self.COVER_WIDE || { asmin: 1.0, asmax: 3.2, tilt: 45, amin: 0.02 }; const r = self.NO_COVER ? null : coverQuadSafe(c); self.COVER_CFG = null; b = pickBest(LB, [r ? { q: r.map((p) => [p[0] * k, p[1] * k]), kind: "cover" } : null].concat(c0)); } else tm.cskip = 1;
        if (b) { q = b.q.map((p) => [p[0] / k, p[1] / k]); kind = b.kind; sup = [b.mn, b.av]; } } finally { LB.lab.delete(); if (LB.E) LB.E.delete(); } lap("pic");
    }
    const pic = mode !== "book" && ls < (d.autoTh || 0.55);
    if (!q && (!pic || ls >= (self.PIC_PAPER ?? 0.4))) {   /* (그림 쪽이어도 밝은 바탕이 0.4 넘으면(흰 봉투 0.54 등) 표지를 못 찾았을 때 종이 찾기도) */
      ST.mode = mode === "book" ? "3d" : "doc";
      const rgba = CV.matFromImageData(img), rgb0 = new CV.Mat(); CV.cvtColor(rgba, rgb0, CV.COLOR_RGBA2RGB); rgba.delete(); const rgb = fitRange(rgb0);
      lap("cv"); try { const r = detectPaper(rgb); q = r.corners; if (q) kind = "paper"; lap("det");
        if (q && mode === "book") { const ss = self.NO_SIDESEAM ? null : sideSeam(rgb, q); if (ss && ss.hit) q = ss.q; const q0 = orderQuad(q), qp = q; self.SPREAD_LOG = null; const sq = spreadQuad(rgb, q0), lg = self.SPREAD_LOG; if (sq) q = sq; lap("spr");   /* (12-23) 갤러리와 같은 재봉선 */
          if (lg && lg.used) { gutter = lg.gutter; const g2 = gutter && seamFix(rgb, orderQuad(q), gutter); if (g2) gutter = g2; else if (lg.colour) { q = qp; gutter = null; } }
          else if (!self.NO_GUT) { gutter = findGutter(rgb, orderQuad(q)); if (gutter && !self.GUTTER_LOG.sure && spreadAxis(rgb, q, gutter) < 1.1) gutter = null; }
          if (!gutter && !(lg && lg.used) && ss && (ss.hit || ss.near)) { seam = ss.side; if (ss.near) q = ss.nq; }   /* 한 쪽만: 재봉선이 상자의 옆변 - 그 줄에 딱 맞춤 */
          cut = cutPages(w, h, orderQuad(q), gutter, () => rgb.clone()); lap("gut"); }
      } finally { if (rgb !== rgb0) rgb.delete(); rgb0.delete(); }
    }
    if (q && kind === "paper") { const Q = orderQuad(q), L = Q.map((p, i) => Math.hypot(Q[(i + 1) % 4][0] - p[0], Q[(i + 1) % 4][1] - p[1])); let sg = 0, cv = true; for (let i = 0; i < 4; i++) { const a = Q[i], b = Q[(i + 1) % 4], c = Q[(i + 2) % 4], cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), s1 = Math.sign(cr); if (sg && s1 !== sg) cv = false; sg = s1 || sg; }
      if (!cv || Math.min(...L) < 0.12 * Math.max(...L)) { q = null; gutter = null; seam = -1; kind = "none"; } }   /* (12-14 찌그러진 네모(두 꼭짓점이 붙은 세모 등)는 버림: 손 올린 책에서 나왔음) */
    /* (12-15 1214z10: 종이 찾기 뒤 "바깥 네모 보기"(1214y, z3부터 덩어리 후보 포함)를 뺌 - 흰 문서마다 0.16~0.25초를 더 써서 폰에서 영수증 전체 찾기가 1초 넘게 걸렸고, 영수증 손 영상 4 % 안 53·45 % → 뺀 뒤 61·56 %. 샘플 영상(흰 표지 + 파란 띠 책 포함) 77·78 → 75·76 %로 거의 같음 - 새 모델이 책 전체를 잡아 줌) */
    let sk = -1; if ((q && !sup) || d.hq) { const LB = labBlur(img, 512), k = LB.s, off = Math.max(3, Math.round(0.012 * Math.max(LB.W, LB.H))), SP = (Q) => { const sp = sideSupport(LB.L7, LB.W, LB.H, orderQuad(Q).map((p) => [p[0] * k, p[1] * k]), off, 14).filter((v, i) => i !== sk); return [Math.min(...sp), sp.reduce((a, v) => a + v, 0) / sp.length]; };   /* (재봉선 쪽 변은 양옆이 같은 종이라 또렷함을 재지 않음) */
      try { if (q && !sup) { sk = seam === 0 ? 3 : seam === 1 ? 1 : -1; sup = SP(q); sk = -1; } if (d.hq) hsup = SP(d.hq.map((p) => [p[0] * w, p[1] * h])); } finally { LB.lab.delete(); } lap("sup"); }
  return { sup, hsup, tm, q: q ? orderQuad(q).map((p) => [p[0] / w, p[1] / h]) : null, gutter: gutter ? gutter.map((p) => [p[0] / w, p[1] / h]) : null, kind, ls, cut, seam };
}
// 근처 찾기 (12-14 기준: 모델 = 어디에 있나, 엔진 = 변이 정확히 어디냐). 화면은 씨앗 네모(모델 또는 잡은 선) 둘레만 잘라 보냄 → 그 안에서
// ① 전체 찾기 그대로(잘린 그림이라 책상·키보드 선이 적고, 멀리 있는 종이도 크게 보임) ② 씨앗의 네 변을 각각 ±R칸 안에서 가장 센 경계로(근처 맞추기) ③ 씨앗 그대로
// → 씨앗과 크게 다르지 않은(씨앗 크기의 15 %, 책 22 % 안) 것 중 네 변이 가장 또렷한 것. 좌표는 잘린 그림 기준(0~1)으로 돌려줌
function findNear(data, w, h, mode, d) {
  const t0 = performance.now(), img = new ImageData(data, w, h), seed = orderQuad(d.seed.map((p) => [p[0] * w, p[1] * h])), dg = Math.hypot(...[0, 1].map((k) => Math.max(...seed.map((p) => p[k])) - Math.min(...seed.map((p) => p[k]))));
  const rel = (Q) => Math.max(...orderQuad(Q).map((p, i) => Math.hypot(p[0] - seed[i][0], p[1] - seed[i][1]))) / dg, lim = mode === "book" ? 0.22 : 0.15, C = [];
  const F = findIn(data, w, h, mode, d); let fq = F.q ? F.q.map((p) => [p[0] * w, p[1] * h]) : null;
  const LB = labBlur(img, 512), k = LB.s, off = Math.max(3, Math.round(0.012 * Math.max(LB.W, LB.H)));
  try { const SP = (Q) => { const sp = sideSupport(LB.L7, LB.W, LB.H, orderQuad(Q).map((p) => [p[0] * k, p[1] * k]), off, 14); return [Math.min(...sp), sp.reduce((a, v) => a + v, 0) / 4]; };
    if (fq && quadShapeOk(orderQuad(fq)) && rel(fq) < lim) C.push({ q: fq, sup: F.sup || SP(fq), kind: F.kind, gutter: F.gutter, src: "full" });
    self.NEAR_R = Math.round(0.06 * dg * k); const r = nearFit(LB, orderQuad(seed.map((p) => [p[0] * k, p[1] * k]))); self.NEAR_R = 0; const nq = r.q.map((p) => [p[0] / k, p[1] / k]);
    if (quadShapeOk(orderQuad(nq)) && rel(nq) < lim) C.push({ q: nq, sup: r.sup, kind: "near", src: "near" });
    if (mode === "book" && self.OUT_ON) { const base = quadShapeOk(orderQuad(nq)) && rel(nq) < lim ? nq : seed, o = outWalk(LB, orderQuad(base.map((p) => [p[0] * k, p[1] * k])), Math.round((self.OUT_R ?? 0.08) * dg * k));   /* (책: 바깥 걷기 후보 - 12-14 시험에서 책상 무늬까지 걸어 나가 나빠짐(정지 사진 39→36~38/48) → 기본 끔, OUT_ON으로 켬) */
      if (o) { const oq = o.q.map((p) => [p[0] / k, p[1] / k]); if (rel(oq) < lim) C.push({ q: oq, sup: SP(oq), kind: "out", src: "out", sh: o.sh }); } }
    C.push({ q: seed, sup: SP(seed), kind: "seed", src: "seed" });
  } finally { LB.lab.delete(); }
  const sc = (c) => c.sup[1] + 0.5 * c.sup[0] + (mode === "book" && (c.src === "full" || c.src === "out") ? 0.15 : 0) - (c.src === "seed" ? 0.05 : 0);   // 또렷함(평균 + 가장 약한 변 절반). 책은 전체 찾기(책 바깥·접힘까지) 쪽에 덤, 씨앗 그대로는 조금 감점
  C.sort((a, b) => sc(b) - sc(a)); if (mode === "book" && fq && (F.seam >= 0 || F.gutter) && C[0].src !== "full" && quadShapeOk(orderQuad(fq))) C.unshift({ q: fq, sup: F.sup, kind: F.kind, gutter: F.gutter, src: "full" });   /* (재봉선까지 확인된 것이 먼저 - 비스듬한 씨앗에 끌려가지 않게) */
  const b = C[0];
  return { q: orderQuad(b.q).map((p) => [p[0] / w, p[1] / h]), sup: b.sup, kind: b.src === "full" ? b.kind : b.kind, src: b.src, gutter: b.src === "full" && b.gutter ? b.gutter : null, seam: b.src === "full" ? F.seam : -1, cut: F.cut | 0, ls: F.ls, alts: C.map((c) => [c.src, +c.sup[0].toFixed(2), +c.sup[1].toFixed(2), +rel(c.q).toFixed(3)]), altq: self.ALTQ ? C.map((c) => [c.src, orderQuad(c.q).map((p) => [p[0] / w, p[1] / h]), c.sh || null]) : undefined, tm: { all: Math.round(performance.now() - t0) } };
}
