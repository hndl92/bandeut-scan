// 비교 시험 공용 (C++ 쪽): PNG → RGB, 결과 덩어리를 $BD_OUT/zz_n_<이름>.bin 으로 내놓음(웹 쪽 cmp(이름, 배열)이 받아서 견줌), "이름 값" 한 줄 출력.
// $BD_OUT/manifest.txt 에 "이름 종류(b 8비트·f 소수) 바이트수 해시" 를 덧붙임 - 빌드끼리(스칼라·NEON·x86) 견줄 때 씀
#pragma once
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
#include <cstdlib>
#include <string>
inline cv::Mat loadRGB(const char* p) { cv::Mat bgr = cv::imread(p, cv::IMREAD_COLOR), rgb; cv::cvtColor(bgr, rgb, cv::COLOR_BGR2RGB); return rgb; }
inline std::string bdOut() { const char* d = getenv("BD_OUT"); return d ? d : "."; }
inline void manifest(const std::string& line) { FILE* m = fopen((bdOut() + "/manifest.txt").c_str(), "a"); if (m) { fputs((line + "\n").c_str(), m); fclose(m); } }
inline void put(const std::string& name, const void* p, size_t bytes, bool isFloat = false) { FILE* o = fopen((bdOut() + "/zz_n_" + name + ".bin").c_str(), "wb"); fwrite(p, 1, bytes, o); fclose(o);
  const unsigned char* d = (const unsigned char*)p; uint32_t h = 2166136261u; for (size_t i = 0; i < bytes; i++) { h ^= d[i]; h *= 16777619u; } char b[96]; snprintf(b, 96, " %c %zu %x", isFloat ? 'f' : 'b', bytes, h); manifest(name + b); }
inline void val(const std::string& name, double v) { char b[64]; snprintf(b, 64, " %.17g", v); printf("%s%s\n", name.c_str(), b); manifest(name + " v" + b); }
