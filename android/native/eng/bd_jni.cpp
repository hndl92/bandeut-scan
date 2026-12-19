// 안드로이드 앱(MainActivity)에서 부르는 문. 안드로이드가 아니면 비어 있음.
#ifdef __ANDROID__
#include <jni.h>
#include <vector>
#include <exception>
#include "bd_api.h"
extern "C" JNIEXPORT jstring JNICALL Java_io_github_hndl92_bandeutscan_MainActivity_natScanFile(JNIEnv* env, jclass, jstring jin, jstring jout, jdoubleArray jq, jdouble sw, jdouble sh, jint rot, jdouble longSide, jint flags, jdouble f35) {
  std::string st;
  try {
    if (!jin || !jout || !jq || env->GetArrayLength(jq) < 8) return env->NewStringUTF("args");
    const char* in = env->GetStringUTFChars(jin, nullptr); const char* out = env->GetStringUTFChars(jout, nullptr); jdouble q[8]; env->GetDoubleArrayRegion(jq, 0, 8, q);
    try { st = bd::scanFile(in, out, q, sw, sh, rot, longSide, flags, f35); } catch (const std::exception& e) { st = std::string("err ") + e.what(); } catch (...) { st = "err"; }
    env->ReleaseStringUTFChars(jin, in); env->ReleaseStringUTFChars(jout, out);
  } catch (...) { st = "err"; }
  for (char& c : st) if ((unsigned char)c < 32 || (unsigned char)c > 126) c = ' ';                 // (자바 글자열로: 아스키만)
  if (st.size() > 300) st.resize(300);
  return env->NewStringUTF(st.c_str());
}
extern "C" JNIEXPORT jstring JNICALL Java_io_github_hndl92_bandeutscan_MainActivity_natCornersFile(JNIEnv* env, jclass, jstring jin, jdouble sw, jdouble sh, jint rot) {
  std::string st;
  try { if (!jin) return env->NewStringUTF("args"); const char* in = env->GetStringUTFChars(jin, nullptr);
    try { st = bd::cornersFile(in, sw, sh, rot); } catch (const std::exception& e) { st = std::string("err ") + e.what(); } catch (...) { st = "err"; }
    env->ReleaseStringUTFChars(jin, in);
  } catch (...) { st = "err"; }
  for (char& c : st) if ((unsigned char)c < 32 || (unsigned char)c > 126) c = ' ';
  if (st.size() > 400) st.resize(400);
  return env->NewStringUTF(st.c_str());
}
extern "C" JNIEXPORT void JNICALL Java_io_github_hndl92_bandeutscan_MainActivity_natForget(JNIEnv* env, jclass, jstring jin) {
  try { if (!jin) return; const char* in = env->GetStringUTFChars(jin, nullptr); try { bd::forgetPhoto(in); } catch (...) {} env->ReleaseStringUTFChars(jin, in); } catch (...) {}
}

extern "C" JNIEXPORT jstring JNICALL Java_io_github_hndl92_bandeutscan_MainActivity_natOpFile(JNIEnv* env, jclass, jstring jop, jstring jin, jstring jout, jdoubleArray ja, jint rot) {
  std::string st;
  try { if (!jop || !jin || !jout) return env->NewStringUTF("args"); const char* op = env->GetStringUTFChars(jop, nullptr); const char* in = env->GetStringUTFChars(jin, nullptr); const char* out = env->GetStringUTFChars(jout, nullptr);
    std::vector<double> a; if (ja) { const jsize n = env->GetArrayLength(ja); a.resize(n); if (n) env->GetDoubleArrayRegion(ja, 0, n, a.data()); }
    try { st = bd::opFile(op, in, out, a.data(), (int)a.size(), rot); } catch (const std::exception& e) { st = std::string("err ") + e.what(); } catch (...) { st = "err"; }
    env->ReleaseStringUTFChars(jop, op); env->ReleaseStringUTFChars(jin, in); env->ReleaseStringUTFChars(jout, out);
  } catch (...) { st = "err"; }
  for (char& c : st) if ((unsigned char)c < 32 || (unsigned char)c > 126) c = ' ';
  if (st.size() > 600) st.resize(600);
  return env->NewStringUTF(st.c_str());
}
#endif
