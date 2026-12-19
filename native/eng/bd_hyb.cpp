// 많이 휜 문서(3D 종이 면) 펴기 - 웹 엔진 scan3d.js 앞 묶음 1:1 (설명은 bd_hyb.h)
#include "bd_hyb.h"
#include "bd_detect.h"
#include "bd_js.h"
#include "bd_util.h"
#include <opencv2/imgproc.hpp>
#include <chrono>
#include <cmath>
#include <functional>
namespace bd {
using namespace cv;
typedef HybModel Model;
static void rod(const double* w, double* o) {
  const double th = jsHypot3(w[0], w[1], w[2]); if (th < 1e-12) { const double I[9] = {1, 0, 0, 0, 1, 0, 0, 0, 1}; for (int i = 0; i < 9; i++) o[i] = I[i]; return; }
  const double k0 = w[0] / th, k1 = w[1] / th, k2 = w[2] / th, c = jsCos(th), s = jsSin(th), v = 1 - c;
  o[0] = c + k0 * k0 * v; o[1] = k0 * k1 * v - k2 * s; o[2] = k0 * k2 * v + k1 * s; o[3] = k1 * k0 * v + k2 * s; o[4] = c + k1 * k1 * v; o[5] = k1 * k2 * v - k0 * s; o[6] = k2 * k0 * v - k1 * s; o[7] = k2 * k1 * v + k0 * s; o[8] = c + k2 * k2 * v;
}
static void mm3(const double* A, const double* B, double* C) { for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) C[3 * i + j] = A[3 * i] * B[j] + A[3 * i + 1] * B[3 + j] + A[3 * i + 2] * B[6 + j]; }
// 고른 3차 B-스플라인: 칸 번호, 무게 넷, 미분 무게 넷 (JS bb · bbI)
static int bbI(double x, int n, double L, double* o) { const int seg = n - 3; const double u = clampd(x / L * seg, 0, seg - 1e-9), i = std::floor(u), t = u - i, k = seg / L;
  o[0] = jsPow(1 - t, 3) / 6; o[1] = (3 * jsPow(t, 3) - 6 * jsPow(t, 2) + 4) / 6; o[2] = (-3 * jsPow(t, 3) + 3 * jsPow(t, 2) + 3 * t + 1) / 6; o[3] = jsPow(t, 3) / 6;
  o[4] = -(jsPow(1 - t, 2)) / 2 * k; o[5] = (1.5 * t * t - 2 * t) * k; o[6] = (-1.5 * t * t + t + 0.5) * k; o[7] = t * t / 2 * k; return (int)i; }
struct SurfP { double X[3], Xs[3], Xt[3]; int idx[16]; double w[16], ws[16], wt[16]; };
static void surfI(const Model& m, double s, double t, bool deriv, SurfP& r) {
  double BS[8], BT[8]; const int i0 = bbI(s, m.nu, m.Wp, BS), j0 = bbI(t, m.nv, m.Lt, BT); const double *A = m.A.data(), *B = m.B.data(), *Z = m.Z.data(); const int nu = m.nu;
  double X0 = s, X1 = t, X2 = 0, S0 = 1, S1 = 0, S2 = 0, T0 = 0, T1 = 1, T2 = 0; int n = 0;
  for (int c = 0; c < 4; c++) for (int a = 0; a < 4; a++, n++) { const int j = (j0 + c) * nu + i0 + a; const double v = BS[a] * BT[c]; r.idx[n] = j; r.w[n] = v;
    X0 += v * A[j]; X1 += v * B[j]; X2 += v * Z[j];
    if (deriv) { const double vs = BS[4 + a] * BT[c], vt = BS[a] * BT[4 + c]; r.ws[n] = vs; r.wt[n] = vt; S0 += vs * A[j]; S1 += vs * B[j]; S2 += vs * Z[j]; T0 += vt * A[j]; T1 += vt * B[j]; T2 += vt * Z[j]; } }
  r.X[0] = X0; r.X[1] = X1; r.X[2] = X2; if (deriv) { r.Xs[0] = S0; r.Xs[1] = S1; r.Xs[2] = S2; r.Xt[0] = T0; r.Xt[1] = T1; r.Xt[2] = T2; }
}
static void projI(const Model& m, const double* X, double* PR) { const double* R = m.R; const double* T = m.T; const double x = R[0] * X[0] + R[1] * X[1] + R[2] * X[2] + T[0], y = R[3] * X[0] + R[4] * X[1] + R[5] * X[2] + T[1], z = R[6] * X[0] + R[7] * X[1] + R[8] * X[2] + T[2];
  PR[0] = m.f * x / z + m.cx; PR[1] = m.f * y / z + m.cy; PR[2] = x; PR[3] = y; PR[4] = z; }
static void poseFromH(const double* Hm, double f, double cx, double cy, double* R, double* T) {
  const double Ki[9] = {1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1}; double M[9]; mm3(Ki, Hm, M);
  const double m1[3] = {M[0], M[3], M[6]}, m2[3] = {M[1], M[4], M[7]}, m3[3] = {M[2], M[5], M[8]};
  double lam = 2 / (jsHypot3(m1[0], m1[1], m1[2]) + jsHypot3(m2[0], m2[1], m2[2])); if (m3[2] * lam < 0) lam = -lam;
  double r1[3], r2[3]; for (int i = 0; i < 3; i++) { r1[i] = m1[i] * lam; r2[i] = m2[i] * lam; T[i] = m3[i] * lam; }
  const double n1 = jsHypot3(r1[0], r1[1], r1[2]); double a[3]; for (int i = 0; i < 3; i++) a[i] = r1[i] / n1; const double d = a[0] * r2[0] + a[1] * r2[1] + a[2] * r2[2];
  double b[3]; for (int i = 0; i < 3; i++) b[i] = r2[i] - d * a[i]; const double n2 = jsHypot3(b[0], b[1], b[2]); for (int i = 0; i < 3; i++) b[i] = b[i] / n2;
  const double c[3] = {a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]};
  R[0] = a[0]; R[1] = b[0]; R[2] = c[0]; R[3] = a[1]; R[4] = b[1]; R[5] = c[1]; R[6] = a[2]; R[7] = b[2]; R[8] = c[2];
}
static double smooth2(const VD& Arr, int nu, int nv) { double e = 0;
  for (int c = 0; c < nv; c++) for (int a = 1; a < nu - 1; a++) { const int j = c * nu + a; e += jsPow(Arr[j - 1] - 2 * Arr[j] + Arr[j + 1], 2); }
  for (int c = 1; c < nv - 1; c++) for (int a = 0; a < nu; a++) { const int j = c * nu + a; e += jsPow(Arr[j - nu] - 2 * Arr[j] + Arr[j + nu], 2); }
  return e; }
