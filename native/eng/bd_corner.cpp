#include "bd_corner.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
namespace bd {
thread_local PaperCfg g_pcfg;
using namespace cv;
static const double PI = 3.141592653589793;
static inline int rnd(double v) { return (int)jsRound(v); }
static const float* chromaLut() { static std::vector<float> T; if (T.empty()) { T.resize(65536); for (int a = 0; a < 256; a++) for (int b = 0; b < 256; b++) T[a * 256 + b] = (float)(2.5 * jsHypot(a - 128, b - 128)); } return T.data(); }
static inline uchar papern(const uchar* LB, const float* CT) { const double v = LB[0] - (double)CT[(LB[1] << 8) | LB[2]]; return v < 0 ? 0 : v > 255 ? 255 : (uchar)(int)v; }

PMap paperMap(const Mat& rgb, double longSide, const Quad* near, bool keep) {
  PMap pm; const double sc = jsMin(1, longSide / std::max(rgb.rows, rgb.cols)); Mat sm; resize(rgb, sm, Size(0, 0), sc, sc, INTER_AREA);
  const int W = sm.cols, H = sm.rows; const size_t N = (size_t)W * H; Mat P(H, W, CV_8U, Scalar(0)); uchar* PD = P.data; const int k = std::max(5, rnd(0.011 * std::max(W, H))) | 1; const float* CT = chromaLut();
  pm.W = W; pm.H = H; pm.sc = sc;
  struct Bx { int X0, Y0, X1, Y1; }; std::vector<Bx> boxes; const int D = std::max(W, H), reach = std::max(4, rnd(0.015 * D)) + std::max(2, rnd(0.004 * D)) + 3, pad = k + 4;
  auto sideBox = [&](int i, int& x0, int& x1, int& y0, int& y1) { const P2& a = (*near)[i]; const P2& b = (*near)[(i + 1) % 4];
    x0 = (int)jsMax(0, std::floor(jsMin(a[0], b[0]) - reach)); x1 = (int)jsMin(W, std::ceil(jsMax(a[0], b[0]) + reach) + 1); y0 = (int)jsMax(0, std::floor(jsMin(a[1], b[1]) - reach)); y1 = (int)jsMin(H, std::ceil(jsMax(a[1], b[1]) + reach) + 1); };
  if (near) for (int i = 0; i < 4; i++) { int x0, x1, y0, y1; sideBox(i, x0, x1, y0, y1); if (x1 > x0 && y1 > y0) boxes.push_back({std::max(0, x0 - pad), std::max(0, y0 - pad), std::min(W, x1 + pad), std::min(H, y1 + pad)}); }
  Mat lab;
  if (!boxes.empty()) for (auto& b : boxes) { Mat lb; cvtColor(sm(Rect(b.X0, b.Y0, b.X1 - b.X0, b.Y1 - b.Y0)), lb, COLOR_RGB2Lab);
      for (int y = b.Y0; y < b.Y1; y++) { const uchar* L = lb.ptr(y - b.Y0); for (int x = b.X0; x < b.X1; x++, L += 3) PD[(size_t)y * W + x] = papern(L, CT); } }
  else { cvtColor(sm, lab, COLOR_RGB2Lab); const uchar* LB = lab.data; for (size_t i = 0, j = 0; i < N; i++, j += 3) PD[i] = papern(LB + j, CT); }
  Mat se = getStructuringElement(MORPH_ELLIPSE, Size(k, k));
  if (near) {
    pm.P.assign(PD, PD + N);
    for (int i = 0; i < 4; i++) { int x0, x1, y0, y1; sideBox(i, x0, x1, y0, y1); if (x1 <= x0 || y1 <= y0) continue;
      const int X0 = std::max(0, x0 - pad), X1 = std::min(W, x1 + pad), Y0 = std::max(0, y0 - pad), Y1 = std::min(H, y1 + pad);
      Mat c = P(Rect(X0, Y0, X1 - X0, Y1 - Y0)).clone(); morphologyEx(c, c, MORPH_CLOSE, se); medianBlur(c, c, 5);
      for (int y = y0; y < y1; y++) memcpy(&pm.P[(size_t)y * W + x0], c.ptr(y - Y0) + (x0 - X0), x1 - x0); }
    pm.part = true; return pm;
  }
  morphologyEx(P, P, MORPH_CLOSE, se); medianBlur(P, P, 5);
  Mat gx, gy; Sobel(P, gx, CV_32F, 1, 0, 3); Sobel(P, gy, CV_32F, 0, 1, 3);
  std::vector<Mat> ch; split(lab, ch); Mat Ac = ch[1], Bc = ch[2]; medianBlur(Ac, Ac, 5); medianBlur(Bc, Bc, 5);
  pm.P.assign(PD, PD + N); pm.gx.assign((const float*)gx.data, (const float*)gx.data + N); pm.gy.assign((const float*)gy.data, (const float*)gy.data + N);
  pm.AA.assign(Ac.data, Ac.data + N); pm.BB.assign(Bc.data, Bc.data + N); pm.mat = P; pm.matA = Ac; pm.matB = Bc;
  if (keep) { pm.sm0 = sm; pm.smOk = (double)W / rgb.cols == sc && (double)H / rgb.rows == sc; }
  return pm;
}
static void bitDilate(std::vector<int32_t>& B, int nw, int h, int r, int32_t lastMask) {
  const long n = (long)nw * h; auto U = [&](long i) -> uint32_t { return (uint32_t)B[i]; };
  for (int c = 0; c < r;) { const int s = std::min(c + 1, r - c), u = 32 - s; c += s; for (long b = 0; b < n; b += nw) for (int k = nw - 1; k >= 0; k--) B[b + k] = (int32_t)(U(b + k) | (U(b + k) << s) | (k > 0 ? U(b + k - 1) >> u : 0u)); }
  for (int c = 0; c < r;) { const int s = std::min(c + 1, r - c), u = 32 - s; c += s; for (long b = 0; b < n; b += nw) for (int k = 0; k < nw; k++) B[b + k] = (int32_t)(U(b + k) | (U(b + k) >> s) | (k < nw - 1 ? U(b + k + 1) << u : 0u)); }
  for (int c = 0; c < r;) { const int s = std::min(c + 1, r - c); const long o = (long)s * nw; c += s; for (long i = n - 1; i >= o; i--) B[i] |= B[i - o]; }
  for (int c = 0; c < r;) { const int s = std::min(c + 1, r - c); const long o = (long)s * nw; c += s; for (long i = 0; i < n - o; i++) B[i] |= B[i + o]; }
  for (long b = nw - 1; b < n; b += nw) B[b] &= lastMask;
}
static void bitErode(std::vector<int32_t>& B, int nw, int h, int r, int32_t lastMask) {
  const long n = (long)nw * h; for (long i = 0; i < n; i++) B[i] = ~B[i]; for (long b = nw - 1; b < n; b += nw) B[b] &= lastMask;
  bitDilate(B, nw, h, r, lastMask); for (long i = 0; i < n; i++) B[i] = ~B[i]; for (long b = nw - 1; b < n; b += nw) B[b] &= lastMask;
}
void binCloseOpen(Mat& m, int rc, int ro) {
  const int w = m.cols, h = m.rows, nw = (w + 31) >> 5; std::vector<int32_t> B((size_t)nw * h); uchar* d = m.data; const int32_t lastMask = (w & 31) ? (int32_t)((1u << (w & 31)) - 1) : -1;
  { size_t i = 0; for (int y = 0; y < h; y++) for (int k = 0; k < nw; k++) { const int e = std::min(32, w - 32 * k); uint32_t v = 0; for (int j = 0; j < e; j++, i++) if (d[i]) v |= 1u << j; B[(size_t)y * nw + k] = (int32_t)v; } }
  bitDilate(B, nw, h, rc, lastMask); bitErode(B, nw, h, rc, lastMask); bitErode(B, nw, h, ro, lastMask); bitDilate(B, nw, h, ro, lastMask);
  { size_t i = 0; for (int y = 0; y < h; y++) for (int k = 0; k < nw; k++) { const int e = std::min(32, w - 32 * k); const uint32_t v = (uint32_t)B[(size_t)y * nw + k]; for (int j = 0; j < e; j++, i++) d[i] = (v >> j) & 1 ? 255 : 0; } }
}
double fillIn(const U8& F, int W, int H, const Quad& q) {
  int n = 0, on = 0;
  for (int j = 0; j < 40; j++) for (int i = 0; i < 40; i++) { const double u = (i + 0.5) / 40, v = (j + 0.5) / 40, x = (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), y = (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]);
    const double xi = jsRound(x), yi = jsRound(y); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; n++; if (F[(size_t)yi * W + (size_t)xi]) on++; }
  return n ? (double)on / n : 0;
}
std::vector<P2> matPts(const Mat& m) { const int* a = (const int*)m.data; std::vector<P2> o; for (int i = 0; i < m.rows; i++) o.push_back({(double)a[2 * i], (double)a[2 * i + 1]}); return o; }
bool intersect(const Line& a, const Line& b, P2& out) { const double det = a.nx * b.ny - a.ny * b.nx; if (std::fabs(det) < 1e-9) return false; out = {(a.rho * b.ny - a.ny * b.rho) / det, (a.nx * b.rho - a.rho * b.nx) / det}; return true; }
Quad orderQuad(const Quad& q) {
  const double cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  std::array<std::pair<double, P2>, 4> s; for (int i = 0; i < 4; i++) s[i] = {jsAtan2(q[i][1] - cy, q[i][0] - cx), q[i]};
  std::stable_sort(s.begin(), s.end(), [](const std::pair<double, P2>& a, const std::pair<double, P2>& b) { return a.first < b.first; });
  int k = 0; for (int i = 1; i < 4; i++) if (s[i].second[0] + s[i].second[1] < s[k].second[0] + s[k].second[1]) k = i;
  Quad o; for (int i = 0; i < 4; i++) o[i] = s[(i + k) % 4].second; return o;
}
bool inQuad(const Quad& q, const P2& p, double tol) { bool inside = true; for (int i = 0; i < 4; i++) { const P2& a = q[i]; const P2& b = q[(i + 1) % 4]; const double L = jsHypot(b[0] - a[0], b[1] - a[1]) + 1e-9; if (((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L < -tol) inside = false; } return inside; }
double polyArea(const Quad& q) { double s = 0; for (int i = 0; i < 4; i++) { const P2& a = q[i]; const P2& b = q[(i + 1) % 4]; s += a[0] * b[1] - a[1] * b[0]; } return s / 2; }
static int histNth(const int* h, long k) { long c = 0; for (int v = 0; v < 256; v++) { c += h[v]; if (c > k) return v; } return 255; }
static double histMedian(const int* h, int n) { if (!n) return 0; const double pos = (n - 1) / 2.0, lo = std::floor(pos), hi = std::ceil(pos); const double a = histNth(h, (long)lo), b = histNth(h, (long)hi); return a + (b - a) * (pos - lo); }

void lineCandidates(const PMap& pm, std::vector<Line>& horiz, std::vector<Line>& vert) {
  const int W = pm.W, H = pm.H; Mat edges, ea, eb; Canny(pm.mat, edges, 20, 50); Canny(pm.matA, ea, 6, 14); Canny(pm.matB, eb, 6, 14); bitwise_or(edges, ea, edges); bitwise_or(edges, eb, edges);
  const double minLen = 0.08 * std::min(W, H); std::vector<Vec4i> lines; HoughLinesP(edges, lines, 1, PI / 360, 20, minLen, 0.02 * std::max(W, H));
  std::vector<std::array<double, 4>> segs; for (auto& l : lines) segs.push_back({(double)l[0], (double)l[1], (double)l[2], (double)l[3]});
  std::vector<Vec2f> hl; HoughLines(edges, hl, 1, PI / 360, rnd(0.12 * std::min(W, H)));
  const size_t nh = std::min(hl.size(), (size_t)300);
  for (size_t i = 0; i < nh; i++) { const double r = hl[i][0], th = hl[i][1], nx = jsCos(th), ny = jsSin(th), x0 = nx * r, y0 = ny * r, L = std::min(W, H) * 0.3; segs.push_back({x0 - ny * L, y0 + nx * L, x0 + ny * L, y0 - nx * L}); }
  std::vector<Line> cl; const double cosT = jsCos(2.5 * PI / 180);
  for (auto& s : segs) { const double x1 = s[0], y1 = s[1], x2 = s[2], y2 = s[3], L = jsHypot(x2 - x1, y2 - y1); if (L < 1) continue;
    double nx = -(y2 - y1) / L, ny = (x2 - x1) / L, rho = nx * x1 + ny * y1;
    if (ny < 0 || (ny == 0 && nx < 0)) { nx = -nx; ny = -ny; rho = -rho; }
    Line* hit = nullptr;
    for (auto& c : cl) { const double dot = c.nx * nx + c.ny * ny; if (std::fabs(dot) > cosT) { const double sg = dot > 0 ? 1 : -1; if (std::fabs(c.rho - sg * rho) < 0.012 * std::max(W, H)) { hit = &c; nx *= sg; ny *= sg; rho *= sg; break; } } }
    if (hit) { const double t = hit->len + L; hit->nx = (hit->nx * hit->len + nx * L) / t; hit->ny = (hit->ny * hit->len + ny * L) / t; const double nn = jsHypot(hit->nx, hit->ny); hit->nx /= nn; hit->ny /= nn; hit->rho = (hit->rho * hit->len + rho * L) / t; hit->len = t; }
    else { Line c; c.nx = nx; c.ny = ny; c.rho = rho; c.len = L; cl.push_back(c); } }
  const int dd = std::max(3, rnd(0.012 * std::max(W, H)));
  auto stepOf = [&](const Line& c, const U8& MAP, double thr, double gain) { const double tx = -c.ny, ty = c.nx, x0 = c.nx * c.rho, y0 = c.ny * c.rho, D = jsHypot(W, H); double pos = 0, neg = 0;
    for (double t = -D; t <= D; t += D / 120) { const double x = x0 + tx * t, y = y0 + ty * t; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const double xa = jsRound(x + c.nx * dd), ya = jsRound(y + c.ny * dd), xb = jsRound(x - c.nx * dd), yb = jsRound(y - c.ny * dd);
      if (xa < 0 || ya < 0 || xa >= W || ya >= H || xb < 0 || yb < 0 || xb >= W || yb >= H) continue;
      const double st = ((int)MAP[(size_t)ya * W + (size_t)xa] - (int)MAP[(size_t)yb * W + (size_t)xb]) * gain;
      if (st > thr) pos += jsMin(st, 60); else if (st < -thr) neg += jsMin(-st, 60); }
    return jsMax(pos, neg) - 0.5 * jsMin(pos, neg); };
  for (auto& c : cl) c.step = jsMax(jsMax(stepOf(c, pm.P, 10, 1), stepOf(c, pm.AA, 10, 3)), stepOf(c, pm.BB, 10, 3));
  auto pick = [&](bool hor) { std::vector<Line> o; for (auto& c : cl) if ((std::fabs(c.ny) >= std::fabs(c.nx)) == hor) o.push_back(c); std::stable_sort(o.begin(), o.end(), [](const Line& a, const Line& b) { return a.step > b.step; }); if ((int)o.size() > g_pcfg.topN) o.resize(g_pcfg.topN); return o; };
  horiz = pick(true); vert = pick(false);
  Line b; b.border = true; b.nx = 0; b.ny = 1; b.rho = 0; horiz.push_back(b); b.rho = H - 1; horiz.push_back(b); b.nx = 1; b.ny = 0; b.rho = 0; vert.push_back(b); b.rho = W - 1; vert.push_back(b);
}
static SideR sideRaw(const PMap& pm, const P2& p0, double dx, double dy, double nx, double ny, int del_, bool CS) {
  const int W = pm.W, H = pm.H; const U8& P = pm.P; SideR R; VD gs; std::vector<int> st, sa, sb;
  auto at = [&](double x, double y) { const double xi = jsRound(x), yi = jsRound(y); return (xi < 0 || yi < 0 || xi >= W || yi >= H) ? -1 : (int)P[(size_t)yi * W + (size_t)xi]; };
  for (int j = 0; j < 24; j++) { const double t = 0.06 + 0.88 * j / 23, x = p0[0] + dx * t, y = p0[1] + dy * t;
    if (x < 1 || y < 1 || x > W - 2 || y > H - 2) { R.off++; const int xi = (int)clampd(jsRound(x + nx * 2), 0, W - 1), yi = (int)clampd(jsRound(y + ny * 2), 0, H - 1); R.bk.push_back(yi * W + xi); continue; }
    R.nsm++; double g = 0;
    for (int o = -2; o <= 2; o++) { const double xi = jsRound(x + o * nx), yi = jsRound(y + o * ny); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; const size_t k = (size_t)yi * W + (size_t)xi; const double gg = pm.gx[k] * nx + pm.gy[k] * ny; if (std::fabs(gg) > std::fabs(g)) g = gg; }
    gs.push_back(g);
    const int pin = at(x + nx * del_, y + ny * del_), pout = at(x - nx * del_, y - ny * del_);
    if (pin >= 0 && pout >= 0) { st.push_back(pin - pout); if (CS) { const int ia = rnd(y + ny * del_) * W + rnd(x + nx * del_), ob = rnd(y - ny * del_) * W + rnd(x - nx * del_); sa.push_back(3 * ((int)pm.AA[ia] - (int)pm.AA[ob])); sb.push_back(3 * ((int)pm.BB[ia] - (int)pm.BB[ob])); } }
    if (pin >= 0) { R.pv.push_back(pin); R.pk.push_back(rnd(y + ny * del_) * W + rnd(x + nx * del_)); }
    const double xi = jsRound(x + nx * 2), yi = jsRound(y + ny * 2); if (xi >= 0 && yi >= 0 && xi < W && yi < H) R.bk.push_back((int)yi * W + (int)xi); }
  double sum = 0; for (int v : st) sum += v; R.sg = sum >= 0 ? 1 : -1;
  int sup = 0; for (double g : gs) if (g * R.sg > 25) sup++; R.supF = (double)sup / std::max(1, R.nsm);
  R.conM = !st.empty() ? std::fabs(sum) / st.size() : 0; { int a = 0; for (int v : st) if (v * R.sg > 4) a++; R.agree = !st.empty() ? (double)a / st.size() : 0; }
  if (CS) for (const std::vector<int>* cs : {&sa, &sb}) { if (cs->empty()) continue; double sum2 = 0; for (int v : *cs) sum2 += v; const int sg2 = sum2 >= 0 ? 1 : -1; int a = 0; for (int v : *cs) if (v * sg2 > 8) a++; const double ag2 = (double)a / cs->size(); R.col.push_back(ag2 * ag2 * clampd(std::fabs(sum2) / cs->size() / 25, 0, 1)); }
  return R;
}
bool quadScore(PMap& pm, const Quad& q, const bool borders[4], const std::string* keys, QScore& out) {
  const int W = pm.W, H = pm.H; const U8& P = pm.P; const U8& AA = pm.AA; const U8& BB = pm.BB; const int D = std::max(W, H), del_ = std::max(3, rnd(0.012 * D)); const bool CS = !AA.empty();
  const double area = std::fabs(polyArea(q)) / ((double)W * H); if (area < 0.06) return false;
  double angpen = 0;
  for (int i = 0; i < 4; i++) { const P2& a = q[(i + 3) % 4]; const P2& b = q[i]; const P2& c = q[(i + 1) % 4]; const double v1[2] = {a[0] - b[0], a[1] - b[1]}, v2[2] = {c[0] - b[0], c[1] - b[1]}, cr = v1[0] * v2[1] - v1[1] * v2[0];
    if (i == 0 && cr == 0) return false;
    const double ang = jsAcos(clampd((v1[0] * v2[0] + v1[1] * v2[1]) / (jsHypot(v1[0], v1[1]) * jsHypot(v2[0], v2[1]) + 1e-9), -1, 1)) * 180 / PI; angpen = jsMax(angpen, std::fabs(ang - 90)); }
  if (angpen > 40) return false;
  for (auto& p : q) if (p[0] < -0.03 * W || p[1] < -0.03 * H || p[0] > 1.03 * W || p[1] > 1.03 * H) return false;
  auto at = [&](double x, double y) { const double xi = jsRound(x), yi = jsRound(y); return (xi < 0 || yi < 0 || xi >= W || yi >= H) ? -1 : (int)P[(size_t)yi * W + (size_t)xi]; };
  int hP[256] = {0}, hA[256] = {0}, hB[256] = {0}, nIn = 0;
  for (double u = 0.12; u < 0.9; u += 0.0833) for (double v = 0.12; v < 0.9; v += 0.0833) {
    const double x = (1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), y = (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1]);
    const int p = at(x, y); if (p >= 0) { hP[p]++; nIn++; if (CS) { const size_t i = (size_t)jsRound(y) * W + (size_t)jsRound(x); hA[AA[i]]++; hB[BB[i]]++; } } }
  const double mA = CS ? histMedian(hA, nIn) : 0, mB = CS ? histMedian(hB, nIn) : 0;
  if (nIn < 20) return false;
  const int med = histNth(hP, nIn >> 1); int nU = 0; for (int v = std::max(0, med - 27); v <= std::min(255, med + 27); v++) nU += hP[v];
  const double unif = (double)nU / nIn, cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
  auto colOk = [&](int k) { return !CS || (std::fabs(AA[k] - mA) * 3 < 24 && std::fabs(BB[k] - mB) * 3 < 24); };
  auto inS = [&](int k) { return std::abs((int)P[k] - med) < 30 && colOk(k); };
  double sideProd = 1, minSide = 1;
  for (int i = 0; i < 4; i++) {
    const P2& p0 = q[i]; const P2& p1 = q[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = jsHypot(dx, dy) + 1e-9; double nx = -dy / L, ny = dx / L; const bool flip = (cx - p0[0]) * nx + (cy - p0[1]) * ny < 0; if (flip) { nx = -nx; ny = -ny; }
    SideR tmp; const SideR* Rp;
    if (keys) { const std::string ck = keys[i] + (flip ? "-" : "+"); auto it = pm.sideCache.find(ck); if (it == pm.sideCache.end()) it = pm.sideCache.emplace(ck, sideRaw(pm, p0, dx, dy, nx, ny, del_, CS)).first; Rp = &it->second; }
    else { tmp = sideRaw(pm, p0, dx, dy, nx, ny, del_, CS); Rp = &tmp; }
    const SideR& R = *Rp; int bc = 0, cons = 0; const int bn = (int)R.bk.size();
    for (int k : R.bk) if (inS(k)) bc++;
    for (size_t a = 0; a < R.pv.size(); a++) if (std::abs(R.pv[a] - med) < 30 && colOk(R.pk[a])) cons++;
    double s;
    if (R.off > 16 || borders[i]) { s = 0.06; if (CS) s *= clampd(((double)bc / std::max(1, bn) - 0.3) / 0.5, 0.1, 1); }
    else { const double consF = (double)cons / std::max(1, R.nsm); s = R.supF * clampd(R.conM / 25, 0, 1) * (0.4 + 0.6 * consF) * (R.sg > 0 ? 1 : 0.8) * R.agree; for (double t2 : R.col) s = jsMax(s, t2 * (0.4 + 0.6 * consF) * 0.5); }
    out.sides[i] = s; sideProd *= (0.005 + s); minSide = jsMin(minSide, s);
  }
  double sl[4]; for (int i = 0; i < 4; i++) sl[i] = jsHypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]);
  const double asp = jsMax(sl[0] + sl[2], sl[1] + sl[3]) / jsMax(1e-6, jsMin(sl[0] + sl[2], sl[1] + sl[3])), aspF = asp <= 2.3 ? 1 : jsMax(0.2, 1 - (asp - 2.3) * 0.6);
  out.score = jsPow(sideProd, 0.25) * jsPow(area, 0.35) * unif * clampd((med - 60) / 120.0, 0, 1) * aspF; out.area = area; out.med = med; out.unif = unif; return true;
}
Quad quadFromContour(const Mat& cnt) {
  Mat hull; convexHull(cnt, hull, false, true); const double peri = arcLength(hull, true);
  for (int i = 0; i < 60; i++) { const double eps = 0.005 + (0.1 - 0.005) * i / 59; Mat ap; approxPolyDP(hull, ap, eps * peri, true); if (ap.rows == 4) { auto v = matPts(ap); return {v[0], v[1], v[2], v[3]}; } if (ap.rows < 4) break; }
  const std::vector<P2> h = matPts(hull);
  auto by = [&](int sgn, bool mx) { P2 b = h[0]; for (auto& p : h) { const double fp = p[0] + sgn * p[1], fb = b[0] + sgn * b[1]; if (mx ? fp > fb : fp < fb) b = p; } return b; };
  return {by(1, false), by(-1, true), by(1, true), by(-1, false)};
}
LineFit fitLineRobust(const std::vector<P2>& pts) {
  const size_t n = pts.size(); VD w(n, 1.0), r(n); double cx = 0, cy = 0, vx = 1, vy = 0;
  for (int it = 0; it < 6; it++) {
    double sw = 0; cx = 0; cy = 0; for (size_t i = 0; i < n; i++) { sw += w[i]; cx += w[i] * pts[i][0]; cy += w[i] * pts[i][1]; } cx /= sw; cy /= sw;
    double sxx = 0, sxy = 0, syy = 0; for (size_t i = 0; i < n; i++) { const double dx = pts[i][0] - cx, dy = pts[i][1] - cy; sxx += w[i] * dx * dx; sxy += w[i] * dx * dy; syy += w[i] * dy * dy; }
    const double th = 0.5 * jsAtan2(2 * sxy, sxx - syy); vx = jsCos(th); vy = jsSin(th);
    for (size_t i = 0; i < n; i++) r[i] = std::fabs(-(pts[i][0] - cx) * vy + (pts[i][1] - cy) * vx); const double s = 1.4826 * median(r) + 0.5;
    for (size_t i = 0; i < n; i++) w[i] = r[i] <= 1.345 * s ? 1 : 1.345 * s / r[i];
  }
  return {P2{cx, cy}, P2{vx, vy}};
}
Quad meetLines(const LineFit lines[4], const Quad& q) {
  Quad o; for (int i = 0; i < 4; i++) { const P2& pa = lines[(i + 3) % 4].first; const P2& da = lines[(i + 3) % 4].second; const P2& pb = lines[i].first; const P2& db = lines[i].second; const double det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (std::fabs(det) < 1e-9) { o[i] = q[i]; continue; } const double s = ((pb[0] - pa[0]) * (-db[1]) - (-db[0]) * (pb[1] - pa[1])) / det; o[i] = {pa[0] + s * da[0], pa[1] + s * da[1]}; }
  return o;
}
Quad refineOnMap(const PMap& pm, const Quad& q) {
  const int W = pm.W, H = pm.H; const U8& P = pm.P; const int D = std::max(W, H), band = std::max(4, rnd(0.015 * D)), w = std::max(2, rnd(0.004 * D));
  auto at = [&](double x, double y) { return (double)P[(size_t)clampd(jsRound(y), 0, H - 1) * W + (size_t)clampd(jsRound(x), 0, W - 1)]; };
  const double cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4; LineFit lines[4];
  for (int i = 0; i < 4; i++) { const P2& p0 = q[i]; const P2& p1 = q[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = jsHypot(dx, dy), tx = dx / L, ty = dy / L; double nx = -ty, ny = tx; if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
    std::vector<P2> pts;
    for (int j = 0; j < 50; j++) { const double s = 0.06 + 0.88 * j / 49, x = p0[0] + dx * s, y = p0[1] + dy * s; if (x < 2 || y < 2 || x > W - 3 || y > H - 3) continue;
      double best = 0; int bo = 0;
      for (int o = -band; o <= band; o++) { double a = 0, b = 0; for (int k = 1; k <= w; k++) { a += at(x + (o + k) * nx, y + (o + k) * ny); b += at(x + (o - k) * nx, y + (o - k) * ny); } const double st = (a - b) / w; if (st > best) { best = st; bo = o; } }
      if (best > 12) pts.push_back({x + bo * nx, y + bo * ny}); }
    lines[i] = pts.size() < 12 ? LineFit{p0, P2{tx, ty}} : fitLineRobust(pts); }
  Quad o; for (int i = 0; i < 4; i++) { const P2& pa = lines[(i + 3) % 4].first; const P2& da = lines[(i + 3) % 4].second; const P2& pb = lines[i].first; const P2& db = lines[i].second; const double det = da[0] * (-db[1]) - (-db[0]) * da[1];
    if (std::fabs(det) < 1e-9) { o[i] = q[i]; continue; } const double rx = pb[0] - pa[0], ry = pb[1] - pa[1], s = (rx * (-db[1]) - (-db[0]) * ry) / det; const P2 c = {pa[0] + s * da[0], pa[1] + s * da[1]};
    o[i] = jsHypot(c[0] - q[i][0], c[1] - q[i][1]) > 3 * band ? q[i] : c; }
  return o;
}
bool straightQuad(const Mat& cnt, const Quad& q, double D, Quad& out) {
  Mat ap; approxPolyDP(cnt, ap, 0.008 * D, true); const std::vector<P2> V = matPts(ap); const int n = (int)V.size(); if (n < 4) return false;
  const std::vector<P2> pts = matPts(cnt); auto dl = [](const P2& m, const P2& a, const P2& b) { const double ux = b[0] - a[0], uy = b[1] - a[1]; return std::fabs((m[0] - a[0]) * uy - (m[1] - a[1]) * ux) / (jsHypot(ux, uy) + 1e-9); };
  LineFit lines[4];
  for (int i = 0; i < 4; i++) { const P2& a = q[i]; const P2& b = q[(i + 1) % 4]; const P2& c = q[(i + 2) % 4]; const P2& d = q[(i + 3) % 4]; const double L = jsHypot(b[0] - a[0], b[1] - a[1]) + 1e-9, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    bool has = false; P2 rp, rr; double rl = 0;
    for (int j = 0; j < n; j++) { const P2& p = V[j]; const P2& r = V[(j + 1) % n]; const double ex = r[0] - p[0], ey = r[1] - p[1], el = jsHypot(ex, ey);
      if (el < 0.25 * L || std::fabs(ex * dx + ey * dy) / el < 0.966) continue; const P2 m = {(p[0] + r[0]) / 2, (p[1] + r[1]) / 2}; if (dl(m, a, b) > dl(m, c, d)) continue;
      if (el > rl) { rl = el; rp = p; rr = r; has = true; } }
    if (!has) return false;
    const double ex = rr[0] - rp[0], ey = rr[1] - rp[1]; std::vector<P2> near;
    for (auto& pt : pts) { const double t = ((pt[0] - rp[0]) * ex + (pt[1] - rp[1]) * ey) / (rl * rl); if (t > 0.05 && t < 0.95 && std::fabs((pt[0] - rp[0]) * ey - (pt[1] - rp[1]) * ex) / rl < 0.01 * D) near.push_back(pt); }
    lines[i] = near.size() > 20 ? fitLineRobust(near) : LineFit{rp, P2{ex / rl, ey / rl}}; }
  const Quad q2 = orderQuad(meetLines(lines, q)); for (auto& p : q2) if (!std::isfinite(p[0]) || !std::isfinite(p[1])) return false; out = q2; return true;
}
int stripSide(const PMap& pm, const std::vector<Cand>& cands) {
  const int W = pm.W, H = pm.H; const U8& P = pm.P; const U8& AA = pm.AA; const U8& BB = pm.BB; const double D = std::max(W, H); const Cand& best = cands[0]; const bool hasA = !AA.empty();
  auto bil = [](const Quad& q, double u, double v) { return P2{(1 - v) * ((1 - u) * q[0][0] + u * q[1][0]) + v * ((1 - u) * q[3][0] + u * q[2][0]), (1 - v) * ((1 - u) * q[0][1] + u * q[1][1]) + v * ((1 - u) * q[3][1] + u * q[2][1])}; };
  auto px = [&](double x, double y) { const double xi = jsRound(x), yi = jsRound(y); return xi < 0 || yi < 0 || xi >= W || yi >= H ? -1L : (long)yi * W + (long)xi; };
  auto hy = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); };
  for (size_t ci = 1; ci < std::min(cands.size(), (size_t)12); ci++) { const Cand& c = cands[ci];
    if (c.r.score < 0.6 * best.r.score) break;
    bool same[4]; for (int i = 0; i < 4; i++) same[i] = hy(c.q[i], best.q[i]) < 0.015 * D;
    int side = -1; for (int i = 0; i < 4; i++) if (!same[i] && !same[(i + 1) % 4] && same[(i + 2) % 4] && same[(i + 3) % 4]) { side = i; break; } if (side < 0) continue;
    const int a = side, b = (side + 1) % 4, ia = (a + 3) % 4, ib = (b + 1) % 4; const double inA = hy(c.q[a], best.q[a]), inB = hy(c.q[b], best.q[b]);
    auto inside = [&](int k, int kk) { return hy(c.q[k], best.q[kk]) < hy(best.q[k], best.q[kk]); };
    if (!inside(a, ia) || !inside(b, ib) || jsMin(inA, inB) < 0.03 * D || jsMax(inA, inB) > 0.2 * D) continue;
    VD sh, sa, sb; for (double u = 0.15; u < 0.86; u += 0.07) for (double v = 0.15; v < 0.86; v += 0.07) { const P2 p = bil(c.q, u, v); const long k = px(p[0], p[1]); if (k >= 0) { sh.push_back(P[k]); if (hasA) { sa.push_back(AA[k]); sb.push_back(BB[k]); } } }
    const double mP = median(sh), mA = hasA ? median(sa) : 0, mB = hasA ? median(sb) : 0; int n = 0, like = 0;
    for (double t = 0.1; t < 0.91; t += 0.04) { const P2 p0 = {c.q[a][0] + (c.q[b][0] - c.q[a][0]) * t, c.q[a][1] + (c.q[b][1] - c.q[a][1]) * t}, p1 = {best.q[a][0] + (best.q[b][0] - best.q[a][0]) * t, best.q[a][1] + (best.q[b][1] - best.q[a][1]) * t};
      for (double f = 0.2; f < 0.81; f += 0.15) { const long k = px(p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f); if (k < 0) continue; n++;
        if (hasA ? std::fabs(AA[k] - mA) * 3 < 24 && std::fabs(BB[k] - mB) * 3 < 24 : std::fabs(P[k] - mP) < 30) like++; } }
    const double fr = n ? (double)like / n : 1;
    if (n >= 20 && fr < 0.15) return (int)ci;
  }
  return -1;
}

