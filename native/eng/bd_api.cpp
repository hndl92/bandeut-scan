#include "bd_api.h"
#include <cstdlib>
#include "bd_near.h"
#include "bd_cover.h"
#include "bd_book.h"
#include "bd_skdown.h"
#include "bd_spread.h"
#include "bd_icc.h"
#include "bd_scan.h"
#include "bd_corner.h"
#include "bd_util.h"
#include <map>
#include <mutex>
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
// 한 장의 사진은 모서리 찾기와 펴기에서 두 번 쓰이므로 푼 것을 잠깐 들고 있음 (열쇠 = 파일 자리 | 돌림). forgetPhoto 로 지움.
static std::mutex g_mu; static std::map<std::string, Mat> g_photo, g_mid;
static std::map<std::string, int> g_iccOf; std::atomic<bool> g_noIcc{false};   // 색 프로필을 바꿨는지(사진마다) · 끄기(견주기용, flags 32)
static int iccOf(const char* inPath) { std::lock_guard<std::mutex> lk(g_mu); auto it = g_iccOf.find(inPath); return it == g_iccOf.end() ? 0 : it->second; }   // g_mid: 작업본(긴 변 2600) - 종류 살피기 · 모델 조각 · 다듬기 · 미리보기가 같이 씀(v2.9.4: 원본에서 매번 줄이지 않게)
static Mat loadPhoto(const char* inPath, int rot, double* decMs = nullptr) {
  typedef std::chrono::steady_clock CKL; const auto tL = CKL::now(); if (decMs) *decMs = 0;
  const int r = ((rot % 360) + 360) % 360; const std::string key = std::string(inPath) + "|" + std::to_string(r);
  { std::lock_guard<std::mutex> lk(g_mu); auto it = g_photo.find(key); if (it != g_photo.end()) return it->second;
    for (int r2 = 0; r2 < 360; r2 += 90) { auto i2 = g_photo.find(std::string(inPath) + "|" + std::to_string(r2)); if (i2 == g_photo.end()) continue;   // (4단계 4c) 같은 사진을 다르게 돌린 것이 이미 있으면 다시 풀지 않고 그것을 돌려 씀(책이 누워 있어 돌릴 때) - 화소는 풀어서 돌린 것과 같음
      const int d = ((r - r2) % 360 + 360) % 360; Mat o; rotate(i2->second, o, d == 90 ? ROTATE_90_CLOCKWISE : d == 180 ? ROTATE_180 : ROTATE_90_COUNTERCLOCKWISE); if (g_photo.size() >= 6) { g_photo.clear(); g_mid.clear(); } g_photo[key] = o; return o; } }
  Mat bgr = imread(inPath, IMREAD_COLOR); if (bgr.empty()) return Mat();                          // (JPEG 의 방향 표시는 imread 가 브라우저처럼 반영)
  { const double f = jsMin(1, 4096.0 / std::max(bgr.cols, bgr.rows)); if (f < 1) { Mat s; resize(bgr, s, Size((int)jsRound(bgr.cols * f), (int)jsRound(bgr.rows * f)), 0, 0, INTER_AREA); bgr = s; } }   // JS fullCanvas: 긴 변 4096 까지
  Mat rgb; cvtColor(bgr, rgb, COLOR_BGR2RGB); bgr.release();
  const int icc = g_noIcc.load() ? 0 : iccToSrgb(inPath, rgb);   // (v2.9.5) 사진의 색 프로필(Display P3 등) → sRGB: 브라우저(웹 엔진)가 사진을 열 때 하는 변환과 같게
  { std::lock_guard<std::mutex> lk(g_mu); g_iccOf[std::string(inPath)] = icc; }
  if (r == 90) { Mat o; rotate(rgb, o, ROTATE_90_CLOCKWISE); rgb = o; } else if (r == 180) { Mat o; rotate(rgb, o, ROTATE_180); rgb = o; } else if (r == 270) { Mat o; rotate(rgb, o, ROTATE_90_COUNTERCLOCKWISE); rgb = o; }
  { std::lock_guard<std::mutex> lk(g_mu); if (g_photo.size() >= 6) { g_photo.clear(); g_mid.clear(); } g_photo[key] = rgb; }
  if (decMs) *decMs = std::chrono::duration<double, std::milli>(CKL::now() - tL).count();   // (혹시 안 지워진 것이 쌓이지 않게 6장까지만)
  return rgb;
}
void forgetPhoto(const char* inPath) { const std::string pre = std::string(inPath) + "|"; std::lock_guard<std::mutex> lk(g_mu); g_iccOf.erase(std::string(inPath)); for (auto* m : {&g_photo, &g_mid}) for (auto it = m->begin(); it != m->end();) { if (it->first.compare(0, pre.size(), pre) == 0) it = m->erase(it); else ++it; } }
// 작업본: 웹의 작업 사본과 같은 크기 규칙(긴 변 2600 까지, INTER_AREA). 한 장에 한 번만 만듦.
static Mat midPhoto(const char* inPath, int rot, const Mat& rgb, double* madeMs = nullptr) {
  typedef std::chrono::steady_clock CKM; const auto tM = CKM::now(); if (madeMs) *madeMs = 0; const int r = ((rot % 360) + 360) % 360; const std::string key = std::string(inPath) + "|" + std::to_string(r);
  { std::lock_guard<std::mutex> lk(g_mu); auto it = g_mid.find(key); if (it != g_mid.end()) return it->second; }
  const double s = jsMin(1, 2600.0 / std::max(rgb.cols, rgb.rows)); const int W = (int)jsRound(rgb.cols * s), H = (int)jsRound(rgb.rows * s);
  Mat sm; if (W == rgb.cols && H == rgb.rows) sm = rgb; else { const char* e = getenv("BD_MID");   // (4단계 4c) 작업본은 두 줄 보간으로 줄임 - 브라우저가 작업본을 만드는 그리기(캔버스 기본 품질)와 같은 방식. 넓이 평균(INTER_AREA, v2.9.4~v2.9.5)은 브라우저 것과 화소가 2배쯤 더 달라, 아슬아슬한 책 사진에서 종이 찾기가 갈렸음. 견주기용: BD_MID=area(예전) · low(Skia 의 소수 셈) · pc(PC 크롬이 색 프로필 없는 사진을 줄이는 방식 그대로 - 웹 엔진과 끝까지 똑같이 견줄 때)
    if (e && e[0] == 'a') resize(rgb, sm, Size(W, H), 0, 0, INTER_AREA); else if (e && e[0] == 'p') sm = skLow4(rgb, W, H); else if (e && e[0] == 'l' && e[1] == 'o') sm = skDown(rgb, W, H, true); else resize(rgb, sm, Size(W, H), 0, 0, INTER_LINEAR); } if (!sm.isContinuous()) sm = sm.clone();
  { std::lock_guard<std::mutex> lk(g_mu); g_mid[key] = sm; }
  if (madeMs) *madeMs = std::chrono::duration<double, std::milli>(CKM::now() - tM).count(); return sm;
}
static bool sameShape(const Mat& rgb, double sw, double sh) { return sw > 0 && sh > 0 && std::fabs((double)rgb.cols * sh - (double)rgb.rows * sw) / ((double)rgb.rows * sw) <= 0.01; }   // 작업본과 모양이 같은가(다른 그림이거나 방향 표시를 다르게 읽으면 아님)
std::string cornersFile(const char* inPath, double sw, double sh, int rot) {
  typedef std::chrono::steady_clock CK; const auto t0 = CK::now(); Mat rgb = loadPhoto(inPath, rot); if (rgb.empty()) return "decode"; if (!sameShape(rgb, sw, sh)) return "aspect";
  const int W = (int)jsRound(sw), H = (int)jsRound(sh); Mat sm; if (rgb.cols == W && rgb.rows == H) sm = rgb; else { const Mat mid = midPhoto(inPath, rot, rgb); if (mid.cols == W && mid.rows == H) sm = mid; else resize(rgb, sm, Size(W, H), 0, 0, W < rgb.cols ? INTER_AREA : INTER_LINEAR); }
  Paper P = autoCornersDoc(sm); Quad q = P.corners; if (!P.found) q = Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}};
  std::string s = "ok"; char b[40]; for (auto& p : q) { snprintf(b, sizeof b, " %.17g", clampd(p[0], 0, W - 1)); s += b; snprintf(b, sizeof b, " %.17g", clampd(p[1], 0, H - 1)); s += b; }
  s += !P.found || P.uncertain ? " 1" : " 0"; s += P.found ? " 1" : " 0"; snprintf(b, sizeof b, " %.0f", std::chrono::duration<double, std::milli>(CK::now() - t0).count()); s += b; return s;
}
std::string scanFile(const char* inPath, const char* outDir, const double q[8], double sw, double sh, int rot, double longSide, int flags, double f35) {
  typedef std::chrono::steady_clock CK; auto ms = [](CK::time_point a, CK::time_point b) { return std::chrono::duration<double, std::milli>(b - a).count(); }; const auto t0 = CK::now();
  Mat rgb = loadPhoto(inPath, rot); if (rgb.empty()) return "decode";
  if (!sameShape(rgb, sw, sh)) return "aspect";
  const double k = rgb.cols / sw; double cs[4][2]; for (int i = 0; i < 4; i++) { cs[i][0] = q[2 * i] * k; cs[i][1] = q[2 * i + 1] * k; }
  g_par.store(!(flags & 8)); g_fuse.store(!(flags & 16)); g_noIcc.store((flags & 32) != 0);   /* (v2.9.3) flags 8 = 한 코어로(견주기용) */
  const auto t1 = CK::now(); ScanOpts o; o.noOrient = flags & 1; o.picTone = (flags & 2) != 0; o.flat = (flags & 64) != 0; o.hybWeb = (flags & 128) != 0;   /* (4단계 4b) flags 128 = 많이 휜 장을 전처럼 웹에 넘김(견주기용) */   /* (4단계) flags 64 = 그림(표지) */ o.f35 = f35 > 0 ? f35 : NAN;
  ScanOut R = runScan(rgb, cs, longSide, o); const auto t2 = CK::now();
  if (R.status == 1) return "3d"; if (R.status == 2) return "flat"; if (R.status != 0 || R.tru.empty() || R.W <= 0 || R.H <= 0) return "empty";
  const std::string d = std::string(outDir) + "/"; const size_t N = (size_t)R.W * R.H; const bool fin = (flags & 4) && !R.photo; double tTone = 0;
  WipeLog WL; if ((flags & 256) && !R.photo && R.tru.size() == N * 4) WL = wipeEdge(R.tru.data(), R.ng.size() == N ? R.ng.data() : nullptr, R.W, R.H, false);   // (4c) flags 256 = 책의 글 없는 쪽: 가장자리에 닿은 손가락 · 그림자 지우기(웹 wipeEdge)
  if (fin) { const auto ta = CK::now(); if (R.ng.size() != N) return "empty"; R.bw8 = bw8From(renderToneFull(R.W, R.H, R.ng, R.black, R.xh, &R.tru, nullptr)); tTone = ms(ta, CK::now()); }   // JS: renderToneFull(r, 1).bw → bw8 (컬러본의 잡티·테두리도 희게)
  if (R.tru.size() != N * 4 || !dump(d + "tru.bin", R.tru.data(), R.tru.size())) return "write";
  if (R.photo || fin) { if (R.bw8.size() != N || !dump(d + "bw8.bin", R.bw8.data(), N)) return "write"; }
  else { if (R.ng.size() != N || !dump(d + "ng.bin", R.ng.data(), N * 4)) return "write"; }
  const auto t3 = CK::now(); std::string s = "{\"thr\":"; jn(s, cv::getNumThreads()); s += ",\"par\":"; s += g_par.load() ? "true" : "false"; s += ",\"fuse\":"; s += g_fuse.load() ? "true" : "false"; s += ",\"icc\":"; jn(s, iccOf(inPath)); s += ",\"W\":"; jn(s, R.W); s += ",\"H\":"; jn(s, R.H); s += ",\"orient\":"; jn(s, R.orient); s += ",\"black\":"; jn(s, R.black); s += ",\"xh\":"; jn(s, R.xh); s += ",\"photo\":"; s += R.photo ? "true" : "false"; s += ",\"fin\":"; s += fin ? "true" : "false";
  if (WL.ran) { s += ",\"wipe\":{\"pct\":"; jn(s, WL.pct); s += ",\"cells\":"; jn(s, WL.cells); if (WL.skip) s += ",\"skip\":\"too big\""; s += "}"; }
  s += ",\"w0\":"; jn(s, R.w0rel); s += ",\"stiff\":"; jn(s, R.stiffMode); s += ",\"kept\":"; s += R.flatKept ? "true" : "false"; s += ",\"pw\":"; jn(s, rgb.cols); s += ",\"ph\":"; jn(s, rgb.rows);
  if (R.hyb) {   // (4단계 4b) 3D 종이 면 길로 편 장: 단계 시간(웹 HYB_T3 와 같은 이름) · 면 맞춤 반복 수 · [수정] 화면의 면 그물(받은 작업본 sw 화소 기준, 소수 한 자리)
    s += ",\"engine\":\"3d\",\"hyb\":{"; for (size_t i = 0; i < R.hybT.size(); i++) { if (i) s += ','; s += '"'; s += R.hybT[i].first; s += "\":"; jn(s, jsRound(R.hybT[i].second)); } s += "},\"hits\":["; jn(s, R.hybIts[0]); s += ','; jn(s, R.hybIts[1]); s += ']';
    if (R.hasNet) { const double kn = sw / rgb.cols / R.netK; s += ",\"net\":{\"L\":["; for (size_t i = 0; i < R.net.size(); i++) { if (i) s += ','; s += '['; for (size_t j = 0; j < R.net[i].size(); j++) { if (j) s += ','; s += '['; jn(s, jsToFixed(R.net[i][j][0] * kn, 1)); s += ','; jn(s, jsToFixed(R.net[i][j][1] * kn, 1)); s += ']'; } s += ']'; }
      s += "],\"M\":["; for (size_t i = 0; i < R.netMj.size(); i++) { if (i) s += ','; s += R.netMj[i] ? "true" : "false"; } s += "]}"; } }
  s += ",\"ms\":{\"open\":"; jn(s, jsRound(ms(t0, t1))); s += ",\"scan\":"; jn(s, jsRound(ms(t1, t2))); s += ",\"tone\":"; jn(s, jsRound(tTone)); s += ",\"write\":"; jn(s, jsRound(ms(t2, t3) - tTone)); s += "},\"rs\":{"; for (size_t i = 0; i < R.tms.size(); i++) { if (i) s += ','; s += '"'; s += R.tms[i].first; s += "\":"; jn(s, jsRound(R.tms[i].second * 10) / 10); } s += "},\"rows\":[";
  for (size_t i = 0; i < R.rows.size(); i++) { if (i) s += ','; s += '{'; const RowK* K[3] = {&R.rows[i].h, &R.rows[i].v, &R.rows[i].t}; const char* nm[3] = {"h", "v", "t"}; bool any = false;
    for (int e = 0; e < 3; e++) { if (R.photo && !K[e]->has) continue; if (any) s += ','; any = true; s += '"'; s += nm[e]; s += "\":"; if (!K[e]->has) { s += "null"; continue; } s += "{\"n\":"; jn(s, K[e]->n); s += ",\"med\":"; jn(s, K[e]->med); s += ",\"max\":"; jn(s, K[e]->max); s += '}'; } s += '}'; }
  s += "],\"guides\":{\"xh\":"; jn(s, R.photo ? 0 : R.guides.xh); s += ','; jcurves(s, "rulesH", R.guides.rulesH); s += ','; jcurves(s, "rulesV", R.guides.rulesV); s += ','; jcurves(s, "tlines", R.guides.tlines); s += ','; jcurves(s, "rowlines", R.guides.rowlines); s += "}}";
  if (!dump(d + "info.json", s.data(), s.size())) return "write";
  return "ok";
}

