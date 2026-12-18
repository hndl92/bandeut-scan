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
}
