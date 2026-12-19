// 그림·표지 찾기 - 웹 엔진 1:1 (설명은 bd_cover.h)
#include "bd_cover.h"
#include "bd_near.h"
#include "bd_pic.h"
#include "bd_skdown.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <cmath>
#include <set>
namespace bd {
using namespace cv;
static const double PI = 3.141592653589793;
double g_covK = 1; int g_covRed = 0;
static inline double jsSign(double v) { return v > 0 ? 1 : v < 0 ? -1 : v; }
static inline double min4(const std::array<double, 4>& s) { return jsMin(jsMin(s[0], s[1]), jsMin(s[2], s[3])); }
static inline double sum4(const std::array<double, 4>& s) { return (((0 + s[0]) + s[1]) + s[2]) + s[3]; }

LabB5 labBlur5(const Mat& rgba, double L) {
  LabB5 R; const double s = L / std::max(rgba.cols, rgba.rows); R.W = (int)jsRound(rgba.cols * s); R.H = (int)jsRound(rgba.rows * s); R.s = s;
  Mat sm; resize(rgba, sm, Size(R.W, R.H), 0, 0, INTER_AREA); Mat rgb; cvtColor(sm, rgb, COLOR_RGBA2RGB);
  Mat b5; GaussianBlur(rgb, b5, Size(5, 5), 0); cvtColor(b5, R.lab, COLOR_RGB2Lab);
  Mat b7; GaussianBlur(rgb, b7, Size(7, 7), 0); cvtColor(b7, R.L7m, COLOR_RGB2Lab); if (!R.L7m.isContinuous()) R.L7m = R.L7m.clone(); return R;
}
static const Mat& labEdges(LabB5& LB) {
  if (!LB.E.empty()) return LB.E; std::vector<Mat> ch; split(LB.lab, ch); Mat e, t; const double T[3][2] = {{30, 70}, {8, 20}, {8, 20}};
  for (int i = 0; i < 3; i++) { if (i == 0) Canny(ch[i], e, T[i][0], T[i][1]); else { Canny(ch[i], t, T[i][0], T[i][1]); bitwise_or(e, t, e); } }
  LB.E = e; return LB.E;
}
static bool outOf(const Quad& q, int W, int H) { for (auto& p : q) if (p[0] < -2 || p[1] < -2 || p[0] > W + 1 || p[1] > H + 1) return true; return false; }

std::vector<Quad> contourQuad(LabB5& LB) {
  const int W = LB.W, H = LB.H; Mat e = labEdges(LB).clone();
  dilate(e, e, Mat::ones(3, 3, CV_8U)); morphologyEx(e, e, MORPH_CLOSE, Mat::ones(5, 5, CV_8U));
  std::vector<std::vector<Point>> cs; std::vector<Vec4i> hi; findContours(e, cs, hi, RETR_LIST, CHAIN_APPROX_SIMPLE);
  const double A = (double)W * H; std::vector<Quad> out;
  for (auto& c : cs) { if (contourArea(c) < 0.02 * A) continue; Quad q; try { q = quadFromContour(Mat(c)); } catch (...) { continue; } q = orderQuad(q);
    const double qa = std::fabs(polyArea(q)); if (qa < 0.03 * A || qa > 0.9 * A || outOf(q, W, H)) continue; out.push_back(q); }
  return out;
}

static void openDisk(uint8_t* M, int W, int H, int r) {
  const size_t N = (size_t)W * H; std::vector<uint16_t> D(N); const int T = 3 * r;
  auto pass = [&]() {
    { size_t i = 0; for (int y = 0; y < H; y++) for (int x = 0; x < W; x++, i++) { int d = D[i]; if (!d) continue; if (x > 0 && D[i - 1] + 3 < d) d = D[i - 1] + 3; if (y > 0) { if (D[i - W] + 3 < d) d = D[i - W] + 3; if (x > 0 && D[i - W - 1] + 4 < d) d = D[i - W - 1] + 4; if (x < W - 1 && D[i - W + 1] + 4 < d) d = D[i - W + 1] + 4; } D[i] = (uint16_t)d; } }
    { size_t i = N - 1; for (int y = H - 1; y >= 0; y--) for (int x = W - 1; x >= 0; x--, i--) { int d = D[i]; if (!d) continue; if (x < W - 1 && D[i + 1] + 3 < d) d = D[i + 1] + 3; if (y < H - 1) { if (D[i + W] + 3 < d) d = D[i + W] + 3; if (x < W - 1 && D[i + W + 1] + 4 < d) d = D[i + W + 1] + 4; if (x > 0 && D[i + W - 1] + 4 < d) d = D[i + W - 1] + 4; } D[i] = (uint16_t)d; } } };
  for (size_t i = 0; i < N; i++) D[i] = M[i] ? 60000 : 0; pass();
  for (size_t i = 0; i < N; i++) D[i] = D[i] > T ? 0 : 60000; pass();
  for (size_t i = 0; i < N; i++) M[i] = D[i] <= T ? 255 : 0;
}

std::vector<CQ> blobQuads(LabB5& LB) {
  const int W = LB.W, H = LB.H; Mat e = labEdges(LB).clone(); morphologyEx(e, e, MORPH_CLOSE, Mat::ones(5, 5, CV_8U)); if (!e.isContinuous()) e = e.clone();
  const uint8_t* E = e.data; const size_t N = (size_t)W * H; std::vector<uint8_t> bg(N, 0); std::vector<int32_t> st(N); size_t sp = 0;
  auto push = [&](size_t i) { if (!bg[i] && !E[i]) { bg[i] = 1; st[sp++] = (int32_t)i; } };
  for (int x = 0; x < W; x++) { push(x); push((size_t)(H - 1) * W + x); } for (int y = 0; y < H; y++) { push((size_t)y * W); push((size_t)y * W + W - 1); }
  while (sp) { const size_t i = st[--sp]; const int x = (int)(i % W); if (x > 0) push(i - 1); if (x < W - 1) push(i + 1); if (i >= (size_t)W) push(i - W); if (i < N - W) push(i + W); }
  Mat m(H, W, CV_8U); for (size_t i = 0; i < N; i++) m.data[i] = bg[i] ? 0 : 255; openDisk(m.data, W, H, 5);
  std::vector<std::vector<Point>> cs; std::vector<Vec4i> hi; findContours(m, cs, hi, RETR_EXTERNAL, CHAIN_APPROX_SIMPLE); std::vector<CQ> out;
  for (auto& c : cs) { const double ca = contourArea(c); if (ca < 0.03 * N || ca > 0.9 * N) continue; Quad q; try { q = quadFromContour(Mat(c)); } catch (...) { continue; } q = orderQuad(q); const double qa = std::fabs(polyArea(q));
    if (!qa || ca / qa < 0.88 || !quadShapeOk(q) || outOf(q, W, H)) continue;
    const auto sp4 = sideSupport(LB.L7(), W, H, q, (int)jsMax(3, jsRound(0.012 * std::max(W, H))), 14, 6); if (min4(sp4) < 0.5) continue;
    CQ o; o.q = q; o.kind = "blob"; o.fill = ca / qa; out.push_back(o); }
  return out;
}

static bool insideQ(const Quad& Q, double px, double py) { double sg = 0; for (int i = 0; i < 4; i++) { const P2 a = Q[i], b = Q[(i + 1) % 4]; const double cr = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]); if (std::fabs(cr) < 1e-9) continue; const double s1 = jsSign(cr); if (sg && s1 != sg) return false; sg = s1; } return true; }

