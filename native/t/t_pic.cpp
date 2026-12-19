// 비교 시험(4단계 4a ①): 그림 펴기 - 휜 변 맞춘 지도(picFlatMap)와 runScan(flat) 전체
#include "../eng/bd_scan.h"
#include "../eng/bd_pic.h"
#include "tu.h"
#include <chrono>
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  const double CSF[4][2] = {{0.12, 0.10}, {0.88, 0.13}, {0.90, 0.90}, {0.10, 0.88}};
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); const double W = rgb.cols, H = rgb.rows; double cs[4][2]; Quad Q; for (int i = 0; i < 4; i++) { cs[i][0] = CSF[i][0] * W; cs[i][1] = CSF[i][1] * H; } { std::string tp = av[a]; tp = tp.substr(0, tp.size() - 4) + ".txt"; FILE* tf = fopen(tp.c_str(), "r"); if (tf) { double v[8]; int n = 0; while (n < 8 && fscanf(tf, "%lf", &v[n]) == 1) n++; fclose(tf); if (n == 8) for (int i = 0; i < 4; i++) { cs[i][0] = v[2 * i]; cs[i][1] = v[2 * i + 1]; } } } for (int i = 0; i < 4; i++) Q[i] = {cs[i][0], cs[i][1]};
    const std::string A = std::to_string(a) + "_"; const int w1 = 1100, h1 = (int)jsRound(1100 * H / W);
    const PicFlat pf = picFlatMap(rgb, Q, w1, h1, NAN); VD sd; for (auto& s : pf.sides) sd.push_back(s.ok ? s.sag : -999); sd.push_back(pf.has); sd.push_back(pf.has ? pf.sag : 0); sd.push_back(pf.has ? pf.fit : 0); putD(A + "sides", sd);
    if (pf.has) { put(A + "mx", pf.MX.data, pf.MX.total() * 4, true); put(A + "my", pf.MY.data, pf.MY.total() * 4, true); }
    ScanOpts o; o.flat = true; auto t0 = std::chrono::steady_clock::now(); ScanOut R = runScan(rgb, cs, 2200, o); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    fprintf(stderr, "%s %dx%d %.0f ms picFlat %d sag %.2f status %d\n", A.c_str(), R.W, R.H, ms, R.picFlat, R.picSag, R.status);
    putD(A + "hd", {(double)R.W, (double)R.H, (double)R.photo}); put(A + "tru", R.tru.data(), R.tru.size()); put(A + "bw8", R.bw8.data(), R.bw8.size()); }
}
