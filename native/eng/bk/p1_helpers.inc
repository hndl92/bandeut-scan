// ---- (scan3d.js 1489~1651, 2068) 쪽 펴기의 딸린 함수들: 글자 높이 · 줄 끝 따라가기 · 조각 잇기 · 줄 점 다시 재기 · 잔물결 · 한 면 맞춤
typedef std::array<double, 3> P3;   // 줄의 점 [x, y, 잉크 높이 e] - e 는 rawLine 이 낸 점에만(has3)
struct BRow {
  std::vector<P3> pts; bool has3 = false; double x0 = 0, x1 = 0, ym = 0; bool bad = false;
  bool hasHx = false; double hx = 0, dy = 0; bool hasDy = false;          // rowLetterH 의 글자 높이 · 줄 가운데 어긋남 (JS r.hx == null, r.dy || 0)
  double ey0 = 0, ey1 = 0, tx0 = 0, tx1 = 0; std::vector<P2> add; bool rule = false, weak = false; int joined = 0;
  double v = 0, lw = 0; VD w; std::vector<float> cv, cvS; bool hasCv = false;
  // (page2d 가 뒤에서 더 붙이는 값들은 p3 에서)
  int id = -1; bool hasV = false, hasRaw = false; double hraw = 0, raw0 = 0, raw1 = 0;   // (글 상자 찾기) 줄 번호 · 면 맞춤에서 v 를 받았는지 · 줄 찾기가 준 처음 끝
};
static bool solveN(std::vector<VD> M, const VD& B, VD& out) {   // JS solveN (null → false). M: n x n
  const int n = (int)B.size(); for (int i = 0; i < n; i++) M[i].push_back(B[i]);
  for (int c = 0; c < n; c++) { int p = c; for (int r = c + 1; r < n; r++) if (std::fabs(M[r][c]) > std::fabs(M[p][c])) p = r; std::swap(M[c], M[p]); const double v = M[c][c]; if (std::fabs(v) < 1e-12) return false;
    for (int r = 0; r < n; r++) if (r != c) { const double f = M[r][c] / v; for (int k = c; k <= n; k++) M[r][k] -= f * M[c][k]; } }
  out.resize(n); for (int i = 0; i < n; i++) out[i] = M[i][n] / M[i][i]; return true;
}
static double medOf(VD v) { return median(v); }
struct LetterH { double h, dy, raw; };
static LetterH rowLetterH(const BRow& r, const uint8_t* ink, int W, int H, double xh) {
  const int R = (int)jsRound(2.2 * xh); std::vector<float> prof(2 * R + 1, 0.f); const auto& P = r.pts; size_t k = 0;
  for (double x = jsMax(0, jsRound(r.x0)); x <= jsMin(W - 1, r.x1); x += 2) { while (P.size() >= 2 && k < P.size() - 2 && P[k + 1][0] < x) k++;
    const double y0 = jsRound(P.size() > 1 ? P[k][1] + (P[k + 1][1] - P[k][1]) * clampd((x - P[k][0]) / ((P[k + 1][0] - P[k][0]) != 0 ? (P[k + 1][0] - P[k][0]) : 1), 0, 1) : P[0][1]);
    for (int dy = -R; dy <= R; dy++) { const double y = y0 + dy; if (y >= 0 && y < H && ink[(size_t)y * W + (size_t)x]) prof[dy + R]++; } }
  const int c = (int)jsRound(0.7 * xh); int pi = R; for (int i = R - c; i <= R + c; i++) if (prof[i] > prof[pi]) pi = i; const double pk = prof[pi]; if (!pk) return {xh, 0, 0};
  int a = pi, b = pi; while (a > 0 && prof[a - 1] >= 0.3 * pk) a--; while (b < 2 * R && prof[b + 1] >= 0.3 * pk) b++;
  const double raw = b - a + 1; const bool open = a == 0 || b == 2 * R;
  return {!open && raw > 1.25 * xh ? raw : xh, open ? 0 : clampd((a + b) / 2.0 - R, -0.7 * xh, 0.7 * xh), open ? 0 : raw};
}
struct EndXY { double x, y; };
static EndXY followEnd(const BRow& r, int dir, const uint8_t* ink, const uint8_t* weak, int W, int H, double hx, double lim, std::vector<P2>* add) {
  const P3& e = dir < 0 ? r.pts.front() : r.pts.back(); const double x0 = jsRound(dir < 0 ? r.x0 : r.x1), half = 0.55 * hx, gmax = 1.2 * hx, sN = jsMax(3, 0.5 * hx), rdy = r.hasDy ? r.dy : 0;
  double last = x0, gap = 0, solid = 0, yc0 = e[1] + rdy, sx = 0, sy = 0, sn = 0;
  const auto& P = r.pts; std::vector<const P3*> near; for (auto& q : P) if (std::fabs(q[0] - x0) <= 8 * hx) near.push_back(&q); double s0 = 0;
  if (near.size() >= 4) { double mx = 0, my = 0; for (auto q : near) mx += (*q)[0]; mx = mx / near.size(); for (auto q : near) my += (*q)[1]; my = my / near.size(); double sxy = 0, sxx = 0; for (auto q : near) { sxy += ((*q)[0] - mx) * ((*q)[1] - my); sxx += jsPow((*q)[0] - mx, 2); } s0 = clampd(sxx ? sxy / sxx : 0, -0.15, 0.15); }
  const double y00 = yc0;
  for (double k = 1; k <= lim; k++) { const double x = x0 + dir * k; if (x < 0 || x >= W) break; double n = 0, nw = 0, m = 0, ys = 0;
    for (double y = jsMax(0, jsRound(yc0 - half)); y <= jsMin(H - 1, jsRound(yc0 + half)); y++) { m++; const size_t i = (size_t)y * W + (size_t)x; if (ink[i]) { n++; nw++; ys += y; } else if (weak && weak[i]) { nw++; ys += y; } }
    if (nw > 0.85 * m) { if (++solid > 0.3 * hx) break; continue; } else solid = 0;
    if (n || nw >= 2) { last = x; gap = 0; sx += x; sy += ys / nw; if (++sn >= sN) { const double py = sy / sn; if (add) add->push_back({sx / sn, py - rdy}); yc0 = 0.5 * yc0 + 0.5 * py; const double pr = y00 + s0 * dir * k, lm = 0.6 * hx + 0.12 * k; yc0 = clampd(yc0, pr - lm, pr + lm); sx = sy = sn = 0; } }
    else if (++gap > gmax) break; }
  return {last, yc0};
}
static void sortPts(std::vector<P3>& p) { std::stable_sort(p.begin(), p.end(), [](const P3& a, const P3& b) { return a[0] < b[0]; }); }
static double ymOf(const std::vector<P3>& p) { VD v; v.reserve(p.size()); for (auto& q : p) v.push_back(q[1]); return median(v); }
static int joinRowPieces(std::vector<BRow>& body) { int n = 0; const double gk = 1.2;
  auto yAt = [](const BRow& r, double x) { const auto& P = r.pts; const double d = r.hasDy ? r.dy : 0; if (x <= P[0][0]) return P[0][1] + d; if (x >= P.back()[0]) return P.back()[1] + d; size_t k = 0; while (P.size() >= 2 && k < P.size() - 2 && P[k + 1][0] < x) k++; const double dx = P[k + 1][0] - P[k][0]; return d + P[k][1] + (P[k + 1][1] - P[k][1]) * (x - P[k][0]) / (dx != 0 ? dx : 1); };
  for (bool again = true; again;) { again = false; std::stable_sort(body.begin(), body.end(), [](const BRow& a, const BRow& b) { return a.tx0 < b.tx0; });
    for (size_t i = 0; i < body.size() && !again; i++) for (size_t j = i + 1; j < body.size(); j++) { BRow& a = body[i]; BRow& b = body[j]; const double hx = jsMax(a.hx, b.hx);
        if (a.rule || b.rule || b.tx0 - a.tx1 > gk * hx) continue;
        const double xj = clampd(a.tx1, b.pts[0][0], b.pts.back()[0]); if (std::fabs((a.tx1 <= b.pts.back()[0] ? a.ey1 : yAt(a, xj)) - yAt(b, xj)) > 0.45 * hx) continue;
        const double sh = (b.hasDy ? b.dy : 0) - (a.hasDy ? a.dy : 0); for (auto q : b.pts) { q[1] = q[1] + sh; a.pts.push_back(q); } sortPts(a.pts); for (auto q : b.add) a.add.push_back({q[0], q[1] + sh});
        if (b.tx1 > a.tx1) { a.tx1 = b.tx1; a.ey1 = b.ey1; } a.x0 = jsMin(a.x0, b.x0); a.x1 = jsMax(a.x1, b.x1); a.hx = hx; a.ym = ymOf(a.pts); a.joined = (a.joined ? a.joined : 1) + (b.joined ? b.joined : 1);
        body.erase(body.begin() + j); n++; again = true; break; } }
  std::stable_sort(body.begin(), body.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; }); return n; }
