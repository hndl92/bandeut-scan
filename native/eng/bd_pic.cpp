// 그림·표지 쪽 - 웹 엔진 1:1 (설명은 bd_pic.h)
#include "bd_pic.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <cmath>
#include <map>
namespace bd {
using namespace cv;

void picLab(const Mat& rgb, PicLab* lab, PicLab* labW) {
  const double lsc = jsMin(1, 1000.0 / std::max(rgb.cols, rgb.rows)); Mat smc; resize(rgb, smc, Size(0, 0), lsc, lsc, INTER_AREA);
  Mat blr; GaussianBlur(smc, blr, Size(3, 3), 0); Mat labM; cvtColor(blr, labM, COLOR_RGB2Lab);
  if (lab) { CV_Assert(labM.isContinuous()); lab->L.assign(labM.data, labM.data + labM.total() * 3); lab->W = labM.cols; lab->H = labM.rows; lab->sc = lsc; }
  if (labW) { Mat lbM; GaussianBlur(labM, lbM, Size(9, 9), 0); CV_Assert(lbM.isContinuous()); labW->L.assign(lbM.data, lbM.data + lbM.total() * 3); labW->W = lbM.cols; labW->H = lbM.rows; labW->sc = lsc; }
}

std::vector<std::vector<EpCand>> epCands(const PicLab& lab, const Quad& corners) {
  const uint8_t* L = lab.L.data(); const int W = lab.W, H = lab.H; const double sc = lab.sc, D = std::max(W, H); Quad Q; for (int i = 0; i < 4; i++) Q[i] = {corners[i][0] * sc, corners[i][1] * sc};
  std::vector<std::vector<EpCand>> out;
  auto px = [&](double x, double y, double* o) { const size_t i = 3 * ((size_t)jsRound(clampd(y, 0, H - 1)) * W + (size_t)jsRound(clampd(x, 0, W - 1))); o[0] = L[i] * 0.6; o[1] = L[i + 1]; o[2] = L[i + 2]; };
  double cx = 0, cy = 0; for (int i = 0; i < 4; i++) { cx = cx + Q[i][0] / 4; cy = cy + Q[i][1] / 4; } const int r = (int)jsRound(0.045 * D);
  for (int i = 0; i < 4; i++) {
    const P2 a = Q[i], b = Q[(i + 1) % 4]; double len = jsHypot(b[0] - a[0], b[1] - a[1]); if (!len) len = 1; const double d[2] = {(b[0] - a[0]) / len, (b[1] - a[1]) / len};
    double n[2] = {-d[1], d[0]}; if ((cx - a[0]) * n[0] + (cy - a[1]) * n[1] < 0) { n[0] = -n[0]; n[1] = -n[1]; }
    std::vector<EpCand> side;
    for (int k = 1; k < 60; k++) {
      const double sv = k / 60.0, p[2] = {a[0] + d[0] * sv * len, a[1] + d[1] * sv * len}; std::vector<std::array<double, 3>> prof;
      for (int o = -r - 5; o <= r + 5; o++) { std::array<double, 3> c = {0, 0, 0};
        for (double t : {-1.5, 0.0, 1.5}) { double v[3]; px(p[0] + d[0] * t + n[0] * o, p[1] + d[1] * t + n[1] * o, v); c[0] += v[0] / 3; c[1] += v[1] / 3; c[2] += v[2] / 3; } prof.push_back(c); }
      std::vector<float> st(2 * r + 1);
      for (int o = -r; o <= r; o++) { const int j = o + r + 5; double s2 = 0;
        for (int c = 0; c < 3; c++) { const double ins = (prof[j + 2][c] + prof[j + 3][c] + prof[j + 4][c]) / 3, outs = (prof[j - 2][c] + prof[j - 3][c] + prof[j - 4][c]) / 3; s2 += jsPow(ins - outs, 2); } st[o + r] = (float)std::sqrt(s2); }
      struct Pk { double o, w; }; std::vector<Pk> pk;
      for (int j = 1; j < 2 * r; j++) if (st[j] >= 8 && st[j] >= st[j - 1] && st[j] > st[j + 1]) { bool top = true; for (int q = std::max(0, j - 4); q <= std::min(2 * r, j + 4); q++) if (st[q] > st[j]) top = false;
        if (top) { const double den = (double)st[j - 1] - 2 * (double)st[j] + (double)st[j + 1], sub = den < 0 ? 0.5 * ((double)st[j - 1] - (double)st[j + 1]) / den : 0; pk.push_back({j - r + sub, (double)st[j]}); } }
      std::stable_sort(pk.begin(), pk.end(), [](const Pk& x, const Pk& y) { return y.w < x.w; });
      for (size_t q = 0; q < pk.size() && q < 3; q++) side.push_back({k, sv, (p[0] + n[0] * pk[q].o) / sc, (p[1] + n[1] * pk[q].o) / sc, pk[q].w});
    }
    out.push_back(side);
  }
  return out;
}

bool epQuad2(const std::vector<std::array<double, 2>>& pts, double out[3]) {
  double s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (auto& p : pts) { const double s = p[0], o = p[1], q = s * s; s0++; s1 += s; s2 += q; s3 += q * s; s4 += q * q; y0 += o; y1 += o * s; y2 += o * q; }
  double A[3][4] = {{s0, s1, s2, y0}, {s1, s2, s3, y1}, {s2, s3, s4, y2}}; int ord[3] = {0, 1, 2};
  for (int i = 0; i < 3; i++) { int p = i; for (int r = i + 1; r < 3; r++) if (std::fabs(A[ord[r]][i]) > std::fabs(A[ord[p]][i])) p = r; std::swap(ord[i], ord[p]); if (std::fabs(A[ord[i]][i]) < 1e-12) return false;
    for (int r = 0; r < 3; r++) if (r != i) { const double f = A[ord[r]][i] / A[ord[i]][i]; for (int c = i; c < 4; c++) A[ord[r]][c] -= f * A[ord[i]][c]; } }
  for (int i = 0; i < 3; i++) out[i] = A[ord[i]][3] / A[ord[i]][i]; return true;
}

EpSide epSmooth(const std::vector<EpPt>& cands, double D, double Ls) {
  EpSide R; std::vector<EpPt> use; for (auto& p : cands) if (p.s >= 0.12 && p.s <= 0.88) use.push_back(p);
  std::vector<int> ks; std::vector<std::vector<const EpPt*>> byK; { std::map<int, int> idx; for (auto& p : use) { auto it = idx.find(p.k); if (it == idx.end()) { idx[p.k] = (int)byK.size(); ks.push_back(p.k); byK.push_back({}); it = idx.find(p.k); } byK[it->second].push_back(&p); } }
  const int nK = 45; if ((int)ks.size() < 20) { R.why = "edge not seen"; R.whyCode = 1; return R; }
  const double tol = 0.0015 * D; auto at = [](const double* c, double s) { return c[0] + c[1] * s + c[2] * s * s; };
  struct Pick { std::vector<const EpPt*> inl; double score = 0; };
  auto pick = [&](const double* c) { Pick P; for (auto& ps : byK) { const EpPt* best = nullptr; double bd = tol; for (const EpPt* p : ps) { const double dd = std::fabs(p->o - at(c, p->s)); if (dd <= bd) { bd = dd; best = p; } } if (best) { P.inl.push_back(best); P.score += jsMin(best->w, 30); } } return P; };
  int32_t seed = 12345; auto rnd = [&]() { seed = toInt32((double)seed * 1103515245.0 + 12345.0) & 0x7fffffff; return seed / (double)0x7fffffff; };
  std::vector<const EpPt*> third[3]; for (auto& p : use) { if (p.s < 0.37) third[0].push_back(&p); if (p.s >= 0.37 && p.s <= 0.63) third[1].push_back(&p); if (p.s > 0.63) third[2].push_back(&p); }
  if (third[0].empty() || third[1].empty() || third[2].empty()) { R.why = "one side"; R.whyCode = 2; return R; }
  bool has = false; double bc[3] = {0, 0, 0}; Pick bp;
  for (int it = 0; it < 400; it++) { std::vector<std::array<double, 2>> tri; for (int t = 0; t < 3; t++) { const EpPt* p = third[t][(size_t)std::floor(rnd() * third[t].size())]; tri.push_back({p->s, p->o}); }
    double c[3]; if (!epQuad2(tri, c)) continue; if (std::fabs(c[2]) / 4 > 0.06 * Ls) continue; Pick r = pick(c); if (!has || r.score > bp.score) { has = true; bc[0] = c[0]; bc[1] = c[1]; bc[2] = c[2]; bp = std::move(r); } }
  if (!has) { R.why = "fit failed"; R.whyCode = 3; return R; }
  double c[3] = {bc[0], bc[1], bc[2]}; std::vector<const EpPt*> inl = bp.inl;
  for (int it = 0; it < 3; it++) { std::vector<std::array<double, 2>> pts; for (const EpPt* p : inl) pts.push_back({p->s, p->o}); double c2[3]; if (!epQuad2(pts, c2)) break; c[0] = c2[0]; c[1] = c2[1]; c[2] = c2[2]; inl = pick(c).inl; if (inl.size() < 12) break; }
  const double frac = (double)inl.size() / nK; double span = 0; if (!inl.empty()) { double mx = -INFINITY, mn = INFINITY; for (const EpPt* p : inl) { mx = jsMax(mx, p->s); mn = jsMin(mn, p->s); } span = mx - mn; }
  const double ends = jsMax(std::fabs(at(c, 0)), std::fabs(at(c, 1)));
  R.hasInfo = true; R.frac = jsToFixed(frac, 2); R.span = jsToFixed(span, 2); R.sag = jsToFixed(-c[2] / 4 / Ls * 100, 2);
  if (frac < 0.75) { R.why = "steps"; R.whyCode = 4; return R; } if (span < 0.6) { R.why = "one side"; R.whyCode = 2; return R; } if (ends > 0.045 * D) { R.why = "too big"; R.whyCode = 5; return R; }
  R.ok = true; R.c[0] = c[0]; R.c[1] = c[1]; R.c[2] = c[2]; return R;
}

static void persp(const Quad& from, const Quad& to, double m[9]) { Point2f s[4], d[4]; for (int i = 0; i < 4; i++) { s[i] = Point2f((float)from[i][0], (float)from[i][1]); d[i] = Point2f((float)to[i][0], (float)to[i][1]); } Mat M = getPerspectiveTransform(s, d); for (int i = 0; i < 9; i++) m[i] = ((const double*)M.data)[i]; }

std::vector<EpSide> epSides(const PicLab& lab, const Quad& Q, int W0, int H0) {
  auto d = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); };
  const double w0 = (d(Q[0], Q[1]) + d(Q[3], Q[2])) / 2, h0 = (d(Q[0], Q[3]) + d(Q[1], Q[2])) / 2, sc = W0 ? 1 : 1400 / jsMax(w0, h0); const int W = W0 ? W0 : (int)jsRound(w0 * sc), H = H0 ? H0 : (int)jsRound(h0 * sc); const double D = std::max(W, H);
  double m[9]; persp(Q, Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}}, m);
  auto fw = [&](double x, double y, double* o) { const double z = m[6] * x + m[7] * y + m[8]; o[0] = (m[0] * x + m[1] * y + m[2]) / z; o[1] = (m[3] * x + m[4] * y + m[5]) / z; };
  const auto tr = epCands(lab, Q); std::vector<EpSide> out;
  for (int side = 0; side < 4; side++) { std::vector<EpPt> pts; for (auto& p : tr[side]) { double XY[2]; fw(p.px, p.py, XY); const double X = XY[0], Y = XY[1]; double s, o;
      if (side == 0) { s = X / (W - 1); o = Y; } else if (side == 1) { s = Y / (H - 1); o = X - (W - 1); } else if (side == 2) { s = X / (W - 1); o = Y - (H - 1); } else { s = Y / (H - 1); o = X; } pts.push_back({p.k, s, o, p.w}); }
    out.push_back(epSmooth(pts, D, side % 2 ? H - 1 : W - 1)); }
  return out;
}

