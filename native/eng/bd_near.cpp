// 모델 뒤 다듬기 - camtest_engine.js 1:1 (설명은 bd_near.h)
#include "bd_near.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <algorithm>
#include <chrono>
#include <vector>
namespace bd {
using namespace cv;
static const double PI = 3.141592653589793;
static inline double jsSign(double v) { return v > 0 ? 1 : v < 0 ? -1 : v; }
static inline P2 cen(const Quad& q) { return {(((0 + q[0][0]) + q[1][0]) + q[2][0]) + q[3][0], (((0 + q[0][1]) + q[1][1]) + q[2][1]) + q[3][1]}; }

double lightShare(const uint8_t* S, int SW, int SH, int ch, const Quad* q) {
  Quad Q0 = q ? orderQuad(*q) : Quad{P2{0.3 * SW, 0.3 * SH}, P2{0.7 * SW, 0.3 * SH}, P2{0.7 * SW, 0.7 * SH}, P2{0.3 * SW, 0.7 * SH}};
  double mnx = 1e300, mny = 1e300, mxx = -1e300, mxy = -1e300; for (auto& p : Q0) { mnx = jsMin(mnx, p[0]); mny = jsMin(mny, p[1]); mxx = jsMax(mxx, p[0]); mxy = jsMax(mxy, p[1]); }
  const int x0 = (int)clampd(std::floor(mnx), 0, SW - 2), y0 = (int)clampd(std::floor(mny), 0, SH - 2);
  const int bw = (int)clampd(std::ceil(mxx) - x0, 2, SW - x0), bh = (int)clampd(std::ceil(mxy) - y0, 2, SH - y0);
  const double s = jsMin(1, 128.0 / std::max(bw, bh)); const int W = (int)jsMax(8, jsRound(bw * s)), H = (int)jsMax(8, jsRound(bh * s));
  std::vector<uint8_t> D(4 * (size_t)W * H); const double fx = (double)bw / W, fy = (double)bh / H; const int st = (int)jsMax(1, std::floor(jsMin(fx, fy) / 4));
  for (int Y = 0; Y < H; Y++) { const int ya = y0 + (int)std::floor(Y * fy), yb = std::max(ya + 1, std::min(SH, y0 + (int)std::floor((Y + 1) * fy)));
    for (int X = 0; X < W; X++) { const int xa = x0 + (int)std::floor(X * fx), xb = std::max(xa + 1, std::min(SW, x0 + (int)std::floor((X + 1) * fx))); double r = 0, g = 0, b = 0, n = 0;
      for (int y = ya; y < yb; y += st) { size_t k = (size_t)ch * ((size_t)y * SW + xa); for (int x = xa; x < xb; x += st, k += (size_t)ch * st) { r += S[k]; g += S[k + 1]; b += S[k + 2]; n++; } }
      const size_t o = 4 * ((size_t)Y * W + X); D[o] = clampU8(r / n); D[o + 1] = clampU8(g / n); D[o + 2] = clampU8(b / n); } }
  Quad Q; for (int i = 0; i < 4; i++) Q[i] = {(Q0[i][0] - x0) * W / bw, (Q0[i][1] - y0) * H / bh};
  const int NU = 96, NV = 128; std::vector<float> hist(31 * 31, 0.f), U(NU * NV), V(NU * NV); int n = 0, tot = 0;
  for (int j = 0; j < NV; j++) for (int i = 0; i < NU; i++) {
    const double u = 0.03 + 0.94 * (i + 0.5) / NU, v = 0.03 + 0.94 * (j + 0.5) / NV;
    const double tx = Q[0][0] + (Q[1][0] - Q[0][0]) * u, ty = Q[0][1] + (Q[1][1] - Q[0][1]) * u, bx = Q[3][0] + (Q[2][0] - Q[3][0]) * u, by = Q[3][1] + (Q[2][1] - Q[3][1]) * u;
    const double Xd = std::floor(tx + (bx - tx) * v), Yd = std::floor(ty + (by - ty) * v); if (Xd < 0 || Yd < 0 || Xd >= W || Yd >= H) continue;
    const size_t k = 4 * ((size_t)Yd * W + (size_t)Xd); const double r = D[k], gg = D[k + 1], b = D[k + 2], l = 0.299 * r + 0.587 * gg + 0.114 * b; tot++;
    if (l <= 130) continue;
    const double uu = (r - gg) / l, vv = (b - gg) / l; U[n] = (float)uu; V[n] = (float)vv; n++;
    hist[31 * (int)clampd(std::floor((uu + 0.31) / 0.02), 0, 30) + (int)clampd(std::floor((vv + 0.31) / 0.02), 0, 30)]++;
  }
  if (!tot || n < 0.02 * tot) return 0;
  int bi = 0; double bs = -1;
  for (int a = 0; a < 31; a++) for (int b = 0; b < 31; b++) { double t = 0; for (int da = -1; da <= 1; da++) for (int db = -1; db <= 1; db++) { const int aa = a + da, bb = b + db; if (aa >= 0 && bb >= 0 && aa < 31 && bb < 31) t += hist[31 * aa + bb]; } if (t > bs) { bs = t; bi = 31 * a + b; } }
  const double u0 = (std::floor(bi / 31.0) + 0.5) * 0.02 - 0.31, v0 = (bi % 31 + 0.5) * 0.02 - 0.31; int mem = 0;
  for (int k = 0; k < n; k++) if (std::fabs((double)U[k] - u0) <= 0.08 && std::fabs((double)V[k] - v0) <= 0.08) mem++;
  return (double)mem / tot;
}

LabB labBlur(const Mat& rgba, double L) {
  LabB R; const double s = L / std::max(rgba.cols, rgba.rows); R.W = (int)jsRound(rgba.cols * s); R.H = (int)jsRound(rgba.rows * s); R.s = s;
  Mat sm; resize(rgba, sm, Size(R.W, R.H), 0, 0, INTER_AREA); Mat rgb; cvtColor(sm, rgb, COLOR_RGBA2RGB);
  Mat b7; GaussianBlur(rgb, b7, Size(7, 7), 0); cvtColor(b7, R.L7, COLOR_RGB2Lab); if (!R.L7.isContinuous()) R.L7 = R.L7.clone(); return R;
}

static int edgeHit(const uint8_t* L7, int W, int H, double px, double py, double nx, double ny, double off, double thr, double shR) {
  const double xi = jsRound(px - nx * off), yi = jsRound(py - ny * off), xo = jsRound(px + nx * off), yo = jsRound(py + ny * off);
  if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= W || xo >= W || yi >= H || yo >= H) return -1; const size_t I = 3 * ((size_t)yi * W + (size_t)xi), O = 3 * ((size_t)yo * W + (size_t)xo);
  const double d = jsHypot3((double)L7[I] - L7[O], (double)L7[I + 1] - L7[O + 1], (double)L7[I + 2] - L7[O + 2]);
  const double te = thr * jsMax(0.55, jsMin(1, 0.45 + 0.55 * ((double)L7[I] + L7[O]) / 2 / 110)); if (d <= te) return 0;
  if (shR > 0) {   // (JS self.SH_R: 그림자 경계 빼기 - 덩어리 후보(blobQuads)만 6 으로 켬) 밝기만 다르고 흐릿하면 변으로 안 침
    const double a[3] = {L7[I] * 0.392 + 16, (double)L7[I + 1] - 128, (double)L7[I + 2] - 128}, b[3] = {L7[O] * 0.392 + 16, (double)L7[O + 1] - 128, (double)L7[O + 2] - 128}, na = jsHypot3(a[0], a[1], a[2]), nb = jsHypot3(b[0], b[1], b[2]);
    const double* hi = na >= nb ? a : b; const double* lo = na >= nb ? b : a; const double mxn = jsMax(na, nb), sc = jsMin(na, nb) / (mxn != 0 ? mxn : 1), r = jsHypot3(lo[0] - hi[0] * sc, lo[1] - hi[1] * sc, lo[2] - hi[2] * sc);
    if (r < shR) { const double g = 2, x1 = jsRound(px - nx * g), y1 = jsRound(py - ny * g), x2 = jsRound(px + nx * g), y2 = jsRound(py + ny * g); const size_t I2 = 3 * ((size_t)y1 * W + (size_t)x1), O2 = 3 * ((size_t)y2 * W + (size_t)x2);
      const double dn = jsHypot3((double)L7[I2] - L7[O2], (double)L7[I2 + 1] - L7[O2 + 1], (double)L7[I2 + 2] - L7[O2 + 2]); if (dn < 0.5 * d) return 0; } }
  return 1;
}

