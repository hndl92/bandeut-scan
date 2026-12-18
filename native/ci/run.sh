#!/bin/bash
# 러너에서: 스칼라(기준)·NEON 두 OpenCV 로 같은 시험을 돌려 결과 덩어리를 견줌 + PC(x86 스칼라)에서 뽑아 둔 해시와 견줌
set -e; cd "$(dirname "$0")/.."; ROOT=$PWD; IMGS="$ROOT/img/in1.png $ROOT/img/in2.png $ROOT/img/in3.png"
for M in scalar neon neon2; do O=$HOME/ocv_$M; mkdir -p bin_$M out_$M; rm -f out_$M/*
  LIBS="-I$O/include/opencv4 -L$O/lib -L$O/lib/opencv4/3rdparty -lopencv_imgcodecs -lopencv_imgproc -lopencv_core -llibjpeg-turbo -llibpng -lzlib -lpthread -ldl"
  g++ -O2 -std=c++17 -ffp-contract=off eq/eq.cpp $LIBS -o bin_$M/eq && bin_$M/eq img/in1.png > out_$M/eq.txt
  for t in t_bg t_tc t_fin t_pf; do g++ -O2 -std=c++17 -ffp-contract=off t/$t.cpp eng/*.cpp $LIBS -o bin_$M/$t; /usr/bin/time -f "$M $t %es" env BD_OUT=$ROOT/out_$M bin_$M/$t $IMGS > /dev/null; done
done
echo "=== OpenCV 함수 52가지: PC(x86) vs 이 러너 스칼라"; diff expected/eq_x86.txt out_scalar/eq.txt && echo "모두 같음" || true
echo "=== 엔진 끝 단계: PC(x86) 해시 vs 이 러너 스칼라"; diff <(sort expected/x86.txt) <(sort out_scalar/manifest.txt) > /dev/null && echo "모두 같음" || echo "다름 있음"
for M in neon neon2; do
  echo "=== OpenCV 함수 52가지: 스칼라 vs $M"; diff out_scalar/eq.txt out_$M/eq.txt | grep "^>" || echo "모두 같음"
  echo "=== 엔진 끝 단계: 스칼라 vs $M (값마다)"; python3 ci/cmp.py out_scalar out_$M
done
