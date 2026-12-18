// 비교 시험 공용 (웹 쪽): 주소의 PNG → RGB Mat
const loadRGB = async (url) => { const bm = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), c = new OffscreenCanvas(bm.width, bm.height), g2 = c.getContext("2d", { willReadFrequently: true }); g2.drawImage(bm, 0, 0);
  const rgba = CV.matFromImageData(g2.getImageData(0, 0, bm.width, bm.height)), rgb = new CV.Mat(); CV.cvtColor(rgba, rgb, CV.COLOR_RGBA2RGB); rgba.delete(); return rgb; };
