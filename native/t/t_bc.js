async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
    const A = (a + 1) + "_"; ST.mode = "3d"; ST.f35 = null; const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); const W = cv_.width, H = cv_.height, t0 = performance.now();
    try { const r = detectPaper(rgb); let q = r.corners, gutter = null; const unc = !q || r.info.uncertain; self.SPREAD_LOG = null; let gut = null;
      if (!q) { out[A + "bc"] = await cmp(A + "bc", D([0, 1])); continue; }
      { const q0 = orderQuad(q), sq = spreadQuad(rgb, q0); if (sq) q = sq; else if (self.SPREAD_LOG && self.SPREAD_LOG.gut) { q = q0; gut = self.SPREAD_LOG.gut; } }
      q = cornerTips(rgb, orderQuad(q), gut); gutter = self.SPREAD_LOG && self.SPREAD_LOG.used ? self.SPREAD_LOG.gutter : findGutter(rgb, orderQuad(q)); const ms = Math.round(performance.now() - t0);
      q = q.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]); if (gutter) gutter = gutter.map(([x, y]) => [clamp(x, 0, W - 1), clamp(y, 0, H - 1)]);
      const v = [1, unc ? 1 : 0, ...q.flat(), gutter ? 1 : 0]; if (gutter) v.push(...gutter.flat());
      const oq = orderQuad(q), g = gutter && gutPins(oq, gutter, true).length === 2 ? gutter.slice().sort((a2, b2) => a2[1] - b2[1]) : null, pq = pageQuads(oq, g); v.push(pq.length, ...pq.flat(2)); out[A + "bc"] = await cmp(A + "bc", D(v));
      out["_" + A] = "쪽 " + pq.length + " 가운데 줄 " + (gutter ? 1 : 0) + " 펼침면 " + JSON.stringify(self.SPREAD_LOG && { used: self.SPREAD_LOG.used, gut: self.SPREAD_LOG.gut, why: self.SPREAD_LOG.why, color: self.SPREAD_LOG.colorPage }) + " " + ms + "ms";
      { const ax = D3.textAxis(cv_, oq); out[A + "ax"] = await cmp(A + "ax", D([ax])); out["_" + A] += " | 글줄 방향 " + ax.toFixed(2); }
      for (let so = 0; so < 2; so++) { D3.orientLog = null; const o = D3.orient(cv_, oq, so === 1), L = D3.orientLog || {}, few = L.why === "few lines"; out[A + "or" + so] = await cmp(A + "or" + so, D(so === 1 ? [o.deg, o.sure ? 1 : 0, L.base, L.across, L.down == null ? -1 : L.down, 0, 0, 0, 0, 0, 0, 0, 0, 0] : few ? [o.deg, 0, o.deg, L.across, L.down == null ? -1 : L.down, 1, 0, 0, 0, 0, 0, 0, 0, 0] : [o.deg, o.sure ? 1 : 0, L.base, L.across, L.down == null ? -1 : L.down, 0, L.gR, L.gL, L.lo, L.hi, L.para, L.punct, L.asc, L.score])); if (so === 0) out["_" + A] += " | 방향 " + o.deg + (o.sure ? " 확실" : "") + " " + JSON.stringify(L).slice(0, 110); }
      { D3.orientLog = null; const o = D3.orient(cv_, orderQuad(pq[0]), false), L = D3.orientLog || {}; out[A + "orp"] = await cmp(A + "orp", D([o.deg, o.sure ? 1 : 0, L.why === "few lines" ? o.deg : L.base, L.across, L.down == null ? -1 : L.down, L.why === "few lines" ? 1 : 0, L.why === "few lines" ? 0 : L.score])); out["_" + A] += " | 첫 쪽 방향 " + o.deg; }
      for (let k = 0; k < pq.length; k++) { self.SPREAD_LOG = null; const o = spreadQuad(rgb, orderQuad(pq[k])), L = self.SPREAD_LOG || {}, w = [o ? 1 : 0, L.used ? 1 : 0, L.gut ? 1 : 0, L.gut ? L.gut[0] : 0, L.gut ? L.gut[1] : 0]; if (o) w.push(...o.flat(), ...L.gutter.flat()); out[A + "sq" + k] = await cmp(A + "sq" + k, D(w)); out["_" + A] += " | 쪽" + k + " 넓히기 " + (o ? "됨" : "안 됨(" + (L.why || "") + ")") + (L.colorPage ? " 색" : ""); }
      { const c = [0, 0]; for (const p of oq) { c[0] += p[0] / 4; c[1] += p[1] / 4; } const s = oq.map((p) => [c[0] + 0.95 * (p[0] - c[0]), c[1] + 0.95 * (p[1] - c[1])]), g2 = findGutter(rgb, s); out[A + "fg"] = await cmp(A + "fg", D(g2 ? [1, ...g2.flat()] : [0])); out["_" + A] += " | 줄 다시 " + (g2 ? "찾음" : "없음(" + ((self.GUTTER_LOG || {}).why || "") + ")"); }
    } finally { rgb.delete(); } }
  return out;
}
