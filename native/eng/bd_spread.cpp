// 책의 모서리 묶음 (4단계 4c ③) - bandeut-scan.html 의 gutterEnds · findGutter · spreadQuad · gutPins · pageQuads · autoCorners(책 길) 를 1:1 로 (수의 차례 · 반올림까지 같게)
#include "bd_spread.h"
#include "bd_detect.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <cmath>
#include <functional>
namespace bd {
using namespace cv;
typedef std::array<double, 3> C3;
namespace {
struct LabIm { Mat lab; int W = 0, H = 0; const uchar* Lb = nullptr; double sc = 1, D = 0;
  LabIm(const Mat& rgb) { const int D0 = std::max(rgb.cols, rgb.rows); sc = jsMin(1, 800.0 / D0); Mat sm; resize(rgb, sm, Size(0, 0), sc, sc, INTER_AREA); cvtColor(sm, lab, COLOR_RGB2Lab); W = lab.cols; H = lab.rows; Lb = lab.data; D = std::max(W, H); }
  size_t idx(double x, double y) const { return 3 * ((size_t)jsRound(clampd(y, 0, H - 1)) * W + (size_t)jsRound(clampd(x, 0, W - 1))); }
  C3 at(double x, double y) const { const size_t i = idx(x, y); return {Lb[i] * 0.6, (double)Lb[i + 1], (double)Lb[i + 2]}; }
  double Lat(double x, double y) const { return Lb[idx(x, y)]; }
  bool inImg(const P2& p) const { return p[0] >= 1 && p[1] >= 1 && p[0] <= W - 2 && p[1] <= H - 2; } };
typedef std::function<bool(double, double)> PaperFn;
// 가운데 줄의 두 끝: 접힌 곳이 쪽의 위 · 아래 변과 만나는 곳. 줄을 따라(양옆으로 조금 비켜서) 종이가 끝나는 데까지
void gutterEnds(const LabIm& I, const PaperFn& isPaper, const P2& a, const P2& b, double D, P2 out[2]) {
  double L = jsHypot(b[0] - a[0], b[1] - a[1]); if (!L) L = 1; const P2 d = {(b[0] - a[0]) / L, (b[1] - a[1]) / L}, n = {-d[1], d[0]}; const double h = 0.003 * D;
  auto end = [&](const P2& p0, const P2& dir) { double sum = 0; int cnt = 0; const double offs[2] = {-0.012, 0.012};
    for (double off : offs) { const P2 o = {p0[0] + n[0] * off * D, p0[1] + n[1] * off * D}; bool has = false; double last = 0, gap = 0;
      for (double t = -0.15 * L; t < 0.1 * L; t += h) { const P2 p = {o[0] + dir[0] * t, o[1] + dir[1] * t}; if (!I.inImg(p)) break;
        if (isPaper(p[0], p[1])) { last = t; has = true; gap = 0; } else if (has && (gap += h) > 0.012 * D) break; }
      if (has) { sum = cnt ? sum + last : last; cnt++; } }
    const double t = cnt ? sum / cnt : 0; return P2{p0[0] + dir[0] * t, p0[1] + dir[1] * t}; };
  out[0] = end(a, P2{-d[0], -d[1]}); out[1] = end(b, d);
}
double med3(const std::vector<C3>& v, int k) { VD a; a.reserve(v.size()); for (auto& x : v) a.push_back(x[k]); return median(a); }
}
bool findGutter(const Mat& rgb, const Quad& q, P2 g[2]) {
  const LabIm I(rgb); const double sc = I.sc, D = I.D; Quad Q; for (int i = 0; i < 4; i++) Q[i] = {q[i][0] * sc, q[i][1] * sc};
  auto bil = [&](double u, double v) { const P2 &a = Q[0], &b = Q[1], &c = Q[2], &d = Q[3]; return P2{(1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])}; };
  auto prof = [&](bool alongU) { VD vals; for (int k = 0; k <= 150; k++) { double m2 = 0; for (int j = 0; j < 12; j++) { const double a = 0.15 + 0.7 * k / 150, b2 = 0.2 + 0.25 * j / 12; const P2 p = alongU ? bil(a, b2) : bil(b2, a); m2 += I.at(p[0], p[1])[0]; } vals.push_back(m2 / 12); }
    double d = 0; for (size_t k = 1; k < vals.size(); k++) d += std::fabs(vals[k] - vals[k - 1]); return d / vals.size(); };
  const double swingDown = prof(false), swingAcross = prof(true);
  if (swingAcross > 1.25 * swingDown) return false;   // 글줄이 세로로 달림: 사진이 누워 있음(돌린 뒤 다시 찾음)
  const double wq = (jsHypot(Q[1][0] - Q[0][0], Q[1][1] - Q[0][1]) + jsHypot(Q[2][0] - Q[3][0], Q[2][1] - Q[3][1])) / 2, hq = (jsHypot(Q[3][0] - Q[0][0], Q[3][1] - Q[0][1]) + jsHypot(Q[2][0] - Q[1][0], Q[2][1] - Q[1][1])) / 2;
  if (wq < 1.05 * hq) return false;                   // 넓지 않음: 한 쪽
  std::vector<C3> all; for (double u = 0.1; u <= 0.9; u += 0.04) for (double v = 0.15; v <= 0.86; v += 0.05) { const P2 p = bil(u, v); all.push_back(I.at(p[0], p[1])); }
  const double paper[3] = {med3(all, 0), med3(all, 1), med3(all, 2)};
  PaperFn isPaper = [&](double x, double y) { const C3 c = I.at(x, y); return std::fabs(c[1] - paper[1]) < 10 && std::fabs(c[2] - paper[2]) < 12 && c[0] > paper[0] - 30 && c[0] < paper[0] + 15; };
  std::vector<P2> cols; for (double u = 0.35; u <= 0.651; u += 0.005) { VD vs; for (double v = 0.1; v <= 0.9; v += 0.02) { const P2 p = bil(u, v); vs.push_back(I.at(p[0], p[1])[0]); } cols.push_back({u, median(vs)}); }
  VD cm; for (auto& c : cols) cm.push_back(c[1]); const double base = median(cm); P2 best = cols[0]; for (auto& c : cols) if (c[1] < best[1]) best = c;
  if (base - best[1] < 5) return false;               // 접힌 곳 그늘이 없음
  const P2 top = bil(best[0], 0), bot = bil(best[0], 1); P2 ge[2]; gutterEnds(I, isPaper, top, bot, D, ge); g[0] = {ge[0][0] / sc, ge[0][1] / sc}; g[1] = {ge[1][0] / sc, ge[1][1] / sc}; return true;
}
bool spreadQuad(const Mat& rgb, const Quad& q, Quad& out, SpreadLog& log) {
  log = SpreadLog(); const LabIm I(rgb); const double sc = I.sc, D = I.D;
  auto dist = [](const C3& a, const C3& b) { return jsHypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
  Quad Q; for (int i = 0; i < 4; i++) Q[i] = {q[i][0] * sc, q[i][1] * sc}; P2 cen; { double sx = 0, sy = 0; for (auto& p : Q) sx += p[0]; for (auto& p : Q) sy += p[1]; cen = {sx / 4, sy / 4}; }
  auto bil = [&](double u, double v) { const P2 &a = Q[0], &b = Q[1], &c = Q[2], &d = Q[3]; return P2{(1 - v) * ((1 - u) * a[0] + u * b[0]) + v * ((1 - u) * d[0] + u * c[0]), (1 - v) * ((1 - u) * a[1] + u * b[1]) + v * ((1 - u) * d[1] + u * c[1])}; };
  std::vector<C3> inS; for (double u = 0.15; u <= 0.86; u += 0.05) for (double v = 0.15; v <= 0.86; v += 0.05) { const P2 p = bil(u, v); inS.push_back(I.at(p[0], p[1])); }
  const C3 paper = {med3(inS, 0), med3(inS, 1), med3(inS, 2)}; VD ds; for (auto& x : inS) ds.push_back(dist(x, paper)); const double spread = percentile(ds, 60), tol = jsMax(16, 3 * spread);
  PaperFn isPaper = [&](double x, double y) { const C3 c = I.at(x, y); return dist(c, paper) < tol || (std::fabs(c[1] - paper[1]) < 8 && std::fabs(c[2] - paper[2]) < 10 && c[0] > paper[0] - 30 && c[0] < paper[0] + 12); };
  struct Sd { P2 a, b; double len; P2 d, n; };
  auto side = [&](int i) { Sd s; s.a = Q[i]; s.b = Q[(i + 1) % 4]; s.len = jsHypot(s.b[0] - s.a[0], s.b[1] - s.a[1]); if (!s.len) s.len = 1; s.d = {(s.b[0] - s.a[0]) / s.len, (s.b[1] - s.a[1]) / s.len};
    s.n = {-s.d[1], s.d[0]}; const P2 m = {(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2}; if ((cen[0] - m[0]) * s.n[0] + (cen[1] - m[1]) * s.n[1] > 0) s.n = {-s.n[0], -s.n[1]}; return s; };
  auto any3 = [&](const Sd& s, const P2& p) { for (int e = -1; e <= 1; e++) if (isPaper(p[0] + s.d[0] * e * 0.004 * D, p[1] + s.d[1] * e * 0.004 * D)) return true; return false; };
  double cont[4];
  for (int i = 0; i < 4; i++) { const Sd s = side(i); double n = 0, k = 0; const double os[3] = {0.04, 0.065, 0.09};
    for (double t = 0.2; t <= 0.81; t += 0.05) for (double o : os) { const P2 p = {s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D}; if (!I.inImg(p)) continue; k++; if (any3(s, p)) n++; }
    cont[i] = k ? n / k : 0; }
  int g = 0; for (int i = 1; i < 4; i++) if (cont[i] > cont[g]) g = i; int opp = (g + 2) % 4;
  if (cont[g] >= 0.6 && cont[opp] > 0.35) {
    auto far_ = [&](int i) { const Sd s = side(i); double n = 0, k = 0; const double os[4] = {0.15, 0.2, 0.24, 0.28};
      for (double t = 0.2; t <= 0.81; t += 0.1) for (double o : os) { const P2 p = {s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D}; if (!I.inImg(p)) continue; k++; if (any3(s, p)) n++; }
      return k >= 6 ? n / k : 0; };
    const double fg = far_(g), fo = far_(opp);
    if (fo >= 0.6 && fg < 0.3) { std::swap(g, opp); cont[opp] = 0; } else if (fg >= 0.6 && fo < 0.3) cont[opp] = 0;
  }
  if (cont[g] >= 0.6) { log.hasGut = true; log.gut[0] = g; log.gut[1] = (g + 1) % 4; }
  if (cont[g] < 0.6) {   // 짝 쪽이 색 있는 쪽: 한 가지 색 면이 이 쪽 폭만큼 이어짐
    struct Cd { int i; C3 cc; double share; }; std::vector<Cd> cand;
    for (int i = 0; i < 4; i++) { const Sd s = side(i); std::vector<C3> cs; const double os[5] = {0.03, 0.06, 0.09, 0.13, 0.17};
      for (double t = 0.2; t <= 0.81; t += 0.1) for (double o : os) { const P2 p = {s.a[0] + s.d[0] * t * s.len + s.n[0] * o * D, s.a[1] + s.d[1] * t * s.len + s.n[1] * o * D}; if (I.inImg(p)) cs.push_back(I.at(p[0], p[1])); }
      if (cs.size() < 20) continue; const C3 cc = {med3(cs, 0), med3(cs, 1), med3(cs, 2)}; double nn = 0; for (auto& x : cs) if (dist(x, cc) < 18) nn++; const double share = nn / cs.size();
      if (share >= 0.7 && dist(cc, paper) > jsMax(30, 1.5 * tol)) cand.push_back({i, cc, share}); }
    std::stable_sort(cand.begin(), cand.end(), [](const Cd& a, const Cd& b) { return b.share - a.share < 0; });
    if (cand.size()) {
      const Cd c0 = cand[0]; const Sd s = side(c0.i), so = side((c0.i + 2) % 4); const double h = 0.004 * D;
      const double w = std::fabs((so.a[0] + so.b[0]) / 2 * s.n[0] + (so.a[1] + so.b[1]) / 2 * s.n[1] - ((s.a[0] + s.b[0]) / 2 * s.n[0] + (s.a[1] + s.b[1]) / 2 * s.n[1]));
      struct En { double t, o; }; std::vector<En> ends;
      for (double t = 0.15; t <= 0.86; t += 0.05) { const P2 p0 = {s.a[0] + s.d[0] * t * s.len, s.a[1] + s.d[1] * t * s.len}; int run = 0; double e = -1;
        for (double o = 0.3 * w; o < 1.55 * w; o += h) { const P2 p = {p0[0] + s.n[0] * o, p0[1] + s.n[1] * o}; if (!I.inImg(p)) { if (o >= 0.85 * w) e = o; break; }
          if (dist(I.at(p[0], p[1]), c0.cc) > 25) { if (++run >= 3) { e = o - 2 * h; break; } } else run = 0; }
        if (e >= 0.65 * w && e <= 1.4 * w) ends.push_back({t, e}); }
      if (ends.size() >= 7) {
        VD os; for (auto& e : ends) os.push_back(e.o); std::stable_sort(os.begin(), os.end()); const double md = os[os.size() >> 1]; std::vector<En> good; for (auto& e : ends) if (std::fabs(e.o - md) < 0.05 * md) good.push_back(e);
        if (good.size() >= 0.5 * ends.size()) {
          std::vector<P2> pts; for (auto& e : good) pts.push_back({s.a[0] + s.d[0] * e.t * s.len + s.n[0] * e.o, s.a[1] + s.d[1] * e.t * s.len + s.n[1] * e.o});
          double mx = 0, my = 0; for (auto& p : pts) mx += p[0]; mx = mx / pts.size(); for (auto& p : pts) my += p[1]; my = my / pts.size(); double sxx = 0, sxy = 0, syy = 0; for (auto& p : pts) { sxx += jsPow(p[0] - mx, 2); sxy += (p[0] - mx) * (p[1] - my); syy += jsPow(p[1] - my, 2); }
          const double th = 0.5 * jsAtan2(2 * sxy, sxx - syy); P2 dd = {jsCos(th), jsSin(th)}; if (dd[0] * s.d[0] + dd[1] * s.d[1] < 0) dd = {-dd[0], -dd[1]};
          auto along = [&](const P2& p) { return (p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1]; }; auto onFar = [&](double tt) { const double k = (tt - along(P2{mx, my})) / (dd[0] * s.d[0] + dd[1] * s.d[1]); return P2{mx + dd[0] * k, my + dd[1] * k}; };
          const P2 fa = onFar(along(so.b)), fb = onFar(along(so.a));
          log.used = true; log.hasGutter = true; log.gutter[0] = {s.a[0] / sc, s.a[1] / sc}; log.gutter[1] = {s.b[0] / sc, s.b[1] / sc};
          out = orderQuad(Quad{P2{so.a[0] / sc, so.a[1] / sc}, P2{so.b[0] / sc, so.b[1] / sc}, P2{fa[0] / sc, fa[1] / sc}, P2{fb[0] / sc, fb[1] / sc}}); return true;
        }
      }
    }
  }
  if (cont[g] < 0.6 || cont[opp] > 0.35) return false;   // 어느 변 너머에도 종이가 없음
  const Sd s = side(g), so = side(opp);
  const double w = std::fabs((so.a[0] + so.b[0]) / 2 * s.n[0] + (so.a[1] + so.b[1]) / 2 * s.n[1] - ((s.a[0] + s.b[0]) / 2 * s.n[0] + (s.a[1] + s.b[1]) / 2 * s.n[1]));   // 이 쪽의 폭
  // 짝 쪽의 바깥 변: 이 쪽 폭의 0.65~1.4 배 밖에서, 밝은 종이에서 그 너머로 내려가는 가장 센 턱
  const double h = 0.004 * D; struct En { double t, o; }; std::vector<En> ends; double cut = 0;
  for (double t = 0.15; t <= 0.86; t += 0.05) {
    const P2 p0 = {s.a[0] + s.d[0] * t * s.len, s.a[1] + s.d[1] * t * s.len}; std::vector<P2> prof;
    for (double o = 0.5 * w; o < 1.55 * w; o += h) { const P2 p = {p0[0] + s.n[0] * o, p0[1] + s.n[1] * o}; if (!I.inImg(p)) break;
      double v = 0; for (int e = -2; e <= 2; e++) v = jsMax(v, I.Lat(p[0] + s.d[0] * e * h, p[1] + s.d[1] * e * h)); prof.push_back({o, v}); }
    if (prof.empty() || prof.back()[0] < 0.65 * w) { cut++; ends.push_back({t, -1}); continue; }
    const long k = (long)jsMax(2, jsRound(0.012 * D / h)); double best = 0, bo = -1;
    for (long i = k; i + k < (long)prof.size(); i++) { const double o = prof[i][0]; if (o < 0.65 * w || o > 1.4 * w) continue;
      double a1 = 0, b1 = 0; for (long j = 1; j <= k; j++) { a1 += prof[i - j][1]; b1 += prof[i + j][1]; } const double st = (a1 - b1) / k; if (st > best) { best = st; bo = o; } }
    const double last = prof.back()[0]; const bool border = last < 1.4 * w;
    ends.push_back({t, best >= 8 ? bo : border && last >= 0.85 * w ? last : -1});
  }
  if (cut >= 0.5 * ends.size()) return false;            // 짝 쪽이 사진 밖으로 잘림
  VD os; for (auto& e : ends) if (e.o > 0) os.push_back(e.o);
  double med = 0, nb = 0; for (double v : os) { double n = 0; for (double u : os) if (std::fabs(u - v) <= 0.05 * v) n++; if (n > nb || (n == nb && v < med)) { nb = n; med = v; } }
  std::vector<En> good; for (auto& e : ends) if (e.o > 0 && std::fabs(e.o - med) <= 0.06 * med) good.push_back(e);
  if (good.size() < 0.4 * ends.size()) return false;     // 짝 쪽의 변을 못 찾음
  std::vector<P2> pts; for (auto& e : good) pts.push_back({s.a[0] + s.d[0] * e.t * s.len + s.n[0] * e.o, s.a[1] + s.d[1] * e.t * s.len + s.n[1] * e.o});
  struct Ln { P2 m, d; };
  auto fit = [](const std::vector<P2>& P) { double mx = 0, my = 0; for (auto& p : P) mx += p[0]; mx = mx / P.size(); for (auto& p : P) my += p[1]; my = my / P.size(); double sxx = 0, sxy = 0, syy = 0;
    for (auto& p : P) { sxx += jsPow(p[0] - mx, 2); sxy += (p[0] - mx) * (p[1] - my); syy += jsPow(p[1] - my, 2); }
    const double th = 0.5 * jsAtan2(2 * sxy, sxx - syy); return Ln{P2{mx, my}, P2{jsCos(th), jsSin(th)}}; };
  Ln ln = fit(pts); auto res = [&](const P2& p) { return std::fabs((p[0] - ln.m[0]) * -ln.d[1] + (p[1] - ln.m[1]) * ln.d[0]); };
  { std::vector<P2> keep = pts; std::stable_sort(keep.begin(), keep.end(), [&](const P2& a, const P2& b) { return res(a) - res(b) < 0; }); const size_t nk = (size_t)jsMax(3, std::ceil(0.8 * pts.size())); if (keep.size() > nk) keep.resize(nk); ln = fit(keep); }
  if (ln.d[0] * s.d[0] + ln.d[1] * s.d[1] < 0) ln.d = {-ln.d[0], -ln.d[1]};
  // 그 두 모서리: 먼 변을 따라 가운데에서 양쪽으로, 조금 안쪽을 보며 종이가 끝나는 데까지
  const P2 inw = {-s.n[0], -s.n[1]};
  auto corner = [&](int dir, P2& lastO) { bool has = false; P2 last{}; double gap = 0;
    for (double o = 0; o < 1.2 * s.len; o += h) { const P2 p = {ln.m[0] + ln.d[0] * dir * o, ln.m[1] + ln.d[1] * dir * o}; if (!I.inImg(p)) { if (!has) { last = p; has = true; } break; }
      const P2 pi = {p[0] + inw[0] * 0.012 * D, p[1] + inw[1] * 0.012 * D};
      if (isPaper(pi[0], pi[1]) || isPaper(pi[0] + inw[0] * 0.01 * D, pi[1] + inw[1] * 0.01 * D)) { last = p; has = true; gap = 0; } else if ((gap += h) > 0.02 * D) break; }
    lastO = last; return has; };
  auto along = [&](const P2& p) { return (p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1]; };
  auto onFar = [&](double tt) { const double k = (tt - along(ln.m)) / (ln.d[0] * s.d[0] + ln.d[1] * s.d[1]); return P2{ln.m[0] + ln.d[0] * k, ln.m[1] + ln.d[1] * k}; };
  const P2 symA = onFar(along(so.b)), symB = onFar(along(so.a));
  P2 fa, fb; const bool ha = corner(-1, fa), hb = corner(1, fb); const double tolA = 0.1 * s.len;
  if (!ha || std::fabs(along(fa) - along(symA)) > tolA) fa = symA;
  if (!hb || std::fabs(along(fb) - along(symB)) > tolA) fb = symB;
  if (!I.inImg(fa) && !I.inImg(fb)) return false;        // 먼 모서리가 사진 밖
  const double len2 = jsHypot(fb[0] - fa[0], fb[1] - fa[1]);
  if (len2 < 0.75 * s.len || len2 > 1.35 * s.len) return false;
  out = orderQuad(Quad{P2{so.a[0] / sc, so.a[1] / sc}, P2{so.b[0] / sc, so.b[1] / sc}, P2{fa[0] / sc, fa[1] / sc}, P2{fb[0] / sc, fb[1] / sc}});
  P2 ge[2]; gutterEnds(I, isPaper, s.a, s.b, D, ge); log.hasGutter = true; log.gutter[0] = {ge[0][0] / sc, ge[0][1] / sc}; log.gutter[1] = {ge[1][0] / sc, ge[1][1] / sc}; log.used = true; return true;
}
bool gutOk(const Quad& q, const P2 g[2]) {   // 가운데 줄의 두 끝이 위 · 아래 변(0 · 2번 변)의 15~85 % 자리에 놓이는지
  int n = 0; for (int gi = 0; gi < 2; gi++) { const double x = g[gi][0], y = g[gi][1]; bool hb = false; double bd = 0, bs = 0; int bside = 0;
    for (int i = 0; i < 4; i++) { const P2 &a = q[i], &b = q[(i + 1) % 4]; double L2 = jsPow(b[0] - a[0], 2) + jsPow(b[1] - a[1], 2); if (!L2) L2 = 1; const double t = clampd(((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / L2, 0, 1);
      const double d = jsHypot(a[0] + t * (b[0] - a[0]) - x, a[1] + t * (b[1] - a[1]) - y); if (!hb || d < bd) { hb = true; bd = d; bside = i; bs = t; } }
    if (bside % 2 == 0 && bs > 0.15 && bs < 0.85) n++; }
  return n == 2;
}
std::vector<Quad> pageQuads(const Quad& oq, const P2* g) {
  if (!g) return {oq};
  auto cross = [](const P2& a, const P2& b, const P2& c, const P2& d2, P2& o) { const double den = (b[0] - a[0]) * (d2[1] - c[1]) - (b[1] - a[1]) * (d2[0] - c[0]); if (std::fabs(den) < 1e-9) return false; const double t2 = ((c[0] - a[0]) * (d2[1] - c[1]) - (c[1] - a[1]) * (d2[0] - c[0])) / den; o = {a[0] + t2 * (b[0] - a[0]), a[1] + t2 * (b[1] - a[1])}; return true; };
  P2 gt, gb; if (!cross(oq[0], oq[1], g[0], g[1], gt)) gt = g[0]; if (!cross(oq[3], oq[2], g[0], g[1], gb)) gb = g[1];
  return {Quad{oq[0], gt, gb, oq[3]}, Quad{gt, oq[1], oq[2], gb}};
}
BookCorners bookCorners(const Mat& rgb) {   // (웹은 단계마다 실패를 따로 삼키지만, 여기서는 어느 단계든 실패하면 밖으로 던짐 - 부른 쪽이 웹 엔진에 맡김)
  BookCorners R; const int W = rgb.cols, H = rgb.rows; Paper P = detectPaper(rgb, true); if (!P.found) return R; R.found = true; R.uncertain = P.uncertain;
  Quad q = P.corners; SpreadLog log; std::vector<int> gut; bool hasGut = false;
  { const Quad q0 = orderQuad(q); Quad sq; if (spreadQuad(rgb, q0, sq, log)) q = sq; else if (log.hasGut) { q = q0; gut = {log.gut[0], log.gut[1]}; hasGut = true; } }
  q = cornerTips(rgb, orderQuad(q), hasGut ? &gut : nullptr);
  P2 g[2]; bool hg = false; if (log.used) { hg = log.hasGutter; g[0] = log.gutter[0]; g[1] = log.gutter[1]; } else hg = findGutter(rgb, orderQuad(q), g);
  for (int i = 0; i < 4; i++) R.corners[i] = {clampd(q[i][0], 0, W - 1), clampd(q[i][1], 0, H - 1)};
  if (hg) { R.hasGutter = true; for (int i = 0; i < 2; i++) R.gutter[i] = {clampd(g[i][0], 0, W - 1), clampd(g[i][1], 0, H - 1)}; }
  return R;
}
}
