// ---- (scan3d.js 1036~1290) D3.page2d 앞부분: 쪽을 네 모서리로 반듯하게 → 글줄 → 줄 끝 → 옆선 → 한 면 → 글자 간격
// 앱 엔진은 "글 상자가 주어진 쪽"(opts.block)만 맡음 - 책 흐름은 늘 이 길. 상자 없이 부르는 예전 길 · 면 맞춤이 안 되는 드문 경우는 why 에 까닭을 적고 웹 엔진에 넘김(hand = true).
struct JLog { std::vector<std::string> keys; std::map<std::string, std::string> v;
  void raw(const std::string& k, const std::string& j) { if (!v.count(k)) keys.push_back(k); v[k] = j; }
  static std::string n(double x) { if (!std::isfinite(x)) return "null"; char b[40]; snprintf(b, sizeof b, "%.17g", x); return b; }
  void num(const std::string& k, double x) { raw(k, n(x)); } void str(const std::string& k, const std::string& s) { raw(k, "\"" + s + "\""); }
  void arr(const std::string& k, const VD& a) { std::string s = "["; for (size_t i = 0; i < a.size(); i++) { if (i) s += ','; s += n(a[i]); } raw(k, s + "]"); }
  bool has(const std::string& k) const { return v.count(k) > 0; }
  std::string json() const { std::string s = "{"; for (size_t i = 0; i < keys.size(); i++) { if (i) s += ','; s += "\"" + keys[i] + "\":" + v.at(keys[i]); } return s + "}"; } };
struct SideF { std::function<double(double)> f; int n = 0; bool ok = true; };
struct Samp { double x, y, p; BRow* r; };
#define BK_FAIL(msg) { log.str("why", msg); why = msg; return false; }
struct Meas { std::vector<BRow> body; std::vector<BRow*> R; VD Y, h, Hx; double Lx = 0, Rx = 0, gA = 0, gB = 0, ymid = 0, Wb = 0, Hb = 0, mL = 0, mR = 0, mT = 0, mB = 0, xf = 0; int nx = 0;
  std::function<double(double)> fL, fR, HxAt; std::function<void(double, double, double*)> yOf; };   // (build 가 채움. 안의 함수들이 이 값들을 가리키므로 복사 · 이동하지 않고 포인터로만 다룸)
