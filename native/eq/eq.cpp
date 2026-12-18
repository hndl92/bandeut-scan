// (12-19) 결과 비교 틀 1의 C++ 쪽: ops.js 와 같은 연산·같은 이름. 출력: "이름 값" 한 줄씩
#include <opencv2/core.hpp>
#include <opencv2/imgproc.hpp>
#include <opencv2/imgcodecs.hpp>
#include <cstdio>
#include <string>
using namespace cv;
static std::string hashm(const Mat& m0) { Mat m = m0.isContinuous() ? m0 : m0.clone(); const uchar* d = m.data; size_t n = m.total() * m.elemSize(); uint32_t h = 2166136261u; for (size_t i = 0; i < n; i++) { h ^= d[i]; h *= 16777619u; }
  char b[64]; snprintf(b, 64, "%dx%dt%d:%x", m.cols, m.rows, m.type(), h); return b; }
static void rec(const char* k, const Mat& m) { printf("%s %s\n", k, hashm(m).c_str()); }
int main(int, char** av) {
  Mat bgr = imread(av[1], IMREAD_COLOR), rgba, rgb, gray, t, f; cvtColor(bgr, rgba, COLOR_BGR2RGBA); int W = rgba.cols, H = rgba.rows; Scalar Z;
  rec("rgba", rgba); cvtColor(rgba, rgb, COLOR_RGBA2RGB); rec("rgb", rgb); cvtColor(rgb, gray, COLOR_RGB2GRAY); rec("gray", gray);
  cvtColor(rgba, t, COLOR_RGBA2GRAY); rec("gray_rgba", t); cvtColor(rgb, t, COLOR_RGB2Lab); rec("lab", t); cvtColor(rgb, t, COLOR_RGB2HSV); rec("hsv", t);
  GaussianBlur(gray, t, Size(0, 0), 2.5, 2.5, BORDER_DEFAULT); rec("gauss_s2.5", t); GaussianBlur(rgb, t, Size(5, 5), 0, 0, BORDER_DEFAULT); rec("gauss_5x5_rgb", t);
  GaussianBlur(gray, t, Size(0, 0), 12, 12, BORDER_REPLICATE); rec("gauss_s12_rep", t);
  gray.convertTo(f, CV_32F, 1.0 / 255, 0); rec("gray_f32", f); GaussianBlur(f, t, Size(0, 0), 8, 8, BORDER_DEFAULT); rec("gauss_f32_s8", t);
  resize(rgb, t, Size(333, 444), 0, 0, INTER_AREA); rec("resize_area", t); resize(gray, t, Size(450, 600), 0, 0, INTER_AREA); rec("resize_area_half", t);
  resize(rgb, t, Size(450, 611), 0, 0, INTER_LINEAR); rec("resize_lin", t); resize(rgb, t, Size(1170, 1560), 0, 0, INTER_CUBIC); rec("resize_cub", t);
  resize(f, t, Size(301, 397), 0, 0, INTER_AREA); rec("resize_area_f32", t); resize(f, t, Size(1000, 1300), 0, 0, INTER_LINEAR); rec("resize_lin_f32", t);
  Mat q0 = (Mat_<Vec2f>(4, 1) << Vec2f(30, 40), Vec2f(W - 50, 25), Vec2f(W - 20, H - 60), Vec2f(45, H - 30)), q1 = (Mat_<Vec2f>(4, 1) << Vec2f(0, 0), Vec2f(800, 0), Vec2f(800, 1100), Vec2f(0, 1100)), M = getPerspectiveTransform(q0, q1); rec("persp_M", M);
  warpPerspective(rgb, t, M, Size(800, 1100), INTER_LINEAR, BORDER_REPLICATE, Z); rec("warp_lin", t); warpPerspective(rgb, t, M, Size(800, 1100), INTER_CUBIC, BORDER_REPLICATE, Z); rec("warp_cub", t);
  warpPerspective(gray, t, M, Size(800, 1100), INTER_LINEAR | WARP_INVERSE_MAP, BORDER_CONSTANT, Z); rec("warp_inv", t);
  Mat mx(H, W, CV_32FC1), my(H, W, CV_32FC1); float *X = (float*)mx.data, *Y = (float*)my.data;
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { X[y * W + x] = (float)(x + ((y % 97) - 48) * 0.05); Y[y * W + x] = (float)(y + ((x % 89) - 44) * 0.04); }
  rec("mapx", mx); remap(rgb, t, mx, my, INTER_LINEAR, BORDER_REPLICATE, Z); rec("remap_lin", t); remap(rgb, t, mx, my, INTER_CUBIC, BORDER_REPLICATE, Z); rec("remap_cub", t); remap(f, t, mx, my, INTER_LINEAR, BORDER_REPLICATE, Z); rec("remap_lin_f32", t);
  Mat kr = getStructuringElement(MORPH_RECT, Size(5, 5)), ke = getStructuringElement(MORPH_ELLIPSE, Size(7, 7)); rec("k_ellipse", ke);
  morphologyEx(gray, t, MORPH_CLOSE, kr); rec("morph_close", t); morphologyEx(gray, t, MORPH_OPEN, ke); rec("morph_open_ell", t); erode(gray, t, kr); rec("erode", t); dilate(gray, t, ke); rec("dilate", t);
  Sobel(gray, t, CV_32F, 1, 0, 3, 1, 0, BORDER_DEFAULT); rec("sobel_x", t); Sobel(f, t, CV_32F, 0, 1, 3, 1, 0, BORDER_DEFAULT); rec("sobel_y_f32", t);
  Canny(gray, t, 50, 150, 3, false); rec("canny", t); medianBlur(gray, t, 5); rec("median5", t); medianBlur(rgb, t, 3); rec("median3_rgb", t); blur(gray, t, Size(9, 9)); rec("blur9", t);
  double thr = threshold(gray, t, 0, 255, THRESH_BINARY + THRESH_OTSU); printf("otsu_thr %g\n", thr); rec("otsu", t); Mat bin = t.clone();
  adaptiveThreshold(gray, t, 255, ADAPTIVE_THRESH_MEAN_C, THRESH_BINARY_INV, 31, 8); rec("adapt", t);
  Mat kf = (Mat_<float>(3, 3) << 0, -1, 0, -1, 5, -1, 0, -1, 0); filter2D(gray, t, CV_8U, kf, Point(-1, -1), 0, BORDER_DEFAULT); rec("filter2d", t); filter2D(f, t, CV_32F, kf, Point(-1, -1), 0, BORDER_DEFAULT); rec("filter2d_f32", t);
  addWeighted(gray, 0.6, bin, 0.4, 3, t); rec("addw", t); divide(f, f, t, 0.37); rec("divide", t); compare(gray, bin, t, CMP_LT); rec("cmp", t);
  rotate(rgb, t, ROTATE_90_CLOCKWISE); rec("rot90", t); transpose(gray, t); rec("transpose", t);
  std::vector<Mat> cs; Mat hi; bitwise_not(bin, t); findContours(t, cs, hi, RETR_EXTERNAL, CHAIN_APPROX_NONE); double ar = 0; long np = 0; for (auto& c : cs) { ar += contourArea(c); np += c.rows; } printf("contours %zu/%ld/%.2f\n", cs.size(), np, ar);
  Mat lab, stats, cen; int ncc = connectedComponentsWithStats(t, lab, stats, cen, 8, CV_32S); printf("cc %d\n", ncc); rec("cc_labels", lab); rec("cc_stats", stats);
  Mat ed, ln; Canny(gray, ed, 50, 150, 3, false); HoughLinesP(ed, ln, 1, CV_PI / 180, 80, 60, 8); rec("houghP", ln); HoughLines(ed, ln, 1, CV_PI / 180, 160, 0, 0, 0, CV_PI); rec("hough", ln);
  return 0;
}