bool stripShadow(const uint8_t* L7, int W, int H, const Quad& O, const Quad& I) {
  auto ctr = [](const Quad& Q, double* c) { c[0] = ((((0 + Q[0][0]) + Q[1][0]) + Q[2][0]) + Q[3][0]) / 4; c[1] = ((((0 + Q[0][1]) + Q[1][1]) + Q[2][1]) + Q[3][1]) / 4; };
  double c[2], ci[2]; ctr(O, c); ctr(I, ci); Quad O2, O0, I2; for (int i = 0; i < 4; i++) { O2[i] = {c[0] + (O[i][0] - c[0]) * 1.08, c[1] + (O[i][1] - c[1]) * 1.08}; O0[i] = {c[0] + (O[i][0] - c[0]) * 0.98, c[1] + (O[i][1] - c[1]) * 0.98}; I2[i] = {ci[0] + (I[i][0] - ci[0]) * 1.03, ci[1] + (I[i][1] - ci[1]) * 1.03}; }
  double mnx = INFINITY, mxx = -INFINITY, mny = INFINITY, mxy = -INFINITY; for (auto& p : O2) { mnx = jsMin(mnx, p[0]); mxx = jsMax(mxx, p[0]); mny = jsMin(mny, p[1]); mxy = jsMax(mxy, p[1]); }
  const int x0 = (int)jsMax(0, std::floor(mnx)), x1 = (int)jsMin(W - 1, std::ceil(mxx)), y0 = (int)jsMax(0, std::floor(mny)), y1 = (int)jsMin(H - 1, std::ceil(mxy));
  const int st = (int)jsMax(1, jsRound(std::max(x1 - x0, y1 - y0) / 120.0)); double S[4] = {0, 0, 0, 0}, D[4] = {0, 0, 0, 0};
  for (int y = y0; y <= y1; y += st) for (int x = x0; x <= x1; x += st) { const size_t k = 3 * ((size_t)y * W + x); if (insideQ(O0, x, y)) { if (!insideQ(I2, x, y)) { S[0] += L7[k]; S[1] += L7[k + 1]; S[2] += L7[k + 2]; S[3]++; } } else if (!insideQ(O, x, y) && insideQ(O2, x, y)) { D[0] += L7[k]; D[1] += L7[k + 1]; D[2] += L7[k + 2]; D[3]++; } }
  if (S[3] < 20 || D[3] < 20) return false; const double a[3] = {S[0] / S[3] * 0.392 + 16, S[1] / S[3] - 128, S[2] / S[3] - 128}, b[3] = {D[0] / D[3] * 0.392 + 16, D[1] / D[3] - 128, D[2] / D[3] - 128};
  if (a[0] >= b[0]) return false; const double na = jsHypot3(a[0], a[1], a[2]), nb = jsHypot3(b[0], b[1], b[2]), sc = na / (nb != 0 ? nb : 1), r = jsHypot3(a[0] - b[0] * sc, a[1] - b[1] * sc, a[2] - b[2] * sc);
  return r < 8;
}

Best pickBest(const LabB5& LB, const std::vector<CQ>& cands) {
  struct A { Quad q; double mn, av, a; std::string kind; }; std::vector<A> all; const uint8_t* L7 = LB.L7(); const int W = LB.W, H = LB.H, off = (int)jsMax(3, jsRound(0.012 * std::max(W, H))); Best best;
  auto ctrSc = [&](const Quad& q) { const double cx = ((((0 + q[0][0]) + q[1][0]) + q[2][0]) + q[3][0]) / 4 / W, cy = ((((0 + q[0][1]) + q[1][1]) + q[2][1]) + q[3][1]) / 4 / H; return 1 - 0.6 * jsHypot(cx - 0.5, cy - 0.5); };
  for (auto& c : cands) { const Quad q = orderQuad(refineQuad(L7, W, H, orderQuad(c.q), 10, 2)); if (!quadShapeOk(q)) continue; const auto sp = sideSupport(L7, W, H, q, off, 14); const double mn = min4(sp), av = sum4(sp) / 4, ar = std::fabs(polyArea(q));
    all.push_back({q, mn, av, ar, c.kind}); if (mn < 0.5) continue;
    const double sc = ar * (sum4(sp) / 4) * ctrSc(q); if (!best.ok || sc > best.sc) { best.ok = true; best.q = q; best.sc = sc; best.kind = c.kind; best.mn = mn; best.av = av; best.a = ar; best.outer = false; } }
  if (best.ok) {
    std::vector<char> bad(all.size(), 0); bool any = false;
    for (size_t bi = 0; bi < all.size(); bi++) { const A& b = all[bi]; if (b.kind != "blob") continue;
      for (size_t ci = 0; ci < all.size(); ci++) { if (ci == bi) continue; const A& c = all[ci]; if (c.kind == "blob" || !(c.mn >= 0.6) || !(c.a < 0.95 * b.a)) continue; bool in = true; for (auto& p : c.q) if (!insideQ(b.q, p[0], p[1])) { in = false; break; } if (!in) continue; if (stripShadow(L7, W, H, b.q, c.q)) { bad[bi] = 1; any = true; break; } } }
    if (any) { std::vector<A> keep; for (size_t i = 0; i < all.size(); i++) if (!bad[i]) keep.push_back(all[i]); all.swap(keep); best = Best();
      for (auto& c : all) { const double sc = c.a * c.av * ctrSc(c.q); if (!best.ok || sc > best.sc) { best.ok = true; best.q = c.q; best.sc = sc; best.kind = c.kind; best.mn = c.mn; best.av = c.av; best.a = c.a; } } }
  }
  if (best.ok) {
    double cx = ((((0 + best.q[0][0]) + best.q[1][0]) + best.q[2][0]) + best.q[3][0]) / 4, cy = ((((0 + best.q[0][1]) + best.q[1][1]) + best.q[2][1]) + best.q[3][1]) / 4; Quad sh; for (int i = 0; i < 4; i++) sh[i] = {cx + (best.q[i][0] - cx) * 0.97, cy + (best.q[i][1] - cy) * 0.97};
    const A* o = nullptr; for (auto& c : all) { if (!(c.mn >= 0.45 && c.av >= 0.8 && c.a > 1.2 * best.a)) continue; bool in = true; for (auto& p : sh) if (!insideQ(c.q, p[0], p[1])) { in = false; break; } if (!in) continue;
      if (c.kind == "blob" && stripShadow(L7, W, H, c.q, best.q)) continue; if (!o || c.a > o->a) o = &c; }
    if (o) { Best b; b.ok = true; b.q = o->q; b.sc = 0; b.kind = o->kind; b.mn = o->mn; b.av = o->av; b.a = o->a; b.outer = true; best = b; }
  }
  return best;
}

bool agree2(const Quad& q, const std::vector<CQ>& cands, int W, int H) {
  const double d = 0.03 * std::max(W, H); auto near = [&](const Quad& a) { for (int r = 0; r < 4; r++) { bool ok = true; for (int i = 0; i < 4 && ok; i++) { const P2 p = q[i], o = a[(i + r) % 4]; ok = jsHypot(p[0] - o[0], p[1] - o[1]) <= d; } if (ok) return true; } return false; };
  bool c1 = false, c2 = false; for (auto& c : cands) { if (c.kind == "contour" && !c1 && near(c.q)) c1 = true; if (c.kind == "blob" && !c2 && near(c.q)) c2 = true; } return c1 && c2;
}