std::vector<Cand> paperCands(PMap& pm, const std::vector<Line>& horiz, const std::vector<Line>& vert) {
  const int W = pm.W, H = pm.H; std::vector<Cand> cands;
  auto yAt = [&](const Line& l) { return (l.rho - l.nx * W / 2) / l.ny; }; auto xAt = [&](const Line& l) { return (l.rho - l.ny * H / 2) / l.nx; };
  for (size_t a = 0; a < horiz.size(); a++) for (size_t b = a + 1; b < horiz.size(); b++) for (size_t c = 0; c < vert.size(); c++) for (size_t d = c + 1; d < vert.size(); d++) {
    size_t ia = a, ib = b, ic = c, id = d; if (yAt(horiz[ia]) > yAt(horiz[ib])) std::swap(ia, ib); if (xAt(vert[ic]) > xAt(vert[id])) std::swap(ic, id);
    const Line &h1 = horiz[ia], &h2 = horiz[ib], &v1 = vert[ic], &v2 = vert[id];
    if (yAt(h2) - yAt(h1) < 0.2 * H || xAt(v2) - xAt(v1) < 0.2 * W) continue;
    Quad q; if (!intersect(h1, v1, q[0]) || !intersect(h1, v2, q[1]) || !intersect(h2, v2, q[2]) || !intersect(h2, v1, q[3])) continue;
    auto S = [](size_t v) { return std::to_string(v); }; const bool bd[4] = {h1.border, v2.border, h2.border, v1.border};
    const std::string keys[4] = {"h" + S(ia) + "|" + S(ic) + "|" + S(id), "v" + S(id) + "|" + S(ia) + "|" + S(ib), "h" + S(ib) + "|" + S(id) + "|" + S(ic), "v" + S(ic) + "|" + S(ib) + "|" + S(ia)};
    Cand cd; cd.q = q; if (quadScore(pm, q, bd, keys, cd.r)) cands.push_back(cd);
  }
  for (double kf : {0.03, 0.06, 0.1}) {
    const int k = std::max(3, rnd(kf * std::max(W, H))) | 1; Mat se = getStructuringElement(MORPH_RECT, Size(k, k)), o, m; morphologyEx(pm.mat, o, MORPH_OPEN, se); threshold(o, m, 0, 255, THRESH_BINARY + THRESH_OTSU);
    std::vector<Mat> cs; findContours(m, cs, RETR_EXTERNAL, CHAIN_APPROX_NONE); std::vector<std::pair<double, int>> list; for (size_t i = 0; i < cs.size(); i++) list.push_back({contourArea(cs[i]), (int)i});
    std::stable_sort(list.begin(), list.end(), [](const std::pair<double, int>& a, const std::pair<double, int>& b) { return a.first > b.first; });
    for (size_t i = 0; i < std::min(list.size(), (size_t)3); i++) { if (list[i].first / ((double)W * H) < 0.06) continue; Cand cd; cd.q = orderQuad(quadFromContour(cs[list[i].second])); const bool nb[4] = {false, false, false, false}; if (quadScore(pm, cd.q, nb, nullptr, cd.r)) { cd.blob = kf; cands.push_back(cd); } }
  }
  return cands;
}

