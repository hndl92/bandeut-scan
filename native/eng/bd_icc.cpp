// 사진의 색 프로필(ICC, RGB 행렬 + 곡선 꼴) → sRGB  (설명은 bd_icc.h)
#include "bd_icc.h"
#include "bd_util.h"
#include <cmath>
#include <cstdio>
#include <cstring>
#include <map>
#include <vector>
namespace bd {
typedef std::vector<unsigned char> Bytes;
static uint32_t be32(const unsigned char* p) { return ((uint32_t)p[0] << 24) | ((uint32_t)p[1] << 16) | ((uint32_t)p[2] << 8) | p[3]; }
static double s15(const unsigned char* p) { return (double)(int32_t)be32(p) / 65536.0; }

// JPEG 의 APP2 "ICC_PROFILE" 조각들을 차례대로 이어 붙임
static Bytes jpegIcc(const char* path) {
  Bytes out; FILE* f = fopen(path, "rb"); if (!f) return out; unsigned char h[4];
  if (fread(h, 1, 2, f) != 2 || h[0] != 0xFF || h[1] != 0xD8) { fclose(f); return out; }
  std::map<int, Bytes> parts; int total = 0;
  for (;;) {
    int c = fgetc(f); if (c != 0xFF) break; int m = fgetc(f); while (m == 0xFF) m = fgetc(f); if (m < 0) break;
    if (m == 0xD8 || m == 0x01 || (m >= 0xD0 && m <= 0xD7)) continue; if (m == 0xDA || m == 0xD9) break;
    if (fread(h, 1, 2, f) != 2) break; const int L = (h[0] << 8) | h[1]; if (L < 2) break; const int n = L - 2;
    if (m == 0xE2 && n > 14) { Bytes b(n); if (fread(b.data(), 1, n, f) != (size_t)n) break;
      if (!memcmp(b.data(), "ICC_PROFILE\0", 12)) { parts[b[12]] = Bytes(b.begin() + 14, b.end()); total = b[13]; } }
    else if (fseek(f, n, SEEK_CUR)) break;
  }
  fclose(f); if (!total || (int)parts.size() != total) return out;
  for (auto& kv : parts) out.insert(out.end(), kv.second.begin(), kv.second.end()); return out;
}

struct Curve { int kind = 0; double g = 1, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0; std::vector<double> tab; };   // kind 0 = 식(para), 1 = 표(curv)
static bool readCurve(const unsigned char* p, size_t n, Curve& C) {
  if (n < 12) return false;
  if (!memcmp(p, "para", 4)) { const int t = (p[8] << 8) | p[9]; static const int need[5] = {1, 3, 4, 5, 7}; if (t < 0 || t > 4 || n < 12 + 4 * (size_t)need[t]) return false; double v[7]; for (int i = 0; i < need[t]; i++) v[i] = s15(p + 12 + 4 * i);
    C.kind = 0; C.g = v[0]; C.a = 1; C.b = 0; C.c = 0; C.d = 0; C.e = 0; C.f = 0;
    if (t == 1) { C.a = v[1]; C.b = v[2]; C.d = C.a ? -C.b / C.a : 0; }                                    // X >= -b/a: (aX+b)^g, 아니면 0
    else if (t == 2) { C.a = v[1]; C.b = v[2]; C.e = v[3]; C.d = C.a ? -C.b / C.a : 0; C.f = v[3]; }       // (aX+b)^g + c, 아니면 c
    else if (t == 3) { C.a = v[1]; C.b = v[2]; C.c = v[3]; C.d = v[4]; }                                   // X >= d: (aX+b)^g, 아니면 cX
    else if (t == 4) { C.a = v[1]; C.b = v[2]; C.c = v[3]; C.d = v[4]; C.e = v[5]; C.f = v[6]; }           // X >= d: (aX+b)^g + e, 아니면 cX + f
    return true; }
  if (!memcmp(p, "curv", 4)) { const uint32_t k = be32(p + 8); C.kind = 0; C.a = 1; C.b = C.c = C.d = C.e = C.f = 0;
    if (k == 0) { C.g = 1; return true; } if (k == 1) { if (n < 14) return false; C.g = ((p[12] << 8) | p[13]) / 256.0; return true; }
    if (n < 12 + 2 * (size_t)k) return false; C.kind = 1; C.tab.resize(k); for (uint32_t i = 0; i < k; i++) C.tab[i] = ((p[12 + 2 * i] << 8) | p[13 + 2 * i]) / 65535.0; return true; }
  return false;
}
static double evalCurve(const Curve& C, double x) {
  if (C.kind == 1) { const double t = x * (C.tab.size() - 1); const size_t i = (size_t)std::floor(t); if (i + 1 >= C.tab.size()) return C.tab.back(); const double u = t - i; return C.tab[i] * (1 - u) + C.tab[i + 1] * u; }
  if (x >= C.d) { const double v = C.a * x + C.b; return (v > 0 ? std::pow(v, C.g) : 0) + C.e; } return C.c * x + C.f;
}
static bool inv3x3(const double m[9], double o[9]) {
  const double a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8], det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); if (std::fabs(det) < 1e-12) return false;
  o[0] = (e * i - f * h) / det; o[1] = (c * h - b * i) / det; o[2] = (b * f - c * e) / det; o[3] = (f * g - d * i) / det; o[4] = (a * i - c * g) / det; o[5] = (c * d - a * f) / det; o[6] = (d * h - e * g) / det; o[7] = (b * g - a * h) / det; o[8] = (a * e - b * d) / det; return true;
}

