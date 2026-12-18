async (urls, cmp) => {
  const out = {}, flat = (cs) => { const o = [cs.length]; for (const c of cs) { o.push(c.p.length, c.th ?? 0, ...c.p, ...c.c, (c.t || []).length, ...(c.t || [])); } return Float64Array.from(o); };
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), gray = new CV.Mat(); CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY); const W = gray.cols, H = gray.rows, A = (a + 1) + "_";
    const ink0 = inkMask(gray); out[A + "ink0"] = await cmp(A + "ink0", ink0); const xh = textHeight(ink0, W, H); out[A + "xh"] = xh;
    const wk = {}, ink = inkMask(gray, xh, wk); out[A + "ink"] = await cmp(A + "ink", ink); out[A + "weak"] = await cmp(A + "weak", wk.a); const wk2 = { t: 0.86 }, ink2 = inkMask(gray, xh, wk2); out[A + "ink2"] = await cmp(A + "ink2", ink2); out[A + "weak2"] = await cmp(A + "weak2", wk2.a);
    const hk = (3.2 * xh) | 0, hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3), vt = closeR(openR(ink, W, H, 1, hk), W, H, 3, 1.5 * xh); out[A + "hz"] = await cmp(A + "hz", hz); out[A + "vt"] = await cmp(A + "vt", vt);
    const m1 = dilateR(ink, W, H, 5, 5), m2 = openR(ink, W, H, 2, 2), m3 = mmBox(ink, W, H, 25, 3, "e"), m4 = mmBox(ink, W, H, 7, 40, "de"), m5 = mmBox(ink, W, H, 19, 19, "d"); for (const [k, m] of [["m1", m1], ["m2", m2], ["m3", m3], ["m4", m4], ["m5", m5]]) out[A + k] = await cmp(A + k, m);
    const ch = curvesFromMask(hz, W, H, true, Math.max(W * 0.10, 8 * xh), 0.9 * xh), cv2 = curvesFromMask(vt, W, H, false, Math.max(H * 0.06, 6 * xh), 0.9 * xh), cb = curvesFromMask(m1, W, H, true, 2.5 * xh, 2.6 * xh);
    out[A + "ch"] = await cmp(A + "ch", flat(ch)); out[A + "cv"] = await cmp(A + "cv", flat(cv2)); out[A + "cb"] = await cmp(A + "cb", flat(cb));
    const sm = [], st = [], rf = []; for (const c of cb) { const s = smoothRule(c, xh); st.push(straightish(s, xh) ? 1 : 0); sm.push({ ...s, th: 0, t: [] }); const r = robustFit(c.p, c.c, 2, xh); rf.push(r.resid, r.f(c.p[0]), r.f(c.p[c.p.length - 1])); }
    out[A + "sm"] = await cmp(A + "sm", flat(sm)); out[A + "st"] = await cmp(A + "st", Float64Array.from(st)); out[A + "rf"] = await cmp(A + "rf", Float64Array.from(rf)); out["_n" + a] = [ch.length, cv2.length, cb.length, xh].join("/");
    del(rgb, gray); }
  return out;
}
