// 한 장 스캔 전체 (웹 엔진 runScan 을 1:1 로 옮김): 사진 + 네 모서리 → 편 그림(컬러본)·흑백용 평면·찾은 줄
#pragma once
#include "bd_shape.h"
#include "bd_final.h"
#include <string>
#include <utility>
namespace bd {
struct ScanOpts { bool flat = false, picTone = false, noOrient = false, noHyb = false; double f35 = NAN; };   // noHyb: 많이 휜 장도 이 길로 (시험용, JS self.NO_HYB)
struct ScanOut {
  int status = 0;                                  // 0 됨 · 1 많이 휜 장(3D 길로 가야 함 - 아직 웹 엔진 몫) · 2 그림(opts.flat) 길 - 아직 웹 엔진 몫
  int W = 0, H = 0, orient = 0, stiffMode = -1; bool photo = false, flatKept = false, picFlat = false; double picSag = 0; double black = 0, xh = 20, w0rel = 0;
  VF ng; std::vector<uchar> tru, bw8; std::vector<Row> rows; Det guides;
  std::vector<std::pair<std::string, double>> tms;   // 단계별 걸린 시간(ms) - 웹 엔진 RS_T 와 같은 자리·같은 이름 (warp·paper·orient·detect0·stiff·surfstiff·passes·local·flatkeep·gutter·upright·onestep·bgnorm·truecolor)
};
ScanOut runScan(const cv::Mat& rgb, const double corners[4][2], double longSide, const ScanOpts& opts);
}
