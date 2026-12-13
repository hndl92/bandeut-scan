// 반듯 스캔 시험 화면(camtest.html)의 모서리 모델 일꾼 (12-14). 공개 모델 DocCornerNet LEAN(scanic-ml 0.2.0, MIT - ml/LICENSE-scanic.txt)을 작은 장면에 돌려 모서리 네 점과 '문서 있음' 점수를 냄
import { detectDocumentMl, initializeMl } from "./ml/scanic-mlDetector.js";
const OPT = { assetBaseUrl: new URL("./ml/", self.location.href).href };
let ok = false;
(async () => { try { if (initializeMl) await initializeMl(OPT); ok = true; postMessage({ type: "ready" }); } catch (e) { postMessage({ type: "fail", err: String(e && e.message || e).slice(0, 200) }); } })();
onmessage = async (e) => { const d = e.data; if (!d || d.type !== "frame") return; const t0 = performance.now(); let q = null, score = 0, err = null;
  try { const r = await detectDocumentMl(new ImageData(new Uint8ClampedArray(d.buf), d.w, d.h), OPT); score = r.score || 0; const c = r.corners;
    if (c) q = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].map((p) => [p.x / d.w, p.y / d.h]); } catch (er) { err = String(er && er.message || er).slice(0, 200); }
  postMessage({ type: "res", id: d.id, q, score, err, ms: performance.now() - t0 }); };
