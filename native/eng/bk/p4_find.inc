// ---- (scan3d.js 1652~1664, 1741~2083) 책의 글 상자 찾기: D3.findBlock2d · blockRegion · bowOf · upsideScore
// 한 쪽에서 스캔할 구역(본문 + 머리말 · 쪽 번호 · 곁의 그림)을 찾음: 위 · 아래는 첫 줄 · 끝 줄이 휜 대로, 옆은 줄들의 시작 · 끝 바깥에 곧게. 글이 없는 쪽은 잉크를 감싼 네모, 빈 쪽은 없음.
static const int NSB = 24;
static void blockRegionQ(const Quad& q, double eL, double eR, double eT, double eB, Quad& quad, double* blk) {   // JS D3.blockRegion: 상자를 여백만큼 넓힌 네모 + 그 안에서 상자의 자리
  std::vector<Point2f> sp = {Point2f(0, 0), Point2f(1, 0), Point2f(1, 1), Point2f(0, 1)}, dp; for (int i = 0; i < 4; i++) dp.push_back(Point2f((float)q[i][0], (float)q[i][1]));
  Mat M = getPerspectiveTransform(sp, dp); const double* h = (const double*)M.data;
  auto at = [&](double u, double v) { const double z = h[6] * u + h[7] * v + h[8]; return P2{(h[0] * u + h[1] * v + h[2]) / z, (h[3] * u + h[4] * v + h[5]) / z}; };
  quad = Quad{at(-eL, -eT), at(1 + eR, -eT), at(1 + eR, 1 + eB), at(-eL, 1 + eB)}; const double wx = 1 + eL + eR, wy = 1 + eT + eB; if (blk) { blk[0] = eL / wx; blk[1] = eT / wy; blk[2] = (1 + eL) / wx; blk[3] = (1 + eT) / wy; }   // blk: x0 y0 x1 y1
}
static VD bowOf(const std::vector<P2>& pts) {   // 꺾은선이 두 끝을 이은 줄에서 벗어난 정도(고른 간격 25곳)
  const P2 a = pts.front(), b = pts.back(); double L = jsHypot(b[0] - a[0], b[1] - a[1]); if (!L) L = 1; const double tx = (b[0] - a[0]) / L, ty = (b[1] - a[1]) / L;
  std::vector<P2> pr; for (auto& p : pts) pr.push_back({((p[0] - a[0]) * tx + (p[1] - a[1]) * ty) / L, ((p[0] - a[0]) * -ty + (p[1] - a[1]) * tx) / L}); std::stable_sort(pr.begin(), pr.end(), [](const P2& u, const P2& v) { return u[0] < v[0]; }); VD out;
  for (int k = 0; k <= NSB; k++) { const double t = (double)k / NSB; size_t j = 0; while (pr.size() >= 2 && j < pr.size() - 2 && pr[j + 1][0] < t) j++; const P2 u = pr[j], v = j + 1 < pr.size() ? pr[j + 1] : u; const double f = v[0] > u[0] ? clampd((t - u[0]) / (v[0] - u[0]), 0, 1) : 0; out.push_back(jsToFixed(u[1] + (v[1] - u[1]) * f, 5)); }
  out[0] = 0; out[NSB] = 0; return out;
}
struct UpS { bool ok = false; double ratio = 0, upDn = 0, z = 0; int n = 0; };
static UpS upsideScore(const std::vector<BRow>& rows, const uint8_t* ink, int Wd, int Hd, double xh) {   // 글줄이 거꾸로인지의 점수(z > 0: 거꾸로) - 판정은 웹 쪽(orientNow)
  UpS R; auto cAt = [](const std::vector<P3>& P, double x) { if (x <= P[0][0]) return P[0][1]; if (x >= P.back()[0]) return P.back()[1]; size_t i = 0; while (P.size() >= 2 && i < P.size() - 2 && P[i + 1][0] < x) i++; const double dx = P[i + 1][0] - P[i][0]; return P[i][1] + (P[i + 1][1] - P[i][1]) * (x - P[i][0]) / (dx != 0 ? dx : 1); };
  VD tops, bots; double up = 0, dn = 0; const double step = jsMax(2, jsRound(0.5 * xh));
  for (auto& r : rows) { const auto& P = r.pts; if (P.size() < 4) continue;
    for (double x = jsRound(P[0][0]); x + step < P.back()[0]; x += step) { const double c = cAt(P, x + step / 2); bool ht = false; double t = 0, b = 0;
      for (double xx = x; xx < x + step; xx++) for (double y = jsRound(c - 1.2 * xh); y <= c + 1.2 * xh; y++) { { const double ix = y * Wd + xx; if (y < 0 || y >= Hd || ix < 0 || ix >= (double)Wd * Hd || !ink[(size_t)ix]) continue; } if (!ht || y < t) t = y; if (!ht || y > b) b = y; ht = true; const double dy = y - c; if (dy < -0.5 * xh) up++; else if (dy > 0.5 * xh) dn++; }
      if (ht) { tops.push_back((t - c) / xh); bots.push_back((b - c) / xh); } } }
  if (tops.size() < 40) return R;
  auto mad = [](const VD& v) { const double m = median(v); VD d; for (double q : v) d.push_back(std::fabs(q - m)); return median(d); };
  const double ratio = mad(tops) / jsMax(1e-3, mad(bots)), upDn = (up - dn) / jsMax(1, up + dn);
  R.ok = true; R.ratio = jsToFixed(ratio, 2); R.upDn = jsToFixed(upDn, 2); R.z = jsToFixed((ratio - 1.3) / 0.3 + (upDn - 0.5) / 0.2, 2); R.n = (int)tops.size(); return R;
}
// 결과는 웹의 것과 같은 모양의 JSON 글로 만듦(화면 쪽이 그대로 씀). 시험은 이 JSON 을 웹 결과와 값마다 견줌
struct JW { static std::string n(double x) { if (!std::isfinite(x)) return "null"; char b[40]; snprintf(b, sizeof b, "%.15g", x); if (strtod(b, nullptr) != x) snprintf(b, sizeof b, "%.17g", x); return b; }
  static std::string pt(const P2& p) { return "[" + n(p[0]) + "," + n(p[1]) + "]"; } static std::string pts(const std::vector<P2>& v) { std::string o = "["; for (size_t i = 0; i < v.size(); i++) { if (i) o += ','; o += pt(v[i]); } return o + "]"; }
  static std::string arr(const VD& v) { std::string o = "["; for (size_t i = 0; i < v.size(); i++) { if (i) o += ','; o += n(v[i]); } return o + "]"; } };
static std::string fx2(double v, int d) { char b[48]; snprintf(b, sizeof b, d == 0 ? "%.0f" : d == 1 ? "%.1f" : "%.2f", jsToFixed(v, d)); return b; }   // JS v.toFixed(d) 글
struct Blob { int x0, y0, x1, y1; double a; int c; bool edge = false; std::vector<P3> prof; double gs = 0, gn = 0; int off = -1; bool isPno = false; bool hasLv = false; double tLv = 0, bLv = 0; };

