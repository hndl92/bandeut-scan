// 비교 시험: 표선 다듬기(색 면 가장자리 거르기, 따라가기, 겹친 것 버리기)와 글줄 조각 잇기·고르게 하기
#include "../eng/bd_detect.h"
#include "../eng/bd_js.h"
#include "tu.h"
using namespace cv; using namespace bd;
static VD flat(const std::vector<Curve>& cs) { VD o; o.push_back(cs.size()); for (auto& c : cs) { o.push_back(c.p.size()); o.push_back(c.th); o.insert(o.end(), c.p.begin(), c.p.end()); o.insert(o.end(), c.c.begin(), c.c.end()); o.push_back(c.t.size()); o.insert(o.end(), c.t.begin(), c.t.end()); } return o; }
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { Mat rgb = loadRGB(av[a]), gray; cvtColor(rgb, gray, COLOR_RGB2GRAY); const int W = gray.cols, H = gray.rows; std::string A = std::to_string(a) + "_";
    const double xh = textHeight(inkMask(gray), W, H); U8 ink = inkMask(gray, xh); const int hk = toInt32(3.2 * xh);
    U8 hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3), vt = closeR(openR(ink, W, H, 1, hk), W, H, 3, 1.5 * xh);
    for (int hor = 1; hor >= 0; hor--) { std::string K = A + (hor ? "h_" : "v_");
      auto rs = curvesFromMask(hor ? hz : vt, W, H, hor, hor ? jsMax(W * 0.10, 8 * xh) : jsMax(H * 0.06, 6 * xh), 0.9 * xh);
      VD ef; std::vector<Curve> tr; for (auto& c : rs) { ef.push_back(edgeOfFill(rgb, W, H, c, hor, xh) ? 1 : 0); tr.push_back(traceRule(ink, W, H, c, hor, xh)); }
      putD(K + "ef", ef); putD(K + "tr", flat(tr)); putD(K + "dd", flat(dedupeRules(tr, xh))); }
    U8 both(ink.size()); for (size_t i = 0; i < both.size(); i++) both[i] = hz[i] | vt[i];
    U8 bd = dilateR(both, W, H, 5, 5), txt0(ink.size()); for (size_t i = 0; i < txt0.size(); i++) txt0[i] = ink[i] && !bd[i] ? 255 : 0;
    U8 txt = openR(txt0, W, H, 2, 2), blob = openR(closeR(txt, W, H, 1.6 * xh, 1), W, H, 0.8 * xh, std::max(2, toInt32(0.3 * xh))), vd = dilateR(vt, W, H, toInt32(0.3 * xh) | 1, 3);
    for (size_t i = 0; i < blob.size(); i++) if (vd[i]) blob[i] = 0; put(A + "blob", blob.data(), blob.size());
    auto pieces = chainText(curvesFromMask(blob, W, H, true, 2.5 * xh, 2.6 * xh), vt, W, H, xh); putD(A + "pieces", flat(pieces));
    VD st; for (auto& c : pieces) { SText s = smoothText(c, xh); st.push_back(s.resid); st.push_back(s.p.size()); st.insert(st.end(), s.p.begin(), s.p.end()); st.insert(st.end(), s.c.begin(), s.c.end()); VD b; const bool ok = textBase(c, s, xh, b); st.push_back(ok ? (double)b.size() : -1.0); if (ok) st.insert(st.end(), b.begin(), b.end()); }
    putD(A + "st", st); }
}