static void addSmooth(VD& S, VD& g, int G, int off, const VD& Arr, int nu, int nv, double l2) {
  auto term = [&](int j0, int j1, int j2) { const double v[3] = {1, -2, 1}; const int js[3] = {j0, j1, j2}; const double r = v[0] * Arr[js[0]] + v[1] * Arr[js[1]] + v[2] * Arr[js[2]];
    for (int a = 0; a < 3; a++) { g[off + js[a]] += l2 * v[a] * r; for (int b = 0; b < 3; b++) S[(size_t)(off + js[a]) * G + off + js[b]] += l2 * v[a] * v[b]; } };
  for (int c = 0; c < nv; c++) for (int a = 1; a < nu - 1; a++) { const int j = c * nu + a; term(j - 1, j, j + 1); }
  for (int c = 1; c < nv - 1; c++) for (int a = 0; a < nu; a++) { const int j = c * nu + a; term(j - nu, j, j + nu); }
}
// JS cholSolveEnv: 풀이 차례(perm)로 놓은 대칭 행렬의 아래 반만, 줄마다 처음 0 아닌 칸부터
static VD cholSolveEnv(const VD& A, const VD& b, int N, const std::vector<int>& perm) {
  VD M((size_t)N * N, 0.0); std::vector<int> first(N);
  for (int i = 0; i < N; i++) { const size_t oi = (size_t)perm[i] * N, ni = (size_t)i * N; int f = -1; for (int j = 0; j <= i; j++) { const double v = A[oi + perm[j]]; M[ni + j] = v; if (f < 0 && v != 0) f = j; } first[i] = f < 0 ? i : f; }
  for (int j = 0; j < N; j++) { const size_t oj = (size_t)j * N; const int fj = first[j];
    double s = M[oj + j]; for (int k = fj; k < j; k++) { const double v = M[oj + k]; s -= v * v; }
    const double d = std::sqrt(jsMax(s, 1e-12)); M[oj + j] = d;
    for (int i = j + 1; i < N; i++) { const int fi = first[i]; if (fi > j) continue; const size_t oi = (size_t)i * N; double v = M[oi + j]; for (int k = fi > fj ? fi : fj; k < j; k++) v -= M[oi + k] * M[oj + k]; M[oi + j] = v / d; } }
  VD y(N, 0.0);
  for (int i = 0; i < N; i++) { const size_t oi = (size_t)i * N; double v = b[perm[i]]; for (int k = first[i]; k < i; k++) v -= M[oi + k] * y[k]; y[i] = v / M[oi + i]; }
  for (int i = N - 1; i >= 0; i--) { double v = y[i]; for (int k = i + 1; k < N; k++) if (first[k] <= i) v -= M[(size_t)k * N + i] * y[k]; y[i] = v / M[(size_t)i * N + i]; }
  VD x(N); for (int i = 0; i < N; i++) x[perm[i]] = y[i]; return x;
}
struct Obs { bool hor; int k; double q, px, py, w; };
struct CornerObs { double s; bool tb; double px, py, w; };
struct FitOpt { double wIso = 60, lam = 0.3; int iters = 25; double tol = 1e-4; };

