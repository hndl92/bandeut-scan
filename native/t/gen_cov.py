# 4단계 4a ② 시험 그림(합성): 표지 찾기용 - gen_pic 의 책상·표지에 조건을 더함(그림자 띠 · 다른 색 탁자 띠 · 작은 표지 · 많이 기운 것 · 흰 띠 표지)
import numpy as np, cv2, sys
import os
T=(sys.argv[1].rstrip('/')+'/') if len(sys.argv)>1 else './'   # 내놓을 폴더(기본: 지금 폴더). gen_pic 을 불러 쓰므로 inp1~5 도 지금 폴더에 다시 만들어짐
sys.argv=[sys.argv[0]]; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if os.path.exists('inp1.png'): os.environ['GEN_PIC_SKIP']='1'   # 이미 있으면 다시 안 만듦
import gen_pic as G
def post(path,fn):
    im=cv2.imread(path); cs=np.loadtxt(path[:-4]+'.txt').reshape(4,2); im=fn(im,cs); cv2.imwrite(path,im)
def shadow(im,cs):      # 오른쪽 변 바깥에 부드러운 그림자(책상만 어둡게)
    H,W=im.shape[:2]; m=np.zeros((H,W),np.float32); q=cs.copy(); q2=q.copy(); q2[:,0]+=0.035*W; q2[:,1]+=0.02*H; cv2.fillConvexPoly(m,q2.astype(np.int32),1.0); cov=np.zeros((H,W),np.float32); cv2.fillConvexPoly(cov,q.astype(np.int32),1.0)
    m=cv2.GaussianBlur(m,(0,0),9)*(1-cov); return np.clip(im*(1-0.45*m[...,None]),0,255).astype(np.uint8)
def strip(im,cs):       # 표지 아래로 다른 색 탁자 띠(가로로 길게) - 표지 밖의 띠
    H,W=im.shape[:2]; cov=np.zeros((H,W),np.uint8); cv2.fillConvexPoly(cov,cs.astype(np.int32),1); y0=int(cs[:,1].max()+0.012*H); y1=min(H,y0+int(0.07*H)); out=im.copy(); band=out[y0:y1]; band[cov[y0:y1]==0]=(np.array([70,95,120])+np.random.RandomState(5).normal(0,3,(y1-y0,W,3)))[cov[y0:y1]==0]; return out
def whiteband(im,cs):   # 표지 위쪽 22% 를 흰 띠로
    H,W=im.shape[:2]; a,b,c,d=cs; t=0.22; q=np.array([a,b,b+(c-b)*t,a+(d-a)*t]); m=np.zeros((H,W),np.uint8); cv2.fillConvexPoly(m,q.astype(np.int32),1); out=im.copy(); out[m==1]=(238,236,230); return out
if __name__=='__main__':
    G.make(T+'inc1.png',1500,2000,11,tilt=(6,4,3),fill=0.62); post(T+'inc1.png',shadow)
    G.make(T+'inc2.png',1500,2000,12,tilt=(10,-6,-4),fill=0.6); post(T+'inc2.png',strip)
    G.make(T+'inc3.png',2000,1500,13,tilt=(4,3,1),fill=0.45)
    G.make(T+'inc4.png',1500,2000,14,tilt=(16,10,7),fill=0.66)
    G.make(T+'inc5.png',1500,2000,15,tilt=(5,-3,-2),fill=0.7); post(T+'inc5.png',whiteband)
    G.make(T+'inc6.png',1500,2000,16,a=0.10,b=0.03,along='x',tilt=(12,8,-5),fill=0.64); post(T+'inc6.png',shadow)
