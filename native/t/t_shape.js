async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a), fx = (v) => Number.isFinite(v) ? v : -1;
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), W = rgb.cols, H = rgb.rows, d = detect(rgb), A = (a + 1) + "_", xh = d.xh, c = async (k, v) => { out[k] = await cmp(k, v); };
    const r = stageRow(d), k3 = (q) => q ? [1, q.n, q.med, q.max] : [0, 0, 0, 0], worst = Math.max(r.h ? r.h.max : 0, r.v ? r.v.max : 0, !r.h && r.t ? r.t.max : 0);
    await c(A + "row", D([...k3(r.h), ...k3(r.v), ...k3(r.t), worst, longLines(d, W).length]));
    const F = refineFrame(d, W, H); await c(A + "frame", D(F || [-1]));
    { const i3 = inv3([1.01, 0.02, 3, -0.015, 0.98, -4, 1e-5, -2e-5, 1]), m = mul3(i3, [0, 1, 0, -1, 0, H - 1, 0, 0, 1]), cs = [[W * 0.11, H * 0.08], [W * 0.93, H * 0.12], [W * 0.97, H * 0.9], [W * 0.05, H * 0.95]];
      const BD = rgb.data, gs = []; for (let i = 0; i < W * H; i += 13) gs.push(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
      await c(A + "misc", D([...i3, ...m, metricAspect(cs, W, H, undefined) ?? -1, metricAspect(cs, W, H, 52) ?? -1, percentile256(gs, 60), percentile256(gs, 95), percentile256(gs, 50)])); }
    const gh = d.rulesH.concat(d.tlines), st = surfaceStiffness(gh, xh, W, H); await c(A + "stiff", D([["flat", "smooth", "free"].indexOf(st.mode), fx(st.flat ?? 0), fx(st.smooth ?? 0), fx(st.free ?? 0)])); out["_st" + (a + 1)] = JSON.stringify(st);
    for (const hor of [true, false]) { const g = hor ? gh : d.rulesV, K = A + (hor ? "h_" : "v_");
      const pm = fitPoly(g, hor, xh, W, H, 0.5); if (pm) { await c(K + "poly", D([...pm.coef, pm.xmin, pm.xmax, pm.ymin, pm.ymax])); await c(K + "pf", polyField(pm, W, H)); } else await c(K + "poly", D([-1]));
      const fs = fitSurface(g, hor, xh, W, H, 0.5); await c(K + "fs", fs || D([-1]));
      const lf = localField(hor ? d.rulesH.concat(finishText(d.tlines), d.rowlines || []) : g, hor, xh, W, H); await c(K + "lf", lf || D([-1])); }
    const s = flatSlant(d, W, H); await c(A + "slant", D(s ? [s.a, s.av] : [-9])); out["_sl" + (a + 1)] = JSON.stringify(s) + " F=" + !!F; rgb.delete(); }
  return out;
}
