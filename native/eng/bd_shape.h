// 종이 면 펴기 계산 (웹 엔진의 stageRow·refineFrame·surfaceStiffness·fitPoly·polyField·fitSurface·localField·flatSlant 등을 1:1 로 옮김)
#pragma once
#include "bd_detect.h"
#include <array>
#include <functional>
#include "bd_js.h"
namespace bd {
typedef std::array<double, 9> M3;
typedef std::vector<float> VF;
struct RowK { bool has = false; double n = 0, med = 0, max = 0; };
struct Row { RowK h, v, t; };                                                  // JS stageRow 의 { h, v, t }
bool wobble(const std::vector<Curve>& curves, VD& out);                        // JS wobble (null → false)
Row stageRow(const Det& d);
inline double worstOf(const Row& r) { return jsMax(jsMax(r.h.has ? r.h.max : 0, r.v.has ? r.v.max : 0), !r.h.has && r.t.has ? r.t.max : 0); }   // runScan 의 worst
std::vector<Curve> longLines(const Det& d, int W);
std::vector<Curve> finishText(const std::vector<Curve>& tl);
double percentile256(const VD& arr, double q);
M3 inv3(const M3& m); M3 mul3(const M3& A, const M3& B);
bool metricAspect(const double corners[4][2], double PW, double PH, double f35, double& out);   // null → false (f35 없음 = NaN)
bool refineFrame(const Det& d, int W, int H, M3& out);
VD cholSolve(VD& A, const VD& b, int N);
struct PolyM { double coef[6]; bool horizontal; double xmin, xmax, ymin, ymax; };
bool fitPoly(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, double px, PolyM& out);
VF polyField(const PolyM& m, int W, int H);
struct SurfM { VD sol; int nx = 0, ny = 0; };
bool fitSurface(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, double px, VF* F, SurfM* model);   // model 을 주면 SURF_ONLYMODEL (면만), 아니면 F 에 옮김 양
struct Stiff { int mode = 2; bool card = false; double flat = 0, smooth = 0, free_ = 0; };          // mode: 0 flat, 1 smooth, 2 free
Stiff surfaceStiffness(const std::vector<Curve>& guides, double xh, int W, int H);
struct Slant { double a = 0, av = 0; };
bool flatSlant(const Det& d, int W, int H, Slant& out);
bool localField(const std::vector<Curve>& guides, bool horizontal, double xh, int W, int H, VF& out);
bool gutterStretch(const cv::Mat& rgb, double xh, VF& src);                                   // JS gutterStretch (null → false)
bool uprightShift(const cv::Mat& rgb, int W, int H, VF& D);                                    // JS uprightShift 의 D (없으면 false)
double orientAxis(const U8& ink, int W, int H);
struct Cues { int n = 0; bool full = false; double para = 0, punct = 0, score = 0; int lo = 0, hi = 0, gR = 0, gL = 0; };
struct CC { int n = 0; cv::Mat st; const int* S = nullptr; }; CC inkPieces(const U8& ink, int W, int H);
Cues orientCues(const Det& d, const U8& ink, int W, int H, const CC* cc0 = nullptr);
double glyphTilt(const U8& ink, int W, int H, bool lr = false, const CC* cc0 = nullptr);
struct Side { int deg = 0; bool side = false; double ax = 0; };
Side docSide(const cv::Mat& img, const std::function<int()>& nAf);
int docFlip(const cv::Mat& img, const Det& d);                                                  // 180 또는 0
}
