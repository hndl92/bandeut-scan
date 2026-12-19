// 책의 모서리 묶음 (4단계 4c ③) - 웹 엔진의 spreadQuad · findGutter · gutterEnds · gutPins · pageQuads 와 autoCorners 의 책 길을 1:1 로 옮김
// 책 사진: 종이 찾기가 잡은 것이 한 쪽뿐이면 접힌 곳 너머의 짝 쪽까지 넓혀 펼침면을 잡고(spreadQuad), 접힌 곳(가운데 줄)의 두 끝을 찾아(findGutter) 쪽을 나눔(pageQuads).
#pragma once
#include "bd_corner.h"
#include <vector>
namespace bd {
struct SpreadLog { bool used = false, hasGut = false; int gut[2] = {0, 0}; bool hasGutter = false; P2 gutter[2]; };   // JS SPREAD_LOG 가운데 흐름이 쓰는 것: used · gut(접힌 쪽 변의 두 모서리 번호) · gutter(가운데 줄의 두 끝)
bool spreadQuad(const cv::Mat& rgb, const Quad& q, Quad& out, SpreadLog& log);   // JS spreadQuad (null → false). q: orderQuad 한 것
bool findGutter(const cv::Mat& rgb, const Quad& q, P2 g[2]);                     // JS findGutter (null → false)
bool gutOk(const Quad& oq, const P2 g[2]);                                       // JS gutPins(oq, gutter, true).length === 2
std::vector<Quad> pageQuads(const Quad& oq, const P2* g);                        // JS pageQuads (g: 위에서 아래 순서의 두 끝, 없으면 nullptr → 한 쪽)
struct BookCorners { bool found = false, uncertain = true; Quad corners; bool hasGutter = false; P2 gutter[2]; };
BookCorners bookCorners(const cv::Mat& rgb);                                     // JS autoCorners 의 책 길: 종이 찾기 → 펼침면 → 모서리 끝 → 가운데 줄 (좌표는 사진 안으로 가둠, cornersSet 과 같이)
}
