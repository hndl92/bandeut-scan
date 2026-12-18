// 앱 다리용: 사진 파일 + 네 모서리(작업본 화소) → 편 결과를 폴더에 씀 (tru.bin = RGBA, ng.bin = float32 또는 bw8.bin, info.json)
#pragma once
#include <string>
namespace bd {
// q: 모서리 8개 값(좌상·우상·우하·좌하의 x, y) - 가로 sw·세로 sh 인 작업본(돌린 뒤) 기준. rot: 0·90·180·270(시계 방향). flags: 1 = 방향 안 가림, 2 = 그림 색.
// 돌려주는 값: "ok" 또는 웹 엔진으로 넘길 까닭("decode"·"aspect"·"3d"·"flat"·"empty"·"write")
std::string scanFile(const char* inPath, const char* outDir, const double q[8], double sw, double sh, int rot, double longSide, int flags, double f35);
}
