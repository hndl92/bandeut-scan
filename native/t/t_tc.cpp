// 비교 시험: 컬러본 색 보정 trueColor (보정 세기 1 / 0.6) + 그 앞 단계(바탕 밝기·ng·black)
#include "../eng/bd_final.h"
#include "tu.h"
using namespace cv;
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { Mat rgb = loadRGB(av[a]), gray; cvtColor(rgb, gray, COLOR_RGB2GRAY); size_t N = gray.total(); std::string A = std::to_string(a);
    auto bg = bd::background(gray, 22.5); std::vector<float> ng(N); bd::normDiv(ng, gray.data, bg, N); double black; if (!bd::histPercentile(ng, [](float v) { return v < 0.75; }, 8, black)) black = 0.3;
    put(A + "_ng", ng.data(), N * 4, true); val(A + "_black", black);
    for (double tk : {1.0, 0.6}) { auto o = bd::trueColor(rgb, 22.5, black, tk); char b[32]; snprintf(b, 32, "%g", tk); put(A + "_tc_" + b, o.data(), o.size()); } }
}
