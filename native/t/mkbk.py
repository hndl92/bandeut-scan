# 책 쪽 펴기 시험 준비: 웹 흐름으로 쪽마다 page2d 입력값을 만들어 /tmp/bkin/<이름>.txt 에(쪽마다 한 줄, 글 쪽이 아니면 "-"). python3 mkbk.py <그림 주소…>
import asyncio, sys, json, os
from playwright.async_api import async_playwright
T=os.path.dirname(os.path.abspath(__file__))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); await pg.goto('http://127.0.0.1:8767/index.html'); await pg.wait_for_timeout(1500)
        for u in sys.argv[1:]:
            r=await pg.evaluate('(async (u) => { '+open(T+'/lib.js').read()+' for (let i = 0; i < 300 && !(CV && CV.Mat); i++) await new Promise((r) => setTimeout(r, 100)); '+open(T+'/bk_prep.js').read()+''' const bm = await createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
              return bkPrep(cv_).map((p) => p ? bkFlat(p) : null); })''', u)
            n=os.path.basename(u).rsplit('.',1)[0]; open(f'/tmp/bkin/{n}.txt','w').write('\n'.join(' '.join(repr(float(v)) for v in a) if a else '-' for a in r)+'\n'); print(n, [len(a) if a else None for a in r])
        await b.close()
asyncio.run(main())
