// 책 쪽 펴기 - 웹 엔진 scan3d.js D3.page2d 1:1 (설명은 bd_book.h). 길어서 bk/ 의 조각으로 나눠 둠(p1 딸린 함수 · p2 잣대 만들기 · p3 지도 · 펴기 · 마무리)
#include "bd_book.h"
#include "bd_detect.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <chrono>
#include <cmath>
#include <cstring>
#include <functional>
#include <map>
#include <memory>
#include <set>
#include <cstdlib>
namespace bd {
using namespace cv;
#include "bk/p1_helpers.inc"
#include "bk/p2_page_a.inc"
static Det detectBow(const Mat& img) { const bool t0 = cfg.THICK_ALONG; cfg.THICK_ALONG = true; Det d; try { d = detect(img); } catch (...) { cfg.THICK_ALONG = t0; throw; } cfg.THICK_ALONG = t0; return d; }   // 휜 글줄: 띠의 두께를 줄을 따라 재서 판단
Page2dOut page2d(const Mat& photoS, const Mat& photoF, const Quad& quad, double longSide, double f35, const Page2dOpts& opts) {
  Page2dOut OUT; typedef std::chrono::steady_clock CK; const auto T0 = CK::now(); auto tm0 = T0; auto tmAdd = [&](const char* kq) { const auto n = CK::now(); OUT.tms.push_back({kq, std::chrono::duration<double, std::milli>(n - tm0).count()}); tm0 = n; };
  const int PW = photoS.cols, PH = photoS.rows; auto dist = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); }; const P2 tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
  double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
  { double cs[4][2]; for (int i = 0; i < 4; i++) { cs[i][0] = quad[i][0]; cs[i][1] = quad[i][1]; } double a; if (metricAspect(cs, PW, PH, f35, a)) { const double n = w0 / h0; if (a != 0 && a / n > 0.85 && a / n < 1.18) { const double s2 = std::sqrt(w0 * h0); w0 = s2 * std::sqrt(a); h0 = s2 / std::sqrt(a); } } }
  const double sc = 2000 / jsMax(w0, h0); const int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  double Hinv[9], Hf[9]; Mat I1;
  { std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)quad[i][0], (float)quad[i][1])); dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
    Mat Mp = getPerspectiveTransform(sp, dp), Mi = getPerspectiveTransform(dp, sp); for (int i = 0; i < 9; i++) { Hf[i] = ((const double*)Mp.data)[i]; Hinv[i] = ((const double*)Mi.data)[i]; }
    warpPerspective(photoS, I1, Mp, Size(W, H), INTER_LINEAR, BORDER_REPLICATE, Scalar()); }
  if (opts.inv) bitwise_not(I1, I1);
  auto toPhoto = [&](double x, double y, double* o) { const double z = Hinv[6] * x + Hinv[7] * y + Hinv[8]; o[0] = (Hinv[0] * x + Hinv[1] * y + Hinv[2]) / z; o[1] = (Hinv[3] * x + Hinv[4] * y + Hinv[5]) / z; };
  auto fw = [&](double x, double y, double* o) { const double z = Hf[6] * x + Hf[7] * y + Hf[8]; o[0] = (Hf[0] * x + Hf[1] * y + Hf[2]) / z; o[1] = (Hf[3] * x + Hf[4] * y + Hf[5]) / z; };
  tmAdd("warp");
  std::vector<std::array<double, 4>> FIGS; if (opts.hasLines) for (auto& f : opts.lfb) { double mnx = INFINITY, mny = INFINITY, mxx = -INFINITY, mxy = -INFINITY; for (auto& p : f) { double q[2]; fw(p[0], p[1], q); mnx = jsMin(mnx, q[0]); mny = jsMin(mny, q[1]); mxx = jsMax(mxx, q[0]); mxy = jsMax(mxy, q[1]); } FIGS.push_back({mnx, mny, mxx, mxy}); }
  Det d; bool hasD = false; double reused = 0;
  if (opts.hasLines && opts.ltl.size() >= 4) {
    double c0[2], a1[2], b1[2], a2[2], b2[2]; toPhoto(W / 2.0, H / 2.0, c0); fw(c0[0] - 50, c0[1], a1); fw(c0[0] + 50, c0[1], b1); fw(c0[0], c0[1] - 50, a2); fw(c0[0], c0[1] + 50, b2);
    const double s1 = std::sqrt(jsHypot(b1[0] - a1[0], b1[1] - a1[1]) * jsHypot(b2[0] - a2[0], b2[1] - a2[1])) / 100;
    auto conv = [&](const std::vector<Curve>& L) { std::vector<Curve> o; for (auto& g : L) { std::vector<P2> pc; for (size_t i = 0; i < g.p.size(); i++) { double q[2]; fw(g.p[i], g.c[i], q); if (q[0] >= -50 && q[0] <= W + 50 && q[1] >= 0 && q[1] < H) pc.push_back({q[0], q[1]}); }
        std::stable_sort(pc.begin(), pc.end(), [](const P2& u, const P2& v) { return u[0] < v[0]; }); if (pc.size() < 6) continue; Curve c; for (auto& q : pc) { c.p.push_back(q[0]); c.c.push_back(q[1]); } o.push_back(c); } return o; };
    d.xh = opts.lxh * s1; d.tlines = conv(opts.ltl); d.rulesH = conv(opts.lrh); reused = (double)d.tlines.size(); hasD = true;
  }
  if (!hasD) d = detectBow(I1);
  const double xh = d.xh; tmAdd("detect");
  Mat gray; cvtColor(I1, gray, COLOR_RGB2GRAY); if (!gray.isContinuous()) gray = gray.clone(); const uchar* G = gray.data;
  JLog log; log.num("W", W); log.num("H", H); log.num("xh", xh); log.num("reused", reused);
  struct { double x0, y0, x1, y1; } BK = {opts.bx0, opts.by0, opts.bx1, opts.by1};
  U8 weakU; const U8 inkU = inkMask(gray, xh, &weakU, 0.9); const uint8_t* inkP = inkU.data(); const uint8_t* weakP = weakU.data();
  std::string why; bool hand = false; int joinN = 0, sameLine = 0, mixedPage = -1;
  // 줄의 진짜 끝: 줄 찾기가 멈춘 곳 너머로 잉크를 따라감(책 안쪽으로 말리는 곳에서 한 글자쯤 덜 감)
  auto endOf = [&](BRow& r, int dir, std::vector<P2>* add) { if (!r.hasHx) { const LetterH m = rowLetterH(r, inkP, W, H, xh); r.hx = m.h; r.dy = m.dy; r.hasHx = true; r.hasDy = true; }
    const EndXY f = followEnd(r, dir, inkP, weakP, W, H, r.hx, jsMax(4 * r.hx, dir < 0 ? r.x0 - (BK.x0 - 0.04) * W : (BK.x1 + 0.04) * W - r.x1), add); if (dir < 0) r.ey0 = f.y; else r.ey1 = f.y; return f.x; };
