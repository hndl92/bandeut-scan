// 브라우저 캔버스의 "곱게 줄이기"(imageSmoothingQuality "high" 로 작게 그리기)를 흉내 냄 (4단계 4a ②)
// 재 보니(한 줄짜리 흰 선을 줄여 응답을 봄) Skia 의 세 겹 보간이었음: 반씩 줄인 사본들(2x2 평균, 홀수면 1-2-1) 가운데 두 단계를 골라 각각 두 줄 보간 → 둘을 섞음.
// 단계 = log2(줄이는 배율) - 0.5 (선명하게 하려고 반 단계 덜 줄인 쪽을 씀). 웹 엔진의 표지 찾기가 이렇게 줄인 그림에서 돌기 때문에, 앱 엔진도 같은 방식으로 줄여야 결과가 같아짐.
#pragma once
#include <opencv2/core.hpp>
#include <vector>
namespace bd {
struct SkPyr { std::vector<cv::Mat> lv; explicit SkPyr(const cv::Mat& src) { lv.push_back(src); } };   // 반씩 줄인 사본들 - 여러 크기로 줄일 때 한 번만 만들어 나눠 씀
cv::Mat skDown(SkPyr& P, int w, int h);             // P.lv[0]: CV_8UC3 또는 CV_8UC4, 돌려줌: 같은 채널 수, w x h (크기가 같으면 원본 그대로)
inline cv::Mat skDown(const cv::Mat& src, int w, int h) { SkPyr P(src); return skDown(P, w, h); }
}
