#!/bin/bash
# bash ocv.sh <OpenCV 소스> <설치 자리> <scalar|neon|android>   - 엔진이 쓰는 모듈만(core·imgproc·imgcodecs), 정적, 곱셈·덧셈 합치기 끔
#   scalar : 손으로 짠 최적화 전부 끔(기준)        neon : NEON 켬, 줄이기·펴기(resize.cpp·imgwarp.cpp)만 끔, 카로틴 HAL 끔        neon2·android : neon + FMA 끔(앱에 넣을 설정)
set -e; SRC=$1; PFX=$2; MODE=$3; B=$(mktemp -d)
COMMON="-DCMAKE_BUILD_TYPE=Release -DBUILD_LIST=core,imgproc,imgcodecs -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTS=OFF -DBUILD_PERF_TESTS=OFF -DBUILD_EXAMPLES=OFF -DBUILD_opencv_apps=OFF -DBUILD_JAVA=OFF -DBUILD_opencv_python3=OFF -DBUILD_opencv_python2=OFF -DWITH_IPP=OFF -DWITH_ITT=OFF -DWITH_OPENCL=OFF -DWITH_TBB=OFF -DWITH_OPENMP=OFF -DWITH_PNG=ON -DBUILD_PNG=ON -DWITH_JPEG=ON -DBUILD_JPEG=ON -DBUILD_ZLIB=ON -DWITH_TIFF=OFF -DWITH_WEBP=OFF -DWITH_OPENJPEG=OFF -DWITH_JASPER=OFF -DWITH_OPENEXR=OFF -DWITH_PROTOBUF=OFF -DWITH_FFMPEG=OFF -DWITH_GSTREAMER=OFF -DWITH_GTK=OFF -DWITH_1394=OFF -DWITH_V4L=OFF -DWITH_LAPACK=OFF -DWITH_EIGEN=OFF -DWITH_IMGCODEC_HDR=OFF -DWITH_IMGCODEC_SUNRASTER=OFF -DWITH_IMGCODEC_PXM=OFF -DWITH_IMGCODEC_PFM=OFF -DWITH_CAROTENE=OFF -DWITH_KLEIDICV=OFF -DENABLE_PRECOMPILED_HEADERS=OFF -DOPENCV_GENERATE_PKGCONFIG=OFF -DCMAKE_INSTALL_PREFIX=$PFX"
FL="-ffp-contract=off"
case $MODE in
  scalar) EXTRA="-DCV_ENABLE_INTRINSICS=OFF -DCV_DISABLE_OPTIMIZATION=ON -DCPU_BASELINE= -DCPU_DISPATCH=" ;;
  neon|neon2|android) for f in modules/imgproc/src/resize.cpp modules/imgproc/src/imgwarp.cpp; do grep -q '^#define CV_DISABLE_OPTIMIZATION 1' "$SRC/$f" || sed -i '1i #define CV_DISABLE_OPTIMIZATION 1' "$SRC/$f"; done; EXTRA=""
    if [ "$MODE" != neon ]; then   # (12-19) arm64 의 곱셈·덧셈 한 번에(FMA: vfmaq) 를 따로따로로 - 웹(FMA 없음)·스칼라와 소수 끝자리까지 같게. neon = 손대지 않은 것(비교용)
      N=$SRC/modules/core/include/opencv2/core/hal/intrin_neon.hpp; echo "FMA 쓰는 곳(고치기 전):"; grep -rn "vfmaq_f\|vfmsq_f" "$SRC/modules/core" "$SRC/modules/imgproc" | cut -c1-170 || true
      sed -i -E 's/vfmaq_f(32|64)\(([^,()]+), ([^,()]+), ([^,()]+)\)/vaddq_f\1(\2, vmulq_f\1(\3, \4))/g' "$N"; echo "고친 뒤 남은 곳:"; grep -rn "vfmaq_f\|vfmsq_f" "$SRC/modules/core" "$SRC/modules/imgproc" | cut -c1-170 || echo 없음
    fi ;;
esac
if [ "$MODE" = android ]; then EXTRA="$EXTRA -DCMAKE_TOOLCHAIN_FILE=$ANDROID_NDK_LATEST_HOME/build/cmake/android.toolchain.cmake -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24 -DBUILD_ANDROID_PROJECTS=OFF -DBUILD_ANDROID_EXAMPLES=OFF -DANDROID_STL=c++_static"; fi
cmake -G Ninja "$SRC" $COMMON $EXTRA -DCMAKE_CXX_FLAGS="$FL" -DCMAKE_C_FLAGS="$FL" > "$B/cfg.log" 2>&1 -B "$B" || { tail -30 "$B/cfg.log"; exit 1; }
grep -E "CPU/HW features|Baseline:|Dispatched code|To be built|Parallel framework|Custom HAL|JPEG:" "$B/cfg.log" || true
ninja -C "$B" install > "$B/build.log" 2>&1 || { tail -40 "$B/build.log"; exit 1; }
echo "OpenCV $MODE -> $PFX"; rm -rf "$B"
