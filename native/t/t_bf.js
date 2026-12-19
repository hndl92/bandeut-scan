async (urls, cmp) => {
  const out = {};
  BK_PREP
  // 웹 결과와 C++ 결과(JSON 글)를 잎마다 견줌: 수는 값이 같아야 하고(잰 시간 up.ms 만 빼고), 글 · 참거짓 · 없음도 같아야 함
  const deep = (a, b, path, R) => { if (path === ".up.ms") return; const ta = a === null ? "null" : Array.isArray(a) ? "arr" : typeof a, tb = b === null ? "null" : Array.isArray(b) ? "arr" : typeof b;
    if (ta === "arr" && tb === "arr") { if (a.length !== b.length) { R.n += Math.abs(a.length - b.length); if (R.first < 0) R.first = path + ".length " + a.length + "/" + b.length; } for (let i = 0; i < Math.min(a.length, b.length); i++) deep(a[i], b[i], path + "[" + i + "]", R); return; }
    if (ta === "object" && tb === "object") { for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) { if (!(k in a) || !(k in b)) { R.n++; if (R.first < 0) R.first = path + "." + k + (k in a ? " 웹에만" : " 앱에만"); continue; } deep(a[k], b[k], path + "." + k, R); } return; }
    R.len++; if (ta === "number" && tb === "number") { if (a !== b) { R.n++; R.max = Math.max(R.max, Math.abs(a - b)); if (R.first < 0) R.first = path + " " + a + "/" + b; } return; }
    if (ta !== tb || a !== b) { R.n++; if (R.first < 0) R.first = path + " " + String(a).slice(0, 40) + "/" + String(b).slice(0, 40); } };
  for (let a = 0; a < urls.length; a++) {
    const bm = await createImageBitmap(await (await fetch(urls[a])).blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" }), cv_ = document.createElement("canvas"); cv_.width = bm.width; cv_.height = bm.height; cv_.getContext("2d", { willReadFrequently: true }).drawImage(bm, 0, 0);
    const pages = bfPrep(cv_);
    for (let k = 0; k < pages.length; k++) { const A = (a + 1) + "_" + (k + 1) + "_", p = pages[k], t0 = performance.now(); let f = null, err = ""; try { f = D3.findBlock2d(cv_, p.quad, false, p.hint || undefined); } catch (e) { err = String(e).slice(0, 80); f = { err: 1 }; } const ms = Math.round(performance.now() - t0);
      const web = JSON.parse(JSON.stringify(f)); let nat = null; try { nat = JSON.parse(await (await fetch("theme/zz_n_" + A + "fb.bin")).text()); } catch (e) { nat = { parse: String(e).slice(0, 60) }; }
      const R = { len: 0, plen: 0, n: 0, max: 0, first: -1, f: 1 }; deep(web, nat, "", R); R.plen = R.len; out[A + "fb"] = R;
      out["_" + A] = (f.kind || (f.q ? "?" : "none")) + " " + ms + "ms" + (p.hint ? " 짝" : "") + (f.widened ? " 넓힘" : "") + (f.why ? " (" + f.why + ")" : "") + (f.kind === "text" ? " 줄 " + f.rows + " 번호 " + f.pno + (f.alt ? " alt" : "") + " ref " + JSON.stringify(f.fol.ref) + " up " + JSON.stringify(f.up) : "") + err; } }
  return out;
}