#include "bk/p2_page_b.inc"
#include "bk/p3_page_c.inc"
}
bool parsePage2d(const double* a, size_t n, Quad& quad, double& lng, double& f35, Page2dOpts& o) { size_t i = 0; bool bad = false; auto nx = [&]() { if (i >= n) { bad = true; return 0.0; } return a[i++]; }; if (n < 17) return false;
  lng = nx(); f35 = nx(); o.inv = nx() != 0; o.bx0 = nx(); o.by0 = nx(); o.bx1 = nx(); o.by1 = nx(); for (int k = 0; k < 4; k++) { quad[k][0] = nx(); quad[k][1] = nx(); }
  long m = (long)nx(); if (m < 0 || m > 100000) return false; o.hasShape = m > 0; for (long k = 0; k < m && !bad; k++) { const double x = nx(), y = nx(); o.shape.push_back({x, y}); }
  m = (long)nx(); if (m < 0 || m > 10000) return false; for (long k = 0; k < m && !bad; k++) { const long c = (long)nx(); if (c < 0 || c > 100000) return false; std::vector<P2> pq; for (long j = 0; j < c && !bad; j++) { const double x = nx(), y = nx(); pq.push_back({x, y}); } o.keep.push_back(pq); }
  o.hasLines = nx() != 0; if (o.hasLines) { o.lxh = nx(); o.ln = (int)nx(); for (int w = 0; w < 2; w++) { m = (long)nx(); if (m < 0 || m > 100000) return false; for (long k = 0; k < m && !bad; k++) { const long c = (long)nx(); if (c < 0 || c > 1000000) return false; Curve cv_; for (long j = 0; j < c && !bad; j++) cv_.p.push_back(nx()); for (long j = 0; j < c && !bad; j++) cv_.c.push_back(nx()); (w ? o.lrh : o.ltl).push_back(cv_); } }
    m = (long)nx(); if (m < 0 || m > 100000) return false; for (long k = 0; k < m && !bad; k++) { std::array<P2, 4> f; for (int j = 0; j < 4; j++) { f[j][0] = nx(); f[j][1] = nx(); } o.lfb.push_back(f); } }
  return !bad; }
