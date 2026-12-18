async (urls, cmp) => {
  const out = {};
  for (let a = 0; a < urls.length; a++) { const rgb = await loadRGB(urls[a]), gray = new CV.Mat(); CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY); const N = gray.rows * gray.cols, G = gray.data;
    for (const xh of [6, 13.7, 22.5, 41]) { const bgg = background(gray, xh), ng = new Float32Array(N); for (let i = 0; i < N; i++) { const b = bgg[i], v = G[i] / (b > 1 ? b : 1); ng[i] = v < 0 ? 0 : v > 1.2 ? 1.2 : v; }
      const k = (a + 1) + "_" + xh; out[k + "_bg"] = await cmp(k + "_bg", bgg); out[k + "_ng"] = await cmp(k + "_ng", ng); out[k + "_black"] = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3; }
    del(rgb, gray); }
  return out;
}