struct Shape { std::vector<double> xs, zs; double Lp = 0; };
struct Bend { bool ok = false, alongX = false; double a = 0, b = 0; Shape S; std::vector<double> rest[4]; bool hasRest[4] = {false, false, false, false}; int N = 200; double fit = 0, sag = 0; double h1[3], h2[3], h3[3], nr[3], sc = 1, f = 1, cx = 0, cy = 0;
  void P(double xr, double yr, double z, double* o) const { const double X = h3[0] + xr * h1[0] + yr * h2[0] + z * sc * nr[0], Y = h3[1] + xr * h1[1] + yr * h2[1] + z * sc * nr[1], Z = h3[2] + xr * h1[2] + yr * h2[2] + z * sc * nr[2]; o[0] = f * X / Z + cx; o[1] = f * Y / Z + cy; } };
static Bend epBend(const std::vector<EpSide>& sides, const double* n, const double* m, int W, int H, int PW, int PH, double f) {
  Bend B; auto sg = [&](int i) { return sides[i].ok ? std::fabs(sides[i].c[2]) / 4 / (i % 2 ? H - 1 : W - 1) : 0.0; };
  const bool alongX = jsMax(sg(0), sg(2)) >= jsMax(sg(1), sg(3)); std::vector<int> use; for (int i : (alongX ? std::array<int, 2>{0, 2} : std::array<int, 2>{1, 3})) if (sides[i].ok) use.push_back(i); if (use.empty()) return B;
  const double cx = PW / 2.0, cy = PH / 2.0; auto col = [&](int j, double* o) { o[0] = (n[j] - cx * n[6 + j]) / f; o[1] = (n[3 + j] - cy * n[6 + j]) / f; o[2] = n[6 + j]; };
  B.alongX = alongX; B.f = f; B.cx = cx; B.cy = cy; col(0, B.h1); col(1, B.h2); col(2, B.h3); const double* h1 = B.h1; const double* h2 = B.h2;
  const double cr[3] = {h1[1] * h2[2] - h1[2] * h2[1], h1[2] * h2[0] - h1[0] * h2[2], h1[0] * h2[1] - h1[1] * h2[0]}, cl = jsHypot3(cr[0], cr[1], cr[2]); for (int i = 0; i < 3; i++) B.nr[i] = cr[i] / cl;
  const double L = alongX ? W - 1 : H - 1; B.sc = alongX ? jsHypot3(h1[0], h1[1], h1[2]) : jsHypot3(h2[0], h2[1], h2[2]); const int N = 200; B.N = N;
  auto shape = [&](double a, double b) { Shape S; std::vector<double> I(N + 1, 0.0), z(N + 1, 0.0); double pg = 0;
    for (int k = 0; k <= N; k++) { const double t = (double)k / N, d = (1 - 2 * t) * (a + b * (2 * t - 1)) + 2 * b * t * (1 - t), g = std::sqrt(jsMax(0, 1 - d * d)); if (k) I[k] = I[k - 1] + (g + pg) / 2 / N; pg = g; z[k] = t * (1 - t) * (a + b * (2 * t - 1)); }
    const double Lp = L / I[N]; S.xs.resize(N + 1); S.zs.resize(N + 1); for (int k = 0; k <= N; k++) { S.xs[k] = I[k] * Lp; S.zs[k] = z[k] * Lp; } S.Lp = Lp; return S; };
  auto fw = [](const double* h, double x, double y, double* o) { const double z = h[6] * x + h[7] * y + h[8]; o[0] = (h[0] * x + h[1] * y + h[2]) / z; o[1] = (h[3] * x + h[4] * y + h[5]) / z; };
  auto edge = [&](const Shape& S, int i, int k, double* o) { const double al = S.xs[k], xr = alongX ? al : (i == 1 ? W - 1 : 0), yr = alongX ? (i == 0 ? 0 : H - 1) : al; double p[2], q[2]; B.P(xr, yr, S.zs[k], p); fw(m, p[0], p[1], q);
    if (alongX) { o[0] = q[0] / (W - 1); o[1] = q[1] - yr; } else { o[0] = q[1] / (H - 1); o[1] = q[0] - xr; } };
  auto resid = [&](double a, double b) { const Shape S = shape(a, b); std::vector<double> r; for (int i : use) for (int k = 20; k <= 180; k += 8) { double e[2]; edge(S, i, k, e); const double* c = sides[i].c; r.push_back(e[1] - c[2] * (e[0] * e[0] - e[0])); } return r; };
  double a = 0, b = 0;
  for (int it = 0; it < 8; it++) { const std::vector<double> r0 = resid(a, b); const double e = 1e-3; const std::vector<double> ra = resid(a + e, b), rb = resid(a, b + e); double Jaa = 1e-9, Jab = 0, Jbb = 1e-6, ga = 0, gb = 0;
    for (size_t k = 0; k < r0.size(); k++) { const double ja = (ra[k] - r0[k]) / e, jb = (rb[k] - r0[k]) / e; Jaa += ja * ja; Jab += ja * jb; Jbb += jb * jb; ga += ja * r0[k]; gb += jb * r0[k]; }
    const double det = Jaa * Jbb - Jab * Jab; if (std::fabs(det) < 1e-12) break; a -= (Jbb * ga - Jab * gb) / det; b -= (Jaa * gb - Jab * ga) / det; a = clampd(a, -0.4, 0.4); b = clampd(b, -0.3, 0.3); }
  B.S = shape(a, b); const std::vector<double> r = resid(a, b); double q = 0; for (double v : r) q = q + v * v; const double rms = std::sqrt(q / r.size());
  for (int i = 0; i < 4; i++) { if (!sides[i].ok) continue; const double* c = sides[i].c; auto obs = [&](double s) { return c[0] + c[1] * s + c[2] * s * s; }; const bool isProf = alongX ? i % 2 == 0 : i % 2 == 1; B.hasRest[i] = true; B.rest[i].resize(21);
    if (!isProf) { for (int k = 0; k < 21; k++) B.rest[i][k] = obs(k / 20.0); continue; }
    std::vector<std::array<double, 2>> pts; for (int k = 0; k <= N; k += 4) { double e[2]; edge(B.S, i, k, e); pts.push_back({e[0], e[1]}); }
    for (int k = 0; k < 21; k++) { const double s = k / 20.0; size_t j = 0; while (j + 2 < pts.size() && pts[j + 1][0] < s) j++; const double t = clampd((s - pts[j][0]) / jsMax(pts[j + 1][0] - pts[j][0], 1e-9), 0, 1); B.rest[i][k] = obs(s) - (pts[j][1] * (1 - t) + pts[j + 1][1] * t); } }
  B.ok = true; B.a = a; B.b = b; B.fit = rms / std::max(W, H) * 100; B.sag = a / 4 * 100; return B;
}

