#include "../eng/bd_final.h"
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
using namespace cv;
int main(int, char** av) { Mat bgr = imread(av[1], IMREAD_COLOR), rgb, gray; cvtColor(bgr, rgb, COLOR_BGR2RGB); cvtColor(rgb, gray, COLOR_RGB2GRAY); size_t N = gray.total();
  auto bg = bd::background(gray, 22.5); std::vector<float> ng(N); bd::normDiv(ng, gray.data, bg, N); double black; if (!bd::histPercentile(ng, [](float v) { return v < 0.75; }, 8, black)) black = 0.3;
  auto o = bd::trueColor(rgb, 22.5, black, 1); FILE* f = fopen(av[2], "wb"); fwrite(o.data(), 1, o.size(), f); fclose(f); }