std::array<double, 4> sideSupport(const uint8_t* L7, int W, int H, const Quad& q, int off, double thr, double shR) {
  const P2 c0 = cen(q); const double cx = c0[0] / 4, cy = c0[1] / 4; std::array<double, 4> out{};
  for (int i = 0; i < 4; i++) { const P2 a = q[i], b = q[(i + 1) % 4]; const double dx = b[0] - a[0], dy = b[1] - a[1]; double Ln = jsHypot(dx, dy); if (!Ln) Ln = 1; double nx = dy / Ln, ny = -dx / Ln;
    if (((a[0] + b[0]) / 2 - cx) * nx + ((a[1] + b[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; }
    double k = 0, t = 0; for (int j = 0; j < 16; j++) { const double u = 0.1 + 0.8 * j / 15; const int e = edgeHit(L7, W, H, a[0] + dx * u, a[1] + dy * u, nx, ny, off, thr, shR); if (e < 0) continue; t++; k += e; }
    out[i] = t >= 6 ? k / t : 0; }
  return out;
}

bool quadShapeOk(const Quad& q) {
  double sg = 0; double L[4];
  for (int i = 0; i < 4; i++) { const P2 a = q[(i + 3) % 4], b = q[i], c = q[(i + 1) % 4]; const double ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1], cr = ux * vy - uy * vx, lu = jsHypot(ux, uy), lv = jsHypot(vx, vy);
    if (!lu || !lv) return false; const double s1 = jsSign(cr); if (sg && s1 != sg) return false; sg = s1; const double ang = jsAcos(jsMax(-1, jsMin(1, (ux * vx + uy * vy) / lu / lv))) * 180 / PI; if (ang < 50 || ang > 130) return false; L[i] = lv; }
  double mn = L[0], mx = L[0]; for (int i = 1; i < 4; i++) { mn = jsMin(mn, L[i]); mx = jsMax(mx, L[i]); } return mn > 0.15 * mx;
}

struct FLine { double mx, my, ux, uy; };
Quad refineQuad(const uint8_t* L7, int W, int H, const Quad& q, int R, int gap) {
  const P2 c0 = cen(q); const double cx = c0[0] / 4, cy = c0[1] / 4; std::vector<FLine> lines;
  auto col = [&](double x, double y, double* o) { x = jsRound(x); y = jsRound(y); if (x < 0 || y < 0 || x >= W || y >= H) return false; const size_t I = 3 * ((size_t)y * W + (size_t)x); o[0] = L7[I]; o[1] = L7[I + 1]; o[2] = L7[I + 2]; return true; };
  for (int i = 0; i < 4; i++) { const P2 a = q[i], b = q[(i + 1) % 4]; const double dx = b[0] - a[0], dy = b[1] - a[1]; double Ln = jsHypot(dx, dy); if (!Ln) Ln = 1; const double tx = dx / Ln, ty = dy / Ln; double nx = ty, ny = -tx;
    if (((a[0] + b[0]) / 2 - cx) * nx + ((a[1] + b[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; }
    std::vector<P2> pts; for (int j = 0; j < 20; j++) { const double u = 0.08 + 0.84 * j / 19, px = a[0] + dx * u, py = a[1] + dy * u; bool has = false; int bt = 0; double bd = 14;
      for (int t = -R; t <= R; t++) { double A[3], B[3]; if (!col(px + nx * (t - gap), py + ny * (t - gap), A) || !col(px + nx * (t + gap), py + ny * (t + gap), B)) continue; const double d = jsHypot3(A[0] - B[0], A[1] - B[1], A[2] - B[2]); if (d > bd) { bd = d; bt = t; has = true; } }
      if (has) pts.push_back({px + nx * bt, py + ny * bt}); }
    if (pts.size() < 6) return q;
    std::vector<P2> use = pts; for (int it = 0; it < 2; it++) { double sx = 0, sy = 0; for (auto& p : use) sx += p[0]; for (auto& p : use) sy += p[1]; const double mx = sx / use.size(), my = sy / use.size(); double sxx = 0, sxy = 0, syy = 0; for (auto& p : use) { const double X = p[0] - mx, Y = p[1] - my; sxx += X * X; sxy += X * Y; syy += Y * Y; }
      const double ang = 0.5 * jsAtan2(2 * sxy, sxx - syy), ux = jsCos(ang), uy = jsSin(ang); const FLine L{mx, my, ux, uy};
      if (it == 1) { lines.push_back(L); break; } std::vector<P2> keep; for (auto& p : use) if (std::fabs(-(p[0] - mx) * uy + (p[1] - my) * ux) <= 2.5) keep.push_back(p); if (keep.size() < 6) { lines.push_back(L); break; } use = keep; } }
  Quad out; for (int i = 0; i < 4; i++) { const FLine& A = lines[(i + 3) % 4]; const FLine& B = lines[i]; const double den = A.ux * B.uy - A.uy * B.ux; if (std::fabs(den) < 0.2) return q; const double t = ((B.mx - A.mx) * B.uy - (B.my - A.my) * B.ux) / den; out[i] = {A.mx + A.ux * t, A.my + A.uy * t}; }
  double mv = -1e300; for (int i = 0; i < 4; i++) mv = jsMax(mv, jsHypot(out[i][0] - q[i][0], out[i][1] - q[i][1])); return mv > 3 * R ? q : out;
}

static void spOf(const LabB& LB, const Quad& Q, double k, int off, double out[2]) {
  Quad o = orderQuad(Q); for (auto& p : o) { p[0] *= k; p[1] *= k; } const auto sp = sideSupport(LB.L7.data, LB.W, LB.H, o, off, 14);
  out[0] = jsMin(jsMin(sp[0], sp[1]), jsMin(sp[2], sp[3])); out[1] = ((((0 + sp[0]) + sp[1]) + sp[2]) + sp[3]) / 4;
}

struct NearFit { Quad q; double sup[2]; };
static NearFit nearFit(const LabB& LB, const Quad& q0, int nearR) {
  const uint8_t* L7 = LB.L7.data; const int W = LB.W, H = LB.H; const int off = (int)jsMax(3, jsRound(0.012 * std::max(W, H))), R = nearR ? nearR : 12; const P2 c0 = cen(q0); const double cx = c0[0] / 4, cy = c0[1] / 4;
  struct NL { double x, y, ux, uy; }; NL L[4];
  for (int i = 0; i < 4; i++) { const P2 a = q0[i], b = q0[(i + 1) % 4]; const double dx = b[0] - a[0], dy = b[1] - a[1]; double Ln = jsHypot(dx, dy); if (!Ln) Ln = 1; double nx = dy / Ln, ny = -dx / Ln;
    if (((a[0] + b[0]) / 2 - cx) * nx + ((a[1] + b[1]) / 2 - cy) * ny < 0) { nx = -nx; ny = -ny; }
    double best = -1; int bt = 0; for (int t = -R; t <= R; t++) { double s = 0; int n = 0; for (int j = 0; j < 14; j++) { const double u = 0.12 + 0.76 * j / 13, px = a[0] + dx * u + nx * t, py = a[1] + dy * u + ny * t, xi = jsRound(px - nx * 2), yi = jsRound(py - ny * 2), xo = jsRound(px + nx * 2), yo = jsRound(py + ny * 2);
        if (xi < 0 || yi < 0 || xo < 0 || yo < 0 || xi >= W || xo >= W || yi >= H || yo >= H) continue; const size_t I = 3 * ((size_t)yi * W + (size_t)xi), O = 3 * ((size_t)yo * W + (size_t)xo); s += jsMin(40, jsHypot3((double)L7[I] - L7[O], (double)L7[I + 1] - L7[O + 1], (double)L7[I + 2] - L7[O + 2])); n++; }
      if (n < 7) continue; const double v = s / n * (1 - (R > 12 ? 0.006 : 0.012) * std::fabs((double)t)); if (v > best) { best = v; bt = t; } }
    L[i] = {a[0] + nx * bt, a[1] + ny * bt, dx / Ln, dy / Ln}; }
  Quad q; bool ok = true; for (int i = 0; i < 4; i++) { const NL& A = L[(i + 3) % 4]; const NL& B = L[i]; const double den = A.ux * B.uy - A.uy * B.ux; if (std::fabs(den) < 0.2) { ok = false; break; } const double t = ((B.x - A.x) * B.uy - (B.y - A.y) * B.ux) / den; q[i] = {A.x + A.ux * t, A.y + A.uy * t}; }
  if (!ok || !quadShapeOk(orderQuad(q))) q = q0; const Quad r = refineQuad(L7, W, H, orderQuad(q), 4, 2); q = quadShapeOk(orderQuad(r)) ? orderQuad(r) : orderQuad(q);
  const auto sp = sideSupport(L7, W, H, q, off, 14); NearFit o; o.q = q; o.sup[0] = jsMin(jsMin(sp[0], sp[1]), jsMin(sp[2], sp[3])); o.sup[1] = ((((0 + sp[0]) + sp[1]) + sp[2]) + sp[3]) / 4; return o;
}

NearOut findNearDoc(const Mat& rgba, const Quad& seedN) {
  typedef std::chrono::steady_clock CK; const auto t0 = CK::now(); NearOut R; const int w = rgba.cols, h = rgba.rows;
  Quad sd; for (int i = 0; i < 4; i++) sd[i] = {seedN[i][0] * w, seedN[i][1] * h}; const Quad seed = orderQuad(sd);
  double mnx = 1e300, mny = 1e300, mxx = -1e300, mxy = -1e300; for (auto& p : seed) { mnx = jsMin(mnx, p[0]); mny = jsMin(mny, p[1]); mxx = jsMax(mxx, p[0]); mxy = jsMax(mxy, p[1]); }
  const double dg = jsHypot(mxx - mnx, mxy - mny);
  auto rel = [&](const Quad& Q) { const Quad o = orderQuad(Q); double m = -1e300; for (int i = 0; i < 4; i++) m = jsMax(m, jsHypot(o[i][0] - seed[i][0], o[i][1] - seed[i][1])); return m / dg; };
  const double lim = 0.15;
  // findIn (문서): 밝은 바탕 → 종이 찾기(카메라 설정) → 찌그러진 네모 버림 → 또렷함
  R.ls = lightShare(rgba.data, w, h, 4, nullptr);
  if (R.ls < 0.55) { R.pic = true; R.ms = std::chrono::duration<double, std::milli>(CK::now() - t0).count(); return R; }
  const LabB LB = labBlur(rgba, 512); const double k = LB.s; const int off = (int)jsMax(3, jsRound(0.012 * std::max(LB.W, LB.H)));
  bool hasF = false; Quad fq; double fsup[2] = {0, 0};
  { Mat rgb; cvtColor(rgba, rgb, COLOR_RGBA2RGB); const PaperCfg keep = g_pcfg; g_pcfg.dpl = 400; g_pcfg.fpl = 600; g_pcfg.topN = 10; g_pcfg.noExtend = true; Paper P;
    try { P = detectPaper(rgb, false); } catch (...) { P = Paper(); } g_pcfg = keep;
    if (P.found) { const Quad Q = orderQuad(P.corners); double L[4]; double sg = 0; bool cv = true;
      for (int i = 0; i < 4; i++) { L[i] = jsHypot(Q[(i + 1) % 4][0] - Q[i][0], Q[(i + 1) % 4][1] - Q[i][1]); const P2 a = Q[i], b = Q[(i + 1) % 4], c = Q[(i + 2) % 4]; const double cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), s1 = jsSign(cr); if (sg && s1 != sg) cv = false; if (s1) sg = s1; }
      double mn = L[0], mx = L[0]; for (int i = 1; i < 4; i++) { mn = jsMin(mn, L[i]); mx = jsMax(mx, L[i]); }
      if (cv && !(mn < 0.12 * mx)) { spOf(LB, P.corners, k, off, fsup); const Quad o = orderQuad(P.corners); for (int i = 0; i < 4; i++) fq[i] = {(o[i][0] / w) * w, (o[i][1] / h) * h}; hasF = true; } } }
  struct C { Quad q; double sup[2]; const char* src; }; std::vector<C> Cs;
  if (hasF && quadShapeOk(orderQuad(fq)) && rel(fq) < lim) Cs.push_back({fq, {fsup[0], fsup[1]}, "full"});
  Quad sk = seed; for (auto& p : sk) { p[0] *= k; p[1] *= k; } const NearFit r = nearFit(LB, orderQuad(sk), (int)jsRound(0.06 * dg * k));
  Quad nq; for (int i = 0; i < 4; i++) nq[i] = {r.q[i][0] / k, r.q[i][1] / k};
  if (quadShapeOk(orderQuad(nq)) && rel(nq) < lim) Cs.push_back({nq, {r.sup[0], r.sup[1]}, "near"});
  { C c{seed, {0, 0}, "seed"}; spOf(LB, seed, k, off, c.sup); Cs.push_back(c); }
  auto sc = [](const C& c) { return ((c.sup[1] + 0.5 * c.sup[0]) + 0) - (std::string(c.src) == "seed" ? 0.05 : 0); };
  std::stable_sort(Cs.begin(), Cs.end(), [&](const C& a, const C& b) { return sc(a) > sc(b); });
  const C& b = Cs[0]; const Quad o = orderQuad(b.q); for (int i = 0; i < 4; i++) R.q[i] = {o[i][0] / w, o[i][1] / h};
  R.sup[0] = b.sup[0]; R.sup[1] = b.sup[1]; R.src = b.src; R.ok = true; R.ms = std::chrono::duration<double, std::milli>(CK::now() - t0).count(); return R;
}
}
