// 비교 시험(4단계 4c ①): 책 쪽 펴기(page2d) - 쪽마다 편 그림(컬러본 · 흑백용 평면) · 크기 · 글줄 자리. 입력값은 mkbk.py 가 웹 흐름으로 만들어 /tmp/bkin/<이름>.txt 에 둔 것
#include "../eng/bd_book.h"
#include "tu.h"
#include <chrono>
#include <fstream>
#include <sstream>
using namespace bd;
typedef std::vector<double> VD;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string base = av[a]; base = base.substr(base.find_last_of('/') + 1); base = base.substr(0, base.size() - 4); std::string side = av[a]; side = side.substr(0, side.size() - 4) + ".bk.txt"; std::ifstream f(side); if (!f.good()) { f.close(); f.clear(); f.open("/tmp/bkin/" + base + ".txt"); }   /* 그림 옆의 <이름>.bk.txt(저장소에 둔 합성 그림용) 먼저, 없으면 /tmp/bkin */ std::string line; int pg = 0;
    while (std::getline(f, line)) { pg++; const std::string A = std::to_string(a) + "_" + std::to_string(pg) + "_"; if (line.size() < 3) { putD(A + "hd", {-1}); continue; }
      std::stringstream ss(line); VD v; double x; while (ss >> x) v.push_back(x); Quad quad; double lng, f35; Page2dOpts o; if (!parsePage2d(v.data(), v.size(), quad, lng, f35, o)) { putD(A + "hd", {-2}); continue; }
      auto t0 = std::chrono::steady_clock::now(); Page2dOut R = page2d(rgb, rgb, quad, lng, NAN, o); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
      fprintf(stderr, "%s ok %d hand %d %dx%d %.0f ms why '%s' |", A.c_str(), R.ok, R.hand, R.W, R.H, ms, R.why.c_str()); for (auto& e : R.tms) fprintf(stderr, " %s %.0f", e.first.c_str(), e.second); fprintf(stderr, "\nLOG %s %s\n", A.c_str(), R.logJson.c_str());
      if (!R.ok) { putD(A + "hd", {0}); continue; }
      putD(A + "hd", {1, (double)R.W, (double)R.H, R.black, R.xh, R.frame[0], R.frame[1], R.frame[2], R.frame[3], (double)R.photo});
      if (R.ng.size()) put(A + "ng", R.ng.data(), R.ng.size() * 4, true); else putD(A + "ng", {-1}); if (R.tru.size()) put(A + "tru", R.tru.data(), R.tru.size()); else putD(A + "tru", {-1});
      VD tl; tl.push_back(R.tlines.size()); for (auto& c : R.tlines) { tl.push_back(c.p.size()); tl.insert(tl.end(), c.p.begin(), c.p.end()); tl.insert(tl.end(), c.c.begin(), c.c.end()); tl.push_back(c.th); } putD(A + "tl", tl); } }
}
