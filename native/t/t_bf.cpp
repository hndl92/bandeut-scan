// 비교 시험(4단계 4c ②): 책의 글 상자 찾기(findBlock2d) - 쪽마다 결과 JSON(상자 · 휨 · 자석선 · 쪽 번호 · 남길 조각 · 글줄 · 거꾸로 점수). 입력(쪽의 네 모서리 + 짝 쪽 값)은 mkbk.py bf 가 웹 흐름으로 만들어 /tmp/bfin/<이름>.txt 에 둔 것
#include "../eng/bd_book.h"
#include "tu.h"
#include <chrono>
#include <fstream>
#include <sstream>
using namespace bd;
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); std::string base = av[a]; base = base.substr(base.find_last_of('/') + 1); base = base.substr(0, base.size() - 4); std::string side = av[a]; side = side.substr(0, side.size() - 4) + ".bf.txt"; std::ifstream f(side); if (!f.good()) { f.close(); f.clear(); f.open("/tmp/bfin/" + base + ".txt"); } std::string line; int pg = 0;
    while (std::getline(f, line)) { pg++; const std::string A = std::to_string(a) + "_" + std::to_string(pg) + "_"; std::stringstream ss(line); std::vector<double> v; double x; while (ss >> x) v.push_back(x); if (v.size() < 11) continue;
      Quad q; for (int i = 0; i < 4; i++) q[i] = {v[2 * i], v[2 * i + 1]}; FbHint h; h.has = v[8] != 0; h.xh = v[9]; h.sp = v[10];
      auto t0 = std::chrono::steady_clock::now(); FbOut R; std::string err; try { R = findBlock2d(rgb, q, h, NAN); } catch (const std::exception& e) { err = e.what(); R.json = "{\"err\":1}"; } const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
      fprintf(stderr, "%s %s %.0f ms %zu B %s\n", A.c_str(), R.kind.c_str(), ms, R.json.size(), err.c_str()); put(A + "fb", R.json.data(), R.json.size()); } }
}
