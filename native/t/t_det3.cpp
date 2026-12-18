// 비교 시험: 표선·글줄 찾기 전체 (detect)
#include "../eng/bd_detect.h"
#include "tu.h"
using namespace bd;
static VD flat(const std::vector<Curve>& cs) { VD o; o.push_back(cs.size()); for (auto& c : cs) { o.push_back(c.p.size()); o.insert(o.end(), c.p.begin(), c.p.end()); o.insert(o.end(), c.c.begin(), c.c.end()); o.push_back(c.hasBase ? (double)c.base.size() : -1.0); if (c.hasBase) o.insert(o.end(), c.base.begin(), c.base.end()); o.push_back(c.T); } return o; }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); Det d = detect(rgb); std::string A = std::to_string(a) + "_"; val(A + "xh", d.xh);
    const std::vector<Curve>* L[4] = {&d.rulesH, &d.rulesV, &d.tlines, &d.rowlines}; const char* nm[4] = {"rulesH", "rulesV", "tlines", "rowlines"};
    for (int k = 0; k < 4; k++) { VD f = flat(*L[k]); put(A + nm[k], f.data(), f.size() * 8, true); } }
}