int iccToSrgb(const char* path, cv::Mat& rgb) {
  if (rgb.empty() || rgb.type() != CV_8UC3) return 0; const Bytes P = jpegIcc(path); if (P.size() < 132 || memcmp(P.data() + 16, "RGB ", 4) || memcmp(P.data() + 20, "XYZ ", 4)) return 0;
  const uint32_t nt = be32(P.data() + 128); if (nt > 200 || 132 + 12 * (size_t)nt > P.size()) return 0;
  double M[9]; Curve C[3]; int got = 0;
  for (uint32_t t = 0; t < nt; t++) { const unsigned char* e = P.data() + 132 + 12 * t; const uint32_t off = be32(e + 4), sz = be32(e + 8); if ((size_t)off + sz > P.size()) continue; const unsigned char* d = P.data() + off;
    static const char* XS[3] = {"rXYZ", "gXYZ", "bXYZ"}; static const char* TS[3] = {"rTRC", "gTRC", "bTRC"};
    for (int k = 0; k < 3; k++) {
      if (!memcmp(e, XS[k], 4) && sz >= 20 && !memcmp(d, "XYZ ", 4)) { for (int r = 0; r < 3; r++) M[3 * r + k] = s15(d + 8 + 4 * r); got |= 1 << k; }
      if (!memcmp(e, TS[k], 4) && readCurve(d, sz, C[k])) got |= 8 << k; } }
  if (got != 63) return 0;
  // sRGB(D50 으로 맞춘 값 - 브라우저가 쓰는 값과 같게) 의 원색 행렬과 그 역
  const double S[9] = {0.436065674, 0.385147095, 0.143066406, 0.222488403, 0.716873169, 0.060607910, 0.013916016, 0.097076416, 0.714096069}; double Si[9]; if (!inv3x3(S, Si)) return 0;
  double T[9]; for (int r = 0; r < 3; r++) for (int c = 0; c < 3; c++) T[3 * r + c] = Si[3 * r] * M[c] + Si[3 * r + 1] * M[3 + c] + Si[3 * r + 2] * M[6 + c];
  float dec[3][256]; double dmax = 0; for (int k = 0; k < 3; k++) for (int v = 0; v < 256; v++) { const double x = v / 255.0, y = evalCurve(C[k], x), s = x <= 0.04045 ? x / 12.92 : std::pow((x + 0.055) / 1.055, 2.4); dec[k][v] = (float)y; dmax = std::max(dmax, std::fabs(y - s)); }
  double off = 0; for (int i = 0; i < 9; i++) off = std::max(off, std::fabs(T[i] - (i % 4 == 0 ? 1.0 : 0.0)));
  if (off < 0.003 && dmax < 0.003) return 0;                                                               // sRGB 와 같은 프로필: 그대로
  static std::vector<unsigned char> enc; if (enc.empty()) { std::vector<unsigned char> e(65536); for (int i = 0; i < 65536; i++) { const double x = i / 65535.0, y = x <= 0.0031308 ? 12.92 * x : 1.055 * std::pow(x, 1 / 2.4) - 0.055; e[i] = (unsigned char)std::floor(std::min(1.0, std::max(0.0, y)) * 255 + 0.5); } enc.swap(e); }
  const float t0 = (float)T[0], t1 = (float)T[1], t2 = (float)T[2], t3 = (float)T[3], t4 = (float)T[4], t5 = (float)T[5], t6 = (float)T[6], t7 = (float)T[7], t8 = (float)T[8]; const unsigned char* E = enc.data();
  parRange(rgb.rows, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { unsigned char* p = rgb.ptr<unsigned char>(y); for (int x = 0; x < rgb.cols; x++, p += 3) {
    const float r = dec[0][p[0]], g = dec[1][p[1]], b = dec[2][p[2]]; float R = t0 * r + t1 * g + t2 * b, G = t3 * r + t4 * g + t5 * b, B = t6 * r + t7 * g + t8 * b;
    R = R < 0 ? 0 : R > 1 ? 1 : R; G = G < 0 ? 0 : G > 1 ? 1 : G; B = B < 0 ? 0 : B > 1 ? 1 : B;
    p[0] = E[(int)(R * 65535.f + 0.5f)]; p[1] = E[(int)(G * 65535.f + 0.5f)]; p[2] = E[(int)(B * 65535.f + 0.5f)]; } } });
  return 1;
}
}
