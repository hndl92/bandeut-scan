// 비교 시험(4단계 4c ③): 책의 모서리 묶음 - 종이 찾기 → 펼침면(spreadQuad) → 모서리 끝 → 가운데 줄(findGutter) → 쪽 나누기(pageQuads). 변형: 한 쪽만 준 것에서 펼침면 넓히기 · 조금 줄인 네모에서 가운데 줄
#include "../eng/bd_spread.h"
#include "../eng/bd_book.h"
#include "../eng/bd_js.h"
#include "tu.h"
#include <chrono>
using namespace bd;
typedef std::vector<double> VD;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); const std::string A = std::to_string(a) + "_"; auto t0 = std::chrono::steady_clock::now(); BookCorners R; try { R = bookCorners(rgb); } catch (...) { putD(A + "bc", {-9}); continue; } const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    VD v = {(double)R.found, (double)R.uncertain}; if (!R.found) { putD(A + "bc", v); continue; } for (auto& p : R.corners) { v.push_back(p[0]); v.push_back(p[1]); } v.push_back(R.hasGutter); if (R.hasGutter) for (auto& p : R.gutter) { v.push_back(p[0]); v.push_back(p[1]); }
    const Quad oq = orderQuad(R.corners); P2 g[2]; bool hg = R.hasGutter && gutOk(oq, R.gutter); if (hg) { g[0] = R.gutter[0]; g[1] = R.gutter[1]; if (g[1][1] - g[0][1] < 0) std::swap(g[0], g[1]); }
    const std::vector<Quad> pq = pageQuads(oq, hg ? g : nullptr); v.push_back(pq.size()); for (auto& q : pq) for (auto& p : q) { v.push_back(p[0]); v.push_back(p[1]); } putD(A + "bc", v);
    fprintf(stderr, "%s found %d unc %d gutter %d pages %zu %.0f ms\n", A.c_str(), R.found, R.uncertain, R.hasGutter, pq.size(), ms);
    putD(A + "ax", {textAxis(rgb, oq)});
    for (int so = 0; so < 2; so++) { const OrientOut o = orient(rgb, oq, so == 1); putD(A + "or" + std::to_string(so), {(double)o.deg, (double)o.sure, (double)o.base, (double)o.across, (double)o.down, (double)o.few, (double)o.gR, (double)o.gL, (double)o.lo, (double)o.hi, jsToFixed(o.para, 2), jsToFixed(o.punct, 2), jsToFixed(o.asc, 2), jsToFixed(o.score, 2)}); }   // 글 없는 쪽의 방향(모두 · 누웠는지만)
    { const Quad h = pq[0]; const OrientOut o = orient(rgb, orderQuad(h), false); putD(A + "orp", {(double)o.deg, (double)o.sure, (double)o.base, (double)o.across, (double)o.down, (double)o.few, jsToFixed(o.score, 2)}); }   // 첫 쪽만(펼침면의 반)   // 누웠는지(글줄 방향)
    for (size_t k = 0; k < pq.size(); k++) { Quad o; SpreadLog L; VD w; const bool ok = spreadQuad(rgb, orderQuad(pq[k]), o, L); w = {(double)ok, (double)L.used, (double)L.hasGut, (double)L.gut[0], (double)L.gut[1]}; if (ok) { for (auto& p : o) { w.push_back(p[0]); w.push_back(p[1]); } for (auto& p : L.gutter) { w.push_back(p[0]); w.push_back(p[1]); } } putD(A + "sq" + std::to_string(k), w); }
    { Quad s; P2 c = {0, 0}; for (auto& p : oq) { c[0] += p[0] / 4; c[1] += p[1] / 4; } for (int i = 0; i < 4; i++) s[i] = {c[0] + 0.95 * (oq[i][0] - c[0]), c[1] + 0.95 * (oq[i][1] - c[1])}; P2 g2[2]; const bool ok = findGutter(rgb, s, g2); VD w = {(double)ok}; if (ok) for (auto& p : g2) { w.push_back(p[0]); w.push_back(p[1]); } putD(A + "fg", w); } }
}
