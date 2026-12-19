#include "bd_scan.h"
#include "bd_hyb.h"
#include "bd_pic.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <numeric>
#include <chrono>
namespace bd {
using namespace cv;
static void compose(Mat& MX, Mat& MY, const Mat& rx, const Mat& ry) { Mat a, b; remap(MX, a, rx, ry, INTER_LINEAR, BORDER_REPLICATE, Scalar()); remap(MY, b, rx, ry, INTER_LINEAR, BORDER_REPLICATE, Scalar()); MX = a; MY = b; }
template <class Fx, class Fy> static void fillMap(Mat& rx, Mat& ry, int W, int H, Fx fx, Fy fy) { rx.create(H, W, CV_32F); ry.create(H, W, CV_32F); float* RX = (float*)rx.data; float* RY = (float*)ry.data;
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { const size_t i = (size_t)y * W + x; RX[i] = (float)fx(x, y, i); RY[i] = (float)fy(x, y, i); } }
static std::vector<Curve> cat(const std::vector<Curve>& a, const std::vector<Curve>& b) { std::vector<Curve> o = a; o.insert(o.end(), b.begin(), b.end()); return o; }

ScanOut runScan(const Mat& rgb, const double corners[4][2], double longSide, const ScanOpts& opts) {
  ScanOut R;   // (4단계 4a ①) 그림(opts.flat) 길도 여기서: 휜 변이 있으면 picFlatMap 지도로 펴고, 색은 표지 방식(photoFinish "fit")
  auto rsT = std::chrono::steady_clock::now(); auto RSL = [&](const char* k) { const auto n = std::chrono::steady_clock::now(); const double d = std::chrono::duration<double, std::milli>(n - rsT).count(); rsT = n; for (auto& e : R.tms) if (e.first == k) { e.second += d; return; } R.tms.push_back({k, d}); };   // JS RSL
  auto dist = [](const double* a, const double* b) { return jsHypot(a[0] - b[0], a[1] - b[1]); };
  const double *tl = corners[0], *tr = corners[1], *br = corners[2], *bl = corners[3];
  double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
  { double a; if (metricAspect(corners, rgb.cols, rgb.rows, opts.f35, a)) { const double n = w0 / h0; if (a != 0 && a / n > 0.85 && a / n < 1.18) { const double s = std::sqrt(w0 * h0); w0 = s * std::sqrt(a); h0 = s / std::sqrt(a); } } }
  const double sc = longSide / jsMax(w0, h0);
  int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  M3 HiA;
  Mat warped;
  { std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)corners[i][0], (float)corners[i][1]));
    dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
    Mat Mp = getPerspectiveTransform(sp, dp); M3 MpA; for (int i = 0; i < 9; i++) MpA[i] = ((const double*)Mp.data)[i];
    if (opts.flat) { PicFlat pf; try { Quad Qc; for (int i = 0; i < 4; i++) Qc[i] = {corners[i][0], corners[i][1]}; pf = picFlatMap(rgb, Qc, W, H, opts.f35); } catch (...) { pf = PicFlat(); }
      if (pf.has) remap(rgb, warped, pf.MX, pf.MY, INTER_CUBIC, BORDER_REPLICATE, Scalar()); R.picFlat = pf.has; R.picSag = pf.sag; }
    if (warped.empty()) warpPerspective(rgb, warped, Mp, Size(W, H), INTER_CUBIC, BORDER_REPLICATE, Scalar()); HiA = inv3(MpA); }
  RSL("warp");
  const Mat& photo = rgb;
  const int trim = toInt32(0.004 * std::max(W, H));
  Mat base = warped(Rect(trim, trim, W - 2 * trim, H - 2 * trim)).clone(); warped.release();
  W = base.cols; H = base.rows; size_t N = (size_t)W * H;
  const uchar* BD = base.data; VD gs; for (size_t i = 0; i < N; i += 13) gs.push_back(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
  const double g60 = percentile256(gs, 60); VD pr, pg, pb;
  for (size_t i = 0, j = 0; i < N; i += 13, j++) if (gs[j] >= g60) { pr.push_back(BD[3 * i]); pg.push_back(BD[3 * i + 1]); pb.push_back(BD[3 * i + 2]); }
  const Scalar paper(percentile256(pr, 50), percentile256(pg, 50), percentile256(pb, 50), 255);
  RSL("paper");
  { float hb[64] = {0}; for (double v : gs) hb[std::min(63, toInt32(v) >> 2)]++;
    int mb = 0; double best = -1; for (int b = 0; b < 64; b++) { double t = 0; for (int k = -2; k <= 2; k++) { const int j = b + k; if (j >= 0 && j < 64) t += (double)hb[j] * (3 - std::abs(k)); } if (t > best) { best = t; mb = b; } }
    const double p95 = percentile256(gs, 95), ratio = (mb * 4 + 2) / jsMax(p95, 1);
    if (ratio < 0.6 || opts.flat) { PhotoOut out = photoFinish(base, opts.flat || opts.picTone ? "fit" : "photo"); RSL("photofin"); R.W = W; R.H = H; R.black = 0; R.xh = 20; R.rows = {Row()}; R.tru = std::move(out.rgba); R.bw8 = std::move(out.bw8); R.photo = true; return R; } }

  const double DS = 0.5; int WF0 = W, HF0 = H; Mat baseF; bool hasF = false; double sx2 = 1, sy2 = 1;
  if (DS < 1 && std::max(W, H) * DS >= 900) { Mat sm; resize(base, sm, Size((int)jsRound(W * DS), (int)jsRound(H * DS)), 0, 0, INTER_AREA); baseF = base; hasF = true; sx2 = (double)sm.cols / W; sy2 = (double)sm.rows / H; base = sm; W = sm.cols; H = sm.rows; N = (size_t)W * H; }
  const double pxs = hasF ? (sx2 + sy2) / 2 : 1;
  const bool orientOn = !opts.noOrient; int orientDeg = 0; bool oSide = false;
  auto turnPage = [&](int deg) {
    const int k = deg / 90, code = k == 1 ? ROTATE_90_CLOCKWISE : k == 2 ? ROTATE_180 : ROTATE_90_COUNTERCLOCKWISE; const double Wu = WF0 + 2 * trim, Hu = HF0 + 2 * trim;
    HiA = mul3(HiA, k == 1 ? M3{0, 1, 0, -1, 0, Hu - 1, 0, 0, 1} : k == 2 ? M3{-1, 0, Wu - 1, 0, -1, Hu - 1, 0, 0, 1} : M3{0, -1, Wu - 1, 1, 0, 0, 0, 0, 1});
    { Mat o; rotate(base, o, code); base = o; } if (hasF) { Mat o; rotate(baseF, o, code); baseF = o; }
    if (k % 2) { std::swap(WF0, HF0); std::swap(sx2, sy2); }
    W = base.cols; H = base.rows; N = (size_t)W * H; orientDeg = (orientDeg + deg) % 360;
  };
  if (orientOn) { const Side sd = docSide(base, [&]() { return (int)longLines(detect(base), W).size(); }); oSide = sd.side; if (sd.deg) turnPage(sd.deg); RSL("orient"); }
  Det d0 = detect(hasF ? baseF : base); std::vector<Row> rows = {stageRow(d0)};
  RSL("detect0");
  auto rowF = [&](Row r) { if (!hasF) return r; for (RowK* k : {&r.h, &r.v, &r.t}) if (k->has) { k->med = k->med / pxs; k->max = k->max / pxs; } return r; };
  auto toS = [&](const Det& dd) { if (!hasF) return dd; Det o = dd; o.xh = dd.xh * pxs;
    auto dn = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { const double kp = hor ? sx2 : sy2, kc = hor ? sy2 : sx2; for (double& v : g.p) v = (v + 0.5) * kp - 0.5; for (double& v : g.c) v = (v + 0.5) * kc - 0.5; if (g.hasBase) for (double& v : g.base) v = (v + 0.5) * kc - 0.5; } };
    dn(o.rulesH, true); dn(o.tlines, true); dn(o.rulesV, false); dn(o.rowlines, true); return o; };
  { M3 F;
    if (refineFrame(d0, WF0, HF0, F)) {
      const M3 Sd = {sx2, 0, 0, 0, sy2, 0, 0, 0, 1}, Fs = hasF ? mul3(Sd, mul3(F, inv3(Sd))) : F;
      Mat Fm = Mat(3, 3, CV_64F, (void*)Fs.data()).clone(), b2; warpPerspective(base, b2, Fm, Size(W, H), INTER_CUBIC, BORDER_REPLICATE, Scalar()); base = b2;
      const M3 Fi = inv3(F), Tt = {1, 0, (double)trim, 0, 1, (double)trim, 0, 0, 1}, Tti = {1, 0, -(double)trim, 0, 1, -(double)trim, 0, 0, 1};
      HiA = mul3(HiA, mul3(Tt, mul3(Fi, Tti)));
      auto carry = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { const size_t n = g.p.size(); std::vector<std::array<double, 2>> q(n);
          for (size_t i = 0; i < n; i++) { const double x = hor ? g.p[i] : g.c[i], y = hor ? g.c[i] : g.p[i], z = F[6] * x + F[7] * y + F[8]; q[i] = {(F[0] * x + F[1] * y + F[2]) / z, (F[3] * x + F[4] * y + F[5]) / z}; }
          std::vector<size_t> o(n); std::iota(o.begin(), o.end(), 0); const int ax = hor ? 0 : 1; std::stable_sort(o.begin(), o.end(), [&](size_t a, size_t b) { return q[a][ax] < q[b][ax]; });
          VD t2; if (g.t.size() == n) { t2.resize(n); for (size_t i = 0; i < n; i++) t2[i] = g.t[o[i]]; g.t = t2; }
          for (size_t i = 0; i < n; i++) { g.p[i] = hor ? q[o[i]][0] : q[o[i]][1]; g.c[i] = hor ? q[o[i]][1] : q[o[i]][0]; } } };
      carry(d0.rulesH, true); carry(d0.tlines, true); carry(d0.rulesV, false); carry(d0.rowlines, true);
      rows[0] = stageRow(d0);
    } }
  Det d = toS(d0);
  if (orientOn && !oSide && !orientDeg) {
    if (docFlip(base, d) == 180) {
      turnPage(180);
      auto flip = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { const size_t n = g.p.size(); const double P = (hor ? WF0 : HF0) - 1, C = (hor ? HF0 : WF0) - 1; Curve o = g;
          for (size_t i = 0; i < n; i++) { o.p[i] = P - g.p[n - 1 - i]; o.c[i] = C - g.c[n - 1 - i]; }
          if (g.hasBase) for (size_t i = 0; i < n; i++) o.base[i] = 2 * o.c[i] - (C - g.base[n - 1 - i]);
          std::reverse(o.t.begin(), o.t.end()); if (g.hasT) o.T = C - g.T; g = o; } };
      flip(d0.rulesH, true); flip(d0.tlines, true); flip(d0.rulesV, false); flip(d0.rowlines, true);
      rows[0] = stageRow(d0); d = toS(d0);
    }
    RSL("orient");
  }
  const double xh = d.xh;
  RSL("stiff");
  { const Row& r0 = rows[0]; const double ww = jsMax(r0.h.has ? r0.h.max : 0, r0.v.has ? r0.v.max : 0); R.w0rel = ww / std::max(WF0, HF0);
    if (!opts.noHyb && ww > 0.012 * std::max(WF0, HF0)) { if (opts.hybWeb) { R.status = 1; R.orient = orientDeg; return R; }
      // (4단계 4b) 많이 휜 장: 3D 종이 면 길(runScanHyb). 이미 읽은 사진을 넘김(긴 변 3400 까지) + 여기서 찾은 줄(d0)
      base.release(); baseF.release(); const int k3 = orientDeg / 90; const double k3s = jsMin(1, 3400.0 / std::max(photo.cols, photo.rows)); Mat ph3 = photo;
      if (k3s < 1) resize(photo, ph3, Size((int)jsRound(photo.cols * k3s), (int)jsRound(photo.rows * k3s)), 0, 0, INTER_AREA);
      const double kq = (double)ph3.cols / photo.cols; HybPre pre; pre.d = &d0; pre.W = WF0; pre.k = kq; pre.h = HiA; pre.trim = trim;
      double cq[4][2]; for (int i = 0; i < 4; i++) { const int j = (i - k3 + 4) % 4; cq[i][0] = corners[j][0] * kq; cq[i][1] = corners[j][1] * kq; }
      HybOut ho = runScanHyb(ph3, cq, longSide, &pre, opts.f35); RSL("hyb");
      R.hyb = true; R.orient = orientDeg; R.W = ho.W; R.H = ho.H; R.ng = std::move(ho.ng); R.black = ho.black; R.xh = ho.xh; R.rows = std::move(ho.rows); R.guides = std::move(ho.guides); R.tru = std::move(ho.tru);
      R.hasNet = ho.hasNet; R.net = std::move(ho.net); R.netMj = std::move(ho.netMj); R.netK = kq; R.hybT = std::move(ho.tms); R.hybIts[0] = ho.its[0]; R.hybIts[1] = ho.its[1]; return R; } }
  const bool isCard = W > H && (double)W / H >= 1.55 && (double)W / H <= 1.63;
  Stiff stiff; if (isCard) stiff.mode = 0; else stiff = surfaceStiffness(cat(d0.rulesH, d0.tlines), d0.xh, WF0, HF0);
  R.stiffMode = stiff.mode;
  RSL("surfstiff");
  Mat MX, MY, cur = base; bool curIsBase = true;
  fillMap(MX, MY, W, H, [](int x, int, size_t) { return (double)x; }, [](int, int y, size_t) { return (double)y; });
  auto cut = [&]() { Mat nxt; remap(base, nxt, MX, MY, INTER_CUBIC, BORDER_CONSTANT, paper); cur = nxt; curIsBase = false; };
  const bool forceFlat = stiff.mode == 0; const int MAXP = forceFlat ? 0 : 7;
  for (int it = 0; it < MAXP; it++) {
    if (it == 0 && worstOf(rows[0]) <= 3) break;
    if (it >= 1) { const double a = worstOf(rows[rows.size() - 2]), b = worstOf(rows[rows.size() - 1]); if (b <= 3 || (it >= 3 && b > 0.8 * a)) break; }
    const bool smooth = stiff.mode == 1; VF dy, dx; bool hy = false, hx = false;
    if (smooth) { PolyM m; if (fitPoly(cat(d.rulesH, d.tlines), true, d.xh, W, H, pxs, m)) { dy = polyField(m, W, H); hy = true; } if (fitPoly(d.rulesV, false, d.xh, W, H, pxs, m)) { dx = polyField(m, W, H); hx = true; } }
    else { hy = fitSurface(cat(d.rulesH, d.tlines), true, d.xh, W, H, pxs, &dy, nullptr); hx = fitSurface(d.rulesV, false, d.xh, W, H, pxs, &dx, nullptr); }
    if (!hy && !hx) break;
    Mat rx, ry; fillMap(rx, ry, W, H, [&](int x, int, size_t i) { return x + (hx ? (double)dx[i] : 0); }, [&](int, int y, size_t i) { return y + (hy ? (double)dy[i] : 0); });
    const Mat pMX = MX, pMY = MY, pCur = cur; const bool pIsBase = curIsBase; const Det pD = d;
    compose(MX, MY, rx, ry); cut();
    d = detect(cur); rows.push_back(rowF(stageRow(d)));
    if (worstOf(rows[rows.size() - 1]) > worstOf(rows[rows.size() - 2])) { MX = pMX; MY = pMY; cur = pCur; curIsBase = pIsBase; d = pD; rows.pop_back(); break; }
  }
  RSL("passes");
  if (stiff.mode == 2) {
    VF dy, dx; std::vector<Curve> gh = cat(cat(d.rulesH, finishText(d.tlines)), d.rowlines);
    const bool hy = localField(gh, true, d.xh, W, H, dy), hx = localField(d.rulesV, false, d.xh, W, H, dx);
    if (hy || hx) { Mat rx, ry; fillMap(rx, ry, W, H, [&](int x, int, size_t i) { return x + (hx ? (double)dx[i] : 0); }, [&](int, int y, size_t i) { return y + (hy ? (double)dy[i] : 0); });
      compose(MX, MY, rx, ry); cut(); d = detect(cur); rows.push_back(rowF(stageRow(d))); }
  }
  RSL("local");
  bool flatKept = false;
  if (rows.size() > 1 || forceFlat) {
    const double w0f = hasF && rows.size() > 1 ? worstOf(rowF(stageRow(detect(base)))) : worstOf(rows[0]), w1 = worstOf(rows.back());
    const size_t nG = d0.rulesH.size() + d0.rulesV.size() + d0.tlines.size();
    auto tiltOf = [](const std::vector<Curve>& L) { VD o; for (auto& g : L) if (g.p.size() >= 10) { const Poly f = polyfit(g.p, g.c, 1); o.push_back(std::fabs(f(g.p.back()) - f(g.p[0]))); } return o; };
    const VD tH = tiltOf(cat(d0.rulesH, d0.tlines)), tV = tiltOf(d0.rulesV); const double lim = 0.004 * std::max(WF0, HF0);
    const bool level = (tH.empty() || median(tH) <= lim) && (tV.empty() || median(tV) <= lim), few = nG <= 15 && level;
    const bool gainless = stiff.mode == 1 ? false : w0f - w1 < jsMax(1, 0.3 * w0f);
    if (forceFlat || (w0f > 0 && w0f <= lim && (gainless || few))) {
      flatKept = true; cur = base; curIsBase = true; d = toS(d0); rows.resize(1);
      Slant ks;
      if (flatSlant(d0, WF0, HF0, ks)) {
        fillMap(MX, MY, W, H, [&](int x, int y, size_t) { return x + ks.av * (y - H / 2.0); }, [&](int x, int y, size_t) { return y + ks.a * (x - W / 2.0); });
        cut();
        auto mv = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { Curve o = g; for (size_t i = 0; i < g.p.size(); i++) { const double x = hor ? g.p[i] : g.c[i], y = hor ? g.c[i] : g.p[i], qx = x - ks.av * (y - H / 2.0), qy = y - ks.a * (x - W / 2.0); o.p[i] = hor ? qx : qy; o.c[i] = hor ? qy : qx; }
            if (g.hasBase && hor) for (size_t i = 0; i < g.base.size(); i++) o.base[i] = g.base[i] - ks.a * (g.p[i] - W / 2.0); g = o; } };
        mv(d.rulesH, true); mv(d.tlines, true); mv(d.rulesV, false); mv(d.rowlines, true);
        rows.push_back(rowF(stageRow(d)));
      }
    }
  }
  R.flatKept = flatKept;
  RSL("flatkeep");
  for (int gi = 0; gi < (flatKept ? 0 : 2); gi++) {
    VF sx; bool has = false;
    try { const double k = jsMin(1, 1500.0 / std::max(W, H));
      if (k < 1) { Mat sm; resize(cur, sm, Size(0, 0), k, k, INTER_AREA); VF s2; const int w2 = sm.cols;
        if (gutterStretch(sm, xh * k, s2)) { sx.resize(W); for (int x = 0; x < W; x++) { const double u = clampd((x + 0.5) * k - 0.5, 0, w2 - 1); const int i = (int)jsMin(w2 - 2, std::floor(u)); const double t = u - i; sx[x] = (float)((((double)s2[i] * (1 - t) + (double)s2[i + 1] * t) + 0.5) / k - 0.5); } has = true; } }
      else has = gutterStretch(cur, xh, sx);
    } catch (...) { has = false; }
    if (!has) break;
    Mat rx, ry; fillMap(rx, ry, W, H, [&](int x, int, size_t) { return (double)sx[x]; }, [](int, int y, size_t) { return (double)y; }); compose(MX, MY, rx, ry); cut();
  }
  RSL("gutter");
  { VF D; if (uprightShift(cur, W, H, D)) { Mat rx, ry; fillMap(rx, ry, W, H, [&](int x, int, size_t i) { return x + (double)D[i]; }, [](int, int y, size_t) { return (double)y; }); compose(MX, MY, rx, ry); cut(); } }
  RSL("upright");
  if (hasF) {
    const int WF = baseF.cols, HF = baseF.rows; Mat one = oneStep(photo, WF, HF, HiA.data(), trim, curIsBase ? nullptr : &MX, curIsBase ? nullptr : &MY, sx2, sy2, paper);
    base = baseF; cur = one; curIsBase = false; W = WF; H = HF; N = (size_t)W * H;
  } else if (!curIsBase) {
    const int B0 = base.cols, B1 = base.rows, Wc = cur.cols, Hc = cur.rows; Mat PX(Hc, Wc, CV_32F), PY(Hc, Wc, CV_32F); float* A = (float*)PX.data; float* Bv = (float*)PY.data; const float* X0 = (const float*)MX.data; const float* Y0 = (const float*)MY.data; const M3& h = HiA;
    for (size_t i = 0; i < (size_t)Wc * Hc; i++) { const double bx = X0[i], by = Y0[i];
      if (bx < -0.5 || by < -0.5 || bx > B0 - 0.5 || by > B1 - 0.5) { A[i] = Bv[i] = -1e5f; continue; }
      const double X = bx + trim, Y = by + trim, w = h[6] * X + h[7] * Y + h[8]; A[i] = (float)((h[0] * X + h[1] * Y + h[2]) / w); Bv[i] = (float)((h[3] * X + h[4] * Y + h[5]) / w); }
    Mat one; remap(photo, one, PX, PY, INTER_CUBIC, BORDER_CONSTANT, paper); cur = one;
  }
  RSL("onestep");
  R.W = W; R.H = H; R.orient = orientDeg; R.rows = rows;
  if (opts.picTone) { PhotoOut out = photoFinish(cur, "fit"); R.black = 0; R.xh = xh / pxs; R.tru = std::move(out.rgba); R.bw8 = std::move(out.bw8); R.photo = true; return R; }
  const double xhF = xh / pxs;
  if (hasF) { d.xh = xhF; auto up = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { const double kp = hor ? sx2 : sy2, kc = hor ? sy2 : sx2; for (double& v : g.p) v = (v + 0.5) / kp - 0.5; for (double& v : g.c) v = (v + 0.5) / kc - 0.5; if (g.hasBase) for (double& v : g.base) v = (v + 0.5) / kc - 0.5; } };
    up(d.rulesH, true); up(d.tlines, true); up(d.rulesV, false); up(d.rowlines, true); }
  Mat gray; cvtColor(cur, gray, COLOR_RGB2GRAY);
  const VF bgg = background(gray, xhF); R.ng.resize(N); normDiv(R.ng, gray.data, bgg, N);
  double black; if (!histPercentile(R.ng, [](float v) { return v < 0.75f; }, 8, black)) black = 0.3;
  R.black = black; R.xh = xhF; R.guides = d; RSL("bgnorm"); R.tru = trueColor(cur, xhF, black); RSL("truecolor");
  return R;
}
}
