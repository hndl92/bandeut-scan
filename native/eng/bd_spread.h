// 책의 모서리 묶음 (4단계 4c ③) - 웹 엔진의 spreadQuad · findGutter · gutterEnds · gutPins · pageQuads 와 autoCorners 의 책 길을 1:1 로 옮김
// 책 사진: 종이 찾기가 잡은 것이 한 쪽뿐이면 접힌 곳 너머의 짝 쪽까지 넓혀 펼침면을 잡고(spreadQuad), 접힌 곳(가운데 줄)의 두 끝을 찾아(findGutter) 쪽을 나눔(pageQuads).
#pragma once
#include "bd_corner.h"
#include "bd_book.h"
#include <vector>
namespace bd {
struct SpreadLog { bool used = false, hasGut = false; int gut[2] = {0, 0}; bool hasGutter = false; P2 gutter[2]; };   // JS SPREAD_LOG 가운데 흐름이 쓰는 것: used · gut(접힌 쪽 변의 두 모서리 번호) · gutter(가운데 줄의 두 끝)
bool spreadQuad(const cv::Mat& rgb, const Quad& q, Quad& out, SpreadLog& log);   // JS spreadQuad (null → false). q: orderQuad 한 것
bool findGutter(const cv::Mat& rgb, const Quad& q, P2 g[2]);                     // JS findGutter (null → false)
bool gutOk(const Quad& oq, const P2 g[2]);                                       // JS gutPins(oq, gutter, true).length === 2
std::vector<Quad> pageQuads(const Quad& oq, const P2* g);                        // JS pageQuads (g: 위에서 아래 순서의 두 끝, 없으면 nullptr → 한 쪽)
struct BookCorners { bool found = false, uncertain = true; Quad corners; bool hasGutter = false; P2 gutter[2]; };
BookCorners bookCorners(const cv::Mat& rgb);                                     // JS autoCorners 의 책 길: 종이 찾기 → 펼침면 → 모서리 끝 → 가운데 줄 (좌표는 사진 안으로 가둠, cornersSet 과 같이)
// (4c 뒤 손보기) 웹 blocks2dNow(force, refine = true) 의 흐름 전체: 쪽 나누기 → 쪽마다 글 상자 → 옆선 당기기(sideClampAll) → 한 쪽만 글이면 짝 쪽 다시 → 쪽 번호 맞추기 → 테두리 다시 잡기(bookOutline)
// → 테두리가 많이(긴 변의 1.2 % 넘게) 옮겨졌으면 바뀐 쪽만 글 상자 다시 찾기. pages 는 글 상자 찾기를 부른 차례 그대로(화면이 같은 네모 · 같은 짝 값으로 꺼내 씀).
struct BkPage { Quad q; FbHint h; FbOut f; };
struct BkFinal { int fi = -1; Quad page{}, q{}; std::string kind, why, why2, clamp; int pno = 0, bow = 0, keep = 0; bool extT = false, extB = false, mir = false, bare = false, fText = false; };   // 완성된 글 상자 하나: 어느 찾기 결과(pages[fi])에서 왔는지 + 손본 뒤의 값. bow 0 찾은 것 · 1 예비 번호의 것 · 2 없음 / keep 0 찾은 것 · 1 없음 · 2 예비 번호의 것
struct BkFlow { std::vector<BkPage> pages; std::vector<BkFinal> fin; bool hasG = false; P2 g[2]; int nPq = 0, nText = 0; bool anyUp = false;
  bool hasOut = false, outOk = false; Quad oq{}, q2{};   // 테두리 다시 잡기를 했는지 · 잡혔는지 · 그때의 테두리(차례 맞춘 것) · 새 테두리
  bool moved = false; std::vector<int> keep; Quad corners{};
  int upN = 0, upDeg = 0; double upZm = 0; };   // (웹 orientNow 의 판정) 거꾸로 점수를 낸 글 쪽 수 · 180도 돌릴지(0 · 180) · 줄 수 무게를 둔 평균 점수(0.5 넘으면 거꾸로)   // 많이 옮겨져 다시 찾았는지 · 쪽마다 처음 것을 그대로 둠(1)/다시 찾음(0) · 끝난 뒤의 모서리(화면의 ST.corners)
BkFlow blocksFlow(const cv::Mat& img, const Quad& corners, bool hasGutter, const P2* gutter, double f35, bool wholePage = false, bool refine = true);   // wholePage: 사용자가 "쪽 전체"를 고름(목차 따위) · refine: 테두리 다시 잡기를 함(자동 맞춤 때) / 안 함(테두리를 손으로 옮긴 뒤)
bool bookOutline(const cv::Mat& img, const Quad& oq, const std::vector<const FbOut*>& blocks, const std::vector<Quad>& qs, Quad& q2);   // 웹 bookOutline (null → false). qs: 블록마다 지금의 상자(손본 뒤)
}
