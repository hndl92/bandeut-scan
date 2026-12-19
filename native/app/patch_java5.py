# 4단계 4a ①: 앱 엔진 펴기에 그림(표지) 표시 flat → 플래그 64
import sys
p=sys.argv[1]; s=open(p).read()
a='| (j.optInt("xf", 0) & 24)'
assert s.count(a)==1
s=s.replace(a,'| (j.optInt("xf", 0) & 24) | (j.optBoolean("flat") ? 64 : 0)')
open(p,'w').write(s); print('ok')
