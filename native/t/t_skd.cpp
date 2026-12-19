// 곱게 줄이기 흉내(skDown)가 브라우저가 줄인 그림과 얼마나 같은지: ./t_skd 원본.png …  (/tmp/cov/<이름>_<640|512|1280>.png 과 견줌)
#include "../eng/bd_skdown.h"
#include "tu.h"
#include <chrono>
using namespace bd;
int main(int ac, char** av) { double worst = 0, tot = 0; long n = 0, hist[6] = {0, 0, 0, 0, 0, 0};
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string base = av[a]; base = base.substr(base.find_last_of('/') + 1); base = "/tmp/cov/" + base.substr(0, base.size() - 4);
    for (int L : {640, 512, 1280}) { cv::Mat ref = loadRGB((base + "_" + std::to_string(L) + ".png").c_str()); if (ref.empty()) continue; auto t0 = std::chrono::steady_clock::now(); cv::Mat o = skDown(rgb, ref.cols, ref.rows); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
      double s = 0; int mx = 0; const size_t N = ref.total() * 3; for (size_t i = 0; i < N; i++) { const int d = std::abs((int)o.data[i] - ref.data[i]); s += d; if (d > mx) mx = d; hist[d > 5 ? 5 : d]++; } tot += s; n += N; if (mx > worst) worst = mx;
      if (ac <= 4 || mx > 2) printf("%s %d (%dx%d → %dx%d) 평균 %.4f 최대 %d  %.0f ms\n", base.c_str(), L, rgb.cols, rgb.rows, ref.cols, ref.rows, s / N, mx, ms); } }
  printf("다른 값 %ld 개 / %ld\n", n - hist[0], n);
  printf("전체: 평균 %.4f · 최대 %.0f · 차이별 화소 비율 0:%.4f 1:%.4f 2:%.5f 3:%.6f 4:%.6f 5+:%.6f\n", tot / n, worst, (double)hist[0] / n, (double)hist[1] / n, (double)hist[2] / n, (double)hist[3] / n, (double)hist[4] / n, (double)hist[5] / n); }
