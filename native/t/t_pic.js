async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a), CSF = [[0.12, 0.10], [0.88, 0.13], [0.90, 0.90], [0.10, 0.88]]; ST.f35 = null;
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height;
    cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0); const W = bm.width, H = bm.height, A = (a + 1) + "_"; let cs = CSF.map(([x, y]) => [x * W, y * H]); { const tr = await fetch(urls[a].replace(/\.png$/, ".txt")); if (tr.ok) { const v = (await tr.text()).trim().split(/\s+/).map(Number); if (v.length === 8) cs = [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]], [v[6], v[7]]]; } }
    // 1) 지도만: picFlatMap(rgb, Q, 1100 x 비율, f35 없음)
    const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); const w1 = 1100, h1 = Math.round(1100 * H / W);
    self.EDGEFLAT_LOG = null; const pf = picFlatMap(rgb, cs, w1, h1, null), L = self.EDGEFLAT_LOG; rgb.delete();
    out[A + "sides"] = await cmp(A + "sides", D(L.sides.map((v) => (typeof v === "number" ? v : -999)).concat([pf ? 1 : 0, pf ? L.sag : 0, pf ? L.fit : 0])));
    if (pf) { out[A + "mx"] = await cmp(A + "mx", pf.MX.data32F.slice()); out[A + "my"] = await cmp(A + "my", pf.MY.data32F.slice()); pf.MX.delete(); pf.MY.delete(); }
    // 2) 그림 펴기 전체: runScan(…, { flat: true })
    const t0 = performance.now(), R = await runScan(cv_, cs, 2200, () => {}, { flat: true }), ms = Math.round(performance.now() - t0);
    out[A + "hd"] = await cmp(A + "hd", D([R.W, R.H, R.photo ? 1 : 0])); out[A + "tru"] = await cmp(A + "tru", new Uint8Array(R.tru.buffer, R.tru.byteOffset, R.tru.length)); out[A + "bw8"] = await cmp(A + "bw8", R.bw8);
    out["_" + A] = [R.W + "x" + R.H, ms + "ms", JSON.stringify(self.EDGEFLAT_LOG)].join(" ");
  }
  return out;
}
