// 표선·글줄 찾기 (JS detect 와 그 아래 함수들) - JS 이름 그대로
#pragma once
#include <opencv2/core.hpp>
#include <vector>
namespace bd {
typedef std::vector<uchar> U8;                 // JS Uint8Array (0/255 가면)
typedef std::vector<double> VD;                // JS 숫자 배열 / Float64Array
struct Curve { VD p, c, t, base; double th = 0, T = 0; bool hasBase = false, txt = false, hasT = false; int weak = 0, ext = 0; };   // weak: 0 없음, 1 true(표 칸 글줄), 2 "foot"(글자 발)          // JS { p, c, th, t, base, ext } (t 비어 있음 = 없음, th 0 = 없음)
struct Poly { double mx = 0, sx = 1; VD co; double operator()(double xx) const { const double t = (xx - mx) / sx; double v = 0, p = 1; for (size_t k = 0; k < co.size(); k++) { v += co[k] * p; p *= t; } return v; } };   // polyfit 이 돌려주는 함수
struct Cfg { bool THICK_ALONG = false; double TUNE_XHR = 3, TUNE_STRAIGHT = 0.25; };  extern thread_local Cfg cfg;        // 시험 스위치 가운데 값이 필요한 것
double median(const VD& a);
VD solveSmall(std::vector<VD>& A, VD& b, int n);
Poly polyfit(const VD& x, const VD& y, int deg, const VD* w = nullptr);
VD gauss1d(const VD& a, double sigma);
VD medianFilter(const VD& a, int size);
struct RFit { Poly f; double resid; }; RFit robustFit(const VD& p, const VD& y, int deg, double xh);
U8 inkMask(const cv::Mat& gray, double xh = 0, U8* weakA = nullptr, double weakT = 0.9);          // xh 0 = 모름(20 으로)
double textHeight(const U8& inkArr, int W, int H);
U8 mmBox(const U8& src, int W, int H, double kw, double kh, const char* ops);                   // "e" / "d" / "ed"(open) / "de"(close)
inline U8 openR(const U8& a, int W, int H, double kw, double kh) { return mmBox(a, W, H, kw, kh, "ed"); }
inline U8 closeR(const U8& a, int W, int H, double kw, double kh) { return mmBox(a, W, H, kw, kh, "de"); }
inline U8 dilateR(const U8& a, int W, int H, double kw, double kh) { return mmBox(a, W, H, kw, kh, "d"); }
std::vector<Curve> curvesFromMask(const U8& arr, int W, int H, bool horizontal, double minlen, double maxthick);
Curve smoothRule(const Curve& cv_, double xh);
bool straightish(const Curve& r, double xh);
bool edgeOfFill(const cv::Mat& rgb, int W, int H, const Curve& r, bool hor, double xh);
Curve traceRule(const U8& ink, int W, int H, const Curve& r, bool horizontal, double xh);
std::vector<Curve> dedupeRules(std::vector<Curve> rs, double xh);
std::vector<Curve> chainText(const std::vector<Curve>& pcs, const U8& vt, int W, int H, double xh);
struct SText { VD p, c; double resid = 0; }; SText smoothText(const Curve& cv_, double xh);
bool textBase(const Curve& cv_, const SText& s, double xh, VD& out);                                 // JS textBase (null → false)
void textLinesFromLetters(const std::vector<Curve>& pieces, const U8& txt, int W, int H, double xh, std::vector<Curve>& out);
std::vector<Curve> rowLines(const U8& blob, const U8& ink, const cv::Mat& rgb, int W, int H, double xh, const std::vector<Curve>& rulesH);
struct Det { double xh = 0; std::vector<Curve> rulesH, rulesV, tlines, rowlines; };
Det detect(const cv::Mat& rgb);                                                                   // JS detect(rgb): 표선(가로·세로)·글줄·표 칸 속 글줄
}
