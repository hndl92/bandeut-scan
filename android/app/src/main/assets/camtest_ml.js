// 반듯 스캔 시험 화면(camtest.html)의 모서리 모델 일꾼 (12-14). 공개 모델 DocCornerNet LEAN(scanic-ml 0.2.0, MIT - ml/LICENSE-scanic.txt)을 작은 장면에 돌려 모서리 네 점과 '문서 있음' 점수를 냄
import { detectDocumentMl, initializeMl } from "./ml/scanic-mlDetector.js";
const OPT = { assetBaseUrl: new URL("./ml/", self.location.href).href, numThreads: +new URL(self.location.href).searchParams.get("thr") || 1 };   /* (v2.8.0) 실 하나로 고정: 앱(APK)은 화면이 격리돼 있어 그냥 두면 여러 실로 바뀜 - 시험해 본 적 없는 길이라 성능 단계에서 따로 봄(?thr=N) */ if (new URL(self.location.href).searchParams.get("m") === "new") OPT.modelUrl = new URL("./ml/doccornernet_new.ort", self.location.href).href;   // (12-15 1214z9: 우리 사진으로 더 학습한 모델 - 화면의 [새 모델] 단추)
let ok = false;
(async () => { try { if (initializeMl) await initializeMl(OPT); ok = true; postMessage({ type: "ready" }); } catch (e) { postMessage({ type: "fail", err: String(e && e.message || e).slice(0, 200) }); } })();
onmessage = async (e) => { const d = e.data; if (!d || d.type !== "frame") return; const t0 = performance.now(); let q = null, score = 0, err = null;
  if (d.bmp) { const oc = new OffscreenCanvas(d.w, d.h), ox = oc.getContext("2d", { willReadFrequently: true }); ox.drawImage(d.bmp, 0, 0); d.bmp.close(); d.buf = ox.getImageData(0, 0, d.w, d.h).data.buffer; d.bmp = null; }   /* (12-14 1214k: 화면이 영상을 그림(ImageBitmap)으로 넘기면 여기서 칸 값으로 바꿈 - 화면 쪽 멈춤 없앰) */
  try { const r = await detectDocumentMl(new ImageData(new Uint8ClampedArray(d.buf), d.w, d.h), OPT); score = r.score || 0; const c = r.corners;
    if (c) q = [c.topLeft, c.topRight, c.bottomRight, c.bottomLeft].map((p) => [p.x / d.w, p.y / d.h]); } catch (er) { err = String(er && er.message || er).slice(0, 200); }
  postMessage({ type: "res", id: d.id, q, score, err, ms: performance.now() - t0 }); };
