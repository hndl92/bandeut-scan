// (시험 공용) 책 사진 한 장 → 글 상자 찾기에 넣을 값들(쪽의 네 모서리 + 짝 쪽 값). 웹의 실제 흐름과 같은 함수들로 쪽을 나눔.
// 쪽마다 그냥 한 번, 그리고 두 쪽이면 서로의 글자 높이 · 줄 간격을 짝 값으로 준 것도(느슨한 기준 · "짝과 닮지 않음" 가지)
const bfPages = (cv_) => { ST.mode = "3d"; ST.f35 = null; const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); let q = null, gutter = null;
  try { q = detectPaper(rgb).corners; self.SPREAD_LOG = null; let gut = null;
    if (q) { const q0 = orderQuad(q), sq = spreadQuad(rgb, q0); if (sq) q = sq; else if (self.SPREAD_LOG && self.SPREAD_LOG.gut) { q = q0; gut = self.SPREAD_LOG.gut; } q = cornerTips(rgb, orderQuad(q), gut); gutter = self.SPREAD_LOG && self.SPREAD_LOG.used ? self.SPREAD_LOG.gutter : findGutter(rgb, orderQuad(q)); }
  } finally { rgb.delete(); }
  if (!q) return []; const W = cv_.width, H = cv_.height; q = q.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]); if (gutter) gutter = gutter.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]);
  const oq = orderQuad(q), g = gutter && gutPins(oq, gutter, true).length === 2 ? gutter.slice().sort((a, b) => a[1] - b[1]) : null; return pageQuads(oq, g); };
const bfPrep = (cv_) => { const pqs = bfPages(cv_), out = pqs.map((pq) => ({ quad: pq, hint: null })), fs = pqs.map((pq) => { try { return D3.findBlock2d(cv_, pq); } catch (e) { return null; } });
  if (pqs.length === 2) for (const [i, j] of [[0, 1], [1, 0]]) if (fs[i] && fs[i].kind === "text" && fs[i].xhP) out.push({ quad: pqs[j], hint: { xh: fs[i].xhP, sp: fs[i].spP } });
  // (가지를 더 타게 하는 변형 - 늘 같게) 짝 값이 안 맞는 경우(글자 높이 1.5배) · 쪽의 위 40 % 만 · 가운데 띠(30~70 %) 만 · 쪽의 왼쪽 55 % 만
  const cut = (pq, u0, v0, u1, v1) => { const at = (u, v) => { const t = [pq[0][0] + (pq[1][0] - pq[0][0]) * u, pq[0][1] + (pq[1][1] - pq[0][1]) * u], b = [pq[3][0] + (pq[2][0] - pq[3][0]) * u, pq[3][1] + (pq[2][1] - pq[3][1]) * u]; return [t[0] + (b[0] - t[0]) * v, t[1] + (b[1] - t[1]) * v]; }; return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]; };
  if (pqs.length) { const i0 = fs.findIndex((f) => f && f.kind === "text" && f.xhP), L = pqs.length - 1; if (i0 >= 0) out.push({ quad: pqs[i0], hint: { xh: fs[i0].xhP * 1.5, sp: fs[i0].spP } });
    out.push({ quad: cut(pqs[0], 0, 0, 1, 0.4), hint: null }, { quad: cut(pqs[L], 0, 0.3, 1, 0.7), hint: null }, { quad: cut(pqs[0], 0, 0, 0.55, 1), hint: null }); }
  return out; };
const bfFlat = (p) => p.quad.flat().concat(p.hint ? [1, p.hint.xh, p.hint.sp] : [0, 0, 0]);
