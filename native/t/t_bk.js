async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  BK_PREP
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
    const pages = bkPrep(cv_);
    for (let k = 0; k < pages.length; k++) { const A = (a + 1) + "_" + (k + 1) + "_", p = pages[k]; if (!p) { out[A + "hd"] = await cmp(A + "hd", D([-1])); continue; }
      const t0 = performance.now(); D3.page2dLog = null; const r = await D3.page2d(cv_, p.quad, p.long, () => {}, p.opts), ms = Math.round(performance.now() - t0), L = D3.page2dLog;
      out["_" + A] = (r ? r.W + "x" + r.H : "null") + " " + ms + "ms " + JSON.stringify(L);
      if (!r) { out[A + "hd"] = await cmp(A + "hd", D([0])); continue; }
      out[A + "hd"] = await cmp(A + "hd", D([1, r.W, r.H, r.black, r.xh, r.frame.L, r.frame.R, r.frame.T, r.frame.B, r.photo ? 1 : 0]));
      out[A + "ng"] = await cmp(A + "ng", r.ng || D([-1])); out[A + "tru"] = await cmp(A + "tru", r.tru ? new Uint8Array(r.tru.buffer, r.tru.byteOffset, r.tru.length) : D([-1]));
      const tl = [r.guides.tlines.length]; for (const c of r.guides.tlines) tl.push(c.p.length, ...c.p, ...c.c, c.th); out[A + "tl"] = await cmp(A + "tl", D(tl)); } }
  return out;
}
