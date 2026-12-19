// t_icc <jpg> <out.raw> : imread → RGB → iccToSrgb → raw RGB 덤프 (웹 캔버스 화소와 견주기) + 걸린 시간
#include "../eng/bd_icc.h"
#include <opencv2/imgcodecs.hpp>
#include <opencv2/imgproc.hpp>
#include <chrono>
#include <cstdio>
int main(int ac, char** av) { if (ac < 3) return 1; cv::Mat bgr = cv::imread(av[1], cv::IMREAD_COLOR), rgb; if (bgr.empty()) return 2; cv::cvtColor(bgr, rgb, cv::COLOR_BGR2RGB);
  const auto t0 = std::chrono::steady_clock::now(); const int r = bd::iccToSrgb(av[1], rgb); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
  FILE* f = fopen(av[2], "wb"); fwrite(rgb.data, 1, rgb.total() * 3, f); fclose(f); printf("%d %d %d %.1f\n", r, rgb.cols, rgb.rows, ms); return 0; }
