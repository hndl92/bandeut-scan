// 비교 시험(4c): 가장자리 지우기(wipeEdge). 그림을 흰 종이처럼 밝게 고친 뒤(같은 정수 표) 전체 · 가운데 64 % 를 보통/글 쪽 두 방식으로 - 지운 칸 수 · 비율 · 결과 화소 지문 · 바뀐 ng 수
#include "../eng/bd_book.h"
#include "tu.h"
using namespace bd;
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]); uint8_t lut[256]; for (int v = 0; v < 256; v++) lut[v] = (uint8_t)std::min(255, std::max(0, (v - 90) * 255 / 110));
    for (int cr = 0; cr < 3; cr++) { const int x0 = cr == 1 ? (int)(rgb.cols * 0.18) : 0, x1 = cr == 1 ? (int)(rgb.cols * 0.82) : rgb.cols, y0 = cr == 1 ? (int)(rgb.rows * 0.18) : 0, y1 = cr == 1 ? (int)(rgb.rows * 0.82) : rgb.rows, W = x1 - x0, H = y1 - y0;
      std::vector<uint8_t> base((size_t)W * H * 4); for (int y = 0; y < H; y++) { const uint8_t* s = rgb.ptr<uint8_t>(y0 + y) + 3 * x0; uint8_t* d = base.data() + (size_t)4 * y * W; for (int x = 0; x < W; x++) { d[4 * x] = lut[s[3 * x]]; d[4 * x + 1] = lut[s[3 * x + 1]]; d[4 * x + 2] = lut[s[3 * x + 2]]; d[4 * x + 3] = 255; } }
      if (cr == 2) {   // (지우는 길을 타게 만든 그림) 흰 종이 + 가운데에 본문 + 왼쪽 가장자리에 닿은 살색 덩어리 · 그 옆의 옅은 점 · 검은 글자 + 오른쪽 아래 귀퉁이의 그림자
        auto in = [&](int x, int y, double a0, double a1, double b0, double b1) { return x >= (int)(W * a0) && x < (int)(W * a1) && y >= (int)(H * b0) && y < (int)(H * b1); };
        for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { uint8_t* d = base.data() + 4 * ((size_t)y * W + x); int r = 255, g = 255, b = 255;
          if (in(x, y, 0.25, 0.75, 0.25, 0.75)) { r = d[0]; g = d[1]; b = d[2]; } if (in(x, y, 0, 0.06, 0.40, 0.52)) { r = 210; g = 150; b = 120; } if (in(x, y, 0.85, 1.01, 0.93, 1.01)) { r = g = b = 170; }
          if (in(x, y, 0.06, 0.09, 0.40, 0.52) && (x * 7 + y * 13) % 11 == 0) { r = g = b = 200; } if (in(x, y, 0.07, 0.075, 0.44, 0.46)) { r = g = b = 30; } d[0] = r; d[1] = g; d[2] = b; } }
      for (int tm = 0; tm < 2; tm++) { std::vector<uint8_t> t = base; std::vector<float> ng((size_t)W * H, 0.5f); const WipeLog L = wipeEdge(t.data(), ng.data(), W, H, tm == 1);
        uint32_t h = 2166136261u; for (uint8_t b : t) { h ^= b; h *= 16777619u; } double ones = 0; for (float v : ng) if (v == 1) ones++;
        const double o[5] = {L.pct, (double)L.cells, (double)L.skip, (double)h, ones}; put(std::to_string(a) + "_" + std::to_string(cr) + std::to_string(tm) + "_wp", o, sizeof o, true); } } }
}
