#!/bin/bash
# 네이티브 엔진 라이브러리 만들기: bash build.sh <안드로이드용 OpenCV 설치 자리> <jniLibs 폴더>
#  - arm64-v8a: libbdscan.so (엔진)
#  - 그 밖의 칩(armeabi-v7a·x86·x86_64): 빈 라이브러리 하나씩(libbdnone.so) - 라이브러리가 arm64 것만 들어 있으면 그런 기기에는 앱 설치가 안 되기 때문 (거기서는 웹 엔진으로 돎)
set -e; cd "$(dirname "$0")"; P=$1; OUT=$2; T=$ANDROID_NDK_LATEST_HOME/toolchains/llvm/prebuilt/linux-x86_64/bin
LIBS=$(find "$P" -name "*.a" | tr '\n' ' '); mkdir -p "$OUT/arm64-v8a"
"$T/aarch64-linux-android24-clang++" -O2 -std=c++17 -ffp-contract=off -fPIC -shared -fvisibility=hidden -ffunction-sections -fdata-sections -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384 -static-libstdc++ \
  -Ithird_party/llvm-libc -DLIBC_NAMESPACE=bdlibc eng/*.cpp -I"$P/sdk/native/jni/include" -Wl,--start-group $LIBS -Wl,--end-group -llog -lz -o "$OUT/arm64-v8a/libbdscan.so"
"$T/llvm-strip" "$OUT/arm64-v8a/libbdscan.so"
"$T/llvm-nm" -D "$OUT/arm64-v8a/libbdscan.so" | grep -q "Java_io_github_hndl92_bandeutscan_MainActivity_natScanFile" || { echo "앱이 부를 함수가 라이브러리에 없음"; exit 1; }
echo 'void bdnone(void) {}' > "$OUT/bdnone.c"
for A in armeabi-v7a:armv7a-linux-androideabi24 x86:i686-linux-android24 x86_64:x86_64-linux-android24; do d=$OUT/${A%%:*}; mkdir -p "$d"; "$T/${A##*:}-clang" -shared -Wl,-z,max-page-size=16384 -o "$d/libbdnone.so" "$OUT/bdnone.c"; "$T/llvm-strip" "$d/libbdnone.so"; done
rm -f "$OUT/bdnone.c"; ls -la "$OUT"/*/
