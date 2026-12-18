async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), A = (a + 1) + "_", c = async (k, v) => { out[k] = await cmp(k, v); };
    await c(A + "mask", D([...(findPaper(rgb, true) || []).flat(2), -7]));
    const SH = { sm: null, ok: false }, pm = paperMap(rgb, 640, null, SH); pm.sm0 = SH.ok ? SH.sm : null; const { horiz, vert } = lineCandidates(pm);
    const ob = objectQuad(rgb, pm.W, pm.H, pm.sm0); await c(A + "obj", D(ob ? [...ob.q.flat(), ob.area, ob.fill, ...ob.sides] : [-1]));
    self.OBJ_LOG = null; self.EXT_USED = null; const r = detectPaper(rgb), q = r.corners, R = [q ? 1 : 0, !q || r.info.uncertain ? 1 : 0, r.info.object ? 1 : 0, r.info.extended ? 1 : 0]; let lg = "";
    if (q) { R.push(...q.flat()); const t = cornerTips(rgb, orderQuad(q)); R.push(...t.flat()); lg = JSON.stringify(self.TIP_LOG); const s = snapObjectSides(rgb, orderQuad(q)); R.push(...s.flat());
      const qs = orderQuad(q.map(([x, y]) => [x * pm.sc, y * pm.sc])), e = extendSheet(rgb, pm, qs, horiz, vert); if (e) R.push(e.s, ...e.q.flat(), e.t, e.score); else R.push(-1);
      { const hf = qs.slice(); hf[2] = [(qs[1][0] + qs[2][0]) / 2, (qs[1][1] + qs[2][1]) / 2]; hf[3] = [(qs[0][0] + qs[3][0]) / 2, (qs[0][1] + qs[3][1]) / 2]; const e3 = extendSheet(rgb, pm, hf, horiz, vert); if (e3) R.push(e3.s, ...e3.q.flat(), e3.t, e3.score); else R.push(-1);
        const qo = orderQuad(q), qt = qo.map((p) => p.slice()); for (let i = 0; i < 4; i += 2) { const k = (i + 1) % 4; qt[i] = [qo[i][0] + (qo[k][0] - qo[i][0]) * 0.06, qo[i][1] + (qo[k][1] - qo[i][1]) * 0.06]; } R.push(...cornerTips(rgb, qt).flat()); lg += " half " + !!e3 + " tips " + JSON.stringify(self.TIP_LOG); }
      const cx = (qs[0][0] + qs[1][0] + qs[2][0] + qs[3][0]) / 4, cy = (qs[0][1] + qs[1][1] + qs[2][1] + qs[3][1]) / 4, inn = qs.map((p) => [cx + (p[0] - cx) * 0.6, cy + (p[1] - cy) * 0.6]), e2 = extendSheet(rgb, pm, inn, horiz, vert); if (e2) R.push(e2.s, ...e2.q.flat(), e2.t, e2.score); else R.push(-1); lg += " ext " + !!e + "/" + !!e2; }
    await c(A + "paper", D(R)); out["_" + (a + 1)] = JSON.stringify(r.info).slice(0, 150) + " obj " + JSON.stringify(self.OBJ_LOG) + " " + lg + " q " + JSON.stringify(q && q.map((p) => p.map(Math.round))) + " snap " + JSON.stringify(self.SNAP_LOG && self.SNAP_LOG.map((x) => x.take)); del(pm.mat, pm.matA, pm.matB); if (SH.sm) SH.sm.delete(); rgb.delete(); }
  return out;
}
