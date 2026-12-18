# 네이티브 엔진 (시험)

스캔 엔진(웹 화면의 자바스크립트)을 C++ 로 1:1 옮긴 것입니다. 앱 설정 [시험] "앱 엔진으로 펴기"를 켰을 때만 쓰이고, 기본은 끔입니다.

- `eng/` : 엔진. 지금 들어 있는 것 = 한 장 펴기(평평하거나 살짝 휜 문서), 색·흑백 끝 단계, 문서 모서리 찾기. 많이 휜 장·그림·책은 아직 웹 엔진이 처리합니다.
- `third_party/llvm-libc/` : 브라우저와 같은 값을 내는 수학 함수용 머리 파일(LLVM, Apache 2.0 with LLVM Exceptions).
- `ocv.sh` : 엔진이 쓰는 OpenCV 4.10.0(core·imgproc·imgcodecs)만 안드로이드 arm64 정적으로 빌드. 웹 엔진과 결과가 같도록 맞춘 설정(FMA 끔 등)이 들어 있습니다.
- `build.sh` : `libbdscan.so`(arm64-v8a)와 다른 칩용 빈 라이브러리를 `app/src/main/jniLibs` 에 만듦. 앱 빌드(GitHub Actions) 때 돌고, 실패하면 앱은 웹 엔진만으로 빌드됩니다.

웹 엔진과 값이 같은지는 시험 가지 `native-build` 에서 확인합니다.
