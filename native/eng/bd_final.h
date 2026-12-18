// 끝 단계 (runScan 의 'bgnorm'·'truecolor' 구간) - JS 함수 이름 그대로
#pragma once
#include <opencv2/core.hpp>
#include <vector>
namespace bd {
std::vector<float> background(const cv::Mat& ch, double xh);                                   // JS background(ch, xh): 8비트 한 채널 → 바탕 밝기(Float32Array)
void normDiv(std::vector<float>& o, const uchar* g, const std::vector<float>& bg, size_t n);    // JS normDiv
bool histPercentile(const std::vector<float>& vals, bool (*mask)(float), double q, double& out);   // JS histPercentile (null → false)
std::vector<float> blurF(const std::vector<float>& arr, int W, int H, double sigma);              // JS blurF
std::vector<float> blurWide(const std::vector<float>& arr, int W, int H, double sigma);           // JS blurWide
std::vector<float> inkTable(double black);                                                       // JS inkTable (TC_INK 시험 스위치는 뺌)
struct TcDebug { int w = 0, h = 0; std::vector<float> M, L[3]; cv::Mat q; }; extern TcDebug* tcDbg;   // 비교 시험용: 널이 아니면 trueColor 가 중간값을 여기 남김
std::vector<uchar> trueColor(const cv::Mat& cur, double xh, double black, double tcK = 1);       // JS trueColor: 편 그림(RGB 8비트) → 컬러본 RGBA. 실패하면 빈 벡터. tcK = 보정 세기(self.TC_K). GPU·CV_JSTC·TC_ONEPASS 시험 길은 옮기지 않음
// JS renderToneFull(res, 1) 의 흑백 길(nc 없음): ng·black·xh → 흑백 평면(0~1). 잡티·테두리 찌꺼기·둘레 테를 희게 - 컬러본(tru, RGBA)과 mask 가 있으면 같은 자리를 희게(JS white1)
std::vector<float> renderToneFull(int W, int H, const std::vector<float>& ng, double black, double xh, std::vector<uchar>* tru = nullptr, std::vector<uchar>* mask = nullptr);
std::vector<uchar> bw8From(const std::vector<float>& B);                                           // JS: bw8[i] = B[i] * 255 + 0.5 (Uint8Array)
// runScan 'onestep' (baseF 가 있을 때의 기본 길): 사진에서 원본 크기 쪽을 한 번에 잘라 냄. MX·MY = 작은 사본의 펴기 지도(없으면 자른 그대로 = 원근 한 번), h = HiA, paper = 바깥 색
cv::Mat oneStep(const cv::Mat& photo, int WF, int HF, const double h[9], double trim, const cv::Mat* MX, const cv::Mat* MY, double sx2, double sy2, const cv::Scalar& paper);
struct PhotoOut { std::vector<uchar> rgba, bw8; double paper = 0, sat = 0, neutral = 0, w = 0; };   // paper·sat·neutral·w = JS self.COVER_TONE (fit 일 때)
PhotoOut photoFinish(const cv::Mat& rgb, const char* how, double coverGain = 1.12);                   // JS photoFinish(rgb, how): how = "fit"(표지·그림) / "soft" / "none" / 그 밖("photo")
}
