# 4단계 4a 시험 그림(합성): 책상 위의 색 있는 표지 - 변이 휜 것(가로 · 세로) · 안 휜 것. 모서리는 늘 같은 비율 자리(CS) → 시험이 그 값을 씀
import numpy as np, cv2, sys
CS=[(0.12,0.10),(0.88,0.13),(0.90,0.90),(0.10,0.88)]   # 좌상 · 우상 · 우하 · 좌하 (사진 가로 · 세로 비율)
def cover(w,h,seed):
    r=np.random.RandomState(seed); im=np.zeros((h,w,3),np.uint8); base=np.array([[40,70,150],[170,50,40],[30,120,90],[200,170,60]][seed%4]); im[:]=base
    for _ in range(14):
        x0,y0=r.randint(0,w-60),r.randint(0,h-60); ww,hh=r.randint(40,w//2),r.randint(20,h//5); c=r.randint(30,235,3); cv2.rectangle(im,(x0,y0),(min(w-1,x0+ww),min(h-1,y0+hh)),c.tolist(),-1)
    cv2.rectangle(im,(w//8,h//10),(w*7//8,h*3//10),(240,236,225),-1)
    for i in range(5): cv2.rectangle(im,(w//6,h//10+20+i*((h//5-40)//5)),(w//6+r.randint(w//4,w*5//8),h//10+20+i*((h//5-40)//5)+10),(25,25,30),-1)
    for i in range(40): cv2.circle(im,(r.randint(0,w),r.randint(h//2,h)),r.randint(4,26),r.randint(20,240,3).tolist(),-1)
    g=cv2.GaussianBlur(im,(0,0),1.2); n=r.normal(0,3,(h,w,3)); return np.clip(g+n,0,255).astype(np.uint8)
def desk(W,H,seed):
    r=np.random.RandomState(100+seed); y=np.linspace(0,1,H)[:,None]; x=np.linspace(0,1,W)[None,:]; v=95+18*np.sin(40*y+3*np.sin(6*x))+r.normal(0,4,(H,W)); d=np.stack([v*1.05,v*0.8,v*0.55],-1)
    return np.clip(cv2.GaussianBlur(d,(0,0),1.5),0,255).astype(np.uint8)
def shape(a,b,L,N=400):
    t=np.linspace(0,1,N+1); d=(1-2*t)*(a+b*(2*t-1))+2*b*t*(1-t); g=np.sqrt(np.maximum(0,1-d*d)); I=np.concatenate([[0],np.cumsum((g[1:]+g[:-1])/2/N)]); z=t*(1-t)*(a+b*(2*t-1)); Lp=L/I[-1]; return t,I*Lp,z*Lp
def make(path,W,H,seed,a=0.0,b=0.0,along='x',tilt=(8,5,2),fill=0.78):
    tw,th=1000,1400; tex=cover(tw,th,seed); Lw,Lh=1.0,1.4; f=25/43.27*np.hypot(W,H); cx,cy=W/2,H/2
    tt,xs_,zs_=shape(a,b,Lw if along=='x' else Lh)
    rx,ry,rz=[np.deg2rad(v) for v in tilt]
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
    warped=cv2.remap(tex,mapx,mapy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE); out=desk(W,H,seed)
    sh=cv2.GaussianBlur(inside.astype(np.float32),(0,0),9); out=(out*(1-0.35*np.clip(sh*1.3,0,1))[...,None]).astype(np.uint8); m=cv2.GaussianBlur(inside.astype(np.float32),(0,0),0.7)[...,None]
    out=(out*(1-m)+warped*m).astype(np.uint8); cv2.imwrite(path,cv2.cvtColor(out,cv2.COLOR_RGB2BGR)); open(path[:-4]+'.txt','w').write(' '.join(repr(float(v)) for v in c.flatten())); print(path,W,H,np.round(c).tolist())
import os
if not os.environ.get('GEN_PIC_SKIP'): make('inp1.png',1500,2000,1,a=0.12); make('inp2.png',1500,2000,2,a=0.09,along='y'); make('inp3.png',1500,2000,3); make('inp4.png',2000,1500,4,a=-0.08,b=0.03,tilt=(5,-7,88),fill=1.05); make('inp5.png',1200,1600,5,a=0.05,b=-0.02,tilt=(12,3,-3))
