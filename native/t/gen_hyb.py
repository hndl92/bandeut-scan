# 4단계 4b 시험 그림(합성): 책상 위의 많이 휜 문서 - 문서 그림(in*.png)을 3D 로 휜 면에 입혀 핀홀 카메라(25mm 환산)로 찍음. 모서리는 .txt 로.
#   python3 gen_hyb.py [폴더]  → inh1~6.png (+ .txt). gen_pic 의 책상 · 면 모양 함수를 씀(불러올 때 inp1~5 도 지금 폴더에 다시 만들어짐)
import numpy as np, cv2, sys, os
OUT=(sys.argv[1].rstrip('/')+'/') if len(sys.argv)>1 else './'; HERE=os.path.dirname(os.path.abspath(__file__)); sys.argv=[sys.argv[0]]; sys.path.insert(0,HERE)
if os.path.exists('inp1.png'): os.environ['GEN_PIC_SKIP']='1'   # 이미 있으면 다시 안 만듦
import gen_pic as G
from PIL import Image, ImageDraw, ImageFont
FONT=next((p for p in ['/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(p)),None)
WORDS='품목 수량 단가 금액 비고 합계 사과 배 포도 감 귤 상자 봉지 kg 개 원 특 상 보통 1234 560 78 9,000 12,500 3,300 날짜 이름 주소 확인 내용 번호 구분 기준 결과'.split()
def page(kind,seed,W=1300,H=1840):
    """편 종이 한 장(RGB): kind 0 표가 대부분 · 1 글 + 작은 표 · 2 줄 공책(가로줄만) · 3 칸 서식(굵은 선 + 가는 선)"""
    r=np.random.default_rng(seed); fs=24; im=Image.new('RGB',(W,H),(244,241,234)); d=ImageDraw.Draw(im); f=ImageFont.truetype(FONT,fs); fb=ImageFont.truetype(FONT,40); ink=(34,34,40)
    wd=lambda n: ' '.join(WORDS[r.integers(len(WORDS))] for _ in range(n))
    d.text((90,60),['거래 내역 표','안내문과 표','기록 공책','신청 서식'][kind],fill=ink,font=fb)
    if kind==0:
        for i in range(3): d.text((90,150+i*42),wd(14),fill=ink,font=f)
        t0=320; rows=28; rh=50; xs=[90,300,520,740,960,W-90]
        for i in range(rows+1): d.line([90,t0+i*rh,W-90,t0+i*rh],fill=ink,width=3)
        for x in xs: d.line([x,t0,x,t0+rows*rh],fill=ink,width=3)
        for i in range(rows):
            for j in range(5):
                if r.random()<0.85: d.text((xs[j]+16,t0+i*rh+rh//2-fs//2-4),wd(2),fill=ink,font=f)
    elif kind==1:
        for i in range(16): d.text((90,150+i*44),wd(15),fill=ink,font=f)
        t0=900; rows=8; rh=56; xs=[90,420,760,W-90]
        for i in range(rows+1): d.line([90,t0+i*rh,W-90,t0+i*rh],fill=ink,width=3)
        for x in xs: d.line([x,t0,x,t0+rows*rh],fill=ink,width=3)
        for i in range(rows):
            for j in range(3): d.text((xs[j]+16,t0+i*rh+rh//2-fs//2-4),wd(2),fill=ink,font=f)
        for i in range(9): d.text((90,1400+i*44),wd(15),fill=ink,font=f)
    elif kind==2:
        for i in range(30):
            y=170+i*54; d.line([70,y,W-70,y],fill=(90,110,150),width=2)
            if r.random()<0.8: d.text((90,y-fs-10),wd(int(r.integers(6,14))),fill=ink,font=f)
    else:
        d.rectangle([80,150,W-80,H-120],outline=ink,width=5); ys=[150,260,370,640,750,1100,1210,H-120]
        for y in ys[1:-1]: d.line([80,y,W-80,y],fill=ink,width=2)
        for y0,y1 in zip(ys[:-1],ys[1:]):
            if y1-y0<150: d.line([380,y0,380,y1],fill=ink,width=2); d.line([760,y0,760,y1],fill=ink,width=2); d.text((100,y0+30),wd(2),fill=ink,font=f); d.text((400,y0+30),wd(3),fill=ink,font=f); d.text((780,y0+30),wd(3),fill=ink,font=f)
            else:
                for k in range((y1-y0)//46-1): d.text((110,y0+24+k*46),wd(13),fill=ink,font=f)
    return np.asarray(im)
def make(path,texf,W,H,seed,a=0.0,b=0.0,along='x',tilt=(8,5,2),fill=0.8,turn=0,noise=2.5):
    tex=page(texf,seed) if isinstance(texf,int) else cv2.cvtColor(cv2.imread(texf),cv2.COLOR_BGR2RGB); th,tw=tex.shape[:2]; Lw,Lh=1.0,th/tw; f=25/43.27*np.hypot(W,H); cx,cy=W/2,H/2
    tt,xs_,zs_=G.shape(a,b,Lw if along=='x' else Lh); rx,ry,rz=[np.deg2rad(v) for v in tilt]
    Rx=np.array([[1,0,0],[0,np.cos(rx),-np.sin(rx)],[0,np.sin(rx),np.cos(rx)]]); Ry=np.array([[np.cos(ry),0,np.sin(ry)],[0,1,0],[-np.sin(ry),0,np.cos(ry)]]); Rz=np.array([[np.cos(rz),-np.sin(rz),0],[np.sin(rz),np.cos(rz),0],[0,0,1]]); R=Rz@Ry@Rx
    dist=f*Lh/(fill*H)
    def fwd(u,v):
        if along=='x': X=np.interp(u,tt,xs_)-Lw/2; Y=v*Lh-Lh/2; Z=-np.interp(u,tt,zs_)
        else: X=u*Lw-Lw/2; Y=np.interp(v,tt,xs_)-Lh/2; Z=-np.interp(v,tt,zs_)
        x=R[0,0]*X+R[0,1]*Y+R[0,2]*Z; y=R[1,0]*X+R[1,1]*Y+R[1,2]*Z; z=R[2,0]*X+R[2,1]*Y+R[2,2]*Z+dist; return f*x/z+cx, f*y/z+cy
    c=np.array([fwd(np.float64(u),np.float64(v)) for u,v in ((0,0),(1,0),(1,1),(0,1))],np.float64)
    ys,xs=np.mgrid[0:H,0:W].astype(np.float64); M=cv2.getPerspectiveTransform(c.astype(np.float32),np.array([[0,0],[1,0],[1,1],[0,1]],np.float32))
    z=M[2,0]*xs+M[2,1]*ys+M[2,2]; u=(M[0,0]*xs+M[0,1]*ys+M[0,2])/z; v=(M[1,0]*xs+M[1,1]*ys+M[1,2])/z
    for _ in range(14):
        uc=np.clip(u,-0.2,1.2); vc=np.clip(v,-0.2,1.2); fx,fy=fwd(uc,vc); e=1e-4; ax,ay=fwd(uc+e,vc); bx,by=fwd(uc,vc+e); a11=(ax-fx)/e; a21=(ay-fy)/e; a12=(bx-fx)/e; a22=(by-fy)/e; det=a11*a22-a12*a21; det=np.where(np.abs(det)<1e-9,1e-9,det); rx_=xs-fx; ry_=ys-fy
        u=uc+(a22*rx_-a12*ry_)/det; v=vc+(-a21*rx_+a11*ry_)/det
    inside=(u>=0)&(u<=1)&(v>=0)&(v<=1); mapx=(u*(tw-1)).astype(np.float32); mapy=(v*(th-1)).astype(np.float32)
    warped=cv2.remap(tex,mapx,mapy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE); out=G.desk(W,H,seed)
    # 빛: 면이 기운 만큼 조금 어둡게(휜 종이의 그늘) + 가장자리 그림자
    shade=1-0.10*np.clip(np.abs((u if along=='x' else v)-0.5)*2,0,1)**2*np.sign(a if a else 1)
    sh=cv2.GaussianBlur(inside.astype(np.float32),(0,0),9); out=(out*(1-0.35*np.clip(sh*1.3,0,1))[...,None]).astype(np.uint8); m=cv2.GaussianBlur(inside.astype(np.float32),(0,0),0.7)[...,None]
    out=out*(1-m)+np.clip(warped*shade[...,None],0,255)*m; out=np.clip(cv2.GaussianBlur(out,(0,0),0.6)+np.random.RandomState(300+seed).normal(0,noise,out.shape),0,255).astype(np.uint8)
    cs=c.copy()
    for _ in range(turn):   # 사진을 시계 방향으로 90° 돌림(폰을 눕혀 찍은 것): 모서리도 같이 돌리고, 돌린 사진에서 왼쪽 위부터 시계 방향으로 다시 셈
        out=np.ascontiguousarray(np.rot90(out,-1)); hh=out.shape[1]; cs=np.array([[hh-1-y if False else (out.shape[1]-1-p[1]), p[0]] for p in cs]); cs=np.roll(cs,1,axis=0)
    cv2.imwrite(path,cv2.cvtColor(out,cv2.COLOR_RGB2BGR)); open(path[:-4]+'.txt','w').write(' '.join(repr(float(v)) for v in cs.flatten())); print(path,out.shape[1],out.shape[0],np.round(cs).tolist())
if __name__=='__main__':
    make(OUT+'inh1.png',0,2250,3000,21,a=0.16,along='x',tilt=(14,8,2))                    # 표, 가로로 휨 (기준 1.2% 를 조금 넘음)
    make(OUT+'inh2.png',0,2250,3000,22,a=0.20,b=0.05,along='y',tilt=(4,-26,-3),fill=0.72) # 표, 세로로 휨(비대칭) - 세로 표선이 휨
    make(OUT+'inh3.png',2,2250,3000,23,a=-0.22,along='x',tilt=(22,10,4),fill=0.74)        # 줄 공책, 반대쪽으로 휨
    make(OUT+'inh4.png',3,2250,3000,24,a=0.24,b=-0.04,along='x',tilt=(24,6,-2),turn=1)    # 칸 서식, 눕혀 찍음(90°)
    make(OUT+'inh5.png',0,2250,3000,25,a=0.22,along='x',tilt=(22,-10,1),turn=2)           # 표, 거꾸로(180°)
    make(OUT+'inh6.png',1,3000,4000,26,a=0.24,b=0.03,along='x',tilt=(22,7,-4),fill=0.8)   # 1200만 화소, 많이 휨
