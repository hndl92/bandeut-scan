#include "bd_skdown.h"
#include "bd_util.h"
#include "bd_js.h"
#include <cmath>
#include <vector>
namespace bd {
using namespace cv;
// 반으로 줄인 사본 하나 (Skia SkMipmap: 짝수 = 2칸 평균, 홀수(3 이상) = 1-2-1, 1칸 = 그대로. 나눗셈은 버림)
static Mat halfLevel(const Mat& s) {
  const int W = s.cols, H = s.rows, C = s.channels(), w = std::max(1, W >> 1), h = std::max(1, H >> 1); Mat d(h, w, s.type());
  const int tx = W == 1 ? 1 : (W & 1) ? 3 : 2, ty = H == 1 ? 1 : (H & 1) ? 3 : 2; const int sh = (tx == 1 ? 0 : tx == 2 ? 1 : 2) + (ty == 1 ? 0 : ty == 2 ? 1 : 2);
  parRange(h, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { const uint8_t* r0 = s.ptr<uint8_t>(std::min(H - 1, 2 * y)); const uint8_t* r1 = s.ptr<uint8_t>(std::min(H - 1, 2 * y + 1)); const uint8_t* r2 = s.ptr<uint8_t>(std::min(H - 1, 2 * y + 2)); uint8_t* o = d.ptr<uint8_t>(y);
    for (int x = 0; x < w; x++) { const int a = C * (2 * x), b = C * std::min(W - 1, 2 * x + 1), c = C * std::min(W - 1, 2 * x + 2);
      for (int k = 0; k < C; k++) { auto hx = [&](const uint8_t* r) { return tx == 1 ? (int)r[a + k] : tx == 2 ? (int)r[a + k] + r[b + k] : (int)r[a + k] + 2 * r[b + k] + r[c + k]; };
        const int v = ty == 1 ? hx(r0) : ty == 2 ? hx(r0) + hx(r1) : hx(r0) + 2 * hx(r1) + hx(r2); o[C * x + k] = (uint8_t)(v >> sh); } } } });
  return d;
}
Mat skDown(SkPyr& P, int w, int h) {
  const Mat src = P.lv[0]; /* (머리만 복사 - 아래에서 lv 가 늘면 참조가 깨짐) */ if (w == src.cols && h == src.rows) return src; const int C = src.channels(); const float sx = (float)w / (float)src.cols, sy = (float)h / (float)src.rows, sc = std::min(sx, sy);
  float L = sc < 1 && sc > 0 ? -(float)jsLog2((double)sc) - 0.5f : 0; if (L < 0) L = 0; int lo = (int)std::floor(L); float t = L - lo;
  std::vector<Mat>& lv = P.lv; while ((int)lv.size() <= lo + 1 && (lv.back().cols > 1 || lv.back().rows > 1)) lv.push_back(halfLevel(lv.back()));
  if (lo >= (int)lv.size()) { lo = (int)lv.size() - 1; t = 0; } const Mat& A = lv[lo]; const bool two = t > 0 && lo + 1 < (int)lv.size(); const Mat& B = two ? lv[lo + 1] : A;
  // 좌표: Skia 와 같은 차례의 float 셈 - 거꾸로 행렬 = 1 / (줄인 폭 / 원본 폭), 단계 사본은 거기에 (사본 폭 / 원본 폭)을 곱함. 점 = (i + 0.5) × 그 값, 무게 = fract(점 + 0.5), 두 칸 = trunc(점 ∓ 0.5) (가장자리는 붙임)
  struct Ax { std::vector<int> i0, i1; std::vector<float> f; }; auto axis = [](int n, int m, int base) { Ax a; a.i0.resize(n); a.i1.resize(n); a.f.resize(n); const float inv = 1.0f / ((float)n / (float)base), mx = m == base ? inv : ((float)m / (float)base) * inv;
    for (int i = 0; i < n; i++) { const float p = (i + 0.5f) * mx, q = p + 0.5f; a.f[i] = q - std::floor(q); const float lo = p - 0.5f, hi = p + 0.5f; a.i0[i] = std::min(m - 1, std::max(0, (int)lo)); a.i1[i] = std::min(m - 1, std::max(0, (int)hi)); } return a; };
  const Ax ax = axis(w, A.cols, src.cols), ay = axis(h, A.rows, src.rows), bx = axis(w, B.cols, src.cols), by = axis(h, B.rows, src.rows); Mat out(h, w, src.type());
  parRange(h, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { uint8_t* o = out.ptr<uint8_t>(y); const uint8_t* a0 = A.ptr<uint8_t>(ay.i0[y]); const uint8_t* a1 = A.ptr<uint8_t>(ay.i1[y]); const uint8_t* b0 = B.ptr<uint8_t>(by.i0[y]); const uint8_t* b1 = B.ptr<uint8_t>(by.i1[y]); const float fa = ay.f[y], fb = by.f[y];
    for (int x = 0; x < w; x++) { const int xa0 = C * ax.i0[x], xa1 = C * ax.i1[x], xb0 = C * bx.i0[x], xb1 = C * bx.i1[x]; const float ga = ax.f[x], gb = bx.f[x];
      for (int k = 0; k < C; k++) {
        // Skia 래스터 파이프라인 차례: 값을 0~1 로 → 네 점을 (-x-y, +x-y, -x+y, +x+y) 차례로 무게 곱해 더함 → 두 단계 섞기 → 255 곱해 반올림
        const float K = 1.0f / 255.0f; const float wa00 = (1 - ga) * (1 - fa), wa10 = ga * (1 - fa), wa01 = (1 - ga) * fa, wa11 = ga * fa;
        float v = 0; v = std::fmaf(wa00, a0[xa0 + k] * K, v); v = std::fmaf(wa10, a0[xa1 + k] * K, v); v = std::fmaf(wa01, a1[xa0 + k] * K, v); v = std::fmaf(wa11, a1[xa1 + k] * K, v);
        if (two) { const float wb00 = (1 - gb) * (1 - fb), wb10 = gb * (1 - fb), wb01 = (1 - gb) * fb, wb11 = gb * fb; float vb = 0; vb = std::fmaf(wb00, b0[xb0 + k] * K, vb); vb = std::fmaf(wb10, b0[xb1 + k] * K, vb); vb = std::fmaf(wb01, b1[xb0 + k] * K, vb); vb = std::fmaf(wb11, b1[xb1 + k] * K, vb); v = std::fmaf(vb - v, (float)t, v); }
        const float r = std::nearbyintf(v * 255.0f); o[C * x + k] = (uint8_t)(r < 0 ? 0 : r > 255 ? 255 : (int)r); } } } });
  return out;
}
}
