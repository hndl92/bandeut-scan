async (urls, cmp) => {
  const out = {};
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]);
    for (const how of ["fit", "soft", "photo", "none"]) { const A = (a + 1) + "_" + how; self.COVER_TONE = null; const o = photoFinish(rgb, how); out[A + "_rgba"] = await cmp(A + "_rgba", o.rgba); out[A + "_bw8"] = await cmp(A + "_bw8", o.bw8);
      if (how === "fit") { const nt = Math.ceil(rgb.rows / 3) * Math.ceil(rgb.cols / 3); out["_tone" + a] = JSON.stringify(self.COVER_TONE); out[A + "_w"] = self.COVER_TONE_W ?? null; } }
    rgb.delete(); }
  for (const k of Object.keys(out)) if (out[k] === null) delete out[k]; return out;
}