PicFlat picFlatMap(const Mat& rgb, const Quad& Q, int W, int H, double f35) {
  PicFlat R; const int PW = rgb.cols, PH = rgb.rows; const double f = ((f35 != 0 && f35 == f35) ? f35 : 25) / 43.27 * jsHypot(PW, PH), D = std::max(W, H); PicLab lab; picLab(rgb, &lab, nullptr);
  const Quad dst{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}}; double m[9], n[9]; persp(Q, dst, m); persp(dst, Q, n);
  R.sides = epSides(lab, Q, W, H); const std::vector<EpSide>& sides = R.sides;
  auto at = [&](int i, double s) { const EpSide& g = sides[i]; return g.ok ? g.c[0] + g.c[1] * s + g.c[2] * s * s : 0.0; };
  double big = 0; for (int i = 0; i < 4; i++) for (int k = 0; k <= 20; k++) big = jsMax(big, std::fabs(at(i, k / 20.0)));
  bool bent = false; for (auto& g : sides) if (g.ok && std::fabs(g.sag) >= 1.0) bent = true;
  if (!bent || big < 0.0015 * D) return R;
  const Bend bf = epBend(sides, n, m, W, H, PW, PH, f); if (!bf.ok || bf.fit > 0.3) { R.why = "no fit"; return R; }
  R.MX = Mat(H, W, CV_32FC1); R.MY = Mat(H, W, CV_32FC1); float* mx = (float*)R.MX.data; float* my = (float*)R.MY.data;
  auto tab = [&](int i, double s) { if (!bf.hasRest[i]) return 0.0; const std::vector<double>& v = bf.rest[i]; const double q = clampd(s, 0, 1) * 20; const int k = (int)jsMin(19, std::floor(q)); const double r = q - k; return v[k] * (1 - r) + v[k + 1] * r; };
  auto lut = [&](const std::vector<double>& arr, double t) { const double q = clampd(t, 0, 1) * bf.N; const int k = (int)jsMin(bf.N - 1, std::floor(q)); const double r = q - k; return arr[k] * (1 - r) + arr[k + 1] * r; };
  std::vector<float> tu(W), bu(W), ax(W, 0.f), az(W, 0.f);
  for (int x = 0; x < W; x++) { const double u = (double)x / (W - 1); tu[x] = (float)tab(0, u); bu[x] = (float)tab(2, u); if (bf.alongX) { ax[x] = (float)lut(bf.S.xs, u); az[x] = (float)lut(bf.S.zs, u); } }
  parRange(H, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { const double v = (double)y / (H - 1), lv = tab(3, v), rv = tab(1, v), yy = bf.alongX ? y : lut(bf.S.xs, v), zz = bf.alongX ? 0 : lut(bf.S.zs, v); const size_t row = (size_t)y * W;   // (줄마다 서로 안 기댐 - 여러 코어)
    for (int x = 0; x < W; x++) { const double u = (double)x / (W - 1); double q[2]; bf.P((bf.alongX ? (double)ax[x] : x) + (1 - u) * lv + u * rv, yy + (1 - v) * (double)tu[x] + v * (double)bu[x], bf.alongX ? (double)az[x] : zz, q); mx[row + x] = (float)q[0]; my[row + x] = (float)q[1]; } } });
  R.has = true; R.apply = true; R.sag = jsToFixed(bf.sag, 2); R.fit = jsToFixed(bf.fit, 3); return R;
}
}
