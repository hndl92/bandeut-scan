# MainActivity.java (v2.8.43) 에 더함: 고른 사진을 앱이 직접 읽기(natPick), 앱 엔진 모서리 찾기(natCorners), 푼 사진 잊기. python3 patch_java2.py <원본> <결과>
import sys
s=open(sys.argv[1]).read()
if 'natCornersFile' in s: sys.exit('이미 들어 있음')
def rep(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:60]); s=s.replace(a,b)
a='    private static native String natScanFile(String in, String outDir, double[] q, double sw, double sh, int rot, double longSide, int flags, double f35);\n'
rep(a, a+'''    /** (v2.9.0) 문서 모서리 찾기: 작업본(sw x sh, 돌림 rot) 화소로 "ok x0 y0 .. x3 y3 uncertain found ms" 또는 까닭. 푼 사진은 펴기 때 다시 씀 → natForget 로 지움. */
    private static native String natCornersFile(String in, double sw, double sh, int rot);
    private static native void natForget(String in);
    /** (v2.9.0) 방금 고른 사진들의 주소: 페이지가 사진 바이트를 다리로 보내지 않고 앱이 그 파일을 직접 읽게 (이름 + 크기로 찾음) */
    private final ArrayList<Uri> natUris = new ArrayList<>();
    private final HashMap<Uri, String> natKeys = new HashMap<>();
    private void natRemember(Uri[] r) {
        if (r == null) return;
        synchronized (natUris) { for (Uri u : r) if (u != null) { natUris.remove(u); natUris.add(u); } while (natUris.size() > 120) natKeys.remove(natUris.remove(0)); }
    }
    private Uri natFind(String name, long size) {
        synchronized (natUris) {
            Uri bySize = null; int nSize = 0;
            for (int i = natUris.size() - 1; i >= 0; i--) {
                Uri u = natUris.get(i); String k = natKeys.get(u);
                if (k == null) {
                    k = "?";
                    try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                        if (c != null && c.moveToFirst()) k = c.getString(0) + "|" + c.getLong(1);
                    } catch (Throwable e) { k = "?"; }
                    natKeys.put(u, k);
                }
                if (k.equals(name + "|" + size)) return u;
                if (k.endsWith("|" + size)) { bySize = u; nSize++; }
            }
            return nSize == 1 ? bySize : null;           // (이름이 다르게 보이는 기기: 크기가 같은 것이 하나뿐일 때만)
        }
    }
''')
rep('        pendingPick.onReceiveValue(result);\n        pendingPick = null;', '        natRemember(result);\n        pendingPick.onReceiveValue(result);\n        pendingPick = null;')
a='        @JavascriptInterface\n        public void natScan(final String id, final String job) {\n'
rep(a, '''        /** (v2.9.0) 방금 고른 사진을 앱이 직접 읽어 둠(이름·크기로 찾음). 못 찾으면 false → 페이지가 natPut 으로 보냄 */
        @JavascriptInterface
        public boolean natPick(String id, String name, double size) {
            try {
                long want = (long) size; Uri u = natFind(name, want); if (u == null) return false;
                File d = natDir(id); natWipe(d); //noinspection ResultOfMethodCallIgnored
                d.mkdirs(); long tot = 0;
                try (InputStream in = getContentResolver().openInputStream(u); FileOutputStream o = new FileOutputStream(new File(d, "in.jpg"))) {
                    if (in == null) return false;
                    byte[] b = new byte[1 << 16]; int n; while ((n = in.read(b)) > 0) { o.write(b, 0, n); tot += n; }
                }
                return tot == want;
            } catch (Throwable e) { return false; }
        }
        /** (v2.9.0) 문서 모서리 찾기 - 끝나면 window.natDone(id + "c", "ok x0 y0 .. " 또는 까닭) */
        @JavascriptInterface
        public void natCorners(final String id, final String job) {
            natExec.execute(() -> {
                String st;
                try {
                    JSONObject j = new JSONObject(job);
                    st = !NAT_OK ? "nolib" : natCornersFile(new File(natDir(id), "in.jpg").getPath(), j.getDouble("sw"), j.getDouble("sh"), j.optInt("rot", 0));
                } catch (Throwable e) { st = "java " + e.getClass().getSimpleName(); }
                final String js = "window.natDone&&window.natDone(" + JSONObject.quote(id + "c") + "," + JSONObject.quote(st == null ? "null" : st) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }
''' + a)
rep('                            (j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0), j.optDouble("f35", 0));', '                            (j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0) | (j.optBoolean("fin") ? 4 : 0), j.optDouble("f35", 0));')
rep('        public void natDrop(String id) { try { natWipe(natDir(id)); } catch (Throwable e) { /* 다음에 지움 */ } }', '        public void natDrop(String id) { try { File d = natDir(id); if (NAT_OK) natForget(new File(d, "in.jpg").getPath()); natWipe(d); } catch (Throwable e) { /* 다음에 지움 */ } }')
open(sys.argv[2],'w').write(s); print('넣음')
