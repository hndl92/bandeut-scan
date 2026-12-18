// 비교 시험: 그림자·얼룩 지우기(바탕 밝기 → ng → black), 글자 크기 xh 네 가지
#include "../eng/bd_final.h"
#include "tu.h"
using namespace cv;
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { Mat rgb = loadRGB(av[a]), gray; cvtColor(rgb, gray, COLOR_RGB2GRAY); size_t N = gray.total();
    for (double xh : {6.0, 13.7, 22.5, 41.0}) { auto bg = bd::background(gray, xh); std::vector<float> ng(N); bd::normDiv(ng, gray.data, bg, N); double black; if (!bd::histPercentile(ng, [](float v) { return v < 0.75; }, 8, black)) black = 0.3;
      char b[32]; snprintf(b, 32, "%d_%g", a, xh); put(std::string(b) + "_bg", bg.data(), N * 4, true); put(std::string(b) + "_ng", ng.data(), N * 4, true); val(std::string(b) + "_black", black); } }
}