static int fitFast(Model& model, const std::vector<Obs>& obs, const std::vector<CornerObs>& corners, int nK, const VD& kInit, const FitOpt& opt) {
  const int nc = model.nc, iA = 6, iB = 6 + nc, iZ = 6 + 2 * nc, iH = 6 + 3 * nc, iK = iH + 1, G = iK + nK, No = (int)obs.size();
  std::vector<int> perm(G); { int n = 0; for (int j = 0; j < nc; j++) { perm[n++] = iA + j; perm[n++] = iB + j; perm[n++] = iZ + j; } for (int k = 0; k < nK; k++) perm[n++] = iK + k; perm[n++] = iH; for (int k = 0; k < 6; k++) perm[n++] = k; }
  VD kv = kInit, q(No); for (int i = 0; i < No; i++) q[i] = obs[i].q;
  const double wIso = opt.wIso, lam = opt.lam, tol = opt.tol; const int iters = opt.iters;
  std::vector<std::array<double, 2>> iso; const int ns = 2 * model.nu, nt = 2 * model.nv;
  for (int a = 0; a <= ns; a++) for (int c = 0; c <= nt; c++) iso.push_back({(double)a / ns * model.Wp, (double)c / nt * model.Hp});
  std::vector<uint8_t> OH(No); std::vector<int> OK(No); VD OW(No), OX(No), OY(No);
  for (int i = 0; i < No; i++) { OH[i] = obs[i].hor ? 1 : 0; OK[i] = obs[i].k; OW[i] = obs[i].w; OX[i] = obs[i].px; OY[i] = obs[i].py; }
  SurfP SP; double PR[5]; int IDS[64]; double JX[64], JY[64], EV[64], QB[6];
  auto fillJ = [&](const Model& m, int extraId, const double* dX) {
    const double f = m.f, x = PR[2], y = PR[3], z = PR[4]; const double* R = m.R; const double P0 = f / z, P2 = -f * x / (z * z), P4 = f / z, P5 = -f * y / (z * z);
    const double Q0 = P0 * R[0] + P2 * R[6], Q1 = P0 * R[1] + P2 * R[7], Q2 = P0 * R[2] + P2 * R[8], Q3 = P4 * R[3] + P5 * R[6], Q4 = P4 * R[4] + P5 * R[7], Q5 = P4 * R[5] + P5 * R[8];
    QB[0] = Q0; QB[1] = Q1; QB[2] = Q2; QB[3] = Q3; QB[4] = Q4; QB[5] = Q5;
    int n = 0; const int* idx = SP.idx; const double* w = SP.w; const double* X = SP.X;
    for (int a = 0; a < 16; a++) { const int j = idx[a]; const double v = w[a];
      IDS[n] = iA + j; JX[n] = Q0 * v; JY[n] = Q3 * v; n++; IDS[n] = iB + j; JX[n] = Q1 * v; JY[n] = Q4 * v; n++; IDS[n] = iZ + j; JX[n] = Q2 * v; JY[n] = Q5 * v; n++; }
    if (extraId >= 0) { IDS[n] = extraId; JX[n] = Q0 * dX[0] + Q1 * dX[1] + Q2 * dX[2]; JY[n] = Q3 * dX[0] + Q4 * dX[1] + Q5 * dX[2]; n++; }
    IDS[n] = 0; JX[n] = -(Q1 * X[2] - Q2 * X[1]); JY[n] = -(Q4 * X[2] - Q5 * X[1]); n++;
    IDS[n] = 1; JX[n] = -(Q2 * X[0] - Q0 * X[2]); JY[n] = -(Q5 * X[0] - Q3 * X[2]); n++;
    IDS[n] = 2; JX[n] = -(Q0 * X[1] - Q1 * X[0]); JY[n] = -(Q3 * X[1] - Q4 * X[0]); n++;
    IDS[n] = 3; JX[n] = P0; JY[n] = 0; n++; IDS[n] = 4; JX[n] = 0; JY[n] = P4; n++; IDS[n] = 5; JX[n] = P2; JY[n] = P5; n++;
    return n; };
  VD robust(No, 1.0);
  auto sOf = [&](int i, const VD& kv_, const VD& q_) { return OH[i] ? q_[i] : kv_[OK[i]]; }; auto tOf = [&](int i, const VD& kv_, const VD& q_) { return OH[i] ? kv_[OK[i]] : q_[i]; };
  auto costRest = [&](const Model& m) { double e = 0;
    for (auto& c : corners) { surfI(m, c.s, c.tb ? m.Hp : 0, false, SP); projI(m, SP.X, PR); e += c.w * (jsPow(PR[0] - c.px, 2) + jsPow(PR[1] - c.py, 2)); }
    const double w2 = wIso * wIso;
    for (auto& st : iso) { surfI(m, st[0], st[1], true, SP); const double *Xs = SP.Xs, *Xt = SP.Xt; const double e1 = jsPow(Xs[0], 2) + jsPow(Xs[1], 2) + jsPow(Xs[2], 2) - 1, e2 = jsPow(Xt[0], 2) + jsPow(Xt[1], 2) + jsPow(Xt[2], 2) - 1, e3 = Xs[0] * Xt[0] + Xs[1] * Xt[1] + Xs[2] * Xt[2]; e += w2 * (e1 * e1 + e2 * e2 + e3 * e3); }
    e += lam * lam * smooth2(m.A, m.nu, m.nv); e += lam * lam * smooth2(m.B, m.nu, m.nv); e += lam * lam * smooth2(m.Z, m.nu, m.nv);
    return e; };
  auto cost = [&](const Model& m, const VD& kv_, const VD& q_) { double e = 0;
    for (int i = 0; i < No; i++) { surfI(m, sOf(i, kv_, q_), tOf(i, kv_, q_), false, SP); projI(m, SP.X, PR); e += robust[i] * OW[i] * (jsPow(PR[0] - OX[i], 2) + jsPow(PR[1] - OY[i], 2)); }
    return e + costRest(m); };
  auto resid = [&](const Model& m) { VD r(No); for (int i = 0; i < No; i++) { surfI(m, sOf(i, kv, q), tOf(i, kv, q), false, SP); projI(m, SP.X, PR); r[i] = jsHypot(PR[0] - OX[i], PR[1] - OY[i]); } return r; };
  double mu = 1e-3, cur = cost(model, kv, q), lastGood = cur; int its = 0;
  const int NE = 56; std::vector<int> EIi((size_t)No * NE); VD EIv((size_t)No * NE); std::vector<uint8_t> EIn(No); VD cI(No), dI(No);
  VD S((size_t)G * G), g(G); double j1[48], j2[48], j3[48]; int ii[48];
  for (int it = 0; it < iters; it++) { its = it + 1;
    const VD res = resid(model); const double sg = 1.4826 * median(res) + 0.5;
    for (int i = 0; i < No; i++) robust[i] = 1 / (1 + jsPow(res[i] / (2.5 * sg), 2));
    { double e = 0; for (int i = 0; i < No; i++) e += robust[i] * OW[i] * res[i] * res[i]; cur = e + costRest(model); }
    std::fill(S.begin(), S.end(), 0.0); std::fill(g.begin(), g.end(), 0.0);
    for (int i = 0; i < No; i++) {
      const bool hor = OH[i]; const double s = hor ? q[i] : kv[OK[i]], t = hor ? kv[OK[i]] : q[i];
      surfI(model, s, t, true, SP); projI(model, SP.X, PR);
      const double* dXq = hor ? SP.Xs : SP.Xt; const double* dXk = hor ? SP.Xt : SP.Xs; const int n = fillJ(model, iK + OK[i], dXk);
      const double qx = QB[0] * dXq[0] + QB[1] * dXq[1] + QB[2] * dXq[2], qy = QB[3] * dXq[0] + QB[4] * dXq[1] + QB[5] * dXq[2];
      const double w = robust[i] * OW[i], rx = PR[0] - OX[i], ry = PR[1] - OY[i], c = w * (qx * qx + qy * qy) + 1e-6, d = w * (qx * rx + qy * ry); const size_t o = (size_t)i * NE;
      for (int a = 0; a < n; a++) { const double v = w * (JX[a] * qx + JY[a] * qy); EV[a] = v; EIi[o + a] = IDS[a]; EIv[o + a] = v; }
      EIn[i] = (uint8_t)n; cI[i] = c; dI[i] = d;
      for (int a = 0; a < n; a++) { const int ia = IDS[a]; const double ax = w * JX[a], ay = w * JY[a], ea = EV[a] / c; g[ia] += ax * rx + ay * ry - ea * d;
        const size_t row = (size_t)ia * G; for (int b = 0; b <= a; b++) S[row + IDS[b]] += ax * JX[b] + ay * JY[b] - ea * EV[b]; }
    }
    for (auto& c : corners) { const double t = c.tb ? model.Hp : 0; surfI(model, c.s, t, true, SP); projI(model, SP.X, PR);
      const int n = fillJ(model, c.tb ? iH : -1, SP.Xt); const double rx = PR[0] - c.px, ry = PR[1] - c.py, w = c.w;
      for (int a = 0; a < n; a++) { const int ia = IDS[a]; const double ax = w * JX[a], ay = w * JY[a]; g[ia] += ax * rx + ay * ry; const size_t row = (size_t)ia * G; for (int b = 0; b <= a; b++) S[row + IDS[b]] += ax * JX[b] + ay * JY[b]; } }
    const double w2 = wIso * wIso;
    for (auto& st : iso) { surfI(model, st[0], st[1], true, SP); const double *Xs = SP.Xs, *Xt = SP.Xt;
      const double e1 = jsPow(Xs[0], 2) + jsPow(Xs[1], 2) + jsPow(Xs[2], 2) - 1, e2 = jsPow(Xt[0], 2) + jsPow(Xt[1], 2) + jsPow(Xt[2], 2) - 1, e3 = Xs[0] * Xt[0] + Xs[1] * Xt[1] + Xs[2] * Xt[2];
      int n = 0;
      for (int a = 0; a < 16; a++) { const int j = SP.idx[a]; const double vs = SP.ws[a], vt = SP.wt[a];
        ii[n] = iA + j; j1[n] = 2 * Xs[0] * vs; j2[n] = 2 * Xt[0] * vt; j3[n] = Xt[0] * vs + Xs[0] * vt; n++;
        ii[n] = iB + j; j1[n] = 2 * Xs[1] * vs; j2[n] = 2 * Xt[1] * vt; j3[n] = Xt[1] * vs + Xs[1] * vt; n++;
        ii[n] = iZ + j; j1[n] = 2 * Xs[2] * vs; j2[n] = 2 * Xt[2] * vt; j3[n] = Xt[2] * vs + Xs[2] * vt; n++; }
      for (int a = 0; a < n; a++) { const int ia = ii[a]; const double a1 = w2 * j1[a], a2 = w2 * j2[a], a3 = w2 * j3[a]; g[ia] += a1 * e1 + a2 * e2 + a3 * e3;
        const size_t row = (size_t)ia * G; for (int b = 0; b <= a; b++) S[row + ii[b]] += a1 * j1[b] + a2 * j2[b] + a3 * j3[b]; } }
    const double l2 = lam * lam;
    addSmooth(S, g, G, iA, model.A, model.nu, model.nv, l2); addSmooth(S, g, G, iB, model.B, model.nu, model.nv, l2); addSmooth(S, g, G, iZ, model.Z, model.nu, model.nv, l2);
    bool accepted = false;
    for (int tries = 0; tries < 6 && !accepted; tries++) {
      VD A2 = S; for (int i = 0; i < G; i++) A2[(size_t)i * G + i] += mu * (S[(size_t)i * G + i] + 1e-6) + 1e-9;
      VD ng(G); for (int i = 0; i < G; i++) ng[i] = -g[i]; const VD dg = cholSolveEnv(A2, ng, G, perm);
      Model m2 = model; double rr[9]; const double w3[3] = {dg[0], dg[1], dg[2]}; rod(w3, rr); mm3(model.R, rr, m2.R); m2.T[0] = model.T[0] + dg[3]; m2.T[1] = model.T[1] + dg[4]; m2.T[2] = model.T[2] + dg[5];
      for (int j = 0; j < nc; j++) { m2.A[j] += dg[iA + j]; m2.B[j] += dg[iB + j]; m2.Z[j] += dg[iZ + j]; }
      m2.Hp = model.Hp + dg[iH];
      VD kv2(kv.size()); for (size_t k = 0; k < kv.size(); k++) kv2[k] = kv[k] + dg[iK + k];
      VD q2(No); for (int i = 0; i < No; i++) { const size_t o = (size_t)i * NE; const int n = EIn[i]; double s2 = dI[i]; for (int a = 0; a < n; a++) s2 += EIv[o + a] * dg[EIi[o + a]]; q2[i] = q[i] - s2 / cI[i]; }
      const double c2 = cost(m2, kv2, q2);
      if (c2 < cur) { for (int i = 0; i < 9; i++) model.R[i] = m2.R[i]; for (int i = 0; i < 3; i++) model.T[i] = m2.T[i]; model.A = m2.A; model.B = m2.B; model.Z = m2.Z; model.Hp = m2.Hp; kv = kv2; q = q2; mu = jsMax(1e-7, mu / 3); accepted = true; lastGood = c2; }
      else mu *= 5;
    }
    if (!accepted) break;
    if (it > 2 && (cur - lastGood) / cur < tol) break;
  }
  return its;
}

