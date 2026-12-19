# 책 시험 준비: 웹 흐름으로 쪽마다 입력값을 만들어 둠(쪽마다 한 줄). python3 mkbk.py <그림 주소…> → 쪽 펴기(page2d) 값을 /tmp/bkin/<이름>.txt 에(글 쪽이 아니면 "-")
#   python3 mkbk.py bf <그림 주소…> → 글 상자 찾기(findBlock2d) 값(쪽 모서리 8 + 짝 쪽 있음 · 글자 높이 · 줄 간격)을 /tmp/bfin/<이름>.txt 에
import asyncio, sys, json, os
from playwright.async_api import async_playwright
T=os.path.dirname(os.path.abspath(__file__))
BF=len(sys.argv)>1 and sys.argv[1]=='bf'; ARGS=sys.argv[2:] if BF else sys.argv[1:]; OUT='/tmp/bfin' if BF else '/tmp/bkin'; os.makedirs(OUT,exist_ok=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); await pg.goto('http://127.0.0.1:8767/index.html'); await pg.wait_for_timeout(1500)
        for u in ARGS:
            r=await pg.evaluate('(async (u) => { '+open(T+'/lib.js').read()+' for (let i = 0; i < 300 && !(CV && CV.Mat); i++) await new Promise((r) => setTimeout(r, 100)); '+open(T+('/bf_prep.js' if BF else '/bk_prep.js')).read()+''' const bm = await createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
              return BFM ? bfPrep(cv_).map(bfFlat) : bkPrep(cv_).map((p) => p ? bkFlat(p) : null); })'''.replace('BFM','true' if BF else 'false'), u)
            n=os.path.basename(u).rsplit('.',1)[0]; open(f'{OUT}/{n}.txt','w').write('\n'.join(' '.join(repr(float(v)) for v in a) if a else '-' for a in r)+'\n'); print(n, [len(a) if a else None for a in r])
        await b.close()
asyncio.run(main())
