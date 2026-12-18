async (urls, cmp) => {
  const out = {}, D = (a) => Float64Array.from(a);
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), W = rgb.cols, H = rgb.rows, d = detect(rgb), A = (a + 1) + "_", xh = d.xh, gray = new CV.Mat();
    const s = gutterStretch(rgb, xh); out[A + "gut"] = await cmp(A + "gut", s || D([-1]));
    const U = uprightShift(rgb, W, H); out[A + "upr"] = await cmp(A + "upr", U && U.D ? U.D : D([-1]));
    CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY); const ink0 = inkMask(gray), ink = inkMask(gray, xh), c = orientCues(d, ink, W, H), sd = docSide(rgb, () => longLines(d, W).length), fl = docFlip(rgb, d);
    out[A + "ori"] = await cmp(A + "ori", D([orientAxis(ink0, W, H), c.n, c.para ?? -9, c.punct ?? -9, c.score, c.lo || 0, c.hi || 0, c.gR || 0, c.gL || 0, glyphTilt(ink, W, H), glyphTilt(ink, W, H, true), sd.deg, sd.side ? 1 : 0, fl.deg]));
    out["_" + (a + 1)] = [!!s, JSON.stringify(self.GUT_LOG && self.GUT_LOG.c), JSON.stringify(U && U.log), JSON.stringify(sd.log), JSON.stringify(fl.log)].join(" "); self.GUT_LOG = null; del(rgb, gray); }
  return out;
}