// ---------------------------------------------------------------- coverQuad
struct CL { double nx, ny, rho; int n = 1; double tx = 0, ty = 0, x0 = 0, y0 = 0, tot = 0, oe = NAN; std::vector<float> OK, EV, VA; };
struct FL { double nx, ny, rho; bool wide = false, has = false; };
static bool isect(double anx, double any_, double arho, double bnx, double bny, double brho, P2& out) { const double det = anx * bny - any_ * bnx; if (std::fabs(det) < 1e-9) return false; out = {(arho * bny - any_ * brho) / det, (anx * brho - arho * bnx) / det}; return true; }
struct CX { bool ok = false; Quad q; CL* L4[4]; double ar = 0, asp = 0, S[4], E[4], mn = 0, me = 0, em = 0; };
struct C3 { bool ok; double v[3]; };

bool coverQuad(const Mat& rgb512, const MatFn& get1280, int srcW, int srcH, Quad& outQ) {
  const double sc = jsMin(1, 512.0 * g_covK / std::max(srcW, srcH)); const int W = rgb512.cols, H = rgb512.rows;
  Mat rgb; GaussianBlur(rgb512, rgb, Size(3, 3), 0); Mat lab; cvtColor(rgb, lab, COLOR_RGB2Lab); if (!lab.isContinuous()) lab = lab.clone(); const uint8_t* LB = lab.data;
  std::vector<Mat> ch; split(lab, ch); Mat e, ea, eb; Canny(ch[0], e, 25, 60); Canny(ch[1], ea, 6, 14); Canny(ch[2], eb, 6, 14); bitwise_or(e, ea, e); bitwise_or(e, eb, e);
  std::vector<Vec2f> hl; HoughLines(e, hl, 1, PI / 360, (int)jsRound(0.12 * std::min(W, H))); const int nh = (int)std::min(hl.size(), (size_t)400);
  const double D = std::max(W, H), DG = jsHypot(W, H); std::vector<CL> cl; cl.reserve(nh);
  for (int i = 0; i < nh; i++) { double r = hl[i][0]; const double th = hl[i][1]; double nx = jsCos(th), ny = jsSin(th); if (ny < 0 || (ny == 0 && nx < 0)) { nx = -nx; ny = -ny; r = -r; }
    CL* hit = nullptr; for (auto& c : cl) { const double dot = c.nx * nx + c.ny * ny; if (std::fabs(dot) > 0.99905 && std::fabs(c.rho - jsSign(dot) * r) < 0.012 * D) { hit = &c; break; } }
    if (hit) hit->n++; else { CL c; c.nx = nx; c.ny = ny; c.rho = r; cl.push_back(c); } }
  const int dd = (int)jsMax(3, jsRound(0.012 * D)); const double TH = 14; const int ST2 = 2, NT = (int)std::ceil(2 * DG / ST2) + 2;
  auto colAt = [](const uint8_t* Lp, int Wd, int Hd, double x, double y) { C3 o; const double X = jsRound(x), Y = jsRound(y); if (X < 1 || Y < 1 || X > Wd - 2 || Y > Hd - 2) { o.ok = false; return o; } double l = 0, a = 0, b = 0;
    for (int j = -1; j <= 1; j++) { size_t k = 3 * ((size_t)(Y + j) * Wd + (size_t)X - 1); for (int m = 0; m < 3; m++, k += 3) { l += Lp[k]; a += Lp[k + 1]; b += Lp[k + 2]; } } o.ok = true; o.v[0] = l / 9; o.v[1] = a / 9; o.v[2] = b / 9; return o; };
  auto col = [&](double x, double y) { return colAt(LB, W, H, x, y); };
  auto dE = [](const double* p, const double* q) { return jsHypot3(p[0] - q[0], 1.5 * (p[1] - q[1]), 1.5 * (p[2] - q[2])); };
  for (auto& c : cl) { c.tx = -c.ny; c.ty = c.nx; c.x0 = c.nx * c.rho; c.y0 = c.ny * c.rho; c.OK.assign(NT + 1, 0.f); c.EV.assign(NT + 1, 0.f); c.VA.assign(NT + 1, 0.f); double tot = 0, run = 0;
    for (int i = 0; i < NT; i++) { const double t = -DG + i * ST2, x = c.x0 + c.tx * t, y = c.y0 + c.ty * t; double ok = 0, ev = 0, va = 0;
      if (x >= 0 && y >= 0 && x < W && y < H) { const C3 a = col(x + c.nx * dd, y + c.ny * dd); if (a.ok) { const C3 b = col(x - c.nx * dd, y - c.ny * dd); if (b.ok) { const double d = dE(a.v, b.v); va = 1; ev = jsMin(d, 60); if (d > TH) ok = 1; } } }
      c.OK[i + 1] = (float)((double)c.OK[i] + ok); c.EV[i + 1] = (float)((double)c.EV[i] + ev); c.VA[i + 1] = (float)((double)c.VA[i] + va); if (va) { run = jsMax(0, run + (ok ? 1 : -1.5)); if (run > tot) tot = run; } }
    c.tot = tot; }
  auto tOf = [](const CL& c, const P2& p) { return (p[0] - c.x0) * c.tx + (p[1] - c.y0) * c.ty; };
  auto sup = [&](const CL& c, const P2& p, const P2& q, double* o) { double a = tOf(c, p), b = tOf(c, q); if (a > b) std::swap(a, b); const double m = 0.06 * (b - a);
    const int i0 = (int)clampd(jsRound((a + m + DG) / ST2), 0, NT), i1 = (int)clampd(jsRound((b - m + DG) / ST2), 0, NT); const double v = (double)c.VA[i1] - (double)c.VA[i0];
    if (v >= 8) { o[0] = ((double)c.OK[i1] - (double)c.OK[i0]) / v; o[1] = ((double)c.EV[i1] - (double)c.EV[i0]) / v; } else { o[0] = 0; o[1] = 0; } };
  const size_t TOPN = 16; const double AX = jsCos(35 * PI / 180);
  auto byTot = [](const CL* a, const CL* b) { return b->tot < a->tot; };
  std::vector<CL*> hzA, vtA; for (auto& c : cl) { if (std::fabs(c.ny) >= AX) hzA.push_back(&c); if (std::fabs(c.nx) >= AX) vtA.push_back(&c); }
  std::vector<CL*> hz = hzA, vt = vtA; std::stable_sort(hz.begin(), hz.end(), byTot); std::stable_sort(vt.begin(), vt.end(), byTot); if (hz.size() > TOPN) hz.resize(TOPN); if (vt.size() > TOPN) vt.resize(TOPN);
  auto yAt = [&](const CL* l) { return (l->rho - l->nx * W / 2) / l->ny; }; auto xAt = [&](const CL* l) { return (l->rho - l->ny * H / 2) / l->nx; };
  std::stable_sort(hz.begin(), hz.end(), [&](const CL* a, const CL* b) { return yAt(a) < yAt(b); }); std::stable_sort(vt.begin(), vt.end(), [&](const CL* a, const CL* b) { return xAt(a) < xAt(b); });
  const double A = (double)W * H, ANG = 22, PAR = 12;
  auto geo = [&](const Quad& q, double& ar, double& asp) {
    for (auto& p : q) if (p[0] < -0.02 * W || p[1] < -0.02 * H || p[0] > 1.02 * W || p[1] > 1.02 * H) return false;
    ar = std::fabs(polyArea(q)) / A; if (ar < 0.06 || ar > 0.92) return false;
    for (int i = 0; i < 4; i++) { const P2 p = q[(i + 3) % 4], o = q[i], r = q[(i + 1) % 4]; const double ux = p[0] - o[0], uy = p[1] - o[1], vx = r[0] - o[0], vy = r[1] - o[1];
      if (ux * vy - uy * vx >= 0) return false;
      const double an = jsAcos(clampd((ux * vx + uy * vy) / (jsHypot(ux, uy) * jsHypot(vx, vy) + 1e-9), -1, 1)) * 57.2958; if (std::fabs(an - 90) > ANG) return false; }
    auto an = [](const P2& a, const P2& b) { return jsAtan2(b[1] - a[1], b[0] - a[0]); }; auto par = [](double x, double y) { const double d = std::fmod(std::fabs(x - y), PI); return jsMin(d, PI - d) * 57.2958; };
    if (par(an(q[0], q[1]), an(q[3], q[2])) > PAR || par(an(q[0], q[3]), an(q[1], q[2])) > PAR) return false;
    const double s1 = (jsHypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) + jsHypot(q[2][0] - q[3][0], q[2][1] - q[3][1])) / 2, s2 = (jsHypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) + jsHypot(q[2][0] - q[1][0], q[2][1] - q[1][1])) / 2;
    asp = jsMax(s1, s2) / jsMax(1, jsMin(s1, s2)); if (asp < 1.1 || asp > 2.0) return false; return true; };
  auto make = [&](CL* h1, CL* v2, CL* h2, CL* v1) { CX x; Quad q;
    if (!isect(h1->nx, h1->ny, h1->rho, v1->nx, v1->ny, v1->rho, q[0]) || !isect(h1->nx, h1->ny, h1->rho, v2->nx, v2->ny, v2->rho, q[1]) || !isect(h2->nx, h2->ny, h2->rho, v2->nx, v2->ny, v2->rho, q[2]) || !isect(h2->nx, h2->ny, h2->rho, v1->nx, v1->ny, v1->rho, q[3])) return x;
    if (!geo(q, x.ar, x.asp)) return x; x.q = q; x.L4[0] = h1; x.L4[1] = v2; x.L4[2] = h2; x.L4[3] = v1;
    for (int i = 0; i < 4; i++) { double se[2]; sup(*x.L4[i], q[i], q[(i + 1) % 4], se); x.S[i] = se[0]; x.E[i] = se[1]; }
    x.mn = jsMin(jsMin(x.S[0], x.S[1]), jsMin(x.S[2], x.S[3])); x.me = (x.S[0] + x.S[1] + x.S[2] + x.S[3]) / 4; x.em = (x.E[0] + x.E[1] + x.E[2] + x.E[3]) / 4; x.ok = true; return x; };
  std::vector<CX> cands;
  for (size_t a = 0; a < hz.size(); a++) for (size_t b = a + 1; b < hz.size(); b++) for (size_t c = 0; c < vt.size(); c++) for (size_t d = c + 1; d < vt.size(); d++) {
    CX x = make(hz[a], vt[d], hz[b], vt[c]); if (!x.ok) continue; if (x.mn >= 0.5 && x.me >= 0.7) cands.push_back(x); }
  auto book = [](const CX& x) { return x.asp >= 1.22 && x.asp <= 1.65; }; auto score = [&](const CX& x) { return x.mn + x.me + (book(x) ? 0.3 : 0); };
  auto minE = [](const CX& x) { return jsMin(jsMin(x.E[0], x.E[1]), jsMin(x.E[2], x.E[3])); };
  auto nearX = [&](const CX& a, const CX& b, double d) { for (auto& p : a.q) { bool any = false; for (auto& o : b.q) if (jsHypot(p[0] - o[0], p[1] - o[1]) <= d * D) { any = true; break; } if (!any) return false; } return true; };
  auto insideX = [&](const CX& a, const CX& b) { for (auto& p : a.q) if (!inQuad(b.q, p, 0.015 * D)) return false; return true; };
  if (cands.empty()) return false;
  CX best; int bestIdx = -1;
  { double top = -INFINITY; for (auto& x : cands) top = jsMax(top, score(x)); std::vector<int> grp; for (size_t i = 0; i < cands.size(); i++) if (score(cands[i]) >= top - 0.05) grp.push_back((int)i);
    int L = grp[0]; for (size_t k = 1; k < grp.size(); k++) if (cands[grp[k]].ar > cands[L].ar) L = grp[k];
    int bi = -1; for (int g : grp) { const CX& x = cands[g]; if (!(x.ar >= 0.85 * cands[L].ar && nearX(x, cands[L], 0.05))) continue; if (bi < 0) { bi = g; continue; } if (x.em + minE(x) > cands[bi].em + minE(cands[bi])) bi = g; }
    bestIdx = bi; best = cands[bi];
    int big = -1; for (size_t i = 0; i < cands.size(); i++) { const CX& x = cands[i]; if ((int)i == bestIdx || !(x.ar >= 1.4 * best.ar && book(x) && x.mn >= 0.75 && x.me >= 0.9 && insideX(best, x))) continue; if (big < 0) { big = (int)i; continue; } const CX& a = cands[big]; if (score(x) > score(a) || (score(x) == score(a) && x.ar < a.ar)) big = (int)i; }
    if (big >= 0) { bestIdx = big; best = cands[big]; } }
  // 변마다: 표지 밖의 띠(탁자·그림자)까지 잡았는지
  { auto seg = [&](const CL& c, const P2& p, const P2& q, double& o) { const double L = jsHypot(q[0] - p[0], q[1] - p[1]); const int n = (int)std::floor(L * 0.7); if (n < 3) return false; int ok = 0, v = 0;
      for (int k = 0; k < n; k++) { const double t = 0.15 + 0.7 * (k + 0.5) / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; const C3 a = col(x + c.nx * dd, y + c.ny * dd), b = col(x - c.nx * dd, y - c.ny * dd); if (!a.ok || !b.ok) continue; v++; if (dE(a.v, b.v) > TH) ok++; }
      if (v >= 3) { o = (double)ok / v; return true; } return false; };
    const int RE = (int)jsMax(3, jsRound(0.01 * D)), TE = (int)jsMax(1, jsRound(0.004 * D));
    auto onEdge = [&](CL& c, const P2& p, const P2& q) { if (c.oe == c.oe) return c.oe; const double L = jsHypot(q[0] - p[0], q[1] - p[1]); const int n = (int)jsMax(8, jsRound(L / 2)); int ok = 0, v = 0;
      for (int k = 0; k < n; k++) { const double t = 0.08 + 0.84 * (k + 0.5) / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; double bg = -1; int bo = 0; bool bad = false;
        for (int o = -RE; o <= RE; o++) { const C3 a = col(x + c.nx * (o + 2), y + c.ny * (o + 2)), b = col(x + c.nx * (o - 2), y + c.ny * (o - 2)); if (!a.ok || !b.ok) { bad = true; break; } const double g = dE(a.v, b.v); if (g > bg) { bg = g; bo = o; } }
        if (bad) continue; v++; if (bg > TH && std::abs(bo) <= TE) ok++; }
      c.oe = v >= 8 ? (double)ok / v : 0; return c.oe; };
    auto colIn = [&](const std::vector<P2>& pts, double* o) { std::vector<double> P[3]; for (auto& p : pts) { const C3 c = col(p[0], p[1]); if (c.ok) for (int j = 0; j < 3; j++) P[j].push_back(c.v[j]); } if (P[0].size() < 5) return false; for (int j = 0; j < 3; j++) { std::sort(P[j].begin(), P[j].end()); o[j] = P[j][P[j].size() >> 1]; } return true; };
    for (int i = 0; i < 4; i++) {
      for (int guard = 0; guard < 6; guard++) {
        CL* l = best.L4[i]; const P2 p = best.q[i], q = best.q[(i + 1) % 4], m = {(p[0] + q[0]) / 2, (p[1] + q[1]) / 2};
        const double cx = (best.q[0][0] + best.q[1][0] + best.q[2][0] + best.q[3][0]) / 4, cy = (best.q[0][1] + best.q[1][1] + best.q[2][1] + best.q[3][1]) / 4;
        const double sgn = (cx - m[0]) * l->nx + (cy - m[1]) * l->ny > 0 ? 1 : -1, nx = sgn * l->nx, ny = sgn * l->ny;
        struct Alt { CL* o; double dist; }; std::vector<Alt> alts;
        for (CL* o : (i % 2 ? vtA : hzA)) { if (o == l || !(std::fabs(o->nx * l->nx + o->ny * l->ny) > 0.9962)) continue; const double sg = o->nx * l->nx + o->ny * l->ny > 0 ? 1 : -1;
          const double dist = (sg * o->rho - (m[0] * sg * o->nx + m[1] * sg * o->ny)) * (sg * o->nx * nx + sg * o->ny * ny); if (dist >= 0.008 * D && dist <= 0.25 * D) alts.push_back({o, dist}); }
        std::stable_sort(alts.begin(), alts.end(), [](const Alt& a, const Alt& b) { return a.dist < b.dist; });
        bool moved = false;
        for (int pass = 0; pass < 2 && !moved; pass++) { const bool real = pass == 0;
          for (auto& al : alts) { CL* o = al.o; const double dist = al.dist;
            CL* L4[4] = {best.L4[0], best.L4[1], best.L4[2], best.L4[3]}; L4[i] = o; CX y = make(L4[0], L4[1], L4[2], L4[3]);
            if (!y.ok || y.S[i] < 0.8 || y.mn < 0.6 || y.ar < 0.45 * best.ar) continue;
            if (real && onEdge(*o, y.q[i], y.q[(i + 1) % 4]) < 0.8) continue;
            CL* lp = best.L4[(i + 3) % 4]; CL* ln = best.L4[(i + 1) % 4]; double sp = 0, sn = 0; const bool hsp = seg(*lp, p, y.q[i], sp), hsn = seg(*ln, q, y.q[(i + 1) % 4], sn);
            const int ns = 12; std::vector<P2> band, outp;
            for (int k = 0; k < ns; k++) { const double t = 0.15 + 0.7 * (k + 0.5) / ns; const P2 a = {p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t}, b = {y.q[i][0] + (y.q[(i + 1) % 4][0] - y.q[i][0]) * t, y.q[i][1] + (y.q[(i + 1) % 4][1] - y.q[i][1]) * t};
              band.push_back({(a[0] + b[0]) / 2, (a[1] + b[1]) / 2}); outp.push_back({a[0] - nx * 1.5 * dd, a[1] - ny * 1.5 * dd}); }
            double cb[3], co[3]; const bool hcb = colIn(band, cb), hco = colIn(outp, co); auto cr = [](const double* c) { return jsHypot(c[1] - 128, c[2] - 128); };
            auto conn = [&](const P2& c0, const P2& c1, const CL* ln2, double& o2) { std::vector<P2> ip, op; double ctr[2] = {0, 0}; for (auto& z : y.q) { ctr[0] = ctr[0] + z[0] / 4; ctr[1] = ctr[1] + z[1] / 4; } const double sg = (ctr[0] - c0[0]) * ln2->nx + (ctr[1] - c0[1]) * ln2->ny > 0 ? -1 : 1;
              for (int k = 0; k < 6; k++) { const double t = 0.2 + 0.6 * (k + 0.5) / 6, x = c0[0] + (c1[0] - c0[0]) * t, yy = c0[1] + (c1[1] - c0[1]) * t; ip.push_back({x - sg * ln2->nx * 1.5 * dd, yy - sg * ln2->ny * 1.5 * dd}); op.push_back({x + sg * ln2->nx * 1.5 * dd, yy + sg * ln2->ny * 1.5 * dd}); }
              double a[3], b[3]; if (colIn(ip, a) && colIn(op, b)) { o2 = dE(a, b); return true; } return false; };
            double kp = 0, kn = 0; const bool hkp = conn(p, y.q[i], lp, kp), hkn = conn(q, y.q[(i + 1) % 4], ln, kn); const double mn2 = jsMin(hsp ? sp : 1, hsn ? sn : 1);
            const bool cut = (hsp || hsn) && (mn2 < 0.5 || (mn2 <= 0.65 && ((hkp && kp <= 18) || (hkn && kn <= 18))));
            auto hue = [](const double* c) { return jsAtan2(c[2] - 128, c[1] - 128); }; auto dh = [&](const double* a, const double* b) { const double d = std::fmod(std::fabs(hue(a) - hue(b)), 2 * PI); return jsMin(d, 2 * PI - d); };
            const bool shadow = hcb && hco && dist <= 0.08 * D && cb[0] < co[0] - 10 && ((cr(cb) >= 4 && cr(co) >= 4 && dh(cb, co) < 0.52 && cb[0] >= 0.25 * co[0]) || (cr(cb) < 6 && cr(co) < 6 && cb[0] >= 0.35 * co[0]) || (cr(cb) < 7 && cr(co) >= 7 && cb[0] < 0.6 * co[0]));
            if (!hsp && !hsn) continue;
            if (!cut && !shadow) break;
            best = y; bestIdx = -1; moved = true; break;
          } }
        if (!moved) break;
      }
    }
  }
  if (best.mn < 0.7 || best.me < 0.85) return false;
  Quad out; for (int i = 0; i < 4; i++) out[i] = {(best.q[i][0] + 0.5) / sc - 0.5, (best.q[i][1] + 0.5) / sc - 0.5};
  try {
    const Mat rgb1280 = get1280(); const double s2 = jsMin(1, 1280.0 * g_covK / std::max(srcW, srcH)); const int W2 = rgb1280.cols, H2 = rgb1280.rows; Mat lb2; cvtColor(rgb1280, lb2, COLOR_RGB2Lab); if (!lb2.isContinuous()) lb2 = lb2.clone(); const uint8_t* L2 = lb2.data;
    auto c3 = [&](double x, double y) { return colAt(L2, W2, H2, x, y); };
    const double k2 = s2 / sc; const int R = (int)jsMax(4, jsRound(0.008 * std::max(W2, H2))); Quad Q; for (int i = 0; i < 4; i++) Q[i] = {(best.q[i][0] + 0.5) * k2 - 0.5, (best.q[i][1] + 0.5) * k2 - 0.5};
    auto fit = [](const std::vector<std::array<double, 4>>& pts) { double mx = 0, my = 0; for (auto& z : pts) { mx += z[0]; my += z[1]; } mx /= pts.size(); my /= pts.size(); double sxx = 0, sxy = 0, syy = 0;
      for (auto& z : pts) { const double dx = z[0] - mx, dy = z[1] - my; sxx += dx * dx; sxy += dx * dy; syy += dy * dy; }
      const double th = 0.5 * jsAtan2(2 * sxy, sxx - syy); FL f; f.nx = -jsSin(th); f.ny = jsCos(th); f.rho = f.nx * mx + f.ny * my; f.has = true; return f; };
    auto res = [](const std::array<double, 4>& z, const FL& g) { return std::fabs(g.nx * z[0] + g.ny * z[1] - g.rho); };
    FL L4[4];
    for (int i = 0; i < 4; i++) { const CL* l = best.L4[i]; const P2 p = Q[i], q = Q[(i + 1) % 4]; std::vector<std::array<double, 4>> pts; FL ret; ret.has = false;
      auto same = [&](FL f) { if (f.nx * l->nx + f.ny * l->ny < 0) { f.nx = -f.nx; f.ny = -f.ny; f.rho = -f.rho; } return f; };
      for (int k = 0; k < 40; k++) { const double t = 0.06 + 0.88 * (k + 0.5) / 40, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; int bo = 0; double bg = -1; std::vector<double> gs;
        for (int o = -R; o <= R; o++) { const C3 a = c3(x + l->nx * (o + 2), y + l->ny * (o + 2)), b = c3(x + l->nx * (o - 2), y + l->ny * (o - 2)); const double g = a.ok && b.ok ? dE(a.v, b.v) : -1; gs.push_back(g); if (g > bg) { bg = g; bo = o; } }
        if (bg < TH || bo <= -R || bo >= R) continue;
        const double g0 = gs[bo + R - 1], g1 = gs[bo + R], g2 = gs[bo + R + 1], den = g0 - 2 * g1 + g2, off = bo + (g0 >= 0 && g2 >= 0 && den < 0 ? clampd(0.5 * (g0 - g2) / den, -0.5, 0.5) : 0);
        pts.push_back({x + l->nx * off, y + l->ny * off, 0, 0}); }
      bool done = false;
      if (pts.size() >= 16) { FL f = fit(pts); std::vector<std::array<double, 4>> keep; for (auto& z : pts) if (res(z, f) <= 1.5) keep.push_back(z);
        if (keep.size() >= 12) { f = same(fit(keep)); if (f.nx * l->nx + f.ny * l->ny > 0.9994) { ret = f; done = true; } } }
      if (!done) {
        const int RW = (int)jsMax(R, jsRound(0.022 * std::max(W2, H2))); std::vector<std::array<double, 4>> pk;
        for (int k = 0; k < 40; k++) { const double t = 0.06 + 0.88 * (k + 0.5) / 40, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; std::vector<double> gs;
          for (int o = -RW; o <= RW; o++) { const C3 a = c3(x + l->nx * (o + 2), y + l->ny * (o + 2)), b = c3(x + l->nx * (o - 2), y + l->ny * (o - 2)); gs.push_back(a.ok && b.ok ? dE(a.v, b.v) : -1); }
          std::vector<int> tops; for (int j = 1; j < (int)gs.size() - 1; j++) if (gs[j] >= TH && gs[j] >= gs[j - 1] && gs[j] > gs[j + 1]) tops.push_back(j);
          std::stable_sort(tops.begin(), tops.end(), [&](int a, int b) { return gs[b] < gs[a]; });
          for (size_t ti = 0; ti < tops.size() && ti < 2; ti++) { const int j = tops[ti]; const double den = gs[j - 1] - 2 * gs[j] + gs[j + 1], off = j - RW + (gs[j - 1] >= 0 && gs[j + 1] >= 0 && den < 0 ? clampd(0.5 * (gs[j - 1] - gs[j + 1]) / den, -0.5, 0.5) : 0);
            pk.push_back({x + l->nx * off, y + l->ny * off, (double)k, jsMin(gs[j], 60)}); } }
        double bs = 0; FL bf; bf.has = false;
        for (size_t a = 0; a < pk.size(); a++) for (size_t b = a + 1; b < pk.size(); b++) { if (pk[b][2] - pk[a][2] < 10) continue;
          const double dx = pk[b][0] - pk[a][0], dy = pk[b][1] - pk[a][1], L = jsHypot(dx, dy); FL f0; f0.nx = -dy / L; f0.ny = dx / L; f0.rho = (-dy * pk[a][0] + dx * pk[a][1]) / L; f0.has = true; const FL f = same(f0);
          if (f.nx * l->nx + f.ny * l->ny < 0.9945) continue;
          double sc2 = 0, lg = 0, last = -1; int n = 0;
          for (auto& z : pk) { if (res(z, f) > 1.5) continue; if (z[2] != last) { sc2 += lg; lg = 0; last = z[2]; n++; } if (z[3] > lg) lg = z[3]; }
          sc2 += lg; if (n >= 22 && sc2 > bs) { bs = sc2; bf = f; } }
        if (bf.has) { std::vector<std::array<double, 4>> inl; for (auto& z : pk) if (res(z, bf) <= 1.5) inl.push_back(z);
          if (inl.size() >= 16) { FL f = same(fit(inl)); f.wide = true; if (f.nx * l->nx + f.ny * l->ny > 0.9945) ret = f; } }
      }
      L4[i] = ret; }
    auto old = [&](int i) { FL f; f.nx = best.L4[i]->nx; f.ny = best.L4[i]->ny; f.rho = best.L4[i]->rho * k2 + (k2 - 1) * 0.5 * (best.L4[i]->nx + best.L4[i]->ny); f.has = true; f.wide = false; return f; };
    FL ln[4]; for (int i = 0; i < 4; i++) ln[i] = L4[i].has ? L4[i] : old(i);
    auto quad = [&](Quad& q2) { return isect(ln[0].nx, ln[0].ny, ln[0].rho, ln[3].nx, ln[3].ny, ln[3].rho, q2[0]) & isect(ln[0].nx, ln[0].ny, ln[0].rho, ln[1].nx, ln[1].ny, ln[1].rho, q2[1]) & isect(ln[2].nx, ln[2].ny, ln[2].rho, ln[1].nx, ln[1].ny, ln[1].rho, q2[2]) & isect(ln[2].nx, ln[2].ny, ln[2].rho, ln[3].nx, ln[3].ny, ln[3].rho, q2[3]); };
    auto sup2 = [&](const P2& a, const P2& b, const FL& f) { int ok = 0, v = 0; for (int k = 0; k < 24; k++) { const double t = 0.08 + 0.84 * (k + 0.5) / 24, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t, dq = dd * k2; const C3 u = c3(x + f.nx * dq, y + f.ny * dq), w = c3(x - f.nx * dq, y - f.ny * dq); if (!u.ok || !w.ok) continue; v++; if (dE(u.v, w.v) > TH) ok++; } return v >= 8 ? (double)ok / v : 0.0; };
    Quad q2; bool all = quad(q2);
    if (all) for (int i = 0; i < 4; i++) if (ln[i].wide && sup2(q2[i], q2[(i + 1) % 4], ln[i]) < 0.8) { ln[i] = old(i); L4[i].has = false; }
    all = quad(q2);
    if (all) { bool nearAll = true; for (int i = 0; i < 4; i++) if (!(jsHypot(q2[i][0] - Q[i][0], q2[i][1] - Q[i][1]) <= 0.04 * std::max(W2, H2))) nearAll = false; if (nearAll) for (int i = 0; i < 4; i++) out[i] = {(q2[i][0] + 0.5) / s2 - 0.5, (q2[i][1] + 0.5) / s2 - 0.5}; }
  } catch (...) {}
  for (auto& p : out) { p[0] = clampd(p[0], 0, srcW - 1); p[1] = clampd(p[1], 0, srcH - 1); } outQ = orderQuad(out); return true;
}