static inline uchar u8t(double v) { return (uchar)(int)clampd(v, 0, 255); }                          // clamp(…, 0, 255) 를 Uint8Array 에 담기 (소수는 버림)
std::vector<Quad> findPaper(const Mat& rgb) {
  const double sc = (double)g_pcfg.fpl / std::max(rgb.rows, rgb.cols); Mat sm; resize(rgb, sm, Size(0, 0), sc, sc, INTER_AREA); GaussianBlur(sm, sm, Size(5, 5), 0);
  const int h = sm.rows, w = sm.cols; const size_t N = (size_t)w * h; Mat hsv, lab, gray, gx, gy; cvtColor(sm, hsv, COLOR_RGB2HSV); cvtColor(sm, lab, COLOR_RGB2Lab); cvtColor(sm, gray, COLOR_RGB2GRAY); Sobel(gray, gx, CV_32F, 1, 0, 3); Sobel(gray, gy, CV_32F, 0, 1, 3);
  const uchar *G = gray.data, *HS = hsv.data, *LB = lab.data; const float *GX = (const float*)gx.data, *GY = (const float*)gy.data;
  auto edgeSupport = [&](const Quad& o) { int hits = 0, tot = 0;
    for (int i = 0; i < 4; i++) { const P2& p0 = o[i]; const P2& p1 = o[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = jsHypot(dx, dy) + 1e-6, nx = -dy / L, ny = dx / L;
      for (int j = 0; j < 40; j++) { const double t = 0.05 + 0.9 * j / 39, cx = p0[0] + dx * t, cy = p0[1] + dy * t; tot++; double best = 0;
        for (int off = -4; off <= 4; off++) { const double x = jsRound(cx + off * nx), y = jsRound(cy + off * ny); if (x >= 1 && x < w - 1 && y >= 1 && y < h - 1) { const size_t k = (size_t)y * w + (size_t)x; best = jsMax(best, std::fabs(GX[k] * nx + GY[k] * ny)); } }
        if (best > 40) hits++; } }
    return (double)hits / tot; };
  U8 feats[4]; for (int f = 0; f < 4; f++) feats[f].assign(N, 0); feats[1].assign(G, G + N);
  VD cl, ca, cb; for (int y = toInt32(h / 3.0); y < toInt32(2 * h / 3.0); y++) for (int x = toInt32(w / 3.0); x < toInt32(2 * w / 3.0); x++) { const size_t i = ((size_t)y * w + x) * 3; cl.push_back(LB[i]); ca.push_back(LB[i + 1]); cb.push_back(LB[i + 2]); }
  const double ref[3] = {percentile256(cl, 50), percentile256(ca, 50), percentile256(cb, 50)};
  for (size_t i = 0; i < N; i++) { const double S = HS[3 * i + 1], V = HS[3 * i + 2], L = LB[3 * i], A = LB[3 * i + 1] - 128.0, B = LB[3 * i + 2] - 128.0, l2 = L - ref[0], a2 = A + 128 - ref[1], b2 = B + 128 - ref[2];
    feats[0][i] = u8t(V - 1.6 * S); feats[2][i] = u8t(L - 3 * std::sqrt(A * A + B * B)); feats[3][i] = u8t(255 - 3 * std::sqrt(l2 * l2 + a2 * a2 + b2 * b2)); }
  std::vector<Quad> cands;
  for (auto& f : feats) { Mat fm(h, w, CV_8U, (void*)f.data()), m; threshold(fm, m, 0, 255, THRESH_BINARY + THRESH_OTSU); binCloseOpen(m, 7, 4);
    std::vector<Mat> cs; findContours(m, cs, RETR_EXTERNAL, CHAIN_APPROX_NONE); std::vector<std::pair<double, int>> list; for (size_t i = 0; i < cs.size(); i++) list.push_back({contourArea(cs[i]), (int)i});
    std::stable_sort(list.begin(), list.end(), [](const std::pair<double, int>& a, const std::pair<double, int>& b) { return a.first > b.first; });
    for (size_t li = 0; li < std::min(list.size(), (size_t)2); li++) { const double area = list[li].first / N; if (!(area > 0.12 && area < 0.985)) continue;
      const Quad q = quadFromContour(cs[list[li].second]); std::vector<Point2f> qm; for (auto& p : q) qm.push_back(Point2f((float)p[0], (float)p[1])); const double qa = contourArea(qm) / N; if (qa <= 0) continue;
      const double fill = area / qa; int nb = 0; for (auto& p : q) if (p[0] < 3 || p[1] < 3 || p[0] > w - 4 || p[1] > h - 4) nb++; const double onb = nb / 4.0; const Quad o = orderQuad(q); double angpen = 0;
      for (int i = 0; i < 4; i++) { const P2& a = o[(i + 3) % 4]; const P2& b = o[i]; const P2& c = o[(i + 1) % 4]; const double v1[2] = {a[0] - b[0], a[1] - b[1]}, v2[2] = {c[0] - b[0], c[1] - b[1]}, cs_ = (v1[0] * v2[0] + v1[1] * v2[1]) / (jsHypot(v1[0], v1[1]) * jsHypot(v2[0], v2[1]) + 1e-6);
        angpen = jsMax(angpen, std::fabs(jsAcos(clampd(cs_, -1, 1)) * 180 / PI - 90)); }
      if (angpen > 35 || fill < 0.8) continue;
      Quad r; for (int i = 0; i < 4; i++) r[i] = {o[i][0] / sc, o[i][1] / sc}; cands.push_back(r); } }
  return cands;
}
bool objectQuad(const Mat& rgb, int W, int H, const Mat* sm0, ObjQ& out) {
  Mat sm; if (sm0) GaussianBlur(*sm0, sm, Size(5, 5), 0); else { resize(rgb, sm, Size(W, H), 0, 0, INTER_AREA); GaussianBlur(sm, sm, Size(5, 5), 0); }
  Mat lab; cvtColor(sm, lab, COLOR_RGB2Lab); const uchar* LB = lab.data; const size_t N = (size_t)W * H; const int D = std::max(W, H);
  const int fw = std::max(3, rnd(0.02 * D)); std::vector<int> smp; for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) if (x < fw || y < fw || x >= W - fw || y >= H - fw) { if (((x * 7 + y * 13) & 3) == 0) smp.push_back(y * W + x); }
  const int K = 4; double C[4][3]; for (int k = 0; k < K; k++) { const int i = smp[(size_t)std::floor((k + 0.5) * smp.size() / K)]; for (int e = 0; e < 3; e++) C[k][e] = LB[3 * i + e]; }
  auto d2 = [&](size_t i, const double* b) { const double x = LB[3 * i] - b[0], y = LB[3 * i + 1] - b[1], z = LB[3 * i + 2] - b[2]; return x * x + y * y + z * z; };
  std::vector<int> asg(smp.size(), 0);
  for (int it = 0; it < 12; it++) { double S[4][4] = {{0}};
    for (size_t j = 0; j < smp.size(); j++) { const int i = smp[j]; int bk = 0; double bd = 1e18; for (int k = 0; k < K; k++) { const double d = d2(i, C[k]); if (d < bd) { bd = d; bk = k; } } asg[j] = bk; S[bk][0] += LB[3 * i]; S[bk][1] += LB[3 * i + 1]; S[bk][2] += LB[3 * i + 2]; S[bk][3]++; }
    for (int k = 0; k < K; k++) if (S[k][3]) for (int e = 0; e < 3; e++) C[k][e] = S[k][e] / S[k][3]; }
  double rms[4][2] = {{0}}; for (size_t j = 0; j < smp.size(); j++) { rms[asg[j]][0] += d2(smp[j], C[asg[j]]); rms[asg[j]][1]++; }
  double T2[4]; for (int k = 0; k < K; k++) { if (rms[k][1] < smp.size() * 0.03) T2[k] = -1; else { const double t = clampd(2.5 * std::sqrt(rms[k][0] / jsMax(rms[k][1], 1)), 12, 28); T2[k] = t * t; } }
  Mat fg(H, W, CV_8U, Scalar(255)), bgl(H, W, CV_8U); uchar* F = fg.data; uchar* BG = bgl.data;
  for (int kk = 0; kk < K; kk++) { if (T2[kk] < 0) continue; for (size_t i = 0; i < N; i++) BG[i] = d2(i, C[kk]) < T2[kk] ? 255 : 0;
    Mat lb, st, ce; const int n = connectedComponentsWithStats(bgl, lb, st, ce, 8, CV_32S); const int* L = (const int*)lb.data; std::vector<uchar> edgeLab(n, 0);
    for (int x = 0; x < W; x++) { edgeLab[L[x]] = 1; edgeLab[L[(size_t)(H - 1) * W + x]] = 1; } for (int y = 0; y < H; y++) { edgeLab[L[(size_t)y * W]] = 1; edgeLab[L[(size_t)y * W + W - 1]] = 1; } edgeLab[0] = 0;
    for (size_t i = 0; i < N; i++) if (edgeLab[L[i]]) F[i] = 0; }
  { const int k = std::max(3, rnd(0.012 * D)) | 1; Mat se = getStructuringElement(MORPH_RECT, Size(k, k)); morphologyEx(fg, fg, MORPH_OPEN, se); }
  std::vector<Mat> cs; findContours(fg, cs, RETR_EXTERNAL, CHAIN_APPROX_NONE); int bi = -1; double ba = 0; for (size_t i = 0; i < cs.size(); i++) { const double a = contourArea(cs[i]); if (a > ba) { ba = a; bi = (int)i; } }
  if (!(bi >= 0 && ba / N > 0.08 && ba / N < 0.95)) return false;
  const Mat& best = cs[bi]; Quad q = orderQuad(quadFromContour(best));
  { const std::vector<P2> pts = matPts(best); LineFit lines[4];
    for (int i = 0; i < 4; i++) { const P2& p0 = q[i]; const P2& p1 = q[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], Ls = jsHypot(dx, dy) + 1e-9; std::vector<P2> near;
      for (auto& p : pts) { const double t = ((p[0] - p0[0]) * dx + (p[1] - p0[1]) * dy) / (Ls * Ls), d = std::fabs((p[0] - p0[0]) * dy - (p[1] - p0[1]) * dx) / Ls; if (t > 0.1 && t < 0.9 && d < 0.03 * D) near.push_back(p); }
      lines[i] = near.size() > 20 ? fitLineRobust(near) : LineFit{p0, P2{dx / Ls, dy / Ls}}; }
    q = meetLines(lines, q); }
  double qa = std::fabs(polyArea(q)), fill = ba / jsMax(qa, 1); const uchar* F2 = fg.data;
  auto sidesOf = [&](const Quad& qq, double* sd) { const double cx = (((0 + qq[0][0]) + qq[1][0]) + qq[2][0] + qq[3][0]) / 4, cy = (((0 + qq[0][1]) + qq[1][1]) + qq[2][1] + qq[3][1]) / 4; const int dd = std::max(3, rnd(0.012 * D));
    for (int i = 0; i < 4; i++) { const P2& p0 = qq[i]; const P2& p1 = qq[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], Ls = jsHypot(dx, dy) + 1e-9; double nx = -dy / Ls, ny = dx / Ls; if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
      int ok = 0; const int n = 30;
      for (int j = 0; j < n; j++) { const double t = 0.08 + 0.84 * j / (n - 1), x = p0[0] + dx * t, y = p0[1] + dy * t, xi = jsRound(x + nx * dd), yi = jsRound(y + ny * dd), xo = jsRound(x - nx * dd), yo = jsRound(y - ny * dd);
        if (xo < 0 || yo < 0 || xo >= W || yo >= H || xi < 0 || yi < 0 || xi >= W || yi >= H) continue; if (F2[(size_t)yi * W + (size_t)xi] && !F2[(size_t)yo * W + (size_t)xo]) ok++; }
      sd[i] = (double)ok / n; } };
  auto mn4 = [](const double* s) { return jsMin(jsMin(s[0], s[1]), jsMin(s[2], s[3])); };
  double sides[4]; sidesOf(q, sides);
  if (mn4(sides) < 0.45) { Quad q2; if (straightQuad(best, q, D, q2)) { double s2[4]; sidesOf(q2, s2); const double a2 = std::fabs(polyArea(q2));
      if (a2 / N > 0.08 && mn4(s2) >= mn4(sides) + 0.15) { U8 Fv(F2, F2 + N); const double f2 = fillIn(Fv, W, H, q2); if (f2 >= 0.85) { q = q2; for (int i = 0; i < 4; i++) sides[i] = s2[i]; qa = a2; fill = f2; } } } }
  out.q = q; out.area = qa / N; out.fill = fill; for (int i = 0; i < 4; i++) out.sides[i] = sides[i]; return true;
}
Quad snapObjectSides(const Mat& rgb, const Quad& q) {
  Mat g, gx, gy; cvtColor(rgb, g, COLOR_RGB2GRAY); GaussianBlur(g, g, Size(5, 5), 0); Sobel(g, gx, CV_32F, 1, 0, 3); Sobel(g, gy, CV_32F, 0, 1, 3);
  const int W = rgb.cols, H = rgb.rows, D = std::max(W, H); const float *GX = (const float*)gx.data, *GY = (const float*)gy.data; const uchar* GV = g.data;
  const int near = std::max(4, rnd(0.01 * D)), deep = rnd(0.12 * D), k0 = std::max(2, rnd(0.002 * D)), k1 = std::max(4, rnd(0.005 * D)); const double tol = 0.004 * D;
  const double cx = (((0 + q[0][0]) + q[1][0]) + q[2][0] + q[3][0]) / 4, cy = (((0 + q[0][1]) + q[1][1]) + q[2][1] + q[3][1]) / 4; LineFit lines[4];
  for (int i = 0; i < 4; i++) { const P2& p0 = q[i]; const P2& p1 = q[(i + 1) % 4]; const double dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = jsHypot(dx, dy) + 1e-9, tx = dx / L, ty = dy / L; double nx = -ty, ny = tx; if ((cx - p0[0]) * nx + (cy - p0[1]) * ny < 0) { nx = -nx; ny = -ny; }
    auto at = [&](double x, double y) { const double xi = jsRound(x), yi = jsRound(y); if (xi < 0 || yi < 0 || xi >= W || yi >= H) return 0.0; const size_t k = (size_t)yi * W + (size_t)xi; return std::fabs(GX[k] * nx + GY[k] * ny); };
    auto gv = [&](double x, double y) { return (double)GV[(size_t)clampd(jsRound(y), 0, H - 1) * W + (size_t)clampd(jsRound(x), 0, W - 1)]; };
    std::vector<P2> ptsOut, ptsIn; VD g0s, g1s;
    for (int j = 0; j < 60; j++) { const double t = 0.1 + 0.8 * j / 59, x = p0[0] + dx * t, y = p0[1] + dy * t; double b0 = -1, b1 = -1, mx = 0; int o0 = 0, o1 = 0; VD vs;
      for (int o = -near; o <= deep; o++) { const double v = at(x + o * nx, y + o * ny); vs.push_back(v); if (o <= near) { if (v > b0) { b0 = v; o0 = o; } } else mx = jsMax(mx, v); }
      for (int o = near + 1; o <= deep; o++) { const double v = vs[o + near]; if (v < 0.6 * mx || v < 100) continue; double a = 0, b = 0; for (int k = k0; k <= k1; k++) { a += gv(x + (o + k) * nx, y + (o + k) * ny); b += gv(x + (o - k) * nx, y + (o - k) * ny); }
        if (std::fabs(a - b) / (k1 - k0 + 1) >= 35) { b1 = v; o1 = o; break; } }
      if (b1 < 0) { b1 = 0; o1 = 0; }
      ptsOut.push_back({x + o0 * nx, y + o0 * ny}); ptsIn.push_back({x + o1 * nx, y + o1 * ny}); g0s.push_back(b0); g1s.push_back(b1); }
    auto fit = [&](const std::vector<P2>& pts, double& share) { auto on = [&](const P2& c, const P2& d) { std::vector<P2> o; for (auto& p : pts) if (std::fabs((p[0] - c[0]) * d[1] - (p[1] - c[1]) * d[0]) < tol) o.push_back(p); return o; };
      std::vector<P2> best; bool isAll = true;
      for (size_t a = 0; a < pts.size(); a += 2) for (size_t b = a + 6; b < pts.size(); b += 2) { const double dx2 = pts[b][0] - pts[a][0], dy2 = pts[b][1] - pts[a][1], l = jsHypot(dx2, dy2); if (l < 1) continue;
        std::vector<P2> sel = on(pts[a], P2{dx2 / l, dy2 / l}); if (sel.size() > (isAll ? 0 : best.size())) { best = sel; isAll = false; } }
      const std::vector<P2>& use = isAll ? pts : best; const LineFit f = fitLineRobust(use.size() >= 6 ? use : pts); share = (double)on(f.first, f.second).size() / pts.size(); return f; };
    double sh0, in1; const LineFit f0 = fit(ptsOut, sh0), f1 = fit(ptsIn, in1); const double m0 = median(g0s), m1 = median(g1s);
    const double ang = jsAcos(jsMin(1, std::fabs(f1.second[0] * tx + f1.second[1] * ty))) * 180 / PI; const bool take = in1 >= 0.6 && m1 > 1.6 * m0 && ang < 8;
    lines[i] = take ? f1 : f0; }
  return meetLines(lines, q);
}
bool extendSheet(const Mat& rgb, const PMap& pm, const Quad& q, const std::vector<Line>& horiz, const std::vector<Line>& vert, ExtS& out) {
  const int W = pm.W, H = pm.H, D = std::max(W, H); Mat sm; if (!pm.sm0.empty()) GaussianBlur(pm.sm0, sm, Size(3, 3), 0); else { resize(rgb, sm, Size(W, H), 0, 0, INTER_AREA); GaussianBlur(sm, sm, Size(3, 3), 0); }
  Mat lab; cvtColor(sm, lab, COLOR_RGB2Lab); std::vector<Mat> ch; split(lab, ch); Mat GXm[3], GYm[3]; for (int c = 0; c < 3; c++) { Sobel(ch[c], GXm[c], CV_32F, 1, 0, 3); Sobel(ch[c], GYm[c], CV_32F, 0, 1, 3); }
  const int tol = std::max(2, rnd(0.005 * D));
  auto across = [&](double x, double y, double nx, double ny) { double best = 0;
    for (int t = -tol; t <= tol; t++) { const double xi = jsRound(x + nx * t), yi = jsRound(y + ny * t); if (xi < 0 || yi < 0 || xi >= W || yi >= H) continue; const size_t i = (size_t)yi * W + (size_t)xi;
      for (int c = 0; c < 3; c++) { const double gx = ((const float*)GXm[c].data)[i], gy = ((const float*)GYm[c].data)[i], k = c ? 2 : 1, p = std::fabs(gx * nx + gy * ny), m = jsHypot(gx, gy); if (p >= 0.8 * m && p * k > best) best = p * k; } }
    return best; };
  auto samples = [&](const double* a, const double* b, double from, double to) { const int n = 40; const double dx = b[0] - a[0], dy = b[1] - a[1], L = jsHypot(dx, dy) + 1e-9, nx = -dy / L, ny = dx / L; VD o;
    for (int k = 0; k < n; k++) { const double t = from + (to - from) * (k + 0.5) / n, x = a[0] + dx * t, y = a[1] + dy * t; if (x < 0 || y < 0 || x >= W || y >= H) continue; o.push_back(across(x, y, nx, ny)); } return o; };
  auto med = [](VD v) { std::sort(v.begin(), v.end()); return v.empty() ? 0.0 : v[v.size() >> 1]; };
  auto meet = [](const Line& l, const P2& a, const P2& b, double* o) { const double dx = b[0] - a[0], dy = b[1] - a[1], den = l.nx * dx + l.ny * dy; if (std::fabs(den) < 1e-9) return false; const double t = (l.rho - l.nx * a[0] - l.ny * a[1]) / den; o[0] = a[0] + dx * t; o[1] = a[1] + dy * t; o[2] = t; return true; };
  bool has = false; const double floor_ = 12;
  auto sup = [&](const VD& v, double ref) { if (v.empty()) return 0.0; int n = 0; for (double x : v) if (x >= jsMax(floor_, 0.33 * ref)) n++; return (double)n / v.size(); };
  for (int s = 0; s < 4; s++) { const P2& A = q[s]; const P2& B = q[(s + 1) % 4]; const P2& Pa = q[(s + 3) % 4]; const P2& Pb = q[(s + 2) % 4];
    const double refA = med(samples(Pa.data(), A.data(), 0.1, 0.9)), refB = med(samples(Pb.data(), B.data(), 0.1, 0.9)); if (refA < floor_ || refB < floor_) continue;
    const bool hor = std::fabs(B[0] - A[0]) > std::fabs(B[1] - A[1]);
    for (auto& l : (hor ? horiz : vert)) { double na[3], nb[3]; if (!meet(l, Pa, A, na) || !meet(l, Pb, B, nb)) continue; if (na[2] < 1.12 || nb[2] < 1.12) continue;
      const double sa = sup(samples(A.data(), na, 0, 1), refA), sb = sup(samples(B.data(), nb, 0, 1), refB), ta = sup(samples(A.data(), na, 0.7, 1), refA), tb = sup(samples(B.data(), nb, 0.7, 1), refB), sn = sup(samples(na, nb, 0.05, 0.95), (refA + refB) / 2);
      const double rt = jsToFixed((na[2] + nb[2]) / 2, 2), rscore = (ta + tb) / 2 + sn; bool inF = true; for (const double* p : {na, nb}) if (!(p[0] > -0.03 * W && p[1] > -0.03 * H && p[0] < 1.03 * W && p[1] < 1.03 * H)) inF = false;
      if ((sa + sb) / 2 >= 0.7 && jsMin(sa, sb) >= 0.45 && (ta + tb) / 2 >= 0.6 && jsMin(ta, tb) >= 0.25 && sn >= 0.85 && inF && (!has || rscore > out.score + 0.05 || (std::fabs(rscore - out.score) <= 0.05 && rt < out.t))) {
        out.q = q; out.q[s] = {na[0], na[1]}; out.q[(s + 1) % 4] = {nb[0], nb[1]}; out.s = s; out.t = rt; out.score = rscore; has = true; } } }
  return has;
}
Quad cornerTips(const Mat& rgb, const Quad& q, const std::vector<int>* skip) {
  const int D0 = std::max(rgb.cols, rgb.rows); const double sc = jsMin(1, 1000.0 / D0); Mat sm, lab; resize(rgb, sm, Size(0, 0), sc, sc, INTER_AREA); cvtColor(sm, lab, COLOR_RGB2Lab);
  const int W = lab.cols, H = lab.rows; const uchar* L = lab.data; const double D = std::max(W, H); Quad out; typedef std::array<double, 3> C3;
  auto at = [&](double x, double y) { const size_t i = 3 * ((size_t)jsRound(clampd(y, 0, H - 1)) * W + (size_t)jsRound(clampd(x, 0, W - 1))); return C3{L[i] * 0.6, (double)L[i + 1], (double)L[i + 2]}; };
  auto dist = [](const C3& a, const C3& b) { return jsHypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
  auto u = [](double x, double y) { double l = jsHypot(x, y); if (!(l != 0) || l != l) l = 1; return P2{x / l, y / l}; };
  Quad Q; for (int i = 0; i < 4; i++) Q[i] = {q[i][0] * sc, q[i][1] * sc};
  for (int i = 0; i < 4; i++) { const P2 c = Q[i]; out[i] = q[i];
    if (skip && std::find(skip->begin(), skip->end(), i) != skip->end()) continue;
    if (c[0] < 0.01 * D || c[1] < 0.01 * D || c[0] > W - 1 - 0.01 * D || c[1] > H - 1 - 0.01 * D) continue;
    const P2 sides[2] = {u(Q[(i + 3) % 4][0] - c[0], Q[(i + 3) % 4][1] - c[1]), u(Q[(i + 1) % 4][0] - c[0], Q[(i + 1) % 4][1] - c[1])};
    std::vector<C3> inS; for (double a = 0.025; a <= 0.07; a += 0.009) for (double b = 0.025; b <= 0.07; b += 0.009) inS.push_back(at(c[0] + (sides[0][0] * a + sides[1][0] * b) * D, c[1] + (sides[0][1] * a + sides[1][1] * b) * D));
    C3 paper; for (int k = 0; k < 3; k++) { VD v; for (auto& s : inS) v.push_back(s[k]); paper[k] = median(v); }
    VD ds; for (auto& s : inS) ds.push_back(dist(s, paper)); const double spread = percentile(ds, 80), need = jsMax(12, 2.5 * spread), inMax2 = jsMax(8, 1.5 * spread);
    auto stepAt = [&](const P2& p, const P2& n, int o0, int w, double inMax, int& bo) { double best = 0; bo = o0;
      for (int o = o0 - w; o <= o0 + w; o++) { double ins = 0, outs = 0; for (int e = 2; e <= 4; e++) { ins += dist(at(p[0] + n[0] * (o + e), p[1] + n[1] * (o + e)), paper); outs += dist(at(p[0] + n[0] * (o - e), p[1] + n[1] * (o - e)), paper); }
        const double st = (outs - ins) / 3; if (st > best && ins / 3 < inMax) { best = st; bo = o; } }
      return best; };
    auto nOf = [&](int k) { const P2& d = sides[k]; const P2& other = sides[1 - k]; P2 n = {-d[1], d[0]}; if (n[0] * other[0] + n[1] * other[1] < 0) n = {-n[0], -n[1]}; return n; };
    double atCorner[2]; for (int k = 0; k < 2; k++) { int bo; atCorner[k] = stepAt(P2{c[0] + sides[k][0] * 0.02 * D, c[1] + sides[k][1] * 0.02 * D}, nOf(k), 0, rnd(0.01 * D), inMax2, bo); }
    bool hasE = false; P2 eP; double eRun = 0;
    for (int k = 0; k < 2; k++) { if (atCorner[1 - k] >= 0.5 * need) continue;
      const P2 d = sides[k]; const P2 n = nOf(k); int s0o; const double s0 = stepAt(P2{c[0] + d[0] * 0.02 * D, c[1] + d[1] * 0.02 * D}, n, 0, rnd(0.01 * D), need, s0o); if (s0 < need) continue;
      P2 p = {c[0] + d[0] * 0.02 * D + n[0] * s0o, c[1] + d[1] * 0.02 * D + n[1] * s0o}, dir = {-d[0], -d[1]}, nn = n, last; bool hasLast = false; int miss = 0; const double h = jsMax(2, 0.005 * D); double went = 0; VD insideD;
      while (went < 0.14 * D) { const P2 q2 = {p[0] + dir[0] * h, p[1] + dir[1] * h}; went += h; int o; const double st = stepAt(q2, nn, 0, std::max(2, rnd(0.004 * D)), inMax2, o);
        if (st < need) { if (++miss >= 2) break; p = q2; continue; }
        miss = 0; const P2 np = {q2[0] + nn[0] * o, q2[1] + nn[1] * o}; insideD.push_back(dist(at(np[0] + nn[0] * 5, np[1] + nn[1] * 5), paper));
        const P2 nd = u(np[0] - p[0], np[1] - p[1]); if (nd[0] * -d[0] + nd[1] * -d[1] < jsCos(25 * PI / 180)) break;
        dir = u(dir[0] * 0.7 + nd[0] * 0.3, dir[1] * 0.7 + nd[1] * 0.3); nn = {-dir[1], dir[0]}; if (nn[0] * n[0] + nn[1] * n[1] < 0) nn = {-nn[0], -nn[1]};
        p = np; last = np; hasLast = true; }
      const double runOut = hasLast ? (last[0] - c[0]) * -d[0] + (last[1] - c[1]) * -d[1] : 0; const bool same = !insideD.empty() && median(insideD) <= jsMax(3.5, 1.3 * spread);
      if (hasLast && runOut > 0.012 * D && same && (!hasE || runOut > eRun)) { hasE = true; eP = last; eRun = runOut; } }
    if (hasE) out[i] = {eP[0] / sc, eP[1] / sc};
  }
  return out;
}
Paper detectPaper(const Mat& rgb, bool mode3d) {
  Paper R; PMap pm = paperMap(rgb, g_pcfg.dpl, nullptr, true); if (!pm.smOk) pm.sm0.release(); std::vector<Line> horiz, vert; lineCandidates(pm, horiz, vert); const int W = pm.W, H = pm.H;
  std::vector<Cand> cands = paperCands(pm, horiz, vert);
  for (auto& q0 : findPaper(rgb)) { Cand cd; for (int i = 0; i < 4; i++) cd.q[i] = {q0[i][0] * pm.sc, q0[i][1] * pm.sc}; const bool nb[4] = {false, false, false, false}; if (quadScore(pm, cd.q, nb, nullptr, cd.r)) { cd.mask = true; cands.push_back(cd); } }
  std::stable_sort(cands.begin(), cands.end(), [](const Cand& x, const Cand& y) { return x.r.score > y.r.score; });
  int stripPick = -1; if (cands.size() > 1) { try { stripPick = stripSide(pm, cands); } catch (...) { stripPick = -1; } }
  ObjQ obj; bool hasObj = false; try { hasObj = objectQuad(rgb, W, H, pm.sm0.empty() ? nullptr : &pm.sm0, obj); } catch (...) { hasObj = false; }
  if (hasObj && jsMin(jsMin(obj.sides[0], obj.sides[1]), jsMin(obj.sides[2], obj.sides[3])) >= 0.45 && ((((0 + obj.sides[0]) + obj.sides[1]) + obj.sides[2]) + obj.sides[3]) / 4 >= 0.8 && obj.fill >= 0.85) {
    const Cand* top = cands.empty() ? nullptr : &cands[0]; int low = 0; if (top) for (double v : top->r.sides) if (v <= 0.06) low++;
    const bool weak = !top || top->r.score < 0.1 || low >= 2; bool holds = top != nullptr; if (top) for (auto& p : top->q) if (!inQuad(obj.q, p, 0.02 * std::max(W, H))) holds = false;
    if (weak || (holds && obj.area > top->r.area * 1.08)) { Quad oq; for (int i = 0; i < 4; i++) oq[i] = {obj.q[i][0] / pm.sc, obj.q[i][1] / pm.sc};
      R.corners = orderQuad(snapObjectSides(rgb, orderQuad(oq))); R.found = true; R.object = true; R.uncertain = false; for (int i = 0; i < 4; i++) R.sides[i] = obj.sides[i]; return R; } }
  if (cands.empty()) return R;
  const Cand& best = stripPick >= 0 ? cands[stripPick] : cands[0]; Quad outq;
  { const double L2 = 1400, sc2 = jsMin(1, L2 / std::max(rgb.rows, rgb.cols)), f0 = sc2 / pm.sc; const int W2 = rnd(rgb.cols * sc2), H2 = rnd(rgb.rows * sc2);
    Quad q0; for (int i = 0; i < 4; i++) q0[i] = {clampd(best.q[i][0] * f0, 0, W2 - 1), clampd(best.q[i][1] * f0, 0, H2 - 1)};
    const PMap pm2 = paperMap(rgb, L2, &q0); const double f = pm2.sc / pm.sc; Quad q; for (int i = 0; i < 4; i++) q[i] = {clampd(best.q[i][0] * f, 0, pm2.W - 1), clampd(best.q[i][1] * f, 0, pm2.H - 1)};
    q = refineOnMap(pm2, q); for (int i = 0; i < 4; i++) outq[i] = {q[i][0] / pm2.sc, q[i][1] / pm2.sc}; }
  bool hasExt = false;
  if (!mode3d && !g_pcfg.noExtend && best.blob == 0) { ExtS ext; try { hasExt = extendSheet(rgb, pm, best.q, horiz, vert, ext); } catch (...) { hasExt = false; }
    if (hasExt) { const int s = ext.s, s1 = (ext.s + 1) % 4; outq[s] = {ext.q[s][0] / pm.sc, ext.q[s][1] / pm.sc}; outq[s1] = {ext.q[s1][0] / pm.sc, ext.q[s1][1] / pm.sc}; } }
  const Cand* second = nullptr; for (auto& c : cands) { bool far_ = false; for (int i = 0; i < 4; i++) if (jsHypot(c.q[i][0] - best.q[i][0], c.q[i][1] - best.q[i][1]) > 0.05 * std::max(W, H)) far_ = true; if (far_) { second = &c; break; } }
  R.found = true; R.corners = orderQuad(outq); R.score = jsToFixed(best.r.score, 3); R.second = second ? jsToFixed(second->r.score, 3) : 0; R.n = (int)cands.size(); R.mask = best.mask; R.extended = hasExt;
  int low = 0; bool tiny = false; for (int i = 0; i < 4; i++) { R.sides[i] = best.r.sides[i]; if (best.r.sides[i] <= 0.06) low++; if (best.r.sides[i] < 0.04) tiny = true; }
  R.uncertain = best.r.score < 0.1 || low >= 2 || tiny; return R;
}
Paper autoCornersDoc(const Mat& rgb) {
  Paper R; try { R = detectPaper(rgb, false); } catch (...) { R = Paper(); }
  if (R.found) { try { R.corners = cornerTips(rgb, orderQuad(R.corners)); } catch (...) {} }
  return R;
}
}
