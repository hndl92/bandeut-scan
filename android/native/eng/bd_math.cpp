#include <string>
#include <cstdio>
#include <cstdlib>
// Math 의 초월 함수 = LLVM libc 의 올바르게 반올림한 구현(머리글만 쓰는 shared/math). 크롬(V8 src/base/ieee754.cc)이 쓰는 것과 같은 것.
#include <cmath>
#include "shared/math/exp.h"
#include "shared/math/log.h"
#include "shared/math/sin.h"
#include "shared/math/cos.h"
#include "shared/math/tan.h"
#include "shared/math/atan.h"
#include "shared/math/atan2.h"
#include "shared/math/acos.h"
#include "shared/math/asin.h"
#include "shared/math/cbrt.h"
#include "shared/math/log2.h"
namespace bd {
double jsExp(double v) { return LIBC_NAMESPACE::shared::exp(v); }
double jsLog(double v) { return LIBC_NAMESPACE::shared::log(v); }
double jsSin(double v) { return LIBC_NAMESPACE::shared::sin(v); }
double jsCos(double v) { return LIBC_NAMESPACE::shared::cos(v); }
double jsTan(double v) { return LIBC_NAMESPACE::shared::tan(v); }
double jsAtan(double v) { return LIBC_NAMESPACE::shared::atan(v); }
double jsAtan2(double y, double x) { return LIBC_NAMESPACE::shared::atan2(y, x); }
double jsAcos(double v) { return LIBC_NAMESPACE::shared::acos(v); }
double jsAsin(double v) { return LIBC_NAMESPACE::shared::asin(v); }
double jsPow(double x, double y) { return std::pow(x, y); }   // Math.pow 만은 V8 이 기기의 libm(std::pow)을 그대로 씀(--use-std-math-pow) → 네이티브도 기기의 std::pow = 같은 기기의 웹과 같음. (y 가 NaN, |x| = 1 에 무한대 지수 같은 특별한 경우는 엔진에서 안 씀)
double jsCbrt(double v) { return LIBC_NAMESPACE::shared::cbrt(v); }
double jsLog2(double v) { return LIBC_NAMESPACE::shared::log2(v); }
double jsToFixed(double x, int f) {
  if (!std::isfinite(x) || std::fabs(x) >= 1e21) return x;
  char b[512]; snprintf(b, sizeof b, "%.*f", f + 60, std::fabs(x)); std::string s(b); const size_t dot = s.find('.'); const bool up = s[dot + 1 + f] >= '5';
  std::string d = s.substr(0, dot) + s.substr(dot + 1, f);                                        // 정수부 + 소수 f 자리 (점 없이)
  if (up) { int i = (int)d.size() - 1; while (i >= 0 && d[i] == '9') d[i--] = '0'; if (i >= 0) d[i]++; else d = "1" + d; }
  d.insert(d.size() - f, "."); const double v = strtod(d.c_str(), nullptr); return x < 0 ? -v : v;
}
}
#include "bd_util.h"
namespace bd { std::atomic<bool> g_par{true}; std::atomic<bool> g_fuse{true}; }
