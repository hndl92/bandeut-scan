# 표지 찾기 시험 준비: 웹이 캔버스로 줄인 그림(긴 변 640 · 512 · 1280)을 그대로 받아 /tmp/cov/<이름>_<크기>.png 로 둠 → C++ 가 같은 화소로 시작(브라우저 줄이기는 흉내 낼 수 없어서)
#   python3 mkred.py a.png b.png …   (그림은 base64 로만 넘김 - 저장소 폴더에 안 둠)
import asyncio, base64, sys, os, numpy as np, cv2
from playwright.async_api import async_playwright
JS='''async (b64) => { const bm = await createImageBitmap(await (await fetch("data:image/png;base64," + b64)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), src = document.createElement("canvas"); src.width = bm.width; src.height = bm.height;
  src.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0); const out = {};
  for (const [L, mn] of [[640, 16], [512, 16], [1280, 0]]) { const s = Math.min(1, L / Math.max(src.width, src.height)), w = Math.max(mn, Math.round(src.width * s)), h = Math.max(mn, Math.round(src.height * s)), c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; g.drawImage(src, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; let bin = ""; for (let i = 0; i < d.length; i += 32768) bin += String.fromCharCode.apply(null, d.subarray(i, i + 32768)); out[L] = [w, h, btoa(bin)]; }
  return out; }'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); await pg.goto('http://127.0.0.1:8767/index.html'); await pg.wait_for_timeout(500)
        for f in sys.argv[1:]:
            ext=f[-3:].lower(); raw=open(f,'rb').read()
            if ext!='png': raw=cv2.imencode('.png',cv2.imread(f))[1].tobytes()
            r=await pg.evaluate(JS,base64.b64encode(raw).decode()); n=os.path.basename(f)[:-4]
            for L,(w,h,d) in r.items(): a=np.frombuffer(base64.b64decode(d),np.uint8).reshape(h,w,4); cv2.imwrite(f'/tmp/cov/{n}_{L}.png',cv2.cvtColor(a,cv2.COLOR_RGBA2BGR))
        await b.close()
asyncio.run(main())
