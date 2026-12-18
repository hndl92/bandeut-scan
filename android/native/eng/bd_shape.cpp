#include "bd_shape.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <cstring>
namespace bd {
using namespace cv;
static const double PI = 3.141592653589793;
static Mat f32Mat(const VF& a, int rows, int cols) { Mat m(rows, cols, CV_32F); memcpy(m.data, a.data(), a.size() * 4); return m; }
static inline double sq(double v) { return v * v; }
static inline double jsSign(double v) { return v > 0 ? 1 : v < 0 ? -1 : v; }
static inline double p3(double v) { return jsPow(v, 3); }                                           // JS v ** 3

bool wobble(const std::vector<Curve>& curves, VD& v) {
  v.clear();
  for (auto& g : curves) { if (g.p.size() < 5) continue; const Poly f = polyfit(g.p, g.c, 1); VD r(g.c.size()); for (size_t i = 0; i < r.size(); i++) r[i] = g.c[i] - f(g.p[i]); v.push_back(percentile(r, 97) - percentile(r, 3)); }
  return !v.empty();
}
Row stageRow(const Det& d) {
  Row row; const std::vector<Curve>* L[3] = {&d.rulesH, &d.rulesV, &d.tlines}; RowK* K[3] = {&row.h, &row.v, &row.t};
  for (int k = 0; k < 3; k++) { VD w; if (!wobble(*L[k], w)) continue; K[k]->has = true; K[k]->n = (double)w.size(); K[k]->med = median(w);
    if (k == 2) K[k]->max = percentile(w, 90); else { double m = -INFINITY; for (double x : w) m = jsMax(m, x); K[k]->max = m; } }
  return row;
}
std::vector<Curve> longLines(const Det& d, int W) { std::vector<Curve> o; for (auto& g : d.tlines) if (g.p.size() >= 4 && g.p.back() - g.p[0] > 0.12 * W) o.push_back(g); return o; }
std::vector<Curve> finishText(const std::vector<Curve>& tl) { std::vector<Curve> o; for (auto& g : tl) if (g.hasBase) { Curve q; q.p = g.p; q.c = g.base; q.weak = 2; o.push_back(std::move(q)); } return o; }
double percentile256(const VD& arr, double q) {
  const size_t n = arr.size(); if (!n) return 0; if (n < 4096) return percentile(arr, q);
  const double pos = (n - 1) * q / 100, lo = std::floor(pos), hi = std::ceil(pos); std::vector<int> cnt(257, 0);
  auto bin = [](double v) { return v < 0 ? 0 : v >= 256 ? 256 : toInt32(v); };
  for (size_t i = 0; i < n; i++) cnt[bin(arr[i])]++;
  auto at = [&](double rr) { const long r = (long)rr; int b = 0; long s = 0; while (s + cnt[b] <= r) s += cnt[b++]; VD v; v.reserve(cnt[b]); for (size_t i = 0; i < n; i++) if (bin(arr[i]) == b) v.push_back(arr[i]); std::sort(v.begin(), v.end()); return v[r - s]; };
  const double a = at(lo), b = hi == lo ? a : at(hi); return a + (b - a) * (pos - lo);
}
M3 inv3(const M3& m) {
  const double a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8], A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return {A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det};
}
M3 mul3(const M3& A, const M3& B) { M3 C; for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; return C; }
bool metricAspect(const double q[4][2], double PW, double PH, double f35, double& out) {
  typedef std::array<double, 3> V3; auto h3 = [](const double* p) { return V3{p[0], p[1], 1}; };
  auto cr = [](const V3& a, const V3& b) { return V3{a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]}; }; auto dt = [](const V3& a, const V3& b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
  const V3 m1 = h3(q[0]), m2 = h3(q[1]), m3 = h3(q[3]), m4 = h3(q[2]);
  const double k2 = dt(cr(m1, m4), m3) / dt(cr(m2, m4), m3), k3 = dt(cr(m1, m4), m2) / dt(cr(m3, m4), m2);
  V3 n2, n3; for (int i = 0; i < 3; i++) { n2[i] = k2 * m2[i] - m1[i]; n3[i] = k3 * m3[i] - m1[i]; }
  const double f = (f35 > 8 && f35 < 300 ? f35 : 25) / 43.27 * jsHypot(PW, PH), u0 = PW / 2, v0 = PH / 2;
  auto qq = [&](const V3& n) { const double x = (n[0] - u0 * n[2]) / f, y = (n[1] - v0 * n[2]) / f; return x * x + y * y + n[2] * n[2]; };
  const double r = std::sqrt(qq(n2) / qq(n3)); if (std::isfinite(r) && r > 0) { out = r; return true; } return false;
}
VD cholSolve(VD& A, const VD& b, int N) {
  for (int j = 0; j < N; j++) {
    const size_t oj = (size_t)j * N;
    double s = A[oj + j]; for (int k = 0; k < j; k++) { const double v = A[oj + k]; s -= v * v; }
    const double d = std::sqrt(jsMax(s, 1e-12)); A[oj + j] = d;
    for (int i = j + 1; i < N; i++) { const size_t oi = (size_t)i * N; double v = A[oi + j]; for (int k = 0; k < j; k++) v -= A[oi + k] * A[oj + k]; A[oi + j] = v / d; }
  }
  VD y(N);
  for (int i = 0; i < N; i++) { const size_t oi = (size_t)i * N; double v = b[i]; for (int k = 0; k < i; k++) v -= A[oi + k] * y[k]; y[i] = v / A[oi + i]; }
  for (int i = N - 1; i >= 0; i--) { double v = y[i]; for (int k = i + 1; k < N; k++) v -= A[(size_t)k * N + i] * y[k]; y[i] = v / A[(size_t)i * N + i]; }
  return y;
}
bool refineFrame(const Det& d, int W, int H, M3& out) {
  const double s = std::max(W, H) / 2.0, cx = W / 2.0, cy = H / 2.0; struct Ob { bool hor; double w; std::vector<std::array<double, 2>> pts; }; std::vector<Ob> obs;
  auto take = [&](const Curve& g, double w, bool hor) { const int n = (int)g.p.size(), m = std::min(n, 40); Ob o; o.hor = hor; o.w = w / m;
    for (int j = 0; j < m; j++) { const int i = (int)std::floor((double)j * (n - 1) / std::max(1, m - 1)); const double X = hor ? g.p[i] : g.c[i], Y = hor ? g.c[i] : g.p[i]; o.pts.push_back({(X - cx) / s, (Y - cy) / s}); }
    obs.push_back(std::move(o)); };
  for (auto& g : d.rulesH) if (g.p.size() >= 10 && g.p.back() - g.p[0] >= 0.2 * W) take(g, 3, true);
  const int nRH = (int)obs.size();
  for (auto& g : d.tlines) if (g.p.size() >= 10 && g.p.back() - g.p[0] >= 0.2 * W) take(g, 1, true);
  const int nH = (int)obs.size();
  for (auto& g : d.rulesV) if (g.p.size() >= 10 && g.p.back() - g.p[0] >= 0.15 * H) take(g, 3, false);
  const int nV = (int)obs.size() - nH;
  if (nH < 4) return false;
  const int K = (int)obs.size(), N = 4 + K; struct Rw { double v[4]; int k; double r, w; }; std::vector<Rw> rows;
  for (int k = 0; k < K; k++) { const Ob& o = obs[k]; for (auto& pt : o.pts) { const double x = pt[0], y = pt[1]; if (o.hor) rows.push_back({{0, x, -x * y, -y * y}, k, -y, o.w}); else rows.push_back({{y, 0, -x * x, -x * y}, k, -x, o.w}); } }
  VD rw(rows.size(), 1.0), sol;
  for (int it = 0; it < 5; it++) {
    VD A((size_t)N * N, 0.0), rhs(N, 0.0);
    for (size_t i = 0; i < rows.size(); i++) { const Rw& r = rows[i]; const double w = r.w * rw[i]; const int idx[5] = {0, 1, 2, 3, 4 + r.k}; const double val[5] = {r.v[0], r.v[1], r.v[2], r.v[3], -1};
      for (int p = 0; p < 5; p++) { rhs[idx[p]] += w * val[p] * r.r; for (int q = 0; q < 5; q++) A[(size_t)idx[p] * N + idx[q]] += w * val[p] * val[q]; } }
    double tw = 0; for (auto& r : rows) tw = tw + r.w;
    const double pa = nV >= 2 ? 0 : 50 * tw; A[0] += pa; A[1] += pa; A[N] += pa; A[N + 1] += pa;
    if (nV < 2) A[3 * N + 3] += 50 * tw;
    if (nRH < 3) A[2 * N + 2] += 50 * tw;
    for (int i = 0; i < 4; i++) A[(size_t)i * N + i] += 1e-4 * tw;
    sol = cholSolve(A, rhs, N);
    VD res(rows.size()), ar(rows.size()); for (size_t i = 0; i < rows.size(); i++) { const Rw& r = rows[i]; double v = -sol[4 + r.k]; for (int p = 0; p < 4; p++) v += sol[p] * r.v[p]; res[i] = (v - r.r) * s; ar[i] = std::fabs(res[i]); }
    const double sg = 1.4826 * median(ar) + 0.5;
    for (size_t i = 0; i < rows.size(); i++) rw[i] = 1 / std::sqrt(1 + sq(res[i] / (2.5 * sg)));
  }
  const double a = sol[0], b = sol[1], g = sol[2], h = sol[3], lim = jsTan(3 * PI / 180);
  if (!(std::fabs(a) <= lim && std::fabs(b) <= lim) || std::fabs(g) > 0.08 || std::fabs(h) > 0.08) return false;
  double most = 0; const double cs[4][2] = {{-W / 2.0, -H / 2.0}, {W / 2.0, -H / 2.0}, {W / 2.0, H / 2.0}, {-W / 2.0, H / 2.0}};
  for (auto& c : cs) { const double x = c[0] / s, y = c[1] / s, dd = 1 + g * x + h * y, u = (x + a * y) / dd, v = (b * x + y) / dd; most = jsMax(most, jsHypot(u - x, v - y) * s); }
  if (most < 2) return false;
  const M3 T = {s, 0, cx, 0, s, cy, 0, 0, 1}, Ti = {1 / s, 0, -cx / s, 0, 1 / s, -cy / s, 0, 0, 1};
  out = mul3(T, mul3(M3{1, a, 0, b, 1, 0, g, h, 1}, Ti)); return true;
}
static inline void polyBasis(double u, double v, bool horizontal, double* b) {
  if (horizontal) { b[0] = u; b[1] = u * u; b[2] = u * u * u; b[3] = u * v; b[4] = u * u * v; b[5] = u * v * v; } else { b[0] = v; b[1] = v * v; b[2] = v * v * v; b[3] = u * v; b[4] = u * v * v; b[5] = u * u * v; }
}
bool fitPoly(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, double px, PolyM& out) {
  if ((int)guides.size() < (horizontal ? 3 : 2)) return false;
  const int NB = 6, K = (int)guides.size(), N = NB + K; struct Rw { double b[6]; int k; double c, bw; }; std::vector<Rw> rows;
  for (int k = 0; k < K; k++) { const Curve& g = guides[k]; const int n = (int)g.p.size(), m = std::min(n, 60);
    for (int j = 0; j < m; j++) { const int i = m == 1 ? 0 : (int)std::floor((double)j * (n - 1) / (m - 1)); const double x = horizontal ? g.p[i] : g.c[i], y = horizontal ? g.c[i] : g.p[i];
      Rw r; polyBasis(2 * x / W - 1, 2 * y / H - 1, horizontal, r.b); r.k = k; r.c = g.c[i]; r.bw = g.txt ? 1 : 3; rows.push_back(r); } }
  VD w(rows.size(), 1.0), sol;
  for (int it = 0; it < 5; it++) {
    VD A((size_t)N * N, 0.0), rhs(N, 0.0);
    for (size_t ri = 0; ri < rows.size(); ri++) { const Rw& r = rows[ri]; const double w2 = w[ri] * w[ri] * r.bw; const int idx[7] = {0, 1, 2, 3, 4, 5, NB + r.k}; const double val[7] = {r.b[0], r.b[1], r.b[2], r.b[3], r.b[4], r.b[5], 1};
      for (int a = 0; a < 7; a++) { rhs[idx[a]] += w2 * val[a] * r.c; for (int c = 0; c < 7; c++) A[(size_t)idx[a] * N + idx[c]] += w2 * val[a] * val[c]; } }
    for (int i = 0; i < NB; i++) A[(size_t)i * N + i] += 1e-3 * rows.size();
    sol = cholSolve(A, rhs, N);
    VD res(rows.size()), ar(rows.size()); for (size_t i = 0; i < rows.size(); i++) { const Rw& r = rows[i]; double v = sol[NB + r.k]; for (int a = 0; a < NB; a++) v += sol[a] * r.b[a]; res[i] = r.c - v; ar[i] = std::fabs(res[i]); }
    const double sg = 1.4826 * median(ar) + 0.3 * px;
    for (size_t i = 0; i < rows.size(); i++) w[i] = 1 / std::sqrt(1 + sq(res[i] / (2.5 * sg)));
  }
  double xmin = INFINITY, xmax = -INFINITY, ymin = INFINITY, ymax = -INFINITY;
  for (auto& g : guides) for (size_t i = 0; i < g.p.size(); i++) { const double x = horizontal ? g.p[i] : g.c[i], y = horizontal ? g.c[i] : g.p[i]; xmin = jsMin(xmin, x); xmax = jsMax(xmax, x); ymin = jsMin(ymin, y); ymax = jsMax(ymax, y); }
  for (int i = 0; i < NB; i++) out.coef[i] = sol[i]; out.horizontal = horizontal; out.xmin = xmin; out.xmax = xmax; out.ymin = ymin; out.ymax = ymax; return true;
}
static void taperF(VF& F, int W, int H, double xmin, double xmax, double ymin, double ymax) {
  VF ty(H), tx(W);
  for (int y = 0; y < H; y++) ty[y] = (float)(y < ymin ? clampd(y / jsMax(1, ymin), 0, 1) : y > ymax ? clampd((H - 1 - y) / jsMax(1, H - 1 - ymax), 0, 1) : 1);
  for (int x = 0; x < W; x++) tx[x] = (float)(x < xmin ? clampd(x / jsMax(1, xmin), 0, 1) : x > xmax ? clampd((W - 1 - x) / jsMax(1, W - 1 - xmax), 0, 1) : 1);
  for (int y = 0; y < H; y++) { const size_t o = (size_t)y * W; const double a = ty[y]; for (int x = 0; x < W; x++) F[o + x] = (float)(F[o + x] * (a * tx[x])); }
}
VF polyField(const PolyM& m, int W, int H) {
  VF F((size_t)W * H); double b[6];
  for (int y = 0; y < H; y++) { const double v = 2 * clampd(y, m.ymin, m.ymax) / H - 1; for (int x = 0; x < W; x++) { polyBasis(2 * clampd(x, m.xmin, m.xmax) / W - 1, v, m.horizontal, b); double s = 0; for (int a = 0; a < 6; a++) s += m.coef[a] * b[a]; F[(size_t)y * W + x] = (float)s; } }
  if (m.horizontal) { const int x0 = std::max(0, toInt32(m.xmin)), x1 = (int)jsMin(W - 1, std::ceil(m.xmax)); for (int y = 0; y < H; y++) { const size_t o = (size_t)y * W; double a = 0; int n = 0; for (int x = x0; x <= x1; x += 2) { a += F[o + x]; n++; } a /= std::max(1, n); for (int x = 0; x < W; x++) F[o + x] = (float)(F[o + x] - a); } }
  else { const int y0 = std::max(0, toInt32(m.ymin)), y1 = (int)jsMin(H - 1, std::ceil(m.ymax)); VD g(W, 0.0); int n = 0; for (int y = y0; y <= y1; y += 2) { const size_t o = (size_t)y * W; for (int x = 0; x < W; x++) g[x] += F[o + x]; n++; } for (int y = 0; y < H; y++) { const size_t o = (size_t)y * W; for (int x = 0; x < W; x++) F[o + x] = (float)(F[o + x] - g[x] / std::max(1, n)); } }
  taperF(F, W, H, m.xmin, m.xmax, m.ymin, m.ymax); return F;
}
static inline int bspl(double x, int n, double L, double* w) {                                    // JS bspl: [i, w0..w3] 의 i 를 돌려주고 w 에 4개
  const int seg = n - 3; const double u = clampd(x / L * seg, 0, seg - 1e-9), i = std::floor(u), t = u - i;
  w[0] = p3(1 - t) / 6; w[1] = (3 * p3(t) - 6 * sq(t) + 4) / 6; w[2] = (-3 * p3(t) + 3 * sq(t) + 3 * t + 1) / 6; w[3] = p3(t) / 6; return (int)i;
}
static VD d2tD2(int n) { VD P((size_t)n * n, 0.0); for (int r = 0; r < n - 2; r++) { const double v[3] = {1, -2, 1}; for (int a = 0; a < 3; a++) for (int c = 0; c < 3; c++) P[(size_t)(r + a) * n + (r + c)] += v[a] * v[c]; } return P; }
bool fitSurface(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, double px, VF* Fo, SurfM* model) {
  if ((int)guides.size() < (horizontal ? 3 : 2)) return false;
  VD X, Y, B, BW; std::vector<int> KK; const double RW = 3;
  for (int k = 0; k < (int)guides.size(); k++) { const Curve& g = guides[k]; const int n = (int)g.p.size(), m = std::min(n, 80);
    for (int j = 0; j < m; j++) { const int idx = m == 1 ? 0 : (int)std::floor((double)j * (n - 1) / (m - 1)); const double p = g.p[idx], c = g.c[idx];
      X.push_back(horizontal ? p : c); Y.push_back(horizontal ? c : p); KK.push_back(k); B.push_back(c); BW.push_back(g.txt ? 1 : RW); } }
  const int K = (int)guides.size(), ks = 4, nmin = 6, nx = (int)std::trunc(clampd(W / (ks * xh), nmin, 18)), ny = (int)std::trunc(clampd(H / (ks * xh), nmin, 22));
  const int NS = nx * ny, N = NS + K, R = (int)B.size();
  std::vector<int> rowsIdx((size_t)R * 17); VD rowsVal((size_t)R * 17); double bx[4], by[4];
  for (int r = 0; r < R; r++) {
    const int ix = bspl(X[r], nx, W, bx), iy = bspl(Y[r], ny, H, by); int q = 0;
    for (int a = 0; a < 4; a++) for (int c = 0; c < 4; c++) { rowsIdx[(size_t)r * 17 + q] = (iy + a) * nx + (ix + c); rowsVal[(size_t)r * 17 + q] = by[a] * bx[c]; q++; }
    rowsIdx[(size_t)r * 17 + 16] = NS + KK[r]; rowsVal[(size_t)r * 17 + 16] = 1;
  }
  const double lam = 0.2 * std::sqrt((double)R / NS), l2 = lam * lam;
  VD RtR((size_t)N * N, 0.0); const VD Px = d2tD2(nx), Py = d2tD2(ny);
  for (int j = 0; j < ny; j++) for (int a = 0; a < nx; a++) for (int c = 0; c < nx; c++) RtR[(size_t)(j * nx + a) * N + (j * nx + c)] += l2 * Px[(size_t)a * nx + c];
  for (int a = 0; a < ny; a++) for (int c = 0; c < ny; c++) { const double v = l2 * Py[(size_t)a * ny + c]; if (v != 0) for (int i = 0; i < nx; i++) RtR[(size_t)(a * nx + i) * N + (c * nx + i)] += v; }
  for (int i = 0; i < NS; i++) RtR[(size_t)i * N + i] += 0.0004;
  VD w(R, 1.0), sol;
  for (int it = 0; it < 5; it++) {
    VD A = RtR, rhs(N, 0.0);
    for (int r = 0; r < R; r++) {
      const double w2 = w[r] * w[r] * BW[r]; const size_t o = (size_t)r * 17;
      for (int a = 0; a < 17; a++) { const int ia = rowsIdx[o + a]; const double va = rowsVal[o + a] * w2; rhs[ia] += va * B[r]; for (int c = 0; c < 17; c++) A[(size_t)ia * N + rowsIdx[o + c]] += va * rowsVal[o + c]; }
    }
    sol = cholSolve(A, rhs, N);
    VD res(R), ar(R);
    for (int r = 0; r < R; r++) { double v = 0; for (int a = 0; a < 17; a++) v += rowsVal[(size_t)r * 17 + a] * sol[rowsIdx[(size_t)r * 17 + a]]; res[r] = B[r] - v; ar[r] = std::fabs(res[r]); }
    const double sg = 1.4826 * median(ar) + 0.3 * px;
    for (int r = 0; r < R; r++) w[r] = 1 / std::sqrt(1 + sq(res[r] / (2.5 * sg)));
  }
  if (model) { model->sol = sol; model->nx = nx; model->ny = ny; return true; }
  double xmin = INFINITY, xmax = -INFINITY, ymin = INFINITY, ymax = -INFINITY;
  for (int r = 0; r < R; r++) { xmin = jsMin(xmin, X[r]); xmax = jsMax(xmax, X[r]); ymin = jsMin(ymin, Y[r]); ymax = jsMax(ymax, Y[r]); }
  VD Gm((size_t)ny * W);
  for (int x = 0; x < W; x++) { const int ix = bspl(clampd(x, xmin, xmax), nx, W, bx); for (int j = 0; j < ny; j++) { double v = 0; for (int c = 0; c < 4; c++) v += sol[(size_t)j * nx + ix + c] * bx[c]; Gm[(size_t)j * W + x] = v; } }
  VF& F = *Fo; F.assign((size_t)W * H, 0.f);
  for (int y = 0; y < H; y++) {
    const int iy = bspl(clampd(y, ymin, ymax), ny, H, by); const size_t o = (size_t)y * W, g0 = (size_t)iy * W, g1 = g0 + W, g2 = g1 + W, g3 = g2 + W;
    for (int x = 0; x < W; x++) F[o + x] = (float)(by[0] * Gm[g0 + x] + by[1] * Gm[g1 + x] + by[2] * Gm[g2 + x] + by[3] * Gm[g3 + x]);
  }
  VD smp; for (size_t i = 0; i < F.size(); i += 97) smp.push_back(F[i]);
  const double md = median(smp); for (size_t i = 0; i < F.size(); i++) F[i] = (float)(F[i] - md);
  taperF(F, W, H, xmin, xmax, ymin, ymax); return true;
}
Stiff surfaceStiffness(const std::vector<Curve>& guides, double xh, int W, int H) {
  std::vector<std::pair<double, const Curve*>> G; for (auto& g : guides) if (g.p.size() >= 10) G.push_back({median(g.c), &g});
  std::stable_sort(G.begin(), G.end(), [](const std::pair<double, const Curve*>& a, const std::pair<double, const Curve*>& b) { return a.first < b.first; });
  Stiff S; if (G.size() < 8) { S.mode = 2; return S; }
  std::vector<Curve> folds[2]; for (size_t i = 0; i < G.size(); i++) folds[i % 2].push_back(*G[i].second);
  double err[3];
  for (int mode = 0; mode < 3; mode++) {
    double tot = 0, n = 0;
    for (int f = 0; f < 2; f++) {
      double k = 0; PolyM pm; SurfM sm;
      if (mode == 0) { VD sl; for (auto& g : folds[f]) { const Poly q = polyfit(g.p, g.c, 1); sl.push_back((q(g.p.back()) - q(g.p[0])) / jsMax(1, g.p.back() - g.p[0])); } k = median(sl); }
      else if (mode == 1) { if (!fitPoly(folds[f], true, xh, W, H, 1, pm)) { tot = INFINITY; break; } }
      else { if (!fitSurface(folds[f], true, xh, W, H, 1, nullptr, &sm)) { tot = INFINITY; break; } }
      auto at = [&](double x, double y) -> double {
        if (mode == 0) return k * (x - W / 2.0);
        if (mode == 1) { double b[6]; polyBasis(2 * x / W - 1, 2 * y / H - 1, true, b); double s = 0; for (int a = 0; a < 6; a++) s += pm.coef[a] * b[a]; return s; }
        double bx[4], by[4]; const int ix = bspl(clampd(x, 0, W - 1), sm.nx, W, bx), iy = bspl(clampd(y, 0, H - 1), sm.ny, H, by); double v = 0; for (int a = 0; a < 4; a++) for (int c = 0; c < 4; c++) v += sm.sol[(size_t)(iy + a) * sm.nx + ix + c] * by[a] * bx[c]; return v; };
      for (auto& g : folds[1 - f]) { VD r; for (size_t i = 0; i < g.p.size(); i += 2) r.push_back(g.c[i] - at(g.p[i], g.c[i])); const double md = median(r); for (double v : r) { tot += jsMin(std::fabs(v - md), xh); n++; } }
    }
    err[mode] = n ? tot / n : INFINITY;
  }
  const double tol = 1.15; auto beats = [&](int x, int y) { return err[x] < err[y] / tol - 0.05; };
  int mode = 0; if (err[1] < err[0] / 1.05 - 0.02) mode = 1; if (beats(2, mode)) mode = 2;
  S.mode = mode; S.flat = err[0]; S.smooth = err[1]; S.free_ = err[2]; return S;
}
bool flatSlant(const Det& d, int W, int H, Slant& out) {
  struct Sq { double s, w; }; std::vector<Sq> S;
  auto add = [&](const Curve& g, double k) { if (!(g.p.size() >= 10 && g.p.back() - g.p[0] >= 0.15 * W)) return; const Poly f = polyfit(g.p, g.c, 1); const double x0 = g.p[0], x1 = g.p.back(); S.push_back({(f(x1) - f(x0)) / (x1 - x0), k * (x1 - x0)}); };
  for (auto& g : d.rulesH) add(g, 3); for (auto& g : d.tlines) add(g, 1);
  if (S.size() < 3) return false;
  double a = 0; VD wt(S.size()), r(S.size()); for (size_t i = 0; i < S.size(); i++) wt[i] = S[i].w;
  for (int it = 0; it < 6; it++) {
    double sw = 0, ss = 0; for (size_t i = 0; i < S.size(); i++) { sw += wt[i]; ss += wt[i] * S[i].s; } a = ss / sw;
    for (size_t i = 0; i < S.size(); i++) r[i] = std::fabs(S[i].s - a); const double sc = 1.4826 * median(r) + 1e-4;
    for (size_t i = 0; i < S.size(); i++) wt[i] = S[i].w / (1 + sq(r[i] / (2 * sc)));
  }
  double tot = 0, ag = 0; for (auto& q : S) tot = tot + q.w; for (auto& q : S) ag = ag + (jsSign(q.s) == jsSign(a) ? q.w : 0); const double agree = ag / tot;
  const double most = std::fabs(a) * W / 2, cap = jsTan(3 * PI / 180) * W / 2;
  if (agree < 0.7 || most < 1.5 || most > cap) return false;
  double av = -a; VD V;
  for (auto& g : d.rulesV) if (g.p.size() >= 10 && g.p.back() - g.p[0] >= 0.15 * H) { const Poly f = polyfit(g.p, g.c, 1); const double y0 = g.p[0], y1 = g.p.back(); V.push_back((f(y1) - f(y0)) / (y1 - y0)); }
  if (V.size() >= 2) { const double m = median(V); av = std::fabs(m + a) < 0.5 * std::fabs(a) ? m : (std::fabs(m) < 0.5 * std::fabs(a) ? 0 : -a); }
  out.a = jsToFixed(a, 5); out.av = jsToFixed(av, 5); return true;
}
bool localField(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, VF& out) {
  const int L = horizontal ? W : H, M = horizontal ? H : W, step = 4, NC = (int)std::ceil((double)L / step) + 1;
  const double taper = 5 * xh, fadeLen = 1.5 * xh, maxR = 0.6 * xh; struct Gd { double T; VF arr, wt; double weak; }; std::vector<Gd> G;
  for (auto& g : guides) {
    const int n = (int)g.p.size(); if (n < 5) continue;
    const double T = g.hasT ? g.T : median(g.c); VD res(n); double mx = -INFINITY; for (int i = 0; i < n; i++) { res[i] = g.c[i] - T; mx = jsMax(mx, std::fabs(res[i])); }
    if (mx > maxR) continue;
    Gd q; q.T = T; q.arr.assign(NC, NAN); q.wt.assign(NC, 1.f); const double p0 = g.p[0], p1 = g.p[n - 1]; int k = 0;
    for (int j = 0; j < NC; j++) {
      const double x = j * step, o = jsMax(jsMax(p0 - x, x - p1), 0);
      if (o >= taper) continue; q.wt[j] = (float)(1 - o / taper);
      const double xc = clampd(x, p0, p1); while (k < n - 2 && g.p[k + 1] < xc) k++;
      const double a = g.p[k], b = g.p[k + 1], t = b > a ? clampd((xc - a) / (b - a), 0, 1) : 0;
      q.arr[j] = (float)(res[k] * (1 - t) + res[k + 1] * t);
    }
    q.weak = g.weak ? (g.weak == 2 ? 1.0 : 0.6) : 0; G.push_back(std::move(q));
  }
  if (G.empty()) return false;
  std::stable_sort(G.begin(), G.end(), [](const Gd& a, const Gd& b) { return a.T < b.T; });
  const double split = horizontal ? 1.5 : 0; VF col((size_t)NC * M, 0.f), colR; if (split != 0) colR.assign((size_t)NC * M, 0.f);
  struct Pt { double y, v, a, b; };                                                                // JS [q0, q1, q2, q3]
  auto fill = [&](const std::vector<Pt>& pts, VF& arr, size_t o) {
    size_t k = 0; const Pt& l = pts.back();
    for (int y = 0; y < M; y++) {
      double v;
      if (y <= pts[0].y) v = pts[0].v * jsMax(0, 1 - (pts[0].y - y) / fadeLen);
      else if (y >= l.y) v = l.v * jsMax(0, 1 - (y - l.y) / fadeLen);
      else { while (pts[k + 1].y < y) k++; const Pt& a = pts[k]; const Pt& b = pts[k + 1]; const double t = (y - a.y) / (b.y - a.y); v = a.v * (1 - t) + b.v * t; }
      arr[o + y] = (float)v;
    }
  };
  for (int j = 0; j < NC; j++) {
    std::vector<Pt> pts; bool fading = false;
    for (auto& g : G) if (!std::isnan(g.arr[j])) { pts.push_back({g.T, g.arr[j], g.weak, g.wt[j]}); if (g.wt[j] < 1) fading = true; }
    if (fading) {
      std::vector<Pt> full; for (auto& q : pts) if (q.b >= 1) full.push_back(q);
      auto at = [&](double y) -> double {
        if (full.empty()) return 0;
        if (y <= full[0].y) return full[0].v * jsMax(0, 1 - (full[0].y - y) / fadeLen);
        const Pt& l = full.back(); if (y >= l.y) return l.v * jsMax(0, 1 - (y - l.y) / fadeLen);
        size_t i = 0; while (full[i + 1].y < y) i++; const Pt& a = full[i]; const Pt& b = full[i + 1]; const double t = (y - a.y) / (b.y - a.y); return a.v * (1 - t) + b.v * t; };
      for (auto& q : pts) if (!(q.b >= 1)) q.v = q.b * q.v + (1 - q.b) * at(q.y);
    }
    { std::vector<Pt> keep; for (auto& q : pts) { bool drop = false; if (q.a != 0) for (auto& o : pts) if (o.a == 0 && std::fabs(o.y - q.y) < q.a * xh) { drop = true; break; } if (!drop) keep.push_back(q); } pts.swap(keep); }
    std::vector<Pt> mg;                                                                             // [y, v, 개수, 글줄이면 1]
    for (auto& q : pts) { if (!mg.empty() && q.y - mg.back().y < 0.5 * xh) { Pt& l = mg.back(); l.y = (l.y * l.a + q.y) / (l.a + 1); l.v = (l.v * l.a + q.v) / (l.a + 1); l.a++; if (q.a == 0) l.b = 0; } else mg.push_back({q.y, q.v, 1, q.a != 0 ? 1.0 : 0.0}); }
    pts.swap(mg); if (pts.empty()) continue;
    if (split != 0) { std::vector<Pt> rp; for (auto& g : G) if (g.weak == 0 && !std::isnan(g.arr[j]) && g.wt[j] >= 1) rp.push_back({g.T, g.arr[j], 0, 0}); if (!rp.empty()) fill(rp, colR, (size_t)j * M); }
    if (pts.size() >= 3) {
      VD v0(pts.size()); for (size_t i = 0; i < pts.size(); i++) v0[i] = pts[i].v;
      for (int i = 0; i < (int)pts.size(); i++) {
        if (pts[i].b == 0) continue; VD near;
        for (int k = std::max(0, i - 2); k <= std::min((int)pts.size() - 1, i + 2); k++) if (std::fabs(pts[k].y - pts[i].y) < 8 * xh) near.push_back(v0[k]);
        if (near.size() >= 3) pts[i].v = median(near);
      }
    }
    fill(pts, col, (size_t)j * M);
  }
  if (split != 0) {
    const double sg = split * xh / step; const int r = (int)std::ceil(2.5 * sg); VD wk; for (int i = -r; i <= r; i++) wk.push_back(jsExp(-0.5 * sq(i / sg)));
    VF T((size_t)NC * M); for (size_t i = 0; i < T.size(); i++) T[i] = (float)((double)col[i] - colR[i]);
    Mat tm = f32Mat(T, NC, M), o, kx(1, 1, CV_32F), ky(2 * r + 1, 1, CV_32F); kx.at<float>(0) = 1; for (int i = 0; i < 2 * r + 1; i++) ky.at<float>(i) = (float)wk[i];
    sepFilter2D(tm, o, CV_32F, kx, ky, Point(-1, -1), 0, BORDER_CONSTANT); const float* O = (const float*)o.data;
    for (int j = 0; j < NC; j++) { double wsum = 0; for (int i = -r; i <= r; i++) { const int jj = j + i; if (jj >= 0 && jj < NC) wsum += wk[i + r]; }
      const size_t o2 = (size_t)j * M; for (int y = 0; y < M; y++) col[o2 + y] = (float)(colR[o2 + y] + O[o2 + y] / wsum); }
  }
  Mat cm = f32Mat(col, NC, M), src; if (horizontal) transpose(cm, src); else src = cm;
  Mat Mt(2, 3, CV_64F); { const double mh[6] = {1.0 / step, 0, 0, 0, 1, 0}, mv[6] = {1, 0, 0, 0, 1.0 / step, 0}; memcpy(Mt.data, horizontal ? mh : mv, 48); }
  Mat F, B; warpAffine(src, F, Mt, Size(W, H), INTER_LINEAR | WARP_INVERSE_MAP, BORDER_REPLICATE, Scalar());
  GaussianBlur(F, B, Size(0, 0), jsMax(1, 0.15 * xh)); out.assign((const float*)B.data, (const float*)B.data + (size_t)W * H); return true;
}

