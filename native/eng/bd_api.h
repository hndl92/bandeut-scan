// 앱 다리용: 사진 파일 + 네 모서리(작업본 화소) → 편 결과를 폴더에 씀 (tru.bin = RGBA, ng.bin = float32 또는 bw8.bin, info.json)
#pragma once
#include <string>
namespace bd {
// q: 모서리 8개 값(좌상·우상·우하·좌하의 x, y) - 가로 sw·세로 sh 인 작업본(돌린 뒤) 기준. rot: 0·90·180·270(시계 방향). flags: 1 = 방향 안 가림, 2 = 그림 색.
// flags 4 = 마무리까지(문서면 흑백 판 bw8.bin 을 만들고 ng.bin 은 안 씀 - 컬러본의 잡티·테두리도 여기서 희게)
// 돌려주는 값: "ok" 또는 웹 엔진으로 넘길 까닭("decode"·"aspect"·"3d"·"flat"·"empty"·"write")
std::string scanFile(const char* inPath, const char* outDir, const double q[8], double sw, double sh, int rot, double longSide, int flags, double f35);
// 문서 모서리 찾기(웹 엔진의 detectPaper → cornerTips): 작업본 크기(sw x sh, 돌린 뒤)로 줄인 그림에서. 돌려주는 값: "ok x0 y0 x1 y1 x2 y2 x3 y3 <uncertain 0|1> <found 0|1> <ms>" 또는 까닭
std::string cornersFile(const char* inPath, double sw, double sh, int rot);
std::string opFile(const char* op, const char* inPath, const char* outDir, const double* a, int na, int rot);   // (v2.9.1) "kind" · "crop" · "near" - bd_api.cpp 설명
void forgetPhoto(const char* inPath);                      // 풀어 둔 사진을 메모리에서 지움 (한 장이 끝나면)
}
