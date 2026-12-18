// 비교 시험: 표선·글줄 찾기의 아래 함수들 (잉크 가면, 글자 크기, 가면 열고 닫기, 가면에서 곡선 뽑기, 고르게 하기, 다항식 맞추기)
#include "../eng/bd_detect.h"
#include "../eng/bd_js.h"
#include "tu.h"
using namespace cv; using namespace bd;
static VD flat(const std::vector<Curve>& cs) { VD o; o.push_back(cs.size()); for (auto& c : cs) { o.push_back(c.p.size()); o.push_back(c.th); o.insert(o.end(), c.p.begin(), c.p.end()); o.insert(o.end(), c.c.begin(), c.c.end()); o.push_back(c.t.size()); o.insert(o.end(), c.t.begin(), c.t.end()); } return o; }
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { Mat rgb = loadRGB(av[a]), gray; cvtColor(rgb, gray, COLOR_RGB2GRAY); const int W = gray.cols, H = gray.rows; std::string A = std::to_string(a) + "_";
    U8 ink0 = inkMask(gray); put(A + "ink0", ink0.data(), ink0.size()); const double xh = textHeight(ink0, W, H); val(A + "xh", xh);
    U8 wk; U8 ink = inkMask(gray, xh, &wk); put(A + "ink", ink.data(), ink.size()); put(A + "weak", wk.data(), wk.size()); U8 wk2; U8 ink2 = inkMask(gray, xh, &wk2, 0.86); put(A + "ink2", ink2.data(), ink2.size()); put(A + "weak2", wk2.data(), wk2.size());
    const int hk = toInt32(3.2 * xh); U8 hz = closeR(openR(ink, W, H, hk, 1), W, H, 1.5 * xh, 3), vt = closeR(openR(ink, W, H, 1, hk), W, H, 3, 1.5 * xh); put(A + "hz", hz.data(), hz.size()); put(A + "vt", vt.data(), vt.size());
    U8 m1 = dilateR(ink, W, H, 5, 5), m2 = openR(ink, W, H, 2, 2), m3 = mmBox(ink, W, H, 25, 3, "e"), m4 = mmBox(ink, W, H, 7, 40, "de"), m5 = mmBox(ink, W, H, 19, 19, "d"); put(A + "m1", m1.data(), m1.size()); put(A + "m2", m2.data(), m2.size()); put(A + "m3", m3.data(), m3.size()); put(A + "m4", m4.data(), m4.size()); put(A + "m5", m5.data(), m5.size());
    auto ch = curvesFromMask(hz, W, H, true, jsMax(W * 0.10, 8 * xh), 0.9 * xh), cv2 = curvesFromMask(vt, W, H, false, jsMax(H * 0.06, 6 * xh), 0.9 * xh), cb = curvesFromMask(m1, W, H, true, 2.5 * xh, 2.6 * xh);
    putD(A + "ch", flat(ch)); putD(A + "cv", flat(cv2)); putD(A + "cb", flat(cb));
    std::vector<Curve> sm; VD st, rf; for (auto& c : cb) { Curve s = smoothRule(c, xh); st.push_back(straightish(s, xh) ? 1 : 0); sm.push_back(s); RFit r = robustFit(c.p, c.c, 2, xh); rf.push_back(r.resid); rf.push_back(r.f(c.p[0])); rf.push_back(r.f(c.p.back())); }
    putD(A + "sm", flat(sm)); putD(A + "st", st); putD(A + "rf", rf); }
}
