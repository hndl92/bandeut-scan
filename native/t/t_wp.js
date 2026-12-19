async (urls, cmp) => {
  const out = {}, lut = new Uint8Array(256); for (let v = 0; v < 256; v++) lut[v] = Math.min(255, Math.max(0, ((v - 90) * 255 / 110) | 0));
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; const cx = cv_.getContext("2d", { willReadFrequently: true }); cx.drawImage(bm, 0, 0);
    for (let cr = 0; cr < 3; cr++) { const x0 = cr === 1 ? (bm.width * 0.18) | 0 : 0, x1 = cr === 1 ? (bm.width * 0.82) | 0 : bm.width, y0 = cr === 1 ? (bm.height * 0.18) | 0 : 0, y1 = cr === 1 ? (bm.height * 0.82) | 0 : bm.height, W = x1 - x0, H = y1 - y0, base = cx.getImageData(x0, y0, W, H).data;
      for (let i = 0; i < base.length; i += 4) { base[i] = lut[base[i]]; base[i + 1] = lut[base[i + 1]]; base[i + 2] = lut[base[i + 2]]; base[i + 3] = 255; }
      if (cr === 2) { const inn = (x, y, a0, a1, b0, b1) => x >= ((W * a0) | 0) && x < ((W * a1) | 0) && y >= ((H * b0) | 0) && y < ((H * b1) | 0);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * (y * W + x); let r = 255, g = 255, b = 255;
          if (inn(x, y, 0.25, 0.75, 0.25, 0.75)) { r = base[i]; g = base[i + 1]; b = base[i + 2]; } if (inn(x, y, 0, 0.06, 0.40, 0.52)) { r = 210; g = 150; b = 120; } if (inn(x, y, 0.85, 1.01, 0.93, 1.01)) { r = g = b = 170; }
          if (inn(x, y, 0.06, 0.09, 0.40, 0.52) && (x * 7 + y * 13) % 11 === 0) { r = g = b = 200; } if (inn(x, y, 0.07, 0.075, 0.44, 0.46)) { r = g = b = 30; } base[i] = r; base[i + 1] = g; base[i + 2] = b; } }
      for (let tm = 0; tm < 2; tm++) { const r = { W, H, tru: new Uint8ClampedArray(base), ng: new Float32Array(W * H).fill(0.5) }, L = wipeEdge(r, tm === 1) || {}; let h = 2166136261; const t = r.tru; for (let i = 0; i < t.length; i++) { h ^= t[i]; h = Math.imul(h, 16777619); } h >>>= 0; let ones = 0; for (let i = 0; i < r.ng.length; i++) if (r.ng[i] === 1) ones++;
        const k = (a + 1) + "_" + cr + tm + "_wp"; out[k] = await cmp(k, Float64Array.from([L.pct, L.cells, L.skip ? 1 : 0, h, ones])); out["_" + k] = "지운 칸 " + L.cells + " (" + L.pct + " %)" + (L.skip ? " 너무 큼 - 안 지움" : "") + " 바뀐 화소 " + ones; } } }
  return out;
}
