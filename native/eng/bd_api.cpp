#include "bd_api.h"
#include "bd_scan.h"
#include "bd_js.h"
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <chrono>
#include <cstdio>
namespace bd {
using namespace cv;
static void jn(std::string& s, double v) { if (!std::isfinite(v)) { s += "null"; return; } char b[40]; snprintf(b, sizeof b, "%.17g", v); s += b; }
static void ja(std::string& s, const VD& a) { s += '['; for (size_t i = 0; i < a.size(); i++) { if (i) s += ','; jn(s, a[i]); } s += ']'; }
static void jcurves(std::string& s, const char* name, const std::vector<Curve>& L) {
  s += '"'; s += name; s += "\":[";
  for (size_t i = 0; i < L.size(); i++) { const Curve& g = L[i]; if (i) s += ','; s += "{\"p\":"; ja(s, g.p); s += ",\"c\":"; ja(s, g.c);
    if (g.hasBase) { s += ",\"base\":"; ja(s, g.base); } if (g.txt) s += ",\"txt\":true"; if (g.hasT) { s += ",\"T\":"; jn(s, g.T); } if (g.weak) s += g.weak == 2 ? ",\"weak\":\"foot\"" : ",\"weak\":true"; s += '}'; }
  s += ']';
}
static bool dump(const std::string& path, const void* p, size_t n) { FILE* f = fopen(path.c_str(), "wb"); if (!f) return false; const size_t w = fwrite(p, 1, n, f); return fclose(f) == 0 && w == n; }
std::string scanFile(const char* inPath, const char* outDir, const double q[8], double sw, double sh, int rot, double longSide, int flags, double f35) {
  typedef std::chrono::steady_clock CK; auto ms = [](CK::time_point a, CK::time_point b) { return std::chrono::duration<double, std::milli>(b - a).count(); }; const auto t0 = CK::now();
  Mat bgr = imread(inPath, IMREAD_COLOR); if (bgr.empty()) return "decode";                       // (JPEG 의 방향 표시는 imread 가 브라우저처럼 반영)
  { const double f = jsMin(1, 4096.0 / std::max(bgr.cols, bgr.rows)); if (f < 1) { Mat s; resize(bgr, s, Size((int)jsRound(bgr.cols * f), (int)jsRound(bgr.rows * f)), 0, 0, INTER_AREA); bgr = s; } }   // JS fullCanvas: 긴 변 4096 까지
  Mat rgb; cvtColor(bgr, rgb, COLOR_BGR2RGB); bgr.release();
  const int r = ((rot % 360) + 360) % 360; if (r == 90) { Mat o; rotate(rgb, o, ROTATE_90_CLOCKWISE); rgb = o; } else if (r == 180) { Mat o; rotate(rgb, o, ROTATE_180); rgb = o; } else if (r == 270) { Mat o; rotate(rgb, o, ROTATE_90_COUNTERCLOCKWISE); rgb = o; }
  if (!(sw > 0 && sh > 0) || std::fabs((double)rgb.cols * sh - (double)rgb.rows * sw) / ((double)rgb.rows * sw) > 0.01) return "aspect";   // 작업본과 모양이 다름(다른 그림이거나 방향 표시를 다르게 읽음)
  const double k = rgb.cols / sw; double cs[4][2]; for (int i = 0; i < 4; i++) { cs[i][0] = q[2 * i] * k; cs[i][1] = q[2 * i + 1] * k; }
  const auto t1 = CK::now(); ScanOpts o; o.noOrient = flags & 1; o.picTone = (flags & 2) != 0; o.f35 = f35 > 0 ? f35 : NAN;
  ScanOut R = runScan(rgb, cs, longSide, o); const auto t2 = CK::now();
  if (R.status == 1) return "3d"; if (R.status == 2) return "flat"; if (R.status != 0 || R.tru.empty() || R.W <= 0 || R.H <= 0) return "empty";
  const std::string d = std::string(outDir) + "/"; const size_t N = (size_t)R.W * R.H;
  if (R.tru.size() != N * 4 || !dump(d + "tru.bin", R.tru.data(), R.tru.size())) return "write";
  if (R.photo) { if (R.bw8.size() != N || !dump(d + "bw8.bin", R.bw8.data(), N)) return "write"; }
  else { if (R.ng.size() != N || !dump(d + "ng.bin", R.ng.data(), N * 4)) return "write"; }
  const auto t3 = CK::now(); std::string s = "{\"W\":"; jn(s, R.W); s += ",\"H\":"; jn(s, R.H); s += ",\"orient\":"; jn(s, R.orient); s += ",\"black\":"; jn(s, R.black); s += ",\"xh\":"; jn(s, R.xh); s += ",\"photo\":"; s += R.photo ? "true" : "false";
  s += ",\"w0\":"; jn(s, R.w0rel); s += ",\"stiff\":"; jn(s, R.stiffMode); s += ",\"kept\":"; s += R.flatKept ? "true" : "false"; s += ",\"pw\":"; jn(s, rgb.cols); s += ",\"ph\":"; jn(s, rgb.rows);
  s += ",\"ms\":{\"open\":"; jn(s, jsRound(ms(t0, t1))); s += ",\"scan\":"; jn(s, jsRound(ms(t1, t2))); s += ",\"write\":"; jn(s, jsRound(ms(t2, t3))); s += "},\"rs\":{"; for (size_t i = 0; i < R.tms.size(); i++) { if (i) s += ','; s += '"'; s += R.tms[i].first; s += "\":"; jn(s, jsRound(R.tms[i].second * 10) / 10); } s += "},\"rows\":[";
  for (size_t i = 0; i < R.rows.size(); i++) { if (i) s += ','; s += '{'; const RowK* K[3] = {&R.rows[i].h, &R.rows[i].v, &R.rows[i].t}; const char* nm[3] = {"h", "v", "t"}; bool any = false;
    for (int e = 0; e < 3; e++) { if (R.photo && !K[e]->has) continue; if (any) s += ','; any = true; s += '"'; s += nm[e]; s += "\":"; if (!K[e]->has) { s += "null"; continue; } s += "{\"n\":"; jn(s, K[e]->n); s += ",\"med\":"; jn(s, K[e]->med); s += ",\"max\":"; jn(s, K[e]->max); s += '}'; } s += '}'; }
  s += "],\"guides\":{\"xh\":"; jn(s, R.photo ? 0 : R.guides.xh); s += ','; jcurves(s, "rulesH", R.guides.rulesH); s += ','; jcurves(s, "rulesV", R.guides.rulesV); s += ','; jcurves(s, "tlines", R.guides.tlines); s += ','; jcurves(s, "rowlines", R.guides.rowlines); s += "}}";
  if (!dump(d + "info.json", s.data(), s.size())) return "write";
  return "ok";
}
}
