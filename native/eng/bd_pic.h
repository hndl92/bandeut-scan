// 그림·표지 쪽 (웹 엔진의 picLab · epCands · epSmooth · epSides · epQuad2 · epBend · picFlatMap 을 1:1 로 옮김) - 4단계 4a ①
// 그림의 네 변이 휘었으면(처짐이 변 길이의 1 % 넘음) 테두리 곡선에 맞춘 면으로 펴는 지도(MX · MY)를 만듦. 아니면 없음(원근만).
#pragma once
#include <opencv2/core.hpp>
#include <string>
#include <vector>
#include "bd_corner.h"
namespace bd {
struct PicLab { std::vector<uint8_t> L; int W = 0, H = 0; double sc = 1; };            // 작은 Lab 사본(긴 변 1000)
void picLab(const cv::Mat& rgb, PicLab* lab, PicLab* labW);                                // labW: 더 흐린 사본(9x9) - 필요할 때만
struct EpCand { int k; double sv, px, py, w; };
std::vector<std::vector<EpCand>> epCands(const PicLab& lab, const Quad& corners);
struct EpPt { int k; double s, o, w; };
struct EpSide { bool ok = false; int whyCode = 0; /* 1 변이 안 보임 · 2 한쪽만 · 3 맞춤 실패 · 4 계단·물결 · 5 너무 큼 */ std::string why; double c[3] = {0, 0, 0}; double frac = 0, span = 0, sag = 0; bool hasInfo = false; };
bool epQuad2(const std::vector<std::array<double, 2>>& pts, double c[3]);
EpSide epSmooth(const std::vector<EpPt>& cands, double D, double Ls);
std::vector<EpSide> epSides(const PicLab& lab, const Quad& Q, int W0, int H0);
struct PicFlat { bool has = false; cv::Mat MX, MY; std::vector<EpSide> sides; bool apply = false; double sag = 0, fit = 0; std::string why; };
PicFlat picFlatMap(const cv::Mat& rgb, const Quad& Q, int W, int H, double f35);
}
