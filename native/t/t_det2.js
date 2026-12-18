async (urls, cmp) => {
  const out = {}, flat = (cs) => { const o = [cs.length]; for (const c of cs) { o.push(c.p.length, c.th ?? 0, ...c.p, ...c.c, (c.t || []).length, ...(c.t || [])); } return Float64Array.from(o); };
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), gray = new CV.Mat(); CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY); const W = gray.cols, H = gray.rows, A = (a + 1) + "_";
    const xh = textHeight(inkMask(gray), W, H), ink = inkMask(gray, xh), hk = (3.2 * xh) | 0;
    const hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3), vt = closeR(openR(ink, W, H, 1, hk), W, H, 3, 1.5 * xh);
    for (const hor of [true, false]) { const K = A + (hor ? "h_" : "v_");
      const rs = curvesFromMask(hor ? hz : vt, W, H, hor, hor ? Math.max(W * 0.10, 8 * xh) : Math.max(H * 0.06, 6 * xh), 0.9 * xh);
      const ef = [], tr = []; for (const c of rs) { ef.push(edgeOfFill(rgb, W, H, c, hor, xh) ? 1 : 0); tr.push(traceRule(ink, W, H, c, hor, xh)); }
      out[K + "ef"] = await cmp(K + "ef", Float64Array.from(ef)); out[K + "tr"] = await cmp(K + "tr", flat(tr)); out[K + "dd"] = await cmp(K + "dd", flat(dedupeRules(tr.slice(), xh))); out["_n" + K] = rs.length + "/" + tr.filter((c) => c.ext).length; }
    const both = new Uint8Array(W * H); for (let i = 0; i < both.length; i++) both[i] = hz[i] | vt[i];
    const bd = dilateR(both, W, H, 5, 5), txt0 = new Uint8Array(W * H); for (let i = 0; i < txt0.length; i++) txt0[i] = ink[i] && !bd[i] ? 255 : 0;
    const txt = openR(txt0, W, H, 2, 2), blob = openR(closeR(txt, W, H, 1.6 * xh, 1), W, H, 0.8 * xh, Math.max(2, (0.3 * xh) | 0)), vd = dilateR(vt, W, H, ((0.3 * xh) | 0) | 1, 3);
    for (let i = 0; i < blob.length; i++) if (vd[i]) blob[i] = 0; out[A + "blob"] = await cmp(A + "blob", blob);
    const pieces = chainText(curvesFromMask(blob, W, H, true, 2.5 * xh, 2.6 * xh), vt, W, H, xh); out[A + "pieces"] = await cmp(A + "pieces", flat(pieces));
    const st = []; for (const c of pieces) { const s = smoothText(c, xh); st.push(s.resid, s.p.length, ...s.p, ...s.c); const b = textBase(c, s, xh); st.push(b ? b.length : -1); if (b) st.push(...b); }
    out[A + "st"] = await cmp(A + "st", Float64Array.from(st)); out["_p" + a] = pieces.length; del(rgb, gray); }
  return out;
}
