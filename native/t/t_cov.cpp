// 비교 시험(4단계 4a ②): 그림·표지 찾기 - 윤곽 후보 · 덩어리 후보 · 고르기 · 표지 찾기 · 전체(picQuad) · 테두리 따라가기(picWalk)
// 줄인 그림(640 · 512 · 1280)은 웹이 만든 것을 /tmp/cov 에서 읽음(mkred.py)
#include "../eng/bd_cover.h"
#include "../eng/bd_pic.h"
#include "../eng/bd_skdown.h"
#include "../eng/bd_js.h"
#include "tu.h"
#include <chrono>
using namespace bd;
typedef std::vector<double> VD;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
static double kc(const std::string& k) { return k == "cover" ? 1 : k == "contour" ? 2 : k == "blob" ? 3 : k == "cover0" ? 4 : 0; }
static void addQ(VD& v, const Quad& q) { for (auto& p : q) { v.push_back(p[0]); v.push_back(p[1]); } }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); const int W = rgb.cols, H = rgb.rows; std::string base = av[a]; base = base.substr(base.find_last_of('/') + 1); base = "/tmp/cov/" + base.substr(0, base.size() - 4);
    auto red = [&](int L, int mn) { cv::Mat m = cv::imread(base + "_" + std::to_string(L) + ".png", cv::IMREAD_COLOR); if (!m.empty()) { cv::Mat o; cv::cvtColor(m, o, cv::COLOR_BGR2RGB); return o; }   // 웹이 줄인 그림(mkred.py). 없으면(러너) skDown - PC 에서 웹과 화소까지 같음을 확인한 것(t_skd)
      const double s = std::min(1.0, (double)L / std::max(W, H)); return skDown(rgb, std::max(mn, (int)jsRound(W * s)), std::max(mn, (int)jsRound(H * s))); };
    cv::Mat r640 = red(640, 16), r512 = red(512, 16), r1280 = red(1280, 0), a640; cv::cvtColor(r640, a640, cv::COLOR_RGB2RGBA);
    const std::string A = std::to_string(a) + "_"; auto t0 = std::chrono::steady_clock::now(); auto ms = [&]() { const double v = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count(); t0 = std::chrono::steady_clock::now(); return v; };
    LabB5 LB = labBlur5(a640, 512); std::vector<Quad> cq = contourQuad(LB); std::vector<CQ> bq = blobQuads(LB); std::vector<CQ> c0; for (auto& q : cq) { CQ c; c.q = q; c.kind = "contour"; c0.push_back(c); } for (auto& b : bq) c0.push_back(b); Best b = pickBest(LB, c0); const double m1 = ms();
    { VD v; for (auto& q : cq) addQ(v, q); putD(A + "cq", v); } { VD v; for (auto& c : bq) { addQ(v, c.q); v.push_back(c.fill); } putD(A + "bq", v); }
    { VD v; if (b.ok) { addQ(v, b.q); v.push_back(b.mn); v.push_back(b.av); v.push_back(b.a); v.push_back(kc(b.kind)); } else v.push_back(-1); putD(A + "pb", v); }
    Quad r; ms(); const bool hr = coverQuad(r512, r1280, W, H, r); const double m2 = ms(); { VD v; if (hr) addQ(v, r); else v.push_back(-1); putD(A + "cov", v); }
    Quad pq; std::string kind; int skip = 0; const bool hp = picQuad(a640, r512, r1280, W, H, pq, &kind, &skip); const double m3 = ms(); { VD v; if (hp) addQ(v, pq); else v.push_back(-1); v.push_back(kc(kind)); v.push_back(skip); putD(A + "pq", v); }
    { Quad ps; std::string k2; ms(); const bool h2 = picQuadSrc(rgb, ps, &k2); const double m5 = ms(); VD v; if (h2) addQ(v, ps); else v.assign(8, -1); putD(A + "pqs", v); putD(A + "pqk", {kc(k2)}); fprintf(stderr, "%s own-reduce %s %.0f ms\n", A.c_str(), k2.c_str(), m5); if (getenv("BD_QDUMP")) { fprintf(stderr, "QD %s %s %s", av[a], kind.c_str(), k2.c_str()); for (int i = 0; i < 4; i++) fprintf(stderr, " %.1f %.1f", hp ? pq[i][0] : -1.0, hp ? pq[i][1] : -1.0); for (int i = 0; i < 4; i++) fprintf(stderr, " %.1f %.1f", h2 ? ps[i][0] : -1.0, h2 ? ps[i][1] : -1.0); fprintf(stderr, "\n"); } }   // 앱 방식(작업본에서 INTER_AREA 로 줄임) - 웹과 얼마나 다른지만 봄(판정에는 안 넣음)
    Quad cs; bool hcs = false; { std::string tp = av[a]; tp = tp.substr(0, tp.size() - 4) + ".txt"; FILE* tf = fopen(tp.c_str(), "r"); if (tf) { double v[8]; int n = 0; while (n < 8 && fscanf(tf, "%lf", &v[n]) == 1) n++; fclose(tf); if (n == 8) { for (int i = 0; i < 4; i++) cs[i] = {v[2 * i], v[2 * i + 1]}; hcs = true; } } }
    if (!hcs) cs = Quad{P2{0.12 * W, 0.10 * H}, P2{0.88 * W, 0.13 * H}, P2{0.90 * W, 0.90 * H}, P2{0.10 * W, 0.88 * H}};
    std::vector<Quad> Qs; Qs.push_back(cs); { Quad q = cs; q[2][0] -= 0.07 * W; q[2][1] -= 0.05 * H; Qs.push_back(q); } { Quad q = cs; q[0][0] += 0.05 * W; q[3][0] += 0.06 * W; Qs.push_back(q); } if (hp) Qs.push_back(pq);
    double m4 = 0; std::string wl; for (size_t j = 0; j < Qs.size(); j++) { bool used = false; std::string why; ms(); const Quad q1 = picWalk(rgb, Qs[j], &used, &why); m4 += ms(); VD v; addQ(v, q1); v.push_back(used); putD(A + "pw" + std::to_string(j), v); wl += (used ? "used" : why.empty() ? "-" : why) + std::string(" | "); }
    fprintf(stderr, "%s %dx%d cand %zu+%zu best %s | cover %d | picQuad %s skip %d | walk %s| ms %.0f %.0f %.0f %.0f\n", A.c_str(), W, H, cq.size(), bq.size(), b.ok ? b.kind.c_str() : "-", hr, kind.c_str(), skip, wl.c_str(), m1, m2, m3, m4); }
}