struct RawLine { std::vector<P3> pts; bool has3 = false; double tx0, tx1; };
static RawLine rawLine(const BRow& r, const uint8_t* inkA, int W, int H, double xh) {
  const auto& P = r.pts; const double h = jsMax(2, jsRound(0.5 * xh)), half = 0.55 * xh; std::vector<P3> out;
  auto guide = [&](double x) { if (x <= P[0][0]) return P[0][1]; if (x >= P.back()[0]) return P.back()[1]; size_t k = 0; while (P.size() >= 2 && k < P.size() - 2 && P[k + 1][0] < x) k++; const double dx = P[k + 1][0] - P[k][0]; return P[k][1] + (P[k + 1][1] - P[k][1]) * (x - P[k][0]) / (dx != 0 ? dx : 1); };
  struct Cell { double n, m, y, e; };
  auto cell = [&](double x0, double yc) { double n = 0, ys = 0, m = 0, y0 = INFINITY, y1 = -INFINITY; const double ya = jsMax(0, jsRound(yc - half)), yb = jsMin(H - 1, jsRound(yc + half));
    for (double x = jsMax(0, x0); x < jsMin(W, x0 + h); x++) for (double y = ya; y <= yb; y++) { m++; if (inkA[(size_t)y * W + (size_t)x]) { n++; ys += y; if (y < y0) y0 = y; if (y > y1) y1 = y; } } return Cell{n, m, n ? ys / n : yc, n ? y1 - y0 + 1 : 0}; };
  for (double x = jsRound(r.x0); x + h <= r.x1; x += h) { const Cell c = cell(x, guide(x + h / 2)); if (c.n > 0.04 * c.m && c.n < 0.85 * c.m) out.push_back({x + h / 2, c.y, c.e}); }
  auto follow = [&](int dir) { double x = dir > 0 ? jsRound(r.x1) : jsRound(r.x0) - h, yc = guide(dir > 0 ? r.x1 : r.x0), gap = 0, last = dir > 0 ? r.x1 : r.x0;
    for (int k = 0; k < 8 && x >= 0 && x + h <= W; k++, x += dir * h) { const Cell c = cell(x, yc); if (c.n >= 0.85 * c.m) break;
      if (c.n > 0.04 * c.m) { out.push_back({x + h / 2, c.y, c.e}); yc = 0.5 * yc + 0.5 * c.y; last = dir > 0 ? x + h : x; gap = 0; } else if ((gap += h) > 0.9 * xh) break; }
    return last; };
  RawLine R; R.tx1 = follow(1); R.tx0 = follow(-1); sortPts(out);
  if (out.size() >= 4) { R.pts = out; R.has3 = true; } else { R.pts = P; R.has3 = r.has3; } return R;
}
static std::vector<P3> fullSize(const std::vector<P3>& P, bool has3) { if (P.empty() || !has3) return P; VD es; for (auto& q : P) if (q[2] > 0) es.push_back(q[2]); std::sort(es.begin(), es.end()); if (es.size() < 6) return P;
  const double me = es[(size_t)std::floor(0.6 * es.size())]; std::vector<P3> o; for (auto& q : P) if (q[2] >= 0.75 * me) o.push_back(q); return o; }
