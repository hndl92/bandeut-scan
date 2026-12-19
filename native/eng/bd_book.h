// 책 쪽 펴기 (4단계 4c ①) - 웹 엔진 scan3d.js 의 D3.page2d 와 딸린 함수(rowLetterH · followEnd · joinRowPieces · rawLine · fullSize · localWave · figWeak · fitSurface · solveN · upGrid)를 1:1 로 옮김
// 책의 한 쪽: 글 상자가 정해진 쪽을 네 모서리로 반듯하게 한 뒤, 글줄마다의 휨(책 안쪽으로 말림)과 글자 간격(원근)을 재서 줄이 곧고 글자 크기가 고르게 펴 냄.
// 앱 엔진은 글 상자가 주어진 쪽만 맡고(책 흐름은 늘 이 길), 면 맞춤이 안 되는 드문 경우는 hand = true 로 웹 엔진에 넘김.
#pragma once
#include "bd_shape.h"
#include "bd_final.h"
#include "bd_corner.h"
#include <string>
namespace bd {
struct Page2dOpts {
  double bx0 = 0, by0 = 0, bx1 = 1, by1 = 1;                    // 글 상자(반듯하게 한 쪽에서의 비율) - JS opts.block
  bool hasShape = false; std::vector<P2> shape;                 // 스캔할 상자의 테두리(사진 좌표, 위 · 아래가 휜 다각형) - JS opts.shape
  std::vector<std::vector<P2>> keep;                            // 상자 안에서 남길 조각들 - JS opts.keep
  bool hasLines = false; double lxh = 0; int ln = 0; std::vector<Curve> ltl, lrh; std::vector<std::array<P2, 4>> lfb;   // 글 상자 찾을 때 본 글줄 · 가로선 · 그림 테두리(사진 좌표) - JS opts.lines
  bool inv = false;                                             // 색 있는 쪽(뒤집어서 글줄을 봄)
};
struct Page2dOut { bool ok = false, hand = false, photo = false; std::string why, logJson; int W = 0, H = 0; VF ng; double black = 0, xh = 0, frame[4] = {0, 0, 0, 0}; std::vector<Curve> tlines; std::vector<uchar> tru, bw8;
  std::vector<std::pair<std::string, double>> tms; };
// photoS: 작업본(모서리 좌표의 기준), photoF: 마지막 그림을 자를 사진(더 크면 그것, 아니면 photoS), quad: 쪽의 네 모서리(작업본 좌표)
// 한 줄 숫자 묶음 → 쪽 펴기 입력(앱 다리 · 시험 공용): [long, f35, inv, 상자 x0 y0 x1 y1, 모서리 8, 테두리 점 수, 점…, 남길 조각 수, {점 수, 점…}…, 글줄 있음(0·1), [xh, n, 글줄 수, {점 수, p…, c…}…, 가로선 수, {…}…, 그림 상자 수, {8}…]]
bool parsePage2d(const double* a, size_t n, Quad& quad, double& lng, double& f35, Page2dOpts& o);
struct BlkBands { bool ok = false; double bl = 0; int ft = 0; bool hasLs = false, hasCl = false; double ls = 0, cl = 0; };   // JS blkOf 의 bands(): 편 쪽의 글줄 띠(맨 아랫줄 밑선 · 꼬리말 여부 · 줄 간격 · 글 기둥 왼쪽 끝)
BlkBands blkBands(const VF& ng, int W, int H, double xh);
Page2dOut page2d(const cv::Mat& photoS, const cv::Mat& photoF, const Quad& quad, double longSide, double f35, const Page2dOpts& opts);
// (4c ②) 책의 글 상자 찾기 - 웹 D3.findBlock2d 를 1:1 로. 결과는 웹의 것과 같은 모양의 JSON 글(화면 쪽이 그대로 씀): 글 쪽이면 kind "text"(상자 q · 휨 bow · 자석선 mag/lv · 쪽 번호 · 남길 조각 keep · 글줄 lines · 거꾸로 점수 up), 글이 없으면 "ink"/"page", 빈 쪽이면 q 없음
struct FbHint { bool has = false; double xh = 0, sp = 0; };                    // 짝 쪽의 글자 높이 · 줄 간격(사진 좌표) - 느슨한 기준으로 다시 볼 때
struct FbInfo { bool has = false; double w = 0, xc = 0, gap = 0; };                // 쪽 번호의 모양(폭 · 가로 자리 · 상자와의 틈) - 두 쪽의 번호가 닮았는지 볼 때
struct FbOut { bool hasQ = false; std::string kind, json; double xhP = 0, spP = 0;
  // (글 상자를 찾은 뒤의 손보기 - 옆선 당기기 · 쪽 번호 맞추기 · 테두리 다시 잡기 - 가 쓰는 값들. JSON 에 적힌 것과 같은 수)
  Quad q{}; bool inv = false; int pno = 0; FbInfo pinfo; bool hasAlt = false; Quad altQ{}; int altPno = 0; FbInfo altInfo; double lxh = 0;
  std::vector<std::array<P2, 2>> tlE, rhE, ix; std::vector<std::vector<P2>> ar;
  bool hasUp = false; double upZ = 0; int upGR = 0, upGL = 0, upNb = 0; };   // 거꾸로 점수(z > 0 거꾸로) · 문단 끝 빈 곳이 오른쪽/왼쪽인 줄 수 · 본문 줄 수 - 책 방향의 마지막 판정이 씀   // 글줄 · 가로선의 두 끝, 잉크 덩어리의 왼 · 오른 끝, 본문 밖 줄(세 점)
FbOut findBlock2d(const cv::Mat& photoS, const Quad& quad, const FbHint& hint, double f35);
void blockRegion(const Quad& q, double eL, double eR, double eT, double eB, Quad& quad, double* blk);   // 웹 D3.blockRegion (blk: x0 y0 x1 y1, 없으면 nullptr)
double textAxis(const cv::Mat& rgb, const Quad& quad);   // 웹 D3.textAxis (0.8 밑이면 사진이 누워 있음)
struct OrientOut { int deg = 0; bool sure = false, few = false; int base = 0, across = 0, down = -1, gR = 0, gL = 0, lo = 0, hi = 0; double para = 0, punct = 0, asc = 0, score = 0; };
OrientOut orient(const cv::Mat& photoS, const Quad& quad, bool sideOnly);   // 웹 D3.orient (sideOnly: 누웠는지만 - deg 0 · 90)
// 가장자리 지우기(웹 wipeEdge): 편 결과의 가장자리에 닿은 손가락 · 그림자 · 물체를 칸(긴 변의 1/350) 단위로 번져 가며 희게. tru = RGBA, ng = 없으면 nullptr. textMode: 글 있는 쪽(색 있는 것 · 꽉 찬 검은 덩어리에서만 시작)
struct WipeLog { bool ran = false, skip = false; double pct = 0; int cells = 0; };
WipeLog wipeEdge(uint8_t* tru, float* ng, int W, int H, bool textMode);
}
