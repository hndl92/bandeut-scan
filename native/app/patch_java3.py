# v2.9.1: 다리 natOp(id, rid, job) - 같은 사진으로 종류 살피기 · 조각 · 다듬기 (bd::opFile)
import sys
p=sys.argv[1]; s=open(p).read()
a='    private static native void natForget(String in);\n'
assert s.count(a)==1 and 'natOpFile' not in s
s=s.replace(a,a+'    private static native String natOpFile(String op, String in, String outDir, double[] a, int rot);   // (v2.9.1) "kind" · "crop" · "near"\n')
a='        @JavascriptInterface\n        public void natScan(final String id, final String job) {'
assert s.count(a)==1
s=s.replace(a,'''        /** (v2.9.1) 같은 사진(앱이 한 번 푼 것)으로 종류 살피기 · 모델에 줄 조각(crop.bin) · 모델 뒤 다듬기 - 끝나면 window.natDone(rid, 결과) */
        @JavascriptInterface
        public void natOp(final String id, final String rid, final String job) {
            natExec.execute(() -> {
                String st;
                try {
                    JSONObject j = new JSONObject(job); JSONArray aa = j.optJSONArray("a"); double[] a = new double[aa == null ? 0 : aa.length()]; for (int i = 0; i < a.length; i++) a[i] = aa.getDouble(i);
                    File d = natDir(id);
                    st = !NAT_OK ? "nolib" : natOpFile(j.getString("op"), new File(d, "in.jpg").getPath(), d.getPath(), a, j.optInt("rot", 0));
                } catch (Throwable e) { st = "java " + e.getClass().getSimpleName(); }
                final String js = "window.natDone&&window.natDone(" + JSONObject.quote(rid) + "," + JSONObject.quote(st == null ? "null" : st) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }
'''+a)
open(p,'w').write(s); print('ok')