typedef std::function<double(double, double)> GFn;
struct Wave { int used = 0; double peak = 0; };
static Wave localWave(std::vector<BRow*>& body, const GFn& g, double gs, int nx, double xh) {
  const int mode = 3; const double hw = 1.5 * xh; std::vector<BRow*> rows = body; std::stable_sort(rows.begin(), rows.end(), [](const BRow* a, const BRow* b) { return a->v < b->v; });
  const float NaNf = std::nanf(""); std::vector<std::vector<float>> R;
  for (BRow* r : rows) { std::vector<P2> e; for (auto& q : fullSize(r->pts, r->has3)) { const double ev = q[1] - r->v - g(q[0], r->v); if (std::fabs(ev) < 0.8 * xh) e.push_back({q[0], ev}); } std::vector<float> out(nx, NaNf);
    if (e.size() < 6) { R.push_back(out); continue; } size_t a = 0, b = 0;
    for (int i = 0; i < nx; i++) { const double x = i * gs; if (x < e[0][0] || x > e.back()[0]) continue; while (a < e.size() && e[a][0] < x - hw) a++; while (b < e.size() - 1 && e[b + 1][0] <= x + hw) b++;
      if ((double)b - (double)a >= 3) { VD sl; for (size_t k = a; k <= b; k++) sl.push_back(e[k][1]); out[i] = (float)median(sl); } }
    const int sm = (int)jsMax(1, jsRound(1.0 * xh / gs)); std::vector<float> o2(nx, NaNf);
    for (int i = 0; i < nx; i++) { if (std::isnan(out[i])) continue; double s2 = 0, n = 0; for (int j = std::max(0, i - sm); j <= std::min(nx - 1, i + sm); j++) if (!std::isnan(out[j])) { s2 += out[j]; n++; } o2[i] = (float)(s2 / n); }
    int i0 = -1, i1 = -1; for (int i = 0; i < nx; i++) if (!std::isnan(o2[i])) { if (i0 < 0) i0 = i; i1 = i; }
    const int tp = (int)jsMax(1, jsRound(3 * xh / gs)); if (i0 >= 0) for (int k = 1; k <= tp; k++) { const double f = 1 - (double)k / (tp + 1); if (i0 - k >= 0) o2[i0 - k] = (float)(o2[i0] * f); if (i1 + k < nx) o2[i1 + k] = (float)(o2[i1] * f); }
    R.push_back(o2); }
  Wave Wv; double peak = 0; VD dv; for (size_t k = 1; k < rows.size(); k++) { const double d = rows[k]->v - rows[k - 1]->v; if (d > 0.5 * xh) dv.push_back(d); } const double sp = dv.size() ? median(dv) : 3 * xh;
  auto sgn = [](double v) { return v > 0 ? 1.0 : v < 0 ? -1.0 : v; };
  for (size_t k = 0; k < rows.size(); k++) { BRow* r = rows[k]; const auto& me = R[k];
    for (int i = 0; i < nx; i++) { const double m = me[i]; if (std::isnan(m)) continue; double w = m;
      if (mode == 1 || mode == 3) { auto near = [&](long j) { return j >= 0 && j < (long)R.size() && (mode == 1 || std::fabs(rows[j]->v - r->v) < 2.5 * sp); };
        VD nb; if (near((long)k - 1) && !std::isnan(R[k - 1][i])) nb.push_back(R[k - 1][i]); if (near((long)k + 1) && !std::isnan(R[k + 1][i])) nb.push_back(R[k + 1][i]); if (nb.empty()) continue;
        double n0 = nb[0]; for (size_t q = 1; q < nb.size(); q++) if (std::fabs(nb[q] - m) < std::fabs(n0 - m)) n0 = nb[q]; if (sgn(n0) != sgn(m)) continue; w = sgn(m) * jsMin(std::fabs(m), std::fabs(n0) * 1.5); }
      const double a0 = jsMin(std::fabs(w), 0.6 * xh) - 0.03 * xh; if (a0 <= 0) continue; w = sgn(w) * a0;
      r->cv[i] = (float)(r->cv[i] + w); Wv.used++; peak = jsMax(peak, std::fabs(w)); } }
  Wv.peak = jsToFixed(peak / xh, 2); return Wv;
}
static bool inFig(const std::vector<std::array<double, 4>>& F, double x, double y, double pad) { for (auto& f : F) if (x >= f[0] && x <= f[2] && y >= f[1] - pad && y <= f[3] + pad) return true; return false; }
static int figWeak(const std::vector<std::array<double, 4>>& F, std::vector<BRow>& body, double xh) { int n = 0; if (F.empty()) return 0;
  for (auto& f : F) { std::vector<BRow*> ins; for (auto& r : body) if (!r.rule && inFig({f}, (r.x0 + r.x1) / 2, r.ym, -0.5 * xh)) ins.push_back(&r); if (ins.empty()) continue; for (BRow* r : ins) { r->weak = true; n++; } } return n; }
