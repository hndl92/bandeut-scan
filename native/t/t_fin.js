async (urls, cmp) => {
  const out = {}, k0 = self.TC_K;
  for (let a = 0; a < urls.length; a++) {
    const photo = await loadRGB(urls[a]), PW = photo.cols, PH = photo.rows;
    const WF = Math.round(PW * 0.93), HF = Math.round(PH * 0.9), W = Math.round(WF * 0.37), H = Math.round(HF * 0.37), sx2 = W / WF, sy2 = H / HF, trim = 3;
    const h = [1.04, 0.021, PW * 0.02, -0.013, 1.07, PH * 0.025, 0.000012, 0.000021, 1], paper = new CV.Scalar(238, 236, 230, 255);
    const MX = new CV.Mat(H, W, CV.CV_32F), MY = new CV.Mat(H, W, CV.CV_32F), X = MX.data32F, Y = MY.data32F;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { X[y * W + x] = x * 1.004 - 1.5 + ((y % 61) - 30) * 0.06; Y[y * W + x] = y * 1.003 - 1.2 + ((x % 53) - 26) * 0.05; }
    for (let mode = 0; mode < 2; mode++) { const A = (a + 1) + (mode ? "m" : "c") + "_", xh = mode ? 21.3 : 30;
      // ---- runScan 'onestep' 의 기본 길을 그대로 옮겨 적음 (bandeut-scan.html 5029~5049줄)
      const Hm = mul3(h, [1, 0, trim, 0, 1, trim, 0, 0, 1]), one = new CV.Mat();
      if (!mode) { const Hmat = CV.matFromArray(3, 3, CV.CV_64F, Hm); CV.warpPerspective(photo, one, Hmat, new CV.Size(WF, HF), CV.INTER_CUBIC + CV.WARP_INVERSE_MAP, CV.BORDER_CONSTANT, paper); Hmat.delete(); }
      else { const MXF = new CV.Mat(), MYF = new CV.Mat(); CV.resize(MX, MXF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR); CV.resize(MY, MYF, new CV.Size(WF, HF), 0, 0, CV.INTER_LINEAR);
        MXF.convertTo(MXF, CV.CV_32F, 1 / sx2, 0.5 / sx2 - 0.5); MYF.convertTo(MYF, CV.CV_32F, 1 / sy2, 0.5 / sy2 - 0.5);
        const okx = new CV.Mat(), oky = new CV.Mat(), lo = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(-0.5)), hix = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(WF - 0.5)), hiy = new CV.Mat(HF, WF, CV.CV_32F, new CV.Scalar(HF - 0.5));
        CV.inRange(MXF, lo, hix, okx); CV.inRange(MYF, lo, hiy, oky); CV.bitwise_and(okx, oky, okx); del(oky, lo, hix, hiy);
        const vec = new CV.MatVector(); vec.push_back(MXF); vec.push_back(MYF); const xy = new CV.Mat(); CV.merge(vec, xy); vec.delete(); del(MXF, MYF);
        const Hmat = CV.matFromArray(3, 3, CV.CV_64F, Hm), pq = new CV.Mat(); CV.perspectiveTransform(xy, pq, Hmat); del(Hmat, xy);
        const bad = new CV.Mat(); CV.bitwise_not(okx, bad); pq.setTo(new CV.Scalar(-1e5, -1e5), bad); del(okx, bad);
        CV.remap(photo, one, pq, new CV.Mat(), CV.INTER_CUBIC, CV.BORDER_CONSTANT, paper); pq.delete(); }
      const cur = one; out[A + "one"] = await cmp(A + "one", cur.data);
      // ---- runScan 끝부분('bgnorm'·'truecolor') 그대로
      const N = WF * HF, gray = new CV.Mat(); CV.cvtColor(cur, gray, CV.COLOR_RGB2GRAY); const bgg = background(gray, xh), G = gray.data, ng = new Float32Array(N);
      for (let i = 0; i < N; i++) { const b = bgg[i], v = G[i] / (b > 1 ? b : 1); ng[i] = v < 0 ? 0 : v > 1.2 ? 1.2 : v; } gray.delete();
      const black = histPercentile(ng, (v) => v < 0.75, 8) ?? 0.3; out[A + "black"] = black;
      self.TC_K = mode ? 1 : 0.8; const tru = trueColor(cur, xh, black); out[A + "tru0"] = await cmp(A + "tru0", tru);
      // ---- 일꾼의 흑백 만들기(7169줄·7108줄) 그대로: renderToneFull(…, 1).bw → bw8
      const mask = new Uint8Array(N), B = renderToneFull({ W: WF, H: HF, ng, nc: null, black, xh, tru, mask }, 1).bw, bw8 = new Uint8Array(N); for (let i = 0; i < N; i++) bw8[i] = B[i] * 255 + 0.5;
      out[A + "bw"] = await cmp(A + "bw", B); out[A + "bw8"] = await cmp(A + "bw8", bw8); out[A + "tru"] = await cmp(A + "tru", tru); out[A + "mask"] = await cmp(A + "mask", mask); cur.delete(); }
    del(photo, MX, MY); }
  self.TC_K = k0; return out;
}