static FbOut findBlock2dI(const Mat& photoS, const Quad& quad, bool again, const FbHint& hint, double f35) {
  FbOut OUT; const int PW = photoS.cols, PH = photoS.rows; auto dist = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); }; const P2 tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
  double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2;
  { double cs[4][2]; for (int i = 0; i < 4; i++) { cs[i][0] = quad[i][0]; cs[i][1] = quad[i][1]; } double a; if (metricAspect(cs, PW, PH, f35, a)) { const double n = w0 / h0; if (a != 0 && a / n > 0.85 && a / n < 1.18) { const double s2 = std::sqrt(w0 * h0); w0 = s2 * std::sqrt(a); h0 = s2 / std::sqrt(a); } } }
  const double sc = 1600 / jsMax(w0, h0); const int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  double Hi[9]; Mat I1;
  { std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)quad[i][0], (float)quad[i][1])); dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
    Mat Mp = getPerspectiveTransform(sp, dp), Mi = getPerspectiveTransform(dp, sp); for (int i = 0; i < 9; i++) Hi[i] = ((const double*)Mi.data)[i]; warpPerspective(photoS, I1, Mp, Size(W, H), INTER_AREA, BORDER_REPLICATE, Scalar()); }
  auto toPh = [&](double x, double y) { const double z = Hi[6] * x + Hi[7] * y + Hi[8]; return P2{(Hi[0] * x + Hi[1] * y + Hi[2]) / z, (Hi[3] * x + Hi[4] * y + Hi[5]) / z}; };
  auto Pp = [&](double x, double y) { const P2 q = toPh(x, y); return P2{jsToFixed(q[0], 1), jsToFixed(q[1], 1)}; };
  bool inv = false; { Mat g0; cvtColor(I1, g0, COLOR_RGB2GRAY); VD sm; const size_t n = g0.total(); for (size_t i = 0; i < n; i += 97) sm.push_back(g0.data[i]); if (median(sm) < 110) { bitwise_not(I1, I1); inv = true; } }
  const Det d = detectBow(I1); const double xh = d.xh;
  Mat gray; cvtColor(I1, gray, COLOR_RGB2GRAY); if (!gray.isContinuous()) gray = gray.clone(); U8 weakU; const U8 inkU = inkMask(gray, xh, &weakU, 0.9); const uint8_t* inkA = inkU.data(); const uint8_t* weakA = weakU.data(); const uchar* grayA = gray.data; I1.release();
  std::vector<Blob> blobsAll;
  { const U8 dl = dilateR(inkU, W, H, (int)jsMax(3, jsRound(0.9 * xh)) | 1, (int)jsMax(3, jsRound(0.5 * xh)) | 1); Mat m(H, W, CV_8U, (void*)dl.data()), lab, st, ce; const int ncc = connectedComponentsWithStats(m, lab, st, ce, 8, CV_32S); const int* S = (const int*)st.data;
    const double bd = 0.02 * std::max(W, H), bdy = 0.035 * std::max(W, H);
    for (int c = 1; c < ncc; c++) { const int x = S[5 * c], y = S[5 * c + 1], w = S[5 * c + 2], h = S[5 * c + 3]; const double a = S[5 * c + 4];
      if (a < 0.3 * xh * xh) continue;
      if (x <= bd || y <= bdy || x + w >= W - bd || y + h >= H - bdy || a < 1.0 * xh * xh) { const double e2 = 0.004 * std::max(W, H); if (x > e2 && y > e2 && x + w < W - e2 && y + h < H - e2 && h <= 2.5 * xh && w <= 0.3 * W) { Blob b{x, y, x + w, y + h, a, c}; b.edge = true; blobsAll.push_back(b); } continue; }
      if (w > 0.9 * W || h > 0.9 * H || (h > 0.25 * H && w < 0.04 * W)) continue;
      blobsAll.push_back(Blob{x, y, x + w, y + h, a, c}); }
    std::vector<int> idx(ncc, -1); std::vector<std::vector<float>> tp(blobsAll.size()), bt(blobsAll.size());
    for (size_t i = 0; i < blobsAll.size(); i++) { Blob& b = blobsAll[i]; idx[b.c] = (int)i; const int n = (int)std::ceil(b.x1 / 8.0) - (int)std::floor(b.x0 / 8.0) + 1; tp[i].assign(n, INFINITY); bt[i].assign(n, -INFINITY); }
    for (int y = 0; y < H; y++) { const int* L = lab.ptr<int>(y); for (int x = 0; x < W; x++) { const int j = idx[L[x]]; if (j < 0) continue; Blob& b = blobsAll[j]; if (inkA[(size_t)y * W + x]) { b.gs += grayA[(size_t)y * W + x]; b.gn++; } const int k = (x >> 3) - (b.x0 >> 3); if (y < tp[j][k]) tp[j][k] = (float)y; if (y > bt[j][k]) bt[j][k] = (float)y; } }
    for (size_t i = 0; i < blobsAll.size(); i++) { Blob& b = blobsAll[i]; for (size_t k = 0; k < tp[i].size(); k++) if (std::isfinite(tp[i][k])) b.prof.push_back({(double)(((b.x0 >> 3) + (int)k) * 8 + 4), tp[i][k], bt[i][k]}); } }
  std::vector<Blob*> blobs, blobsA; for (auto& b : blobsAll) { blobsA.push_back(&b); if (!b.edge) blobs.push_back(&b); }
  struct RH { double x0, x1, y; }; std::vector<RH> RH0; for (auto& g : d.rulesH) { VD xs, ys; for (size_t i = 0; i < g.p.size(); i++) if (std::isfinite(g.p[i]) && std::isfinite(g.c[i])) { xs.push_back(g.p[i]); ys.push_back(g.c[i]); } if (xs.size() < 6) continue; double mn = INFINITY, mx = -INFINITY; for (double v : xs) { mn = jsMin(mn, v); mx = jsMax(mx, v); } RH0.push_back({mn, mx, median(ys)}); }
  std::vector<std::array<double, 4>> FIGS; for (Blob* b : blobs) { if (!(b->y1 - b->y0 >= 6 * xh && b->x1 - b->x0 >= 0.35 * W)) continue; bool any = false; for (auto& r : RH0) if (jsMin(r.x1, b->x1) - jsMax(r.x0, b->x0) >= 0.6 * (b->x1 - b->x0) && r.y > b->y0 - 1.5 * xh && r.y < b->y1 + 1.5 * xh) { any = true; break; } if (any) FIGS.push_back({(double)b->x0, (double)b->y0, (double)b->x1, (double)b->y1}); }
  auto boxJson = [&](double x0, double y0, double x1, double y1) { return JW::pts({Pp(x0, y0), Pp(x1, y0), Pp(x1, y1), Pp(x0, y1)}); };
  auto inkBox = [&](const std::string& why) {   // 이어지는 글이 없는 쪽: 잉크를 감싼 네모(없으면 빈 쪽)
    FbOut O; double ink = 0; for (Blob* b : blobs) ink = ink + b->a;
    if (blobs.empty() || ink < 3 * xh * xh) { std::vector<Blob*> mk; for (Blob* b : blobsA) if (b->a >= 0.6 * xh * xh && b->y1 - b->y0 >= 0.5 * xh && b->y1 - b->y0 <= 2.5 * xh && b->x1 - b->x0 <= 0.5 * W) mk.push_back(b);
      if (mk.size()) { const double pad = 0.6 * xh; double ax = INFINITY, bx = -INFINITY, ay = INFINITY, by = -INFINITY; for (Blob* b : mk) { ax = jsMin(ax, b->x0); bx = jsMax(bx, b->x1); ay = jsMin(ay, b->y0); by = jsMax(by, b->y1); }
        const double x0 = jsMax(1, ax - pad), x1 = jsMin(W - 2, bx + pad), y0 = jsMax(1, ay - pad), y1 = jsMin(H - 2, by + pad);
        O.hasQ = true; O.kind = "ink"; O.q = Quad{Pp(x0, y0), Pp(x1, y0), Pp(x1, y1), Pp(x0, y1)}; O.json = "{\"q\":" + boxJson(x0, y0, x1, y1) + ",\"bow\":null,\"kind\":\"ink\",\"mag\":[],\"why\":\"few marks " + std::to_string(mk.size()) + (why.size() ? " / " + why : "") + "\"}"; return O; } }
    if (blobs.empty() || ink < 3 * xh * xh) { double n = 0, m1 = 0, m2 = 0; for (double y = jsRound(0.1 * H); y < 0.9 * H; y += 7) for (double x = jsRound(0.1 * W); x < 0.9 * W; x += 7) { const double v = grayA[(size_t)y * W + (size_t)x]; n++; m1 += v; m2 += v * v; }
      const double sd = std::sqrt(jsMax(0, m2 / n - jsPow(m1 / n, 2))), mean = m1 / n;
      if (sd < 14 && mean > 120) { O.json = "{\"why\":\"blank" + (why.size() ? " / " + why : "") + "\"}"; return O; }
      O.hasQ = true; O.kind = "page"; O.q = quad; std::vector<P2> qq(quad.begin(), quad.end()); O.json = "{\"q\":" + JW::pts(qq) + ",\"bow\":null,\"kind\":\"page\",\"mag\":[],\"why\":\"picture (sd " + fx2(sd, 0) + ", mean " + fx2(mean, 0) + ")\"}"; return O; }
    const double pad = 0.6 * xh; double ax = INFINITY, bx = -INFINITY, ay = INFINITY, by = -INFINITY; for (Blob* b : blobs) { ax = jsMin(ax, b->x0); bx = jsMax(bx, b->x1); ay = jsMin(ay, b->y0); by = jsMax(by, b->y1); }
    const double x0 = jsMax(1, ax - pad), x1 = jsMin(W - 2, bx + pad), y0 = jsMax(1, ay - pad), y1 = jsMin(H - 2, by + pad);
    O.hasQ = true; O.kind = "ink"; O.q = Quad{Pp(x0, y0), Pp(x1, y0), Pp(x1, y1), Pp(x0, y1)}; O.json = "{\"q\":" + boxJson(x0, y0, x1, y1) + ",\"bow\":null,\"kind\":\"ink\",\"mag\":[],\"why\":\"" + why + "\"}"; return O; };
  // 글줄 조각 → 줄
  std::vector<BRow> segs; for (auto& g : d.tlines) { if (g.p.size() < 6) continue; BRow s; for (size_t i = 0; i < g.p.size(); i++) s.pts.push_back({g.p[i], g.c[i], 0}); sortPts(s.pts); s.x0 = s.pts.front()[0]; s.x1 = s.pts.back()[0]; s.ym = ymOf(s.pts); segs.push_back(s); }
  std::stable_sort(segs.begin(), segs.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; });
  std::vector<BRow> rows;
  auto joins = [&](const BRow& r, const BRow& sg) { const P3 *a = nullptr, *b = nullptr; if (sg.x0 >= r.x1 - 0.5 * xh) { a = &r.pts.back(); b = &sg.pts.front(); } else if (sg.x1 <= r.x0 + 0.5 * xh) { a = &sg.pts.back(); b = &r.pts.front(); } else return false; return (*b)[0] - (*a)[0] < 4 * xh && std::fabs((*b)[1] - (*a)[1]) < 0.4 * xh; };
  for (auto& sg : segs) { BRow* r0 = nullptr; for (auto& r : rows) if (std::fabs(r.ym - sg.ym) < 1.2 * xh && joins(r, sg)) { r0 = &r; break; } if (r0) { r0->pts.insert(r0->pts.end(), sg.pts.begin(), sg.pts.end()); sortPts(r0->pts); r0->x0 = jsMin(r0->x0, sg.x0); r0->x1 = jsMax(r0->x1, sg.x1); r0->ym = ymOf(r0->pts); } else rows.push_back(sg); }
  for (long i = (long)rows.size() - 1; i >= 0; i--) if (rows[i].ym < 0.035 * H || rows[i].ym > 0.965 * H) rows.erase(rows.begin() + i);
  typedef std::array<double, 2> YX;   // [y, x]
  auto longOf = [&](bool x1side) { std::vector<YX> o; for (auto& r : rows) if (r.x1 - r.x0 >= 0.15 * W) o.push_back({r.ym, x1side ? r.x1 : r.x0}); return o; };
  { const size_t nl = longOf(false).size(); if (nl < (size_t)(hint.has ? 3 : 5)) return inkBox("few lines " + std::to_string(nl)); }
  auto mode = [&](const VD& vals, double& mval, double& frac) { const double bw = 0.006 * W; std::vector<double> keys; std::map<double, double> h2; for (double v : vals) { const double k = jsRound(v / bw); if (!h2.count(k)) keys.push_back(k); h2[k] += 1; }
    double bk = 0, bn = -1; for (double k : keys) { const double nn = h2[k] + 0.5 * ((h2.count(k - 1) ? h2[k - 1] : 0) + (h2.count(k + 1) ? h2[k + 1] : 0)); if (nn > bn) { bn = nn; bk = k; } }
    VD near; for (double v : vals) if (std::fabs(v - bk * bw) <= 0.015 * W) near.push_back(v); mval = median(near); frac = (double)near.size() / vals.size(); };
  auto onLine = [&](const std::vector<YX>& pts, int outer, double& xo, double& fo) { const double tol = jsMax(1.0 * xh, 0.01 * W); VD ys; for (auto& q : pts) ys.push_back(q[0]); const double ym = median(ys); struct Cd { double n, x; }; std::vector<Cd> cands;
    for (size_t i = 0; i < pts.size(); i++) for (size_t j = i + 1; j < pts.size(); j++) { const double ya = pts[i][0], xa = pts[i][1], yb = pts[j][0], xb = pts[j][1]; if (std::fabs(yb - ya) < 0.1 * H) continue; const double b = (xb - xa) / (yb - ya); if (std::fabs(b) > 0.15) continue; const double a = xa - b * ya;
      double n = 0; for (auto& q : pts) if (std::fabs(q[1] - (a + b * q[0])) < tol) n++; cands.push_back({n, a + b * ym}); }
    if (cands.empty()) { VD xs; for (auto& q : pts) xs.push_back(q[1]); xo = median(xs); fo = 0; return; }
    double nb = -INFINITY; for (auto& c : cands) nb = jsMax(nb, c.n); std::vector<Cd> ok; for (auto& c : cands) if (c.n >= 0.6 * nb) ok.push_back(c);
    std::stable_sort(ok.begin(), ok.end(), [outer](const Cd& p2, const Cd& q2) { const double a = outer * (q2.x - p2.x); if (a != 0) return a < 0; return q2.n - p2.n < 0; });
    xo = ok[0].x; fo = nb / pts.size(); };
  auto notBlock = [&](double fl, double fr, double Lx, double Rx) { return hint.has ? (jsMax(fl, fr) < 0.25 || jsMin(fl, fr) < 0.12 || Rx - Lx < 0.3 * W) : (jsMax(fl, fr) < 0.35 || jsMin(fl, fr) < 0.2 || Rx - Lx < 0.4 * W); };
  auto sidesOf = [&](double& Lx, double& fl, double& Rx, double& fr) { const std::vector<YX> a0 = longOf(false), a1 = longOf(true); onLine(a0, -1, Lx, fl); onLine(a1, 1, Rx, fr); VD v0, v1; for (auto& q : a0) v0.push_back(q[1]); for (auto& q : a1) v1.push_back(q[1]); double a, b, c, e; mode(v0, a, b); mode(v1, c, e); if (b > fl) { Lx = a; fl = b; } if (e > fr) { Rx = c; fr = e; } };
  double Lx, fl, Rx, fr; sidesOf(Lx, fl, Rx, fr);
  if (notBlock(fl, fr, Lx, Rx)) return inkBox("not a text block (" + fx2(fl, 2) + ", " + fx2(fr, 2) + ", w " + fx2((Rx - Lx) / W, 2) + ")");
  int joinN = 0; VD hxs;
  { for (auto& r : rows) { const LetterH m = rowLetterH(r, inkA, W, H, xh); r.hx = m.h; r.dy = m.dy; r.hasHx = r.hasDy = true; r.hraw = m.raw; std::vector<P2> add;
      const EndXY a = followEnd(r, -1, inkA, weakA, W, H, r.hx, jsMax(4 * r.hx, r.x0 - (Lx - 0.06 * W)), &add), b = followEnd(r, 1, inkA, weakA, W, H, r.hx, jsMax(4 * r.hx, Rx + 0.06 * W - r.x1), &add);
      r.tx0 = jsMin(r.x0, a.x); r.tx1 = jsMax(r.x1, b.x); r.ey0 = a.y; r.ey1 = b.y; r.add = add; r.raw0 = r.x0; r.raw1 = r.x1; r.hasRaw = true; }
    joinN = joinRowPieces(rows);
    for (auto& r : rows) { if (r.add.size()) { for (auto& q : r.add) r.pts.push_back({q[0], q[1], 0}); sortPts(r.pts); } r.x0 = jsMin(r.x0, r.tx0); r.x1 = jsMax(r.x1, r.tx1); }
    if (longOf(false).size() >= (size_t)(hint.has ? 3 : 5)) { double L2, f2, R2, g2; sidesOf(L2, f2, R2, g2); if (!notBlock(f2, g2, L2, R2)) { Lx = L2; Rx = R2; fl = f2; fr = g2; } } }
  if (Lx > 1.5 * xh && Rx < W - 1 - 1.5 * xh) for (auto& r : rows) { if (!r.hasRaw) continue;
      if (r.x0 < Lx - 0.03 * W && r.x0 <= xh && r.raw0 >= Lx - 0.03 * W && r.x1 - r.raw0 >= 0.15 * W) { std::vector<P3> np; for (auto& q : r.pts) if (q[0] >= Lx - 0.5 * xh) np.push_back(q); r.pts = np; r.x0 = r.tx0 = jsMin(r.raw0, Lx); }
      if (r.x1 > Rx + 0.03 * W && r.x1 >= W - 1 - xh && r.raw1 <= Rx + 0.03 * W && r.raw1 - r.x0 >= 0.15 * W) { std::vector<P3> np; for (auto& q : r.pts) if (q[0] <= Rx + 0.5 * xh) np.push_back(q); r.pts = np; r.x1 = r.tx1 = jsMax(r.raw1, Rx); } }
  for (size_t i = 0; i < rows.size(); i++) rows[i].id = (int)i;
  std::vector<BRow> body; for (auto& r : rows) if (r.x0 >= Lx - 0.03 * W && r.x1 <= Rx + 0.03 * W && r.x1 - r.x0 >= 0.05 * W) body.push_back(r); std::stable_sort(body.begin(), body.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; });
  if (body.size() < 4) return inkBox("few body lines");
  auto side = [&](const std::vector<YX>& pts, double fb, double* o) { bool hb = false; std::vector<YX> binl;
    for (size_t i = 0; i < pts.size(); i++) for (size_t j = i + 1; j < pts.size(); j++) { const double ya = pts[i][0], xa = pts[i][1], yb = pts[j][0], xb = pts[j][1]; if (std::fabs(yb - ya) < 0.15 * H) continue; const double b = (xb - xa) / (yb - ya), a = xa - b * ya; if (std::fabs(b) > 0.06) continue;
      std::vector<YX> inl; for (auto& q : pts) if (std::fabs(q[1] - (a + b * q[0])) < 0.4 * xh) inl.push_back(q); if (!hb || inl.size() > binl.size()) { hb = true; binl = inl; } }
    if (!hb || binl.size() < 3) { o[0] = fb; o[1] = 0; return; }
    const double n = binl.size(); double my = 0, mx = 0; for (auto& q : binl) my += q[0]; my = my / n; for (auto& q : binl) mx += q[1]; mx = mx / n; double sxy = 0, syy = 0; for (auto& q : binl) { sxy += (q[0] - my) * (q[1] - mx); syy += jsPow(q[0] - my, 2); }
    const double b = clampd(syy ? sxy / syy : 0, -0.06, 0.06); o[0] = mx - b * my; o[1] = b; };
  auto nearS = [&](const std::vector<YX>& pts, double fb) { std::vector<YX> p2; for (auto& q : pts) if (std::fabs(q[1] - fb) < 0.06 * W) p2.push_back(q); return p2.size() >= 3 ? p2 : pts; };
  double sl[2], sr[2]; { std::vector<YX> a, b; for (auto& r : body) { a.push_back({r.ym, r.x0}); b.push_back({r.ym, r.x1}); } side(nearS(a, Lx), Lx, sl); side(nearS(b, Rx), Rx, sr); }
  for (auto& r : body) hxs.push_back(r.hx);
  for (auto& r : body) { const bool big = r.hx > xh; RawLine rl; if (big) { BRow t2 = r; for (auto& q : t2.pts) q[1] = q[1] + r.dy; rl = rawLine(t2, inkA, W, H, r.hx); } else rl = rawLine(r, inkA, W, H, xh); r.pts = rl.pts; r.has3 = rl.has3; r.tx0 = jsMin(r.tx0, rl.tx0); r.tx1 = jsMax(r.tx1, rl.tx1); }
  // 글이 쪽의 옆(위 · 아래)에 닿음(가운데 줄이 글 안으로 조금 들어옴): 그쪽을 넓혀 다시 봄
  if (!again) { VD t0, t1; for (auto& r : body) { t0.push_back(r.tx0); t1.push_back(r.tx1); } const double eL = percentile(t0, 10) < 1.5 * xh ? 0.06 : 0, eR = percentile(t1, 90) > W - 1 - 1.5 * xh ? 0.06 : 0, eT = body.front().ym < 2.5 * xh ? 0.04 : 0, eB = body.back().ym > H - 1 - 2.5 * xh ? 0.04 : 0;
    if (eL || eR || eT || eB) { Quad q2; blockRegionQ(quad, eL, eR, eT, eB, q2, nullptr); FbOut f2 = findBlock2dI(photoS, q2, true, FbHint(), f35); if (f2.hasQ) { f2.json.insert(f2.json.size() - 1, ",\"widened\":" + JW::arr({eL, eR, eT, eB})); return f2; } } }
  // 머리말 · 꼬리말(본문에서 떨어진 줄)은 옆선을 정하지 않음
  std::set<int> apart; { std::vector<const BRow*> bs; for (auto& r : body) bs.push_back(&r); std::stable_sort(bs.begin(), bs.end(), [](const BRow* a, const BRow* b) { return a->ym < b->ym; }); VD gaps; for (size_t i = 1; i < bs.size(); i++) gaps.push_back(bs[i]->ym - bs[i - 1]->ym); double md = median(gaps); if (!md || md != md) md = 2 * xh;
    const long lim = std::min(2L, (long)bs.size() - 4);
    for (long i = 0; i < lim && gaps[i] > 1.8 * md; i++) apart.insert(bs[i]->id);
    for (long i = (long)bs.size() - 1, k = 0; k < lim && gaps[i - 1] > 1.8 * md; i--, k++) apart.insert(bs[i]->id); }
  std::string refJson; double exL = NAN, exR = NAN;
  { std::vector<BRow*> lg; for (auto& r : body) if (r.tx1 - r.tx0 > 0.15 * W && !apart.count(r.id)) lg.push_back(&r); const double allow = jsMax(1, jsRound(0.05 * lg.size()));
    double xs; { VD hv; for (BRow* r : lg) hv.push_back(r->hx ? r->hx : xh); double m = hv.size() ? median(hv) : NAN; if (!(m == m) || !m) m = xh; xs = jsMax(xh, m); }
    struct Ref { double ym, tx0, tx1; }; std::vector<Ref> refs; struct Slp { double b, mx, len; }; std::vector<Slp> slopes;
    for (auto& g : d.rulesH) { if (g.p.size() < 6) continue; std::vector<P2> o; for (size_t i = 0; i < g.p.size(); i++) if (std::isfinite(g.p[i]) && std::isfinite(g.c[i])) o.push_back({g.p[i], g.c[i]}); std::stable_sort(o.begin(), o.end(), [](const P2& a, const P2& b) { return a[0] < b[0]; }); if (o.size() < 6) continue;
      VD ys; for (auto& q : o) ys.push_back(q[1]); const double x0 = o.front()[0], x1 = o.back()[0], ym = median(ys); if (x1 - x0 < 0.5 * (Rx - Lx) || ym < 0.035 * H || ym > 0.965 * H) continue; refs.push_back({ym, x0, x1}); }
    for (auto& g : d.rulesV) { if (g.p.size() < 6) continue; std::vector<P2> o; for (size_t i = 0; i < g.p.size(); i++) if (std::isfinite(g.p[i]) && std::isfinite(g.c[i])) o.push_back({g.p[i], g.c[i]}); std::stable_sort(o.begin(), o.end(), [](const P2& a, const P2& b) { return a[0] < b[0]; }); if (o.size() < 6 || o.back()[0] - o.front()[0] < 0.12 * H) continue;
      double my = 0, mx = 0; for (auto& q : o) my += q[0]; my = my / o.size(); for (auto& q : o) mx += q[1]; mx = mx / o.size(); double sxy = 0, syy = 0; for (auto& q : o) { sxy += (q[0] - my) * (q[1] - mx); syy += jsPow(q[0] - my, 2); }
      const double b = syy ? sxy / syy : 0; if (mx > Lx - 0.06 * W && mx < Rx + 0.06 * W && std::fabs(b) <= 0.1) slopes.push_back({b, mx, o.back()[0] - o.front()[0]}); }
    double used[2] = {0, 0}; std::string vref, shortJ; auto keyOf = [](const BRow* r, int key) { return key ? r->tx1 : r->tx0; }; auto keyR = [](const Ref& r, int key) { return key ? r.tx1 : r.tx0; };
    struct Ln { bool has = false; double on = 0, onT = 0, onR = 0; int kind = 0; double c[2] = {0, 0}; };
    auto supportLine = [&](int key, int dir, double* o) { Ln best;
      auto tryLine = [&](double a0, double sl2, int kind) { double out = 0, on = 0, onR = 0; for (BRow* r : lg) { const double dd = dir * (keyOf(r, key) - a0 - sl2 * r->ym); if (dd > 0.6 * xs) out++; else if (dd > -0.8 * xs) on++; }
        if (out > allow || !on) return; for (auto& r : refs) if (std::fabs(keyR(r, key) - a0 - sl2 * r.ym) < 0.8 * xs) onR++;
        if (!best.has || on + onR > best.on) { best.has = true; best.on = on + onR; best.onT = on; best.onR = onR; best.kind = kind; best.c[0] = a0; best.c[1] = sl2; } };
      const double mid = (Lx + Rx) / 2; VD svS, svAll; for (auto& q : slopes) { svAll.push_back(q.b); if (q.len >= 0.15 * H && (dir < 0 ? q.mx < mid : q.mx > mid)) svS.push_back(q.b); } const bool hasRef = svS.size() > 0; const double refS = hasRef ? median(svS) : 0;
      Ln bestP;
      for (size_t i = 0; i < lg.size(); i++) for (size_t j = i + 1; j < lg.size(); j++) { const BRow* a = lg[i]; const BRow* b = lg[j]; if (std::fabs(b->ym - a->ym) < 0.25 * H) continue;
        const double sl2 = (keyOf(b, key) - keyOf(a, key)) / (b->ym - a->ym); if (std::fabs(sl2) > 0.1) continue; tryLine(keyOf(a, key) - sl2 * a->ym, sl2, 0);
        if (hasRef && std::fabs(sl2 - refS) <= 0.012) { const Ln keep = best; best = bestP; tryLine(keyOf(a, key) - sl2 * a->ym, sl2, 0); bestP = best; best = keep; } }
      if (hasRef) { const Ln keep = best; best = bestP; for (BRow* a : lg) tryLine(keyOf(a, key) - refS * a->ym, refS, 2); bestP = best; best = keep;
        if (bestP.has && bestP.on >= 3 && (!best.has || bestP.on >= 0.6 * best.on) && !(best.has && std::fabs(best.c[1] - refS) <= 0.012)) { used[dir < 0 ? 0 : 1] = -3; vref += std::string(vref.size() ? "," : "") + "[" + JW::n(dir) + "," + JW::n(jsToFixed(refS, 4)) + "," + (best.has ? JW::n(jsToFixed(best.c[1], 4)) : "null") + "," + JW::n(bestP.on) + "," + JW::n(best.has ? best.on : 0) + "]"; o[0] = bestP.c[0]; o[1] = bestP.c[1]; return true; } }
      if (best.has && best.on >= 3) { if (best.onR) used[dir < 0 ? 0 : 1] = best.onR; o[0] = best.c[0]; o[1] = best.c[1]; return true; }
      best = Ln(); VD smed; if (hasRef) smed.push_back(refS); else if (svAll.size()) smed.push_back(median(svAll)); else smed.push_back(0); for (double sl2 : smed) for (BRow* a : lg) tryLine(keyOf(a, key) - sl2 * a->ym, sl2, svAll.size() ? 2 : 1);
      if (best.has && best.onT >= jsMin(3, (double)lg.size()) && best.on >= 3) { used[dir < 0 ? 0 : 1] = -best.kind; o[0] = best.c[0]; o[1] = best.c[1]; return true; }
      return false; };
    const double bdE = 1.5 * xs; auto isEdge = [&](const BRow* r, int key) { return key == 0 ? r->tx0 <= bdE : r->tx1 >= W - 1 - bdE; };
    auto lsq = [&](const std::vector<BRow*>& T, int key, double sl0, double* o) { const double n = T.size(); double my = 0, mx = 0; for (BRow* r : T) my += r->ym; my = my / n; for (BRow* r : T) mx += keyOf(r, key); mx = mx / n; double sxy = 0, syy = 0; for (BRow* r : T) { sxy += (r->ym - my) * (keyOf(r, key) - mx); syy += jsPow(r->ym - my, 2); } const double bb = syy ? clampd(sxy / syy, -0.1, 0.1) : sl0; o[0] = mx - bb * my; o[1] = bb; };
    auto groupOf = [&](int key, int dir, bool outer, double* o) { std::vector<BRow*> L; for (BRow* r : lg) if (!isEdge(r, key)) L.push_back(r); bool hob = false; std::vector<BRow*> obT; double obSl = 0;
      for (size_t i = 0; i < L.size(); i++) for (size_t j = i + 1; j < L.size(); j++) { const BRow* a = L[i]; const BRow* b = L[j]; if (std::fabs(b->ym - a->ym) < 0.25 * H) continue;
        const double sl2 = (keyOf(b, key) - keyOf(a, key)) / (b->ym - a->ym); if (std::fabs(sl2) > 0.1) continue; const double a0 = keyOf(a, key) - sl2 * a->ym; double out = 0; std::vector<BRow*> T;
        for (BRow* r : L) { const double dd = dir * (keyOf(r, key) - a0 - sl2 * r->ym); if (dd > 0.6 * xs) out++; else if (std::fabs(dd) <= 0.35 * xs) T.push_back(r); }
        if ((outer && out > allow) || T.size() < 3) continue; double mn = INFINITY, mx = -INFINITY; for (BRow* r : T) { mn = jsMin(mn, r->ym); mx = jsMax(mx, r->ym); } if (mx - mn < 0.25 * H) continue;
        if (!hob || T.size() > obT.size() || (T.size() == obT.size() && std::fabs(sl2) < std::fabs(obSl))) { hob = true; obT = T; obSl = sl2; } }
      if (!hob) return false; lsq(obT, key, obSl, o); return true; };
    auto shortOf = [&](int key, int dir, const double* other, double* o) { std::vector<BRow*> L; for (BRow* r : lg) if (!isEdge(r, key)) L.push_back(r); if (L.size() < 2) return false;
      const double mid = (Lx + Rx) / 2; VD sv; for (auto& q : slopes) if (q.len >= 0.15 * H && (dir < 0 ? q.mx < mid : q.mx > mid)) sv.push_back(q.b); double inner[2]; const bool hin = groupOf(key, dir, false, inner);
      struct Src { double b; int k; }; std::vector<Src> src; if (sv.size()) src.push_back({median(sv), 1}); if (other) src.push_back({other[1], 2}); if (hin) src.push_back({inner[1], 3}); src.push_back({0, 4});
      for (auto& sb : src) { const double b = sb.b; VD v; for (BRow* r : L) v.push_back(keyOf(r, key) - b * r->ym); std::stable_sort(v.begin(), v.end(), [dir](double p2, double q2) { return dir < 0 ? p2 < q2 : q2 < p2; }); const double a0 = v[(size_t)jsMin((double)v.size() - 1, allow)];
        int nT = 0; for (BRow* r : L) if (std::fabs(keyOf(r, key) - a0 - b * r->ym) <= 0.35 * xs) nT++; if (nT >= 2) { shortJ += std::string(shortJ.size() ? "," : "") + "[" + JW::n(dir) + "," + JW::n(sb.k) + "," + JW::n(nT) + "," + JW::n(jsToFixed(b, 4)) + "]"; o[0] = a0; o[1] = b; return true; } }
      return false; };
    double nl[2], nr[2], gl[2], gr[2]; const bool hgl = groupOf(0, -1, true, gl), hgr = groupOf(1, 1, true, gr); bool hnl = hgl, hnr = hgr; if (hgl) { nl[0] = gl[0]; nl[1] = gl[1]; } else hnl = shortOf(0, -1, hgr ? gr : nullptr, nl); if (hgr) { nr[0] = gr[0]; nr[1] = gr[1]; } else hnr = shortOf(1, 1, hgl ? gl : nullptr, nr);
    const std::string outerJ = "[" + JW::n(hgl ? 1 : hnl ? 2 : 0) + "," + JW::n(hgr ? 1 : hnr ? 2 : 0) + "]";
    if (hnl) for (BRow* r : lg) if (isEdge(r, 0)) { exL = bdE; break; } if (hnr) for (BRow* r : lg) if (isEdge(r, 1)) { exR = W - 1 - bdE; break; }
    if (!hnl) hnl = supportLine(0, -1, nl); if (!hnr) hnr = supportLine(1, 1, nr); if (hnl) { sl[0] = nl[0]; sl[1] = nl[1]; } if (hnr) { sr[0] = nr[0]; sr[1] = nr[1]; }
    refJson = "{\"refs\":" + JW::n((double)refs.size()) + ",\"slopes\":" + JW::n((double)slopes.size()) + ",\"used\":[" + JW::n(used[0]) + "," + JW::n(used[1]) + "]" + (vref.size() ? ",\"vref\":[" + vref + "]" : "") + (shortJ.size() ? ",\"short\":[" + shortJ + "]" : "") + ",\"outer\":" + outerJ + "}"; }
  double offL, offR; { VD a, b; for (auto& r : body) { if (!(exL == exL) || r.tx0 > exL) a.push_back(sl[0] + sl[1] * r.ym - r.tx0); if (!(exR == exR) || r.tx1 < exR) b.push_back(r.tx1 - sr[0] - sr[1] * r.ym); }
    if (a.empty()) for (auto& r : body) a.push_back(sl[0] + sl[1] * r.ym - r.tx0); if (b.empty()) for (auto& r : body) b.push_back(r.tx1 - sr[0] - sr[1] * r.ym);
    offL = clampd(percentile(a, 95), 0, 2.5 * xh) + 0.4 * xh; offR = clampd(percentile(b, 95), 0, 2.5 * xh) + 0.4 * xh; }
  const double offL0 = offL, offR0 = offR; auto fL = [&](double y) { return sl[0] + sl[1] * y - offL; }; auto fR = [&](double y) { return sr[0] + sr[1] * y + offR; };
  { std::vector<const BRow*> bs; for (auto& r : body) bs.push_back(&r); std::stable_sort(bs.begin(), bs.end(), [](const BRow* a, const BRow* b) { return a->ym < b->ym; }); VD dd; for (size_t i = 1; i < bs.size(); i++) { const double v = bs[i]->ym - bs[i - 1]->ym; if (v > 0.6 * xh) dd.push_back(v); } double spb = dd.size() ? median(dd) : NAN; if (!(spb == spb) || !spb) spb = 2.5 * xh; std::vector<BRow> add;
    for (auto& g : d.rulesH) { if (g.p.size() < 6) continue; std::vector<P3> o; for (size_t i = 0; i < g.p.size(); i++) if (std::isfinite(g.p[i]) && std::isfinite(g.c[i])) o.push_back({g.p[i], g.c[i], 0}); sortPts(o); if (o.size() < 6) continue;
      const double x0 = o.front()[0], x1 = o.back()[0], ym = ymOf(o), xm = (x0 + x1) / 2;
      if (x1 - x0 < 0.3 * (Rx - Lx) || x0 < Lx - 0.06 * W || x1 > Rx + 0.06 * W || ym < 0.035 * H || ym > 0.965 * H) continue;
      bool inB = false; for (Blob* b : blobs) if (b->a >= 3 * xh * xh && xm >= b->x0 && xm <= b->x1 && ym >= b->y0 - 0.5 * xh && ym <= b->y1 + 0.5 * xh) { inB = true; break; } if (!inB) continue;
      bool dup = false; for (auto& r : add) if (std::fabs(r.ym - ym) < 0.6 * xh) dup = true; if (dup) continue;
      { std::vector<BRow*> nearR; for (auto& r : body) if (!r.rule && std::fabs(r.ym - ym) < 0.7 * spb && jsMin(r.x1, x1) - jsMax(r.x0, x0) > 0) nearR.push_back(&r); if (nearR.size()) { if (x1 - x0 < 0.6 * (Rx - Lx) || !inFig(FIGS, (x0 + x1) / 2, ym, xh)) continue; for (BRow* r : nearR) r->weak = true; } }
      BRow nr; nr.pts = o; nr.x0 = x0; nr.x1 = x1; nr.ym = ym; nr.rule = true; nr.id = -2; add.push_back(nr); }
    for (auto& r : add) body.push_back(r); }
  figWeak(FIGS, body, xh);
  std::vector<BRow> dropped; SurfB SF = fitSurfaceB(body, W, H, xh, &dropped); std::vector<BRow> ruleRows; for (auto& r : body) if (r.rule) ruleRows.push_back(r); for (long i = (long)body.size() - 1; i >= 0; i--) if (body[i].rule) body.erase(body.begin() + i);
  if (!SF.ok) return inkBox("no surface");
  const GFn gC = SF.gC, g = SF.g; const double yc = H / 2.0; double sp = 0;
  std::map<int, std::vector<P2>> resC; std::map<std::pair<int, bool>, std::function<double(double)>> waveC;
  auto resOf = [&](const BRow& r) -> const std::vector<P2>& { auto it = resC.find(r.id); if (it != resC.end()) return it->second; std::vector<P2> e; for (auto& q : fullSize(r.pts, r.has3)) { const double v = q[1] - r.v - g(q[0], r.v); if (std::fabs(v) < 2 * xh) e.push_back({q[0], v}); } std::stable_sort(e.begin(), e.end(), [](const P2& a, const P2& b) { return a[0] < b[0]; }); return resC[r.id] = e; };
  auto medAt = [&](const std::vector<P2>& e, double x) { if (e.size() < 6 || x < e.front()[0] || x > e.back()[0]) return (double)NAN; VD w; for (auto& q : e) if (std::fabs(q[0] - x) <= 1.5 * xh) w.push_back(q[1]); return w.size() < 4 ? (double)NAN : median(w); };
  auto sgn = [](double v) { return v > 0 ? 1.0 : v < 0 ? -1.0 : v; };
  auto rowWave = [&](const BRow& r, bool big) -> std::function<double(double)> { const auto key = std::make_pair(r.id, big); auto it = waveC.find(key); if (it != waveC.end()) return it->second;
    std::vector<const BRow*> nbs; for (auto& o : body) if (o.id != r.id && std::fabs(o.v - r.v) > 0.5 * xh && std::fabs(o.v - r.v) < 2.5 * sp) nbs.push_back(&o);
    static const std::vector<P2> none; const std::vector<P2>& e = nbs.size() ? resOf(r) : none; if (e.size() < 6) return waveC[key] = [](double) { return 0.0; };
    const double xa2 = e.front()[0], xb2 = e.back()[0], cap = (big ? 2 : 0.6) * xh; const std::vector<P2>* ep = &e;
    return waveC[key] = [&, nbs, xa2, xb2, cap, ep](double x) { const double xx = clampd(x, xa2, xb2), m = medAt(*ep, xx); if (std::isnan(m)) return 0.0;
      VD nv; for (const BRow* o : nbs) { const double v = medAt(resOf(*o), xx); if (!std::isnan(v)) nv.push_back(v); } if (nv.empty()) return 0.0;
      double n0 = nv[0]; for (size_t i = 1; i < nv.size(); i++) if (std::fabs(nv[i] - m) < std::fabs(n0 - m)) n0 = nv[i]; if (sgn(n0) != sgn(m)) return 0.0;
      const double a0 = jsMin(jsMin(std::fabs(m), 1.5 * std::fabs(n0)), cap) - 0.03 * xh; if (a0 <= 0) return 0.0;
      const double out = x < xa2 ? xa2 - x : x > xb2 ? x - xb2 : 0; return sgn(m) * a0 * jsMax(0, 1 - out / (3 * xh)); }; };
  auto lineAt = [&](double v, const BRow* r, bool big) -> std::function<double(double)> { std::function<double(double)> rs; if (r) rs = rowWave(*r, big); return [&gC, v, rs](double x) { return v + gC(x, v) + (rs ? rs(x) : 0); }; };
  auto levelAt = [&](double x, double y) { double v = y; for (int k = 0; k < 4; k++) v = y - gC(x, v); return v; };
  std::stable_sort(body.begin(), body.end(), [](const BRow& a, const BRow& b) { return a.v < b.v; });
  auto firstRow = [&]() { const BRow* a = &body[0]; for (auto& b : body) if (b.v < a->v) a = &b; return a; }; auto lastRow = [&]() { const BRow* a = &body[0]; for (auto& b : body) if (b.v > a->v) a = &b; return a; };
  { VD dv; for (size_t i = 1; i < body.size(); i++) { const double v = body[i].v - body[i - 1].v; if (v > 0.6 * xh) dv.push_back(v); } sp = dv.size() ? median(dv) : NAN; if (!(sp == sp) || !sp) sp = 2 * xh; } const double pad = 0.85 * xh;
  if (hint.has) { const double rx = xh / sc / hint.xh, rs = sp / sc / hint.sp; if (!(rx > 0.75 && rx < 1.33 && rs > 0.75 && rs < 1.33)) return inkBox("not like its partner (x-height " + fx2(rx, 2) + ", spacing " + fx2(rs, 2) + ")"); }
  double vT = body.front().v - pad, vB = body.back().v + pad;
  auto lvOfB = [&](Blob* b) { if (!b->hasLv) { double mn = INFINITY, mx = -INFINITY; for (auto& p : b->prof) { mn = jsMin(mn, levelAt(p[0], p[1])); mx = jsMax(mx, levelAt(p[0], p[2])); } b->tLv = mn; b->bLv = mx; b->hasLv = true; } };
  auto topLv = [&](Blob* b) { lvOfB(b); return b->tLv; }; auto botLv = [&](Blob* b) { lvOfB(b); return b->bLv; };
  auto overCols = [&](Blob* b, double v, double more) { const double cl = fL(v) - more, cr = fR(v) + more, ovx = jsMin(b->x1, cr) - jsMax(b->x0, cl); return ovx >= 0.5 * jsMin(b->x1 - b->x0, cr - cl); };
  double paperG = -1; auto offPage = [&](Blob* b) { if (b->y0 > 0.2 * H && b->y1 < 0.8 * H) return false;
    if (paperG < 0) { std::vector<int> v; for (double y = jsRound(0.2 * H); y < 0.8 * H; y += 9) for (double x = jsRound(0.1 * W); x < 0.9 * W; x += 9) v.push_back(grayA[(size_t)y * W + (size_t)x]); std::sort(v.begin(), v.end()); paperG = v.size() ? v[(size_t)std::floor(0.8 * v.size())] : 0; if (!paperG) paperG = 255; }
    const bool up = (b->y0 + b->y1) / 2.0 < H / 2.0; const int g2 = (int)jsMax(2, jsRound(0.3 * xh)); const double ya = up ? jsMax(0, b->y0 - g2 - xh) : b->y1 + g2, yb = up ? b->y0 - g2 : jsMin(H - 1, b->y1 + g2 + xh); if (yb - ya < 3) return true;
    std::vector<int> v; size_t nAll = 0; for (double y = ya; y <= yb; y += 2) for (int x = b->x0; x <= b->x1; x += 3) { nAll++; const double ix = y * W + x; if (ix == std::floor(ix) && ix >= 0 && ix < (double)W * H) v.push_back(grayA[(size_t)ix]); } std::sort(v.begin(), v.end());   // JS: y 가 정수가 아니면(xh 가 소수) 없는 값 - 정렬에서 맨 뒤로 가고, 견줌은 거짓
    return (nAll >> 1) < v.size() && v[nAll >> 1] < 0.7 * paperG; };
  auto isOff = [&](Blob* b) { if (b->off < 0) b->off = offPage(b) ? 1 : 0; return b->off == 1; };
  for (int it = 0; it < 12; it++) { bool grew = false;
    for (Blob* b : blobs) { if (b->a < 3 * xh * xh || !overCols(b, (vT + vB) / 2, 0) || isOff(b)) continue;
      const double lt = topLv(b), lb = botLv(b); if (lb < vT - 2 * sp || lt > vB + 2 * sp) continue;
      if (lt - 0.25 * xh < vT - 0.5) { vT = lt - 0.25 * xh; grew = true; } if (lb + 0.25 * xh > vB + 0.5) { vB = lb + 0.25 * xh; grew = true; }
      const double ym = (b->y0 + b->y1) / 2.0; if (fL(ym) > b->x0 - 0.1 * xh + 0.5 && offL < offL0 + 0.25 * W) { offL = jsMin(offL0 + 0.25 * W, offL + fL(ym) - (b->x0 - 0.1 * xh)); grew = true; }
      if (fR(ym) < b->x1 + 0.1 * xh - 0.5 && offR < offR0 + 0.25 * W) { offR = jsMin(offR0 + 0.25 * W, offR + (b->x1 + 0.1 * xh) - fR(ym)); grew = true; } }
    if (!grew) break; }
  // 쪽 번호는 늘 함께: 상자 아래(위)의 가까운 짧은 잉크 줄
  bool hasPn = false; double pnW = 0, pnXc = 0, pnGap = 0;
  auto pageNo = [&](int dir, const std::vector<Blob*>& list, double far, double minA) -> int {
    auto gapOf = [&](Blob* b) { return dir > 0 ? topLv(b) - vB : vT - botLv(b); };
    std::vector<Blob*> cand; for (Blob* b : list) { if (b->y1 - b->y0 > 2.2 * xh + 0.1 * (b->x1 - b->x0) || !overCols(b, dir > 0 ? vB : vT, 0.1 * W)) continue; const double gap = gapOf(b); if (gap > 0 && gap < far * sp && !isOff(b)) cand.push_back(b); }
    if (cand.empty()) return 0;
    Blob* nb = cand[0]; for (Blob* b : cand) if (gapOf(b) < gapOf(nb)) nb = b; const double l0 = (topLv(nb) + botLv(nb)) / 2;
    std::vector<Blob*> lvl, row = {nb}; for (Blob* b : cand) if (std::fabs((topLv(b) + botLv(b)) / 2 - l0) < 1.2 * xh) lvl.push_back(b);
    for (bool grew = true; grew;) { grew = false; for (Blob* b : lvl) { if (std::find(row.begin(), row.end(), b) != row.end()) continue; bool nearAny = false; for (Blob* r : row) if (std::max(r->x0, b->x0) - std::min(r->x1, b->x1) < 3 * xh) { nearAny = true; break; } if (nearAny) { row.push_back(b); grew = true; } } }
    double wsum = 0; bool allSmall = true; for (Blob* b : row) { wsum = wsum + b->x1 - b->x0; if (!(b->a < minA * xh * xh)) allSmall = false; } if (wsum < 1.5 * xh || allSmall) return 0;
    { int xa = row[0]->x0, xb = row[0]->x1; for (Blob* b : row) { xa = std::min(xa, b->x0); xb = std::max(xb, b->x1); } const double ym = (nb->y0 + nb->y1) / 2.0; hasPn = true; pnW = jsToFixed(wsum / xh, 1); pnXc = jsToFixed(((xa + xb) / 2.0 - fL(ym)) / jsMax(1, fR(ym) - fL(ym)), 2); pnGap = jsToFixed(gapOf(nb) / sp, 2); }
    for (Blob* b : row) { b->isPno = true; if (dir > 0) vB = jsMax(vB, botLv(b) + 0.3 * xh); else vT = jsMin(vT, topLv(b) - 0.3 * xh);
      const double ym = (b->y0 + b->y1) / 2.0; if (fL(ym) > b->x0 - 0.3 * xh) offL += fL(ym) - (b->x0 - 0.3 * xh); if (fR(ym) < b->x1 + 0.3 * xh) offR += (b->x1 + 0.3 * xh) - fR(ym); }
    return (int)row.size(); };
  int pno = pageNo(1, blobs, 8, 1.5); if (!pno) pno = -pageNo(-1, blobs, 8, 1.5);
  // 꼬리말 · 머리말 줄과 같은 줄에 따로 선 쪽 번호
  { double v0m = INFINITY, v1m = -INFINITY; for (auto& r : body) if (!apart.count(r.id)) { v0m = jsMin(v0m, r.v); v1m = jsMax(v1m, r.v); } double nS = 0;
    auto lvOf = [&](Blob* b) { return (topLv(b) + botLv(b)) / 2; }; struct Ft { Blob* b; double v; bool hasV; }; std::vector<Ft> foot;
    for (Blob* b : blobs) if (b->a >= 3 * xh * xh && b->y1 - b->y0 <= 2.5 * xh && b->x1 - b->x0 >= 3 * xh && overCols(b, (vT + vB) / 2, 0)) foot.push_back({b, lvOf(b), true});
    for (int id : apart) { bool f2 = false; for (auto& r : body) if (r.id == id) { foot.push_back({nullptr, r.v, true}); f2 = true; break; } if (!f2) for (auto& r : dropped) if (r.id == id) { foot.push_back({nullptr, r.v, r.hasV}); break; } }
    for (Blob* b : blobsA) { const double bw = b->x1 - b->x0; if (b->isPno || b->a < 1.5 * xh * xh || b->a >= 3 * xh * xh || b->y1 - b->y0 > 2.2 * xh || bw > 8 * xh || bw < 0.8 * xh) continue;
      const double lm = lvOf(b), ym = (b->y0 + b->y1) / 2.0; const bool dn = lm > v1m + 0.8 * sp && lm < vB + 0.3 * xh, up = lm < v0m - 0.8 * sp && lm > vT - 0.3 * xh; if (!dn && !up) continue;
      bool any = false; for (auto& f : foot) if (f.b != b && f.hasV && std::fabs(f.v - lm) < 1.0 * xh) { any = true; break; } if (!any) continue;
      const double oL = fL(ym) - b->x0, oR = b->x1 - fR(ym); if (oL > 0.12 * W || oR > 0.12 * W) continue;
      if (isOff(b)) continue;
      if (oL > -0.3 * xh) offL += oL + 0.3 * xh; if (oR > -0.3 * xh) offR += oR + 0.3 * xh; b->isPno = true; nS += dn ? 1 : -1; }
    if (nS && !pno) pno = nS > 0 ? 1 : -1; }
  // 한 변을 옆선에서 옆선까지 25점으로(사진 좌표)
  auto edge = [&](const std::function<double(double)>& f) { double ya = f(fL(yc)), yb = f(fR(yc)); for (int k = 0; k < 3; k++) { ya = f(fL(ya)); yb = f(fR(yb)); }
    const double xa = fL(ya), xb = fR(yb); std::vector<P2> pts; for (int k = 0; k <= NSB; k++) { const double x = xa + (xb - xa) * k / NSB; pts.push_back(Pp(x, f(x))); } return pts; };
  auto rowNear = [&](double v, const BRow* r) -> const BRow* { for (auto& q : ruleRows) if ((q.v - v) * (q.v - r->v) <= 0 || std::fabs(q.v - v) < 2 * sp) return nullptr; return r; };
  const std::vector<P2> T = edge(lineAt(vT, rowNear(vT, firstRow()), true)), B = edge(lineAt(vB, rowNear(vB, lastRow()), true));
  auto keepNow = [&]() { const double m = 0.35 * xh; double mn = INFINITY, mx = -INFINITY; for (auto& r : body) { mn = jsMin(mn, r.v); mx = jsMax(mx, r.v); } const double c0 = jsMax(vT, mn - 1.1 * xh), c1 = jsMin(vB, mx + 1.1 * xh);
    std::vector<P2> k0 = edge(lineAt(c0, nullptr, false)), k1 = edge(lineAt(c1, nullptr, false)); std::reverse(k1.begin(), k1.end()); k0.insert(k0.end(), k1.begin(), k1.end()); std::string s = "[" + JW::pts(k0);
    for (Blob* b : blobsA) { const double xm = (b->x0 + b->x1) / 2.0, ym = (b->y0 + b->y1) / 2.0, lv0 = levelAt(xm, ym); if (lv0 < vT - 0.5 * xh || lv0 > vB + 0.5 * xh || xm < fL(ym) - xh || xm > fR(ym) + xh) continue;
      if ((lv0 < c0 || lv0 > c1) && !b->isPno && b->a < 3 * xh * xh) continue;
      const double x0 = b->x0 - m, y0 = b->y0 - m, x1 = b->x1 + m, y1 = b->y1 + m; s += "," + JW::pts({Pp(x0, y0), Pp(x1, y0), Pp(x1, y1), Pp(x0, y1)}); }
    return s + "]"; };
  auto pinfoJ = [&]() { return hasPn ? "{\"w\":" + JW::n(pnW) + ",\"xc\":" + JW::n(pnXc) + ",\"gap\":" + JW::n(pnGap) + "}" : std::string("null"); };
  auto bowJ = [&](const std::vector<P2>& t, const std::vector<P2>& b) { return "{\"t\":" + JW::arr(bowOf(t)) + ",\"b\":" + JW::arr(bowOf(b)) + "}"; };
  std::string alt = "null";
  if (!pno) { const double kp[4] = {vT, vB, offL, offR}; int n2 = pageNo(1, blobsA, 12, 0.5); if (!n2) n2 = -pageNo(-1, blobsA, 12, 0.5);
    if (n2) { const std::vector<P2> T2 = edge(lineAt(vT, rowNear(vT, firstRow()), true)), B2 = edge(lineAt(vB, rowNear(vB, lastRow()), true)); OUT.hasAlt = true; OUT.altQ = Quad{T2[0], T2[NSB], B2[NSB], B2[0]}; OUT.altPno = n2; OUT.altInfo = FbInfo{hasPn, pnW, pnXc, pnGap}; alt = "{\"q\":" + JW::pts({T2[0], T2[NSB], B2[NSB], B2[0]}) + ",\"bow\":" + bowJ(T2, B2) + ",\"pno\":" + JW::n(n2) + ",\"keep\":" + keepNow() + ",\"info\":" + pinfoJ() + "}"; }
    vT = kp[0]; vB = kp[1]; offL = kp[2]; offR = kp[3]; }
  std::string mag = "["; for (size_t i = 0; i < body.size(); i++) { const BRow& r = body[i]; if (i) mag += ','; mag += "{\"u\":" + JW::pts(edge(lineAt(r.v - pad, &r, false))) + ",\"d\":" + JW::pts(edge(lineAt(r.v + pad, &r, false))) + "}"; } mag += "]";
  std::string lv = "["; { bool first = true; for (double v = jsMax(0, vT - 3 * sp); v <= jsMin(H, vB + 3 * sp); v += sp / 4) { if (!first) lv += ','; first = false; lv += JW::pts(edge(lineAt(v, nullptr, false))); } } lv += "]";
  // 글줄 · 가로선 · 그림 상자를 사진 좌표로(쪽 펴기가 다시 찾지 않고 씀)
  std::string lines = "{\"ar\":["; { std::set<int> inBody; for (auto& r : body) inBody.insert(r.id); bool first = true;
    for (auto& r0 : rows) { if (inBody.count(r0.id)) continue; const BRow* r = &r0; for (auto& dr : dropped) if (dr.id == r0.id) { r = &dr; break; } if (!(r->x1 - r->x0 >= 0.15 * W && r->pts.size() >= 3)) continue; if (!first) lines += ','; first = false; const auto& P = r->pts; const std::vector<P2> a3 = {Pp(P[0][0], P[0][1]), Pp(P[P.size() >> 1][0], P[P.size() >> 1][1]), Pp(P.back()[0], P.back()[1])}; OUT.ar.push_back(a3); lines += JW::pts(a3); } }
  lines += "],\"ix\":["; { bool first = true; for (Blob* b : blobs) { const double e = 0.4 * xh, ys[3] = {b->y0 + 0.15 * (b->y1 - b->y0), (b->y0 + b->y1) / 2.0, b->y1 - 0.15 * (b->y1 - b->y0)}; for (double y : ys) { if (!first) lines += ','; first = false; const P2 iL = toPh(jsMin(b->x0 + e, b->x1), y), iR = toPh(jsMax(b->x1 - e, b->x0), y); OUT.ix.push_back({iL, iR}); lines += JW::pts({iL, iR}); } } }
  lines += "],\"fb\":["; for (size_t i = 0; i < FIGS.size(); i++) { const auto& f = FIGS[i]; if (i) lines += ','; lines += JW::pts({toPh(f[0], f[1]), toPh(f[2], f[1]), toPh(f[2], f[3]), toPh(f[0], f[3])}); }
  auto curveJ = [&](const std::vector<P2>& q, std::vector<std::array<P2, 2>>& ends) { VD p, c; for (auto& v : q) { p.push_back(jsToFixed(v[0], 1)); c.push_back(jsToFixed(v[1], 1)); } if (p.size() >= 2) ends.push_back({P2{p.front(), c.front()}, P2{p.back(), c.back()}}); return "{\"p\":" + JW::arr(p) + ",\"c\":" + JW::arr(c) + "}"; };
  lines += "],\"tl\":["; for (size_t i = 0; i < d.tlines.size(); i++) { const Curve& gq = d.tlines[i]; std::vector<P2> q; for (size_t k = 0; k < gq.p.size(); k++) q.push_back(toPh(gq.p[k], gq.c[k])); if (i) lines += ','; lines += curveJ(q, OUT.tlE); }
  lines += "],\"xh\":" + JW::n(xh / sc) + ",\"n\":" + JW::n((double)body.size()) + ",\"rh\":["; for (size_t i = 0; i < ruleRows.size(); i++) { const auto& P = ruleRows[i].pts; std::vector<P2> q; for (size_t k = 0; k < P.size(); k++) if (k % 2 == 0 || k == P.size() - 1) q.push_back(toPh(P[k][0], P[k][1])); if (i) lines += ','; lines += curveJ(q, OUT.rhE); } lines += "]}";
  // 거꾸로 점수(판정은 웹의 orientNow)
  std::string up = "null"; { const UpS u = upsideScore(body, inkA, W, H, xh); if (u.ok) { double mh = hxs.size() ? median(hxs) : NAN; if (!(mh == mh) || !mh) mh = xh; const double xsU = jsMax(xh, mh); int gR = 0, gL = 0, nb = 0; for (auto& r : body) { if (apart.count(r.id) || !(r.tx1 - r.tx0 > 0.15 * W)) continue; nb++; if (sr[0] + sr[1] * r.ym - r.tx1 > 3 * xsU) gR++; if (r.tx0 - sl[0] - sl[1] * r.ym > 3 * xsU) gL++; }
      OUT.hasUp = true; OUT.upZ = u.z; OUT.upGR = gR; OUT.upGL = gL; OUT.upNb = nb;
      up = "{\"ratio\":" + JW::n(u.ratio) + ",\"upDn\":" + JW::n(u.upDn) + ",\"z\":" + JW::n(u.z) + ",\"n\":" + JW::n(u.n) + ",\"gR\":" + JW::n(gR) + ",\"gL\":" + JW::n(gL) + ",\"nb\":" + JW::n(nb) + ",\"ms\":0}"; } }
  int big = 0; for (double v : hxs) if (v > xh) big++;
  OUT.hasQ = true; OUT.kind = "text"; OUT.xhP = xh / sc; OUT.spP = sp / sc; OUT.q = Quad{T[0], T[NSB], B[NSB], B[0]}; OUT.inv = inv; OUT.pno = pno; if (pno) OUT.pinfo = FbInfo{hasPn, pnW, pnXc, pnGap}; OUT.lxh = xh / sc;
  OUT.json = "{\"q\":" + JW::pts({T[0], T[NSB], B[NSB], B[0]}) + ",\"bow\":" + bowJ(T, B) + ",\"kind\":\"text\",\"inv\":" + (inv ? "true" : "false") + ",\"mag\":" + mag + ",\"lv\":" + lv + ",\"pno\":" + JW::n(pno) + ",\"pinfo\":" + (pno ? pinfoJ() : std::string("null")) + ",\"alt\":" + alt + ",\"keep\":" + keepNow() + ",\"lines\":" + lines + ",\"up\":" + up
    + ",\"rows\":" + JW::n((double)body.size()) + ",\"fl\":" + JW::n(jsToFixed(fl, 2)) + ",\"fr\":" + JW::n(jsToFixed(fr, 2)) + ",\"xhP\":" + JW::n(xh / sc) + ",\"spP\":" + JW::n(sp / sc) + ",\"fol\":{\"join\":" + JW::n(joinN) + ",\"hx\":" + JW::n(jsToFixed(median(hxs) / xh, 2)) + ",\"big\":" + JW::n(big) + ",\"ref\":" + refJson + "}}";
  return OUT;
}
FbOut findBlock2d(const Mat& photoS, const Quad& quad, const FbHint& hint, double f35) { return findBlock2dI(photoS, quad, false, hint, f35); }
void blockRegion(const Quad& q, double eL, double eR, double eT, double eB, Quad& quad, double* blk) { blockRegionQ(q, eL, eR, eT, eB, quad, blk); }
double textAxis(const Mat& rgb, const Quad& quad) {   // JS D3.textAxis: 글줄이 가로로 달리는지(1 넘게) 세로로 달리는지(0.8 밑 = 사진이 누움) - 줄 사이 빈 틈 때문에 가로줄은 행마다 잉크 수가 크게 출렁임
  Mat g0; cvtColor(rgb, g0, COLOR_RGB2GRAY); auto dist = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); }; const P2 tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
  const double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2, sc = 1000 / jsMax(w0, h0); const int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)quad[i][0], (float)quad[i][1])); dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
  Mat g; warpPerspective(g0, g, getPerspectiveTransform(sp, dp), Size(W, H), INTER_AREA, BORDER_REPLICATE, Scalar()); if (!g.isContinuous()) g = g.clone(); const U8 inkU = inkMask(g, 12); const uint8_t* ink = inkU.data();
  auto cvOf = [&](bool rowsDown) { double s2 = 0, n = 0; const int A = rowsDown ? H : W, B = rowsDown ? W : H, strips = 8;
    for (int k = 0; k < strips; k++) { const int b0 = (int)jsRound(B * (0.08 + 0.84 * k / strips)), b1 = (int)jsRound(B * (0.08 + 0.84 * (k + 1) / strips)); VD pr;
      for (int a = (int)jsRound(0.06 * A); a < 0.94 * A; a++) { double m = 0; for (int b = b0; b < b1; b++) if (rowsDown ? ink[(size_t)a * W + b] : ink[(size_t)b * W + a]) m++; pr.push_back(m); }
      double sum = 0; for (double y : pr) sum += y; const double mean = sum / pr.size(); if (mean < 0.02 * (b1 - b0)) continue;
      double ss = 0; for (double y : pr) ss += jsPow(y - mean, 2); const double sd = std::sqrt(ss / pr.size()); s2 += sd / mean; n++; }
    return n ? s2 / n : 0; };
  const double down = cvOf(true), acr = cvOf(false); return acr > 0 ? down / acr : 1;
}
OrientOut orient(const Mat& photoS, const Quad& quad, bool sideOnly) {   // JS D3.orient: 글 상자를 못 찾은 쪽이 누웠는지(글줄을 가로 · 세로로 찾아 봄) · 거꾸로인지(문단 끝의 빈 곳 · 마침표의 자리 · 글자의 위로 솟은 획)
  OrientOut R; auto dist = [](const P2& a, const P2& b) { return jsHypot(a[0] - b[0], a[1] - b[1]); }; const P2 tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
  const double w0 = (dist(tr, tl) + dist(br, bl)) / 2, h0 = (dist(bl, tl) + dist(br, tr)) / 2, sc = 1400 / jsMax(w0, h0); const int W = (int)jsRound(w0 * sc), H = (int)jsRound(h0 * sc);
  std::vector<Point2f> sp, dp; for (int i = 0; i < 4; i++) sp.push_back(Point2f((float)quad[i][0], (float)quad[i][1])); dp = {Point2f(0, 0), Point2f((float)(W - 1), 0), Point2f((float)(W - 1), (float)(H - 1)), Point2f(0, (float)(H - 1))};
  Mat I0; warpPerspective(photoS, I0, getPerspectiveTransform(sp, dp), Size(W, H), INTER_AREA, BORDER_REPLICATE, Scalar());
  struct Lk { Det d; std::vector<Curve> lines; }; auto look = [](const Mat& img) { Lk L; L.d = detect(img); const int Wd = img.cols; for (auto& g : L.d.tlines) if (g.p.size() >= 6 && g.p.back() - g.p.front() > 0.2 * Wd) L.lines.push_back(g); return L; };
  int base = 0; Mat img = I0; Lk L = look(I0); R.across = (int)L.lines.size();
  if (L.lines.size() < 10) { Mat I9; rotate(I0, I9, ROTATE_90_CLOCKWISE); Lk L9 = look(I9); R.down = (int)L9.lines.size(); if (L9.lines.size() > jsMax(6, 1.5 * L.lines.size())) { base = 90; img = I9; L = L9; } }
  R.base = base; if (sideOnly) { R.deg = base; R.sure = base == 90; return R; }
  const int Wd = img.cols, Hd = img.rows; const double xh = L.d.xh; Mat gray; cvtColor(img, gray, COLOR_RGB2GRAY); if (!gray.isContinuous()) gray = gray.clone(); const U8 inkU = inkMask(gray, xh); const uint8_t* ink = inkU.data();
  struct Rw { double x0, x1; const Curve* g; double at(double x) const { const VD &p = g->p, &c = g->c; size_t i = 0; while (p.size() >= 2 && i < p.size() - 2 && p[i + 1] < x) i++; const double dx = p[i + 1] - p[i]; return c[i] + (c[i + 1] - c[i]) * (x - p[i]) / (dx != 0 ? dx : 1); } };
  std::vector<Rw> rows; for (auto& g : L.lines) rows.push_back({g.p.front(), g.p.back(), &g});
  if (rows.size() < 5) { R.few = true; R.deg = base; R.sure = false; return R; }
  VD x0s, x1s; for (auto& r : rows) { x0s.push_back(r.x0); x1s.push_back(r.x1); } const double mL = percentile(x0s, 15), mR = percentile(x1s, 85);
  double gR = 0, gL = 0; for (auto& r : rows) { if (mR - r.x1 > 4 * xh) gR++; if (r.x0 - mL > 4 * xh) gL++; } const double para = (gR - gL) / jsMax(3, gR + gL);
  double lo = 0, hi = 0; { Mat m(Hd, Wd, CV_8U, (void*)inkU.data()), lab, st, ce; const int ncc = connectedComponentsWithStats(m, lab, st, ce, 8, CV_32S); const int* S = (const int*)st.data;
    for (int c = 1; c < ncc; c++) { const double w = S[5 * c + 2], h = S[5 * c + 3], a = S[5 * c + 4]; if (w > 0.35 * xh || h > 0.35 * xh || a < 3 || a < 0.4 * w * h) continue;
      const double cx = S[5 * c] + w / 2, cy = S[5 * c + 1] + h / 2; for (auto& r : rows) { if (cx < r.x0 - xh || cx > r.x1 + xh) continue; const double dy = (cy - r.at(cx)) / xh; if (std::fabs(dy) > 0.8) continue; if (dy > 0.2) lo++; else if (dy < -0.2) hi++; break; } } }
  const double punct = (lo - hi) / jsMax(10, lo + hi);
  double up = 0, dn = 0; const double NN = (double)Wd * Hd; for (auto& r : rows) for (double x = jsRound(r.x0); x < r.x1; x += 2) { const double c = r.at(x);
    for (double y = jsRound(c - 1.1 * xh); y < c - 0.55 * xh; y++) { const double ix = y * Wd + x; if (y >= 0 && ix >= 0 && ix < NN && ink[(size_t)ix]) up++; }
    for (double y = jsRound(c + 0.55 * xh); y < c + 1.1 * xh; y++) { const double ix = y * Wd + x; if (y < Hd && ix >= 0 && ix < NN && ink[(size_t)ix]) dn++; } }
  const double asc = (up - dn) / jsMax(1, up + dn), score = para + punct + (std::fabs(asc) > 0.15 ? asc : 0);
  R.para = para; R.punct = punct; R.asc = asc; R.score = score; R.gR = (int)gR; R.gL = (int)gL; R.lo = (int)lo; R.hi = (int)hi; R.deg = (base + (score < -0.35 ? 180 : 0)) % 360; R.sure = std::fabs(score) > 0.35; return R;
}
WipeLog wipeEdge(uint8_t* T, float* NG, int W, int H, bool textMode) {
  WipeLog R; R.ran = true; const int cs = (int)jsMax(4, jsRound(std::max(W, H) / 350.0)), cw = (int)std::ceil((double)W / cs), ch = (int)std::ceil((double)H / cs), NC = cw * ch;
  std::vector<uint32_t> nS(NC, 0), nW(NC, 0), nK(NC, 0), nN(NC, 0), nC(NC, 0);
  for (int y = 0; y < H; y++) { const int cy = (y / cs) * cw; const uint8_t* t = T + (size_t)4 * y * W; for (int x = 0; x < W; x++, t += 4) { const int Rr = t[0], G = t[1], B = t[2], L = (77 * Rr + 150 * G + 29 * B) >> 8, C = std::max(Rr, std::max(G, B)) - std::min(Rr, std::min(G, B)), c = cy + x / cs;
      nN[c]++; if (C > 40 && Rr > G && G > B && Rr - B > 40 && L > 60 && L < 235) nC[c]++; if (L < 200 || C > 40) nS[c]++; if (L < 240 || C > 14) nW[c]++; if (L < 150 && C < 35) nK[c]++; } }
  auto strong = [&](int c) { return textMode ? (nC[c] > 0.3 * nN[c] || nK[c] > 0.6 * nN[c] || nS[c] > 0.6 * nN[c]) : nS[c] > 0.3 * nN[c]; }; auto soft = [&](int c) { return nW[c] > 0.12 * nN[c] && nK[c] < 0.35 * nW[c]; }; auto ink = [&](int c) { return nK[c] > 0.03 * nN[c]; };
  std::vector<uint8_t> off(NC, 0); std::vector<int> st;
  for (int j = 0; j < ch; j++) for (int i = 0; i < cw; i++) { const int d = std::min(std::min(i, j), std::min(cw - 1 - i, ch - 1 - j)); if (d > 1) continue; const int c = j * cw + i;
    if ((textMode ? nC[c] > 0.4 * nN[c] : strong(c)) || (!textMode && soft(c) && nW[c] > 0.3 * nN[c]) || (!textMode && d == 0 && nW[c] > 0.15 * nN[c] && !ink(c))) { off[c] = 1; st.push_back(c); } }
  const int DI[4] = {1, -1, 0, 0}, DJ[4] = {0, 0, 1, -1};
  while (st.size()) { const int c = st.back(); st.pop_back(); const int i = c % cw, j = c / cw; for (int k = 0; k < 4; k++) { const int a = i + DI[k], b = j + DJ[k]; if (a < 0 || b < 0 || a >= cw || b >= ch) continue; const int c2 = b * cw + a; if (!off[c2] && (strong(c2) || soft(c2))) { off[c2] = 1; st.push_back(c2); } } }
  int n = 0; for (int c = 0; c < NC; c++) if (off[c]) n++; R.cells = n; R.pct = jsToFixed((double)n / NC * 100, 2);
  if (n > 0.15 * NC) { R.skip = true; return R; }
  if (n) { std::vector<uint8_t> ring(NC, 0); const int RR = 5;   // 지운 칸 둘레: 바로 옆 한 칸은 검은 글씨만 빼고 다, 그 밖 RR칸까지는 글자 잉크가 없는 칸의 옅은 점
    for (int c = 0; c < NC; c++) if (off[c]) { const int i = c % cw, j = c / cw; for (int b = std::max(0, j - RR); b <= std::min(ch - 1, j + RR); b++) for (int a = std::max(0, i - RR); a <= std::min(cw - 1, i + RR); a++) { const int c2 = b * cw + a; if (off[c2]) continue; const bool near = std::abs(a - i) <= 1 && std::abs(b - j) <= 1; if (near) ring[c2] = 1; else if (!ring[c2] && !ink(c2)) ring[c2] = 2; } }
    for (int c = 0; c < NC; c++) { if (!off[c] && !ring[c]) continue; const int x0 = (c % cw) * cs, y0 = (c / cw) * cs;
      for (int y = y0; y < std::min(H, y0 + cs); y++) for (int x = x0; x < std::min(W, x0 + cs); x++) { const size_t p = (size_t)y * W + x, i = 4 * p;
        if (ring[c]) { const int Rr = T[i], G = T[i + 1], B = T[i + 2], L = (77 * Rr + 150 * G + 29 * B) >> 8, C = std::max(Rr, std::max(G, B)) - std::min(Rr, std::min(G, B)); if (L < 150 && C < 35) continue; if (ring[c] == 2 && !(L >= 150 && L < 245)) continue; }
        T[i] = T[i + 1] = T[i + 2] = 255; if (NG) NG[p] = 1; } } }
  return R;
}