// (v2.9.1) 모델 길 · 종류 살피기를 같은 사진으로 (사진은 한 번만 풀고 펴기까지 씀)
// "kind": 작업본(긴 변 2600) 가운데의 밝은 바탕 몫 → "ok c0 W H ms"
// "crop": a = [x0 y0 x1 y1 L] (사진 0~1) → crop.bin (RGBA, 웹의 cut(B, L) 과 같은 크기: 가로 1600 으로 연 그림 기준) → "ok w h ms"
// "near": a = [x0 y0 x1 y1, 씨앗 8개(잘린 그림 0~1)] → 640 으로 잘라 findNear(문서) → "ok q8 sup0 sup1 src ls ms" 또는 "pic ls ms"(그림 쪽: 웹이 함)
static Mat cropOf(const Mat& rgb, const double* B, double L) {
  const double bw = 1600, bh = jsRound(1600.0 * rgb.rows / rgb.cols), sw = (B[2] - B[0]) * bw, sh = (B[3] - B[1]) * bh, k = jsMin(1, L / jsMax(sw, sh));
  const int w = (int)jsMax(16, jsRound(sw * k)), h = (int)jsMax(16, jsRound(sh * k));
  const int x0 = std::max(0, (int)std::floor(B[0] * rgb.cols)), y0 = std::max(0, (int)std::floor(B[1] * rgb.rows)), x1 = std::min(rgb.cols, std::max(x0 + 1, (int)std::ceil(B[2] * rgb.cols))), y1 = std::min(rgb.rows, std::max(y0 + 1, (int)std::ceil(B[3] * rgb.rows)));
  Mat roi = rgb(Rect(x0, y0, x1 - x0, y1 - y0)), sm; resize(roi, sm, Size(w, h), 0, 0, w < roi.cols ? INTER_AREA : INTER_LINEAR); Mat o; cvtColor(sm, o, COLOR_RGB2RGBA); return o;
}
// (4c) 책 글 상자 흐름의 결과를 화면이 쓰는 모양(JSON)으로: 글 상자 찾기를 부른 차례(pages) · 테두리 다시 잡기(out) · 방향 판정(up180) · 쓴 가운데 줄(g) · 끝난 뒤 모서리(cor) · 완성된 글 상자(fin)
static void bkQ(std::string& js, const P2* q, int n) { js += "["; for (int i = 0; i < n; i++) { if (i) js += ','; js += "["; jn(js, q[i][0]); js += ","; jn(js, q[i][1]); js += "]"; } js += "]"; }
static void bkFlowJson(std::string& js, const BkFlow& S) {
  auto esc = [](const std::string& t) { std::string o; for (char c : t) { if (c == '"' || c == '\\') o += '\\'; o += c; } return o; };
  js += "\"pages\":["; for (size_t i = 0; i < S.pages.size(); i++) { const BkPage& p = S.pages[i]; if (i) js += ','; js += "{\"q\":"; bkQ(js, p.q.data(), 4); js += ",\"hint\":"; if (p.h.has) { js += "{\"xh\":"; jn(js, p.h.xh); js += ",\"sp\":"; jn(js, p.h.sp); js += "}"; } else js += "null"; js += ",\"f\":" + p.f.json + "}"; } js += "]";
  js += ",\"oq\":"; bkQ(js, S.oq.data(), 4); js += ",\"out\":"; if (!S.hasOut) js += "null"; else { js += "{\"q2\":"; if (S.outOk) bkQ(js, S.q2.data(), 4); else js += "null"; js += ",\"moved\":"; js += S.moved ? "true" : "false"; js += ",\"keep\":["; for (size_t i = 0; i < S.keep.size(); i++) { if (i) js += ','; js += S.keep[i] ? "1" : "0"; } js += "]}"; }
  js += ",\"up180\":{\"n\":"; jn(js, S.upN); js += ",\"zm\":"; jn(js, S.upN ? S.upZm : NAN); js += ",\"deg\":"; jn(js, S.upDeg); js += "},\"g\":"; if (S.hasG) bkQ(js, S.g, 2); else js += "null"; js += ",\"cor\":"; bkQ(js, S.corners.data(), 4); js += ",\"fin\":[";
  for (size_t i = 0; i < S.fin.size(); i++) { const BkFinal& b = S.fin[i]; if (i) js += ','; js += "{\"fi\":"; jn(js, b.fi); js += ",\"page\":"; bkQ(js, b.page.data(), 4); js += ",\"kind\":\"" + b.kind + "\",\"q\":"; bkQ(js, b.q.data(), 4); js += ",\"pno\":"; jn(js, b.pno); js += ",\"bow\":"; jn(js, b.bow); js += ",\"keep\":"; jn(js, b.keep);
    if (b.why.size()) js += ",\"why\":\"" + esc(b.why) + "\""; if (b.why2.size()) js += ",\"why2\":\"" + esc(b.why2) + "\""; if (b.clamp.size()) js += ",\"clamp\":\"" + esc(b.clamp) + "\""; if (b.extT || b.extB) { js += ",\"ext\":{"; if (b.extT) js += "\"t\":1"; if (b.extT && b.extB) js += ','; if (b.extB) js += "\"b\":1"; js += "}"; } if (b.mir) js += ",\"mir\":1"; if (b.bare) js += ",\"bare\":true"; js += "}"; }
  js += "]";
}
std::string opFile(const char* op, const char* inPath, const char* outDir, const double* a, int na, int rot) {
  typedef std::chrono::steady_clock CK; const auto t0 = CK::now(); auto ms = [&]() { return std::to_string((int)jsRound(std::chrono::duration<double, std::milli>(CK::now() - t0).count())); };
  double decMs = 0, midMs = 0; Mat rgb0 = loadPhoto(inPath, rot, &decMs); if (rgb0.empty()) return "decode"; const std::string o = op;
  const Mat rgb = midPhoto(inPath, rot, rgb0, &midMs);   // (v2.9.4) 아래 일은 모두 작업본(긴 변 2600)에서 - 원본(1200만 화소)에서 매번 줄이던 것을 한 번으로. 웹은 가로 1600 그림에서 조각을 냈음
  if (o == "kind") {
    const int W = rgb.cols, H = rgb.rows; const double c0 = lightShare(rgb.data, W, H, 3, nullptr); char b[96], tb[64]; snprintf(b, sizeof b, "ok %.17g %d %d ", c0, W, H); snprintf(tb, sizeof tb, "%d %d ", (int)jsRound(decMs), (int)jsRound(midMs));
    if (na >= 1 && a[0] > 0) { const double B[4] = {0, 0, 1, 1}; Mat c = cropOf(rgb, B, a[0]); if (dump(std::string(outDir) + "/crop.bin", c.data, c.total() * 4)) return std::string(b) + std::to_string(c.cols) + " " + std::to_string(c.rows) + " " + tb + ms(); }   // (v2.9.3) 모델 첫 조각(사진 전체, 긴 변 a[0])도 같이 - 다리 한 번 덜
    return std::string(b) + tb + ms();   // "ok c0 W H [cw ch] 풀기ms 줄이기ms 모두ms"
  }
  if (o == "kindp") {   // (4단계 4a ②) 종류 살피기 전체를 앱 엔진에서: a = [기준(th), 모델 첫 조각 긴 변(0 = 안 만듦)]. 웹 일꾼의 "kind" 일과 같은 차례 -
    // 가운데가 밝은 종이 바탕(c0 ≥ th)이면 문서. 아니면 그림 네모 찾기(picQuad) → 찾은 네모 안(s1)도 종이 바탕이 아니면 그림(모서리는 테두리 따라가기로 다듬음). 못 찾으면 문서 모서리로 같은 판단.
    // 돌려줌: "okp c0 W H cw ch pic s1 how found unc x1 y1 x2 y2 x3 y3 x4 y4 kind walked 네모ms 다듬기ms 풀기ms 줄이기ms 모두ms" (s1 없음 = -1, how: paper · cover · doc)
    if (na < 1) return "args"; const int W = rgb.cols, H = rgb.rows; const double TH = a[0] > 0 ? a[0] : 0.55, c0 = lightShare(rgb.data, W, H, 3, nullptr);
    bool pic = false, found = false, unc = false, walked = false; double s1 = -1, qms = 0, wms = 0; std::string how = "paper", kind = "-"; Quad cq{}; auto now = []() { return CK::now(); }; auto since = [](CK::time_point t) { return std::chrono::duration<double, std::milli>(CK::now() - t).count(); };
    if (c0 < TH) { auto t1 = now(); bool hc = false; try { hc = picQuadSrc(rgb, cq, &kind); } catch (...) { hc = false; kind = "err"; } qms = since(t1);
      if (hc) { s1 = lightShare(rgb.data, W, H, 3, &cq); how = "cover"; if (s1 < TH) { pic = true; found = true; auto t2 = now(); try { cq = picWalk(rgb, cq, &walked); } catch (...) {} wms = since(t2); } }
      else { how = "doc"; Paper P = autoCornersDoc(rgb); Quad q = P.corners; if (!P.found) q = Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}}; for (auto& p : q) { p[0] = clampd(p[0], 0, W - 1); p[1] = clampd(p[1], 0, H - 1); }
        s1 = lightShare(rgb.data, W, H, 3, &q); cq = q; if (s1 < TH) { pic = true; found = P.found; unc = !P.found || P.uncertain; if (P.found) { auto t2 = now(); try { cq = picWalk(rgb, q, &walked); } catch (...) {} wms = since(t2); } } } }
    int cw = 0, ch = 0; if (!pic && na >= 2 && a[1] > 0) { const double B[4] = {0, 0, 1, 1}; Mat c = cropOf(rgb, B, a[1]); if (dump(std::string(outDir) + "/crop.bin", c.data, c.total() * 4)) { cw = c.cols; ch = c.rows; } }
    char b[640]; snprintf(b, sizeof b, "okp %.17g %d %d %d %d %d %.17g %s %d %d %.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g %s %d %d %d %d %d ", c0, W, H, cw, ch, pic ? 1 : 0, s1, how.c_str(), found ? 1 : 0, unc ? 1 : 0, cq[0][0], cq[0][1], cq[1][0], cq[1][1], cq[2][0], cq[2][1], cq[3][0], cq[3][1], kind.c_str(), walked ? 1 : 0, (int)jsRound(qms), (int)jsRound(wms), (int)jsRound(decMs), (int)jsRound(midMs));
    return std::string(b) + ms(); }
  if (o == "pcorn") {   // (4단계 4a ②) 그림(표지) 모서리: a = [일꾼 작업본 sw sh]. 웹 일꾼의 corners(…, cover) 와 같은 차례 - 그림 네모 찾기 → 테두리 따라가기. 못 찾으면 문서 모서리(종이 찾기 → 끝 다듬기) → 테두리 따라가기
    // 돌려줌: "ok x1 y1 x2 y2 x3 y3 x4 y4 unc found kind walked 모두ms" (sw x sh 화소 기준)
    if (na < 2) return "args"; if (!sameShape(rgb0, a[0], a[1])) return "aspect"; const int W = (int)jsRound(a[0]), H = (int)jsRound(a[1]); Mat sm; if (rgb.cols == W && rgb.rows == H) sm = rgb; else if (rgb0.cols == W && rgb0.rows == H) sm = rgb0; else resize(rgb0, sm, Size(W, H), 0, 0, W < rgb0.cols ? INTER_AREA : INTER_LINEAR);
    Quad q{}; std::string kind = "-"; bool walked = false, found = false, unc = false, hc = false; try { hc = picQuadSrc(sm, q, &kind); } catch (...) { hc = false; kind = "err"; }
    const bool noWalk = na >= 3 && a[2] > 0;   // a[2] = 1: 네모만(테두리 따라가기 없음) - 웹 화면의 [그림]으로 바꾼 문서 쪽 자동 찾기(autoCorners 의 picTone 이고 flat 아님)
    if (hc) { found = true; if (!noWalk) try { q = picWalk(sm, q, &walked); } catch (...) {} }
    else { Paper P = autoCornersDoc(sm); found = P.found; unc = !P.found || P.uncertain; if (P.found) { q = P.corners; if (!noWalk) try { q = picWalk(sm, orderQuad(q), &walked); } catch (...) {} } else q = Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}}; }
    std::string r = "ok"; char b[48]; for (auto& p : q) { snprintf(b, sizeof b, " %.17g", clampd(p[0], 0, W - 1)); r += b; snprintf(b, sizeof b, " %.17g", clampd(p[1], 0, H - 1)); r += b; }
    return r + (unc ? " 1" : " 0") + (found ? " 1 " : " 0 ") + kind + (walked ? " 1 " : " 0 ") + ms(); }
  if (o == "bpage") {   // (4단계 4c ①) 책의 한 쪽 펴기(웹 D3.page2d): a = [이름표, 작업본 sw, sh, 쪽 입력 묶음(parsePage2d)…]. 결과는 bp<이름표>.json(크기 · 글줄 · 기록) + _tru.bin(컬러본) + _bw8.bin(흑백 판)
    // 돌려줌: "ok W H 모두ms" / "nul <웹에 넘김 0·1> 모두ms"(웹 page2d 가 null 을 내는 경우와 같음 - 까닭은 json 의 log.why. 넘김 1 이면 웹 엔진이 다시 함)
    if (na < 20) return "args"; const int tag = (int)a[0]; if (!sameShape(rgb0, a[1], a[2])) return "aspect"; const int W = (int)jsRound(a[1]), H = (int)jsRound(a[2]); Mat sm; if (rgb.cols == W && rgb.rows == H) sm = rgb; else if (rgb0.cols == W && rgb0.rows == H) sm = rgb0; else resize(rgb0, sm, Size(W, H), 0, 0, W < rgb0.cols ? INTER_AREA : INTER_LINEAR);
    Quad quad; double lng = 0, f35 = 0; Page2dOpts po; if (!parsePage2d(a + 3, (size_t)na - 3, quad, lng, f35, po)) return "args";
    Mat full = rgb0; if (std::max(full.cols, full.rows) > 4096) { const double fr = 4096.0 / std::max(full.cols, full.rows); Mat t; resize(full, t, Size((int)jsRound(full.cols * fr), (int)jsRound(full.rows * fr)), 0, 0, INTER_AREA); full = t; }   // (웹: 원본을 긴 변 4096 까지만)
    const Mat& photoF = std::max(full.cols, full.rows) > std::max(sm.cols, sm.rows) * 1.05 ? full : sm;
    Page2dOut R = page2d(sm, photoF, quad, lng, f35 > 0 ? f35 : NAN, po); const std::string base = std::string(outDir) + "/bp" + std::to_string(tag);
    std::string js = "{\"ok\":"; js += R.ok ? "true" : "false"; js += ",\"hand\":"; js += R.hand ? "true" : "false"; js += ",\"log\":" + (R.logJson.empty() ? std::string("{}") : R.logJson);
    if (!R.ok) { js += "}"; if (!dump(base + ".json", js.data(), js.size())) return "write"; return std::string("nul ") + (R.hand ? "1 " : "0 ") + ms(); }
    const size_t N = (size_t)R.W * R.H; BlkBands bb; double tTone = 0;
    if (!R.photo) { bb = blkBands(R.ng, R.W, R.H, R.xh); const auto ta = CK::now(); R.bw8 = bw8From(renderToneFull(R.W, R.H, R.ng, R.black, R.xh, &R.tru, nullptr)); tTone = std::chrono::duration<double, std::milli>(CK::now() - ta).count(); }
    if (R.tru.size() != N * 4 || R.bw8.size() != N) return "empty"; if (!dump(base + "_tru.bin", R.tru.data(), N * 4) || !dump(base + "_bw8.bin", R.bw8.data(), N)) return "write";
    js += ",\"W\":"; jn(js, R.W); js += ",\"H\":"; jn(js, R.H); js += ",\"black\":"; jn(js, R.black); js += ",\"xh\":"; jn(js, R.xh); js += ",\"photo\":"; js += R.photo ? "true" : "false"; js += ",\"tone\":"; jn(js, jsRound(tTone)); js += ",\"pw\":"; jn(js, photoF.cols);
    js += ",\"frame\":{\"L\":"; jn(js, R.frame[0]); js += ",\"R\":"; jn(js, R.frame[1]); js += ",\"T\":"; jn(js, R.frame[2]); js += ",\"B\":"; jn(js, R.frame[3]); js += "},\"tlines\":[";
    for (size_t i = 0; i < R.tlines.size(); i++) { if (i) js += ','; js += "{\"p\":"; ja(js, R.tlines[i].p); js += ",\"c\":"; ja(js, R.tlines[i].c); js += ",\"th\":"; jn(js, R.tlines[i].th); js += "}"; }
    js += "],\"bands\":"; if (!bb.ok) js += "null"; else { js += "{\"bl\":"; jn(js, bb.bl); js += ",\"ft\":"; jn(js, bb.ft); js += ",\"ls\":"; if (bb.hasLs) jn(js, bb.ls); else js += "null"; js += ",\"cl\":"; if (bb.hasCl) jn(js, bb.cl); else js += "null"; js += "}"; }
    js += "}"; if (!dump(base + ".json", js.data(), js.size())) return "write";
    return "ok " + std::to_string(R.W) + " " + std::to_string(R.H) + " " + ms(); }
  if (o == "bauto") {   // (4단계 4c ②③) 책 사진의 자동 맞춤 한 묶음(웹 autoCorners 의 책 길 + sideNow + blocks2dNow 의 글 상자 찾기 + orientNow 의 글 없는 쪽 방향 보기): a = [이름표, 작업본 sw, sh, f35(없으면 0), 누웠는지 보기(0·1), 글 없는 쪽 방향 보기(0·1), 쪽 전체 고름(0·1)]
    // 종이 찾기 → 펼침면 → 모서리 끝 → 가운데 줄 → (누웠으면 90도 돌린 작업본에서 가운데 줄 다시) → 쪽 나누기 → 쪽마다 글 상자 찾기(+ 한 쪽만 글이면 짝 쪽을 느슨한 기준으로 다시) → (글 쪽이 없으면 글줄로 누웠는지 한 번 더, 누웠으면 돌려서 다시).
    // 결과는 ba<이름표>.json. 돌려줌: "ok 쪽수 글 쪽 수 돌림(0·1·2) 모서리ms 상자ms 모두ms"
    if (na < 4) return "args"; const int tag = (int)a[0]; if (!sameShape(rgb0, a[1], a[2])) return "aspect"; const int W = (int)jsRound(a[1]), H = (int)jsRound(a[2]); Mat sm; if (rgb.cols == W && rgb.rows == H) sm = rgb; else if (rgb0.cols == W && rgb0.rows == H) sm = rgb0; else resize(rgb0, sm, Size(W, H), 0, 0, W < rgb0.cols ? INTER_AREA : INTER_LINEAR);
    const double f35 = a[3] > 0 ? a[3] : NAN; const bool wantAx = na >= 5 && a[4] > 0, wantOr = na >= 6 && a[5] > 0, whole = na >= 7 && a[6] > 0; double tCor = 0, tAx = 0, tBlk = 0, tOr = 0; auto since = [](CK::time_point t) { return std::chrono::duration<double, std::milli>(CK::now() - t).count(); };
    auto t1 = CK::now(); BookCorners BC; try { BC = bookCorners(sm); } catch (...) { return "corners"; } tCor = since(t1);
    const Quad cor = BC.found ? BC.corners : Quad{P2{0, 0}, P2{W - 1.0, 0}, P2{W - 1.0, H - 1.0}, P2{0, H - 1.0}};   // (웹 cornersSet: 못 찾으면 사진 전체)
    Mat sm2; Quad cor2{}; P2 gut2[2]; bool hg2 = false; int W2 = 0, H2 = 0;
    Quad corNow = cor;   // 화면의 ST.corners 가 지금 가진 값(테두리 다시 잡기가 바꿈)
    auto turn = [&]() {   // 웹 turnFound(90): 시계 방향으로 90도 돌린 작업본 - 모서리는 옮겨 적고, 가운데 줄은 돌린 사진에서 다시 찾음
      const Mat r0b = loadPhoto(inPath, rot + 90); if (r0b.empty()) return false; const Mat rb = midPhoto(inPath, rot + 90, r0b); W2 = H; H2 = W; if (rb.cols == W2 && rb.rows == H2) sm2 = rb; else if (r0b.cols == W2 && r0b.rows == H2) sm2 = r0b; else resize(r0b, sm2, Size(W2, H2), 0, 0, W2 < r0b.cols ? INTER_AREA : INTER_LINEAR);
      Quad m; for (int i = 0; i < 4; i++) m[i] = {H - 1 - corNow[i][1], corNow[i][0]}; cor2 = orderQuad(m); try { hg2 = findGutter(sm2, orderQuad(cor2), gut2); } catch (...) { hg2 = false; } return true; };
    double axis = NAN; int turned = 0; BkFlow S0, S1; bool hasOr = false; OrientOut OR; int orSt = 0; Quad orOq{};   // turned: 0 안 돌림 · 1 누웠는지 보기로 돌림 · 2 글 없는 쪽 방향 보기로 돌림
    try {
      t1 = CK::now(); if (wantAx) { axis = textAxis(sm, orderQuad(cor)); if (axis < 0.8) { if (!turn()) return "decode"; turned = 1; } } tAx = since(t1);
      t1 = CK::now(); if (turned) S1 = blocksFlow(sm2, cor2, hg2, gut2, f35, whole); else S0 = blocksFlow(sm, cor, BC.found && BC.hasGutter, BC.gutter, f35, whole); tBlk = since(t1);
      const BkFlow& SL = turned ? S1 : S0; corNow = SL.corners;
      if (!SL.anyUp && wantOr) { t1 = CK::now(); orOq = orderQuad(corNow); OR = orient(turned ? sm2 : sm, orOq, true); hasOr = true; orSt = turned ? 1 : 0; tOr = since(t1);   // (웹 orientNow: 거꾸로 점수를 낸 글 쪽이 없을 때만)
        if (OR.deg == 90 && !turned) { t1 = CK::now(); if (!turn()) return "decode"; turned = 2; S1 = blocksFlow(sm2, cor2, hg2, gut2, f35, whole); tBlk += since(t1); } }
    } catch (...) { return "blocks"; }
    auto qj = bkQ;
    std::string js = "{\"found\":"; js += BC.found ? "true" : "false"; js += ",\"unc\":"; js += (!BC.found || BC.uncertain) ? "true" : "false"; js += ",\"W\":"; jn(js, W); js += ",\"H\":"; jn(js, H); js += ",\"corners\":"; qj(js, cor.data(), 4); js += ",\"gutter\":"; if (BC.found && BC.hasGutter) qj(js, BC.gutter, 2); else js += "null";
    js += ",\"axis\":"; jn(js, axis); js += ",\"turned\":"; jn(js, turned); js += ","; bkFlowJson(js, S0);
    js += ",\"t\":"; if (turned) { js += "{\"W\":"; jn(js, W2); js += ",\"H\":"; jn(js, H2); js += ",\"corners\":"; qj(js, cor2.data(), 4); js += ",\"gutter\":"; if (hg2) qj(js, gut2, 2); else js += "null"; js += ","; bkFlowJson(js, S1); js += "}"; } else js += "null";
    js += ",\"orient\":"; if (hasOr) { js += "{\"st\":"; jn(js, orSt); js += ",\"oq\":"; qj(js, orOq.data(), 4); js += ",\"deg\":"; jn(js, OR.deg); js += ",\"across\":"; jn(js, OR.across); js += ",\"down\":"; jn(js, OR.down); js += "}"; } else js += "null";
    js += ",\"ms\":{\"cor\":"; jn(js, jsRound(tCor)); js += ",\"ax\":"; jn(js, jsRound(tAx)); js += ",\"blk\":"; jn(js, jsRound(tBlk)); js += ",\"or\":"; jn(js, jsRound(tOr)); js += "}}";
    if (!dump(std::string(outDir) + "/ba" + std::to_string(tag) + ".json", js.data(), js.size())) return "write"; const BkFlow& SF = turned ? S1 : S0;
    return "ok " + std::to_string(SF.nPq) + " " + std::to_string(SF.nText) + " " + std::to_string(turned) + " " + std::to_string((int)jsRound(tCor)) + " " + std::to_string((int)jsRound(tBlk)) + " " + ms(); }
  if (o == "bblocks") {   // (4c) 주어진 모서리 · 가운데 줄로 책 글 상자 흐름만(수정 화면에서 테두리 · 가운데 줄을 옮긴 뒤, 글 상자가 없을 때): a = [이름표, sw, sh, f35, 쪽 전체(0·1), 테두리 다시 잡기(0·1), 가운데 줄 있음(0·1), 모서리 8, 가운데 줄 4] → bb<이름표>.json
    if (na < 19) return "args"; const int tag = (int)a[0]; if (!sameShape(rgb0, a[1], a[2])) return "aspect"; const int W = (int)jsRound(a[1]), H = (int)jsRound(a[2]); Mat sm; if (rgb.cols == W && rgb.rows == H) sm = rgb; else if (rgb0.cols == W && rgb0.rows == H) sm = rgb0; else resize(rgb0, sm, Size(W, H), 0, 0, W < rgb0.cols ? INTER_AREA : INTER_LINEAR);
    const double f35 = a[3] > 0 ? a[3] : NAN; Quad cor; for (int i = 0; i < 4; i++) cor[i] = {a[7 + 2 * i], a[8 + 2 * i]}; const P2 g[2] = {P2{a[15], a[16]}, P2{a[17], a[18]}}; const auto tB = CK::now(); BkFlow S;
    try { S = blocksFlow(sm, cor, a[6] > 0, g, f35, a[4] > 0, a[5] > 0); } catch (...) { return "blocks"; } const double tBlk = std::chrono::duration<double, std::milli>(CK::now() - tB).count();
    std::string js = "{\"W\":"; jn(js, W); js += ",\"H\":"; jn(js, H); js += ",\"ms\":{\"blk\":"; jn(js, jsRound(tBlk)); js += "},"; bkFlowJson(js, S); js += "}";
    if (!dump(std::string(outDir) + "/bb" + std::to_string(tag) + ".json", js.data(), js.size())) return "write"; return "ok " + std::to_string(S.nPq) + " " + std::to_string(S.nText) + " " + std::to_string((int)jsRound(tBlk)) + " " + ms(); }
  if (o == "crop") { if (na < 5) return "args"; Mat c = cropOf(rgb, a, a[4]); if (!dump(std::string(outDir) + "/crop.bin", c.data, c.total() * 4)) return "write";
    return "ok " + std::to_string(c.cols) + " " + std::to_string(c.rows) + " " + ms(); }
  if (o == "near") { if (na < 12) return "args"; Mat c = cropOf(rgb, a, 640); Quad sd; for (int i = 0; i < 4; i++) sd[i] = {a[4 + 2 * i], a[5 + 2 * i]};
    const NearOut r = findNearDoc(c, sd); char b[512];
    if (r.pic) { snprintf(b, sizeof b, "pic %.17g ", r.ls); return std::string(b) + ms(); }
    if (!r.ok) return "none";
    snprintf(b, sizeof b, "ok %.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g %.17g %s %.17g %d ", r.q[0][0], r.q[0][1], r.q[1][0], r.q[1][1], r.q[2][0], r.q[2][1], r.q[3][0], r.q[3][1], r.sup[0], r.sup[1], r.src.c_str(), r.ls, (int)jsRound(r.ms));
    return std::string(b) + ms(); }
  if (o == "pv") {   // (v2.9.2) 진행 중 미리보기: a = [작업본 sw sh, 네 모서리 8개(작업본 화소)] → 웹 preview 와 같은 크기(긴 변 900)로 바로 편 JPEG(pv.bin). 긴 변 1800 으로 줄인 사진에서
    if (na < 10) return "args"; if (!sameShape(rgb, a[0], a[1])) return "aspect";
    const double f0 = (double)rgb.cols / a[0]; Quad q; for (int i = 0; i < 4; i++) q[i] = {a[2 + 2 * i], a[3 + 2 * i]};
    auto dd = [](const P2& u, const P2& v) { return jsHypot(u[0] - v[0], u[1] - v[1]); };
    const double w0 = (dd(q[0], q[1]) + dd(q[3], q[2])) / 2, h0 = (dd(q[0], q[3]) + dd(q[1], q[2])) / 2, k = 900 / jsMax(w0, h0); const int W = (int)jsRound(w0 * k), H = (int)jsRound(h0 * k); if (W < 2 || H < 2) return "size";
    const Mat& sm = rgb;   // (v2.9.4) 작업본에서 바로(웹 preview 도 작업 사본에서 INTER_LINEAR)
    const double fx = f0 * sm.cols / rgb.cols, fy = f0 * sm.rows / rgb.rows; Point2f sp[4], dp[4] = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
    for (int i = 0; i < 4; i++) sp[i] = Point2f((float)(q[i][0] * fx), (float)(q[i][1] * fy));
    Mat out; warpPerspective(sm, out, getPerspectiveTransform(sp, dp), Size(W, H), INTER_LINEAR, BORDER_REPLICATE); Mat bgr; cvtColor(out, bgr, COLOR_RGB2BGR);
    std::vector<uchar> buf; if (!imencode(".jpg", bgr, buf, {IMWRITE_JPEG_QUALITY, 80})) return "enc"; if (!dump(std::string(outDir) + "/pv.bin", buf.data(), buf.size())) return "write";
    return "ok " + std::to_string(W) + " " + std::to_string(H) + " " + ms(); }
  return "op";
}
}
