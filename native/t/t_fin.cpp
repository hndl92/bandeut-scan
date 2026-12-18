// 비교 시험: 끝 단계 전체 - 사진에서 한 번에 펴기(지도 있음/없음) → 바탕 밝기·ng·black → 컬러본 → 흑백(잡티·테두리 정리, 컬러본에도 반영) → bw8
#include "../eng/bd_final.h"
#include "../eng/bd_js.h"
#include "tu.h"
using namespace cv;
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { Mat photo = loadRGB(av[a]); const int PW = photo.cols, PH = photo.rows; std::string A0 = std::to_string(a);
    const int WF = (int)bd::jsRound(PW * 0.93), HF = (int)bd::jsRound(PH * 0.9), W = (int)bd::jsRound(WF * 0.37), H = (int)bd::jsRound(HF * 0.37); const double sx2 = (double)W / WF, sy2 = (double)H / HF, trim = 3;
    const double h[9] = {1.04, 0.021, PW * 0.02, -0.013, 1.07, PH * 0.025, 0.000012, 0.000021, 1}; const Scalar paper(238, 236, 230, 255);
    Mat MX(H, W, CV_32F), MY(H, W, CV_32F); float *X = (float*)MX.data, *Y = (float*)MY.data;
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { X[y * W + x] = (float)(x * 1.004 - 1.5 + ((y % 61) - 30) * 0.06); Y[y * W + x] = (float)(y * 1.003 - 1.2 + ((x % 53) - 26) * 0.05); }
    for (int mode = 0; mode < 2; mode++) { std::string A = A0 + (mode ? "m" : "c") + "_"; const double xh = mode ? 21.3 : 30;
      Mat cur = bd::oneStep(photo, WF, HF, h, trim, mode ? &MX : nullptr, mode ? &MY : nullptr, sx2, sy2, paper); put(A + "one", cur.data, cur.total() * 3);
      Mat gray; cvtColor(cur, gray, COLOR_RGB2GRAY); size_t N = gray.total(); auto bg = bd::background(gray, xh); std::vector<float> ng(N); bd::normDiv(ng, gray.data, bg, N);
      double black; if (!bd::histPercentile(ng, [](float v) { return v < 0.75; }, 8, black)) black = 0.3; val(A + "black", black);
      auto tru = bd::trueColor(cur, xh, black, mode ? 1 : 0.8); put(A + "tru0", tru.data(), tru.size());
      std::vector<uchar> mask(N, 0); auto B = bd::renderToneFull(WF, HF, ng, black, xh, &tru, &mask); auto bw8 = bd::bw8From(B);
      put(A + "bw", B.data(), N * 4, true); put(A + "bw8", bw8.data(), N); put(A + "tru", tru.data(), tru.size()); put(A + "mask", mask.data(), N); } }
}
