#include "../eng/bd_util.h"
#include <cstdlib>
// 비교 시험(4단계 4b): 한 장 스캔 전체 - 많이 휜 장은 3D 종이 면 길(runScanHyb)로. 결과(컬러본 · 흑백용 평면 · 줄 · 단계별 굴곡 · 면 그물)를 웹과 견줌
#include "../eng/bd_scan.h"
#include "tu.h"
#include <chrono>
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
static VD flat(const std::vector<Curve>& cs) { VD o; o.push_back(cs.size()); for (auto& c : cs) { o.push_back(c.p.size()); o.insert(o.end(), c.p.begin(), c.p.end()); o.insert(o.end(), c.c.begin(), c.c.end()); o.push_back(c.hasBase ? (double)c.base.size() : -1.0); if (c.hasBase) o.insert(o.end(), c.base.begin(), c.base.end()); } return o; }
int main(int ac, char** av) { if (getenv("BD_NOPAR")) bd::g_par = false;
  const double LS[2] = {2200, 1500};
  for (int a = 1; a < ac; a++) for (int cf = 0; cf < 2; cf++) { if (cf == 1 && a % 2 == 0) continue;
    cv::Mat rgb = loadRGB(av[a]); const double W = rgb.cols, H = rgb.rows; double cs[4][2] = {{W * 0.02, H * 0.015}, {W * 0.985, H * 0.02}, {W * 0.975, H * 0.985}, {W * 0.015, H * 0.975}};
    { std::string tp = av[a]; tp = tp.substr(0, tp.size() - 4) + ".txt"; FILE* tf = fopen(tp.c_str(), "r"); if (tf) { double v[8]; int n = 0; while (n < 8 && fscanf(tf, "%lf", &v[n]) == 1) n++; fclose(tf); if (n == 8) for (int i = 0; i < 4; i++) { cs[i][0] = v[2 * i]; cs[i][1] = v[2 * i + 1]; } } }
    ScanOpts o; auto t0 = std::chrono::steady_clock::now(); ScanOut R = runScan(rgb, cs, LS[cf], o); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    std::string A = std::to_string(a) + (cf ? "s_" : "_"); fprintf(stderr, "%s %dx%d %.0f ms hyb %d its %d %d orient %d w0 %.4f rows %zu |", A.c_str(), R.W, R.H, ms, R.hyb, R.hybIts[0], R.hybIts[1], R.orient, R.w0rel, R.rows.size()); for (auto& e : R.hybT) fprintf(stderr, " %s %.0f", e.first.c_str(), e.second); fprintf(stderr, "\n");
    { VD nt; nt.push_back(R.hyb); nt.push_back(R.hasNet ? (double)R.net.size() : -1); const double kn = 1.0 / R.netK; if (R.hasNet) for (size_t i = 0; i < R.net.size(); i++) { nt.push_back(R.netMj[i]); for (auto& p : R.net[i]) { nt.push_back(jsToFixed(p[0] * kn, 1)); nt.push_back(jsToFixed(p[1] * kn, 1)); } } putD(A + "net", nt); }
    VD hd = {(double)R.W, (double)R.H, (double)R.orient, R.black, R.xh, (double)R.photo, R.w0rel, (double)R.rows.size()};
    for (auto& r : R.rows) for (const RowK* k : {&r.h, &r.v, &r.t}) { hd.push_back(k->has); hd.push_back(k->n); hd.push_back(k->med); hd.push_back(k->max); }
    putD(A + "hd", hd);
    if (!R.ng.empty()) put(A + "ng", R.ng.data(), R.ng.size() * 4, true); else putD(A + "ng", {-1});
    if (!R.tru.empty()) put(A + "tru", R.tru.data(), R.tru.size()); else putD(A + "tru", {-1});
    if (!R.bw8.empty()) put(A + "bw8", R.bw8.data(), R.bw8.size());
    VD g = flat(R.guides.rulesH), g2 = flat(R.guides.rulesV), g3 = flat(R.guides.tlines), g4 = flat(R.guides.rowlines); g.insert(g.end(), g2.begin(), g2.end()); g.insert(g.end(), g3.begin(), g3.end()); g.insert(g.end(), g4.begin(), g4.end()); putD(A + "guides", g); }
}
