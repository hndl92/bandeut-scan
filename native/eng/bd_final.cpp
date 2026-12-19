#include "bd_final.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <cstring>
#include <string>
#include <algorithm>
using namespace cv;
namespace bd {
std::vector<float> background(const Mat& ch, double xh) {
  const double f = jsMin(1, jsMax(0.12, 4 / jsMax(4, xh * 0.5)));
  Mat sm; resize(ch, sm, Size(0, 0), f, f, INTER_AREA);
  const int k = toInt32(jsMax(5, 1.6 * xh * f)) | 1;
  Mat se = getStructuringElement(MORPH_ELLIPSE, Size(k, k));
  morphologyEx(sm, sm, MORPH_CLOSE, se);
  medianBlur(sm, sm, k);
  Mat fl; sm.convertTo(fl, CV_32F); GaussianBlur(fl, fl, Size(0, 0), k / 2.0);
  Mat out; resize(fl, out, Size(ch.cols, ch.rows), 0, 0, INTER_CUBIC);
  const float* p = (const float*)out.data; return std::vector<float>(p, p + out.total());
}
void normDiv(std::vector<float>& o, const uchar* g, const std::vector<float>& bg, size_t n) {
  parRange((int)((n + 4095) / 4096), [&](int c0, int c1) { const size_t e = std::min(n, (size_t)c1 * 4096); for (size_t i = (size_t)c0 * 4096; i < e; i++) { const double b = bg[i], v = g[i] / (b > 1 ? b : 1); o[i] = (float)(v < 0 ? 0 : v > 1.2 ? 1.2 : v); } }, 4);   // (v2.9.3 여러 코어)
}
bool histPercentile(const std::vector<float>& vals, bool (*mask)(float), double q, double& out) {
  const int NB = 4096; std::vector<uint32_t> h(NB, 0); double n = 0;
  { const size_t L = vals.size(), CH = 1 << 16; const int nc = (int)((L + CH - 1) / CH); std::vector<std::vector<uint32_t>> hs(nc); std::vector<uint64_t> ns(nc, 0);   // (v2.9.3 여러 코어: 조각마다 센 뒤 정해진 순서로 더함 - 세는 값은 정수라 결과 같음)
    parRange(nc, [&](int c0, int c1) { for (int c = c0; c < c1; c++) { std::vector<uint32_t>& hh = hs[c]; hh.assign(NB, 0); const size_t e = std::min(L, (size_t)(c + 1) * CH); uint64_t k = 0;
      for (size_t i = (size_t)c * CH; i < e; i++) if (mask(vals[i])) { int b = toInt32((double)vals[i] / 1.2 * NB); hh[b < NB - 1 ? b : NB - 1]++; k++; } ns[c] = k; } }, 1);
    uint64_t tot = 0; for (int c = 0; c < nc; c++) { for (int b = 0; b < NB; b++) h[b] += hs[c][b]; tot += ns[c]; } n = (double)tot; }
  if (!n) return false; const double t = n * q / 100; double s = 0;
  for (int b = 0; b < NB; b++) { s += h[b]; if (s >= t) { out = (b + 0.5) / NB * 1.2; return true; } }
  out = 1.2; return true;
}

static Mat f32Mat(const std::vector<float>& a, int rows, int cols) { Mat m(rows, cols, CV_32F); memcpy(m.data, a.data(), a.size() * 4); return m; }
static std::vector<float> matF(const Mat& o) { CV_Assert(o.isContinuous() && o.type() == CV_32F); const float* p = (const float*)o.data; return std::vector<float>(p, p + o.total()); }
std::vector<float> blurF(const std::vector<float>& arr, int W, int H, double sigma) { Mat m = f32Mat(arr, H, W), o; GaussianBlur(m, o, Size(0, 0), sigma); return matF(o); }
std::vector<float> blurWide(const std::vector<float>& arr, int W, int H, double sigma) {
  if (sigma <= 4) return blurF(arr, W, H, sigma);
  const double f = 3 / sigma; const int w = (int)jsMax(2, jsRound(W * f)), h = (int)jsMax(2, jsRound(H * f));
  Mat m = f32Mat(arr, H, W), s, o;
  resize(m, s, Size(w, h), 0, 0, INTER_AREA); GaussianBlur(s, s, Size(0, 0), sigma * w / W);
  resize(s, o, Size(W, H), 0, 0, INTER_LINEAR); return matF(o);
}
std::vector<float> inkTable(double black) {
  const double bk = clampd(0.85 * black, 0, 0.6); std::vector<float> R(256 * 8);
  for (int y = 0; y < 256; y++) for (int c = 0; c < 8; c++) {
    const double yy = (y > 1 ? y : 1) / 255.0, y2 = clampd((yy - bk) / (1 - bk), 0, 1), k = c < 2 ? 1 : jsMax(0.25, 1 - (c - 1) / 3.0);
    R[y * 8 + c] = (float)((yy + (y2 - yy) * k) / yy);
  }
  return R;
}
TcDebug* tcDbg = nullptr;
std::vector<uchar> trueColor(const Mat& cur, double /*xh*/, double black, double tcK) {
  try {
    const int W = cur.cols, H = cur.rows; const size_t N = (size_t)W * H; const double f = jsMin(1, 512.0 / (W > H ? W : H));
    Mat sm; resize(cur, sm, Size(0, 0), f, f, INTER_AREA);
    const int w = sm.cols, h = sm.rows, n = w * h; const uchar* S = sm.data;
    Mat g; cvtColor(sm, g, COLOR_RGB2GRAY);
    Mat g3; { Mat se = getStructuringElement(MORPH_RECT, Size(3, 3)); erode(g, g3, se); }
    const int kb = toInt32(jsMax(9, (w > h ? w : h) / 12.0)) | 1; Mat env;
    { Mat se = getStructuringElement(MORPH_RECT, Size(kb, kb)); dilate(g3, env, se); }
    blur(env, env, Size(kb, kb));
    const uchar *G = g3.data, *E = env.data; std::vector<float> M(n, 0.f); int cnt = 0;
    double tint[3] = {0, 0, 0}; int tn = 0;
    for (int i = 0, j = 0; i < n; i++, j += 3) {
      const int r = S[j], gg = S[j + 1], b = S[j + 2], mx = std::max(r, std::max(gg, b)), mn = std::min(r, std::min(gg, b));
      if (G[i] >= 0.9 * E[i] && G[i] > 40 && mx - mn <= 0.3 * mx + 10) { tint[0] += r; tint[1] += gg; tint[2] += b; tn++; }
    }
    const double tm = tn ? std::max(tint[0], std::max(tint[1], tint[2])) : 1; double ti[3]; for (int c = 0; c < 3; c++) ti[c] = (tn && tint[c] > 0) ? tm / tint[c] : 1;
    auto ok = [&](int i) { const int j = 3 * i; const double r = S[j] * ti[0], gg = S[j + 1] * ti[1], b = S[j + 2] * ti[2], mx = std::max(r, std::max(gg, b)), mn = std::min(r, std::min(gg, b)); return G[i] > 40 && mx - mn <= 0.1 * mx + 10; };
    for (int i = 0; i < n; i++) if (G[i] >= 0.9 * E[i] && ok(i)) { M[i] = 1; cnt++; }
    if (cnt >= 0.02 * n) {
      std::vector<float> gm(n); for (int i = 0; i < n; i++) gm[i] = M[i] * G[i];
      const double sgc = (w > h ? w : h) / 16.0; const std::vector<float> a1 = blurWide(gm, w, h, sgc), b1 = blurWide(M, w, h, sgc);
      for (int i = 0; i < n; i++) if (M[i] && b1[i] > 1e-4 && G[i] < 0.9 * a1[i] / b1[i]) { M[i] = 0; cnt--; }
      std::vector<int> Q(n); int qh = 0, qt = 0;
      for (int i = 0; i < n; i++) if (M[i]) Q[qt++] = i;
      while (qh < qt) {
        const int i = Q[qh++], x = i % w, gi = G[i]; const double tol = jsMax(2, 0.025 * gi);
        int j = i - 1; if (x > 0 && !M[j] && std::abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
        j = i + 1; if (x < w - 1 && !M[j] && std::abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
        j = i - w; if (j >= 0 && !M[j] && std::abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
        j = i + w; if (j < n && !M[j] && std::abs(G[j] - gi) <= tol && ok(j)) { M[j] = 1; cnt++; Q[qt++] = j; }
      }
    }
    std::vector<float> L[3] = {std::vector<float>(n, 0.f), std::vector<float>(n, 0.f), std::vector<float>(n, 0.f)};
    if (cnt < 0.02 * n) {
      for (int i = 0; i < n; i++) L[0][i] = L[1][i] = L[2][i] = (float)(E[i] > 1 ? E[i] : 1);
    } else {
      const double big = w > h ? w : h, sg[3] = {big / 4, big / 16, big / 60}, need[3] = {0, 0.25, 0.3};
      std::vector<float> MC[3] = {std::vector<float>(n), std::vector<float>(n), std::vector<float>(n)};
      for (int i = 0; i < n; i++) for (int c = 0; c < 3; c++) MC[c][i] = M[i] * S[3 * i + c];
      for (int s = 0; s < 3; s++) {
        const std::vector<float> d = blurWide(M, w, h, sg[s]); std::vector<float> q[3]; for (int c = 0; c < 3; c++) q[c] = blurWide(MC[c], w, h, sg[s]);
        for (int i = 0; i < n; i++) {
          if (d[i] < 1e-6) { if (!s) L[0][i] = L[1][i] = L[2][i] = (float)(E[i] > 1 ? E[i] : 1); continue; }
          const double t = s ? clampd(((double)d[i] - need[s]) / need[s], 0, 1) : 1, k = t * t * (3 - 2 * t);
          for (int c = 0; c < 3; c++) { const double l0 = L[c][i]; L[c][i] = (float)(l0 + k * (jsMax((double)q[c][i] / (double)d[i], 1) - l0)); }
        }
      }
    }
    if (tcDbg) { tcDbg->w = w; tcDbg->h = h; tcDbg->M = M; for (int c = 0; c < 3; c++) tcDbg->L[c] = L[c]; }
    const double a = 0.2; Mat kr = (Mat_<float>(3, 3) << 0, (float)-a, 0, (float)-a, (float)(1 + 4 * a), (float)-a, 0, (float)-a, 0);
    const double lo = 0.04, hi = 0.96, sc = 255 / (hi - lo);
    std::vector<uchar> out(4 * N);
    { std::vector<Mat> lv; for (int c = 0; c < 3; c++) lv.push_back(f32Mat(L[c], h, w));
      Mat l3, up; merge(lv, l3); resize(l3, up, Size(W, H), 0, 0, INTER_LINEAR);
      if (tcDbg || !g_fuse) { Mat fl, q, rgba; filter2D(cur, fl, CV_32F, kr, Point(-1, -1), 0, BORDER_REPLICATE); divide(fl, up, fl); fl.convertTo(q, CV_8U, sc, -lo * sc);
        if (tcDbg) tcDbg->q = q.clone();
        cvtColor(q, rgba, COLOR_RGB2RGBA); CV_Assert(rgba.isContinuous()); memcpy(out.data(), rgba.data, 4 * N); }
      else {   /* (v2.9.3) 위 네 단계(선명하게 3x3 → 빛으로 나누기 → 8비트로 → RGBA)를 한 번 훑기로 합침 - OpenCV 와 같은 계산 순서(float, 0 이 아닌 계수만 행 순서로 더함, 반올림은 짝수 쪽) */
        CV_Assert(up.isContinuous() && cur.type() == CV_8UC3); const float k0 = (float)-a, kc = (float)(1 + 4 * a), al = (float)sc, be = (float)(-lo * sc);
        parRange(H, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { const uchar *r0 = cur.ptr<uchar>(y > 0 ? y - 1 : 0), *r1 = cur.ptr<uchar>(y), *r2 = cur.ptr<uchar>(y < H - 1 ? y + 1 : H - 1); const float* U = up.ptr<float>(y); uchar* o = out.data() + 4 * (size_t)y * W;
          for (int x = 0; x < W; x++) { const int xl = x > 0 ? x - 1 : 0, xr = x < W - 1 ? x + 1 : W - 1;
            for (int c = 0; c < 3; c++) { float s0 = 0.f; s0 += k0 * (float)r0[3 * x + c]; s0 += k0 * (float)r1[3 * xl + c]; s0 += kc * (float)r1[3 * x + c]; s0 += k0 * (float)r1[3 * xr + c]; s0 += k0 * (float)r2[3 * x + c];
              const float dv = s0 / U[3 * x + c]; o[4 * x + c] = saturate_cast<uchar>(dv * al + be); }
            o[4 * x + 3] = 255; } } }); } }
    const std::vector<float> R = inkTable(black);
    parRange(H, [&](int y0, int y1) { for (size_t j = 4 * (size_t)y0 * W, je = 4 * (size_t)y1 * W; j < je; j += 4) {   // (v2.9.3 줄마다 - 여러 코어, 화소끼리 서로 안 기댐)
      { const int r = out[j], gg = out[j + 1], b = out[j + 2], y = (77 * r + 150 * gg + 29 * b) >> 8, d = std::max(r, std::max(gg, b)) - std::min(r, std::min(gg, b)), ch = std::min(7, toInt32(d / 20.0)); const double f2 = R[y * 8 + ch];
        if (f2 < 0.999) { out[j] = clampU8(r * f2); out[j + 1] = clampU8(gg * f2); out[j + 2] = clampU8(b * f2); } }
      out[j + 3] = 255; const int r = out[j], gg = out[j + 1], b = out[j + 2], mn = std::min(r, std::min(gg, b));
      if (mn > 212 && std::max(r, std::max(gg, b)) - mn < 22) { const double t = jsMin(1, (mn - 212) / 28.0); out[j] = clampU8(r + (255 - r) * t); out[j + 1] = clampU8(gg + (255 - gg) * t); out[j + 2] = clampU8(b + (255 - b) * t); }
    } });
    const double TK = jsMax(0, jsMin(1, tcK));
    if (TK < 1) {
      const uchar* S2 = cur.data; double Gc[3]; const double u = 1 - TK;
      for (int c = 0; c < 3; c++) { uint32_t hist[256] = {0}; double nn = 0; for (size_t i = 0; i < N; i += 7) { hist[S2[3 * i + c]]++; nn++; } double acc = 0; int p95 = 255; for (int v = 0; v < 256; v++) { acc += hist[v]; if (acc >= 0.95 * nn) { p95 = v; break; } } Gc[c] = jsMax(0.8, jsMin(1.6, 236.0 / (p95 > 1 ? p95 : 1))); }
      parRange(H, [&](int y0, int y1) { for (size_t i = (size_t)y0 * W, ie = (size_t)y1 * W, j = 4 * i; i < ie; i++, j += 4) for (int c = 0; c < 3; c++) { const double v = S2[3 * i + c] * Gc[c]; out[j + c] = clampU8(out[j + c] * TK + (v > 255 ? 255 : v) * u); } });
    }
    return out;
  } catch (const std::exception&) { return {}; }
}

struct CC { int n; Mat lab, st; const int* S; };
static CC ccStats(const Mat& mask) { CC c; Mat ce; c.n = connectedComponentsWithStats(mask, c.lab, c.st, ce, 8, CV_32S); c.S = (const int*)c.st.data; return c; }
std::vector<float> renderToneFull(int W, int H, const std::vector<float>& ng, double black, double xh, std::vector<uchar>* tru, std::vector<uchar>* mask) {
  const size_t N = (size_t)W * H; const double white = 0.9;
  std::vector<float> bw(N);
  for (size_t i = 0; i < N; i++) bw[i] = (float)clampd(((double)ng[i] - black) / (white - black), 0, 1);
  const double sig = jsMax(0.8, xh * 0.06);
  Mat m(H, W, CV_8U); uchar* MD = m.data;
  { Mat a = f32Mat(bw, H, W), b; GaussianBlur(a, b, Size(0, 0), sig); addWeighted(a, 1.6, b, -0.6, 0, b); const float* B = (const float*)b.data;
    for (size_t i = 0; i < N; i++) { const float v = B[i] < 0 ? 0 : B[i] > 1 ? 1 : B[i]; bw[i] = v; MD[i] = v < 0.6 ? 255 : 0; } }
  auto white1 = [&](size_t i) { bw[i] = 1; if (tru) { (*tru)[4 * i] = (*tru)[4 * i + 1] = (*tru)[4 * i + 2] = 255; } if (mask) (*mask)[i] = 1; };
  { CC cc = ccStats(m); const int amin = std::max(4, toInt32(0.004 * xh * xh)); std::vector<uchar> kill(cc.n, 0);
    for (int k = 1; k < cc.n; k++) if (cc.S[5 * k + 4] < amin) kill[k] = 1;
    const int* LB = (const int*)cc.lab.data; for (size_t i = 0; i < N; i++) if (kill[LB[i]]) white1(i); }
  const int band = toInt32(0.035 * std::max(W, H)), e = std::max(2, toInt32(0.004 * std::max(W, H)));
  const int strips[4][4] = {{0, 0, W, std::min(H, band + 1)}, {0, std::max(0, H - band - 1), W, H}, {0, 0, std::min(W, band + 1), H}, {std::max(0, W - band - 1), 0, W, H}}; const char cuts[4] = {'b', 't', 'r', 'l'};
  for (int s = 0; s < 4; s++) {
    const int sx0 = strips[s][0], sy0 = strips[s][1], sx1 = strips[s][2], sy1 = strips[s][3], w = sx1 - sx0, h = sy1 - sy0; const char cut = cuts[s];
    Mat sm(h, w, CV_8U); uchar* SD = sm.data;
    for (int y = 0; y < h; y++) { const size_t o = (size_t)(sy0 + y) * W + sx0, q = (size_t)y * w; for (int x = 0; x < w; x++) SD[q + x] = bw[o + x] < 0.85 ? 255 : 0; }
    CC c2 = ccStats(sm); std::vector<uchar> kill2(c2.n, 0); bool any = false;
    for (int k = 1; k < c2.n; k++) {
      const int lx = c2.S[5 * k], ly = c2.S[5 * k + 1], lw = c2.S[5 * k + 2], lh = c2.S[5 * k + 3];
      if ((cut == 'b' && ly + lh >= h && sy1 < H) || (cut == 't' && ly <= 0 && sy0 > 0) || (cut == 'r' && lx + lw >= w && sx1 < W) || (cut == 'l' && lx <= 0 && sx0 > 0)) continue;
      const int x0 = sx0 + lx, y0 = sy0 + ly, x1 = x0 + lw, y1 = y0 + lh;
      const bool tTop = y0 <= 1, tBot = y1 >= H - 1, tL = x0 <= 1, tR = x1 >= W - 1;
      const bool inband = y1 <= band || y0 >= H - band || x1 <= band || x0 >= W - band;
      const int along = std::max((tTop || tBot) ? x1 - x0 : 0, (tL || tR) ? y1 - y0 : 0);
      if ((tTop || tBot || tL || tR) && inband && along >= 3 * xh) { kill2[k] = 1; any = true; }
    }
    if (any) { const int* L2 = (const int*)c2.lab.data; for (int y = 0; y < h; y++) { const size_t o = (size_t)(sy0 + y) * W + sx0, q = (size_t)y * w; for (int x = 0; x < w; x++) if (kill2[L2[q + x]]) white1(o + x); } }
  }
  for (int y = 0; y < H; y++) {
    const size_t o = (size_t)y * W;
    if (y < e || y >= H - e) { for (int x = 0; x < W; x++) white1(o + x); continue; }
    for (int x = 0; x < e; x++) { white1(o + x); white1(o + W - 1 - x); }
  }
  return bw;
}
std::vector<uchar> bw8From(const std::vector<float>& B) { std::vector<uchar> o(B.size()); for (size_t i = 0; i < B.size(); i++) o[i] = wrapU8((double)B[i] * 255 + 0.5); return o; }
Mat oneStep(const Mat& photo, int WF, int HF, const double h[9], double trim, const Mat* MX, const Mat* MY, double sx2, double sy2, const Scalar& paper) {
  const double B[9] = {1, 0, trim, 0, 1, trim, 0, 0, 1}; double Hm[9];                       // JS mul3(h, [1,0,trim, 0,1,trim, 0,0,1])
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) Hm[3 * i + j] = h[3 * i] * B[j] + h[3 * i + 1] * B[3 + j] + h[3 * i + 2] * B[6 + j];
  Mat Hmat = Mat(3, 3, CV_64F, Hm).clone(), one;
  if (!MX) { warpPerspective(photo, one, Hmat, Size(WF, HF), INTER_CUBIC + WARP_INVERSE_MAP, BORDER_CONSTANT, paper); return one; }
  Mat MXF, MYF; resize(*MX, MXF, Size(WF, HF), 0, 0, INTER_LINEAR); resize(*MY, MYF, Size(WF, HF), 0, 0, INTER_LINEAR);
  MXF.convertTo(MXF, CV_32F, 1 / sx2, 0.5 / sx2 - 0.5); MYF.convertTo(MYF, CV_32F, 1 / sy2, 0.5 / sy2 - 0.5);
  // (v2.9.3) 띠마다 동시에(화소끼리 서로 안 기댐) + 정수 좌표표: OpenCV remap 이 소수 좌표표를 받아 안에서 하는 것과 같은 반올림(convertMaps)을 미리 띠마다 → 결과 같음
  Mat M1(HF, WF, CV_16SC2), M2(HF, WF, CV_16UC1);
  parRange(HF, [&](int y0, int y1) { const Range rr(y0, y1); const Mat mx = MXF.rowRange(rr), my = MYF.rowRange(rr);
    Mat okx, oky, lo(y1 - y0, WF, CV_32F, Scalar(-0.5)), hix(y1 - y0, WF, CV_32F, Scalar(WF - 0.5)), hiy(y1 - y0, WF, CV_32F, Scalar(HF - 0.5));
    inRange(mx, lo, hix, okx); inRange(my, lo, hiy, oky); bitwise_and(okx, oky, okx);
    Mat xy, pq, bad; { std::vector<Mat> v{mx, my}; merge(v, xy); }
    perspectiveTransform(xy, pq, Hmat);
    bitwise_not(okx, bad); pq.setTo(Scalar(-1e5, -1e5), bad);
    Mat m1 = M1.rowRange(rr), m2 = M2.rowRange(rr); convertMaps(pq, Mat(), m1, m2, CV_16SC2, false); }, 8);
  remap(photo, one, M1, M2, INTER_CUBIC, BORDER_CONSTANT, paper); return one;
}

PhotoOut photoFinish(const Mat& rgb, const char* how, double coverGain) {
  const int W = rgb.cols, H = rgb.rows; const size_t N = (size_t)W * H; const uchar* D = rgb.data; const std::string hw(how); const bool soft = hw == "soft"; PhotoOut out;
  if (hw == "none") { out.rgba.resize(4 * N); out.bw8.resize(N); for (size_t i = 0, j = 0, k = 0; i < N; i++, j += 3, k += 4) { out.rgba[k] = D[j]; out.rgba[k + 1] = D[j + 1]; out.rgba[k + 2] = D[j + 2]; out.rgba[k + 3] = 255; out.bw8[i] = (uchar)((77 * D[j] + 150 * D[j + 1] + 29 * D[j + 2]) >> 8); } return out; }
  std::vector<double> sample[3]; for (size_t i = 0; i < N; i += 7) for (int c = 0; c < 3; c++) sample[c].push_back(D[3 * i + c]);
  double lo = soft ? 25 : 50, hi[3]; for (int c = 0; c < 3; c++) { lo = jsMin(lo, percentile(sample[c], 0.5)); hi[c] = percentile(sample[c], 99.5); }
  const double top = std::max(hi[0], std::max(hi[1], hi[2])), himin = std::min(hi[0], std::min(hi[1], hi[2]));
  const double gain = clampd(250 / jsMax(top - lo, 1), 1, soft ? (coverGain ? coverGain : 1.12) : 1.6);
  double wb[3]; for (int c = 0; c < 3; c++) wb[c] = himin > 150 ? clampd(top / jsMax(hi[c], 1), 1, soft ? 1.06 : 1.2) : 1;
  const bool fit = hw == "fit"; std::vector<float> bgG; int GW = 0, GH = 0; double cs = 1, wW = 0, kc[3] = {1, 1, 1}, pm = 200;
  if (fit) {
    cs = jsMax(8, jsRound(std::max(W, H) / 48.0)); GW = (int)std::ceil(W / cs); GH = (int)std::ceil(H / cs);
    const int HB = 31; std::vector<float> hist(HB * HB, 0.f); auto bin = [](double u) { return (int)jsRound(u / 0.02) + 15; }; double nt = 0;
    for (int y = 0; y < H; y += 3) for (int x = 0; x < W; x += 3) { const size_t j = 3 * ((size_t)y * W + x); const int r = D[j], g = D[j + 1], b = D[j + 2]; const double l = 0.299 * r + 0.587 * g + 0.114 * b; nt++;
      if (l <= 130) continue; const int bu = bin((r - g) / l), bv = bin((b - g) / l); if (bu >= 0 && bv >= 0 && bu < HB && bv < HB) hist[bv * HB + bu]++; }
    int bi = 0; double bt = -1; for (int v = 1; v < HB - 1; v++) for (int u = 1; u < HB - 1; u++) { double t = 0; for (int dv = -1; dv <= 1; dv++) for (int du = -1; du <= 1; du++) t += hist[(v + dv) * HB + u + du]; if (t > bt) { bt = t; bi = v * HB + u; } }
    const double u0 = ((bi % HB) - 15) * 0.02, v0 = ((bi / HB) - 15) * 0.02, c3[3] = {1 + u0, 1, 1 + v0}, c3mx = std::max(c3[0], std::max(c3[1], c3[2])), c3mn = std::min(c3[0], std::min(c3[1], c3[2])), s0 = (c3mx - c3mn) / c3mx, sN = jsMax(0.03, s0 - 0.06);
    std::vector<std::vector<double>> cells((size_t)GW * GH); std::vector<double> sr, sg, sb, sl; double nn = 0, nNeu = 0; const int csi = (int)cs;
    for (int y = 0; y < H; y += 3) for (int x = 0; x < W; x += 3) { const size_t j = 3 * ((size_t)y * W + x); const int r = D[j], g = D[j + 1], b = D[j + 2]; const double l = 0.299 * r + 0.587 * g + 0.114 * b; if (l <= 130) continue;
      const int mx = std::max(r, std::max(g, b)), mn = std::min(r, std::min(g, b));
      if (std::fabs((r - g) / l - u0) < 0.08 && std::fabs((b - g) / l - v0) < 0.08) { nn++; cells[(size_t)(y / csi) * GW + (x / csi)].push_back(l); if (std::fmod(nn, 5) == 0) { sr.push_back(r); sg.push_back(g); sb.push_back(b); sl.push_back(l); } }
      else if (mx - mn < sN * mx) nNeu++; }
    const double fW = nn / jsMax(nt, 1), fN = nNeu / jsMax(nt, 1);
    wW = (s0 <= 0.2 && (s0 < 0.07 || fN < 0.1)) ? clampd((fW - 0.3) / 0.1, 0, 1) : 0; out.paper = fW; out.sat = s0; out.neutral = fN; out.w = wW;
    if (wW > 0 && sl.size() > 50) {
      pm = percentile(sl, 50); const double md[3] = {percentile(sr, 50), percentile(sg, 50), percentile(sb, 50)}, mean = (md[0] + md[1] + md[2]) / 3; for (int c = 0; c < 3; c++) kc[c] = clampd(mean / jsMax(md[c], 1), 0.82, 1.18);
      const size_t GN = (size_t)GW * GH; bgG.assign(GN, NAN); const double need = 0.15 * (cs / 3) * (cs / 3);
      for (size_t i = 0; i < GN; i++) if (cells[i].size() >= need) bgG[i] = (float)jsMax(percentile(cells[i], 70), 0.85 * pm);
      for (int pass = 0; pass < GW + GH; pass++) { int left = 0; std::vector<float> nx = bgG;
        for (int y = 0; y < GH; y++) for (int x = 0; x < GW; x++) { const size_t i = (size_t)y * GW + x; if (!std::isnan(bgG[i])) continue; double t = 0; int n = 0;
          for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) { const int yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= GH || xx >= GW) continue; const float v = bgG[(size_t)yy * GW + xx]; if (!std::isnan(v)) { t += v; n++; } }
          if (n) nx[i] = (float)(t / n); else left++; }
        bgG = nx; if (!left) break; }
      for (int rpt = 0; rpt < 2; rpt++) { std::vector<float> nx = bgG;
        for (int y = 0; y < GH; y++) for (int x = 0; x < GW; x++) { double t = 0; int n = 0; for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) { const int yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= GH || xx >= GW) continue; t += bgG[(size_t)yy * GW + xx]; n++; } nx[(size_t)y * GW + x] = (float)(t / n); }
        bgG = nx; }
    } else wW = 0;
  }
  Mat m(H, W, CV_8UC3); uchar* O = m.data;
  auto u8 = [](double v) { return (uchar)(v < 0 ? 0 : v > 255 ? 255 : (int)v); };                     // Uint8Array 대입(0~255 로 자른 뒤 소수 버림)
  if (fit && wW > 0) {
    const double loW = jsMin(30, lo); std::vector<float> row(W), xf(W); std::vector<int> xi(W);
    for (int x = 0; x < W; x++) { const double gx = clampd((x + 0.5) / cs - 0.5, 0, GW - 1); xi[x] = std::min(GW - 2 < 0 ? 0 : GW - 2, toInt32(gx)); xf[x] = (float)(gx - xi[x]); }
    for (int y = 0; y < H; y++) {
      const double gy = clampd((y + 0.5) / cs - 0.5, 0, GH - 1); const int y0 = std::min(std::max(GH - 2, 0), toInt32(gy)); const double fy = gy - y0; const size_t r0 = (size_t)y0 * GW, r1 = (size_t)std::min(GH - 1, y0 + 1) * GW;
      for (int x = 0; x < W; x++) { const int a = xi[x], b2 = std::min(GW - 1, a + 1); const double f = xf[x]; row[x] = (float)((bgG[r0 + a] * (1 - f) + bgG[r0 + b2] * f) * (1 - fy) + (bgG[r1 + a] * (1 - f) + bgG[r1 + b2] * f) * fy); }
      size_t i = (size_t)3 * y * W;
      for (int x = 0; x < W; x++, i += 3) { const double gw = clampd(265 / (double)row[x], 1, 1.9);
        for (int c = 0; c < 3; c++) { const double d = D[i + c], vb = (d - lo) * gain, vw = (d * gw * kc[c] - loW) * 250 / (250 - loW), v = vb + (vw - vb) * wW; O[i + c] = u8(v); } }
    }
  } else for (size_t i = 0; i < 3 * N; i += 3) for (int c = 0; c < 3; c++) { const double v = (D[i + c] - lo) * gain * (fit ? 1 : wb[c]); O[i + c] = u8(v); }
  Mat b; GaussianBlur(m, b, Size(0, 0), jsMax(0.8, std::max(W, H) / 2800.0));
  addWeighted(m, soft ? 1.2 : 1.35, b, soft ? -0.2 : -0.35, 0, m);
  const uchar* S = m.data; out.rgba.resize(4 * N); out.bw8.resize(N);
  for (size_t i = 0, j = 0, k = 0; i < N; i++, j += 3, k += 4) { out.rgba[k] = S[j]; out.rgba[k + 1] = S[j + 1]; out.rgba[k + 2] = S[j + 2]; out.rgba[k + 3] = 255; out.bw8[i] = (uchar)((77 * S[j] + 150 * S[j + 1] + 29 * S[j + 2]) >> 8); }
  return out;
}
}
