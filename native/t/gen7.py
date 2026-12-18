# 일곱째~열한째 시험 그림 (계산으로 만든 그림): 7 = 왼쪽 가장자리로 갈수록 글자가 좁아지는 글 쪽(책 안쪽), 8 = 아래로 갈수록 글자가 기우는 글 쪽,
# 9 = 7 을 시계 방향 90도, 10 = 8 을 180도, 11 = 7 을 반시계 90도 (눕거나 거꾸로 찍힌 쪽)
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont
import os
F=next(p for p in ['/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(p))
def page(seed,W=1400,H=1900,fs=27):
    r=np.random.default_rng(seed); syl=[chr(c) for c in range(0xAC00,0xD7A3,37)]
    im=Image.new('RGB',(W,H),(244,241,234)); d=ImageDraw.Draw(im); f=ImageFont.truetype(F,fs); y=90
    while y<H-110:
        full=r.random()<0.72; lim=(W-180)*(1.0 if full else r.uniform(0.35,0.8)); line=''
        while d.textlength(line,font=f)<lim-fs*2:
            line+=''.join(syl[r.integers(len(syl))] for _ in range(r.integers(2,5)))+(', ' if r.random()<0.18 else '. ' if r.random()<0.15 else ' ')
        d.text((90,y),line.strip(),fill=(34,34,38),font=f); y+=int(fs*1.8)
    return np.asarray(im).astype(np.float32)
def shoot(a,mx,my,seed):
    H,W=a.shape[:2]; r=np.random.default_rng(seed); yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
    o=cv2.remap(a,mx(xx,yy,W,H).astype(np.float32),my(xx,yy,W,H).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
    o=o*(0.84+0.14*xx/W-0.08*(yy/H)**2)[...,None]+r.normal(0,1.4,(H,W,1)); return np.clip(o,0,255).astype(np.uint8)[:,:,::-1]
p7=shoot(page(21),lambda x,y,W,H: x-0.30*0.12*W*(np.exp(-np.maximum(x-60,0)/(0.12*W))-1)-0.0, lambda x,y,W,H: y, 1)
p8=shoot(page(22),lambda x,y,W,H: x+0.05*H*(y/H-0.5)**2*(x/W), lambda x,y,W,H: y, 2)
cv2.imwrite('in7.png',p7); cv2.imwrite('in8.png',p8); cv2.imwrite('in9.png',cv2.rotate(p7,cv2.ROTATE_90_CLOCKWISE)); cv2.imwrite('in10.png',cv2.rotate(p8,cv2.ROTATE_180)); cv2.imwrite('in11.png',cv2.rotate(p7,cv2.ROTATE_90_COUNTERCLOCKWISE))