bool picQuad(const Mat& rgba640, const MatFn& get512, const MatFn& get1280, int srcW, int srcH, Quad& out, std::string* kindOut, int* skipOut) {
  const double s0 = jsMin(1, 640.0 * g_covK / std::max(srcW, srcH)); LabB5 LB = labBlur5(rgba640, 512 * g_covK); const double k = LB.s * s0; std::string kind = "none"; int skip = 0; bool has = false, hasR = false; Quad r;
  std::vector<CQ> c0; for (auto& q : contourQuad(LB)) { CQ c; c.q = q; c.kind = "contour"; c0.push_back(c); } for (auto& b : blobQuads(LB)) c0.push_back(b);
  Best b = pickBest(LB, c0);
  if (b.ok && b.mn >= 0.9 && b.av >= 0.97 && agree2(b.q, c0, LB.W, LB.H)) skip = 1;
  else { hasR = coverQuad(get512(), get1280, srcW, srcH, r); std::vector<CQ> c1; if (hasR) { CQ c; for (int i = 0; i < 4; i++) c.q[i] = {r[i][0] * k, r[i][1] * k}; c.kind = "cover"; c1.push_back(c); } c1.insert(c1.end(), c0.begin(), c0.end()); b = pickBest(LB, c1); }
  if (b.ok && b.kind == "cover" && hasR) { out = r; kind = "cover"; has = true; }
  else if (b.ok) { for (int i = 0; i < 4; i++) out[i] = {b.q[i][0] / k, b.q[i][1] / k}; kind = b.kind; has = true; } else if (hasR) { out = r; kind = "cover0"; has = true; }
  if (kindOut) *kindOut = kind; if (skipOut) *skipOut = skip; return has;
}

