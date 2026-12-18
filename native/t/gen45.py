# 넷째·다섯째 시험 그림: 글줄(한글·영문)과 표, 색 면이 있는 문서를 살짝 휘고 그늘지게 (계산으로 만든 그림)
import numpy as np, cv2, os
from PIL import Image, ImageDraw, ImageFont
F=next(p for p in ['/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(p)); r=np.random.default_rng(7)
words='반듯 스캔 문서 시험 글줄 표선 종이 그림자 얼룩 보정 결과 비교 네이티브 엔진 화소 차이 없음 확인 the quick brown fox jumps over lazy dog 1234 5678 가나다라 마바사 아자차카 타파하'.split()
def page(W,H,fs,cols,table):
    im=Image.new('RGB',(W,H),(244,241,234)); d=ImageDraw.Draw(im); f=ImageFont.truetype(F,fs); fb=ImageFont.truetype(F,int(fs*1.7))
    d.text((90,70),'시험 문서 제 '+str(fs)+' 호',fill=(30,30,34),font=fb); y=70+int(fs*3.2); cw=(W-180-(cols-1)*50)//cols
    for c in range(cols):
        x0=90+c*(cw+50); yy=y
        while yy<H*(0.52 if table else 0.9):
            line=''
            while d.textlength(line,font=f)<cw*r.uniform(0.55,0.98): line+=words[r.integers(len(words))]+' '
            d.text((x0,yy),line.strip(),fill=(35,35,40),font=f); yy+=int(fs*1.75)
    if table:
        t0=int(H*0.57); rows=7; rh=int((H*0.33)/rows); xs=[90,330,620,880,W-90]
        d.rectangle([90,t0,W-90,t0+rh],fill=(70,110,170))
        for i in range(rows+1): d.line([90,t0+i*rh,W-90,t0+i*rh],fill=(40,40,44),width=3 if i in(0,rows) else 2)
        for x in xs: d.line([x,t0,x,t0+rows*rh],fill=(40,40,44),width=2)
        for i in range(1,rows):
            for j in range(4): d.text((xs[j]+14,t0+i*rh+rh//2-fs//2),words[r.integers(len(words))]+' '+str(r.integers(10,9999)),fill=(35,35,40),font=f)
    return np.asarray(im).astype(np.float32)
def shoot(a,bend,tilt):
    H,W=a.shape[:2]; yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
    mx=xx+tilt*(yy-H/2)*0.01; my=yy+bend*np.sin(xx/W*np.pi)*(0.4+0.6*yy/H)+tilt*(xx-W/2)*0.012
    o=cv2.remap(a,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(120,96,70))
    light=(0.80+0.18*xx/W-0.12*(yy/H)**2)[...,None]; o=o*light+r.normal(0,1.6,(H,W,1)); return np.clip(o,0,255).astype(np.uint8)
cv2.imwrite('in4.png',shoot(page(1240,1700,26,1,True),9,0.6)[:,:,::-1]); cv2.imwrite('in5.png',shoot(page(1500,2000,22,2,False),-12,-0.9)[:,:,::-1])
