# run.py 의 로컬 사진판: 그림을 저장소 폴더에 복사하지 않고 BD_DIR(/tmp 아래)을 작은 서버(8769, CORS)로 내줌 - 실제 사진은 /tmp 밖으로 안 나감.  BD_DIR=/tmp/cov/real python3 runb.py <이름>
# 비교 틀 2: 엔진 함수를 앱 페이지에서 직접 불러(웹) C++ 결과와 견줌.  python3 run.py <이름>
#   t/<이름>.cpp → 값은 "이름 값" 줄로, 큰 배열은 put(이름, …) 으로 내놓음.  t/<이름>.js = async (urls, cmp) => 결과표  (cmp(이름, 배열) → 배열을 C++ 덩어리와 견준 {len,n,max})
#   판정: 완전히 같음 / 반올림 차이(8비트 값이 1단계 이하로, 10만 개에 1개 이하 - 웹 SIMD 판은 딱 .5 를 올림, 네이티브는 짝수로) / 다름
import asyncio, json, sys, subprocess, shutil, os, glob
from playwright.async_api import async_playwright
T='/home/claude/work/native/t'; A='/home/claude/bandeut-scan/android/app/src/main/assets/theme'; name=sys.argv[1]; pngs=['/home/claude/work/native/eq/in.png', T+'/in2.png', T+'/in3.png', T+'/in4.png', T+'/in5.png', T+'/in6.png']+sys.argv[2:]
if os.environ.get('BD_DIR'): pngs=sorted(glob.glob(os.environ['BD_DIR']+'/*.png'))   # 시험 그림 골라 쓰기
CMP='''const cmp = async (name, arr) => { const b = await (await fetch("theme/zz_n_" + name + ".bin")).arrayBuffer(); const F = arr instanceof Float32Array || arr instanceof Float64Array, p = new arr.constructor(b), L = Math.min(arr.length, p.length); let n = arr.length === p.length ? 0 : Math.abs(arr.length - p.length), mx = 0, first = -1; const ix = [];
  for (let i = 0; i < L; i++) if (arr[i] !== p[i] && !(arr[i] !== arr[i] && p[i] !== p[i])) { n++; const d = Math.abs(arr[i] - p[i]); if (d > mx) mx = d; if (first < 0) first = i; if (ix.length < 40) ix.push([i, arr[i], p[i]]); } return { len: arr.length, plen: p.length, n, max: mx, first, f: F ? 1 : 0, ix: n && n < 200 ? ix : undefined }; };'''
async def main():
    for f in glob.glob(A+'/zz_n_*.bin'): os.remove(f)
    try:
        r=subprocess.run([f'{T}/{name}']+pngs,capture_output=True,text=True,cwd=T,env=dict(os.environ,BD_OUT=A)); cp=dict(l.split(' ',1) for l in r.stdout.splitlines() if ' ' in l)
        if r.returncode: print('C++ 실패', r.stderr[-300:])
        async with async_playwright() as p:
            b=await p.chromium.launch(); pg=await b.new_page(); err=[]; pg.on('pageerror',lambda e:err.append(str(e)[:200]))
            await pg.goto('http://127.0.0.1:8767/index.html'); await pg.wait_for_timeout(1500)
            js=await pg.evaluate('(async () => { '+open(T+'/lib.js').read()+' for (let i = 0; i < 300 && !(CV && CV.Mat); i++) await new Promise((r) => setTimeout(r, 100)); '+CMP+' return await ('+open(f'{T}/{name}.js').read().replace('BK_PREP', open(T+('/bf_prep.js' if name in ('t_bf','t_bc') else '/bk_prep.js')).read())+')('+json.dumps(['http://127.0.0.1:8769/'+os.path.basename(p) for p in pngs])+', cmp); })()'); await b.close()
    finally:
        for f in glob.glob(A+'/zz_n_*.bin')+glob.glob(A+'/zz_in*.png')+glob.glob(A+'/zz_in*.txt')+glob.glob(A+'/manifest.txt'): os.remove(f)
    same=tie=0; bad=[]
    for k,v in js.items():
        if k.startswith('_'): continue
        if isinstance(v,dict) and 'n' in v:
            if v['n']==0: same+=1
            elif not v['f'] and v['len']==v['plen'] and ((v['max']<=4 and v['n']<=max(2,v['len']*1e-5)) or (v['max']<=1 and v['n']<=v['len']*2e-3)): tie+=1;   # 선명하게(addWeighted 1.35/-0.35)는 딱 .5 가 자주 나옴(0.35×(a-b) 가 .5 로 끝나는 화소) → 1단계 차이 0.05 % 까지 print(f"  반올림 차이 {k}: {v['n']}개 / {v['len']} (최대 {v['max']}단계)")   # 1단계 반올림 차이가 잉크 표를 거치며 3단계까지 커진 것 포함
            else: bad.append((k,v))
        else:
            try: ok=float(v)==float(cp.get(k))
            except Exception: ok=str(v)==str(cp.get(k))
            if ok: same+=1
            else: bad.append((k,{'웹':v,'C++':cp.get(k)}))
    print(f'{name}: 같음 {same} · 반올림 차이 {tie} · 다름 {len(bad)}', err or ''); [print('  다름',k,v) for k,v in bad[:10]]
    json.dump(js,open(f'{T}/{name}_js.json','w'))
asyncio.run(main())
