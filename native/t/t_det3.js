async (urls, cmp) => {
  const out = {}, flat = (cs) => { const o = [cs.length]; for (const c of cs) { o.push(c.p.length, ...c.p, ...c.c, c.base ? c.base.length : -1, ...(c.base || []), c.T ?? 0); } return Float64Array.from(o); };
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), d = detect(rgb), A = (a + 1) + "_"; out[A + "xh"] = d.xh;
    for (const k of ["rulesH", "rulesV", "tlines", "rowlines"]) out[A + k] = await cmp(A + k, flat(d[k])); out["_n" + (a + 1)] = [d.rulesH.length, d.rulesV.length, d.tlines.length, d.rowlines.length, self.TEDGE_LOG && self.TEDGE_LOG.edge].join("/"); rgb.delete(); }
  return out;
}
