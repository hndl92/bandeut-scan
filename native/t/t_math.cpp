#include "../eng/bd_js.h"
#include "tu.h"
#include <cmath>
#include <vector>
#include <functional>
int main() { const int N = 200000; std::vector<double> o(N); uint32_t s = 123456789; auto rnd = [&]() { s = s * 1103515245u + 12345u; return s / 4294967296.0; };
  auto run = [&](const char* name, std::function<double(double)> f, double lo, double hi) { for (int i = 0; i < N; i++) { double x = lo + (hi - lo) * rnd(); o[i] = f(x); } put(name, o.data(), N * 8, true); };
  run("exp", [](double v) { return bd::jsExp(v); }, -40, 5); run("log", [](double v) { return bd::jsLog(v); }, 1e-6, 1e4); run("sin", [](double v) { return bd::jsSin(v); }, -20, 20); run("cos", [](double v) { return bd::jsCos(v); }, -20, 20); run("tan", [](double v) { return bd::jsTan(v); }, -1.5, 1.5);
  run("atan", [](double v) { return bd::jsAtan(v); }, -50, 50); run("sqrt", [](double v) { return std::sqrt(v); }, 0, 1e6); run("pow15", [](double v) { return bd::jsPow(v, 1.5); }, 0, 100); run("pow06", [](double v) { return bd::jsPow(v, 0.6); }, 0, 1.2); run("sq", [](double v) { return v * v; }, -100, 100);
  run("atan2", [](double v) { return bd::jsAtan2(v, 3.7 - v); }, -50, 50); run("hypot", [](double v) { return bd::jsHypot(v, 7.3 - v * 0.5); }, -500, 500); run("acos", [](double v) { return bd::jsAcos(v); }, -1, 1); run("asin", [](double v) { return bd::jsAsin(v); }, -1, 1); run("cbrt", [](double v) { return bd::jsCbrt(v); }, -1e3, 1e3); run("log2", [](double v) { return bd::jsLog2(v); }, 1e-3, 1e5); run("tanh", [](double v) { return std::tanh(v); }, -5, 5); }
