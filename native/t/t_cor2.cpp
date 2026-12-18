// 비교 시험: 모서리 찾기 2차 - 색 마스크 후보, 물건 윤곽 네모, 변 붙이기, 종이 늘리기, 모서리 끝 따라가기, detectPaper 전체
#include "../eng/bd_corner.h"
#include "tu.h"
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
static void addQ(VD& o, const Quad& q) { for (auto& p : q) { o.push_back(p[0]); o.push_back(p[1]); } }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string A = std::to_string(a) + "_";
    VD F; for (auto& q : findPaper(rgb)) addQ(F, q); F.push_back(-7); putD(A + "mask", F);
    PMap pm = paperMap(rgb, 640, nullptr, true); std::vector<Line> hz, vt; lineCandidates(pm, hz, vt);
    ObjQ ob; VD O; if (objectQuad(rgb, pm.W, pm.H, pm.smOk ? &pm.sm0 : nullptr, ob)) { addQ(O, ob.q); O.push_back(ob.area); O.push_back(ob.fill); for (double s : ob.sides) O.push_back(s); } else O.push_back(-1); putD(A + "obj", O);
    Paper P = detectPaper(rgb); VD R = {(double)P.found, (double)P.uncertain, (double)P.object, (double)P.extended};
    if (P.found) { addQ(R, P.corners); Quad t = cornerTips(rgb, orderQuad(P.corners)); addQ(R, t); Quad s = snapObjectSides(rgb, orderQuad(P.corners)); addQ(R, s);
      Quad qs; for (int i = 0; i < 4; i++) qs[i] = {P.corners[i][0] * pm.sc, P.corners[i][1] * pm.sc}; qs = orderQuad(qs); ExtS e; if (!pm.smOk) pm.sm0.release(); if (extendSheet(rgb, pm, qs, hz, vt, e)) { R.push_back(e.s); addQ(R, e.q); R.push_back(e.t); R.push_back(e.score); } else R.push_back(-1);
      Quad in; const double cx = (qs[0][0] + qs[1][0] + qs[2][0] + qs[3][0]) / 4, cy = (qs[0][1] + qs[1][1] + qs[2][1] + qs[3][1]) / 4; for (int i = 0; i < 4; i++) in[i] = {cx + (qs[i][0] - cx) * 0.6, cy + (qs[i][1] - cy) * 0.6};   // 안쪽으로 줄인 네모: 늘리기 길을 타게
      { Quad hf = qs; hf[2] = {(qs[1][0] + qs[2][0]) / 2, (qs[1][1] + qs[2][1]) / 2}; hf[3] = {(qs[0][0] + qs[3][0]) / 2, (qs[0][1] + qs[3][1]) / 2}; ExtS e3; if (extendSheet(rgb, pm, hf, hz, vt, e3)) { R.push_back(e3.s); addQ(R, e3.q); R.push_back(e3.t); R.push_back(e3.score); } else R.push_back(-1);   // 위쪽 절반만: 아래 변을 늘리는 길
        Quad qo = orderQuad(P.corners), qt = qo; for (int i = 0; i < 4; i += 2) { const int j = (i + 1) % 4; qt[i] = {qo[i][0] + (qo[j][0] - qo[i][0]) * 0.06, qo[i][1] + (qo[j][1] - qo[i][1]) * 0.06}; } addQ(R, cornerTips(rgb, qt)); }   // 모서리 둘을 변 따라 안으로: 끝 따라가기 길
      ExtS e2; if (extendSheet(rgb, pm, in, hz, vt, e2)) { R.push_back(e2.s); addQ(R, e2.q); R.push_back(e2.t); R.push_back(e2.score); } else R.push_back(-1); }
    putD(A + "paper", R); }
}
