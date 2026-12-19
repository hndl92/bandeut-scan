async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a), KC = { cover: 1, contour: 2, blob: 3, cover0: 4, none: 0 };
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height;
    cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0); const W = bm.width, H = bm.height, A = (a + 1) + "_"; let cs = [[0.12, 0.10], [0.88, 0.13], [0.90, 0.90], [0.10, 0.88]].map(([x, y]) => [x * W, y * H]); { const tr = await fetch(urls[a].replace(/\.png$/, ".txt")); if (tr.ok) { const v = (await tr.text()).trim().split(/\s+/).map(Number); if (v.length === 8) cs = [[v[0], v[1]], [v[2], v[3]], [v[4], v[5]], [v[6], v[7]]]; } }
    const s0 = Math.min(1, 640 / Math.max(W, H)), w = Math.max(16, Math.round(W * s0)), h = Math.max(16, Math.round(H * s0)), cvs = new OffscreenCanvas(w, h), g = cvs.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(cv_, 0, 0, w, h);
    let t0 = performance.now(); const LB = labBlur(g.getImageData(0, 0, w, h), 512), cq = contourQuad(LB), bq = blobQuads(LB), c0 = cq.map((q) => ({ q, kind: "contour" })).concat(bq.map((b) => ({ q: b.q, kind: "blob" }))), b = pickBest(LB, c0), m1 = Math.round(performance.now() - t0); LB.lab.delete(); if (LB.E) LB.E.delete();
    out[A + "cq"] = await cmp(A + "cq", D(cq.flat(2))); out[A + "bq"] = await cmp(A + "bq", D(bq.map((x) => x.q.flat().concat([x.fill])).flat())); out[A + "pb"] = await cmp(A + "pb", D(b ? b.q.flat().concat([b.mn, b.av, b.a, KC[b.kind]]) : [-1]));
    t0 = performance.now(); self.COVER_LOG = null; const r = coverQuad(cv_), m2 = Math.round(performance.now() - t0), CL = JSON.stringify(self.COVER_LOG); out[A + "cov"] = await cmp(A + "cov", D(r ? r.flat() : [-1]));
    t0 = performance.now(); const pq = picQuad(cv_), m3 = Math.round(performance.now() - t0), PL = self.PICQ_LOG; out[A + "pq"] = await cmp(A + "pq", D((pq ? pq.flat() : [-1]).concat([KC[PL.kind], PL.skip])));
    out["_s" + A] = JSON.stringify([await cmp(A + "pqs", D(pq ? pq.flat() : [-1, -1, -1, -1, -1, -1, -1, -1])), await cmp(A + "pqk", D([KC[PL.kind]]))].map((x) => [x.n, +x.max.toFixed(2)]));
    const rgba = CV.imread(cv_), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete();
    const Qs = [cs, cs.map((p, i) => (i === 2 ? [p[0] - 0.07 * W, p[1] - 0.05 * H] : p.slice())), cs.map((p, i) => (i === 0 ? [p[0] + 0.05 * W, p[1]] : i === 3 ? [p[0] + 0.06 * W, p[1]] : p.slice()))]; if (pq) Qs.push(pq); let wl = "", m4 = 0;
    for (let j = 0; j < Qs.length; j++) { t0 = performance.now(); self.PICWALK_LOG = null; const q1 = picWalk(rgb, Qs[j]), L = self.PICWALK_LOG; m4 += performance.now() - t0; out[A + "pw" + j] = await cmp(A + "pw" + j, D(q1.flat().concat([L.used ? 1 : 0]))); wl += (L.used ? "used" : L.walk || "-") + " | "; }
    rgb.delete(); out["_" + A] = `cand ${cq.length}+${bq.length} best ${b ? b.kind : "-"} | cover ${r ? 1 : 0} ${CL} | picQuad ${PL.kind} skip ${PL.skip} | walk ${wl}| ms ${m1} ${m2} ${m3} ${Math.round(m4)}`;
  }
  return out;
}
