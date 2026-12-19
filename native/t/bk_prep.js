// (시험 공용) 책 사진 한 장 → 쪽마다 page2d 에 넣을 값. 웹의 실제 흐름과 같은 함수들로: 종이 찾기 → 펼침면 → 모서리 끝 → 가운데 줄 → 쪽 나누기 → 글 상자 찾기 → 상자 구역 · 테두리
const bkPrep = (cv_) => { ST.mode = "3d"; ST.f35 = null; const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); let q = null, gutter = null; const out = [];
  try { q = detectPaper(rgb).corners; self.SPREAD_LOG = null; let gut = null;
    if (q) { const q0 = orderQuad(q), sq = spreadQuad(rgb, q0); if (sq) q = sq; else if (self.SPREAD_LOG && self.SPREAD_LOG.gut) { q = q0; gut = self.SPREAD_LOG.gut; } q = cornerTips(rgb, orderQuad(q), gut); gutter = self.SPREAD_LOG && self.SPREAD_LOG.used ? self.SPREAD_LOG.gutter : findGutter(rgb, orderQuad(q)); }
  } finally { rgb.delete(); }
  if (!q) return out; const W = cv_.width, H = cv_.height; q = q.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]); if (gutter) gutter = gutter.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]);
  const oq = orderQuad(q), g = gutter && gutPins(oq, gutter, true).length === 2 ? gutter.slice().sort((a, b) => a[1] - b[1]) : null;
  for (const pq of pageQuads(oq, g)) { let f = null; try { f = D3.findBlock2d(cv_, pq); } catch (e) { f = null; } if (!f || !f.q || f.kind !== "text") { out.push(null); continue; }
    const reg = D3.blockRegion(f.q); out.push({ quad: reg.quad, long: 2800, opts: { block: reg.block, shape: D3.blockOutline(f), keep: f.keep, lines: f.lines, inv: !!f.inv } }); }
  // (가지를 더 타게 하는 변형 - 사진마다 첫 글 쪽의 글줄 수로 정해 늘 같게) 0: 글줄 · 상자 없이(줄을 여기서 다시 찾고, 가장자리에서 들어온 것 지우기) · 1: 색 있는 쪽처럼(뒤집어 보기 + 그림 색)
  { const p = out.find(Boolean), v = p && p.opts.lines && p.opts.lines.tl ? p.opts.lines.tl.length % 4 : -1;
    if (v === 0) out.push({ quad: p.quad, long: p.long, opts: { block: p.opts.block, shape: null, keep: null, lines: null, inv: false } });
    if (v === 1) out.push({ quad: p.quad, long: p.long, opts: { ...p.opts, inv: true } }); }
  return out; };
const bkFlat = (p) => { const o = p.opts, L = o.lines, a = [p.long, 0, o.inv ? 1 : 0, o.block.x0, o.block.y0, o.block.x1, o.block.y1, ...p.quad.flat()]; const sh = o.shape || []; a.push(sh.length, ...sh.flat()); const kp = o.keep || []; a.push(kp.length); for (const k of kp) a.push(k.length, ...k.flat());
  if (!L) { a.push(0); return a; } a.push(1, L.xh, L.n || 0); for (const key of ["tl", "rh"]) { const cs = L[key] || []; a.push(cs.length); for (const c of cs) a.push(c.p.length, ...c.p, ...c.c); } const fb = L.fb || []; a.push(fb.length); for (const f of fb) a.push(...f.flat()); return a; };
