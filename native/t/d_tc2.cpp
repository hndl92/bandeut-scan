#include "../eng/bd_final.h"
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
using namespace cv;
static uint32_t fnv(const void* p, size_t n) { const uchar* d = (const uchar*)p; uint32_t h = 2166136261u; for (size_t i = 0; i < n; i++) { h ^= d[i]; h *= 16777619u; } return h; }
int main(int, char** av) { Mat bgr = imread(av[1], IMREAD_COLOR), rgb, gray; cvtColor(bgr, rgb, COLOR_BGR2RGB); cvtColor(rgb, gray, COLOR_RGB2GRAY); size_t N = gray.total();
  auto bg = bd::background(gray, 22.5); std::vector<float> ng(N); bd::normDiv(ng, gray.data, bg, N); double black; if (!bd::histPercentile(ng, [](float v) { return v < 0.75; }, 8, black)) black = 0.3;
  bd::TcDebug D; bd::tcDbg = &D; auto o = bd::trueColor(rgb, 22.5, black, 1); int n = D.w * D.h;
  FILE* f = fopen(av[2], "wb"); fwrite(D.M.data(), 4, n, f); for (int c = 0; c < 3; c++) fwrite(D.L[c].data(), 4, n, f); fclose(f);
  double big = std::max(D.w, D.h); printf("{\"w\":%d,\"h\":%d,\"q\":\"%x\"", D.w, D.h, fnv(D.q.data, D.q.total() * 3));
  int k = 0; for (double sg : {big / 4, big / 16, big / 60}) { auto d = bd::blurWide(D.M, D.w, D.h, sg); printf(",\"bw%d\":\"%x\"", k++, fnv(d.data(), n * 4)); }
  const uchar* q = D.q.ptr(1023) + 1282 * 3; printf(",\"qpx\":[%d,%d,%d],\"opx\":[%d,%d,%d]}\n", q[0], q[1], q[2], o[4 * (1023 * 1600 + 1282)], o[4 * (1023 * 1600 + 1282) + 1], o[4 * (1023 * 1600 + 1282) + 2]); }