CC inkPieces(const U8& ink, int W, int H) { CC cc; Mat m(H, W, CV_8U, (void*)ink.data()), lab, ce; cc.n = connectedComponentsWithStats(m, lab, cc.st, ce, 8, CV_32S); cc.S = (const int*)cc.st.data; return cc; }
bool gutterStretch(const Mat& rgb, double xh, VF& src) {
  const int W = rgb.cols, H = rgb.rows; Mat g; cvtColor(rgb, g, COLOR_RGB2GRAY);
  const U8 ink = inkMask(g, xh); const int k = std::max(3, (int)jsRound(0.12 * xh)); const CC cc = inkPieces(closeR(ink, W, H, k, k), W, H);
  struct Lt { double x, w, h; }; std::vector<Lt> C; for (int i = 1; i < cc.n; i++) { const double w = cc.S[5 * i + 2], h = cc.S[5 * i + 3]; if (h > 0.6 * xh && h < 2.2 * xh && w > 0.4 * h && w < 1.6 * h) C.push_back({cc.S[5 * i] + w / 2, w, h}); }
  if (C.size() < 150) return false;
  auto med = [](const std::vector<Lt>& v, int f) { VD a; for (auto& c : v) a.push_back(f == 1 ? c.w : c.h); return median(a); };
  const double hm = med(C, 2); std::vector<Lt> S; for (auto& c : C) if (c.h > 0.8 * hm && c.h < 1.25 * hm && c.w > 0.7 * hm && c.w < 1.3 * hm) S.push_back(c);
  if (S.size() < 100) return false;
  VD xs; for (auto& c : S) xs.push_back(c.x); const double X0 = percentile(xs, 2), X1 = percentile(xs, 98), BW = (X1 - X0) / 20;
  const int NB = 20; const double wAll = med(S, 1), hAll = med(S, 2); double wr[20], hr[20], c[20];
  for (int b = 0; b < NB; b++) { const double mid = X0 + (b + 0.5) * BW, half = jsMax(BW * 0.5, 0.06 * (X1 - X0)); std::vector<Lt> in_; for (auto& q : S) if (std::fabs(q.x - mid) <= half) in_.push_back(q);
    wr[b] = in_.size() >= 12 ? med(in_, 1) / wAll : NAN; hr[b] = in_.size() >= 12 ? med(in_, 2) / hAll : NAN; }
  std::vector<int> valid; for (int i = 0; i < NB; i++) if (std::isfinite(wr[i])) valid.push_back(i);
  if (valid.size() < 6) return false;
  for (int i = 0; i < NB; i++) c[i] = std::isfinite(wr[i]) ? clampd(wr[i], 0.75, 1) : NAN;
  auto edgeOk = [&](int a, int b, int d) { return c[a] < 0.93 && c[a] <= c[b] + 0.02 && c[b] <= c[d] + 0.03; };
  auto flatH = [&](double lo, double hi) { for (int i : valid) if (i >= lo && i < hi && !(std::fabs(hr[i] - 1) <= 0.06)) return false; return true; };
  const size_t nv = valid.size(); const bool L = edgeOk(valid[0], valid[1], valid[2]) && flatH(0, NB * 0.35), R = edgeOk(valid[nv - 1], valid[nv - 2], valid[nv - 3]) && flatH(NB * 0.65, NB);
  if (!L && !R) return false;
  for (int i = 0; i < NB; i++) { const bool nearL = L && i < NB * 0.35, nearR = R && i >= NB * 0.65; if (!std::isfinite(c[i]) || (!nearL && !nearR) || c[i] > 0.96) c[i] = 1; }
  { bool all1 = true; for (int i = 0; i < NB; i++) if (c[i] != 1) all1 = false; if (all1) return false; }
  VD F(W + 1, 0.0); auto cx = [&](int i) { return X0 + (i + 0.5) * BW; };
  auto cAt = [&](double x) { if (x <= cx(0)) return c[0]; if (x >= cx(NB - 1)) return c[NB - 1]; const int i = (int)jsMin(NB - 2, std::floor((x - X0) / BW - 0.5)); const double t = clampd((x - cx(i)) / BW, 0, 1); return c[i] * (1 - t) + c[i + 1] * t; };
  for (int x = 0; x < W; x++) F[x + 1] = F[x] + 1 / cAt(x + 0.5);
  const double sc = W / F[W]; src.assign(W, 0.f); int j = 0;
  for (int xo = 0; xo < W; xo++) { const double tgt = xo + 0.5; while (j < W - 1 && F[j + 1] * sc < tgt) j++; const double a = F[j] * sc, b = F[j + 1] * sc; src[xo] = (float)(j + clampd((tgt - a) / jsMax(b - a, 1e-6), 0, 1) - 0.5); }
  return true;
}
bool uprightShift(const Mat& rgb, int W, int H, VF& D) {
  const double k = jsMin(1, 1000.0 / std::max(W, H)); Mat sm, g, gx, gy;
  if (k < 1) resize(rgb, sm, Size(0, 0), k, k, INTER_AREA); else sm = rgb;
  cvtColor(sm, g, COLOR_RGB2GRAY); Sobel(g, gx, CV_32F, 1, 0, 3); Sobel(g, gy, CV_32F, 0, 1, 3);
  const int w = g.cols, h = g.rows; const float* X = (const float*)gx.data; const float* Y = (const float*)gy.data;
  VD mags; for (size_t i = 0; i < (size_t)w * h; i += 7) mags.push_back(std::fabs((double)X[i]) + std::fabs((double)Y[i]));
  std::sort(mags.begin(), mags.end()); const double thr = jsMax(40, mags[(size_t)std::floor(0.95 * mags.size())]);
  struct P3 { double u, v, s; }; std::vector<P3> S;
  for (int y = 2; y < h - 2; y++) for (int x = 2; x < w - 2; x++) { const size_t i = (size_t)y * w + x; const double ax = std::fabs((double)X[i]), ay = std::fabs((double)Y[i]); if (ax + ay < thr || ax < 4 * ay) continue; S.push_back({2.0 * x / w - 1, 2.0 * y / h - 1, -(double)Y[i] / X[i]}); }
  if (S.size() < 3000) return false;
  auto basis = [](double u, double v, double* b) { b[0] = 1; b[1] = v; b[2] = v * v; b[3] = u; b[4] = u * v; };
  auto ev = [&](const VD& c, const P3& p) { double b[5]; basis(p.u, p.v, b); double v = 0; for (int a = 0; a < 5; a++) v += c[a] * b[a]; return v; };
  auto fit = [&](const std::vector<P3>& P) { VD wt(P.size(), 1.0), c, res(P.size()), ar(P.size());
    for (int it = 0; it < 6; it++) { VD A(25, 0.0), r(5, 0.0); double b[5];
      for (size_t j = 0; j < P.size(); j++) { basis(P[j].u, P[j].v, b); const double q = wt[j]; for (int a = 0; a < 5; a++) { r[a] += q * b[a] * P[j].s; for (int e = 0; e < 5; e++) A[a * 5 + e] += q * b[a] * b[e]; } }
      for (int a = 0; a < 5; a++) A[a * 5 + a] += 1e-6 * P.size();
      c = cholSolve(A, r, 5); for (size_t j = 0; j < P.size(); j++) { res[j] = P[j].s - ev(c, P[j]); ar[j] = std::fabs(res[j]); }
      const double sg = 1.4826 * median(ar) + 1e-3; for (size_t j = 0; j < P.size(); j++) wt[j] = 1 / (1 + sq(res[j] / (2 * sg))); }
    return c; };
  std::vector<P3> A0, A1; for (auto& p : S) { const int t = (toInt32(std::floor((p.u + 1) * 4) + std::floor((p.v + 1) * 4))) & 1; (t == 0 ? A0 : A1).push_back(p); }
  auto score = [&](const VD& c, const std::vector<P3>& P) { VD r(P.size()); for (size_t j = 0; j < P.size(); j++) r[j] = std::fabs(P[j].s - ev(c, P[j])); return median(r); };
  auto cst = [&](const std::vector<P3>& P) { VD a(P.size()); for (size_t j = 0; j < P.size(); j++) a[j] = P[j].s; return VD{median(a), 0, 0, 0, 0}; };
  const double s01 = score(fit(A0), A1), s10 = score(fit(A1), A0), e1 = s01 + s10, c01 = score(cst(A0), A1), c10 = score(cst(A1), A0), e0 = c01 + c10;
  const VD c = fit(S); VD vals(S.size()); for (size_t j = 0; j < S.size(); j++) vals[j] = ev(c, S[j]); const double m = median(vals);
  D.assign((size_t)W * H, 0.f); auto lean = [&](double u, double v) { double b[5]; basis(u, v, b); double s = 0; for (int a = 0; a < 5; a++) s += c[a] * b[a]; return s - m; };
  for (int x = 0; x < W; x++) { const double u = 2.0 * x / W - 1; double acc = 0; const int mid = H >> 1;
    for (int y = mid; y < H; y++) { D[(size_t)y * W + x] = (float)acc; acc += lean(u, 2.0 * y / H - 1); }
    acc = 0; for (int y = mid - 1; y >= 0; y--) { acc -= lean(u, 2.0 * (y + 1) / H - 1); D[(size_t)y * W + x] = (float)acc; } }
  double most = 0; for (size_t i = 0; i < D.size(); i += 13) most = jsMax(most, std::fabs((double)D[i]));
  if (!(e1 < e0 * 0.97) || most < 1.5 || most > 0.04 * std::max(W, H)) { D.clear(); return false; }
  return true;
}
double orientAxis(const U8& ink, int W, int H) {
  auto cvf = [&](bool rowsDown) { double s2 = 0; int n = 0; const int A = rowsDown ? H : W, B = rowsDown ? W : H, strips = 8;
    for (int k = 0; k < strips; k++) { const int b0 = (int)jsRound(B * (0.08 + 0.84 * k / strips)), b1 = (int)jsRound(B * (0.08 + 0.84 * (k + 1) / strips)); VD pr;
      for (int a = (int)jsRound(0.06 * A); a < 0.94 * A; a++) { int m = 0; if (rowsDown) { const size_t o = (size_t)a * W; for (int b = b0; b < b1; b++) if (ink[o + b]) m++; } else for (int b = b0; b < b1; b++) if (ink[(size_t)b * W + a]) m++; pr.push_back(m); }
      double sum = 0; for (double v : pr) sum = sum + v; const double mean = sum / pr.size(); if (mean < 0.02 * (b1 - b0)) continue;
      double ss = 0; for (double v : pr) ss = ss + sq(v - mean); const double sd = std::sqrt(ss / pr.size()); s2 += sd / mean; n++; }
    return n ? s2 / n : 0.0; };
  const double down = cvf(true), acr = cvf(false); return acr > 0 ? down / acr : 1;
}
Cues orientCues(const Det& d, const U8& ink, int W, int H, const CC* cc0) {
  const double xh = d.xh; const std::vector<Curve> rows = longLines(d, W); Cues o; o.n = (int)rows.size();
  if (rows.size() < 3) return o;
  auto at = [](const Curve& g, double x) { size_t i = 0; while (i + 2 < g.p.size() && g.p[i + 1] < x) i++; const double dp = g.p[i + 1] - g.p[i]; return g.c[i] + (g.c[i + 1] - g.c[i]) * (x - g.p[i]) / (dp != 0 && dp == dp ? dp : 1); };
  VD x0s, x1s; for (auto& r : rows) { x0s.push_back(r.p[0]); x1s.push_back(r.p.back()); } const double mL = percentile(x0s, 15), mR = percentile(x1s, 85);
  int gR = 0, gL = 0; for (auto& r : rows) { if (mR - r.p.back() > 4 * xh) gR++; if (r.p[0] - mL > 4 * xh) gL++; } const double para = (double)(gR - gL) / std::max(4, gR + gL);
  CC own; if (!cc0) { own = inkPieces(ink, W, H); cc0 = &own; } const int* S = cc0->S; int lo = 0, hi = 0;
  for (int c = 1; c < cc0->n; c++) { const double w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (w > 0.35 * xh || h > 0.35 * xh || a < 3 || a < 0.4 * w * h) continue;
    const double cx = S[5 * c] + w / 2, cy = S[5 * c + 1] + h / 2; for (auto& r : rows) { if (cx < r.p[0] - xh || cx > r.p.back() + xh) continue; const double dy = (cy - at(r, cx)) / xh; if (std::fabs(dy) > 0.8) continue; if (dy > 0.2) lo++; else if (dy < -0.2) hi++; break; } }
  const double punct = (double)(lo - hi) / std::max(10, lo + hi);
  o.full = true; o.para = jsToFixed(para, 2); o.punct = jsToFixed(punct, 2); o.score = para + punct; o.lo = lo; o.hi = hi; o.gR = gR; o.gL = gL; return o;
}
double glyphTilt(const U8& ink, int W, int H, bool lr, const CC* cc0) {
  CC own; if (!cc0) { own = inkPieces(ink, W, H); cc0 = &own; } const int* S = cc0->S; struct Bx { int x, y, w, h; }; std::vector<Bx> L;
  for (int c = 1; c < cc0->n; c++) { const int x = S[5 * c], y = S[5 * c + 1], w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (h < 5 || h > H / 12.0 || w > W / 8.0 || a < 8) continue; L.push_back({x, y, w, h}); }
  if (L.size() < 30) return 0;
  std::vector<int> hs; for (auto& l : L) hs.push_back(lr ? l.w : l.h); std::sort(hs.begin(), hs.end()); const int hm = hs[hs.size() >> 1]; double t = 0, b = 0;
  for (auto& l : L) { const int e = lr ? l.w : l.h; if (e < 0.6 * hm || e > 1.6 * hm) continue;
    if (lr) { const double xm = l.x + (l.w - 1) / 2.0; for (int yy = l.y; yy < l.y + l.h; yy++) { const size_t o = (size_t)yy * W; for (int xx = l.x; xx < l.x + l.w; xx++) if (xx != xm && ink[o + xx]) { if (xx < xm) t++; else b++; } } }
    else { const double ym = l.y + (l.h - 1) / 2.0; for (int yy = l.y; yy < l.y + l.h; yy++) { if (yy == ym) continue; const size_t o = (size_t)yy * W; int n = 0; for (int xx = l.x; xx < l.x + l.w; xx++) if (ink[o + xx]) n++; if (yy < ym) t += n; else b += n; } } }
  return (t - b) / jsMax(1, t + b);
}
static U8 turnU8(const U8& a, int W, int H, int code) { Mat m(H, W, CV_8U, (void*)a.data()), o; rotate(m, o, code); return U8(o.data, o.data + o.total()); }
Side docSide(const Mat& img, const std::function<int()>& nAf) {
  const int W = img.cols, H = img.rows; Mat gray; cvtColor(img, gray, COLOR_RGB2GRAY);
  const U8 ink0 = inkMask(gray); const double ax = orientAxis(ink0, W, H); Side out; out.ax = ax; bool side = false; int deg = 0;
  if (!(ax >= 1.0)) {
    const U8 ink = inkMask(gray, textHeight(ink0, W, H));
    Mat iA; rotate(img, iA, ROTATE_90_CLOCKWISE); const Det dA = detect(iA); const int nR = (int)longLines(dA, iA.cols).size();
    const int nA = ax < 0.7 || nR < 5 ? 0 : nAf();
    if (ax < 0.7 || nR >= jsMax(8, 2.5 * nA) || (ax < 0.85 && nR >= jsMax(5, 2.0 * nA))) {
      const U8 inkA = turnU8(ink, W, H, ROTATE_90_CLOCKWISE); const Cues cA = orientCues(dA, inkA, iA.cols, iA.rows);
      Mat iB; rotate(iA, iB, ROTATE_180); const Det dB = detect(iB); U8 inkB(inkA.rbegin(), inkA.rend()); const Cues cB = orientCues(dB, inkB, iB.cols, iB.rows);
      const double diff = cA.score - cB.score, tb = glyphTilt(ink, W, H); const int g = tb >= 0.02 ? 1 : tb <= -0.02 ? -1 : 0; side = true;
      const double marks = std::max(cA.full ? cA.lo + cA.hi : 0, cB.full ? cB.lo + cB.hi : 0), perLine = marks / std::max(1, std::max(cA.n, cB.n));
      const double pick = g ? (diff * g <= -0.8 ? 0 : g) : (std::fabs(diff) >= 1 || (std::fabs(diff) >= 0.6 && marks >= 30 && perLine <= 8) ? jsSign(diff) : 0);
      deg = pick > 0 ? 90 : pick < 0 ? 270 : 0;
    }
  }
  out.deg = deg; out.side = side || ax < 1; return out;
}
int docFlip(const Mat& img, const Det& d) {
  const int W = img.cols, H = img.rows; Mat gray; cvtColor(img, gray, COLOR_RGB2GRAY);
  const double x = d.xh != 0 && d.xh == d.xh ? d.xh : textHeight(inkMask(gray), W, H); const U8 ink = inkMask(gray, x); const int nA = (int)longLines(d, W).size();
  const CC cc = inkPieces(ink, W, H); const double lr = glyphTilt(ink, W, H, true, &cc); Cues c0; if (nA >= 3) c0 = orientCues(d, ink, W, H, &cc);
  return (lr >= 0.02 && c0.score < 0.3) || (std::fabs(lr) < 0.02 && nA >= 12 && c0.full && c0.para <= -0.4 && c0.punct <= -0.4) ? 180 : 0;
}
}
