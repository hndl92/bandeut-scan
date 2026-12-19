// (v2.9.5) 사진의 색 프로필(ICC) → sRGB. 브라우저(웹 엔진)는 사진을 열 때 프로필 색(예: 삼성 폰의 Display P3)을 sRGB 로 바꿔서 쓰는데
// OpenCV imread 는 바꾸지 않음 → 같은 사진의 화소 값이 달랐음(밝은 바탕 0.72 대 0.65, 컬러본 색도 조금 다름). 여기서 같은 변환을 함.
#pragma once
#include <opencv2/core.hpp>
namespace bd {
// path: JPEG 파일(그 밖은 그대로 둠). rgb: CV_8UC3(RGB 순서) - 제자리에서 바꿈. 돌려주는 값: 0 = 프로필 없음/못 읽음/sRGB 와 같음(안 바꿈), 1 = 바꿈.
int iccToSrgb(const char* path, cv::Mat& rgb);
}
