// 그림·표지 찾기 (4단계 4a ②) - 웹 엔진의 picQuad · coverQuad · contourQuad · blobQuads · pickBest · stripShadow · agree2 · labEdges · openDisk · epOutside · picWalk 를 1:1 로 옮김
// 웹은 캔버스로 줄인 그림(긴 변 640 · 512 · 1280)을 쓰는데 그 줄이기는 브라우저 것이라 똑같이 만들 수 없음 → 알고리즘은 "줄인 그림"을 받아서 돌게 짜고
// (시험: 웹이 줄인 그림을 그대로 넣어 견줌). 앱에서는 bd_skdown 의 skDown 으로 줄임 - 브라우저의 줄이기를 그대로 흉내 낸 것(PC 크롬과 화소까지 같음).
#pragma once
#include <opencv2/core.hpp>
#include <functional>
#include <string>
#include <vector>
#include "bd_corner.h"
namespace bd {
struct LabB5 { cv::Mat lab, L7m, E; int W = 0, H = 0; double s = 1; const uint8_t* L7() const { return L7m.data; } };   // JS labBlur 전체(lab = 5x5 흐림, L7 = 7x7 흐림), E = 색 경계선(한 번만 만듦)
LabB5 labBlur5(const cv::Mat& rgba, double L);
struct CQ { Quad q; std::string kind; double fill = 0; };
std::vector<Quad> contourQuad(LabB5& LB);
std::vector<CQ> blobQuads(LabB5& LB);
struct Best { bool ok = false; Quad q; double sc = 0, mn = 0, av = 0, a = 0; std::string kind; bool outer = false; };
Best pickBest(const LabB5& LB, const std::vector<CQ>& cands);
bool stripShadow(const uint8_t* L7, int W, int H, const Quad& O, const Quad& I);
bool agree2(const Quad& q, const std::vector<CQ>& cands, int W, int H);
// 표지 찾기: rgb512 = 사진을 긴 변 512 로 줄인 것(RGB), rgb1280 = 긴 변 1280 으로 줄인 것, srcW x srcH = 사진(작업본) 크기. 못 찾으면 false.
extern double g_covK; extern int g_covRed;   // (시험용, 기본 1 · 0) 표지 찾기에 쓰는 줄인 그림의 크기 배율(640 · 512 · 1280 에 곱함) · 줄이는 방식(0 브라우저식 skDown, 1 INTER_AREA) - 크기 시험용, 앱은 안 건드림
typedef std::function<cv::Mat()> MatFn;   // 필요할 때만 만드는 줄인 그림(표지 찾기를 건너뛰면 512 · 1280 은 안 만듦)
bool coverQuad(const cv::Mat& rgb512, const MatFn& get1280, int srcW, int srcH, Quad& out);
inline bool coverQuad(const cv::Mat& rgb512, const cv::Mat& rgb1280, int srcW, int srcH, Quad& out) { return coverQuad(rgb512, [&]() { return rgb1280; }, srcW, srcH, out); }
// 그림 네모 찾기(JS picQuad): rgba640 = 긴 변 640 으로 줄인 것(RGBA). kind: "cover" · "contour" · "blob" · "cover0" · "none"
bool picQuad(const cv::Mat& rgba640, const MatFn& get512, const MatFn& get1280, int srcW, int srcH, Quad& out, std::string* kind = nullptr, int* skip = nullptr);
inline bool picQuad(const cv::Mat& rgba640, const cv::Mat& rgb512, const cv::Mat& rgb1280, int srcW, int srcH, Quad& out, std::string* kind = nullptr, int* skip = nullptr) { return picQuad(rgba640, [&]() { return rgb512; }, [&]() { return rgb1280; }, srcW, srcH, out, kind, skip); }
bool picQuadSrc(const cv::Mat& rgb, Quad& out, std::string* kind = nullptr);   // 앱용: 사진(작업본, RGB)에서 세 크기를 skDown 으로 만들어 picQuad
// 그림 모서리 다듬기(JS picWalk): rgb = 사진(작업본), Q0 → 나을 때만 새 네모. used: 바꿨는지
Quad picWalk(const cv::Mat& rgb, const Quad& Q0, bool* used = nullptr, std::string* why = nullptr);
}
