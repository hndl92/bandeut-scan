#!/bin/bash
# 러너에서: 스칼라(기준)·NEON·NEON(FMA 뺌 = 앱 설정) 세 OpenCV 로 같은 시험을 돌려 결과 덩어리를 견줌 + PC(x86 스칼라)에서 뽑아 둔 해시와 견줌
set -e; cd "$(dirname "$0")/.."; ROOT=$PWD; IMGS="$ROOT/img/in1.png $ROOT/img/in2.png $ROOT/img/in3.png"
TESTS="t_bg t_tc t_fin t_pf t_math t_det1 t_det2 t_det3 t_shape t_ori t_scan t_cor1 t_cor2"; INC="-Ithird_party/llvm-libc -DLIBC_NAMESPACE=bdlibc"
mkdir -p gen && (cd gen && python3 ../t/gen45.py && python3 ../t/gen6.py && python3 ../t/gen7.py && python3 ../t/gen15.py)      # 글·표·휜 표·책 안쪽·기운 글자·누운 쪽·거꾸로 선 쪽 (계산으로 만든 그림)
GEN="$ROOT/gen/in4.png $ROOT/gen/in6.png $ROOT/gen/in7.png $ROOT/gen/in8.png $ROOT/gen/in9.png $ROOT/gen/in10.png"
COR="$ROOT/gen/in15.png $ROOT/gen/in16.png $ROOT/gen/in4.png"                                             # 책상 위 종이 2장 + 화면 가득한 문서 (모서리 찾기)
for M in scalar neon neon2; do O=$HOME/ocv_$M; mkdir -p bin_$M out_$M gen_$M cor_$M; rm -f out_$M/* gen_$M/* cor_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  g++ -O2 -std=c++17 -ffp-contract=off eq/eq.cpp $LIBS -o bin_$M/eq && bin_$M/eq img/in1.png > out_$M/eq.txt
  for t in $TESTS; do g++ -O2 -std=c++17 -ffp-contract=off $INC t/$t.cpp eng/*.cpp $LIBS -o bin_$M/$t; /usr/bin/time -f "$M $t %es" env BD_OUT=$ROOT/out_$M bin_$M/$t $IMGS > /dev/null 2>&1; done
  if [ $M != neon ]; then for t in t_det3 t_shape t_ori t_scan; do /usr/bin/time -f "$M $t (만든 그림 6장) %es" env BD_OUT=$ROOT/gen_$M bin_$M/$t $GEN > /dev/null 2>&1; done; for t in t_cor1 t_cor2; do /usr/bin/time -f "$M $t (모서리 그림 3장) %es" env BD_OUT=$ROOT/cor_$M bin_$M/$t $COR > /dev/null 2>&1; done; fi
done
# (4단계) 그림·표지: 그림 펴기(t_pic) · 표지 찾기와 모서리 다듬기(t_cov) - 휜 표지 5장 + 조건을 더한 6장(그림자 띠 · 탁자 띠 · 작은 것 · 많이 기운 것 · 흰 띠), 스칼라 대 앱 설정
(cd gen && python3 ../t/gen_cov.py . > /dev/null)
PIC="$ROOT/gen/inp1.png $ROOT/gen/inp2.png $ROOT/gen/inp3.png $ROOT/gen/inp4.png $ROOT/gen/inp5.png $ROOT/gen/inc1.png $ROOT/gen/inc2.png $ROOT/gen/inc3.png $ROOT/gen/inc4.png $ROOT/gen/inc5.png $ROOT/gen/inc6.png"
for M in scalar neon2; do O=$HOME/ocv_$M; mkdir -p pic_$M; rm -f pic_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  for t in t_pic t_cov; do g++ -O2 -std=c++17 -ffp-contract=off $INC t/$t.cpp eng/*.cpp $LIBS -o bin_$M/$t; /usr/bin/time -f "$M $t (그림 11장) %es" env BD_OUT=$ROOT/pic_$M bin_$M/$t $PIC 2>&1 > /dev/null | grep -v "^QD" | tail -4; done
done
# (4단계 4b) 많이 휜 문서: 3D 종이 면 길(t_hyb) - 표 · 줄 공책 · 칸 서식을 3D 로 휘어 찍은 그림 6장(눕힌 것 · 거꾸로 · 1200만 화소 포함) + 휜 표 1장
(cd gen && python3 ../t/gen_hyb.py . > /dev/null)
HYB="$ROOT/gen/inh1.png $ROOT/gen/inh2.png $ROOT/gen/inh3.png $ROOT/gen/inh4.png $ROOT/gen/inh5.png $ROOT/gen/inh6.png $ROOT/gen/in6.png"
for M in scalar neon2; do O=$HOME/ocv_$M; mkdir -p hyb_$M; rm -f hyb_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_hyb.cpp eng/*.cpp $LIBS -o bin_$M/t_hyb; /usr/bin/time -f "$M t_hyb (휜 문서 7장) %es" env BD_OUT=$ROOT/hyb_$M bin_$M/t_hyb $HYB 2>&1 > /dev/null | tail -12
done
# (4단계 4c ①) 책 쪽 펴기(t_bk): 펼친 책 합성 그림 2장(저장소의 t/inb1 · inb2.png + 웹 흐름으로 뽑아 둔 쪽 입력 .bk.txt), 스칼라 대 앱 설정
BK="$ROOT/t/inb1.png $ROOT/t/inb2.png"
for M in scalar neon2; do O=$HOME/ocv_$M; mkdir -p bk_$M; rm -f bk_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_bk.cpp eng/*.cpp $LIBS -o bin_$M/t_bk; /usr/bin/time -f "$M t_bk (책 2장 4쪽) %es" env BD_OUT=$ROOT/bk_$M bin_$M/t_bk $BK 2>&1 > /dev/null | grep -v "^LOG" | tail -6
done
# (4단계 4c ②③) 책의 글 상자 찾기(t_bf: 쪽마다 결과 JSON) · 모서리 묶음(t_bc: 종이 찾기 → 펼침면 → 가운데 줄 → 쪽 나누기 + 누웠는지 · 글 없는 쪽 방향): 합성 그림 3장(inb1~3 + 쪽 입력 .bf.txt), 스칼라 대 앱 설정
BF="$ROOT/t/inb1.png $ROOT/t/inb2.png $ROOT/t/inb3.png"
for M in scalar neon2; do O=$HOME/ocv_$M; mkdir -p bf_$M bc_$M; rm -f bf_$M/* bc_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_bf.cpp eng/*.cpp $LIBS -o bin_$M/t_bf; /usr/bin/time -f "$M t_bf (책 3장 글 상자) %es" env BD_OUT=$ROOT/bf_$M bin_$M/t_bf $BF 2>&1 > /dev/null | tail -4
  g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_bc.cpp eng/*.cpp $LIBS -o bin_$M/t_bc; /usr/bin/time -f "$M t_bc (책 3장 모서리 묶음) %es" env BD_OUT=$ROOT/bc_$M bin_$M/t_bc $BF 2>&1 > /dev/null | tail -4
  mkdir -p wp_$M; rm -f wp_$M/*; g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_wp.cpp eng/*.cpp $LIBS -o bin_$M/t_wp; /usr/bin/time -f "$M t_wp (가장자리 지우기 3장 x 6) %es" env BD_OUT=$ROOT/wp_$M bin_$M/t_wp $BF 2>&1 > /dev/null | tail -2
  mkdir -p bo_$M; rm -f bo_$M/*; g++ -O2 -std=c++17 -ffp-contract=off $INC t/t_bo.cpp eng/*.cpp $LIBS -o bin_$M/t_bo; /usr/bin/time -f "$M t_bo (책 3장 글 상자 흐름 x 변형 4 · 완성 글 상자까지) %es" env BD_OUT=$ROOT/bo_$M bin_$M/t_bo $BF 2>&1 > /dev/null | tail -4
done
echo "=== OpenCV 함수 52가지: PC(x86) vs 이 러너 스칼라"; diff expected/eq_x86.txt out_scalar/eq.txt && echo "모두 같음" || true
echo "=== 엔진: PC(x86) 해시 vs 이 러너 스칼라 ($(wc -l < expected/x86.txt)개)"; diff <(sort expected/x86.txt) <(sort out_scalar/manifest.txt) > /tmp/d.txt && echo "모두 같음" || { echo "다름 $(grep -c '^>' /tmp/d.txt)개"; grep '^>' /tmp/d.txt | head -20; }
for M in neon neon2; do
  echo "=== OpenCV 함수 52가지: 스칼라 vs $M"; diff out_scalar/eq.txt out_$M/eq.txt | grep "^>" || echo "모두 같음"
  echo "=== 엔진: 스칼라 vs $M (값마다)"; python3 ci/cmp.py out_scalar out_$M
done
echo "=== 엔진(만든 그림 6장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py gen_scalar gen_neon2
echo "=== 엔진(모서리 찾기, 만든 그림 3장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py cor_scalar cor_neon2
echo "=== 엔진(그림·표지, 만든 그림 11장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py pic_scalar pic_neon2
echo "=== 엔진(많이 휜 문서 3D, 만든 그림 7장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py hyb_scalar hyb_neon2
echo "=== 엔진(책 쪽 펴기, 합성 2장 4쪽): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py bk_scalar bk_neon2
echo "=== 엔진(책 글 상자 찾기, 합성 3장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py bf_scalar bf_neon2
echo "=== 엔진(책 모서리 묶음 · 방향, 합성 3장): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py bc_scalar bc_neon2
echo "=== 엔진(책 글 상자 흐름 - 옆선 당기기 · 쪽 번호 맞추기 · 테두리 다시 잡기, 합성 3장 x 3): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py bo_scalar bo_neon2
echo "=== 엔진(가장자리 지우기, 합성 3장 x 6): 스칼라 vs neon2 (값마다)"; python3 ci/cmp.py wp_scalar wp_neon2
