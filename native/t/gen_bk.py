# 4단계 4c 시험 그림(합성): 책상 위에 펼친 책 - 두 쪽의 글(문단 · 쪽 번호 · 머리말), 가운데(책 안쪽)로 갈수록 줄이 처지고 글자가 좁아짐 + 원근 + 가운데 그늘. python3 gen_bk.py [폴더] → inb1~3.png
import numpy as np, cv2, sys, os
from PIL import Image, ImageDraw, ImageFont
OUT=(sys.argv[1].rstrip('/')+'/') if len(sys.argv)>1 else './'
FONT=next(p for p in ['/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(p))
SYL='가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허고노도로모보소오조초코토포호구누두루무부수우주추쿠투푸후그느드르므브스으즈츠크트프흐기니디리미비시이지치키티피히'
def spread(seed,W=2400,H=1700,fig=False):
    r=np.random.default_rng(seed); im=Image.new('RGB',(W,H),(246,243,236)); d=ImageDraw.Draw(im); fs=27; f=ImageFont.truetype(FONT,fs); fsm=ImageFont.truetype(FONT,20); ink=(32,32,38); lh=46
    def word(): return ''.join(SYL[r.integers(len(SYL))] for _ in range(int(r.integers(2,6))))
    for pg in range(2):
        x0=150 if pg==0 else W//2+110; x1=W//2-110 if pg==0 else W-150; y=150; d.text((x0 if pg==0 else x1-200,90),word()+' '+word(),fill=(70,70,78),font=fsm)
        para=0; nfig=0
        while y<H-190:
            if fig and pg==1 and nfig==0 and y>520: d.rectangle([x0+40,y,x1-40,y+330],outline=ink,width=3); d.line([x0+80,y+260,x1-80,y+80],fill=(60,90,160),width=4); d.line([x0+80,y+290,x1-80,y+290],fill=ink,width=2); y+=380; nfig=1; continue
            x=x0+(fs if para==0 else 0); end=para>=int(r.integers(3,7))
            while True:
                w=word(); wl=d.textlength(w+' ',font=f)
                if x+wl>x1 or (end and x>x0+(x1-x0)*r.uniform(0.35,0.8)): break
                d.text((x,y),w,fill=ink,font=f); x+=wl
            y+=lh; para=0 if end else para+1
        d.text(((x0+x1)//2-20,H-120),str(int(r.integers(10,400))),fill=ink,font=fsm)
    return np.asarray(im)
def make(path,seed,PW=2600,PH=1950,curl=26,squeeze=0.22,tilt=(0.0,0.0),fig=False,turn=0):
    tex=spread(seed,fig=fig).astype(np.float32); th,tw=tex.shape[:2]; r=np.random.default_rng(100+seed)
    # 편 책 → 휜 책: 가운데로 갈수록 줄이 처지고(curl px) 글자가 좁아짐(squeeze) - 거꾸로 지도(휜 그림의 화소 → 편 책의 자리)
    yy,xx=np.mgrid[0:th,0:tw].astype(np.float32); xc=tw/2; s=0.16*tw; e=np.exp(-np.abs(xx-xc)/s)
    mx=xc+(xx-xc)*(1+squeeze*e); my=yy-curl*e*(0.6+0.8*yy/th)+0.02*(xx-xc)
    bent=cv2.remap(tex,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)*(1-0.33*np.exp(-np.abs(xx-xc)/(0.05*tw)))[...,None]   # 가운데 그늘
    # 책상 위에 원근으로
    desk=np.zeros((PH,PW,3),np.float32); gy,gx=np.mgrid[0:PH,0:PW].astype(np.float32); v=105+16*np.sin(gy/37+2*np.sin(gx/90))+r.normal(0,4,(PH,PW)); desk[...,0]=v*1.0; desk[...,1]=v*0.8; desk[...,2]=v*0.58
    m=0.09; ax,ay=tilt; dst=np.float32([[PW*(m+ax),PH*(m+0.02+ay)],[PW*(1-m-ax),PH*(m-ay)],[PW*(1-m+0.01),PH*(1-m)],[PW*(m-0.01),PH*(1-m-0.015)]]); M=cv2.getPerspectiveTransform(np.float32([[0,0],[tw-1,0],[tw-1,th-1],[0,th-1]]),dst)
    warped=cv2.warpPerspective(bent,M,(PW,PH),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(0,0,0)); mask=cv2.warpPerspective(np.ones((th,tw),np.float32),M,(PW,PH)); mask=cv2.GaussianBlur(mask,(0,0),0.8)[...,None]
    sh=cv2.GaussianBlur(cv2.warpPerspective(np.ones((th,tw),np.float32),M,(PW,PH)),(0,0),14)[...,None]; out=desk*(1-0.3*np.clip(sh*1.2,0,1))*(1-mask)+warped*mask
    out=out*(0.88+0.12*gx/PW)[...,None]; out=np.clip(cv2.GaussianBlur(out,(0,0),0.7)+r.normal(0,2.2,out.shape),0,255).astype(np.uint8)
    for _ in range(turn): out=np.ascontiguousarray(np.rot90(out,-1))
    cv2.imwrite(path,cv2.cvtColor(out,cv2.COLOR_RGB2BGR)); print(path,out.shape[1],out.shape[0])
if __name__=='__main__':
    make(OUT+'inb1.png',31)
    make(OUT+'inb2.png',32,curl=40,squeeze=0.3,tilt=(0.015,0.012),fig=True)
    make(OUT+'inb3.png',33,curl=16,squeeze=0.14,tilt=(-0.01,0.0))
