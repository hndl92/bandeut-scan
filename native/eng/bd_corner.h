// 종이 모서리 찾기 (웹 엔진 detectPaper 쪽을 1:1 로 옮김) - 1차: 종이다움 지도, 선 후보, 네모 점수, 다듬기
#pragma once
#include "bd_shape.h"
#include <map>
#include <string>
namespace bd {
typedef std::array<double, 2> P2; typedef std::array<P2, 4> Quad;
struct SideR { int off = 0, nsm = 0, sg = 1; double supF = 0, conM = 0, agree = 0; VD col; std::vector<int> bk, pk, pv; };
struct PMap { int W = 0, H = 0; double sc = 1; U8 P, AA, BB; VF gx, gy; cv::Mat mat, matA, matB, sm0; bool part = false, smOk = false; std::map<std::string, SideR> sideCache; };
PMap paperMap(const cv::Mat& rgb, double longSide, const Quad* near = nullptr, bool keep = false);       // keep: 줄인 사진을 sm0 에 남김 (smOk = 비율이 정확히 같음)
struct Line { double nx = 0, ny = 0, rho = 0, len = 0, step = 0; bool border = false; };
void lineCandidates(const PMap& pm, std::vector<Line>& horiz, std::vector<Line>& vert);
bool intersect(const Line& a, const Line& b, P2& out);
Quad orderQuad(const Quad& q);
bool inQuad(const Quad& q, const P2& p, double tol);
double polyArea(const Quad& q);
struct QScore { double score = 0, area = 0, med = 0, unif = 0; double sides[4] = {0, 0, 0, 0}; };
bool quadScore(PMap& pm, const Quad& q, const bool borders[4], const std::string* keys, QScore& out);   // null → false
struct Cand { Quad q; QScore r; double blob = 0; bool mask = false; };
Quad quadFromContour(const cv::Mat& cnt);
typedef std::pair<P2, P2> LineFit; LineFit fitLineRobust(const std::vector<P2>& pts);
Quad meetLines(const LineFit lines[4], const Quad& q);
Quad refineOnMap(const PMap& pm, const Quad& q);
bool straightQuad(const cv::Mat& cnt, const Quad& q, double D, Quad& out);
int stripSide(const PMap& pm, const std::vector<Cand>& cands);                                          // 고른 후보의 번호, 없으면 -1
void binCloseOpen(cv::Mat& m, int rc, int ro);
double fillIn(const U8& F, int W, int H, const Quad& q);
std::vector<P2> matPts(const cv::Mat& m);
std::vector<Cand> paperCands(PMap& pm, const std::vector<Line>& horiz, const std::vector<Line>& vert);   // detectPaper0 의 앞부분: 선 짝 네모 + 밝은 덩어리 네모 (점수순 정렬 전)
std::vector<Quad> findPaper(const cv::Mat& rgb);                                                      // JS findPaper(rgb, true): 색 마스크 후보 전부
struct ObjQ { Quad q; double area = 0, fill = 0, sides[4] = {0, 0, 0, 0}; };
bool objectQuad(const cv::Mat& rgb, int W, int H, const cv::Mat* sm0, ObjQ& out);
Quad snapObjectSides(const cv::Mat& rgb, const Quad& q);
struct ExtS { int s = -1; Quad q; double t = 0, score = 0; };
bool extendSheet(const cv::Mat& rgb, const PMap& pm, const Quad& q, const std::vector<Line>& horiz, const std::vector<Line>& vert, ExtS& out);
Quad cornerTips(const cv::Mat& rgb, const Quad& q, const std::vector<int>* skip = nullptr);
struct Paper { bool found = false, uncertain = true, object = false, extended = false, mask = false; Quad corners; double score = 0, second = 0, sides[4] = {0, 0, 0, 0}; int n = 0; };
struct PaperCfg { int dpl = 640, fpl = 900, topN = 18; bool noExtend = false; };   // 종이 찾기 설정: 기본 = 페이지(웹 엔진). 카메라 엔진(camtest_engine DEF) = 400 · 600 · 10 · 늘이기 끔
extern thread_local PaperCfg g_pcfg;
Paper detectPaper(const cv::Mat& rgb, bool mode3d = false);                                             // JS detectPaper(rgb) (ST.mode === "3d" 이면 mode3d)
Paper autoCornersDoc(const cv::Mat& rgb);                                                               // JS autoCorners 의 문서 길: detectPaper → cornerTips (모서리는 사진 화소)
}
