# (4단계 4b) 앱 엔진 시험 비트: 8(한 코어) · 16(합치기 끔)에 128(많이 휜 장을 웹에 넘김)도 통과시킴
import sys
p=sys.argv[1]; s=open(p).read(); a='(j.optInt("xf", 0) & 24)'; assert s.count(a)==1; open(p,'w').write(s.replace(a,'(j.optInt("xf", 0) & 152)')); print("ok")
