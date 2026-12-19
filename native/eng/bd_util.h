// 엔진 공용 작은 함수 (JS 이름 그대로)
#pragma once
#include <vector>
#include <algorithm>
#include <cmath>
#include <atomic>
#include <opencv2/core.hpp>
#include <opencv2/core/utility.hpp>
namespace bd {
// (v2.9.3) 여러 코어: 줄(또는 열) 범위를 조각으로 나눠 동시에. 조각마다 서로 다른 칸만 쓰는 반복에만 씀(결과가 나누는 방식과 상관없이 같음).
// 소수 합계처럼 더하는 순서가 결과를 바꾸는 반복에는 쓰지 않음. g_par = false 면 한 줄로(시험·비교용).
extern std::atomic<bool> g_par;
extern std::atomic<bool> g_fuse;   // (v2.9.3) 여러 번 훑기 합친 길(결과 같음). false = 예전 길(견주기용)
template <class F> inline void parRange(int n, F f, int minChunk = 16) {
  if (n <= 0) return; if (!g_par.load() || n < 2 * minChunk) { f(0, n); return; }
  const int st = std::max(1, std::min(64, n / minChunk)); cv::parallel_for_(cv::Range(0, n), [&](const cv::Range& r) { f(r.start, r.end); }, st);
}
inline double clampd(double v, double a, double b) { return v < a ? a : v > b ? b : v; }             // JS clamp
inline double percentile(std::vector<double> s, double q) {                                           // JS percentile (Float64Array 정렬 뒤 사이값)
  const size_t n = s.size(); if (!n) return 0; std::sort(s.begin(), s.end());
  const double pos = (n - 1) * q / 100, lo = std::floor(pos), hi = std::ceil(pos); return s[(size_t)lo] + (s[(size_t)hi] - s[(size_t)lo]) * (pos - lo); }
}
