// 엔진 공용 작은 함수 (JS 이름 그대로)
#pragma once
#include <vector>
#include <algorithm>
#include <cmath>
namespace bd {
inline double clampd(double v, double a, double b) { return v < a ? a : v > b ? b : v; }             // JS clamp
inline double percentile(std::vector<double> s, double q) {                                           // JS percentile (Float64Array 정렬 뒤 사이값)
  const size_t n = s.size(); if (!n) return 0; std::sort(s.begin(), s.end());
  const double pos = (n - 1) * q / 100, lo = std::floor(pos), hi = std::ceil(pos); return s[(size_t)lo] + (s[(size_t)hi] - s[(size_t)lo]) * (pos - lo); }
}
