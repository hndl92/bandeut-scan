# 여섯째 시험 그림: 많이 휜 표(줄 간격 좁음) - 표선 따라가기(traceRule)와 표 칸 속 글줄(rowLines) 길을 타게. 계산으로 만든 그림.
import numpy as np, cv2, sys, os
from PIL import Image, ImageDraw, ImageFont

F=next(p for p in ['/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(p)); r=np.random.default_rng(11)
words='품목 수량 단가 금액 비고 합계 사과 배 포도 감 귤 상자 봉지 kg 개 원 특 상 보통 1234 560 78 9,000 12,500 3,300'.split()
W,H,fs=1300,1700,24; im=Image.new('RGB',(W,H),(243,240,233)); d=ImageDraw.Draw(im); f=ImageFont.truetype(F,fs); fb=ImageFont.truetype(F,40)
d.text((90,60),'시험 표 문서',fill=(30,30,34),font=fb)
for i in range(4): d.text((90,150+i*42),' '.join(words[r.integers(len(words))] for _ in range(14)),fill=(35,35,40),font=f)
t0=360; rows=24; rh=50; xs=[90,300,520,740,960,W-90]
for i in range(rows+1): d.line([90,t0+i*rh,W-90,t0+i*rh],fill=(40,40,44),width=3)
for x in xs: d.line([x,t0,x,t0+rows*rh],fill=(40,40,44),width=3)
for i in range(rows):
    for j in range(5):
        if r.random()<0.85: d.text((xs[j]+16,t0+i*rh+rh//2-fs//2-4),words[r.integers(len(words))]+' '+words[r.integers(len(words))],fill=(35,35,40),font=f)
a=np.asarray(im).astype(np.float32); yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
mx=xx+0.02*(yy-H/2); my=yy+34*np.sin(xx/W*np.pi)*(0.3+0.7*yy/H)+0.035*(xx-W/2)
o=cv2.remap(a,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(120,96,70))
o=o*(0.82+0.16*xx/W-0.1*(yy/H)**2)[...,None]+r.normal(0,1.5,(H,W,1)); cv2.imwrite('in6.png',np.clip(o,0,255).astype(np.uint8)[:,:,::-1])
