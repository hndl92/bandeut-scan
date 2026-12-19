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
// ---- (4c 뒤 손보기) bandeut-scan.html 의 boxW · sideClamp2 · sideClampAll · blocks2dNow(쪽 번호 맞추기 · 테두리 다시 잡기 · 쪽마다 다시 찾을지) · bookOutline 을 1:1 로
namespace {
double boxW(const Quad& q) { return (jsHypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + jsHypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2; }
double sdOf(const P2& A, const P2& B, const P2& inside, const P2& p) { double L = jsHypot(B[0] - A[0], B[1] - A[1]); if (!L) L = 1; double nx = (B[1] - A[1]) / L, ny = -(B[0] - A[0]) / L; if ((inside[0] - A[0]) * nx + (inside[1] - A[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - A[0]) * nx + (p[1] - A[1]) * ny; }
P2 cenOf(const Quad& q) { double sx = 0, sy = 0; for (auto& p : q) sx += p[0]; for (auto& p : q) sy += p[1]; return {sx / 4, sy / 4}; }
std::string whyOf(const FbOut& f) { const size_t a = f.json.rfind("\"why\":\""); if (a == std::string::npos) return ""; const size_t b = f.json.find('"', a + 7); return b == std::string::npos ? "" : f.json.substr(a + 7, b - a - 7); }   // 찾은 것에 적힌 까닭(글 쪽에는 없음)
struct Blk { const FbOut* f = nullptr; int fi = -1; Quad q{}, page{}; bool text = false, hasQ = false, inv = false, clamp = false; int pno = 0; FbInfo pinfo; bool hasAlt = false; Quad altQ{}; int altPno = 0; FbInfo altInfo; std::string kind, why, why2, clampS;
  int bow = 0, keep = 0; bool extT = false, extB = false, mir = false, bare = false;   // bow: 0 찾은 것 · 1 예비 번호의 것 · 2 없음 / keep: 0 찾은 것 · 1 없음 · 2 예비 번호의 것
  void take(const FbOut* o, int idx, const Quad& pg) { f = o; fi = idx; page = pg; q = o->q; kind = o->hasQ ? o->kind : "blank"; hasQ = o->hasQ; text = o->hasQ && o->kind == "text"; inv = text && o->inv; clamp = false; pno = o->pno; pinfo = o->pinfo; hasAlt = o->hasAlt; altQ = o->altQ; altPno = o->altPno; altInfo = o->altInfo;
    why = whyOf(*o); why2.clear(); clampS.clear(); bow = keep = 0; extT = extB = mir = bare = false; }
  void add(const char* w) { why = (why.size() ? why + " / " : std::string()) + w; } };   // (웹 blk())
// 옆선 당기기: 옆선이 글줄 끝보다 바깥(그림자 · 빈 곳)에 서 있으면, 그 모서리 쪽 절반의 긴 줄 끝들 가운데 가장 바깥에서 글자 높이만큼만 띄운 자리까지 윗변(아랫변)을 따라 당김
bool sideClamp2(Blk& b) {
  if (!b.text || b.inv) return false; const FbOut& F = *b.f; const double xh = F.lxh; if (!(xh > 0)) return false; Quad& q = b.q; const double pad = 1.0 * xh, W0 = boxW(q); const P2 cen = cenOf(q);
  typedef std::array<P2, 2> E2; auto len = [](const E2& e) { return jsHypot(e[1][0] - e[0][0], e[1][1] - e[0][1]); };
  std::vector<E2> ends; for (auto& e : F.tlE) if (len(e) > 0.6 * W0) ends.push_back(e); for (auto& e : F.rhE) if (len(e) > 0.3 * W0) ends.push_back(e);
  if (ends.size() < 3) return false; double tH = sdOf(q[0], q[1], cen, q[3]); if (!tH || tH != tH) tH = 1; bool any = false;
  const int sides[2][4] = {{3, 0, 3, 0}, {1, 1, 2, 1}};   // side, top, bot, key(0 = 왼 끝 L, 1 = 오른 끝 R)
  for (auto& sdn : sides) { const int side = sdn[0], key = sdn[3]; const int ks[2][3] = {{sdn[1], side == 3 ? 1 : 0, 1}, {sdn[2], side == 3 ? 2 : 3, 0}};
    for (auto& kk : ks) { const int k = kk[0], other = kk[1]; const bool upper = kk[2] == 1; auto half = [&](const P2& p) { const double f = sdOf(q[0], q[1], cen, p) / tH; return upper ? f < 0.5 : f > 0.5; };
      std::vector<P2> near; for (auto& e : ends) if (half(e[key])) near.push_back(e[key]); if (near.size() < 3) continue;
      const P2 A = q[side == 3 ? 0 : 1], B = q[side == 3 ? 3 : 2]; double d = INFINITY; for (auto& p : near) d = jsMin(d, sdOf(A, B, cen, p));
      std::vector<P2> allE; for (auto& e : F.tlE) if (half(e[key])) allE.push_back(e[key]); for (auto& e : F.rhE) if (half(e[key])) allE.push_back(e[key]);
      for (auto& pr : F.ix) { const P2& p = pr[side == 3 ? 0 : 1]; const double f = sdOf(q[0], q[1], cen, p) / tH; if (f > 0.02 && f < 0.98 && (upper ? f < 0.5 : f > 0.5) && sdOf(A, B, cen, p) > -0.5 * xh) allE.push_back(p); }
      double dAll = d; if (allE.size()) { dAll = INFINITY; for (auto& p : allE) dAll = jsMin(dAll, sdOf(A, B, cen, p)); }
      const double mv = jsMin(d - pad, dAll - 0.3 * xh); if (!(mv > 0.4 * xh)) continue;
      const P2 o = q[other]; double L = jsHypot(o[0] - q[k][0], o[1] - q[k][1]); if (!L) L = 1; if (mv > 0.1 * L) continue;
      const double ux = (o[0] - q[k][0]) / L, uy = (o[1] - q[k][1]) / L; double per = sdOf(A, B, cen, P2{q[k][0] + ux, q[k][1] + uy}) - sdOf(A, B, cen, q[k]); if (!per || per != per) per = 1; const double t = mv / per;
      q[k] = {q[k][0] + ux * t, q[k][1] + uy * t}; any = true; if (b.clampS.size()) b.clampS += ' '; b.clampS += key ? 'R' : 'L'; b.clampS += upper ? 't' : 'b'; b.clampS += std::to_string((long)jsRound(mv)); } }
  if (any) { b.clamp = true; b.keep = 1; } return any;
}
bool pnoAlike(const FbInfo& a, const FbInfo& b) { return !a.has || !b.has || (std::fabs(a.xc - 0.5) < 0.15 && std::fabs(b.xc - 0.5) < 0.15) || (std::fabs(a.xc + b.xc - 1) < 0.25 && std::fabs(a.xc - 0.5) >= 0.1); }
int sgn(int v) { return v > 0 ? 1 : v < 0 ? -1 : 0; }
}
bool bookOutline(const Mat& img, const Quad& oq, const std::vector<const FbOut*>& blocks, const std::vector<Quad>& qs, Quad& q2out) {
  struct TB { const FbOut* b; Quad q; P2 c; C3 p; double tol, tc; size_t idx; }; std::vector<size_t> tbi; for (size_t i = 0; i < blocks.size(); i++) if (blocks[i] && blocks[i]->hasQ && blocks[i]->kind == "text" && !blocks[i]->inv) tbi.push_back(i); if (tbi.empty()) return false;
  auto isTextQ = [&](size_t i) { return blocks[i] && blocks[i]->hasQ && blocks[i]->kind == "text"; }; const long ownL = isTextQ(0) ? 0 : -1, ownR = isTextQ(blocks.size() - 1) ? (long)blocks.size() - 1 : -1;   // 바깥 옆 변은 그쪽 쪽의 글 상자가 있을 때만
  const int D0 = std::max(img.cols, img.rows); const double sc = jsMin(1, 1000.0 / D0); Mat sm, bl, lab; resize(img, sm, Size(0, 0), sc, sc, INTER_AREA); GaussianBlur(sm, bl, Size(5, 5), 0); cvtColor(bl, lab, COLOR_RGB2Lab);
  const int W = lab.cols, H = lab.rows; const uchar* Lb = lab.data; const double D = std::max(W, H);
  auto at = [&](double x, double y) { const size_t i = 3 * ((size_t)jsRound(clampd(y, 0, H - 1)) * W + (size_t)jsRound(clampd(x, 0, W - 1))); return C3{Lb[i] * 0.6, (double)Lb[i + 1], (double)Lb[i + 2]}; };
  auto dist = [](const C3& a, const C3& b) { return jsHypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }; auto Q = [&](const Quad& q) { Quad o; for (int i = 0; i < 4; i++) o[i] = {q[i][0] * sc, q[i][1] * sc}; return o; };
  const double mOff = jsMax(4, jsRound(0.006 * D));
  std::vector<TB> B; for (size_t i : tbi) { TB t; t.b = blocks[i]; t.idx = i; t.q = Q(qs[i]); t.c = cenOf(t.q); const Quad& q = t.q; std::vector<C3> S;   // 쪽마다 종이 색: 글 상자 안의 밝은 쪽 40 %
    for (double u = 0.06; u < 0.96; u += 0.06) for (double v = 0.04; v < 0.98; v += 0.025) S.push_back(at((q[0][0] * (1 - u) + q[1][0] * u) * (1 - v) + (q[3][0] * (1 - u) + q[2][0] * u) * v, (q[0][1] * (1 - u) + q[1][1] * u) * (1 - v) + (q[3][1] * (1 - u) + q[2][1] * u) * v));
    VD Ls; for (auto& s2 : S) Ls.push_back(s2[0]); std::stable_sort(Ls.begin(), Ls.end()); const double cut = Ls[(size_t)std::floor(0.6 * Ls.size())]; std::vector<C3> br; for (auto& s2 : S) if (s2[0] >= cut) br.push_back(s2);
    t.p = {med3(br, 0), med3(br, 1), med3(br, 2)}; VD d1, d2; for (auto& s2 : br) { d1.push_back(dist(s2, t.p)); d2.push_back(jsHypot(s2[1] - t.p[1], s2[2] - t.p[2])); } t.tol = jsMax(9, 2.5 * percentile(d1, 80)); t.tc = jsMax(4, 2.5 * percentile(d2, 80)); B.push_back(t); }
  struct Wk { bool ok = false; P2 p{}; bool edge = false; };
  auto walk = [&](const TB& b, const P2& p0, const P2& n) { Wk R; bool has0 = false; double o0 = 0; const double lim = 0.12 * jsHypot(b.q[2][0] - b.q[0][0], b.q[2][1] - b.q[0][1]), xS = jsMax(4, (b.b->lxh ? b.b->lxh : 0.012 * D / sc) * sc); const C3 P0 = b.p;
    auto oob = [&](double x, double y) { return x < 1 || y < 1 || x > W - 2 || y > H - 2; }; auto atO = [&](double o) { return at(p0[0] + n[0] * o, p0[1] + n[1] * o); };
    for (double o = 0; o <= 1.5 * xS; o++) { const double x = p0[0] + n[0] * o, y = p0[1] + n[1] * o; if (oob(x, y)) break; if (dist(at(x, y), P0) < b.tol) { o0 = o; has0 = true; break; } }
    if (!has0) for (double o = 0; o >= -lim; o--) if (dist(atO(o), P0) < 2 * b.tol) { o0 = o; has0 = true; break; }
    if (!has0) return R;
    { double bo = o0, bd = dist(atO(o0), P0); for (double o = o0 + 1; o <= o0 + xS; o++) { const double dd = dist(atO(o), P0); if (dd < bd) { bd = dd; bo = o; } } o0 = bo; }
    auto onRow = [&](double x, double y) { for (auto& r : b.b->ar) for (size_t i = 0; i + 1 < r.size(); i++) { const double ax = r[i][0] * sc, ay = r[i][1] * sc, bx = r[i + 1][0] * sc, by = r[i + 1][1] * sc; double L2 = jsPow(bx - ax, 2) + jsPow(by - ay, 2); if (!L2) L2 = 1; const double t = clampd(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2, 0, 1); if (jsHypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) < 1.3 * xS) return true; } return false; };
    C3 ref = atO(o0); double last = o0, off = 0; bool edge = false; int jumps = 0;
    for (double o = o0 + 1;; o++) { const double x = p0[0] + n[0] * o, y = p0[1] + n[1] * o; if (oob(x, y)) { edge = true; last = o; break; }
      const C3 c = at(x, y); if (dist(c, ref) < b.tol) { last = o; off = 0; for (int k = 0; k < 3; k++) ref[k] = 0.92 * ref[k] + 0.08 * c[k]; }
      else if (++off >= mOff) { if (jumps >= 3 || !onRow(x, y)) break; const double need = jsMax(3, jsRound(0.5 * xS)); double run = 0, at0 = -1;   // (본문 밖 줄 - 머리말 따위 - 위에서 멈췄으면 그 줄을 건너 종이가 다시 나오는지 봄)
        for (double o2 = o + 1; o2 <= last + 3 * xS + need; o2++) { const double x2 = p0[0] + n[0] * o2, y2 = p0[1] + n[1] * o2; if (oob(x2, y2)) break; if (dist(at(x2, y2), P0) < b.tol) { if (++run >= need) { at0 = o2 - run + 1; break; } } else run = 0; }
        if (at0 < 0) break; jumps++; o = at0 - 1; off = 0; ref = P0; } }
    R.ok = true; R.p = {p0[0] + n[0] * last, p0[1] + n[1] * last}; R.edge = edge; return R; };
  // 변마다: 그 변을 가진 글 상자(위 · 아래 = 모든 쪽, 왼쪽 = 맨 왼쪽 쪽, 오른쪽 = 맨 오른쪽 쪽)의 그 변에서 14곳씩 → 직선
  const int E[4][2] = {{0, 1}, {1, 2}, {3, 2}, {0, 3}}; struct Ln { bool has = false, hor = false; double a = 0, b = 0; }; Ln lines[4]; bool anyLine = false;
  for (int s = 0; s < 4; s++) { std::vector<Wk> pts;
    for (auto& b : B) { if (s == 3 && (long)b.idx != ownL) continue; if (s == 1 && (long)b.idx != ownR) continue; const P2 a = b.q[E[s][0]], e = b.q[E[s][1]]; double L = jsHypot(e[0] - a[0], e[1] - a[1]); if (!L) L = 1; P2 n = {-(e[1] - a[1]) / L, (e[0] - a[0]) / L};
      const P2 m = {(a[0] + e[0]) / 2, (a[1] + e[1]) / 2}; if ((m[0] - b.c[0]) * n[0] + (m[1] - b.c[1]) * n[1] < 0) n = {-n[0], -n[1]};
      for (int k = 0; k < 14; k++) { const double t = 0.06 + 0.88 * k / 13; const Wk r = walk(b, P2{a[0] + (e[0] - a[0]) * t, a[1] + (e[1] - a[1]) * t}, n); if (r.ok) pts.push_back(r); } }
    const bool hor = s % 2 == 0; std::vector<P2> U; size_t nEdge = 0; for (auto& r : pts) { if (r.edge) nEdge++; else U.push_back(hor ? P2{r.p[0], r.p[1]} : P2{r.p[1], r.p[0]}); } const double tol = 0.006 * D, out = (s == 0 || s == 3) ? -1 : 1;
    if (pts.size() >= 6 && nEdge > 0.5 * pts.size()) { lines[s].has = true; lines[s].hor = hor; lines[s].a = out < 0 ? 0 : (hor ? H - 1 : W - 1); lines[s].b = 0; anyLine = true; continue; }   // 종이가 사진 밖까지
    bool hb = false; std::vector<P2> best;
    for (size_t i = 0; i < U.size(); i++) for (size_t j = i + 1; j < U.size(); j++) { const double du = U[j][0] - U[i][0]; if (std::fabs(du) < 0.08 * D) continue; const double bb = (U[j][1] - U[i][1]) / du; if (std::fabs(bb) > 0.35) continue; const double aa = U[i][1] - bb * U[i][0];
      std::vector<P2> inl; for (auto& u : U) if (std::fabs(u[1] - aa - bb * u[0]) < tol) inl.push_back(u); if (!hb || inl.size() > best.size()) { hb = true; best = inl; } }
    if (!hb || best.size() < jsMax(5, 0.45 * U.size())) continue;
    const double n = best.size(); double mu = 0, mv = 0; for (auto& u : best) mu += u[0]; mu = mu / n; for (auto& u : best) mv += u[1]; mv = mv / n; double suv = 0, suu = 0; for (auto& u : best) { suv += (u[0] - mu) * (u[1] - mv); suu += jsPow(u[0] - mu, 2); }
    const double bb = suu ? suv / suu : 0; VD res; for (auto& u : best) res.push_back(out * (u[1] - mv - bb * (u[0] - mu))); std::stable_sort(res.begin(), res.end()); const double sh = jsMax(0, res[(size_t)jsMin(n - 1, std::floor(0.9 * n))]);
    lines[s].has = true; lines[s].hor = hor; lines[s].a = mv - bb * mu + out * sh; lines[s].b = bb; anyLine = true; }
  if (!anyLine) return false;
  const Quad q0 = Q(oq); for (int s = 0; s < 4; s++) if (!lines[s].has) { const P2 a = q0[E[s][0]], e = q0[E[s][1]]; const bool hor = s % 2 == 0; lines[s].hor = hor;   // 못 잡은 변은 처음 테두리의 그 변 그대로
    if (hor) { const double dx = e[0] - a[0], bb = (e[1] - a[1]) / (dx ? dx : 1e-9); lines[s].a = a[1] - bb * a[0]; lines[s].b = bb; } else { const double dy = e[1] - a[1], bb = (e[0] - a[0]) / (dy ? dy : 1e-9); lines[s].a = a[0] - bb * a[1]; lines[s].b = bb; } }
  auto meet = [](const Ln& h, const Ln& v) { const double y = (h.a + h.b * v.a) / (1 - h.b * v.b); return P2{v.a + v.b * y, y}; };
  const P2 m4[4] = {meet(lines[0], lines[3]), meet(lines[0], lines[1]), meet(lines[2], lines[1]), meet(lines[2], lines[3])}; Quad q2; for (int i = 0; i < 4; i++) q2[i] = {clampd(m4[i][0], 0, W - 1) / sc, clampd(m4[i][1], 0, H - 1) / sc};
  auto area = [](const Quad& q) { double a = 0; for (int i = 0; i < 4; i++) { const P2 &p = q[i], &r = q[(i + 1) % 4]; a = a + p[0] * r[1] - r[0] * p[1]; } return std::fabs(a) / 2; };
  auto inQ = [](const Quad& q, const P2& p) { double sg = 0; for (int i = 0; i < 4; i++) { const P2 &a = q[i], &e = q[(i + 1) % 4]; const double c = (e[0] - a[0]) * (p[1] - a[1]) - (e[1] - a[1]) * (p[0] - a[0]); if (std::fabs(c) < 1e-6) continue; const double sc2 = c > 0 ? 1 : -1; if (sg && sc2 != sg) return false; sg = sc2; } return true; };
  const double ar = area(q2) / jsMax(1, area(oq)); if (!(ar > 0.45 && ar < 2.2)) return false; for (size_t i : tbi) if (!inQ(q2, cenOf(qs[i]))) return false;   // 믿을 만한가: 글 상자의 가운데가 모두 안에 있고, 넓이가 처음의 0.45~2.2배
  q2out = q2; return true;
}
namespace {
typedef std::function<P2(const P2&)> HFn;
HFn homog(const P2 s[4], const P2 d[4]) {   // 네 점 → 네 점 사영(웹과 같은 차례의 가우스 소거)
  double A[8][8], bb[8]; for (int i = 0; i < 4; i++) { const double x = s[i][0], y = s[i][1], u = d[i][0], v = d[i][1]; const double r0[8] = {x, y, 1, 0, 0, 0, -u * x, -u * y}, r1[8] = {0, 0, 0, x, y, 1, -v * x, -v * y}; for (int k = 0; k < 8; k++) { A[2 * i][k] = r0[k]; A[2 * i + 1][k] = r1[k]; } bb[2 * i] = u; bb[2 * i + 1] = v; }
  for (int c = 0; c < 8; c++) { int p = c; for (int r = c + 1; r < 8; r++) if (std::fabs(A[r][c]) > std::fabs(A[p][c])) p = r; if (p != c) { for (int k = 0; k < 8; k++) std::swap(A[c][k], A[p][k]); std::swap(bb[c], bb[p]); }
    for (int r = 0; r < 8; r++) { if (r == c) continue; const double f = A[r][c] / A[c][c]; for (int k = c; k < 8; k++) A[r][k] -= f * A[c][k]; bb[r] -= f * bb[c]; } }
  std::array<double, 8> h; for (int i = 0; i < 8; i++) h[i] = bb[i] / A[i][i]; return [h](const P2& q) { const double w = h[6] * q[0] + h[7] * q[1] + 1; return P2{(h[0] * q[0] + h[1] * q[1] + h[2]) / w, (h[3] * q[0] + h[4] * q[1] + h[5]) / w}; };
}
// (웹 blocks2dNow 의 끝부분) 글 상자를 다 찾은 뒤의 마무리: ㉮ 두 쪽 높이 맞추기 ㉯ 글이 거의 없는 쪽은 짝 쪽 상자를 거울처럼 ㉰ 색 있는 쪽은 쪽 전체 ㉱ 한 쪽뿐이고 표시만 있으면 쪽 전체 + 사용자가 고른 "쪽 전체"
void tailFix(std::vector<Blk>& bl, bool wholePage) {
  const P2 U4[4] = {P2{0, 0}, P2{1, 0}, P2{1, 1}, P2{0, 1}}; auto cl01 = [](double v) { return jsMin(1, jsMax(0, v)); };
  if (bl.size() == 2 && !wholePage) { Blk &x0 = bl[0], &x1 = bl[1];
    if (x0.text && x1.text && !x0.inv && !x1.inv) {   // ㉮ 한 쪽의 윗변(아랫변)을 옆 쪽까지 늘린 선과 옆 쪽 윗변(아랫변)의 거리가 그 쪽 글 높이의 1.5~30 % 이고 한 줄(글자 높이 2.5배)보다 크면, 모자란 쪽의 변을 그 선까지 옆 변을 따라 늘림
      auto mid = [](const P2& a, const P2& b) { return P2{(a[0] + b[0]) / 2, (a[1] + b[1]) / 2}; }; auto hOf = [&](const Quad& q) { const P2 a = mid(q[3], q[2]), b = mid(q[0], q[1]); const double h = jsHypot(a[0] - b[0], a[1] - b[1]); return h ? h : 1.0; };
      auto meet = [](const P2& A, const P2& B, const P2& C, const P2& D, P2& o) { const double r0 = B[0] - A[0], r1 = B[1] - A[1], s0 = D[0] - C[0], s1 = D[1] - C[1], den = r0 * s1 - r1 * s0; if (std::fabs(den) < 1e-9) return false; const double t = ((C[0] - A[0]) * s1 - (C[1] - A[1]) * s0) / den; o = {A[0] + t * r0, A[1] + t * r1}; return true; };
      auto fix = [&](Blk& y, const Blk& x, int e) { const P2 A = e == 0 ? x.q[0] : x.q[3], B = e == 0 ? x.q[1] : x.q[2], m = e == 0 ? mid(y.q[0], y.q[1]) : mid(y.q[3], y.q[2]);
        const double dd = sdOf(A, B, cenOf(x.q), m), f = dd / hOf(y.q), xh = jsMax(x.f->lxh, y.f->lxh); if (!(f > 0.015 && f < 0.3) || (xh > 0 && dd < 2.5 * xh)) return false;
        const int i0 = e == 0 ? 0 : 3, i1 = e == 0 ? 1 : 2, o0 = e == 0 ? 3 : 0, o1 = e == 0 ? 2 : 1; P2 p0, p1; if (!meet(A, B, y.q[i0], y.q[o0], p0) || !meet(A, B, y.q[i1], y.q[o1], p1)) return false; y.q[i0] = p0; y.q[i1] = p1; return true; };
      for (int k = 0; k < 2; k++) { Blk &y = bl[k], &x = bl[1 - k]; const bool t = fix(y, x, 0), b = fix(y, x, 2); if (t) y.extT = true; if (b) y.extB = true; if (t || b) { y.keep = 1; y.add("box set to its partner's height"); } } }
    for (int k = 0; k < 2; k++) { Blk &x = bl[k], &y = bl[1 - k]; if (!(y.kind == "ink" && y.hasQ)) continue;   // ㉯
      if (x.inv) { y.q = y.page; y.kind = "page"; y.bow = 2; y.add("few marks: whole page"); continue; }
      const P2* yp = y.page.data(); const HFn hyf = homog(yp, U4), hyg = homog(U4, yp); P2 uy[4]; for (int i = 0; i < 4; i++) uy[i] = hyf(y.q[i]);
      if (x.text && x.hasQ) { const HFn hxf = homog(x.page.data(), U4); P2 ux[4]; for (int i = 0; i < 4; i++) ux[i] = hxf(x.q[i]);
        double L = 1 - jsMax(ux[1][0], ux[2][0]), Rr = 1 - jsMin(ux[0][0], ux[3][0]), T = jsMin(ux[0][1], ux[1][1]), B = jsMax(ux[2][1], ux[3][1]); for (int i = 0; i < 4; i++) { L = jsMin(L, uy[i][0]); Rr = jsMax(Rr, uy[i][0]); T = jsMin(T, uy[i][1]); B = jsMax(B, uy[i][1]); }
        L = cl01(L); Rr = cl01(Rr); T = cl01(T); B = cl01(B); y.q = Quad{hyg(P2{L, T}), hyg(P2{Rr, T}), hyg(P2{Rr, B}), hyg(P2{L, B})}; y.bow = 2; y.mir = true; y.add("few marks: its partner's box"); }
      else { y.q = y.page; y.kind = "page"; y.bow = 2; y.add("few marks: whole page"); } } }
  for (auto& b : bl) if (b.inv) { b.q = b.page; b.bow = 2; b.keep = 1; b.add("light print on colour: whole page"); }   // ㉰
  if (bl.size() == 1 && bl[0].kind == "ink") { Blk& y = bl[0]; y.q = y.page; y.kind = "page"; y.bow = 2; y.add("few marks: whole page"); }   // ㉱
  if (wholePage) for (auto& b : bl) if (b.kind != "blank") { b.q = b.page; b.kind = "page"; b.why = "whole page"; b.bare = true; b.why2.clear(); b.clampS.clear(); b.extT = b.extB = b.mir = false; b.pno = 0; b.bow = 2; b.keep = 1; }   // (웹: 쪽 네모 · 종류 · 까닭만 가진 새 물건)   // (목차 따위: 사용자가 쪽 전체를 고름)
}
}
BkFlow blocksFlow(const Mat& img, const Quad& corners, bool hasG, const P2* gut, double f35, bool wholePage, bool refine) {
  BkFlow R; R.corners = corners; const int Wd = img.cols, Hd = img.rows; const Quad oq = orderQuad(corners); P2 g[2]; const bool hg = hasG && gutOk(oq, gut); if (hg) { g[0] = gut[0]; g[1] = gut[1]; if (g[1][1] - g[0][1] < 0) std::swap(g[0], g[1]); }
  R.oq = oq; R.hasG = hg; if (hg) { R.g[0] = g[0]; R.g[1] = g[1]; }
  const std::vector<Quad> pq = pageQuads(oq, hg ? g : nullptr); R.nPq = (int)pq.size(); R.pages.reserve(12);   // (pages 의 주소를 Blk 가 들고 있음 - 다시 잡히지 않게 넉넉히. 한 흐름에 많아야 2 + 1 + 2 + 1)
  auto call = [&](const Quad& q, const FbHint& h) { BkPage p; p.q = q; p.h = h; p.f = findBlock2d(img, q, h, f35); R.pages.push_back(p); return (int)R.pages.size() - 1; }; auto fo = [&](int i) { return (const FbOut*)&R.pages[i].f; };
  auto partner = [&](std::vector<Blk>& bl) { if (bl.size() != 2) return; for (int k = 0; k < 2; k++) { Blk &x = bl[k], &y = bl[1 - k]; if (x.text && x.f->xhP && (y.kind == "ink" || y.kind == "page")) { FbHint h; h.has = true; h.xh = x.f->xhP; h.sp = x.f->spP; const int fi = call(y.page, h); const FbOut* f = fo(fi);
        if (f->hasQ && f->kind == "text") { const Quad pg = y.page; y.take(f, fi, pg); y.why = "found again by its partner"; } else y.why2 = whyOf(*f); } } };
  auto pnoFix = [&](std::vector<Blk>& bl) { if (bl.size() != 2) return;   // 마주 보는 쪽은 같은 모양: 한 쪽에만 번호가 잡혔으면 다른 쪽은 더 멀리 · 가장자리 가까이에서 찾아 둔 것(alt)을 씀
    for (int k = 0; k < 2; k++) { Blk &x = bl[k], &y = bl[1 - k]; if (x.text && y.text && x.pno && !y.pno && y.hasAlt && sgn(y.altPno) == sgn(x.pno) && pnoAlike(x.pinfo, y.altInfo)) { y.q = y.altQ; y.bow = 1; y.pno = y.altPno; y.keep = 2; y.why = "page number from its partner"; } }
    { Blk &x = bl[0], &y = bl[1]; const FbInfo &a = x.altInfo, &b = y.altInfo; if (x.text && y.text && !x.pno && !y.pno && x.hasAlt && y.hasAlt && a.has && b.has && sgn(x.altPno) == sgn(y.altPno) && std::fabs(a.gap - b.gap) < 1.5 && a.w <= 8 && b.w <= 8 && a.xc > -0.08 && a.xc < 1.08 && b.xc > -0.08 && b.xc < 1.08 && pnoAlike(a, b))
        for (Blk* z : {&x, &y}) { z->q = z->altQ; z->bow = 1; z->pno = z->altPno; z->keep = 2; z->why = "page number on both pages"; } } };
  auto clampAll = [&](std::vector<Blk>& bl, std::vector<Quad>* rawQ) { std::vector<Blk*> T; for (auto& b : bl) if (b.text && b.hasQ && !b.inv) T.push_back(&b); std::vector<Quad> before; for (Blk* b : T) before.push_back(b->q); for (Blk* b : T) sideClamp2(*b);
    if (rawQ) for (size_t i = 0; i < bl.size(); i++) (*rawQ)[i] = bl[i].q;   // (웹: 당긴 상자는 처음 찾은 물건의 q 와 같은 배열 - 되돌려도 그쪽은 당긴 채로 남음)
    if (T.size() == 2) for (int k = 0; k < 2; k++) { Blk* b = T[k]; Blk* o = T[1 - k]; if (!b->clamp) continue; const double wp = boxW(o->q), w0 = boxW(before[k]), w1 = boxW(b->q); if (std::fabs(w1 - wp) > std::fabs(w0 - wp) + 0.01 * wp && std::fabs(w1 - wp) > 0.03 * wp) { b->q = before[k]; b->clampS += " (undone: partner " + std::to_string((long)jsRound(wp)) + ")"; } } };
  auto finish = [&](std::vector<Blk>& bl) { tailFix(bl, wholePage); double sz = 0, sw = 0;
    for (auto& b : bl) { BkFinal F; F.fi = b.fi; F.page = b.page; F.kind = b.kind; F.q = b.q; F.pno = b.pno; F.bow = b.bow; F.keep = b.keep; F.why = b.why; F.why2 = b.why2; F.clamp = b.clampS; F.extT = b.extT; F.extB = b.extB; F.mir = b.mir; F.bare = b.bare; F.fText = b.f->hasQ && b.f->kind == "text"; R.fin.push_back(F);
      if (!(b.kind == "text" && b.f->hasQ && b.f->kind == "text")) continue; R.nText++; if (!b.f->hasUp) continue; R.anyUp = true; R.upN++;   // 거꾸로: 쪽마다 점수 + 문단 끝 빈 곳(왼쪽에 많으면 거꾸로)을 줄 수 무게로 평균
      const double zc = jsToFixed(b.f->upZ + 1.5 * (b.f->upGL - b.f->upGR) / std::sqrt((double)b.f->upGL + b.f->upGR + 1), 2), w = jsMax(1, b.f->upNb ? b.f->upNb : 1); sz = sz + zc * w; sw = sw + w; }
    if (R.upN) { R.upZm = sz / sw; R.upDeg = R.upZm > 0.5 ? 180 : 0; } };
  // 첫 바퀴
  std::vector<Blk> bl(pq.size()); std::vector<int> raw(pq.size()); std::vector<Quad> rawQ(pq.size()); for (size_t i = 0; i < pq.size(); i++) { raw[i] = call(pq[i], FbHint()); bl[i].take(fo(raw[i]), raw[i], pq[i]); }
  clampAll(bl, &rawQ); partner(bl); pnoFix(bl);
  if (!refine) { finish(bl); return R; }
  // 테두리 다시 잡기
  { std::vector<const FbOut*> fs; std::vector<Quad> qs; for (auto& b : bl) { fs.push_back(b.f); qs.push_back(b.q); } R.hasOut = true; Quad q2; R.outOk = bookOutline(img, oq, fs, qs, q2); if (R.outOk) R.q2 = q2; }
  if (!R.outOk) { finish(bl); return R; }
  double mv = -INFINITY; for (int i = 0; i < 4; i++) mv = jsMax(mv, jsHypot(R.q2[i][0] - oq[i][0], R.q2[i][1] - oq[i][1])); for (int i = 0; i < 4; i++) R.corners[i] = {clampd(R.q2[i][0], 0, Wd - 1), clampd(R.q2[i][1], 0, Hd - 1)};
  if (!(mv > 0.012 * std::max(Wd, Hd))) { finish(bl); return R; }
  // 많이 옮겨짐: 쪽마다 다시 찾을지(처음 찾은 글 상자가 예전 · 새 쪽 네모의 변에서 1.5 % 넘게 안쪽이고, 위 · 아래가 2.5 % 넘게 넓어지지 않았으면 그대로 둠)
  R.moved = true; const double D = std::max(Wd, Hd); const Quad oq2 = orderQuad(R.corners); P2 g2[2]; const bool hg2 = hasG && gutOk(oq2, gut); if (hg2) { g2[0] = gut[0]; g2[1] = gut[1]; if (g2[1][1] - g2[0][1] < 0) std::swap(g2[0], g2[1]); }
  const std::vector<Quad> P2s = pageQuads(oq2, hg2 ? g2 : nullptr); std::vector<int> keep(P2s.size(), 0);
  auto sdP = [](const Quad& pqd, int s, const P2& p) { const P2 &a = pqd[s], &b = pqd[(s + 1) % 4]; const P2 c = cenOf(pqd); double L = jsHypot(b[0] - a[0], b[1] - a[1]); if (!L) L = 1; double nx = (b[1] - a[1]) / L, ny = -(b[0] - a[0]) / L; if ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny < 0) { nx = -nx; ny = -ny; } return (p[0] - a[0]) * nx + (p[1] - a[1]) * ny; };
  if (pq.size() == P2s.size()) for (size_t i = 0; i < pq.size(); i++) { const FbOut* f = fo(raw[i]); if (!f->hasQ || f->kind != "text" || f->inv) continue; bool ok = true;
    for (int s = 0; s < 4 && ok; s++) { double m1 = INFINITY, m2 = INFINITY; for (auto& p : rawQ[i]) { m1 = jsMin(m1, sdP(pq[i], s, p)); m2 = jsMin(m2, sdP(P2s[i], s, p)); } if (m1 < 0.015 * D || m2 < 0.015 * D) { ok = false; break; }
      if (s == 0 || s == 2) { const double w = jsMax(-sdP(pq[i], s, P2s[i][s]), -sdP(pq[i], s, P2s[i][(s + 1) % 4])); if (w > 0.025 * D) ok = false; } }
    keep[i] = ok ? 1 : 0; }
  R.keep = keep; R.nPq = (int)P2s.size();
  // 둘째 바퀴(테두리 다시 잡기 없이): 그대로 둔 쪽은 처음 것, 나머지는 새 쪽 네모에서 다시
  std::vector<Blk> b2(P2s.size()); for (size_t i = 0; i < P2s.size(); i++) { if (keep[i]) { b2[i].take(fo(raw[i]), raw[i], P2s[i]); b2[i].q = rawQ[i]; } else { const int fi = call(P2s[i], FbHint()); b2[i].take(fo(fi), fi, P2s[i]); } }
  clampAll(b2, nullptr); partner(b2); pnoFix(b2); finish(b2); return R;
}
}
