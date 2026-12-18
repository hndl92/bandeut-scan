// 비교 시험: 종이 면 계산 (줄 휨 재기, 틀 바로잡기, 면 고르기, 매끈한 면·자유 면, 세부 굴곡, 기울기)
#include "../eng/bd_shape.h"
#include "../eng/bd_js.h"
#include "tu.h"
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
static void putF(const std::string& n, const VF& v) { put(n, v.data(), v.size() * 4, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); const int W = rgb.cols, H = rgb.rows; Det d = detect(rgb); std::string A = std::to_string(a) + "_"; const double xh = d.xh;
    Row r = stageRow(d); putD(A + "row", {(double)r.h.has, r.h.n, r.h.med, r.h.max, (double)r.v.has, r.v.n, r.v.med, r.v.max, (double)r.t.has, r.t.n, r.t.med, r.t.max, worstOf(r), (double)longLines(d, W).size()});
    M3 F; VD fr; if (refineFrame(d, W, H, F)) fr.assign(F.begin(), F.end()); else fr.push_back(-1); putD(A + "frame", fr);
    { M3 i3 = inv3(M3{1.01, 0.02, 3, -0.015, 0.98, -4, 1e-5, -2e-5, 1}), m = mul3(i3, M3{0, 1, 0, -1, 0, H - 1.0, 0, 0, 1}); VD q(i3.begin(), i3.end()); q.insert(q.end(), m.begin(), m.end());
      const double cs[4][2] = {{W * 0.11, H * 0.08}, {W * 0.93, H * 0.12}, {W * 0.97, H * 0.9}, {W * 0.05, H * 0.95}}; double ma = -1; if (!metricAspect(cs, W, H, NAN, ma)) ma = -1; q.push_back(ma); double mb = -1; if (!metricAspect(cs, W, H, 52, mb)) mb = -1; q.push_back(mb);
      VD gs; const uchar* D = rgb.data; for (size_t i = 0; i < (size_t)W * H; i += 13) gs.push_back(0.299 * D[3 * i] + 0.587 * D[3 * i + 1] + 0.114 * D[3 * i + 2]); q.push_back(percentile256(gs, 60)); q.push_back(percentile256(gs, 95)); q.push_back(percentile256(gs, 50)); putD(A + "misc", q); }
    std::vector<Curve> gh = d.rulesH; gh.insert(gh.end(), d.tlines.begin(), d.tlines.end());
    Stiff st = surfaceStiffness(gh, xh, W, H); putD(A + "stiff", {(double)st.mode, std::isfinite(st.flat) ? jsToFixed(st.flat, 2) : -1, std::isfinite(st.smooth) ? jsToFixed(st.smooth, 2) : -1, std::isfinite(st.free_) ? jsToFixed(st.free_, 2) : -1});
    for (int hor = 1; hor >= 0; hor--) { const std::vector<Curve>& g = hor ? gh : d.rulesV; std::string K = A + (hor ? "h_" : "v_");
      PolyM pm; if (fitPoly(g, hor, xh, W, H, 0.5, pm)) { putD(K + "poly", {pm.coef[0], pm.coef[1], pm.coef[2], pm.coef[3], pm.coef[4], pm.coef[5], pm.xmin, pm.xmax, pm.ymin, pm.ymax}); putF(K + "pf", polyField(pm, W, H)); } else putD(K + "poly", {-1});
      VF fs; if (fitSurface(g, hor, xh, W, H, 0.5, &fs, nullptr)) putF(K + "fs", fs); else putD(K + "fs", {-1});
      std::vector<Curve> lg = g; if (hor) { lg = d.rulesH; auto ft = finishText(d.tlines); lg.insert(lg.end(), ft.begin(), ft.end()); lg.insert(lg.end(), d.rowlines.begin(), d.rowlines.end()); }
      VF lf; if (localField(lg, hor, xh, W, H, lf)) putF(K + "lf", lf); else putD(K + "lf", {-1}); }
    Slant s; VD sl; if (flatSlant(d, W, H, s)) sl = {s.a, s.av}; else sl = {-9}; putD(A + "slant", sl); }
}
