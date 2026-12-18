// 비교 시험: 책 안쪽 글자 펴기(gutterStretch), 글자 기울기(uprightShift), 눕거나 거꾸로 선 쪽 가리기(orientAxis·docSide·docFlip·orientCues·glyphTilt)
#include "../eng/bd_shape.h"
#include "tu.h"
using namespace bd;
static void putD(const std::string& n, const VD& v) { put(n, v.data(), v.size() * 8, true); }
int main(int ac, char** av) {
  for (int a = 1; a < ac; a++) { cv::Mat rgb = loadRGB(av[a]), gray; const int W = rgb.cols, H = rgb.rows; Det d = detect(rgb); std::string A = std::to_string(a) + "_"; const double xh = d.xh;
    VF s; if (gutterStretch(rgb, xh, s)) put(A + "gut", s.data(), s.size() * 4, true); else putD(A + "gut", {-1});
    VF D; if (uprightShift(rgb, W, H, D)) put(A + "upr", D.data(), D.size() * 4, true); else putD(A + "upr", {-1});
    cv::cvtColor(rgb, gray, cv::COLOR_RGB2GRAY); U8 ink0 = inkMask(gray), ink = inkMask(gray, xh); Cues c = orientCues(d, ink, W, H);
    Side sd = docSide(rgb, [&]() { return (int)longLines(d, W).size(); });
    putD(A + "ori", {orientAxis(ink0, W, H), (double)c.n, c.full ? c.para : -9, c.full ? c.punct : -9, c.score, (double)c.lo, (double)c.hi, (double)c.gR, (double)c.gL, glyphTilt(ink, W, H), glyphTilt(ink, W, H, true), (double)sd.deg, (double)sd.side, (double)docFlip(rgb, d)}); }
}