// 쪽 전체의 글줄 모양을 매끈한 한 면으로: y = v + g(x, v)
struct SurfB { bool ok = false; GFn g, gC; double v0 = 0, v1 = 0; };
static SurfB fitSurfaceB(std::vector<BRow>& body, int W, int H, double xh, std::vector<BRow>* dropped = nullptr) {   // dropped: 여기서 빠진 줄(그때의 모습 그대로 - JS 는 같은 물건이 남아 있음)
  SurfB R; const double xc = W / 2.0, yc = H / 2.0; const int NV = 1, NK = 12;
  for (long i = (long)body.size() - 1; i >= 0 && body.size() > 6; i--) { const auto& P2v = body[i].pts; if (P2v.size() < 5) continue;
    std::vector<VD> A(3, VD(3, 0.0)); VD B3(3, 0.0); const double xm = (body[i].x0 + body[i].x1) / 2, sx = jsMax(1, (body[i].x1 - body[i].x0) / 2);
    for (auto& q : P2v) { const double u = (q[0] - xm) / sx, f[3] = {1, u, u * u}; for (int a = 0; a < 3; a++) { B3[a] += f[a] * q[1]; for (int b2 = 0; b2 < 3; b2++) A[a][b2] += f[a] * f[b2]; } }
    VD c3; if (!solveN(A, B3, c3)) continue; VD es; for (auto& q : P2v) { const double u = (q[0] - xm) / sx; es.push_back(std::fabs(q[1] - c3[0] - c3[1] * u - c3[2] * u * u)); }
    if (median(es) > 0.3 * xh) { if (dropped) dropped->push_back(body[i]); body.erase(body.begin() + i); } }
  if (body.size() < 3) return R;
  VD xsAll; for (auto& r : body) for (auto& q : r.pts) xsAll.push_back(q[0]); double mn = INFINITY, mx = -INFINITY; for (double v : xsAll) { mn = jsMin(mn, v); mx = jsMax(mx, v); } const double kxa = mn - 1, kxb = mx + 1;
  auto knots = std::make_shared<VD>(NK + 1); for (int i = 0; i <= NK; i++) (*knots)[i] = kxa + (kxb - kxa) * (0.5 - 0.5 * jsCos(3.141592653589793 * i / NK));
  const int nB = NK + 3, nT = nB * (NV + 1);
  auto bsp = [=](double x, VD& out) { const double xx = clampd(x, kxa, kxb); int s0 = 0; while (s0 < NK - 1 && xx > (*knots)[s0 + 1]) s0++;
    const double den = (*knots)[s0 + 1] - (*knots)[s0], t = (xx - (*knots)[s0]) / (den != 0 ? den : 1), t2 = t * t, t3 = t2 * t; out.assign(NK + 3, 0.0);
    out[s0] = jsPow(1 - t, 3) / 6; out[s0 + 1] = (3 * t3 - 6 * t2 + 4) / 6; out[s0 + 2] = (-3 * t3 + 3 * t2 + 3 * t + 1) / 6; out[s0 + 3] = t3 / 6; };
  auto b0 = std::make_shared<VD>(); bsp(xc, *b0);
  auto coef = std::make_shared<VD>(nT, 0.0); auto coefOK = std::make_shared<bool>(true);
  int s0b; { const double xx = clampd(xc, kxa, kxb); int s = 0; while (s < NK - 1 && xx > (*knots)[s + 1]) s++; s0b = s; }
  struct FB { int K[2 * 15 + 2]; double V[2 * 15 + 2]; int N = 0; };
  auto basisF = [=](double x, double v, FB& F) { const double V = (v - yc) / (H / 2.0), xx = clampd(x, kxa, kxb); int s0 = 0; while (s0 < NK - 1 && xx > (*knots)[s0 + 1]) s0++;
    const double den = (*knots)[s0 + 1] - (*knots)[s0], t = (xx - (*knots)[s0]) / (den != 0 ? den : 1), t2 = t * t, t3 = t2 * t, c[4] = {jsPow(1 - t, 3) / 6, (3 * t3 - 6 * t2 + 4) / 6, (-3 * t3 + 3 * t2 + 3 * t + 1) / 6, t3 / 6};
    const int lo = std::min(s0, s0b), hi = std::max(s0, s0b) + 3; F.N = 0;
    for (int i = lo; i <= hi; i++) { const double bi = i >= s0 && i <= s0 + 3 ? c[i - s0] : 0, f = bi - (*b0)[i]; F.K[F.N] = 2 * i; F.V[F.N++] = f; F.K[F.N] = 2 * i + 1; F.V[F.N++] = f * V; } };
  GFn g = [=](double x, double v) { if (*coefOK) { FB F; basisF(x, v, F); double s2 = 0; for (int n = 0; n < F.N; n++) s2 += (*coef)[F.K[n]] * F.V[n]; return s2; }
    VD bb; bsp(x, bb); const double V = (v - yc) / (H / 2.0); double s2 = 0; for (int i = 0; i < nB; i++) { const double f = bb[i] - (*b0)[i]; s2 += (*coef)[2 * i] * f; s2 += (*coef)[2 * i + 1] * (f * V); } return s2; };
  for (auto& r : body) { r.v = ymOf(r.pts); r.hasV = true; r.lw = jsPow(clampd((r.x1 - r.x0) / (0.6 * W), 0.1, 1), 2) / jsMax(1, r.pts.size() / 40.0) * (r.weak ? 0.1 : 1); r.w.assign(r.pts.size(), 1.0); }
  for (int it = 0; it < 6; it++) {
    std::vector<VD> A(nT, VD(nT, 0.0)); VD Bv(nT, 0.0); double wsum = 0; FB F;
    for (auto& r : body) for (size_t i = 0; i < r.pts.size(); i++) { const double w = r.w[i] * r.lw; if (!w) continue; wsum += w; basisF(r.pts[i][0], r.v, F); const double t = r.pts[i][1] - r.v;
      for (int p = 0; p < F.N; p++) { const double fa = F.V[p]; if (!fa) continue; const int a = F.K[p]; VD& Aa = A[a]; Bv[a] += w * fa * t; for (int q = 0; q < F.N; q++) Aa[F.K[q]] += w * fa * F.V[q]; } }
    const double lam = 0.02 * wsum / nB;
    for (int j = 0; j <= NV; j++) for (int i = 1; i < nB - 1; i++) { const int id[3] = {2 * (i - 1) + j, 2 * i + j, 2 * (i + 1) + j}; const double wv[3] = {1, -2, 1}, l2 = lam * (j ? 4 : 1);
      for (int a = 0; a < 3; a++) for (int b2 = 0; b2 < 3; b2++) A[id[a]][id[b2]] += l2 * wv[a] * wv[b2]; }
    for (int a = 0; a < nT; a++) A[a][a] += 1e-4 * wsum / nT;
    VD c2; if (!solveN(A, Bv, c2)) return R; *coef = c2; bool ok = true; for (double v : c2) if (!std::isfinite(v)) ok = false; *coefOK = ok;
    for (auto& r : body) { VD t; for (auto& q : r.pts) t.push_back(q[1] - g(q[0], r.v)); r.v = median(t); for (size_t i = 0; i < r.pts.size(); i++) { const double e = std::fabs(r.pts[i][1] - r.v - g(r.pts[i][0], r.v)); r.w[i] = e < 0.3 * xh ? 1 : e > 1.2 * xh ? 0 : 0.3 * xh / e; } }
    if (it == 2) for (long i = (long)body.size() - 1; i >= 0; i--) { BRow& r = body[i]; VD es; for (auto& q : r.pts) es.push_back(std::fabs(q[1] - r.v - g(q[0], r.v))); if (median(es) > 0.25 * xh && body.size() > 6) { if (dropped) dropped->push_back(r); body.erase(body.begin() + i); } }
  }
  double v0 = INFINITY, v1 = -INFINITY; for (auto& r : body) { v0 = jsMin(v0, r.v); v1 = jsMax(v1, r.v); } const double sp0 = (v1 - v0) / jsMax(1, (double)body.size() - 1);
  const double xa = percentile(xsAll, 0.5), xb = percentile(xsAll, 99.5), dx = 0.06 * W;
  R.g = g; R.gC = [=](double x, double v) { const double vv = clampd(v, v0 - 2 * sp0, v1 + 2 * sp0);
    if (x < xa) { const double a = g(xa, vv); return a + (a - g(xa + dx, vv)) / dx * (xa - x); }
    if (x > xb) { const double b = g(xb, vv); return b + (b - g(xb - dx, vv)) / dx * (x - xb); }
    return g(x, vv); };
  R.v0 = v0; R.v1 = v1; R.ok = true; return R;
}
static Mat upGrid(const std::vector<float>& G, int gw, int gh, int Wo, int Ho, double g2) {
  Mat g(gh, gw, CV_32F); memcpy(g.data, G.data(), (size_t)gw * gh * 4); Mat out; const double m[6] = {1 / g2, 0, 0, 0, 1 / g2, 0}; Mat M(2, 3, CV_64F, (void*)m);
  warpAffine(g, out, M, Size(Wo, Ho), INTER_LINEAR | WARP_INVERSE_MAP, BORDER_REPLICATE, Scalar()); return out;
}
