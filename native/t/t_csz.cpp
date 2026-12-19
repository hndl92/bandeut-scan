// 표지 찾기 크기 시험(4단계 뒤 할 일의 미리 보기): ./t_csz 정답.json 사진.png …  → 배율 1 · 1.5 · 2 마다 정답과의 차이(%) · 줄이는 방식에 따른 흔들림 · 시간
#include "../eng/bd_cover.h"
#include "tu.h"
#include <chrono>
#include <map>
#include <fstream>
#include <sstream>
using namespace bd;
int main(int ac, char** av) { std::ifstream f(av[1]); std::stringstream ss; ss << f.rdbuf(); const std::string J = ss.str();
  auto gt = [&](const std::string& name, Quad& q) { size_t i = J.find("\"" + name + "\""); if (i == std::string::npos) return false; i = J.find('[', i); double v[8]; int n = 0; const char* p = J.c_str() + i; while (n < 8 && *p) { if ((*p >= '0' && *p <= '9') || *p == '-') { char* e; v[n++] = strtod(p, &e); p = e; } else p++; } for (int k = 0; k < 4; k++) q[k] = {v[2 * k], v[2 * k + 1]}; return n == 8; };
  const double KS[3] = {1, 1.5, 2};
  for (int ki = 0; ki < 3; ki++) { g_covK = KS[ki]; int n = 0, in2 = 0, in1 = 0, shaky = 0, none = 0, in2w = 0; double sum = 0, sumw = 0, ms = 0, worst = 0; std::string bad;
    for (int a = 2; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string nm = av[a]; nm = nm.substr(nm.find_last_of('/') + 1); nm = nm.substr(0, nm.size() - 4); Quad g; if (!gt(nm, g)) continue; const double W = rgb.cols, H = rgb.rows, D = std::max(W, H);
      auto err = [&](const Quad& q) { double e = 0; for (int i = 0; i < 4; i++) e = std::max(e, std::hypot(q[i][0] - g[i][0] * W, q[i][1] - g[i][1] * H)); return e / D * 100; };
      Quad q, qa; std::string k; g_covRed = 0; auto t0 = std::chrono::steady_clock::now(); const bool h = picQuadSrc(rgb, q, &k); ms += std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
      g_covRed = 1; const bool ha = picQuadSrc(rgb, qa, nullptr); g_covRed = 0; n++;
      if (!h) { none++; bad += " " + nm.substr(9) + ":none"; continue; } const double e = err(q); const Quad qw = picWalk(rgb, q); const double ew = err(qw); sum += e; sumw += ew; worst = std::max(worst, ew); if (e <= 2) in2++; if (e <= 1) in1++; if (ew <= 2) in2w++; else { char b[64]; snprintf(b, 64, " %s:%.1f%%", nm.substr(9).c_str(), ew); bad += b; }
      double dm = 0; if (ha) for (int i = 0; i < 4; i++) dm = std::max(dm, std::hypot(q[i][0] - qa[i][0], q[i][1] - qa[i][1])); if (!ha || dm / D * 100 > 0.4) shaky++; }
    printf("배율 %.1f (찾기 %d · 후보 %d · 다듬기 %d): %d장 중 못 찾음 %d · 2%% 안 %d (따라가기 뒤 %d) · 1%% 안 %d · 평균 %.2f%% (뒤 %.2f%%) · 가장 큰 %.1f%% · 줄이는 방식 바꾸면 0.4%% 넘게 달라지는 장 %d · 한 장 %.0f ms |%s\n", KS[ki], (int)(512 * KS[ki]), (int)(640 * KS[ki]), (int)(1280 * KS[ki]), n, none, in2, in2w, in1, sum / std::max(1, n - none), sumw / std::max(1, n - none), worst, shaky, ms / n, bad.c_str()); }
}
