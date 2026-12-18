async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), A = (a + 1) + "_", c = async (k, v) => { out[k] = await cmp(k, v); };
    const SH = { sm: null, ok: false }, pm = paperMap(rgb, 640, null, SH); pm.sideCache = new Map(); await c(A + "P", pm.P); await c(A + "gx", pm.gx); await c(A + "gy", pm.gy); await c(A + "AA", pm.AA); await c(A + "BB", pm.BB);
    const { horiz, vert } = lineCandidates(pm), { W, H } = pm, L = [W, H, pm.sc, SH.ok ? 1 : 0, horiz.length, vert.length]; for (const v of [horiz, vert]) for (const l of v) L.push(l.nx, l.ny, l.rho, l.border ? -1 : l.step); await c(A + "lines", D(L));
    const cands = [];
    for (let a2 = 0; a2 < horiz.length; a2++) for (let b = a2 + 1; b < horiz.length; b++) for (let c2 = 0; c2 < vert.length; c2++) for (let d = c2 + 1; d < vert.length; d++) {
      let h1 = horiz[a2], h2 = horiz[b], v1 = vert[c2], v2 = vert[d]; const yAt = (l) => (l.rho - l.nx * W / 2) / l.ny, xAt = (l) => (l.rho - l.ny * H / 2) / l.nx;
      if (yAt(h1) > yAt(h2)) [h1, h2] = [h2, h1]; if (xAt(v1) > xAt(v2)) [v1, v2] = [v2, v1];
      if (yAt(h2) - yAt(h1) < 0.2 * H || xAt(v2) - xAt(v1) < 0.2 * W) continue;
      const q = [intersect(h1, v1), intersect(h1, v2), intersect(h2, v2), intersect(h2, v1)]; if (q.some((p) => !p)) continue;
      const ia = horiz.indexOf(h1), ib = horiz.indexOf(h2), ic = vert.indexOf(v1), id = vert.indexOf(v2);
      const r = quadScore(pm, q, [h1.border, v2.border, h2.border, v1.border], [`h${ia}|${ic}|${id}`, `v${id}|${ia}|${ib}`, `h${ib}|${id}|${ic}`, `v${ic}|${ib}|${ia}`]); if (r) cands.push({ q, ...r }); }
    for (const kf of [0.03, 0.06, 0.1]) {
      const k = Math.max(3, Math.round(kf * Math.max(W, H))) | 1, se = CV.getStructuringElement(CV.MORPH_RECT, new CV.Size(k, k)), o = new CV.Mat(), m = new CV.Mat(); CV.morphologyEx(pm.mat, o, CV.MORPH_OPEN, se);
      CV.threshold(o, m, 0, 255, CV.THRESH_BINARY + CV.THRESH_OTSU); const cs = new CV.MatVector(), hi = new CV.Mat(); CV.findContours(m, cs, hi, CV.RETR_EXTERNAL, CV.CHAIN_APPROX_NONE);
      const list = []; for (let i = 0; i < cs.size(); i++) { const cc = cs.get(i); list.push([CV.contourArea(cc), cc]); } list.sort((x, y) => y[0] - x[0]);
      for (const [ar, cc] of list.slice(0, 3)) { if (ar / (W * H) < 0.06) continue; const q = orderQuad(quadFromContour(cc)), r = quadScore(pm, q, [false, false, false, false]); if (r) cands.push({ q, ...r, blob: kf }); }
      list.forEach(([, cc]) => cc.delete()); del(se, o, m, cs, hi); }
    cands.sort((x, y) => y.score - x.score);
    const C = [cands.length]; for (const q of cands) C.push(...q.q.flat(), q.score, q.area, q.med, q.unif, ...q.sides, q.blob || 0); await c(A + "cands", D(C));
    let sp = -2; if (cands.length > 1) { const s2 = stripSide(pm, cands); sp = s2 ? cands.indexOf(s2.c) : -1; } const R = [sp];
    if (cands.length) { const best = cands[0], L2 = 1400, sc2 = Math.min(1, L2 / Math.max(rgb.rows, rgb.cols)), f0 = sc2 / pm.sc, W2 = Math.round(rgb.cols * sc2), H2 = Math.round(rgb.rows * sc2);
      const q0 = best.q.map(([x, y]) => [clamp(x * f0, 0, W2 - 1), clamp(y * f0, 0, H2 - 1)]), pm2 = paperMap(rgb, L2, q0), f = pm2.sc / pm.sc; let q = best.q.map(([x, y]) => [clamp(x * f, 0, pm2.W - 1), clamp(y * f, 0, pm2.H - 1)]);
      q = refineOnMap(pm2, q); for (const p of q) R.push(p[0] / pm2.sc, p[1] / pm2.sc); out["_" + (a + 1)] = cands.length + " best " + best.score.toFixed(3) + " " + JSON.stringify(q.map((p) => p.map((v) => Math.round(v / pm2.sc)))) + " strip " + sp; }
    await c(A + "ref", D(R)); del(pm.mat, pm.matA, pm.matB); if (SH.sm) SH.sm.delete(); rgb.delete(); }
  return out;
}
