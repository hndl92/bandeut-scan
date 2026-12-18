# 열다섯째·열여섯째 시험 그림: 책상(나뭇결 비슷한 바탕 / 격자무늬 바탕) 위에 비스듬히 놓인 종이 한 장 - 모서리 찾기용. 계산으로 만든 그림.
import numpy as np, cv2, os
exec(open(os.path.dirname(os.path.abspath(__file__))+'/gen45.py').read().split("cv2.imwrite('in4.png'")[0])
r=np.random.default_rng(15)
def scene(doc, bg, quad, W=1800, H=2400):
    h,w=doc.shape[:2]; M=cv2.getPerspectiveTransform(np.float32([[0,0],[w,0],[w,h],[0,h]]),np.float32(quad))
    sh=cv2.warpPerspective(np.full((h,w),255,np.uint8),M,(W,H)); shadow=cv2.GaussianBlur(np.roll(sh,(14,10),(0,1)),(0,0),18).astype(np.float32)/255
    o=bg*(1-0.35*shadow[...,None]); pg=cv2.warpPerspective(doc,M,(W,H),flags=cv2.INTER_CUBIC); a=cv2.warpPerspective(np.full((h,w),1.0,np.float32),M,(W,H),flags=cv2.INTER_LINEAR)[...,None]
    o=o*(1-a)+pg*a; yy,xx=np.mgrid[0:H,0:W].astype(np.float32); o=o*(0.86+0.12*xx/W-0.06*(yy/H))[...,None]+r.normal(0,1.5,(H,W,1)); return np.clip(o,0,255).astype(np.uint8)[:,:,::-1]
W,H=1800,2400; yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
wood=np.stack([120+18*np.sin(xx/37+3*np.sin(yy/190)),86+14*np.sin(xx/37+3*np.sin(yy/190)),58+10*np.sin(xx/41)],-1).astype(np.float32)+r.normal(0,4,(H,W,1))
chk=(((xx//90).astype(int)+(yy//90).astype(int))%2)[...,None]*np.float32([150,60,50])+np.float32([70,90,120])
doc=page(1240,1700,26,1,True)
cv2.imwrite('in15.png',scene(doc,wood,[[260,330],[1490,250],[1590,2080],[190,2150]])); cv2.imwrite('in16.png',scene(page(1240,1700,24,2,False),chk,[[330,420],[1540,520],[1420,2180],[240,2060]]))
