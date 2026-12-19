// 많이 휜 문서(3D 종이 면) 펴기 (4단계 4b) - 웹 엔진 scan3d.js 앞 묶음(runScanHyb · Model · fitFast · observations · pageMaps …)을 1:1 로 옮김
// 종이를 "늘어나지 않는 휜 면"(B-스플라인 격자 + 카메라 자세)으로 보고, 표선·글줄이 곧게 놓이도록 면을 맞춘 뒤(두 번) 그 면으로 사진에서 종이를 펴 냄. 그 뒤 다듬기는 2D 길과 같은 도구(fitSurface · localField).
#pragma once
#include "bd_shape.h"
#include "bd_final.h"
#include <string>
#include <utility>
namespace bd {
struct HybPre { const Det* d = nullptr; int W = 0; double k = 1; M3 h{}; int trim = 0; };   // 2D 길이 이미 찾은 줄(d, 폭 W 기준) + 그 좌표 → 사진 좌표(h, trim) × k
struct HybOut {
  int W = 0, H = 0; VF ng; double black = 0, xh = 0; std::vector<Row> rows; Det guides; std::vector<uchar> tru;
  bool hasNet = false; std::vector<std::vector<std::array<double, 2>>> net; std::vector<char> netMj;   // [수정] 화면의 종이 면 그물(사진 좌표)
  std::vector<std::pair<std::string, double>> tms;   // 웹 S3.times 와 같은 이름(read · detect0 · fit1 · photoH · render1 · detect2 · fit2 · render2 · detectF · detectP · local · renderF · full · worse · polishPasses · total)
  int its[2] = {0, 0};
};
HybOut runScanHyb(const cv::Mat& photo, const double corners[4][2], double longSide, const HybPre* pre, double f35);
// 시험용: 면 맞춤 한 번(값 비교)
struct HybModel { double Wp = 0, Hp = 0, Lt = 0, f = 0, cx = 0, cy = 0; int nu = 0, nv = 0, nc = 0; double R[9] = {1, 0, 0, 0, 1, 0, 0, 0, 1}, T[3] = {0, 0, 1}; VD A, B, Z; };
}
