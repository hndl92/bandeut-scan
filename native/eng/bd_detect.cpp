#include "bd_detect.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <cstring>
using namespace cv;
namespace bd {
thread_local Cfg cfg;   /* (4단계 4c) 스레드마다 따로 - 책 쪽 펴기가 잠깐 켰다 끄는 값(THICK_ALONG)이 다른 스레드의 일에 새지 않게 */
static const int MM_CVMAX = 18;
double median(const VD& a) { return percentile(a, 50); }
VD solveSmall(std::vector<VD>& A, VD& b, int n) {
  for (int i = 0; i < n; i++) {
    int p = i; for (int r = i + 1; r < n; r++) if (std::fabs(A[r][i]) > std::fabs(A[p][i])) p = r;
    std::swap(A[i], A[p]); std::swap(b[i], b[p]);
    const double d = (A[i][i] != 0 && A[i][i] == A[i][i]) ? A[i][i] : 1e-12;
    for (int r = i + 1; r < n; r++) { const double f = A[r][i] / d; for (int c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  VD x(n, 0.0);
  for (int i = n - 1; i >= 0; i--) { double s = b[i]; for (int c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / ((A[i][i] != 0 && A[i][i] == A[i][i]) ? A[i][i] : 1e-12); }
  return x;
}
Poly polyfit(const VD& x, const VD& y, int deg, const VD* w) {
  const size_t n = x.size(); Poly P; double mx = 0; for (size_t i = 0; i < n; i++) mx += x[i]; mx /= n;
  double sx = 0; for (size_t i = 0; i < n; i++) sx = jsMax(sx, std::fabs(x[i] - mx)); if (!(sx != 0 && sx == sx)) sx = 1;
  const int m = deg + 1; std::vector<VD> A(m, VD(m, 0.0)); VD b(m, 0.0), pw(m);
  for (size_t i = 0; i < n; i++) {
    const double t = (x[i] - mx) / sx, ww = w ? (*w)[i] * (*w)[i] : 1; pw[0] = 1; for (int k = 1; k < m; k++) pw[k] = pw[k - 1] * t;
    for (int r = 0; r < m; r++) { b[r] += ww * pw[r] * y[i]; for (int c = 0; c < m; c++) A[r][c] += ww * pw[r] * pw[c]; }
  }
  P.mx = mx; P.sx = sx; P.co = solveSmall(A, b, m); return P;
}
VD gauss1d(const VD& a, double sigma) {
  const int r = (int)jsMax(1, jsRound(4 * sigma)), n = (int)a.size(); VD k(2 * r + 1);
  double s = 0; for (int i = -r; i <= r; i++) { const double q = i / sigma; k[i + r] = jsExp(-0.5 * (q * q)); s += k[i + r]; }
  for (size_t i = 0; i < k.size(); i++) k[i] /= s;
  VD out(n);
  for (int i = 0; i < n; i++) { double v = 0; for (int j = -r; j <= r; j++) { int q = i + j; q = q < 0 ? 0 : q > n - 1 ? n - 1 : q; v += k[j + r] * a[q]; } out[i] = v; }
  return out;
}
VD medianFilter(const VD& a, int size) {
  const int n = (int)a.size(), h = size >> 1; VD out(n), w(size);
  for (int i = 0; i < n; i++) {
    for (int k = -h; k <= h; k++) { int q = i + k; q = q < 0 ? 0 : q > n - 1 ? n - 1 : q; w[k + h] = a[q]; }
    if (size <= 25) { for (int p = 1; p < size; p++) { const double v = w[p]; int q = p - 1; while (q >= 0 && w[q] > v) { w[q + 1] = w[q]; q--; } w[q + 1] = v; } } else std::sort(w.begin(), w.end());
    out[i] = w[h];
  }
  return out;
}
RFit robustFit(const VD& p, const VD& y, int deg, double xh) {
  const VD c = medianFilter(y, toInt32(jsMax(9, 2 * xh)) | 1); const size_t n = c.size();
  VD w(n, 1.0), r(n), ar(n); Poly f;
  for (int it = 0; it < 5; it++) {
    f = polyfit(p, c, deg, &w);
    for (size_t i = 0; i < n; i++) { r[i] = c[i] - f(p[i]); ar[i] = std::fabs(r[i]); }
    const double s = 1.4826 * median(ar) + 0.5;
    for (size_t i = 0; i < n; i++) { const double q = r[i] / (2.5 * s); w[i] = 1 / (1 + q * q); }
  }
  for (size_t i = 0; i < n; i++) ar[i] = std::fabs(c[i] - f(p[i]));
  return {f, median(ar)};
}
U8 inkMask(const Mat& gray, double xh, U8* weakA, double weakT) {
  const double xh0 = (xh != 0 && xh == xh) ? xh : 20; const int blk = toInt32(jsMax(31, xh0 * 3)) | 1, W = gray.cols, H = gray.rows;
  Mat sm; resize(gray, sm, Size(0, 0), 0.25, 0.25, INTER_LINEAR);
  Mat med; medianBlur(sm, med, std::max(3, (blk / 4) | 1));
  Mat gs; GaussianBlur(sm, gs, Size(0, 0), blk / 24.0);
  Mat bg, bg2; resize(med, bg, Size(W, H), 0, 0, INTER_LINEAR); resize(gs, bg2, Size(W, H), 0, 0, INTER_LINEAR);
  const size_t N = (size_t)W * H; U8 O(N); const uchar *G = gray.data, *B = bg.data, *B2 = bg2.data;
  if ((!weakA || weakT == 0.9) && g_fuse) {   /* (v2.9.3) 아래 여섯 번 훑기(max · 16비트로 · 견주기)를 한 번에 - 모두 정수 계산이라 결과 같음, 여러 코어 */
    uchar* WA = nullptr; if (weakA) { weakA->resize(N); WA = weakA->data(); }
    parRange(H, [&](int y0, int y1) { for (size_t i = (size_t)y0 * W, e = (size_t)y1 * W; i < e; i++) { const int b = std::max(std::max((int)B[i], (int)B2[i]), 1), g = G[i]; O[i] = g * 5 < b * 4 ? 255 : 0; if (WA) WA[i] = g * 10 < b * 9 ? 255 : 0; } });
    return O;
  }
  if (!weakA || weakT == 0.9) {
    Mat b, one(H, W, CV_8U, Scalar(1)), g16, b16, o; cv::max(bg, bg2, b); cv::max(b, one, b);
    gray.convertTo(g16, CV_16U, 5, 0); b.convertTo(b16, CV_16U, 4, 0); compare(g16, b16, o, CMP_LT); memcpy(O.data(), o.data, N);
    if (weakA) { weakA->resize(N); gray.convertTo(g16, CV_16U, 10, 0); b.convertTo(b16, CV_16U, 9, 0); compare(g16, b16, o, CMP_LT); memcpy(weakA->data(), o.data, N); }
    return O;
  }
  weakA->assign(N, 0);
  for (size_t i = 0; i < N; i++) { const int b = std::max((int)std::max(B[i], B2[i]), 1); const double q = (double)G[i] / b; O[i] = q < 0.8 ? 255 : 0; if (q < weakT) (*weakA)[i] = 255; }
  return O;
}
struct CC { int n; Mat lab, st; const int* S; };
static CC ccStats(const Mat& mask) { CC c; Mat ce; c.n = connectedComponentsWithStats(mask, c.lab, c.st, ce, 8, CV_32S); c.S = (const int*)c.st.data; return c; }
static Mat u8Mat(const U8& a, int W, int H) { Mat m(H, W, CV_8U); memcpy(m.data, a.data(), a.size()); return m; }
double textHeight(const U8& inkArr, int W, int H) {
  CC cc = ccStats(u8Mat(inkArr, W, H)); const int* S = cc.S; VD hs;
  struct B4 { int x, y, w, h; }; std::vector<B4> cs;
  for (int k = 1; k < cc.n; k++) { const int ww = S[5 * k + 2], hh = S[5 * k + 3], ar = S[5 * k + 4]; if (hh > 6 && hh < H / 15.0 && ww < W / 10.0 && ar > 20) cs.push_back({S[5 * k], S[5 * k + 1], ww, hh}); }
  if (cs.size() >= 20) {
    std::stable_sort(cs.begin(), cs.end(), [](const B4& a, const B4& b) { return a.x < b.x; });
    const int n = (int)cs.size();
    for (int i = 0; i < n; i++) {
      const double x = cs[i].x, y = cs[i].y, w = cs[i].w, h = cs[i].h, cy = y + h / 2; bool nb = false;
      for (int j = i + 1; j < n && cs[j].x <= x + w + 1.2 * h && !nb; j++) {
        const double y2 = cs[j].y, h2 = cs[j].h;
        if (h2 > 0.65 * h && h2 < 1.55 * h && std::fabs(y2 + h2 / 2 - cy) < 0.35 * jsMax(h, h2)) nb = true;
      }
      for (int j = i - 1; j >= 0 && cs[j].x + cs[j].w >= x - 1.2 * h && !nb; j--) {
        const double x2 = cs[j].x, y2 = cs[j].y, w2 = cs[j].w, h2 = cs[j].h;
        if (x2 + w2 <= x + w && h2 > 0.65 * h && h2 < 1.55 * h && std::fabs(y2 + h2 / 2 - cy) < 0.35 * jsMax(h, h2)) nb = true;
      }
      if (nb) hs.push_back(h);
    }
    VD all; for (auto& c : cs) all.push_back(c.h);
    const double plain = percentile(all, 60), rowed = hs.size() >= 20 ? percentile(hs, 60) : 0;
    if (rowed >= cfg.TUNE_XHR * plain) return rowed;
    hs.clear();
  }
  for (auto& c : cs) hs.push_back(c.h);
  return hs.size() < 20 ? jsMax(12, H / 80.0) : percentile(hs, 60);
}
static void rlRows(const U8& src, U8& out, int W, int H, int k, bool isMin) {
  const int a = k >> 1, b = k - 1 - a; std::fill(out.begin(), out.end(), 0);
  parRange(H, [&](int y0, int y1) { for (int y = y0; y < y1; y++) {   // (v2.9.3 줄마다 따로 - 여러 코어)
    const size_t o = (size_t)y * W; int x = 0;
    while (x < W) {
      while (x < W && !src[o + x]) x++;
      if (x >= W) break;
      const int s = x; while (x < W && src[o + x]) x++; const int e = x - 1;
      int lo, hi;
      if (isMin) { lo = s == 0 ? 0 : s + a; hi = e == W - 1 ? W - 1 : e - b; }
      else { lo = std::max(0, s - b); hi = std::min(W - 1, e + a); }
      if (hi >= lo) std::fill(out.begin() + o + lo, out.begin() + o + hi + 1, 255);
    }
  } });
}
static void rlCols(const U8& src, U8& out, int W, int H, int k, bool isMin) {
  const int a = k >> 1, b = k - 1 - a; const uchar on = isMin ? 255 : 0, off = 255 - on;
  parRange(W, [&](int x0, int x1) {   // (v2.9.3 열 묶음마다 따로 - 여러 코어. 열마다 세는 값은 그 묶음 안에서만 씀)
    std::vector<int> cnt(x1 - x0, 0);
    auto emit = [&](int y, int r) { const int need = r - std::max(y - a, 0) + 1; const size_t o = (size_t)y * W; for (int x = x0; x < x1; x++) out[o + x] = cnt[x - x0] >= need ? on : off; };
    for (int r = 0; r < H; r++) {
      const size_t o = (size_t)r * W;
      if (isMin) for (int x = x0; x < x1; x++) cnt[x - x0] = src[o + x] ? cnt[x - x0] + 1 : 0;
      else for (int x = x0; x < x1; x++) cnt[x - x0] = src[o + x] ? 0 : cnt[x - x0] + 1;
      const int y = r - b; if (y >= 0) emit(y, r);
    }
    for (int y = std::max(0, H - b); y < H; y++) emit(y, H - 1);
  }, 32);
}
U8 mmBox(const U8& src, int W, int H, double kwd, double khd, const char* ops) {
  const int kw = std::max(1, toInt32(kwd)), kh = std::max(1, toInt32(khd));
  U8 cur = src; const Scalar bv = morphologyDefaultBorderValue(); const Point anc(-1, -1);
  auto cvPass = [&](int w, int h, bool isMin) { Mat m(H, W, CV_8U, cur.data()); Mat se = getStructuringElement(MORPH_RECT, Size(w, h)); if (isMin) erode(m, m, se, anc, 1, BORDER_CONSTANT, bv); else dilate(m, m, se, anc, 1, BORDER_CONSTANT, bv); };
  for (const char* op = ops; *op; op++) { const bool isMin = *op == 'e';
    if (kw <= MM_CVMAX && kh <= MM_CVMAX) { if (kw > 1 || kh > 1) cvPass(kw, kh, isMin); continue; }
    if (kw > 1) { if (kw <= MM_CVMAX) cvPass(kw, 1, isMin); else { U8 t((size_t)W * H); rlRows(cur, t, W, H, kw, isMin); cur.swap(t); } }
    if (kh > 1) { if (kh <= MM_CVMAX) cvPass(1, kh, isMin); else { U8 t((size_t)W * H); rlCols(cur, t, W, H, kh, isMin); cur.swap(t); } } }
  return cur;
}
std::vector<Curve> curvesFromMask(const U8& arr, int W, int H, bool horizontal, double minlen, double maxthick) {
  CC cc = ccStats(u8Mat(arr, W, H)); const int* S = cc.S; const int* L = (const int*)cc.lab.data; std::vector<Curve> out;
  for (int k = 1; k < cc.n; k++) {
    const int x = S[5 * k], y = S[5 * k + 1], ww = S[5 * k + 2], hh = S[5 * k + 3];
    const int len = horizontal ? ww : hh, th = horizontal ? hh : ww;
    if (len < minlen || (th > maxthick && !(cfg.THICK_ALONG && maxthick > 2 * minlen / 7 && th < 4 * maxthick))) continue;
    Curve c;
    if (horizontal) {
      for (int cx = x; cx < x + ww; cx++) {
        int top = -1, bot = -1;
        for (int cy = y; cy < y + hh; cy++) if (L[(size_t)cy * W + cx] == k) { if (top < 0) top = cy; bot = cy; }
        if (top >= 0) { c.p.push_back(cx); c.c.push_back((top + bot) / 2.0); c.t.push_back(bot - top + 1); }
      }
    } else {
      for (int cy = y; cy < y + hh; cy++) {
        int lf = -1, rt = -1; const size_t row = (size_t)cy * W;
        for (int cx = x; cx < x + ww; cx++) if (L[row + cx] == k) { if (lf < 0) lf = cx; rt = cx; }
        if (lf >= 0) { c.p.push_back(cy); c.c.push_back((lf + rt) / 2.0); c.t.push_back(rt - lf + 1); }
      }
    }
    if (th > maxthick) { VD s2 = c.t; std::sort(s2.begin(), s2.end()); if (s2[(size_t)std::floor(0.9 * (s2.size() - 1))] > maxthick) continue; }
    if (c.p.size() >= 10) { c.th = median(c.t); out.push_back(std::move(c)); }
  }
  return out;
}
Curve smoothRule(const Curve& cv_, double xh) {
  VD c = medianFilter(cv_.c, 9); c = gauss1d(c, jsMax(2, xh * 0.25));
  Curve o; for (size_t i = 0; i < c.size(); i += 3) { o.p.push_back(cv_.p[i]); o.c.push_back(c[i]); }
  return o;
}
bool straightish(const Curve& r, double xh) {
  if (r.p.size() < 6) return false;
  const Poly f = polyfit(r.p, r.c, 3); VD d(r.c.size()); for (size_t i = 0; i < d.size(); i++) d[i] = std::fabs(r.c[i] - f(r.p[i]));
  return percentile(d, 90) < cfg.TUNE_STRAIGHT * xh;
}

bool edgeOfFill(const Mat& rgb, int W, int H, const Curve& r, bool hor, double xh) {
  const uchar* D = rgb.data; const double th = r.th ? r.th : 3; const int d0 = (int)jsRound(th / 2 + 0.3 * xh), d1 = (int)jsRound(d0 + 0.6 * xh), d2 = (int)jsRound(d1 + 2 * xh);
  const int ds = std::max(1, (int)jsRound((d1 - d0) / 5.0)), dsf = std::max(1, (int)jsRound((d2 - d1) / 6.0)), step = std::max(3, (int)jsRound(xh / 3));
  uint32_t hist[256] = {0}; std::vector<int> sg, sc, sd; int tot = 0;
  for (size_t i = 0; i < r.p.size(); i += step) {
    const double p = r.p[i], c = r.c[i];
    for (int d = d0; d <= d2; d += d <= d1 ? ds : dsf) for (int sgn = 0; sgn < 2; sgn++) {
      const double q = jsRound(sgn ? c + d : c - d), x = hor ? p : q, y = hor ? q : p;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const size_t k = 3 * ((size_t)y * W + (size_t)x); const int R = D[k], G = D[k + 1], B = D[k + 2], g = (77 * R + 150 * G + 29 * B) >> 8;
      hist[g]++; tot++;
      if (d <= d1) { sg.push_back(g); sc.push_back(std::max(R, std::max(G, B)) - std::min(R, std::min(G, B))); sd.push_back(sgn); }
    }
  }
  if (tot < 20) return false;
  int ref = 255; { double acc = 0; for (int b = 255; b >= 0; b--) { acc += hist[b]; if (acc >= 0.1 * tot) { ref = b; break; } } }
  int n[2] = {0, 0}, bad[2] = {0, 0};
  for (size_t k = 0; k < sg.size(); k++) { n[sd[k]]++; if (sg[k] < 0.7 * ref || sc[k] > 90) bad[sd[k]]++; }
  const double f0 = n[0] ? (double)bad[0] / n[0] : 0, f1 = n[1] ? (double)bad[1] / n[1] : 0;
  return jsMax(f0, f1) > 0.6;
}
Curve traceRule(const U8& ink, int W, int H, const Curve& r, bool horizontal, double xh) {
  const int L = horizontal ? W : H, CL = horizontal ? H : W;
  auto at = [&](double p, double c) -> bool { return horizontal ? ink[(size_t)c * W + (size_t)p] != 0 : ink[(size_t)p * W + (size_t)c] != 0; };
  const double edge = jsMax(6, 0.4 * xh), th0 = r.th ? r.th : 3, maxTh = jsMax(2 * th0, th0 + 4), win = jsMax(3, 0.2 * xh), maxGap = jsMax(4, 0.8 * xh), maxPass = 1.5 * xh;
  auto ext = [&](int dir, VD& rP, VD& rC) {
    const int n = (int)r.p.size(), m = std::min(n, std::max(8, toInt32(2 * xh))); VD ps, cs;
    for (int i = 0; i < m; i++) { const int k = dir > 0 ? n - 1 - i : i; ps.push_back(r.p[k]); cs.push_back(r.c[k]); }
    const Poly f = polyfit(ps, cs, 1); double slope = (f(ps[0] + dir) - f(ps[0])) * dir, p = r.p[dir > 0 ? n - 1 : 0], c = f(p);
    const double slope0 = slope, maxTurn = 0.35;
    VD outP, outC; std::vector<int> clut; size_t clut0 = 0; std::vector<std::pair<double, double>> hist; size_t hist0 = 0; double gap = 0, pass = 0;
    while (true) {
      p += dir; if (p < 2 || p > L - 3) break;
      const double pred = c + slope * dir;
      bool has = false; double bcc = 0, bt = 0;
      for (int q = (int)jsMax(0, std::floor(pred - win)); q <= (int)jsMin(CL - 1, std::ceil(pred + win)); q++) {
        if (!at(p, q)) continue;
        int a = q, b = q; while (a > 0 && at(p, a - 1) && q - a < 2 * xh) a--; while (b < CL - 1 && at(p, b + 1) && b - q < 2 * xh) b++;
        const double cc = (a + b) / 2.0, t = b - a + 1;
        if (!has || std::fabs(cc - pred) < std::fabs(bcc - pred)) { has = true; bcc = cc; bt = t; }
        q = b;
      }
      if (has && bt <= maxTh) {
        c = bcc; gap = 0; pass = 0; outP.push_back(p); outC.push_back(c); hist.push_back({p, c});
        const double h0 = bt / 2 + 2, h1 = h0 + 0.35 * xh; double inkn = 0, tot = 0;
        for (double q = jsRound(c - h1); q <= jsRound(c - h0); q++) if (q >= 0) { tot++; if (at(p, q)) inkn++; }
        for (double q = jsRound(c + h0); q <= jsRound(c + h1); q++) if (q < CL) { tot++; if (at(p, q)) inkn++; }
        clut.push_back(inkn > 0.15 * tot ? 1 : 0); if (clut.size() - clut0 > xh) clut0++;
        { const size_t cl = clut.size() - clut0; double sum = 0; for (size_t i = clut0; i < clut.size(); i++) sum += clut[i];
          if (cl >= xh / 2 && sum > 0.4 * cl) { const size_t cut = std::min(outP.size(), cl); outP.resize(outP.size() - cut); outC.resize(outC.size() - cut); break; } }
        if (hist.size() - hist0 >= 6) {
          if (hist.size() - hist0 > xh) hist0++;
          const auto& a0 = hist[hist0]; const auto& a1 = hist.back(); const double ns = (a1.second - a0.second) / (a1.first - a0.first);
          if (std::fabs(ns - slope) > 0.25 || std::fabs(ns - slope0) > maxTurn) break;
          slope = ns;
        }
      } else if (has) { if (++pass > maxPass) break; c = pred; }
      else { if (++gap > maxGap) break; c = pred; }
      if (std::fabs(slope) > 0.45 || c < edge || c > CL - 1 - edge) break;
    }
    const int w = std::max(10, toInt32(1.5 * xh)); const double tol = jsMax(1.5, 0.1 * xh);
    VD P, C; { const int n2 = (int)r.p.size(), k = std::min(w, n2); if (dir > 0) { P.assign(r.p.end() - k, r.p.end()); C.assign(r.c.end() - k, r.c.end()); } else { P.assign(r.p.begin(), r.p.begin() + k); C.assign(r.c.begin(), r.c.begin() + k); } }
    VD seqP = P, seqC = C; if (dir < 0) { std::reverse(seqP.begin(), seqP.end()); std::reverse(seqC.begin(), seqC.end()); } seqP.insert(seqP.end(), outP.begin(), outP.end()); seqC.insert(seqC.end(), outC.begin(), outC.end());
    long keep = (long)outP.size();
    for (size_t i = P.size(); i < seqP.size(); i += 2) {
      const size_t a = i > (size_t)w ? i - w : 0; VD ps2(seqP.begin() + a, seqP.begin() + i + 1), cs2(seqC.begin() + a, seqC.begin() + i + 1); const Poly f2 = polyfit(ps2, cs2, 1);
      bool some = false; for (size_t j = 0; j < cs2.size(); j++) if (std::fabs(cs2[j] - f2(ps2[j])) > tol) { some = true; break; }
      if (some) { keep = std::max(0L, (long)i - (long)P.size() - (w >> 1)); break; }
    }
    rP.assign(outP.begin(), outP.begin() + std::min((long)outP.size(), keep)); rC.assign(outC.begin(), outC.begin() + std::min((long)outC.size(), keep));
  };
  VD aP, aC, bP, bC; ext(-1, aP, aC); ext(1, bP, bC);
  if (aP.size() + bP.size() < 3) return r;
  Curve o; std::reverse(aP.begin(), aP.end()); std::reverse(aC.begin(), aC.end());
  o.p = aP; o.p.insert(o.p.end(), r.p.begin(), r.p.end()); o.p.insert(o.p.end(), bP.begin(), bP.end());
  o.c = aC; o.c.insert(o.c.end(), r.c.begin(), r.c.end()); o.c.insert(o.c.end(), bC.begin(), bC.end());
  o.th = r.th; o.ext = (int)(aP.size() + bP.size()); return o;
}
std::vector<Curve> dedupeRules(std::vector<Curve> rs, double xh) {
  std::stable_sort(rs.begin(), rs.end(), [](const Curve& a, const Curve& b) { return a.p.size() > b.p.size(); }); std::vector<Curve> kept;
  for (auto& r : rs) {
    bool dup = false;
    for (auto& k : kept) {
      const double lo = jsMax(r.p[0], k.p[0]), hi = jsMin(r.p.back(), k.p.back());
      if (hi - lo < 0.6 * (r.p.back() - r.p[0])) continue;
      const double mid = (lo + hi) / 2; auto ci = [&](const Curve& g) { size_t j = 0; while (j < g.p.size() - 1 && g.p[j] < mid) j++; return g.c[j]; };
      if (std::fabs(ci(r) - ci(k)) < 0.3 * xh) { dup = true; break; }
    }
    if (!dup) kept.push_back(r);
  }
  return kept;
}
std::vector<Curve> chainText(const std::vector<Curve>& pcs, const U8& vt, int W, int H, double xh) {
  const double maxGap = 5 * xh, tol = 0.35 * xh, minLen = 7 * xh;
  struct Pc { const Curve* c; double x0, x1, y0, y1, th; }; std::vector<Pc> P;
  for (auto& c : pcs) { const int n = (int)c.p.size(), m = std::min(n, std::max(6, toInt32(1.5 * xh)));
    const Poly fl = polyfit(VD(c.p.begin(), c.p.begin() + m), VD(c.c.begin(), c.c.begin() + m), 0), fr = polyfit(VD(c.p.end() - m, c.p.end()), VD(c.c.end() - m, c.c.end()), 0);
    P.push_back({&c, c.p[0], c.p[n - 1], fl(c.p[0]), fr(c.p[n - 1]), c.th}); }
  std::stable_sort(P.begin(), P.end(), [](const Pc& a, const Pc& b) { return a.x0 < b.x0; });
  std::vector<std::vector<int>> chains;
  auto crossesUpright = [&](double xa, double xb, double y) { const double yy = jsRound(y); if (yy < 0 || yy >= H) return false; for (int x = std::max(0, toInt32(xa)); x <= std::min(W - 1, toInt32(xb)); x++) if (vt[(size_t)yy * W + x]) return true; return false; };
  for (int qi = 0; qi < (int)P.size(); qi++) { const Pc& q = P[qi];
    int best = -1; double bd = INFINITY;
    for (int ci = 0; ci < (int)chains.size(); ci++) {
      const Pc& l = P[chains[ci].back()]; const double gap = q.x0 - l.x1;
      if (gap < 0 || gap > maxGap) continue;
      const double dy = std::fabs(q.y0 - l.y1); if (dy > tol) continue;
      if (jsMax(q.th, l.th) > 1.6 * jsMin(q.th, l.th)) continue;
      if (crossesUpright(l.x1, q.x0, (q.y0 + l.y1) / 2)) continue;
      if (dy < bd) { bd = dy; best = ci; }
    }
    if (best >= 0) chains[best].push_back(qi); else chains.push_back({qi});
  }
  std::vector<Curve> out;
  for (auto& ch : chains) {
    if (P[ch.back()].x1 - P[ch[0]].x0 < minLen) continue;
    Curve o; for (int qi : ch) { const Curve& c = *P[qi].c; o.p.insert(o.p.end(), c.p.begin(), c.p.end()); o.c.insert(o.c.end(), c.c.begin(), c.c.end()); o.t.insert(o.t.end(), c.t.begin(), c.t.end()); }
    o.th = median(o.t); out.push_back(std::move(o));
  }
  return out;
}
SText smoothText(const Curve& cv_, double xh) {
  const VD& p = cv_.p; const double L = p.back() - p[0]; const int deg = (int)clampd(toInt32(L / (10 * xh)), 1, 4);
  const VD c = medianFilter(cv_.c, toInt32(jsMax(9, 2 * xh)) | 1); const size_t n = c.size();
  VD w(n, 1.0), r(n), ar(n); Poly f;
  for (int it = 0; it < 5; it++) {
    f = polyfit(p, c, deg, &w);
    for (size_t i = 0; i < n; i++) { r[i] = c[i] - f(p[i]); ar[i] = std::fabs(r[i]); }
    const double s = 1.4826 * median(ar) + 0.5;
    for (size_t i = 0; i < n; i++) { const double q = r[i] / (2.5 * s); w[i] = 1 / (1 + q * q); }
  }
  for (size_t i = 0; i < n; i++) ar[i] = std::fabs(c[i] - f(p[i]));
  SText o; o.resid = median(ar); const int step = std::max(3, toInt32(xh / 2));
  for (size_t i = 0; i < p.size(); i += step) { o.p.push_back(p[i]); o.c.push_back(f(p[i])); }
  return o;
}
bool textBase(const Curve& cv_, const SText& s, double xh, VD& out) {
  if (cv_.t.empty()) return false;
  const VD& p = cv_.p; const double L = p.back() - p[0]; const int deg = (int)clampd(toInt32(L / (10 * xh)), 1, 4);
  VD y(cv_.c.size()); for (size_t i = 0; i < y.size(); i++) y[i] = cv_.c[i] + (cv_.t[i] - 1) / 2;
  const RFit f = robustFit(p, y, deg, xh);
  if (f.resid > 0.2 * xh) return false;
  out.resize(s.p.size()); for (size_t i = 0; i < s.p.size(); i++) out[i] = f.f(s.p[i]); return true;
}

void textLinesFromLetters(const std::vector<Curve>& pieces, const U8& txt, int W, int H, double xh, std::vector<Curve>& out) {
  const int win = std::max(4, (int)jsRound(0.9 * xh)), stepW = std::max(2, (int)jsRound(0.45 * xh)); const double half = 0.95 * xh;
  struct LL { const Curve* c; SText s; VD xs, tops, foots; }; std::vector<LL> L;
  for (auto& c : pieces) {
    SText s = smoothText(c, xh); if (s.resid >= 0.35 * xh) continue;
    auto mid = [&](double x) { const VD& p = s.p; if (x <= p[0]) return s.c[0]; if (x >= p.back()) return s.c[p.size() - 1]; size_t i = 0; while (p[i + 1] < x) i++; const double t = (x - p[i]) / (p[i + 1] - p[i]); return s.c[i] * (1 - t) + s.c[i + 1] * t; };
    VD xs, tops, foots;
    const int xa = (int)jsMax(0, std::floor(c.p[0])), xb = (int)jsMin(W, std::ceil(c.p.back()) + 1), bw = xb - xa + 1;
    double ylo = INFINITY, yhi = -INFINITY; for (double v : s.c) { ylo = jsMin(ylo, v); yhi = jsMax(yhi, v); }
    const int Y0 = (int)jsMax(0, std::floor(ylo - half)), Y1 = (int)jsMin(H - 1, std::ceil(yhi + half)); std::vector<int> PS((size_t)std::max(0, Y1 - Y0 + 1) * bw);
    for (int y = Y0; y <= Y1; y++) { const size_t o = (size_t)y * W, r = (size_t)(y - Y0) * bw; int acc = 0; PS[r] = 0; for (int x = xa; x < xb; x++) { if (txt[o + x]) acc++; PS[r + x - xa + 1] = acc; } }
    for (int x0 = xa; x0 + win <= xb; x0 += stepW) {
      const double yc = mid(x0 + win / 2.0); const int ya = (int)jsMax(Y0, std::floor(yc - half)), yb = (int)jsMin(Y1, std::ceil(yc + half));
      int top = -1, bot = -1; double n = 0; const int i0 = x0 - xa, i1 = i0 + win;
      for (int y = ya; y <= yb; y++) { const size_t r = (size_t)(y - Y0) * bw; const int row = PS[r + i1] - PS[r + i0]; if (row) { n += row; if (top < 0) top = y; bot = y; } }
      if (n < 0.06 * win * xh || bot - top < 0.35 * xh) continue;
      xs.push_back(x0 + win / 2.0); tops.push_back(top); foots.push_back(bot + 1);
    }
    if (xs.size() < 6) { Curve o; o.p = s.p; o.c = s.c; o.hasBase = textBase(c, s, xh, o.base); o.txt = true; out.push_back(std::move(o)); continue; }
    L.push_back({&c, std::move(s), std::move(xs), std::move(tops), std::move(foots)});
  }
  const int deg = 2;
  auto fitOf = [&](const VD& xs, const VD& ys, int d) { const size_t n = ys.size(); VD w(n, 1.0), r(n), ar(n); Poly f;
    for (int it = 0; it < 6; it++) { f = polyfit(xs, ys, d, &w); for (size_t i = 0; i < n; i++) { r[i] = ys[i] - f(xs[i]); ar[i] = std::fabs(r[i]); } const double sg = 1.4826 * median(ar) + 0.3; for (size_t i = 0; i < n; i++) { const double q = r[i] / (2.5 * sg); w[i] = 1 / (1 + q * q); } }
    for (size_t i = 0; i < n; i++) ar[i] = std::fabs(ys[i] - f(xs[i])); return RFit{f, median(ar)}; };
  auto mids = [](const LL& l) { VD m(l.tops.size()); for (size_t i = 0; i < m.size(); i++) m[i] = (l.tops[i] + l.foots[i]) / 2; return m; };
  auto dgOf = [&](const LL& l) { return (int)jsMin(deg, jsMax(1, std::floor((l.xs.back() - l.xs[0]) / (8 * xh)))); };
  VD sTop, sFoot, sMid;
  for (auto& l : L) { const int dg = dgOf(l); sTop.push_back(fitOf(l.xs, l.tops, dg).resid); sFoot.push_back(fitOf(l.xs, l.foots, dg).resid); sMid.push_back(fitOf(l.xs, mids(l), dg).resid); }
  int edge = 2; double best = INFINITY;                                                           // 0 top, 1 foot, 2 mid
  if (!L.empty()) { const VD* sc[3] = {&sTop, &sFoot, &sMid}; for (int k = 0; k < 3; k++) { const double m = median(*sc[k]); if (m < best) { best = m; edge = k; } } }
  const int step = std::max(3, toInt32(xh / 2));
  for (auto& l : L) {
    const VD ys = edge == 0 ? l.tops : edge == 1 ? l.foots : mids(l); const int dg = dgOf(l);
    const RFit f = fitOf(l.xs, ys, dg); if (f.resid > 0.25 * xh) continue;
    const RFit fb = fitOf(l.xs, l.foots, dg); Curve o; VD bb;
    for (double x = l.xs[0]; x <= l.xs.back(); x += step) { o.p.push_back(x); o.c.push_back(f.f(x)); bb.push_back(fb.f(x)); }
    if (fb.resid <= 0.2 * xh) { o.base = bb; o.hasBase = true; } o.txt = true; out.push_back(std::move(o));
  }
}
std::vector<Curve> rowLines(const U8& blob, const U8& ink, const Mat& rgb, int W, int H, double xh, const std::vector<Curve>& rulesH) {
  auto at = [](const Curve& r, double x, double& v) { if (x < r.p[0] || x > r.p.back()) return false; size_t k = 0; while (k + 2 < r.p.size() && r.p[k + 1] < x) k++; const double a = r.p[k], b = k + 1 < r.p.size() ? r.p[k + 1] : a, t = b > a ? (x - a) / (b - a) : 0; v = r.c[k] * (1 - t) + (k + 1 < r.c.size() ? r.c[k + 1] : r.c[k]) * t; return true; };
  const uchar* RGB = rgb.data; const int nch = rgb.channels(); struct Pq { double x0, x1, cm, th; int up, dn; }; std::vector<Pq> P;
  for (auto& pc : curvesFromMask(blob, W, H, true, 1.2 * xh, 2.6 * xh)) {
    const int n = (int)pc.p.size(); const double x0 = pc.p[0], x1 = pc.p[n - 1], xm = (x0 + x1) / 2, c0 = median(pc.c);
    int up = -1, dn = -1; double upm = 0, dnm = 0;
    for (int ri = 0; ri < (int)rulesH.size(); ri++) { const Curve& r = rulesH[ri]; double a, b, m; if (!at(r, x0, a) || !at(r, x1, b) || !at(r, xm, m)) continue;
      if (m < c0 && (up < 0 || m > upm)) { up = ri; upm = m; } if (m > c0 && (dn < 0 || m < dnm)) { dn = ri; dnm = m; } }
    if (up < 0 || dn < 0 || dnm - upm > 3.5 * xh) continue;
    const int ya = (int)std::ceil(upm + 0.15 * xh), yb = (int)std::floor(dnm - 0.15 * xh), need = std::max(2, toInt32(0.04 * (x1 - x0)));
    int top = -1, bot = -1;
    for (int y = ya; y <= yb; y++) { int k = 0; if (y >= 0 && y < H) for (int x = toInt32(x0); x <= x1; x++) if (x >= 0 && x < W && ink[(size_t)y * W + x]) k++; if (k >= need) { if (top < 0) top = y; bot = y; } }
    if (top < 0 || bot - top < 0.5 * xh) continue;
    const double cm = (top + bot) / 2.0; double cs = 0, cn = 0;
    for (int i = 0; i < n; i += 2) {
      const int x = toInt32(pc.p[i]);
      for (int y = std::max(0, toInt32(pc.c[i] - 0.5 * xh)); y <= std::min(H - 1, toInt32(pc.c[i] + 0.5 * xh)); y++) {
        const size_t o = ((size_t)y * W + x) * nch; const int R0 = RGB[o], G0 = RGB[o + 1], B0 = RGB[o + 2];
        if (R0 + G0 + B0 < 420) { cs += std::max(R0, std::max(G0, B0)) - std::min(R0, std::min(G0, B0)); cn++; }
      }
    }
    if (cn < 10 || cs / cn > 55) continue;
    P.push_back({x0, x1, cm, (double)(bot - top), up, dn});
  }
  std::stable_sort(P.begin(), P.end(), [](const Pq& a, const Pq& b) { return a.x0 < b.x0; });
  std::vector<std::vector<int>> chains;
  for (int qi = 0; qi < (int)P.size(); qi++) { const Pq& q = P[qi]; int best = -1; double bd = 0;
    for (int ci = 0; ci < (int)chains.size(); ci++) { const Pq& l = P[chains[ci].back()]; const double d = std::fabs(q.cm - l.cm);
      if (l.up != q.up || l.dn != q.dn || q.x0 <= l.x1 || q.x0 - l.x1 > 12 * xh) continue;
      if (d < 0.35 * xh && q.th < 1.4 * l.th && q.th > 0.7 * l.th && (best < 0 || d < bd)) { best = ci; bd = d; } }
    if (best >= 0) chains[best].push_back(qi); else chains.push_back({qi}); }
  std::vector<Curve> out; const int step = std::max(3, toInt32(xh / 2));
  for (auto& ch : chains) {
    if (ch.size() < 2 || P[ch.back()].x1 - P[ch[0]].x0 < 6 * xh) continue;
    VD cms; for (int qi : ch) cms.push_back(P[qi].cm); const double T = median(cms);
    std::vector<int> keep; for (int qi : ch) if (std::fabs(P[qi].cm - T) < 0.3 * xh) keep.push_back(qi); if (keep.size() < 2) continue;
    VD ths; for (int qi : keep) ths.push_back(P[qi].th); const double hh = 0.35 * median(ths); VD p, c;
    for (int qi : keep) for (double x = P[qi].x0; x <= P[qi].x1; x += step) { p.push_back(x); c.push_back(P[qi].cm); }
    Curve a, b; a.p = b.p = p; a.c.resize(c.size()); b.c.resize(c.size()); for (size_t i = 0; i < c.size(); i++) { a.c[i] = c[i] - hh; b.c[i] = c[i] + hh; } a.T = T - hh; b.T = T + hh; a.hasT = b.hasT = true; a.weak = b.weak = 1; out.push_back(a); out.push_back(b);
  }
  return out;
}
Det detect(const Mat& rgb) {
  const int W = rgb.cols, H = rgb.rows; Mat gray; cvtColor(rgb, gray, COLOR_RGB2GRAY); Det D;
  const double xh = textHeight(inkMask(gray), W, H); const U8 ink = inkMask(gray, xh); D.xh = xh;
  const int hk = toInt32(3.2 * xh), vk = toInt32(3.2 * xh);
  const U8 hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3), vt = closeR(openR(ink, W, H, 1, vk), W, H, 3, 1.5 * xh);
  auto rules = [&](const U8& mask, bool hor, double minlen) {
    const int CL = hor ? H : W; const double edge = jsMax(6, 0.4 * xh); std::vector<Curve> rs;
    for (auto& c : curvesFromMask(mask, W, H, hor, minlen, 0.9 * xh)) { const double m = median(c.c); if (!(m > edge && m < CL - 1 - edge)) continue; if (!straightish(smoothRule(c, xh), xh)) continue; if (edgeOfFill(rgb, W, H, c, hor, xh)) continue; rs.push_back(traceRule(ink, W, H, c, hor, xh)); }
    rs = dedupeRules(rs, xh); std::vector<Curve> o; for (auto& c : rs) o.push_back(smoothRule(c, xh)); return o;
  };
  D.rulesH = rules(hz, true, jsMax(W * 0.10, 8 * xh)); D.rulesV = rules(vt, false, jsMax(H * 0.06, 6 * xh));
  const size_t N = (size_t)W * H; U8 both(N); for (size_t i = 0; i < N; i++) both[i] = hz[i] | vt[i];
  const U8 bd = dilateR(both, W, H, 5, 5); U8 txt0(N); for (size_t i = 0; i < N; i++) txt0[i] = ink[i] && !bd[i] ? 255 : 0;
  const U8 txt = openR(txt0, W, H, 2, 2);
  U8 blob = openR(closeR(txt, W, H, 1.6 * xh, 1), W, H, 0.8 * xh, std::max(2, toInt32(0.3 * xh)));
  const U8 vd = dilateR(vt, W, H, toInt32(0.3 * xh) | 1, 3);
  for (size_t i = 0; i < N; i++) if (vd[i]) blob[i] = 0;
  const std::vector<Curve> pieces = chainText(curvesFromMask(blob, W, H, true, 2.5 * xh, 2.6 * xh), vt, W, H, xh);
  textLinesFromLetters(pieces, txt, W, H, xh, D.tlines);
  D.rowlines = rowLines(blob, ink, rgb, W, H, xh, D.rulesH);
  return D;
}
}