// 찾은 줄(어떤 그림 위) → 사진 좌표의 관측. toPhoto: 그림 (x, y) → 사진 (없으면 false), pageOf: 그림 (x, y) → 종이 좌표
static void observations(const Det& d, const std::function<bool(double, double, double*)>& toPhoto, const std::function<void(double, double, double*)>& pageOf, int maxPts, std::vector<Obs>& obs, VD& kInit, int& K) {
  obs.clear(); kInit.clear(); K = 0; struct It { const Curve* g; bool hor; double w; }; std::vector<It> all;
  for (auto& g : d.rulesH) all.push_back({&g, true, 1}); for (auto& g : d.tlines) all.push_back({&g, true, 0.5}); for (auto& g : d.rulesV) all.push_back({&g, false, 1});
  size_t total = 0; for (auto& a : all) total += a.g->p.size(); const size_t stride = (size_t)jsMax(1, std::ceil((double)total / maxPts));
  for (auto& a : all) { const Curve& g = *a.g; const bool hor = a.hor; struct Pt { double x, y, ph[2]; }; std::vector<Pt> pts;
    for (size_t i = 0; i < g.p.size(); i += stride) { Pt p; p.x = hor ? g.p[i] : g.c[i]; p.y = hor ? g.c[i] : g.p[i]; if (toPhoto(p.x, p.y, p.ph)) pts.push_back(p); }
    if (pts.size() < 4) continue;
    std::vector<std::array<double, 2>> pg(pts.size()); VD ks(pts.size()); for (size_t i = 0; i < pts.size(); i++) { double o[2]; pageOf(pts[i].x, pts[i].y, o); pg[i] = {o[0], o[1]}; ks[i] = hor ? o[1] : o[0]; }
    kInit.push_back(median(ks));
    for (size_t i = 0; i < pts.size(); i++) obs.push_back({hor, K, hor ? pg[i][0] : pg[i][1], pts[i].ph[0], pts[i].ph[1], a.w});
    K++; }
}
// 편 종이의 화소마다 사진 좌표 (4px 격자에서 계산해 사이는 보간)
static void pageMaps(const Model& model, int W, int H, double sx, double sy, double ox, double oy, Mat& MX, Mat& MY) {
  const int g = 4, gw = (int)std::ceil((W - 1) / (double)g) + 1, gh = (int)std::ceil((H - 1) / (double)g) + 1; VF GX((size_t)gw * gh), GY((size_t)gw * gh);
  parRange(gh, [&](int j0, int j1) { SurfP SP; double PR[5]; for (int j = j0; j < j1; j++) for (int i = 0; i < gw; i++) { surfI(model, i * g * sx + ox, j * g * sy + oy, false, SP); projI(model, SP.X, PR); GX[(size_t)j * gw + i] = (float)PR[0]; GY[(size_t)j * gw + i] = (float)PR[1]; } });
  MX = Mat(H, W, CV_32F); MY = Mat(H, W, CV_32F);
  parRange(H, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { float* X = MX.ptr<float>(y); float* Y = MY.ptr<float>(y); const double fy = y / (double)g; const int j = std::min(gh - 2, (int)fy); const double ty = fy - j;
      for (int x = 0; x < W; x++) { const double fx = x / (double)g; const int i = std::min(gw - 2, (int)fx); const double tx = fx - i; const size_t a = (size_t)j * gw + i;
        const double w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        X[x] = (float)(GX[a] * w00 + GX[a + 1] * w10 + GX[a + gw] * w01 + GX[a + gw + 1] * w11);
        Y[x] = (float)(GY[a] * w00 + GY[a + 1] * w10 + GY[a + gw] * w01 + GY[a + gw + 1] * w11); } } });
}
static bool bil(const float* A, int W, int H, double x, double y, double& o) { if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return false; const int i = std::min(W - 2, (int)x), j = std::min(H - 2, (int)y); const double tx = x - i, ty = y - j; const size_t k = (size_t)j * W + i;
  o = A[k] * (1 - tx) * (1 - ty) + A[k + 1] * tx * (1 - ty) + A[k + W] * (1 - tx) * ty + A[k + W + 1] * tx * ty; return true; }
