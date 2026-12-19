// 한 장 스캔 전체 (웹 엔진 runScan 을 1:1 로 옮김): 사진 + 네 모서리 → 편 그림(컬러본)·흑백용 평면·찾은 줄
#pragma once
#include "bd_shape.h"
#include "bd_final.h"
#include <string>
#include <utility>
namespace bd {
struct ScanOpts { bool flat = false, picTone = false, noOrient = false, noHyb = false, hybWeb = false; double f35 = NAN; };   // hybWeb: 많이 휜 장을 전처럼 웹 엔진에 넘김(status 1, 견주기용)   // noHyb: 많이 휜 장도 이 길로 (시험용, JS self.NO_HYB)
struct ScanOut {
  int status = 0;                                  // 0 됨 · 1 많이 휜 장을 웹 엔진에 넘김(opts.hybWeb 일 때만 - 보통은 여기서 3D 길로 폄)
  int W = 0, H = 0, orient = 0, stiffMode = -1; bool photo = false, flatKept = false, picFlat = false; double picSag = 0; double black = 0, xh = 20, w0rel = 0;
  VF ng; std::vector<uchar> tru, bw8; std::vector<Row> rows; Det guides;
  bool hyb = false, hasNet = false; double netK = 1; std::vector<std::vector<std::array<double, 2>>> net; std::vector<char> netMj; std::vector<std::pair<std::string, double>> hybT; int hybIts[2] = {0, 0};   // (4단계 4b) 3D 종이 면 길로 편 장: 면 그물(줄인 사진 좌표, netK = 그 사진 폭 / 받은 사진 폭) · 단계 시간(웹 HYB_T3 와 같은 이름)
  std::vector<std::pair<std::string, double>> tms;   // 단계별 걸린 시간(ms) - 웹 엔진 RS_T 와 같은 자리·같은 이름 (warp·paper·orient·detect0·stiff·surfstiff·passes·local·flatkeep·gutter·upright·onestep·bgnorm·truecolor)
};
ScanOut runScan(const cv::Mat& rgb, const double corners[4][2], double longSide, const ScanOpts& opts);
}
