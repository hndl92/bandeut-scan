#include "../eng/bd_util.h"
#include <cstdlib>
// 비교 시험: 한 장 스캔 전체 (runScan) - 사진 + 모서리 → 컬러본·흑백용 평면·찾은 줄. 많이 휜 장도 이 길로 돌려(noHyb) 반복 펴기까지 탐.
#include "../eng/bd_scan.h"
#include "tu.h"
#include <chrono>
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
static VD flat(const std::vector<Curve>& cs) { VD o; o.push_back(cs.size()); for (auto& c : cs) { o.push_back(c.p.size()); o.insert(o.end(), c.p.begin(), c.p.end()); o.insert(o.end(), c.c.begin(), c.c.end()); o.push_back(c.hasBase ? (double)c.base.size() : -1.0); if (c.hasBase) o.insert(o.end(), c.base.begin(), c.base.end()); } return o; }
int main(int ac, char** av) { if (getenv("BD_NOPAR")) bd::g_par = false;
  const double LS[2] = {2200, 1500};
  for (int a = 1; a < ac; a++) for (int cf = 0; cf < 2; cf++) { if (cf == 1 && a % 2 == 0) continue;
    cv::Mat rgb = loadRGB(av[a]); const double W = rgb.cols, H = rgb.rows, cs[4][2] = {{W * 0.02, H * 0.015}, {W * 0.985, H * 0.02}, {W * 0.975, H * 0.985}, {W * 0.015, H * 0.975}};
    ScanOpts o; o.noHyb = true; auto t0 = std::chrono::steady_clock::now(); ScanOut R = runScan(rgb, cs, LS[cf], o); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    std::string A = std::to_string(a) + (cf ? "s_" : "_"); fprintf(stderr, "%s %dx%d %.0f ms mode %d kept %d orient %d w0 %.4f rows %zu\n", A.c_str(), R.W, R.H, ms, R.stiffMode, R.flatKept, R.orient, R.w0rel, R.rows.size());
    VD hd = {(double)R.W, (double)R.H, (double)R.orient, R.black, R.xh, (double)R.photo, R.w0rel, (double)R.rows.size()};
    for (auto& r : R.rows) for (const RowK* k : {&r.h, &r.v, &r.t}) { hd.push_back(k->has); hd.push_back(k->n); hd.push_back(k->med); hd.push_back(k->max); }
    putD(A + "hd", hd);
    if (!R.ng.empty()) put(A + "ng", R.ng.data(), R.ng.size() * 4, true); else putD(A + "ng", {-1});
    if (!R.tru.empty()) put(A + "tru", R.tru.data(), R.tru.size()); else putD(A + "tru", {-1});
    if (!R.bw8.empty()) put(A + "bw8", R.bw8.data(), R.bw8.size());
    VD g = flat(R.guides.rulesH), g2 = flat(R.guides.rulesV), g3 = flat(R.guides.tlines), g4 = flat(R.guides.rowlines); g.insert(g.end(), g2.begin(), g2.end()); g.insert(g.end(), g3.begin(), g3.end()); g.insert(g.end(), g4.begin(), g4.end()); putD(A + "guides", g); }
}
