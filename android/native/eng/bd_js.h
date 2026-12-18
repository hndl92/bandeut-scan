// 반듯 스캔 네이티브 엔진 - JS 숫자 규칙을 그대로 따르는 작은 도구 (12-19). 엔진 JS 를 1:1 로 옮길 때 결과가 같도록.
//   JS 숫자는 모두 double. Float32Array 에 넣을 때만 float 로 반올림. 컴파일은 -ffp-contract=off, -ffast-math 금지.
#pragma once
#include <cmath>
#include <cstdint>
namespace bd {
inline int32_t toInt32(double v) {            // JS 의 v|0 (0 쪽으로 자르고 2^32 로 접음, NaN·무한대 → 0)
  if (!std::isfinite(v)) return 0; double t = std::trunc(v); if (t >= -2147483648.0 && t <= 2147483647.0) return (int32_t)t;
  double m = std::fmod(t, 4294967296.0); if (m < 0) m += 4294967296.0; return (int32_t)(uint32_t)m; }
inline double jsRound(double v) { return std::floor(v + 0.5); }                 // Math.round: 반은 +쪽으로 (-2.5 → -2). (v 가 아주 큰 값일 때의 차이는 엔진 범위 밖)
inline uint8_t clampU8(double v) {            // Uint8ClampedArray 대입: 0..255 로 자르고 반은 짝수로
  if (!(v > 0)) return 0; if (v >= 255) return 255; double f = std::floor(v), d = v - f; int i = (int)f; return (uint8_t)(d > 0.5 ? i + 1 : d < 0.5 ? i : (i & 1 ? i + 1 : i)); }
inline uint8_t wrapU8(double v) { return (uint8_t)(uint32_t)toInt32(v); }         // Uint8Array 대입: 자르고 256 으로 접음
inline double jsMin(double a, double b) { return (a != a || b != b) ? NAN : (a < b ? a : b); }   // Math.min/max: NaN 이 섞이면 NaN
inline double jsMax(double a, double b) { return (a != a || b != b) ? NAN : (a > b ? a : b); }
// Math 의 초월 함수: 요즘 크롬·웹뷰(V8)는 LLVM libc 의 '올바르게 반올림한' 함수를 씀 → 같은 것을 넣어 끝자리까지 같게 (glibc·안드로이드 libm 은 0.05~0.3 % 입력에서 끝자리가 다름). bd_math.cpp
double jsExp(double v); double jsLog(double v); double jsSin(double v); double jsCos(double v); double jsTan(double v); double jsAtan(double v); double jsAtan2(double y, double x);
double jsAcos(double v); double jsAsin(double v); double jsPow(double x, double y); double jsCbrt(double v); double jsLog2(double v);
inline double jsHypot(double a0, double b0) {   // Math.hypot(a, b) - V8 FastMathHypot
  const double a = std::fabs(a0), b = std::fabs(b0); if (std::isinf(a) || std::isinf(b)) return INFINITY; if (a != a || b != b) return NAN; const double mx = a > b ? a : b; if (mx == 0) return 0;
  return std::sqrt((a / mx) * (a / mx) + (b / mx) * (b / mx)) * mx; }
double jsToFixed(double x, int f);   // +x.toFixed(f): 소수 f 자리로 (정확한 값 기준, 반은 큰 쪽으로) 맞춘 뒤 다시 수로
inline double jsHypot3(double a0, double b0, double c0) {   // Math.hypot(a, b, c) - V8 MathHypot (가장 큰 값으로 나눈 제곱을 Kahan 합)
  const double v[3] = {std::fabs(a0), std::fabs(b0), std::fabs(c0)}; double mx = 0; bool nan = false; for (double x : v) { if (x != x) nan = true; else if (x > mx) mx = x; }
  if (std::isinf(mx)) return INFINITY; if (nan) return NAN; if (mx == 0) return 0;
  double sum = 0, comp = 0; for (double x : v) { const double n = x / mx, summand = n * n - comp, pre = sum + summand; comp = (pre - sum) - summand; sum = pre; } return std::sqrt(sum) * mx; }
}
