// 비교 시험: 그림 색 photoFinish (fit / soft / photo / none)
#include "../eng/bd_final.h"
#include "tu.h"
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]);
    for (const char* how : {"fit", "soft", "photo", "none"}) { auto o = bd::photoFinish(rgb, how); std::string A = std::to_string(a) + "_" + how; put(A + "_rgba", o.rgba.data(), o.rgba.size()); put(A + "_bw8", o.bw8.data(), o.bw8.size()); if (std::string(how) == "fit") { val(A + "_w", o.w); val(A + "_paper", o.paper); } } }
}