bool picQuadSrc(const Mat& rgb, Quad& out, std::string* kind) {   // 세 크기는 브라우저 캔버스와 같은 방식(skDown)으로 줄임 → 웹과 같은 화소에서 시작. 512 · 1280 은 표지 찾기를 할 때만 만듦
  const int sw = rgb.cols, sh = rgb.rows; SkPyr pyr(rgb); auto mk = [&](double L, bool mn16) { L *= g_covK; const double s = jsMin(1, L / std::max(sw, sh)); int w = (int)jsRound(sw * s), h = (int)jsRound(sh * s); if (mn16) { w = std::max(16, w); h = std::max(16, h); } if (g_covRed == 1 && (w != sw || h != sh)) { Mat o; resize(rgb, o, Size(w, h), 0, 0, INTER_AREA); return o; } return skDown(pyr, w, h); };
  Mat a640; cvtColor(mk(640, true), a640, COLOR_RGB2RGBA); return picQuad(a640, [&]() { return mk(512, true); }, [&]() { return mk(1280, false); }, sw, sh, out, kind, nullptr);
}

// ---------------------------------------------------------------- epOutside · picWalk
struct EpOut { int odd = -1; };
static EpOut epOutside(const PicLab& lab, const Quad& Qin) {
  const double lsc = lab.sc; Quad q; for (int i = 0; i < 4; i++) q[i] = {Qin[i][0] * lsc, Qin[i][1] * lsc}; const double D = std::max(lab.W, lab.H); double cx = 0, cy = 0; for (auto& p : q) { cx = cx + p[0] / 4; cy = cy + p[1] / 4; }
  auto atL = [&](double x, double y, double* o) { const size_t i = 3 * ((size_t)jsRound(clampd(y, 0, lab.H - 1)) * lab.W + (size_t)jsRound(clampd(x, 0, lab.W - 1))); o[0] = lab.L[i] * 0.6; o[1] = lab.L[i + 1]; o[2] = lab.L[i + 2]; };
  auto med = [](std::vector<std::array<double, 3>> vs, double* o) { for (int k = 0; k < 3; k++) { std::vector<double> t; for (auto& v : vs) t.push_back(v[k]); std::sort(t.begin(), t.end()); o[k] = t[vs.size() >> 1]; } };
  std::array<double, 3> cols[4];
  for (int i = 0; i < 4; i++) { const P2 a = q[i], b = q[(i + 1) % 4]; double l = jsHypot(b[0] - a[0], b[1] - a[1]); if (!l) l = 1; double n[2] = {(a[1] - b[1]) / l, (b[0] - a[0]) / l}; const double m[2] = {(a[0] + b[0]) / 2, (a[1] + b[1]) / 2}; if ((cx - m[0]) * n[0] + (cy - m[1]) * n[1] > 0) { n[0] = -n[0]; n[1] = -n[1]; }
    std::vector<std::array<double, 3>> vs; for (double s = 0.2; s <= 0.8; s += 0.05) for (double k : {0.012, 0.02}) { double v[3]; atL(a[0] + (b[0] - a[0]) * s + n[0] * k * D, a[1] + (b[1] - a[1]) * s + n[1] * k * D, v); vs.push_back({v[0], v[1], v[2]}); }
    double o[3]; med(vs, o); cols[i] = {o[0], o[1], o[2]}; }
  double big = 0; EpOut R; int odd = -1;
  for (int i = 0; i < 4; i++) { std::vector<std::array<double, 3>> oth; for (int j = 0; j < 4; j++) if (j != i) oth.push_back(cols[j]); double mo[3]; med(oth, mo); const double v = jsHypot3(cols[i][0] - mo[0], cols[i][1] - mo[1], cols[i][2] - mo[2]); if (v > big) { big = v; odd = i; } }
  R.odd = big > 30 ? odd : -1; return R;
}

