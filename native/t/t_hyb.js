async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a), LS = [2200, 1500];
  const flat = (cs) => { const o = [cs.length]; for (const c of cs) { o.push(c.p.length, ...c.p, ...c.c, c.base ? c.base.length : -1, ...(c.base || [])); } return o; };
  self.NO_HYB = false; ST.f35 = null;
  for (let a = 0; a < urls.length; a++) for (let cf = 0; cf < 2; cf++) { if (cf === 1 && (a + 1) % 2 === 0) continue;
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height;
    cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0); const W = bm.width, H = bm.height, A = (a + 1) + (cf ? "s_" : "_");
    let cs = [[W * 0.02, H * 0.015], [W * 0.985, H * 0.02], [W * 0.975, H * 0.985], [W * 0.015, H * 0.975]]; { const tr = await fetch(urls[a].replace(/\.png$/, ".txt")); if (tr.ok) { const v = (await tr.text()).trim().split(/\s+/).map(Number); if (v.length === 8) cs = [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]], [v[6], v[7]]]; } } const t0 = performance.now();
    self.LAST_W0 = 0; self.GUT_LOG = null; self.FLAT_LOG_KS = null; self.FLAT_LOG = null; self.CV_LOG = null; const R = await runScan(cv_, cs, LS[cf], () => {}, {}), ms = Math.round(performance.now() - t0);
    { const nt = [R.engine === "3d" ? 1 : 0, R.net ? R.net.L.length : -1]; if (R.net) R.net.L.forEach((l, i) => { nt.push(R.net.M[i] ? 1 : 0); for (const p of l) nt.push(p[0], p[1]); }); out[A + "net"] = await cmp(A + "net", D(nt)); out["_h" + A] = (R.engine || "2d") + " " + JSON.stringify(self.HYB_T3 || {}); self.HYB_T3 = null; }
    const hd = [R.W, R.H, R.orient || 0, R.black, R.xh, R.photo ? 1 : 0, R.photo ? 0 : self.LAST_W0, R.rows.length];
    for (const r of R.rows) for (const k of ["h", "v", "t"]) { const q = r[k]; hd.push(q ? 1 : 0, q ? q.n : 0, q ? q.med : 0, q ? q.max : 0); }
    out[A + "hd"] = await cmp(A + "hd", D(hd)); out[A + "ng"] = await cmp(A + "ng", R.ng || D([-1])); out[A + "tru"] = await cmp(A + "tru", R.tru ? new Uint8Array(R.tru.buffer, R.tru.byteOffset, R.tru.length) : D([-1]));
    if (R.bw8) out[A + "bw8"] = await cmp(A + "bw8", R.bw8);
    const g = R.guides; out[A + "guides"] = await cmp(A + "guides", D([...flat(g.rulesH), ...flat(g.rulesV), ...flat(g.tlines), ...flat(g.rowlines || [])]));
    out["_" + A] = [R.W + "x" + R.H, ms + "ms", JSON.stringify(self.CV_LOG), JSON.stringify(self.FLAT_LOG), "o" + (R.orient || 0), "rows" + R.rows.length, R.photo ? "photo" : "", JSON.stringify(self.PASS_LOG), "gut" + !!(self.GUT_LOG && self.GUT_LOG.c), "upr" + !!(self.UPRIGHT_LOG && self.UPRIGHT_LOG.applied), JSON.stringify(self.FLAT_LOG_KS)].join(" "); }
  return out;
}
