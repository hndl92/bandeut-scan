async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  const fb0 = D3.findBlock2d, bo0 = bookOutline; let calls = [], outs = [];
  D3.findBlock2d = function (src, quad, again, hint) { if (!again) calls.push([...quad.flat(), hint ? 1 : 0, hint ? hint.xh : 0, hint ? hint.sp : 0]); return fb0.apply(this, arguments); };
  bookOutline = function (src, oq, blocks) { const q2 = bo0(src, oq, blocks); outs.push([1, q2 ? 1 : 0, ...oq.flat(), ...(q2 ? q2.flat() : [0, 0, 0, 0, 0, 0, 0, 0])]); return q2; };
  try { for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
    ST.mode = "3d"; ST.f35 = null; ST.wholePage = false; const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); const W = cv_.width, H = cv_.height; let q = null, gutter = null;
    try { q = detectPaper(rgb).corners; self.SPREAD_LOG = null; let gut = null;
      if (q) { const q0 = orderQuad(q), sq = spreadQuad(rgb, q0); if (sq) q = sq; else if (self.SPREAD_LOG && self.SPREAD_LOG.gut) { q = q0; gut = self.SPREAD_LOG.gut; } q = cornerTips(rgb, orderQuad(q), gut); gutter = self.SPREAD_LOG && self.SPREAD_LOG.used ? self.SPREAD_LOG.gutter : findGutter(rgb, orderQuad(q)); }
    } finally { rgb.delete(); }
    if (q) q = q.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]); if (gutter) gutter = gutter.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]);
    for (let v = 0; v < 4; v++) { const A = (a + 1) + "_" + v + "_"; let cor = [[0, 0], [W - 1, 0], [W - 1, H - 1], [0, H - 1]], g = null;
      if (v !== 2 && q) { cor = q.map((p) => p.slice()); g = gutter; if (v === 1) { const c = [0, 0]; for (const p of cor) { c[0] += p[0] / 4; c[1] += p[1] / 4; } cor = cor.map((p) => [c[0] + 0.94 * (p[0] - c[0]), c[1] + 0.94 * (p[1] - c[1])]); } }
      ST.src = cv_; ST.corners = cor; ST.auto = cor.map((p) => p.slice()); ST.gutter = g ? g.map((p) => p.slice()) : null; ST.blocks = null; ST.blocksEdited = false; ST.wholePage = v === 3; calls = []; outs = []; self.OUTREF_KEEP = undefined; const t0 = performance.now();
      blocks2dNow(true, true); const ms = Math.round(performance.now() - t0), n2 = ST.blocks ? ST.blocks.length : 0, moved = self.OUTREF_KEEP !== undefined;
      out[A + "calls"] = await cmp(A + "calls", D(calls.flat())); out[A + "out"] = await cmp(A + "out", D(outs.length ? outs[0] : [0, 0, ...orderQuad(cor).flat(), 0, 0, 0, 0, 0, 0, 0, 0]));
      out[A + "end"] = await cmp(A + "end", D([moved ? 1 : 0, ...(moved ? (self.OUTREF_KEEP || Array(n2).fill(0)) : []), ...ST.corners.flat()]));
      { const ubs = (ST.blocks || []).filter((b) => b.kind === "text" && b.up); let zm = 0, deg = 0; if (ubs.length) { const zcs = ubs.map((b) => +(b.up.z + 1.5 * (b.up.gL - b.up.gR) / Math.sqrt(b.up.gL + b.up.gR + 1)).toFixed(2)), ws = ubs.map((b) => Math.max(1, b.up.nb || 1)); zm = zcs.reduce((u, z, i) => u + z * ws[i], 0) / ws.reduce((u, w) => u + w, 0); if (zm > 0.5) deg = 180; }
        out[A + "up"] = await cmp(A + "up", D([ubs.length, deg, zm])); var upTxt = " 방향 " + deg + " (" + zm.toFixed(2) + ")"; }
      { const kc = { text: 1, ink: 2, page: 3, blank: 4 }, fin = [], ws = []; for (const b of ST.blocks || []) { const blank = b.kind === "blank"; fin.push(kc[b.kind], ...(blank ? [0, 0, 0, 0, 0, 0, 0, 0] : b.q.flat()), b.pno || 0, b.bow == null ? 2 : (b.alt && b.bow === b.alt.bow ? 1 : 0), b.keep == null ? 1 : (b.alt && b.keep === b.alt.keep ? 2 : 0), b.ext && b.ext.t ? 1 : 0, b.ext && b.ext.b ? 1 : 0, b.mir ? 1 : 0); ws.push((b.why || "") + "~" + (b.why2 || "") + "~" + (b.clamp || "")); }
        out[A + "fin"] = await cmp(A + "fin", D(fin)); out[A + "why"] = await cmp(A + "why", D(Array.from(ws.join("|"), (c) => c.charCodeAt(0)))); var finTxt = " | " + ws.join(" | ").slice(0, 150); }
      out["_" + A] = "부름 " + calls.length + " (짝 " + calls.filter((c) => c[8]).length + ") 테두리 " + (outs.length ? (outs[0][1] ? "잡힘" : "안 잡힘") : "안 함") + (moved ? " 옮김 → 그대로 둠 " + JSON.stringify(self.OUTREF_KEEP) : "") + " 쪽 " + (ST.blocks || []).map((b) => b.kind + (b.pno || 0) + (b.clamp ? "c" : "") + (/partner|both/.test(b.why || "") ? "*" : "")).join("/") + upTxt + " " + ms + "ms" + finTxt; ST.wholePage = false; } }
  } finally { D3.findBlock2d = fb0; bookOutline = bo0; }
  return out;
}
