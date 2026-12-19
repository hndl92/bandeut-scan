  // (page2d 안) 글줄 묶음에서 쪽 전체의 잣대를 만듦. 안 되면 false(why)
  auto build = [&](const std::vector<Curve>& tls, const std::vector<Curve>* rls, Meas& MS) -> bool {
    std::vector<BRow> segs; for (auto& g : tls) { if (g.p.size() < 6) continue; BRow s; for (size_t i = 0; i < g.p.size(); i++) s.pts.push_back({g.p[i], g.c[i], 0}); sortPts(s.pts); s.x0 = s.pts.front()[0]; s.x1 = s.pts.back()[0]; s.ym = ymOf(s.pts); segs.push_back(s); }
    std::stable_sort(segs.begin(), segs.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; });
    std::vector<BRow> rows;
    auto joins = [&](const BRow& r, const BRow& sg) { const P3 *a = nullptr, *b = nullptr; if (sg.x0 >= r.x1 - 0.5 * xh) { a = &r.pts.back(); b = &sg.pts.front(); } else if (sg.x1 <= r.x0 + 0.5 * xh) { a = &sg.pts.back(); b = &r.pts.front(); } else return false;
      return (*b)[0] - (*a)[0] < 4 * xh && std::fabs((*b)[1] - (*a)[1]) < 0.4 * xh; };
    for (auto& sg : segs) { BRow* r0 = nullptr; for (auto& r : rows) if (std::fabs(r.ym - sg.ym) < 1.2 * xh && joins(r, sg)) { r0 = &r; break; }
      if (r0) { r0->pts.insert(r0->pts.end(), sg.pts.begin(), sg.pts.end()); sortPts(r0->pts); r0->x0 = jsMin(r0->x0, sg.x0); r0->x1 = jsMax(r0->x1, sg.x1); r0->ym = ymOf(r0->pts); } else rows.push_back(sg); }
    std::stable_sort(rows.begin(), rows.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; });
    for (auto& r : rows) { r.bad = false; for (size_t i = 1; i < r.pts.size(); i++) if (std::fabs(r.pts[i][1] - r.pts[i - 1][1]) > 0.5 * xh + 0.05 * std::fabs(r.pts[i][0] - r.pts[i - 1][0])) { r.bad = true; break; } }
    int nLong = 0; for (auto& r : rows) if (!r.bad && r.x1 - r.x0 >= 0.15 * W) nLong++;
    if (nLong < 6) BK_FAIL("few lines " + std::to_string(nLong));
    double& Lx = MS.Lx; double& Rx = MS.Rx; Lx = BK.x0 * W; Rx = BK.x1 * W; log.num("fl", 1); log.num("fr", 1);   // (상자가 주어짐: JS 의 mode() 로 찾는 길은 안 탐)
    if (Rx - Lx < 0.4 * W) BK_FAIL("not a text block");
    std::vector<BRow>& body = MS.body; body.clear(); for (auto& r : rows) if (!r.bad && r.x0 >= Lx - 0.03 * W && r.x1 <= Rx + 0.03 * W && r.x1 - r.x0 >= 0.05 * W && (r.ym >= BK.y0 * H - 2.5 * xh && r.ym <= BK.y1 * H + 2.5 * xh)) body.push_back(r);
    if (body.size() < 6) BK_FAIL("few body lines");
    // 줄을 진짜 끝까지 이어 가며 그 높이도 잼(책 안쪽으로 말리는 곳이 줄 찾기가 멈추는 바로 그 자리)
    for (auto& r : body) { std::vector<P2> add; const double a = endOf(r, -1, &add), b = endOf(r, 1, &add); r.add = add; r.tx0 = add.size() ? jsMin(r.x0, a) : r.x0; r.tx1 = add.size() ? jsMax(r.x1, b) : r.x1; }
    joinN += joinRowPieces(body); log.num("join", joinN);
    for (auto& r : body) { if (r.add.size()) { for (auto& q : r.add) r.pts.push_back({q[0], q[1], 0}); sortPts(r.pts); } r.x0 = jsMin(r.x0, r.tx0); r.x1 = jsMax(r.x1, r.tx1); r.add.clear(); }
    VD yms; for (auto& r : body) yms.push_back(r.ym); const double ymidG = median(yms);
    // 상자의 옆선: 줄 끝들에 맞춘 완만한 곡선(2차) - 들여쓴 첫 줄 · 짧은 끝 줄은 안쪽, 동떨어진 점은 바깥으로 빠짐
    auto endsSide = [&](const std::vector<P2>& pts, int outer, double fb) { SideF R; R.f = [fb](double) { return fb; }; R.n = -1; VD xs; for (auto& q : pts) xs.push_back(q[1]); const double ox = percentile(xs, outer < 0 ? 15 : 85);
      std::vector<P2> use; for (auto& q : pts) if (std::fabs(q[1] - ox) < 1.0 * xh) use.push_back(q); auto c = std::make_shared<VD>(); bool has = false; const int Hh = H;
      auto fq = [c, Hh](double y) { return (*c)[0] + (*c)[1] * (y - Hh / 2.0) / Hh + (*c)[2] * jsPow((y - Hh / 2.0) / Hh, 2); };
      for (int it = 0; it < 5 && use.size() >= 5; it++) { std::vector<VD> A(3, VD(3, 0.0)); VD B3(3, 0.0);
        for (auto& q : use) { const double u = (q[0] - H / 2.0) / H, f[3] = {1, u, u * u}; for (int a = 0; a < 3; a++) { B3[a] += f[a] * q[1]; for (int b2 = 0; b2 < 3; b2++) A[a][b2] += f[a] * f[b2]; } }
        if (use.size() < 8) A[2][2] += 1e9;
        VD cc; if (!solveN(A, B3, cc)) return R; *c = cc; has = true;
        use.clear(); for (auto& q : pts) { const double d = (q[1] - fq(q[0])) * outer; if (d > -0.6 * xh && d < 1.5 * xh) use.push_back(q); } }
      if (has && use.size() >= 5) { R.f = fq; R.n = -(int)use.size(); } return R; };
    std::vector<P2> pl, pr; for (auto& r : body) pl.push_back({r.ym, endOf(r, -1, nullptr)}); const SideF sl = endsSide(pl, -1, Lx); for (auto& r : body) pr.push_back({r.ym, endOf(r, 1, nullptr)}); const SideF sr = endsSide(pr, 1, Rx);
    std::function<double(double)>& fL = MS.fL; std::function<double(double)>& fR = MS.fR; fL = sl.f; fR = sr.f;
    // 그림 · 표가 섞인 쪽: 옆선은 문단 끝선을 지나는 직선 하나를 상자 전체에
    log.num("mixed", 0); log.raw("straight", "null");
    { std::vector<BRow*> para; for (auto& r : body) if (r.x1 - r.x0 >= 0.5 * (Rx - Lx)) para.push_back(&r); std::stable_sort(para.begin(), para.end(), [](const BRow* a, const BRow* b) { return a->ym < b->ym; });
      if (para.size() >= 4) { VD gp; for (size_t i = 1; i < para.size(); i++) gp.push_back(para[i]->ym - para[i - 1]->ym); double sp1 = median(gp); if (!sp1) sp1 = 2.5 * xh;
        double gmx = -INFINITY; for (double v : gp) gmx = jsMax(gmx, v); const double gTop = (para[0]->ym - BK.y0 * H) / sp1, gBot = (BK.y1 * H - para.back()->ym) / sp1, gIn = gmx / sp1; if (!log.has("gaps")) log.arr("gaps", {jsToFixed(gTop, 1), jsToFixed(gBot, 1), jsToFixed(gIn, 1)});
        if (mixedPage < 0) mixedPage = (gTop > 5 || gBot > 6 || gIn > 5) ? 1 : 0;
        if (mixedPage == 1) { log.num("mixed", 1);
          auto st = [&](int outer, SideF& o) { std::vector<P2> pts; for (BRow* r : para) pts.push_back({r->ym, endOf(*r, outer, nullptr)}); bool hb = false; double bsc = 0; std::vector<P2> binl;
            for (size_t i = 0; i < pts.size(); i++) for (size_t j = i + 1; j < pts.size(); j++) { const double ya = pts[i][0], xa = pts[i][1], yb = pts[j][0], xb = pts[j][1]; if (std::fabs(yb - ya) < 0.15 * H) continue; const double b = (xb - xa) / (yb - ya); if (std::fabs(b) > 0.08) continue; const double a = xa - b * ya;
              std::vector<P2> inl; for (auto& q : pts) if (std::fabs(q[1] - (a + b * q[0])) < 0.4 * xh) inl.push_back(q); const double sc2 = inl.size() + 1e-4 * outer * (a + b * ymidG); if (!hb || sc2 > bsc) { hb = true; bsc = sc2; binl = inl; } }
            if (!hb || binl.size() < jsMax(4, 0.4 * pts.size())) return false;
            const double n = binl.size(); double my = 0, mx = 0; for (auto& q : binl) my += q[0]; my = my / n; for (auto& q : binl) mx += q[1]; mx = mx / n; double sxy = 0, syy = 0; for (auto& q : binl) { sxy += (q[0] - my) * (q[1] - mx); syy += jsPow(q[0] - my, 2); }
            const double b = syy ? sxy / syy : 0; o.f = [mx, b, my](double y) { return mx + b * (y - my); }; o.n = (int)n; return true; };
          SideF a, b; const bool ha = st(-1, a), hb2 = st(1, b); if (ha) fL = a.f; if (hb2) fR = b.f; log.arr("straight", {ha ? (double)a.n : 0.0, hb2 ? (double)b.n : 0.0}); } } }
    log.arr("sides", {(double)sl.n, (double)sr.n});
    { std::string s = "[[" + JLog::n(jsRound(Lx)) + "," + JLog::n(jsRound(Rx)) + "],["; for (int k = 0; k < 3; k++) { const double t = k == 0 ? 0.1 : k == 1 ? 0.5 : 0.9; s += (k ? "," : "") + JLog::n(jsRound(fL(t * H))); } s += "],["; for (int k = 0; k < 3; k++) { const double t = k == 0 ? 0.1 : k == 1 ? 0.5 : 0.9; s += (k ? "," : "") + JLog::n(jsRound(fR(t * H))); } log.raw("sideX", s + "]]"); }
    static const double gs = 4; int& nx = MS.nx; nx = (int)std::ceil(W / gs) + 1; { int nf = 0; for (auto& r : body) if (r.x1 - r.x0 >= 0.6 * (Rx - Lx)) nf++; if (nf < 3) BK_FAIL("few full lines"); }
    // 그림 상자 · 표의 가로선도 면의 휨을 알려 줌(글줄 없는 구간의 근거). 글줄 바로 곁의 선(밑줄 따위)은 뺌
    log.num("rules", 0);
    if (rls && rls->size()) { std::vector<BRow*> bs; for (auto& r : body) bs.push_back(&r); std::stable_sort(bs.begin(), bs.end(), [](const BRow* a, const BRow* b) { return a->ym < b->ym; }); VD dd; for (size_t i = 1; i < bs.size(); i++) { const double v = bs[i]->ym - bs[i - 1]->ym; if (v > 0.6 * xh) dd.push_back(v); }
      double spb = dd.size() ? median(dd) : NAN; if (!(spb == spb) || !spb) spb = 2.5 * xh; std::vector<BRow> add;
      for (auto& g : *rls) { if (g.p.size() < 6) continue; std::vector<P3> o; for (size_t i = 0; i < g.p.size(); i++) if (std::isfinite(g.p[i]) && std::isfinite(g.c[i])) o.push_back({g.p[i], g.c[i], 0}); sortPts(o); if (o.size() < 6) continue;
        const double x0 = o.front()[0], x1 = o.back()[0], ym = ymOf(o);
        if (x1 - x0 < 0.3 * (Rx - Lx) || x0 < Lx - 0.06 * W || x1 > Rx + 0.06 * W || ym < BK.y0 * H - xh || ym > BK.y1 * H + xh) continue;
        bool dup = false; for (auto& r : add) if (std::fabs(r.ym - ym) < 0.6 * xh) dup = true; if (dup) continue;
        { std::vector<BRow*> nearR; for (auto& r : body) if (!r.rule && std::fabs(r.ym - ym) < 0.7 * spb && jsMin(r.x1, x1) - jsMax(r.x0, x0) > 0) nearR.push_back(&r);
          if (nearR.size()) { if (x1 - x0 < 0.6 * (Rx - Lx) || !inFig(FIGS, (x0 + x1) / 2, ym, xh)) continue; for (BRow* r : nearR) r->weak = true; } }
        BRow nr; nr.pts = o; nr.x0 = x0; nr.x1 = x1; nr.ym = ym; nr.rule = true; nr.bad = false; add.push_back(nr); }
      for (auto& r : add) body.push_back(r); log.num("rules", (double)add.size()); }
    { const int nw = figWeak(FIGS, body, xh); int nb = 0; for (auto& r : body) if (!r.rule) nb++; log.arr("figW", {(double)FIGS.size(), (double)nw, (double)nb}); }
    // 줄마다 잉크에서 점을 다시 재고(글자가 큰 줄은 제 높이로), 쪽 전체를 매끈한 한 면에 맞춤
    for (auto& r : body) { if (r.rule) continue; const bool big = r.hx > xh; RawLine rl; if (big) { BRow t2 = r; const double dy = r.hasDy ? r.dy : 0; for (auto& q : t2.pts) q[1] = q[1] + dy; rl = rawLine(t2, inkP, W, H, r.hx); } else rl = rawLine(r, inkP, W, H, xh); r.pts = rl.pts; r.has3 = rl.has3; }
    SurfB SF = fitSurfaceB(body, W, H, xh); log.raw("surface", SF.ok ? "true" : "false");
    if (!SF.ok) { hand = true; BK_FAIL("no surface (web)"); }   // (웹은 줄마다 따로 곡선을 그리는 예전 길로 감 - 드묾, 웹 엔진에 넘김)
    { int n = 0;
      for (bool again = true; again;) { again = false;
        for (size_t i = 0; i < body.size() && !again; i++) for (size_t j = i + 1; j < body.size(); j++) { BRow& a = body[i]; BRow& b = body[j]; if (a.rule || b.rule) continue;
            if (std::fabs(a.v - b.v) >= 0.4 * xh || jsMin(a.x1, b.x1) - jsMax(a.x0, b.x0) > 0) continue;
            const double la = a.x1 - a.x0, lb = b.x1 - b.x0; a.v = (a.v * la + b.v * lb) / (la + lb); a.pts.insert(a.pts.end(), b.pts.begin(), b.pts.end()); sortPts(a.pts); a.x0 = jsMin(a.x0, b.x0); a.x1 = jsMax(a.x1, b.x1); a.ym = ymOf(a.pts);
            body.erase(body.begin() + j); n++; again = true; break; } }
      sameLine = n; log.num("sameLine", n); }
    for (auto& r : body) { r.cv.assign(nx, 0.f); for (int i = 0; i < nx; i++) r.cv[i] = (float)(r.v + SF.gC(i * gs, r.v)); r.hasCv = true; }
    for (auto& r : body) r.cvS = r.cv;
    { std::vector<BRow*> bp; for (auto& r : body) bp.push_back(&r); const Wave wv = localWave(bp, SF.g, gs, nx, xh); log.raw("wave", "{\"used\":" + JLog::n(wv.used) + ",\"peak\":" + JLog::n(wv.peak) + ",\"dbg\":null}"); }
    // 이웃 줄을 가로지르는 줄(잘못 이어진 줄)은 뺌. 이어 그린 곡선은 윗줄 아래에 둠(줄은 서로 안 넘음)
    std::stable_sort(body.begin(), body.end(), [](const BRow& a, const BRow& b) { return a.ym < b.ym; });
    std::vector<BRow*>& keep = MS.R; keep.clear(); keep.push_back(&body[0]);
    for (size_t bi = 1; bi < body.size(); bi++) { BRow& r = body[bi]; BRow& p = *keep.back(); bool ok = true;
      for (double i = std::ceil(jsMax(jsMax(r.x0, p.x0), Lx) / gs); i <= std::floor(jsMin(jsMin(r.x1, p.x1), Rx) / gs) && i < nx; i++) if ((double)r.cv[(size_t)i] - (double)p.cv[(size_t)i] < 0.5 * xh) { ok = false; break; } if (ok) keep.push_back(&r); }
    auto seen = [](const BRow& r, double x) { return x >= r.x0 && x <= r.x1; };
    { VD ds; for (size_t i = 1; i < keep.size(); i++) ds.push_back(keep[i]->ym - keep[i - 1]->ym); const double md = median(ds);
      for (long i = (long)keep.size() - 1; i >= 1; i--) if (keep[i]->ym - keep[i - 1]->ym < 0.55 * md) keep.erase(keep.begin() + i); }
    for (size_t k = 1; k < keep.size(); k++) { BRow& a = *keep[k - 1]; BRow& b = *keep[k]; const double gap = jsMax(0.5 * xh, 0.6 * (b.ym - a.ym));
      for (int i = 0; i < nx; i++) { const double x = i * gs; if (!seen(b, x) && (double)b.cv[i] - (double)a.cv[i] < gap) b.cv[i] = (float)((double)a.cv[i] + gap); } }
    for (long k = (long)keep.size() - 2; k >= 0; k--) { BRow& a = *keep[k]; BRow& b = *keep[k + 1]; const double gap = jsMax(0.5 * xh, 0.6 * (b.ym - a.ym));
      for (int i = 0; i < nx; i++) { const double x = i * gs; if (!seen(a, x) && (double)b.cv[i] - (double)a.cv[i] < gap) a.cv[i] = (float)((double)b.cv[i] - gap); } }
    std::vector<BRow*>& R = keep; log.num("rows", (double)R.size()); log.num("body", (double)body.size());
    if ((double)R.size() + sameLine < 6) BK_FAIL("rows cross");
    auto cyAt = [&](const BRow& r, double x) { const double f = clampd(x / gs, 0, nx - 1.001); const int i = (int)f; const double tt = f - i; return r.cv[i] * (1 - tt) + r.cv[i + 1] * tt; };
    auto cySAt = [&](const BRow& r, double x) { const std::vector<float>& c = r.cvS.size() ? r.cvS : r.cv; const double f = clampd(x / gs, 0, nx - 1.001); const int i = (int)f; const double tt = f - i; return c[i] * (1 - tt) + c[i + 1] * tt; };
    // 줄마다 글자 간격: 줄을 가로지르는 잉크의 되풀이 주기를 창마다
    std::vector<Samp> samp;
    for (BRow* rp : R) { BRow& r = *rp; const int x0 = (int)jsMax(0, std::ceil(r.x0)), x1 = (int)jsMin(W - 1, std::floor(r.x1)); if (x1 - x0 < 14 * xh || r.rule) continue;
      std::vector<float> prof(x1 - x0 + 1);
      for (int x = x0; x <= x1; x++) { const double c = cyAt(r, x); double s2 = 0; for (double y = jsRound(c - 0.55 * xh); y <= jsRound(c + 0.55 * xh); y++) if (y >= 0 && y < H) s2 += 255 - G[(size_t)y * W + x]; prof[x - x0] = (float)s2; }
      const int win = (int)jsRound(12 * xh), step = (int)jsRound(3 * xh), lo = (int)jsRound(0.7 * xh), hi = (int)jsRound(1.8 * xh);
      for (int a = 0; a + win <= (int)prof.size(); a += step) {
        double m = 0; for (int i = 0; i < win; i++) m += prof[a + i]; m /= win; double v0 = 0; for (int i = 0; i < win; i++) v0 += jsPow(prof[a + i] - m, 2); if (v0 <= 0) continue;
        std::vector<float> ac(hi + 2, 0.f); for (int L = lo - 1; L <= hi + 1; L++) { double s2 = 0; for (int i = 0; i + L < win; i++) s2 += (prof[a + i] - m) * (prof[a + i + L] - m); ac[L] = (float)(s2 / v0 * win / (win - L)); }
        int bL = -1; double bv = 0.2; for (int L = lo; L <= hi; L++) if (ac[L] > bv && ac[L] >= ac[L - 1] && ac[L] >= ac[L + 1]) { bv = ac[L]; bL = L; }
        if (bL < 0) continue; const double den = (double)ac[bL - 1] - 2 * (double)ac[bL] + (double)ac[bL + 1], off = den < 0 ? 0.5 * ((double)ac[bL - 1] - (double)ac[bL + 1]) / den : 0;
        const double xc = x0 + a + win / 2.0; samp.push_back({xc, cyAt(r, xc), bL + off, rp}); } }
    // 간격을 가로(h, 상자를 12칸으로)와 세로(g, 고른 변화)로: p(x, y) = h(x) g(y)
    static const int NB = 12; auto bx = [&](double x) { return (int)clampd(std::floor((x - Lx) / ((Rx - Lx) / NB)), 0, NB - 1); }; double& ymid = MS.ymid; ymid = (R.front()->ym + R.back()->ym) / 2;
    VD& h = MS.h; h.assign(NB, 1.0); double& gA = MS.gA; double& gB = MS.gB; gA = 0; gB = 0; auto gOf = [&](double y) { return jsExp(gA + gB * (y - ymid) / H); };
    double span = 0;
    if (samp.size()) { std::map<BRow*, double> hr; for (auto& q : samp) if (!hr.count(q.r)) hr[q.r] = rowLetterH(*q.r, inkP, W, H, xh).raw;
      VD hs; for (auto& q : samp) { const double v = hr[q.r]; if (v > 0) hs.push_back(v); } std::sort(hs.begin(), hs.end()); const double dom = hs.size() ? hs[hs.size() >> 1] : 0; VD font = {(double)samp.size(), 0, dom};
      if (dom) { std::vector<Samp> s2; for (auto& q : samp) { const double v = hr[q.r]; if (v > 0.8 * dom && v < 1.25 * dom) s2.push_back(q); } samp = s2; } font[1] = (double)samp.size();
      if (samp.size() >= 8) { VD ps; for (auto& q : samp) ps.push_back(q.p); double bc = 0; int bn = -1; for (double c : ps) { int n = 0; for (double v : ps) if (std::fabs(v - c) <= 0.1 * c) n++; if (n > bn) { bn = n; bc = c; } }
        VD pc; for (double v : ps) if (std::fabs(v - bc) <= 0.1 * bc) pc.push_back(v); const double cm = median(pc); std::vector<Samp> s2; for (auto& q : samp) if (std::fabs(q.p - cm) <= 0.1 * cm) s2.push_back(q); samp = s2; font.push_back((double)samp.size()); }
      log.arr("font", font); }
    double medP; { VD ps; for (auto& q : samp) ps.push_back(q.p); medP = samp.size() ? median(ps) : 1.3 * xh; std::vector<Samp> s2; for (auto& q : samp) if (std::fabs(q.p - medP) < 0.25 * medP) s2.push_back(q); samp = s2; }
    { VD ys; for (auto& q : samp) ys.push_back(q.y); span = ys.size() ? jsToFixed((percentile(ys, 90) - percentile(ys, 10)) / H, 2) : 0; log.num("span", span); }
    log.num("samples", (double)samp.size());
    const bool usePitch = samp.size() >= 20;
    if (usePitch) for (int it = 0; it < 3; it++) {
      for (int k = 0; k < NB; k++) { VD v; for (auto& q : samp) if (bx(q.x) == k) v.push_back(q.p / gOf(q.y)); h[k] = v.size() >= 3 ? median(v) : NAN; }
      for (int k = 0; k < NB; k++) if (std::isnan(h[k])) { int a = k - 1, b = k + 1; while (a >= 0 && std::isnan(h[a])) a--; while (b < NB && std::isnan(h[b])) b++; h[k] = a < 0 && b >= NB ? medP : a < 0 ? h[b] : b >= NB ? h[a] : h[a] + (h[b] - h[a]) * (k - a) / (b - a); }
      double sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0; for (auto& q : samp) { const double u = (q.y - ymid) / H, v = jsLog(q.p / h[bx(q.x)]); sx += u; sy += v; sxx += u * u; sxy += u * v; n++; }
      gB = n > 2 ? (n * sxy - sx * sy) / jsMax(1e-9, n * sxx - sx * sx) : 0; gA = n ? (sy - gB * sx) / n : 0; gB = clampd(gB, -1.5, 1.5); { const double kS = clampd((span - 0.2) / 0.2, 0, 1); if (kS < 1) { gB *= kS; gA = n ? (sy - gB * sx) / n : 0; } }
    } else h.assign(NB, medP);
    { VD h2(NB); for (int k = 0; k < NB; k++) h2[k] = (h[std::max(0, k - 1)] + 2 * h[k] + h[std::min(NB - 1, k + 1)]) / 4; h = h2; }
    if (usePitch) { const double top = percentile(h, 85), all = jsMin(1, samp.size() / 60.0); VD h2(NB); for (int k = 0; k < NB; k++) { int n = 0; for (auto& q : samp) if (bx(q.x) == k) n++; h2[k] = top + (h[k] - top) * jsMin(1, n / 8.0) * all; } h = h2; }
    auto hAt = [&](double x) { const double f = clampd((x - Lx) / ((Rx - Lx) / NB) - 0.5, 0, NB - 1.001); const int i = (int)f; const double tt = f - i; return h[i] * (1 - tt) + h[std::min(NB - 1, i + 1)] * tt; };
    const double H0 = percentile(h, 85);
    { VD hh; for (double v : h) hh.push_back(jsToFixed(v / H0, 3)); log.arr("h", hh); log.num("g", jsToFixed(gB, 3)); }
    // 가로: 쪽 왼쪽부터 "지나온 글자 수" Hx(x) = ∫ 1/h
    VD& Hx = MS.Hx; Hx.assign(nx, 0.0); for (int i = 1; i < nx; i++) Hx[i] = Hx[i - 1] + gs / hAt((i - 0.5) * gs);
    auto HxAt = [&, hAt](double x) { const double f = x / gs; if (f <= 0) return f * gs / hAt(0); if (f >= nx - 1) return Hx[nx - 1] + (f - nx + 1) * gs / hAt(W); const int i = (int)f; const double tt = f - i; return Hx[i] * (1 - tt) + Hx[i + 1] * tt; };
    auto HxInv = [&, hAt](double v) { if (v <= 0) return v * hAt(0); if (v >= Hx[nx - 1]) return (nx - 1) * gs + (v - Hx[nx - 1]) * hAt(W); int a = 0, b = nx - 1; while (b - a > 1) { const int m2 = (a + b) >> 1; if (Hx[m2] <= v) a = m2; else b = m2; } const double dn = Hx[b] - Hx[a]; return (a + (v - Hx[a]) / (dn != 0 ? dn : 1)) * gs; };
    double& Wb = MS.Wb; Wb = H0 * (HxAt(fR(ymid)) - HxAt(fL(ymid)));
    auto xOf = [&, HxAt, HxInv](double X, double y) { const double a = HxAt(fL(y)), b = HxAt(fR(y)); return HxInv(a + X / Wb * (b - a)); };
    double& xf = MS.xf; { int k = 0; for (int i = 1; i < NB; i++) if (h[i] > h[k]) k = i; xf = Lx + (k + 0.5) * (Rx - Lx) / NB; }
    VD& Y = MS.Y; Y.assign(1, 0.0); for (size_t i = 1; i < R.size(); i++) { const double yA = cyAt(*R[i - 1], xf), yB = cyAt(*R[i], xf); Y.push_back(Y[i - 1] + (yB - yA) / gOf((yA + yB) / 2)); }
    double& Hb = MS.Hb; Hb = Y.back();
    // 상자 둘레의 쪽: 여백(편 그림 화소)
    const double gT = gOf(R.front()->ym), gBt = gOf(R.back()->ym);
    MS.mL = clampd(0.9 * (fL(ymid) - 0) * Wb / jsMax(1, fR(ymid) - fL(ymid)), 0.03 * Wb, 0.25 * Wb); MS.mR = clampd(0.9 * (W - fR(ymid)) * Wb / jsMax(1, fR(ymid) - fL(ymid)), 0.03 * Wb, 0.25 * Wb);
    const double capV = INFINITY;
    MS.mT = clampd(0.88 * cyAt(*R.front(), xf) / gT, 0.03 * Hb, capV); MS.mB = clampd(0.88 * (H - cyAt(*R.back(), xf)) / gBt, 0.03 * Hb, capV);
    // 편 그림 → 반듯하게 한 쪽: 두 줄 사이는 두 곡선을 섞고, 첫 줄 위 · 끝 줄 아래는 면의 기울기를 이어 감
    MS.yOf = [&, cyAt, cySAt, xOf](double X, double Yv, double* o) {
      size_t i = 0; while (Y.size() >= 2 && i < Y.size() - 2 && Y[i + 1] <= Yv) i++;
      double x = xOf(X, i == 0 && Yv < 0 ? cyAt(*R[0], xf) : cyAt(*R[i], xf)), y = 0;
      for (int it = 0; it < 2; it++) {
        if (Yv < 0) { const size_t j = std::min((size_t)2, R.size() - 1); const double a2 = cyAt(*R[0], x), aS = cySAt(*R[0], x), bS = cySAt(*R[j], x), dY = Y[j] - Y[0], f = jsMax(0, 1 + Yv / ((dY != 0 ? dY : 1) / jsMax(1, (double)j))); y = aS + f * (a2 - aS) + Yv * (bS - aS) / (dY != 0 ? dY : 1); }
        else if (Yv > Hb) { const long n2 = (long)R.size() - 1, j = std::max(0L, n2 - 2); const double a2 = cyAt(*R[n2], x), aS = cySAt(*R[n2], x), bS = cySAt(*R[j], x), dY = Y[n2] - Y[j], f = jsMax(0, 1 - (Yv - Hb) / ((dY != 0 ? dY : 1) / jsMax(1, (double)(n2 - j)))); y = aS + f * (a2 - aS) + (Yv - Hb) * (aS - bS) / (dY != 0 ? dY : 1); }
        else { const double dn = Y[i + 1] - Y[i], tt = (Yv - Y[i]) / (dn != 0 ? dn : 1); y = cyAt(*R[i], x) * (1 - tt) + cyAt(*R[i + 1], x) * tt; }
        x = xOf(X, y);
      }
      o[0] = x; o[1] = y; };
    MS.HxAt = HxAt; return true;
  };
