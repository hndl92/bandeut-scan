// 반듯 스캔 시험 화면(camtest.html)의 두 번째 모서리 모델 일꾼 (12-14 판 1214i). DocAligner fastvit_t8 (DocsaidLab, Apache-2.0 - ml2/LICENSE-docaligner.txt)
// 256×256으로 줄인 장면 → 모서리마다 확률 지도(128×128) → 0.3 아래는 지우고, 나머지를 오츠 문턱으로 나눠 가장 큰 덩어리의 가운데 = 꼭짓점 (개발사 파이썬 코드와 같은 방식)
// 점수 = 네 모서리 봉우리 가운데 가장 낮은 것 (0.3 넘으면 찾은 것으로 봄)
import * as ort from "./ml2/ort.wasm.min.mjs";
ort.env.wasm.wasmPaths = new URL("./ml2/", self.location.href).href; ort.env.wasm.numThreads = 1;
let S = null; const N = 256, M = 128, X = new Float32Array(3 * N * N);
function lin(px, w, h) {                             // OpenCV INTER_LINEAR과 같은 줄이기: 칸 가운데를 맞춘 자리에서 둘레 네 칸을 섞음 (넓은 범위를 평균하지 않음) → 0~1, 색 판 순서
  const sx = w / N, sy = h / N, n = N * N;
  for (let y = 0; y < N; y++) { let fy = (y + 0.5) * sy - 0.5, y0 = Math.floor(fy); let wy = fy - y0; if (y0 < 0) { y0 = 0; wy = 0; } if (y0 >= h - 1) { y0 = h - 1; wy = 0; } const y1 = Math.min(h - 1, y0 + 1);
    for (let x = 0; x < N; x++) { let fx = (x + 0.5) * sx - 0.5, x0 = Math.floor(fx); let wx = fx - x0; if (x0 < 0) { x0 = 0; wx = 0; } if (x0 >= w - 1) { x0 = w - 1; wx = 0; } const x1 = Math.min(w - 1, x0 + 1);
      const a = 4 * (y0 * w + x0), b = 4 * (y0 * w + x1), c = 4 * (y1 * w + x0), e = 4 * (y1 * w + x1), o = y * N + x;
      for (let k = 0; k < 3; k++) X[k * n + o] = ((px[a + k] * (1 - wx) + px[b + k] * wx) * (1 - wy) + (px[c + k] * (1 - wx) + px[e + k] * wx) * wy) / 255; } } }
(async () => { try { S = await ort.InferenceSession.create(new URL("./ml2/docaligner_t8.onnx", self.location.href).href, { executionProviders: ["wasm"], graphOptimizationLevel: "all" }); postMessage({ type: "ready" }); }
  catch (e) { postMessage({ type: "fail", err: String(e && e.message || e).slice(0, 200) }); } })();
function corner(h, off) {                          // 확률 지도 하나(128×128) → [x, y](0~1) 또는 null, 봉우리
  let pk = 0; const v = new Uint8Array(M * M), hist = new Float64Array(256);
  for (let i = 0; i < M * M; i++) { const p = h[off + i]; if (p > pk) pk = p; const u = p < 0.3 ? 0 : Math.round(Math.min(1, p) * 255); v[i] = u; hist[u]++; }
  if (pk < 0.3) return { p: null, pk };
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t]; let sB = 0, wB = 0, best = -1, th = 0;   // 오츠 문턱(0 칸 포함, cv2와 같음)
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = M * M - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, b = wB * wF * (mB - mF) * (mB - mF); if (b > best) { best = b; th = t; } }
  const lab = new Int32Array(M * M); let nl = 0, bestA = 0, bx = 0, by = 0; const st = [];
  for (let i = 0; i < M * M; i++) { if (v[i] <= th || lab[i]) continue; nl++; let a = 0, sx = 0, sy = 0; st.push(i); lab[i] = nl;
    while (st.length) { const k = st.pop(), x = k % M, y = (k / M) | 0; a++; sx += x; sy += y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if ((dx || dy) && xx >= 0 && yy >= 0 && xx < M && yy < M) { const j = yy * M + xx; if (v[j] > th && !lab[j]) { lab[j] = nl; st.push(j); } } } }
    if (a > bestA) { bestA = a; bx = sx / a; by = sy / a; } }
  return bestA ? { p: [(bx + 0.5) / M, (by + 0.5) / M], pk } : { p: null, pk }; }
onmessage = async (e) => { const d = e.data; if (!d || d.type !== "frame" || !S) return; const t0 = performance.now(); let q = null, score = 0, err = null;
  try { lin(new Uint8ClampedArray(d.buf), d.w, d.h);   /* (12-14: 이 모델은 OpenCV 직선 줄이기(부드럽게 하지 않음)로 학습됨 → 똑같이 줄여야 함. 브라우저의 부드러운 줄이기로는 문서 11 → 6장) */
    const o = await S.run({ img: new ort.Tensor("float32", X, [1, 3, N, N]) }), h = o.heatmap.data, c = [0, 1, 2, 3].map((k) => corner(h, k * M * M));
    score = Math.min(...c.map((r) => r.pk)); if (c.every((r) => r.p)) q = c.map((r) => r.p); } catch (er) { err = String(er && er.message || er).slice(0, 200); }
  postMessage({ type: "res", id: d.id, q, score, err, ms: performance.now() - t0 }); };
