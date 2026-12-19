// 재 보기: 사진(JPEG) → 작업본(긴 변 2600) 을 세 가지로 줄여 날것(RGB)으로 내놓음 - 브라우저가 만든 작업본과 견줌.  t_mid <사진> <결과 머리>
#include "../eng/bd_skdown.h"
#include "../eng/bd_js.h"
#include "../eng/bd_icc.h"
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
#include <string>
using namespace cv;
int main(int ac, char** av) { Mat bgr = imread(av[1], IMREAD_COLOR), rgb; cvtColor(bgr, rgb, COLOR_BGR2RGB); const int icc = ac > 3 ? 0 : bd::iccToSrgb(av[1], rgb); fprintf(stderr, "icc %d\n", icc); { FILE* f = fopen((std::string(av[2]) + "_full.bin").c_str(), "wb"); fwrite(rgb.data, 1, rgb.total() * 3, f); fclose(f); } const double s = bd::jsMin(1, 2600.0 / std::max(rgb.cols, rgb.rows)); const int W = (int)bd::jsRound(rgb.cols * s), H = (int)bd::jsRound(rgb.rows * s);
  Mat a, b = bd::skDown(rgb, W, H, true), c = bd::skDown(rgb, W, H, false); resize(rgb, a, Size(W, H), 0, 0, INTER_AREA); Mat l; resize(rgb, l, Size(W, H), 0, 0, INTER_LINEAR); Mat q = bd::skLow4(rgb, W, H); Mat* m[5] = {&a, &b, &c, &l, &q}; const char* n[5] = {"area", "low", "high", "lin", "low4"};
  for (int i = 0; i < 5; i++) { Mat x = m[i]->isContinuous() ? *m[i] : m[i]->clone(); FILE* f = fopen((std::string(av[2]) + "_" + n[i] + ".bin").c_str(), "wb"); fwrite(x.data, 1, x.total() * 3, f); fclose(f); } printf("%d %d %d %d\n", rgb.cols, rgb.rows, W, H); }
