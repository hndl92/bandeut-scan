// t_near <rgba 파일> <w> <h> <씨앗 8개> : findNearDoc 결과 한 줄 (웹 camtest_engine findNear 와 견주기)
#include "../eng/bd_near.h"
#include <cstdio>
#include <cstdlib>
#include <vector>
int main(int ac, char** av) {
  if (ac < 12) return 1; const int w = atoi(av[2]), h = atoi(av[3]); std::vector<unsigned char> b((size_t)w * h * 4); FILE* f = fopen(av[1], "rb"); if (!f || fread(b.data(), 1, b.size(), f) != b.size()) return 2; fclose(f);
  cv::Mat m(h, w, CV_8UC4, b.data()); bd::Quad sd; for (int i = 0; i < 4; i++) sd[i] = {atof(av[4 + 2 * i]), atof(av[5 + 2 * i])};
  const bd::NearOut r = bd::findNearDoc(m, sd);
  if (r.pic) { printf("pic %.17g\n", r.ls); return 0; }
  printf("%s %.17g %.17g %.17g", r.src.c_str(), r.ls, r.sup[0], r.sup[1]); for (auto& p : r.q) printf(" %.17g %.17g", p[0], p[1]); printf(" ms %.1f\n", r.ms); return 0;
}