BlkBands blkBands(const VF& N, int W, int H, double xh0) { BlkBands R; const double xh = jsMax(4, xh0 ? xh0 : 20); if (N.size() != (size_t)W * H) return R;
  std::vector<int> dk(H); const double need = jsMax(3, 0.002 * W); for (int y = 0; y < H; y++) { int n = 0; const size_t o = (size_t)y * W; for (int x = 0; x < W; x += 2) if ((double)N[o + x] < 0.55) n++; dk[y] = n; }
  struct Bd { int y0, y1; }; std::vector<Bd> bs; int s = -1; double gap = 0; for (int y = 0; y <= H; y++) { const bool on = y < H && dk[y] >= need; if (on) { if (s < 0) s = y; gap = 0; } else if (s >= 0 && ++gap > 0.25 * xh) { const int e = (int)(y - gap); if (e - s + 1 >= 0.4 * xh) bs.push_back({s, e}); s = -1; gap = 0; } }
  if (s >= 0) bs.push_back({s, H - 1}); if (bs.size() < 2) return R;
  std::vector<Bd> ln; for (auto& b : bs) if (b.y1 - b.y0 >= 0.6 * xh && b.y1 - b.y0 <= 2.6 * xh) ln.push_back(b); VD d; for (size_t i = 1; i < ln.size(); i++) { const double v = ln[i].y0 - ln[i - 1].y0; if (v > 0.8 * xh && v < 4 * xh) d.push_back(v); }
  R.hasLs = d.size() >= 2; const double ls = R.hasLs ? median(d) : 0; const Bd B = bs.back(), A = bs[bs.size() - 2]; R.ft = R.hasLs && ls ? (B.y0 - A.y0 > 1.6 * ls ? 1 : 0) : 0;
  VD lefts; for (auto& b : ln) { int xl = -1; for (int x = 0; x < W && xl < 0; x += 2) for (int y = b.y0; y <= b.y1; y += 2) if ((double)N[(size_t)y * W + x] < 0.55) { xl = x; break; } int xr = -1; for (int x = W - 1; x >= 0 && xr < 0; x -= 2) for (int y = b.y0; y <= b.y1; y += 2) if ((double)N[(size_t)y * W + x] < 0.55) { xr = x; break; } if (xl >= 0 && xr - xl > 0.6 * W) lefts.push_back(xl); }
  R.ok = true; R.bl = B.y1; if (R.hasLs && ls) R.ls = jsRound(ls); else R.hasLs = false; R.hasCl = lefts.size() >= 3; if (R.hasCl) R.cl = jsRound(median(lefts)); return R; }
#include "bk/p4_find.inc"
}