static Det scaleD(const Det& ds, double kx, double ky, bool up) {   // JS upD(작은 그림의 줄 → 큰 그림) · downD
  Det o = ds; o.xh = up ? ds.xh / ((kx + ky) / 2) : ds.xh * (kx + ky) / 2;
  auto f = [&](std::vector<Curve>& L, bool hor) { for (auto& g : L) { const double kp = hor ? kx : ky, kc = hor ? ky : kx;
      if (up) { for (double& v : g.p) v = (v + 0.5) / kp - 0.5; for (double& v : g.c) v = (v + 0.5) / kc - 0.5; if (g.hasBase) for (double& v : g.base) v = (v + 0.5) / kc - 0.5; }
      else { for (double& v : g.p) v = (v + 0.5) * kp - 0.5; for (double& v : g.c) v = (v + 0.5) * kc - 0.5; if (g.hasBase) for (double& v : g.base) v = (v + 0.5) * kc - 0.5; } } };
  f(o.rulesH, true); f(o.tlines, true); f(o.rulesV, false); f(o.rowlines, true); return o;
}

HybOut runScanHyb(const Mat& photo, const double corners[4][2], double longSide, const HybPre* pre, double f35) {
  HybOut R; typedef std::chrono::steady_clock CK; const auto T0 = CK::now(); auto since = [](CK::time_point t) { return std::chrono::duration<double, std::milli>(CK::now() - t).count(); };
  auto tmAdd = [&](const char* k, double v) { for (auto& e : R.tms) if (e.first == k) { e.second += v; return; } R.tms.push_back({k, v}); };
  const int PW = photo.cols, PH = photo.rows; const double cx = PW / 2.0, cy = PH / 2.0;
  const double f = f35 > 0 ? f35 / 43.27 * jsHypot(PW, PH) : 0.72 * std::max(PW, PH);
  const double *tl = corners[0], *tr = corners[1], *br = corners[2], *bl = corners[3]; auto dist = [](const double* a, const double* b) { return jsHypot(a[0] - b[0], a[1] - b[1]); };
  const double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2, sc = longSide / jsMax(w0, h0);
  int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  double M[9], Minv[9]; Mat warped;
  { std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)corners[i][0], (float)corners[i][1])); dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
    Mat Mp = getPerspectiveTransform(sp, dp), Mi = getPerspectiveTransform(dp, sp); for (int i = 0; i < 9; i++) { M[i] = ((const double*)Mp.data)[i]; Minv[i] = ((const double*)Mi.data)[i]; }
    warpPerspective(photo, warped, Mp, Size(W, H), INTER_CUBIC, BORDER_REPLICATE, Scalar()); }
  // 종이 색
  Scalar paper; { const uchar* BD = warped.data; const size_t N0 = (size_t)W * H; VD gs; for (size_t i = 0; i < N0; i += 13) gs.push_back(0.299 * BD[3 * i] + 0.587 * BD[3 * i + 1] + 0.114 * BD[3 * i + 2]);
    const double g60 = percentile256(gs, 60); VD pr, pg, pb; for (size_t i = 0, j = 0; i < N0; i += 13, j++) if (gs[j] > g60) { pr.push_back(BD[3 * i]); pg.push_back(BD[3 * i + 1]); pb.push_back(BD[3 * i + 2]); }
    paper = Scalar(percentile256(pr, 50), percentile256(pg, 50), percentile256(pb, 50), 255); }
  auto toPhotoPre = [&](double x, double y, double* o) { const double X = x + pre->trim, Y = y + pre->trim, w = pre->h[6] * X + pre->h[7] * Y + pre->h[8]; o[0] = (pre->h[0] * X + pre->h[1] * Y + pre->h[2]) / w * pre->k; o[1] = (pre->h[3] * X + pre->h[4] * Y + pre->h[5]) / w * pre->k; return true; };
  auto toPageM = [&](const double* q, double* o) { const double z = M[6] * q[0] + M[7] * q[1] + M[8]; o[0] = (M[0] * q[0] + M[1] * q[1] + M[2]) / z; o[1] = (M[3] * q[0] + M[4] * q[1] + M[5]) / z; };
  auto t = CK::now(); Det d = pre ? *pre->d : detect(warped); tmAdd("detect0", since(t)); warped.release();
  R.rows.push_back(stageRow(d)); const double xh = pre ? pre->d->xh * W / pre->W : d.xh;
  const size_t nR0 = d.rulesH.size() + d.rulesV.size(); double fullN = 0;
  auto look = [&](const Mat& img) { const double DS = 0.5; if (std::max(img.cols, img.rows) * DS < 900) return detect(img);
    Mat sm; resize(img, sm, Size((int)jsRound(img.cols * DS), (int)jsRound(img.rows * DS)), 0, 0, INTER_AREA); const double kx = (double)sm.cols / img.cols, ky = (double)sm.rows / img.rows; const Det ds = detect(sm);
    if (nR0 >= 3 && ds.rulesH.size() + ds.rulesV.size() < 0.8 * nR0) { fullN++; return detect(img); }
    return scaleD(ds, kx, ky, true); };
  auto toPhoto0 = [&](double x, double y, double* o) { const double z = Minv[6] * x + Minv[7] * y + Minv[8]; o[0] = (Minv[0] * x + Minv[1] * y + Minv[2]) / z; o[1] = (Minv[3] * x + Minv[4] * y + Minv[5]) / z; return true; };
  // 면 모형, 처음 자세는 네 모서리의 원근에서 (종이 단위 = 편 그림 화소)
  const double Wp = W - 1, Hp = H - 1, gd = 4.5, cap = std::sqrt(jsMin(1, 280 / ((W / (gd * xh)) * (H / (gd * xh)))));
  Model model; model.Wp = Wp; model.Hp = Hp; model.nu = (int)jsRound(clampd(cap * W / (gd * xh), 6, 16)); model.nv = (int)jsRound(clampd(cap * H / (gd * xh), 7, 22)); model.f = f; model.cx = cx; model.cy = cy; model.nc = model.nu * model.nv;
  model.A.assign(model.nc, 0.0); model.B.assign(model.nc, 0.0); model.Z.assign(model.nc, 0.0); model.Lt = Hp * 1.04;
  poseFromH(Minv, f, cx, cy, model.R, model.T);
  const double cw = 4; const std::vector<CornerObs> cornersObs = {{0, false, tl[0], tl[1], cw}, {Wp, false, tr[0], tr[1], cw}, {Wp, true, br[0], br[1], cw}, {0, true, bl[0], bl[1], cw}};
  FitOpt opt; opt.wIso = 20; opt.lam = 0.05; opt.iters = 25; opt.tol = 1e-3;
  std::vector<Obs> obs; VD kInit; int K = 0;
  if (pre) observations(d, toPhotoPre, [&](double x, double y, double* o) { double q[2]; toPhotoPre(x, y, q); toPageM(q, o); }, 3000, obs, kInit, K);
  else observations(d, toPhoto0, [](double x, double y, double* o) { o[0] = x; o[1] = y; }, 3000, obs, kInit, K);
  t = CK::now(); R.its[0] = fitFast(model, obs, cornersObs, K, kInit, opt); tmAdd("fit1", since(t));
  const double DS = 0.5; Mat photoH; double kpx = 1, kpy = 1;
  if (std::max(jsRound(model.Wp) + 1, jsRound(model.Hp) + 1) * DS >= 900) { t = CK::now(); resize(photo, photoH, Size((int)jsRound(PW * DS), (int)jsRound(PH * DS)), 0, 0, INTER_AREA); kpx = (double)photoH.cols / PW; kpy = (double)photoH.rows / PH; tmAdd("photoH", since(t)); }
  struct Grid { Mat MX, MY; int Wo = 0, Ho = 0, Wr = 0, Hr = 0; double kx = 1, ky = 1; }; Grid G;
  auto mapsAt = [&](bool full) { Grid g; const int Wo = (int)jsRound(model.Wp) + 1, Ho = (int)jsRound(model.Hp) + 1; g.Wo = Wo; g.Ho = Ho;
    if (full || photoH.empty()) { pageMaps(model, Wo, Ho, 1, 1, 0, 0, g.MX, g.MY); g.Wr = Wo; g.Hr = Ho; g.kx = 1; g.ky = 1; return g; }
    const int Wr = (int)jsRound(Wo * DS), Hr = (int)jsRound(Ho * DS); const double kx = (double)Wr / Wo, ky = (double)Hr / Ho;
    pageMaps(model, Wr, Hr, 1 / kx, 1 / ky, 0.5 / kx - 0.5, 0.5 / ky - 0.5, g.MX, g.MY); g.Wr = Wr; g.Hr = Hr; g.kx = kx; g.ky = ky; return g; };
  Mat lastFull;
  auto renderG = [&](bool viaFull) { Mat out;
    if (G.kx == 1) { remap(photo, out, G.MX, G.MY, INTER_CUBIC, BORDER_CONSTANT, paper); return out; }
    if (viaFull) { Mat A, B, fm; resize(G.MX, A, Size(G.Wo, G.Ho), 0, 0, INTER_LINEAR); resize(G.MY, B, Size(G.Wo, G.Ho), 0, 0, INTER_LINEAR);
      remap(photo, fm, A, B, INTER_CUBIC, BORDER_CONSTANT, paper); resize(fm, out, Size(G.Wr, G.Hr), 0, 0, INTER_AREA); lastFull = fm; return out; }
    Mat ax, ay; G.MX.convertTo(ax, CV_32F, kpx, 0.5 * kpx - 0.5); G.MY.convertTo(ay, CV_32F, kpy, 0.5 * kpy - 0.5);
    remap(photoH, out, ax, ay, INTER_CUBIC, BORDER_CONSTANT, paper); return out; };
  auto gridToFull = [&]() { lastFull.release(); if (G.kx == 1) return; Mat A, B; const int Wo = G.Wo, Ho = G.Ho; resize(G.MX, A, Size(Wo, Ho), 0, 0, INTER_LINEAR); resize(G.MY, B, Size(Wo, Ho), 0, 0, INTER_LINEAR);
    Grid g; g.MX = A; g.MY = B; g.Wo = Wo; g.Ho = Ho; g.Wr = Wo; g.Hr = Ho; g.kx = 1; g.ky = 1; G = g; };
  Mat cur;
  auto lookG = [&]() { if (G.kx == 1) return look(cur);
    const Det ds = detect(cur);
    if (nR0 >= 3 && ds.rulesH.size() + ds.rulesV.size() < 0.8 * nR0) { fullN++; gridToFull(); cur = renderG(false); return detect(cur); }
    return scaleD(ds, G.kx, G.ky, true); };
  auto toPhotoG = [&](double x, double y, double* o) { const double u = (x + 0.5) * G.kx - 0.5, v = (y + 0.5) * G.ky - 0.5; double a, b; if (!bil((const float*)G.MX.data, G.Wr, G.Hr, u, v, a)) return false; if (!bil((const float*)G.MY.data, G.Wr, G.Hr, u, v, b)) return false; o[0] = a; o[1] = b; return true; };
  t = CK::now(); G = mapsAt(false); cur = renderG(false); tmAdd("render1", since(t));
  { t = CK::now(); d = lookG(); tmAdd("detect2", since(t)); R.rows.push_back(stageRow(d));
    observations(d, toPhotoG, [](double x, double y, double* o) { o[0] = x; o[1] = y; }, 3000, obs, kInit, K);
    t = CK::now(); R.its[1] = fitFast(model, obs, cornersObs, K, kInit, opt); tmAdd("fit2", since(t));
    const bool wasFull = G.kx == 1; lastFull.release(); t = CK::now(); G = mapsAt(wasFull); cur = renderG(true); tmAdd("render2", since(t)); }
  W = G.Wo; H = G.Ho;
  t = CK::now(); d = lookG(); tmAdd("detectF", since(t)); R.rows.push_back(stageRow(d));
  // 2D 길의 도구로 다듬기(편 종이 위에서 줄 곧게), 그다음 세부 다듬기 - 격자 위에서
  struct Prev { bool has = false; Grid G; Mat cur, lastFull; Det d; } PV; bool keepPrev = false;
  auto apply = [&](const VF* dy, const VF* dx) { const int Wr = G.Wr, Hr = G.Hr; Mat rx(Hr, Wr, CV_32F), ry(Hr, Wr, CV_32F);
    parRange(Hr, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { float* RX = rx.ptr<float>(y); float* RY = ry.ptr<float>(y); const size_t i0 = (size_t)y * Wr; for (int x = 0; x < Wr; x++) { RX[x] = (float)(x + (dx ? (double)(*dx)[i0 + x] : 0.0)); RY[x] = (float)(y + (dy ? (double)(*dy)[i0 + x] : 0.0)); } } });
    Mat A2, B2; remap(G.MX, A2, rx, ry, INTER_LINEAR, BORDER_REPLICATE, Scalar()); remap(G.MY, B2, rx, ry, INTER_LINEAR, BORDER_REPLICATE, Scalar());
    if (keepPrev) { PV.has = true; PV.G = G; PV.cur = cur; PV.lastFull = lastFull; PV.d = d; lastFull = Mat(); } else lastFull.release();
    Grid g2 = G; g2.MX = A2; g2.MY = B2; G = g2; cur = renderG(true);
    const auto t1 = CK::now(); d = lookG(); tmAdd("detectP", since(t1)); R.rows.push_back(stageRow(d)); };
  auto onG = [&]() { return G.kx == 1 ? d : scaleD(d, G.kx, G.ky, false); }; auto pxG = [&]() { return (G.kx + G.ky) / 2; };
  int np = 0; bool worse = false;
  for (int it = 0; it < 4; it++) {
    const double b = worstOf(R.rows.back()), a = R.rows.size() > 1 ? worstOf(R.rows[R.rows.size() - 2]) : INFINITY;
    if (b <= 3 || (it >= 2 && b > 0.8 * a)) break;
    const Det g = onG(); std::vector<Curve> gh = g.rulesH; gh.insert(gh.end(), g.tlines.begin(), g.tlines.end()); VF dy, dx; const bool hy = fitSurface(gh, true, g.xh, G.Wr, G.Hr, pxG(), &dy, nullptr), hx = fitSurface(g.rulesV, false, g.xh, G.Wr, G.Hr, pxG(), &dx, nullptr);
    if (!hy && !hx) break; keepPrev = true; apply(hy ? &dy : nullptr, hx ? &dx : nullptr); keepPrev = false; np++;
    if (PV.has) { if (worstOf(R.rows.back()) > worstOf(R.rows[R.rows.size() - 2])) { G = PV.G; cur = PV.cur; lastFull = PV.lastFull; d = PV.d; PV = Prev(); R.rows.pop_back(); worse = true; break; } PV = Prev(); }
  }
  { t = CK::now(); const Det g = onG(); std::vector<Curve> gh = g.rulesH; const std::vector<Curve> ft = finishText(g.tlines); gh.insert(gh.end(), ft.begin(), ft.end()); gh.insert(gh.end(), g.rowlines.begin(), g.rowlines.end());
    VF dy, dx; const bool hy = localField(gh, true, g.xh, G.Wr, G.Hr, dy), hx = localField(g.rulesV, false, g.xh, G.Wr, G.Hr, dx); tmAdd("local", since(t));
    if (hy || hx) apply(hy ? &dy : nullptr, hx ? &dx : nullptr); }
  // 마지막 그림: 격자의 지도를 제 크기로, 사진에서 한 번 잘라 냄
  t = CK::now();
  if (G.kx != 1) { if (!lastFull.empty()) { cur = lastFull; lastFull = Mat(); } else { gridToFull(); cur = renderG(false); } }
  lastFull.release(); photoH.release(); tmAdd("renderF", since(t));
  const int trim = toInt32(0.004 * std::max(W, H)); { Mat base = cur(Rect(trim, trim, W - 2 * trim, H - 2 * trim)).clone(); cur = base; }
  W = cur.cols; H = cur.rows; const size_t N = (size_t)W * H;
  { Det o; o.xh = d.xh; o.rowlines = d.rowlines; auto cut = [&](const std::vector<Curve>& L, std::vector<Curve>& out) { for (auto& g : L) { Curve c; c.p = g.p; c.c = g.c; for (double& v : c.p) v = v - trim; for (double& v : c.c) v = v - trim; out.push_back(c); } };
    cut(d.rulesH, o.rulesH); cut(d.rulesV, o.rulesV); cut(d.tlines, o.tlines); d = o; }
  Mat gray; cvtColor(cur, gray, COLOR_RGB2GRAY); const VF bgg = background(gray, xh); R.ng.resize(N); normDiv(R.ng, gray.data, bgg, N);
  double black; if (!histPercentile(R.ng, [](float v) { return v < 0.75f; }, 8, black)) black = 0.3;
  R.tru = trueColor(cur, xh, black);
  if (fullN) tmAdd("full", fullN); if (worse) tmAdd("worse", 1); tmAdd("polishPasses", np); tmAdd("total", since(T0));
  // [수정] 화면에 그릴 종이 면의 그물
  { const double mx = jsMax(model.Wp, model.Hp); const int nu = (int)jsMax(5, jsRound(40 * model.Wp / mx)), nv = (int)jsMax(5, jsRound(40 * model.Hp / mx)); SurfP SP; double PR[5]; bool ok = true;
    auto at = [&](double s, double tt) { surfI(model, s, tt, false, SP); projI(model, SP.X, PR); if (!std::isfinite(PR[0]) || !std::isfinite(PR[1])) ok = false; return std::array<double, 2>{PR[0], PR[1]}; };
    for (int i = 1; i < nu; i++) { std::vector<std::array<double, 2>> l; for (int j = 0; j <= 24; j++) l.push_back(at((double)i / nu * model.Wp, (double)j / 24 * model.Hp)); R.net.push_back(l); R.netMj.push_back(i % 5 == 0); }
    for (int j = 1; j < nv; j++) { std::vector<std::array<double, 2>> l; for (int i = 0; i <= 24; i++) l.push_back(at((double)i / 24 * model.Wp, (double)j / nv * model.Hp)); R.net.push_back(l); R.netMj.push_back(j % 5 == 0); }
    R.hasNet = ok; if (!ok) { R.net.clear(); R.netMj.clear(); } }
  R.W = W; R.H = H; R.black = black; R.xh = xh; R.guides = d; return R;
}
}