Quad picWalk(const Mat& rgb, const Quad& Q0, bool* usedOut, std::string* whyOut) {
  if (usedOut) *usedOut = false; const Quad Q = orderQuad(Q0); const int PW = rgb.cols, PH = rgb.rows; PicLab lab, labW; picLab(rgb, &lab, &labW); const double lsc = lab.sc;
  const std::vector<EpSide> s0 = epSides(lab, Q, 0, 0); const EpOut o0 = epOutside(lab, Q);
  auto nOk = [](const std::vector<EpSide>& s) { int n = 0; for (auto& f : s) if (f.ok) n++; return n; }; auto score = [&](const std::vector<EpSide>& s, const EpOut& o) { return nOk(s) + (o.odd < 0 ? 1 : 0); };
  bool bad = false; for (auto& f : s0) if (!f.ok && (!f.hasInfo || f.frac < 0.65 || f.whyCode == 5 || f.whyCode == 2 || f.whyCode == 1)) bad = true; if (o0.odd >= 0 && nOk(s0) < 4) bad = true;
  if (!bad) return Q0;
  const uint8_t* L = labW.L.data(); const int W = labW.W, H = labW.H; const double D = std::max(W, H); Quad q; for (int i = 0; i < 4; i++) q[i] = {Q[i][0] * lsc, Q[i][1] * lsc};
  typedef std::array<double, 3> V3; typedef std::array<double, 2> V2;
  auto at = [&](double x, double y) { const size_t i = 3 * ((size_t)jsRound(clampd(y, 0, H - 1)) * W + (size_t)jsRound(clampd(x, 0, W - 1))); return V3{L[i] * 0.6, (double)L[i + 1], (double)L[i + 2]}; };
  auto dist = [](const V3& a, const V3& b) { return jsHypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }; auto unit = [](V2 a) { double l = jsHypot(a[0], a[1]); if (!l) l = 1; return V2{a[0] / l, a[1] / l}; };
  double cx = 0, cy = 0; for (auto& p : q) { cx = cx + p[0] / 4; cy = cy + p[1] / 4; }
  auto inward = [&](const V2& p, const V2& dir) { V2 n = {-dir[1], dir[0]}; if ((cx - p[0]) * n[0] + (cy - p[1]) * n[1] < 0) n = {-n[0], -n[1]}; return n; };
  struct Step { double s = -1; int o = 0; V3 out{}, ins{}; bool has = false; };
  auto stepAt = [&](const V2& p, const V2& n, int w, const V3* desk) { Step R;
    for (int o = -w; o <= w; o++) { V3 ins = {0, 0, 0}, outs = {0, 0, 0};
      for (int e : {2, 3, 4}) { const V3 a = at(p[0] + n[0] * (o + e), p[1] + n[1] * (o + e)), b = at(p[0] + n[0] * (o - e), p[1] + n[1] * (o - e)); for (int k = 0; k < 3; k++) { ins[k] += a[k] / 3; outs[k] += b[k] / 3; } }
      double s = dist(ins, outs); if (desk) s -= 0.5 * jsMax(0, dist(outs, *desk) - 12); if (s > R.s) { R.s = s; R.o = o; R.out = outs; R.ins = ins; R.has = true; } }
    return R; };
  struct Fol { bool hasEnd = false; V2 end{}; bool hasDesk = false; V3 desk{}; int n = 0; };
  auto follow = [&](const V2& p, V2 dir, double maxLen, const V3* deskIn) { Fol F;
    const double h = jsMax(2, 0.004 * D); const int w = (int)jsMax(3, jsRound(0.005 * D)); V2 cur = p; double went = 0; int miss = 0; bool hasDesk = deskIn != nullptr; V3 desk{}; if (deskIn) desk = *deskIn; std::vector<double> ss; std::vector<V3> outs; std::vector<V2> pts; int n = 0;
    while (went < maxLen) {
      const V2 nn = inward(cur, dir), qp = {cur[0] + dir[0] * h, cur[1] + dir[1] * h}; went += h;
      const Step r = stepAt(qp, nn, w, hasDesk ? &desk : nullptr); bool hasMed = false; double med = 0;
      if (ss.size() >= 8) { std::vector<double> t(ss.end() - std::min((size_t)30, ss.size()), ss.end()); std::sort(t.begin(), t.end()); med = t[(size_t)std::floor(std::min((size_t)30, ss.size()) / 2.0)]; hasMed = true; }
      const double thr = hasMed && med != 0 ? jsMax(8, 0.4 * med) : 12;
      if (r.s < thr || (hasDesk && dist(r.ins, desk) < 14)) { if (++miss >= 5) break; cur = qp; continue; }
      miss = 0; const V2 np = {qp[0] + nn[0] * r.o, qp[1] + nn[1] * r.o}; pts.push_back(np);
      if (pts.size() >= 6) { const V2 a = pts[pts.size() >= 12 ? pts.size() - 12 : 0], nd = unit({np[0] - a[0], np[1] - a[1]}); if (nd[0] * dir[0] + nd[1] * dir[1] > 0.5) dir = unit({dir[0] * 0.5 + nd[0] * 0.5, dir[1] * 0.5 + nd[1] * 0.5}); }
      ss.push_back(r.s); outs.push_back(r.out); if (outs.size() >= 6) { const size_t m = std::min((size_t)15, outs.size()); for (int k = 0; k < 3; k++) { std::vector<double> t; for (size_t j = outs.size() - m; j < outs.size(); j++) t.push_back(outs[j][k]); std::sort(t.begin(), t.end()); desk[k] = t[m >> 1]; } hasDesk = true; }
      F.end = np; F.hasEnd = true; cur = np; n++;
    }
    F.hasDesk = hasDesk; F.desk = desk; F.n = n; return F; };
  int b = 0; double bf = -1; for (int i = 0; i < 4; i++) { const double f = (s0[i].hasInfo ? s0[i].frac : 0) + (s0[i].ok ? 1 : 0); if (f > bf) { bf = f; b = i; } }
  const V2 A = {q[b][0], q[b][1]}, B = {q[(b + 1) % 4][0], q[(b + 1) % 4][1]}, ab = unit({B[0] - A[0], B[1] - A[1]});
  const V2 mid = {(A[0] + B[0]) / 2, (A[1] + B[1]) / 2}, n0 = inward(mid, ab); const Step m0 = stepAt(mid, n0, (int)jsRound(0.015 * D), nullptr); const V2 M = {mid[0] + n0[0] * m0.o, mid[1] + n0[1] * m0.o};
  const Fol fa = follow(M, {-ab[0], -ab[1]}, 1.6 * D, nullptr), fb = follow(M, ab, 1.6 * D, nullptr);
  auto done = [&](const char* why) { if (whyOut) *whyOut = why; return Q0; };
  if (!fa.hasEnd || !fb.hasEnd) return done("base side lost");
  auto side = [&](const V2& E, const V2& dir0) { const V2 p0 = {E[0] + dir0[0] * 0.02 * D, E[1] + dir0[1] * 0.02 * D}, nn = inward(p0, dir0); const Step r = stepAt(p0, nn, (int)jsRound(0.015 * D), nullptr); return follow({p0[0] + nn[0] * r.o, p0[1] + nn[1] * r.o}, dir0, 1.6 * D, nullptr); };
  const V2 C = {q[(b + 2) % 4][0], q[(b + 2) % 4][1]}, Dq = {q[(b + 3) % 4][0], q[(b + 3) % 4][1]}; auto longer = [](const Fol& f1, const Fol& f2) { return f2.n > f1.n ? f2 : f1; };
  const Fol fc = longer(side(fb.end, unit({C[0] - B[0], C[1] - B[1]})), side(fb.end, n0)), fd = longer(side(fa.end, unit({Dq[0] - A[0], Dq[1] - A[1]})), side(fa.end, n0));
  auto plen = [&](const Fol& f) { return f.n * jsMax(2, 0.004 * D); }; const double base = plen(fa) + plen(fb);
  bool hce = fc.hasEnd, hde = fd.hasEnd; V2 ce = fc.end, de = fd.end;
  const bool shortC = !fc.hasEnd || plen(fc) < 0.5 * jsMax(plen(fd), 0.3 * base), shortD = !fd.hasEnd || plen(fd) < 0.5 * jsMax(plen(fc), 0.3 * base);
  if (shortC && fd.hasEnd && !shortD) { const Fol fe = side(fd.end, ab); if (fe.hasEnd && plen(fe) > 0.5 * base) { ce = fe.end; hce = true; } }
  if (shortD && fc.hasEnd && !shortC) { const Fol fe = side(fc.end, {-ab[0], -ab[1]}); if (fe.hasEnd && plen(fe) > 0.5 * base) { de = fe.end; hde = true; } }
  if (!hce || !hde) return done("side lost");
  V2 nq[4]; nq[b] = fa.end; nq[(b + 1) % 4] = fb.end; nq[(b + 2) % 4] = ce; nq[(b + 3) % 4] = de;
  Quad Q1; for (int i = 0; i < 4; i++) Q1[i] = {clampd(nq[i][0] / lsc, 0, PW - 1), clampd(nq[i][1] / lsc, 0, PH - 1)}; Q1 = orderQuad(Q1);
  const std::vector<EpSide> s1 = epSides(lab, Q1, 0, 0); const EpOut o1 = epOutside(lab, Q1);
  double ar = 0; for (int i = 0; i < 4; i++) { const P2 p = Q1[i], r = Q1[(i + 1) % 4]; ar = ar + p[0] * r[1] - r[0] * p[1]; } ar = std::fabs(ar) / 2;
  if (score(s1, o1) > score(s0, o0) && ar > 0.02 * PW * PH) { if (usedOut) *usedOut = true; return Q1; }
  return done("not better");
}
}
