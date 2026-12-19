# v2.9.3: 앱 엔진 펴기에 시험 설정 비트(xf: 8 = 한 코어로, 16 = 훑기 합치기 끔)를 넘김
import sys
p=sys.argv[1]; s=open(p).read()
a='(j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0)'
assert s.count(a)==1, s.count(a)
s=s.replace(a,'(j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0) | (j.optInt("xf", 0) & 24)')
open(p,'w').write(s); print('ok')
