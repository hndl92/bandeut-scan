# MainActivity.java 에 네이티브 엔진(시험) 다리를 넣음: python3 patch_java.py <원본> <결과>
import sys
s=open(sys.argv[1]).read()
if 'natScanFile' in s: sys.exit('이미 들어 있음')
def rep(a,b):
    global s
    assert s.count(a)==1, (s.count(a), a[:60]); s=s.replace(a,b)
rep('                .addPathHandler("/photo/", this::photoResponse)', '                .addPathHandler("/nat/", this::natResponse)              // (시험) 앱 엔진이 편 결과: /nat/<번호>/<파일>\n                .addPathHandler("/photo/", this::photoResponse)')
a='    private final ExecutorService ocrExec = Executors.newSingleThreadExecutor();\n'
rep(a, '''    // ===== 네이티브 엔진 (시험, v2.8.42): 한 장 펴기를 C++(libbdscan.so, arm64)로. 라이브러리가 없거나 실패하면 페이지가 웹 엔진으로 처리 =====
    private static boolean NAT_OK = false;
    static { try { System.loadLibrary("bdscan"); NAT_OK = true; } catch (Throwable e) { NAT_OK = false; } }
    /** 사진 파일(in) + 모서리(q: 작업본 sw x sh 화소, 돌림 rot) → outDir 에 tru.bin · ng.bin(또는 bw8.bin) · info.json. "ok" 또는 웹 엔진으로 넘길 까닭. */
    private static native String natScanFile(String in, String outDir, double[] q, double sw, double sh, int rot, double longSide, int flags, double f35);
    private final ExecutorService natExec = Executors.newFixedThreadPool(2);
    private File natDir(String id) { return new File(new File(getCacheDir(), "nat"), id == null ? "x" : id.replaceAll("[^A-Za-z0-9]", "")); }
    private static void natWipe(File d) { File[] fs = d.listFiles(); if (fs != null) for (File f : fs) { //noinspection ResultOfMethodCallIgnored
            f.delete(); } //noinspection ResultOfMethodCallIgnored
        d.delete(); }
    private WebResourceResponse natResponse(String path) {
        try {
            String[] a = path.split("/", 2); if (a.length < 2 || !a[1].matches("[a-z0-9]+\\\\.(bin|json)")) return null;
            File f = new File(natDir(a[0]), a[1]); if (!f.isFile()) return null;
            return new WebResourceResponse(a[1].endsWith(".json") ? "application/json" : "application/octet-stream", null, new FileInputStream(f));
        } catch (Exception e) { return null; }
    }
''' + a)
a='    private class Bridge {\n'
rep(a, a + '''        /** (시험) 앱 엔진: 있나 · 사진 파일 받기(base64 조각, first 면 새로) · 펴기(끝나면 window.natDone(id, "ok" 또는 까닭)) · 임시 파일 지우기 */
        @JavascriptInterface
        public boolean natCan() { return NAT_OK; }
        @JavascriptInterface
        public boolean natPut(String id, String b64, boolean first) {
            try {
                File d = natDir(id); if (first) { natWipe(d); //noinspection ResultOfMethodCallIgnored
                    d.mkdirs(); }
                byte[] b = Base64.decode(b64, Base64.DEFAULT);
                try (FileOutputStream o = new FileOutputStream(new File(d, "in.jpg"), !first)) { o.write(b); }
                return true;
            } catch (Throwable e) { return false; }
        }
        @JavascriptInterface
        public void natScan(final String id, final String job) {
            natExec.execute(() -> {
                String st;
                try {
                    JSONObject j = new JSONObject(job); JSONArray qa = j.getJSONArray("q"); double[] q = new double[8]; for (int i = 0; i < 8; i++) q[i] = qa.getDouble(i);
                    File d = natDir(id);
                    st = !NAT_OK ? "nolib" : natScanFile(new File(d, "in.jpg").getPath(), d.getPath(), q, j.getDouble("sw"), j.getDouble("sh"), j.optInt("rot", 0), j.getDouble("long"),
                            (j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0), j.optDouble("f35", 0));
                } catch (Throwable e) { st = "java " + e.getClass().getSimpleName(); }
                final String js = "window.natDone&&window.natDone(" + JSONObject.quote(id) + "," + JSONObject.quote(st == null ? "null" : st) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }
        @JavascriptInterface
        public void natDrop(String id) { try { natWipe(natDir(id)); } catch (Throwable e) { /* 다음에 지움 */ } }

''')
open(sys.argv[2],'w').write(s); print('넣음')
