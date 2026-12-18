async (urls, cmp) => {
  const out = {}, k0 = self.TC_K;
  for (let a = 0; a < urls.length; a++) {
    const rgb = await loadRGB(urls[a]), gray = new CV.Mat(); CV.cvtColor(rgb, gray, CV.COLOR_RGB2GRAY); const N = gray.rows * gray.cols, G = gray.data;
    const bgg = background(gray, 22.5), ng = new Float32Array(N); for (let i = 0; i < N; i++) { const b = bgg[i], v = G[i] / (b > 1 ? b : 1); ng[i] = v < 0 ? 0 : v > 1.2 ? 1.2 : v; }
    const black = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3; out[(a + 1) + "_ng"] = await cmp((a + 1) + "_ng", ng); out[(a + 1) + "_black"] = black;
    for (const tk of [1, 0.6]) { self.TC_K = tk; out[(a + 1) + "_tc_" + tk] = await cmp((a + 1) + "_tc_" + tk, trueColor(rgb, 22.5, black)); }
    del(rgb, gray); }
  self.TC_K = k0; return out;
}
