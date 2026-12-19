// 비교 시험(4c 뒤 손보기): 책 글 상자 흐름 전체(웹 blocks2dNow(true, true)) - 글 상자 찾기를 부른 차례(네모 · 짝 값) · 테두리 다시 잡기(그때 테두리 → 새 테두리) · 다시 찾을 쪽 · 끝난 뒤의 모서리.
// 변형: 3 은 0 에 "쪽 전체"를 고른 것 / 0 찾은 모서리 그대로 · 1 모서리를 가운데로 6 % 줄인 것(테두리가 밖으로 다시 잡혀 다시 찾는 길) · 2 사진 전체(가운데 줄 없음)
#include "../eng/bd_spread.h"
#include "tu.h"
#include <chrono>
using namespace bd;
typedef std::vector<double> VD;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); const int W = rgb.cols, H = rgb.rows; BookCorners R; try { R = bookCorners(rgb); } catch (...) { R = BookCorners(); }
    for (int v = 0; v < 4; v++) { const std::string A = std::to_string(a) + "_" + std::to_string(v) + "_"; Quad cor = Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}}; bool hg = false;
      if (v != 2 && R.found) { cor = R.corners; hg = R.hasGutter; if (v == 1) { P2 c = {0, 0}; for (auto& p : cor) { c[0] += p[0] / 4; c[1] += p[1] / 4; } for (auto& p : cor) p = {c[0] + 0.94 * (p[0] - c[0]), c[1] + 0.94 * (p[1] - c[1])}; } }
      auto t0 = std::chrono::steady_clock::now(); BkFlow F; try { F = blocksFlow(rgb, cor, hg, R.gutter, NAN, v == 3); } catch (...) { putD(A + "calls", {-9}); continue; } const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
      VD c; for (auto& p : F.pages) { for (auto& q : p.q) { c.push_back(q[0]); c.push_back(q[1]); } c.push_back(p.h.has); c.push_back(p.h.has ? p.h.xh : 0); c.push_back(p.h.has ? p.h.sp : 0); } putD(A + "calls", c);
      VD o = {(double)F.hasOut, (double)F.outOk}; for (auto& q : F.oq) { o.push_back(q[0]); o.push_back(q[1]); } for (auto& q : F.q2) { o.push_back(F.outOk ? q[0] : 0); o.push_back(F.outOk ? q[1] : 0); } putD(A + "out", o);
      VD e = {(double)F.moved}; for (int k : F.keep) e.push_back(k); for (auto& q : F.corners) { e.push_back(q[0]); e.push_back(q[1]); } putD(A + "end", e);
      { VD b; std::string w; for (auto& x : F.fin) { const bool blank = x.kind == "blank", none = blank || x.bare; b.push_back(x.kind == "text" ? 1 : x.kind == "ink" ? 2 : x.kind == "page" ? 3 : 4); for (auto& p : x.q) { b.push_back(blank ? 0 : p[0]); b.push_back(blank ? 0 : p[1]); }
          b.push_back(none ? 0 : x.pno); b.push_back(none || x.bow == 2 || !x.fText ? 2 : x.bow); b.push_back(none || x.keep == 1 || !x.fText ? 1 : x.keep); b.push_back(x.extT); b.push_back(x.extB); b.push_back(x.mir); if (w.size()) w += '|'; w += x.why + "~" + x.why2 + "~" + x.clamp; }
        putD(A + "fin", b); VD wc; for (unsigned char c : w) wc.push_back(c); putD(A + "why", wc); }   // 완성된 글 상자(종류 · 상자 · 쪽 번호 · 휨/남길 조각의 출처 · 늘림 · 거울) + 까닭 글
      putD(A + "up", {(double)F.upN, (double)F.upDeg, F.upZm});   // 책 방향의 마지막 판정(거꾸로 점수를 낸 쪽 수 · 0/180 · 무게 평균)
      fprintf(stderr, "%s 부름 %zu 테두리 %d/%d 옮김 %d %.0f ms\n", A.c_str(), F.pages.size(), F.hasOut, F.outOk, F.moved, ms); } }
}
