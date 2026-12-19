  // 지도의 격자: 편 그림 화소 → 반듯하게 한 쪽의 자리(toXY 를 거치면 사진의 자리)
  auto mapsFor = [&](const Meas& M, int Wo, int Ho, double so, const std::function<void(double, double, double*)>& toXY, Mat& MX, Mat& MY, std::vector<float>* SX, std::vector<float>* SY, int* gwO, int* ghO) {
    const int g2 = 4, gw = (int)std::ceil((Wo - 1) / (double)g2) + 1, gh = (int)std::ceil((Ho - 1) / (double)g2) + 1; std::vector<float> GX((size_t)gw * gh), GY((size_t)gw * gh); if (SX) { SX->assign((size_t)gw * gh, 0.f); SY->assign((size_t)gw * gh, 0.f); }
    parRange(gh, [&](int j0, int j1) { for (int j = j0; j < j1; j++) for (int i = 0; i < gw; i++) { double xy[2], q[2]; M.yOf(i * g2 / so - M.mL, j * g2 / so - M.mT, xy); toXY(xy[0], xy[1], q); const size_t o = (size_t)j * gw + i; GX[o] = (float)q[0]; GY[o] = (float)q[1]; if (SX) { (*SX)[o] = (float)xy[0]; (*SY)[o] = (float)xy[1]; } } });
    if (gwO) { *gwO = gw; *ghO = gh; }
    MX = Mat(Ho, Wo, CV_32F); MY = Mat(Ho, Wo, CV_32F);
    parRange(Ho, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { float* X = MX.ptr<float>(y); float* Yd = MY.ptr<float>(y); const double fy = y / (double)g2; const int j = std::min(gh - 2, (int)fy); const double ty = fy - j, vy = 1 - ty; const size_t row = (size_t)j * gw;
        for (int x = 0; x < Wo; x++) { const double fx = x / (double)g2; const int i = std::min(gw - 2, (int)fx); const double tx = fx - i, ux = 1 - tx; const size_t a2 = row + i; const double w00 = ux * vy, w10 = tx * vy, w01 = ux * ty, w11 = tx * ty;
          X[x] = (float)(GX[a2] * w00 + GX[a2 + 1] * w10 + GX[a2 + gw] * w01 + GX[a2 + gw + 1] * w11); Yd[x] = (float)(GY[a2] * w00 + GY[a2 + 1] * w10 + GY[a2 + gw] * w01 + GY[a2 + gw + 1] * w11); } } });
  };
  auto M1 = std::make_unique<Meas>(); if (!build(d.tlines, &d.rulesH, *M1)) { OUT.why = why; OUT.hand = hand; OUT.logJson = log.json(); return OUT; }
  std::unique_ptr<Meas> Mcur = std::move(M1); tmAdd("pitch");   // (웹의 tm.pitch 자리: 첫 잣대 만들기까지)
  // 다시 한 번 보기: 한 번 편 쪽에서 글줄을 다시 찾아(말려서 끊겼거나 놓친 줄) 되돌려 놓고, 모두로 잣대를 다시 만듦
  log.raw("look2", "true");
  { const Meas& M = *Mcur; const double OW1 = M.Wb + M.mL + M.mR, OH1 = M.Hb + M.mT + M.mB, s1 = jsMin(1, 1600 / jsMax(OW1, OH1)); const int W1 = (int)jsRound(OW1 * s1), H1 = (int)jsRound(OH1 * s1);
    Mat mx, my, it; mapsFor(M, W1, H1, s1, [](double x, double y, double* o) { o[0] = x; o[1] = y; }, mx, my, nullptr, nullptr, nullptr, nullptr); remap(I1, it, mx, my, INTER_LINEAR, BORDER_REPLICATE, Scalar());
    const Det d2 = detectBow(it); it.release();
    auto backOf = [&](const std::vector<Curve>& L) { std::vector<Curve> o; for (auto& g : L) { Curve c; for (size_t i = 0; i < g.p.size(); i++) { double q[2]; M.yOf(g.p[i] / s1 - M.mL, g.c[i] / s1 - M.mT, q); c.p.push_back(q[0]); c.c.push_back(q[1]); } o.push_back(c); } return o; };
    const std::vector<Curve> back = backOf(d2.tlines), backR = backOf(d2.rulesH);
    auto M2 = std::make_unique<Meas>(); const bool ok2 = build(back, &backR, *M2); if (hand) { OUT.why = why; OUT.hand = true; OUT.logJson = log.json(); return OUT; }
    if (ok2) log.num("round2", (double)M2->R.size()); else log.str("round2", "-");
    if (ok2 && M2->R.size() >= Mcur->R.size()) Mcur = std::move(M2);
    tmAdd("look2"); }
  const Meas& M = *Mcur; const std::vector<BRow*>& R = M.R; const VD& Y = M.Y; const double Wb = M.Wb, Hb = M.Hb, mL = M.mL, mR = M.mR, mT = M.mT, mB = M.mB, ymid = M.ymid;
  // 사진의 제 크기에서 잘라 냄
  const double k = (double)photoF.cols / photoS.cols; const Mat& photo = photoF;
  const double OW = Wb + mL + mR, OH = Hb + mT + mB, so = longSide / jsMax(OW, OH); int Wo = (int)jsRound(OW * so), Ho = (int)jsRound(OH * so);
  Mat MX, MY; std::vector<float> SX, SY; int gw = 0, gh = 0; const bool sq = opts.hasShape;
  mapsFor(M, Wo, Ho, so, [&](double x, double y, double* o) { double q[2]; toPhoto(x, y, q); o[0] = q[0] * k; o[1] = q[1] * k; }, MX, MY, sq ? &SX : nullptr, sq ? &SY : nullptr, &gw, &gh); tmAdd("r_mapsFor");
  // 모서리 화면에서 정한 상자: 그 안만 남기고(나머지는 흰색) 그 크기로 자름
  std::vector<uint8_t> keep; int cut[4] = {0, 0, 0, 0}; bool hasKeep = false;
  if (sq) {
    auto fwP = [&](const P2& p) { const double z = Hf[6] * p[0] + Hf[7] * p[1] + Hf[8]; return Point((int)jsRound((Hf[0] * p[0] + Hf[1] * p[1] + Hf[2]) / z), (int)jsRound((Hf[3] * p[0] + Hf[4] * p[1] + Hf[5]) / z)); };
    Mat mk = Mat::zeros(H, W, CV_8U); { std::vector<std::vector<Point>> pv(1); for (auto& p : opts.shape) pv[0].push_back(fwP(p)); fillPoly(mk, pv, Scalar(255)); }
    if (opts.keep.size()) { Mat kk = Mat::zeros(H, W, CV_8U); for (auto& pq : opts.keep) { std::vector<std::vector<Point>> pv(1); for (auto& p : pq) pv[0].push_back(fwP(p)); fillPoly(kk, pv, Scalar(255)); } const size_t n = (size_t)W * H; for (size_t i = 0; i < n; i++) if (!kk.data[i]) mk.data[i] = 0; }
    const uint8_t* MK = mk.data; std::vector<uint8_t> kp((size_t)Wo * Ho, 0); const int g2 = 4;
    parRange(Ho, [&](int y0, int y1) { for (int y = y0; y < y1; y++) { const double fy = y / (double)g2; const int j = std::min(gh - 2, (int)fy); const double ty = fy - j, vy = 1 - ty; const size_t row = (size_t)j * gw, o0 = (size_t)y * Wo;
        for (int x = 0; x < Wo; x++) { const double fx = x / (double)g2; const int i = std::min(gw - 2, (int)fx); const double tx = fx - i, ux = 1 - tx; const size_t a2 = row + i; const double w00 = ux * vy, w10 = tx * vy, w01 = ux * ty, w11 = tx * ty;
          const double sx = jsRound(SX[a2] * w00 + SX[a2 + 1] * w10 + SX[a2 + gw] * w01 + SX[a2 + gw + 1] * w11), sy = jsRound(SY[a2] * w00 + SY[a2 + 1] * w10 + SY[a2 + gw] * w01 + SY[a2 + gw + 1] * w11);
          if (sx >= 0 && sy >= 0 && sx < W && sy < H && MK[(size_t)sy * W + (size_t)sx]) kp[o0 + x] = 1; } } });
    int xa = Wo, xb = -1, ya = Ho, yb = -1;
    for (int y = 0; y < Ho; y++) { const size_t o = (size_t)y * Wo; bool any = false; for (int x = 0; x < Wo; x++) if (kp[o + x]) { any = true; if (x < xa) xa = x; break; }
      if (!any) continue; for (int x = Wo - 1; x >= 0; x--) if (kp[o + x]) { if (x > xb) xb = x; break; } if (y < ya) ya = y; yb = y; }
    if (xb > xa + 8 && yb > ya + 8) { const int cw = xb - xa + 1, chh = yb - ya + 1; keep.resize((size_t)cw * chh); for (int y = 0; y < chh; y++) memcpy(&keep[(size_t)y * cw], &kp[(size_t)(y + ya) * Wo + xa], cw); cut[0] = xa; cut[1] = ya; cut[2] = cw; cut[3] = chh; hasKeep = true; }
    if (hasKeep) log.arr("cut", {(double)cut[0], (double)cut[1], (double)cut[2], (double)cut[3]}); else log.str("cut", "none"); log.arr("out0", {(double)Wo, (double)Ho});
  }
  Scalar border; { const uchar* P0 = photo.data; const size_t n = (size_t)photo.rows * photo.cols; VD pr, pg, pb; for (size_t i = 0; i < n; i += 97) { pr.push_back(P0[3 * i]); pg.push_back(P0[3 * i + 1]); pb.push_back(P0[3 * i + 2]); } border = Scalar(percentile256(pr, 85), percentile256(pg, 85), percentile256(pb, 85), 255); }
  tmAdd("r_maps");
  Mat cur; remap(photo, cur, MX, MY, INTER_CUBIC, BORDER_CONSTANT, border); MX.release(); MY.release();
  if (hasKeep) { Mat c2 = cur(Rect(cut[0], cut[1], cut[2], cut[3])).clone(); cur = c2; Wo = cut[2]; Ho = cut[3]; }
  tmAdd("render");
  if (opts.inv) { PhotoOut po = photoFinish(cur, "fit"); OUT.W = Wo; OUT.H = Ho; OUT.black = 0; OUT.xh = jsMax(6, xh * so); OUT.tru = std::move(po.rgba); OUT.bw8 = std::move(po.bw8); OUT.photo = true; }
  else {
    const size_t N = (size_t)Wo * Ho; const double xo = jsMax(6, xh * so); Mat gr; cvtColor(cur, gr, COLOR_RGB2GRAY); const VF bgg = background(gr, xo); VF ng(N); normDiv(ng, gr.data, bgg, N);
    double black; if (!histPercentile(ng, [](float v) { return v < 0.75f; }, 8, black)) black = 0.3; std::vector<uchar> tru = trueColor(cur, xo, black);
    if (hasKeep) { for (size_t i = 0; i < N; i++) if (!keep[i]) { ng[i] = 1; if (tru.size()) tru[4 * i] = tru[4 * i + 1] = tru[4 * i + 2] = 255; } }
    else {   // 쪽 끝 너머의 책상 · 쌓인 쪽 · 손(종이처럼 희지 않고 가장자리에서 들어온 것)은 흰색으로
      const int cs = 6, cw2 = (int)std::ceil(Wo / (double)cs), ch2 = (int)std::ceil(Ho / (double)cs); const uchar* CD = cur.data; std::vector<uint8_t> off((size_t)cw2 * ch2, 0); std::vector<int> st2;
      auto notPaper = [&](int ci) { const int x0 = (ci % cw2) * cs, y0 = (ci / cw2) * cs; int n = 0, k2 = 0; for (int y = y0; y < std::min(Ho, y0 + cs); y += 2) for (int x = x0; x < std::min(Wo, x0 + cs); x += 2) { const size_t o2 = (size_t)y * Wo + x, c3 = 3 * o2; k2++; if (ng[o2] < 0.8 || std::max(std::max(CD[c3], CD[c3 + 1]), CD[c3 + 2]) - std::min(std::min(CD[c3], CD[c3 + 1]), CD[c3 + 2]) > 40) n++; } return n > 0.5 * k2; };
      for (int j = 0; j < ch2; j++) for (int i = 0; i < cw2; i++) if (i == 0 || j == 0 || i == cw2 - 1 || j == ch2 - 1) { const int ci = j * cw2 + i; if (notPaper(ci)) { off[ci] = 1; st2.push_back(ci); } }
      while (st2.size()) { const int ci = st2.back(); st2.pop_back(); const int i = ci % cw2, j = ci / cw2; const int D4[4][2] = {{1, 0}, {-1, 0}, {0, 1}, {0, -1}}; for (auto& dd : D4) { const int a2 = i + dd[0], b2 = j + dd[1]; if (a2 < 0 || b2 < 0 || a2 >= cw2 || b2 >= ch2) continue; const int cj = b2 * cw2 + a2; if (!off[cj] && notPaper(cj)) { off[cj] = 1; st2.push_back(cj); } } }
      int nOff = 0; for (int ci = 0; ci < cw2 * ch2; ci++) if (off[ci]) { nOff++; const int x0 = (ci % cw2) * cs, y0 = (ci / cw2) * cs; for (int y = y0; y < std::min(Ho, y0 + cs); y++) for (int x = x0; x < std::min(Wo, x0 + cs); x++) { const size_t o2 = (size_t)y * Wo + x; ng[o2] = 1; if (tru.size()) tru[4 * o2] = tru[4 * o2 + 1] = tru[4 * o2 + 2] = 255; } }
      log.num("edgeOff", jsToFixed((double)nOff / ((double)cw2 * ch2) * 100, 1));
    }
    // 곧게 펴진 글줄이 놓인 자리(뒤의 쪽 맞춤에 씀)
    for (size_t i = 0; i < R.size(); i++) { const BRow& row = *R[i]; if (row.rule) continue; const double den = jsMax(1e-6, M.HxAt(M.fR(row.ym)) - M.HxAt(M.fL(row.ym))), Xa = Wb * (M.HxAt(row.x0) - M.HxAt(M.fL(row.ym))) / den, Xb = Wb * (M.HxAt(row.x1) - M.HxAt(M.fL(row.ym))) / den;
      Curve c; for (int k2 = 0; k2 <= 10; k2++) { c.p.push_back((mL + Xa + (Xb - Xa) * k2 / 10) * so - (hasKeep ? cut[0] : 0)); c.c.push_back((mT + Y[i]) * so - (hasKeep ? cut[1] : 0)); } c.th = xh * so; OUT.tlines.push_back(c); }
    OUT.W = Wo; OUT.H = Ho; OUT.ng = std::move(ng); OUT.black = black; OUT.xh = xo; OUT.tru = std::move(tru);
  }
  tmAdd("polish");
  { const double fx = OUT.W / OW, fy = OUT.H / OH; if (hasKeep) { OUT.frame[0] = 0; OUT.frame[1] = OUT.W; OUT.frame[2] = 0; OUT.frame[3] = OUT.H; } else { OUT.frame[0] = mL * fx; OUT.frame[1] = (mL + Wb) * fx; OUT.frame[2] = mT * fy; OUT.frame[3] = (mT + Hb) * fy; } }
  log.num("rho", jsToFixed((M.fR(ymid) - M.fL(ymid)) / W, 3));
  { std::string s = "{"; for (size_t i = 0; i < OUT.tms.size(); i++) { if (i) s += ','; s += "\"" + OUT.tms[i].first + "\":" + JLog::n(jsRound(OUT.tms[i].second)); } log.raw("times", s + "}"); log.num("total", jsRound(std::chrono::duration<double, std::milli>(CK::now() - T0).count())); }
  OUT.ok = true; OUT.logJson = log.json(); return OUT;
