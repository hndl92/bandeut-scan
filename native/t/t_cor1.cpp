// 비교 시험: 모서리 찾기 1차 - 종이다움 지도, 선 후보, 네모 후보(선 짝·밝은 덩어리)와 점수, 옆 띠 고르기, 선명한 지도에서 다듬기
#include "../eng/bd_corner.h"
#include "../eng/bd_util.h"
#include "tu.h"
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string A = std::to_string(a) + "_";
    PMap pm = paperMap(rgb, 640, nullptr, true); put(A + "P", pm.P.data(), pm.P.size()); put(A + "gx", pm.gx.data(), pm.gx.size() * 4, true); put(A + "gy", pm.gy.data(), pm.gy.size() * 4, true); put(A + "AA", pm.AA.data(), pm.AA.size()); put(A + "BB", pm.BB.data(), pm.BB.size());
    std::vector<Line> hz, vt; lineCandidates(pm, hz, vt); VD L = {(double)pm.W, (double)pm.H, pm.sc, (double)pm.smOk, (double)hz.size(), (double)vt.size()}; for (auto* v : {&hz, &vt}) for (auto& l : *v) { L.push_back(l.nx); L.push_back(l.ny); L.push_back(l.rho); L.push_back(l.border ? -1 : l.step); } putD(A + "lines", L);
    std::vector<Cand> cands = paperCands(pm, hz, vt); std::stable_sort(cands.begin(), cands.end(), [](const Cand& x, const Cand& y) { return x.r.score > y.r.score; });
    VD C = {(double)cands.size()}; for (auto& c : cands) { for (auto& p : c.q) { C.push_back(p[0]); C.push_back(p[1]); } C.push_back(c.r.score); C.push_back(c.r.area); C.push_back(c.r.med); C.push_back(c.r.unif); for (double s : c.r.sides) C.push_back(s); C.push_back(c.blob); } putD(A + "cands", C);
    VD R = {cands.size() > 1 ? (double)stripSide(pm, cands) : -2.0};
    if (!cands.empty()) { const Cand& best = cands[0]; const double L2 = 1400, sc2 = jsMin(1, L2 / std::max(rgb.rows, rgb.cols)), f0 = sc2 / pm.sc; const int W2 = (int)jsRound(rgb.cols * sc2), H2 = (int)jsRound(rgb.rows * sc2);
      Quad q0; for (int i = 0; i < 4; i++) q0[i] = {clampd(best.q[i][0] * f0, 0, W2 - 1), clampd(best.q[i][1] * f0, 0, H2 - 1)};
      PMap pm2 = paperMap(rgb, L2, &q0); const double f = pm2.sc / pm.sc; Quad q; for (int i = 0; i < 4; i++) q[i] = {clampd(best.q[i][0] * f, 0, pm2.W - 1), clampd(best.q[i][1] * f, 0, pm2.H - 1)};
      q = refineOnMap(pm2, q); for (auto& p : q) { R.push_back(p[0] / pm2.sc); R.push_back(p[1] / pm2.sc); } }
    putD(A + "ref", R); }
}
