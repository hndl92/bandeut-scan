// 모델 뒤 다듬기 (카메라 엔진 camtest_engine.js 의 findNear · findIn 문서 길 · nearFit · refineQuad · sideSupport · labBlur · lightShare 를 1:1 로 옮김)
// 모델이 잡은 네모(씨앗) 둘레만 잘라 온 그림(640칸)에서: 전체 찾기(종이 찾기, 카메라 설정) · 근처 맞추기 · 씨앗 그대로 중 네 변이 가장 또렷한 것
#pragma once
#include <opencv2/core.hpp>
#include <array>
#include <string>
#include "bd_corner.h"
namespace bd {
double lightShare(const uint8_t* px, int SW, int SH, int ch, const Quad* q);   // JS lightShare(null, q, px) - px 길 (ch: 한 화소 바이트 수 3·4)
struct LabB { cv::Mat L7; int W = 0, H = 0; double s = 1; };
LabB labBlur(const cv::Mat& rgba, double L);                                     // JS labBlur 의 L7 쪽 (rgba: CV_8UC4)
std::array<double, 4> sideSupport(const uint8_t* L7, int W, int H, const Quad& q, int off, double thr, double shR = 0);   // shR: JS self.SH_R (그림자 경계 빼기, 기본 끔)
bool quadShapeOk(const Quad& q);
Quad refineQuad(const uint8_t* L7, int W, int H, const Quad& q, int R, int gap);
struct NearOut { bool ok = false, pic = false; Quad q; double sup[2] = {0, 0}; std::string src; double ls = 0, ms = 0; };
NearOut findNearDoc(const cv::Mat& rgba, const Quad& seedN);                    // JS findNear(data, w, h, "doc", {seed}) - 밝은 바탕 0.55 아래(그림)는 pic = true 로 돌려줌(웹이 함)
}
