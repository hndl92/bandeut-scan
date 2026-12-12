package io.github.hndl92.bandeutscan;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Insets;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;
import androidx.print.PrintHelper;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import android.content.ClipData;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import android.graphics.Rect;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import android.database.Cursor;
import java.util.ArrayList;
import java.util.List;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 반듯 스캔: the scanner page and its OpenCV engine ship inside the APK (assets/) and run
 * offline in a WebView. This activity adds what a browser page cannot do on its own:
 * picking or shooting a photo, saving into the gallery, sharing, and receiving shared photos.
 */
public class MainActivity extends Activity {
    private static final String HOME = "https://appassets.androidplatform.net/assets/index.html";
    private static final int REQ_PICK = 1;
    private static final int REQ_STORAGE = 2;
    private static final int REQ_TREE = 3;

    private static final int BAR = 0xFF0F6B5C;   // title bar colour, continued under the status bar
    private static final int BG = 0xFFEEF0EE;

    private WebView web;
    private LinearLayout root;
    private View statusSpace, navSpace;
    private ValueCallback<Uri[]> pendingPick;
    private long pickAt = 0, pickDoneAt = 0;       // 갤러리를 연 때 / 고른 사진을 돌려준 때 (두 번 열림 막기)
    private Uri cameraUri;
    private ArrayList<Uri> pendingShared;
    private boolean pageReady = false;
    private String pickDir = null;          // 목차: the next gallery opens in this book's photo folder (set by the page just before)
    private long pickDirAt = 0;
    private final java.util.Set<String> freshBooks = java.util.Collections.synchronizedSet(new java.util.HashSet<>());   // 책 PDF written anew (not added to): its copy written whole

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        // status-bar strip (title-bar colour) / page / navigation-bar strip (page colour)
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG);
        statusSpace = new View(this);
        statusSpace.setBackgroundColor(BAR);
        navSpace = new View(this);
        navSpace.setBackgroundColor(BG);
        root.addView(statusSpace, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        root.addView(web, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        root.addView(navSpace, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0));
        setContentView(root);
        applyInsets();

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .addPathHandler("/photo/", this::photoResponse)          // 책 넘겨보기: 책 폴더의 사진을 바로 (줄인 것: 폭 > 0)
                .build();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WebResourceResponse r = loader.shouldInterceptRequest(request.getUrl());
                String path = request.getUrl().getPath();
                if (r != null) {
                    java.util.Map<String, String> h = new java.util.HashMap<>();
                    if (r.getResponseHeaders() != null) h.putAll(r.getResponseHeaders());
                    // (v2.7.15 확인용) 교차 출처 격리 요청 - 웹 화면 부품이 따르면 엔진 스레드(공유 메모리)를 쓸 수 있음. 이 앱은 바깥 주소를 불러오지 않음
                    h.put("Cross-Origin-Opener-Policy", "same-origin");
                    h.put("Cross-Origin-Embedder-Policy", "require-corp");
                    h.put("Cross-Origin-Resource-Policy", "same-origin");
                    h.put("Document-Isolation-Policy", "isolate-and-require-corp");   // (v2.7.16) 허용 목록(coiAllow)과 함께 - 웹 화면 부품이 이 페이지를 격리된 것으로 봄
                    if (path != null && path.endsWith(".wasm")) {   // 스캔 엔진 본체(v2.7.14): 종류를 바로 알려 줌 - 받으면서 번역(스트리밍)하고 번역 결과를 저장할 수 있게
                        r.setMimeType("application/wasm");
                        h.put("Cache-Control", "max-age=31536000");
                    }
                    r.setResponseHeaders(h);
                }
                return r;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                deliverShared();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                // (v2.7.18) 갤러리가 두 번 열리던 것: 갤러리를 연 지 1.5초 안, 또는 고른 사진을 돌려준 지 1.5초 안에 다시 열라는
                // 요청은 받지 않음(그 요청만 빈 손으로 끝냄) - 녹화 12-08: [완료] 뒤 앱이 0.2초 보이고 빈 갤러리가 다시 열려 고른 것이 사라짐
                long now = System.currentTimeMillis();
                // (v2.7.32) 갤러리·카메라가 열리는 중(pendingPick)에 들어온 새 요청은 시간과 상관없이 받지 않음 - 처음 누른 것이 이김.
                // 12-13: 앞표지 창 [갤러리]를 누른 뒤 갤러리가 늦게 뜨는 동안 같은 자리(첫 화면 [갤러리])를 또 누르면, 1.5초가 지난
                // 두 번째 요청이 첫 요청(표지)을 빈 손으로 끝내고 고른 사진이 책 쪽으로 처리됐음. (2분 넘게 남은 요청은 끊긴 것으로 보고 바꿈)
                if ((pendingPick != null && now - pickAt < 120000) || now - pickDoneAt < 1500) { callback.onReceiveValue(null); return true; }
                pickAt = now;
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                boolean multi = params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                String dir = pickDir != null && System.currentTimeMillis() - pickDirAt < 5000 ? pickDir : null; pickDir = null;
                if (params != null && params.isCaptureEnabled()) openCamera();
                else if (dir == null || !openDocsIn(dir, multi)) openPicker(multi);
                return true;
            }
        });

        coiAllow();
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.loadUrl(HOME);
        handleIntent(getIntent());
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+ (and required on 16+ for apps targeting 36): back gestures arrive here
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::stepBack);
        }
    }

    /** (v2.7.16 확인용) 엔진 스레드: 웹 화면 부품은 원래 교차 출처 격리를 하지 않음(공유 메모리를 스레드에 못 넘김). androidx.webkit 1.18의
     *  허용 목록에 이 앱 주소만 올리면, Document-Isolation-Policy 헤더를 보낸 이 페이지에서 SharedArrayBuffer 등을 씀 (웹 화면 부품이 이 기능을 알 때만). */
    private String coiState = "-";
    private void coiAllow() {
        try {
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.CROSS_ORIGIN_ISOLATED_ALLOWLIST)) { coiState = "미지원"; return; }
            if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) { coiState = "미지원(프로필)"; return; }
            WebViewCompat.getProfile(web).setCrossOriginIsolatedAllowlist(java.util.Collections.singleton("https://appassets.androidplatform.net"));
            coiState = "켬";
        } catch (Throwable e) { coiState = "오류 " + e.getClass().getSimpleName(); }
    }

    /** Back: let the page step back (result → corners → start); leave the app only from the start view. */
    private void stepBack() {
        web.evaluateJavascript("(window.appBack && window.appBack()) ? 'y' : 'n'", v -> {
            if (v == null || !v.contains("y")) finish();
        });
    }

    /** Android 15+ draws apps edge to edge: strips the size of the status and navigation bars
     *  keep the page clear of them; the top strip continues the teal title bar (white status icons). */
    private void applyInsets() {
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(b.left, 0, b.right, 0);
                statusSpace.getLayoutParams().height = b.top;
                Insets ime = insets.getInsets(WindowInsets.Type.ime());   // (v2.7.30) 글자판이 뜨면 그만큼 화면을 줄여 아래 단추 판이 그 위로
                navSpace.getLayoutParams().height = Math.max(b.bottom, ime.bottom);
                statusSpace.requestLayout();
                navSpace.requestLayout();
                return WindowInsets.CONSUMED;
            });
            getWindow().getDecorView().post(() -> {
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) c.setSystemBarsAppearance(
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                        WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            });
        } else {
            getWindow().setStatusBarColor(BAR);
            getWindow().getDecorView().setSystemUiVisibility(0);
        }
    }

    // ------------------------------------------------------------ photo picking (gallery + camera)
    /** The gallery: ACTION_PICK goes to the gallery apps themselves (Samsung Gallery, Google Photos ...).
     *  A Samsung phone: straight into Samsung Gallery. Elsewhere (or if it does not open) started without a chooser,
     *  Android asks once which app to use, with "한 번만 / 항상".
     *  (GET_CONTENT for images is now taken over by the system photo picker.) */
    private static final String SAMSUNG_GALLERY = "com.sec.android.gallery3d";
    private void openPicker(boolean multiple) {
        cameraUri = null;
        Intent pick = new Intent(Intent.ACTION_PICK);
        pick.setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*");
        if (multiple) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        if ("samsung".equalsIgnoreCase(Build.MANUFACTURER)) {
            Intent sg = new Intent(pick).setPackage(SAMSUNG_GALLERY);
            try {
                startActivityForResult(sg, REQ_PICK);
                return;
            } catch (ActivityNotFoundException | SecurityException ignored) { }   // (no Samsung Gallery, or turned off)
        }
        try {
            startActivityForResult(pick, REQ_PICK);
            return;
        } catch (ActivityNotFoundException ignored) { }
        Intent get = new Intent(Intent.ACTION_GET_CONTENT);          // no gallery app: the system picker
        get.setType("image/*");
        get.addCategory(Intent.CATEGORY_OPENABLE);
        if (multiple) get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(get, REQ_PICK);
        } catch (ActivityNotFoundException e) {
            pendingPick.onReceiveValue(null);
            pendingPick = null;
        }
    }

    /** 목차: the system file picker opened in the book's photo folder (Pictures/반듯스캔/<title>), several at once.
     *  false: it could not be opened (the gallery is used instead). */
    private boolean openDocsIn(String sub, boolean multiple) {
        cameraUri = null;
        Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("image/*");
        if (multiple) it.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        if (Build.VERSION.SDK_INT >= 26) it.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                "com.android.externalstorage.documents", "primary:" + Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/" + sub));
        try { startActivityForResult(it, REQ_PICK); return true; } catch (ActivityNotFoundException | SecurityException e) { return false; }
    }

    private void openCamera() {
        cameraUri = null;
        try {
            File dir = new File(getCacheDir(), "camera");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File shot = new File(dir, "shot_" + System.currentTimeMillis() + ".jpg");
            cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", shot);
            Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(cam, REQ_PICK);
        } catch (Exception e) {
            cameraUri = null;
            pendingPick.onReceiveValue(null);
            pendingPick = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_TREE) { restoreFromTree(resultCode == RESULT_OK && data != null ? data.getData() : null); return; }
        if (requestCode != REQ_PICK || pendingPick == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK) {
            ClipData clip = data != null ? data.getClipData() : null;
            if (clip != null && clip.getItemCount() > 0) {          // several photos picked
                result = new Uri[clip.getItemCount()];
                for (int i = 0; i < clip.getItemCount(); i++) result[i] = clip.getItemAt(i).getUri();
            } else if (data != null && data.getData() != null) result = new Uri[]{data.getData()};
            else if (cameraUri != null && uriHasData(cameraUri)) result = new Uri[]{cameraUri};
        }
        pendingPick.onReceiveValue(result);
        pendingPick = null;
        pickDoneAt = System.currentTimeMillis();
    }

    private boolean uriHasData(Uri u) {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            return in != null && in.read() != -1;
        } catch (Exception e) { return false; }
    }

    // ------------------------------------------------------------ photos shared into the app
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    @SuppressWarnings("deprecation")
    private void handleIntent(Intent intent) {
        if (intent == null) return;
        ArrayList<Uri> list = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri u;
            if (Build.VERSION.SDK_INT >= 33) u = intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
            else u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) list.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> us;
            if (Build.VERSION.SDK_INT >= 33) us = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class);
            else us = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (us != null) for (Uri u : us) if (u != null) list.add(u);
        }
        if (list.isEmpty()) return;
        pendingShared = list;
        deliverShared();
    }

    /** photos shared into the app go to the page one by one: addSharedImage(dataUrl, index, count) */
    private void deliverShared() {
        if (!pageReady || pendingShared == null) return;
        final ArrayList<Uri> us = pendingShared;
        pendingShared = null;
        new Thread(() -> {
            for (int i = 0; i < us.size(); i++) {
                final Uri u = us.get(i);
                try (InputStream in = getContentResolver().openInputStream(u)) {
                    if (in == null) continue;
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
                    String type = getContentResolver().getType(u);
                    if (type == null) type = "image/jpeg";
                    final String js = "window.addSharedImage && window.addSharedImage('data:" + type + ";base64,"
                            + Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP) + "'," + i + "," + us.size() + ")";
                    runOnUiThread(() -> web.evaluateJavascript(js, null));
                } catch (Exception ignored) { }
            }
        }).start();
    }

    // ------------------------------------------------------------ back button: step back inside the app first
    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {           // Android 12 and older
        stepBack();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_STORAGE) {
            final boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            web.evaluateJavascript("window.onStoragePermission && window.onStoragePermission(" + ok + ")", null);
        }
    }

    // ------------------------------------------------------------ 다운로드/반듯스캔 폴더 허락
    // Android 10+ keeps each app to the files it made itself: after the app is installed again, the files of the
    // install before (책목록.json, the books' PDFs and photos) can no longer be found by name, and saving made
    // '책목록 (1).json' beside them. The person allows the folder once (the system's folder screen: [이 폴더 사용] →
    // [허용]); from then on every file in it is found by name and written over, whoever made it. Without that (not
    // allowed yet, taken back, the folder removed) the media store is used as before.
    private static final String PREFS = "bd", TREE_KEY = "tree", EXT_DOCS = "com.android.externalstorage.documents";
    private volatile Uri tree = null;
    private volatile long treeAt = 0;
    /** The allowed folder, or null. (Checked again at most every 3 seconds.) */
    private Folder folder() {
        if (Build.VERSION.SDK_INT < 29) return null;
        Uri t = tree; long now = System.currentTimeMillis();
        if (now - treeAt > 3000) {
            t = null;
            String s = getSharedPreferences(PREFS, MODE_PRIVATE).getString(TREE_KEY, null);
            if (s != null) {
                Uri u = Uri.parse(s);
                for (UriPermission p : getContentResolver().getPersistedUriPermissions())
                    if (p.getUri().equals(u) && p.isReadPermission() && p.isWritePermission()) { t = u; break; }
                if (t != null && new DocFs(t).stat(DocumentsContract.getTreeDocumentId(t)) == null) t = null;   // (the folder removed)
            }
            tree = t; treeAt = now;
        }
        return t == null ? null : new Folder(new DocFs(t), DocumentsContract.getTreeDocumentId(t), EXT_DOCS.equals(t.getAuthority()));
    }
    /** The folder chosen is 다운로드/반듯스캔 itself (not one in it, not another). */
    private static boolean isOurFolder(Uri t) {
        if (!EXT_DOCS.equals(t.getAuthority())) return false;
        String id = Folder.nfc(DocumentsContract.getTreeDocumentId(t)).toLowerCase();
        return id.endsWith(":" + (Environment.DIRECTORY_DOWNLOADS + "/반듯스캔").toLowerCase());
    }
    private static File dlBase() { return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔"); }
    /** A file written through the folder: the gallery and other apps told of it. */
    private void scanIn(String sub, String name) {
        File f = new File(sub == null || sub.isEmpty() ? dlBase() : new File(dlBase(), sub), name);
        try { MediaScannerConnection.scanFile(this, new String[]{f.getAbsolutePath()}, null, null); } catch (Exception ignored) { }
    }
    private static Uri du(Folder F, Folder.Ent e) { return ((DocFs) F.fs).uri(e.id); }

    /** The system's documents provider behind Folder. */
    private final class DocFs implements Folder.Fs {
        final Uri t;
        DocFs(Uri t) { this.t = t; }
        Uri uri(String id) { return DocumentsContract.buildDocumentUriUsingTree(t, id); }
        private final String[] cols = {DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE, DocumentsContract.Document.COLUMN_LAST_MODIFIED, DocumentsContract.Document.COLUMN_SIZE};
        private Folder.Ent ent(Cursor c) {
            return new Folder.Ent(c.getString(0), c.getString(1), DocumentsContract.Document.MIME_TYPE_DIR.equals(c.getString(2)),
                    c.isNull(3) ? 0 : c.getLong(3), c.isNull(4) ? -1 : c.getLong(4));
        }
        @Override public List<Folder.Ent> kids(String dir) {
            List<Folder.Ent> out = new ArrayList<>();
            try (Cursor c = getContentResolver().query(DocumentsContract.buildChildDocumentsUriUsingTree(t, dir), cols, null, null, null)) {
                while (c != null && c.moveToNext()) out.add(ent(c));
            } catch (Exception e) { return null; }
            return out;
        }
        @Override public Folder.Ent stat(String id) {
            try (Cursor c = getContentResolver().query(uri(id), cols, null, null, null)) {
                return c != null && c.moveToFirst() ? ent(c) : null;
            } catch (Exception e) { return null; }
        }
        @Override public Folder.Ent create(String dir, String name, String mime) throws Exception {
            Uri u = DocumentsContract.createDocument(getContentResolver(), uri(dir), mime, name);
            Folder.Ent e = u == null ? null : stat(DocumentsContract.getDocumentId(u));
            if (e == null) throw new Exception("파일을 만들지 못했습니다");
            return e;
        }
        @Override public boolean delete(String id) {
            try { return DocumentsContract.deleteDocument(getContentResolver(), uri(id)); } catch (Exception e) { return false; }
        }
        @Override public Folder.Ent rename(String id, String name) throws Exception {
            Uri u = DocumentsContract.renameDocument(getContentResolver(), uri(id), name);
            return stat(u != null ? DocumentsContract.getDocumentId(u) : id);
        }
        @Override public boolean move(String id, String from, String to) {
            try { return DocumentsContract.moveDocument(getContentResolver(), uri(id), uri(from), uri(to)) != null; } catch (Exception e) { return false; }
        }
    }

    /** 다운로드/반듯스캔 (the folder allowed): its files found by name - Unicode form ignored, the phone's own copies
     *  ('이름 (1).확장자') told apart - and one file of each name kept. Plain Java: the Android side is Fs. */
    static final class Folder {
        static final String DIR_MIME = "vnd.android.document/directory";
        interface Fs {
            List<Ent> kids(String dir);                  // null: no such folder
            Ent stat(String id);                         // null: none
            Ent create(String dir, String name, String mime) throws Exception;   // (a name taken: the provider adds ' (1)')
            boolean delete(String id);                   // (a folder: with all in it)
            Ent rename(String id, String name) throws Exception;
            boolean move(String id, String from, String to);
        }
        static final class Ent {
            final String id, name; final boolean dir; final long mod, size;
            Ent(String id, String name, boolean dir, long mod, long size) { this.id = id; this.name = nfc(name); this.dir = dir; this.mod = mod; this.size = size; }
        }
        final Fs fs; final String root; final boolean pathIds;    // pathIds: a file's id is its folder's id + "/" + its name
        Folder(Fs fs, String root, boolean pathIds) { this.fs = fs; this.root = root; this.pathIds = pathIds; }
        static String nfc(String s) { return s == null ? "" : java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFC); }
        private static final java.util.regex.Pattern COPY = java.util.regex.Pattern.compile("^(.*) \\(\\d+\\)(\\.[^.]*)?$");
        /** '이름 (3).pdf' → '이름.pdf'; other names as they are. */
        static String plain(String n) {
            java.util.regex.Matcher m = COPY.matcher(n);
            return m.matches() ? m.group(1) + (m.group(2) == null ? "" : m.group(2)) : n;
        }
        List<Ent> kids(String dir) { List<Ent> k = fs.kids(dir); return k == null ? new ArrayList<>() : k; }
        /** A file or folder in dir by name: by its id at once when ids are paths, else (or not there by that id: a name
         *  kept in another Unicode form) from the list. */
        Ent child(String dir, String name) {
            Ent e = quick(dir, name); if (e != null) return e;
            String n = nfc(name);
            for (Ent k : kids(dir)) if (k.name.equals(n)) return k;
            return null;
        }
        /** By its id only (no listing - for each photo saved): null when ids are not paths or it is not there so. */
        Ent quick(String dir, String name) {
            if (!pathIds) return null;
            String n = nfc(name); Ent e = fs.stat(dir + "/" + n); return e != null && e.name.equals(n) ? e : null;
        }
        /** A new file or folder of that name - if the name was there in another form, that one. */
        Ent make(String dir, String name, String mime) throws Exception {
            String n = nfc(name); Ent e = fs.create(dir, n, mime);
            if (e.name.equals(n)) return e;
            for (Ent k : kids(dir)) if (!k.id.equals(e.id) && k.name.equals(n) && k.dir == e.dir) { fs.delete(e.id); return k; }
            return e;
        }
        /** The folder itself ("") or a book's folder in it; null: not there (or a file of that name). */
        Ent dirIf(String sub) {
            if (sub == null || sub.isEmpty()) return fs.stat(root);
            Ent e = child(root, sub); return e != null && e.dir ? e : null;
        }
        Ent dirMake(String sub) throws Exception { Ent e = dirIf(sub); return e != null ? e : make(root, sub, DIR_MIME); }
        /** Of name and its copies, the one written last (for reading), or null. */
        Ent newest(String dir, String name) {
            String n = nfc(name); Ent best = null;
            for (Ent e : kids(dir)) if (!e.dir && (e.name.equals(n) || plain(e.name).equals(n)) && (best == null || e.mod > best.mod)) best = e;
            return best;
        }
        /** The one file of that name to write: the copies removed (if there is no file of the name itself, the newest
         *  copy takes the name); made if there is none. */
        Ent one(String dir, String name, String mime) throws Exception {
            String n = nfc(name); Ent keep = null, copy = null; List<Ent> extra = new ArrayList<>();
            for (Ent e : kids(dir)) {
                if (e.dir) continue;
                if (e.name.equals(n)) { if (keep == null) keep = e; else extra.add(e); }
                else if (plain(e.name).equals(n)) { if (copy == null) copy = e; else if (e.mod > copy.mod) { extra.add(copy); copy = e; } else extra.add(e); }
            }
            for (Ent e : extra) fs.delete(e.id);
            if (keep != null) { if (copy != null) fs.delete(copy.id); return keep; }
            if (copy != null) { Ent r = fs.rename(copy.id, n); if (r != null && r.name.equals(n)) return r; }
            return make(dir, n, mime);
        }
        /** The file of that name, made if there is none (copies left alone: quick, for photos). */
        Ent put(String dir, String name, String mime) throws Exception {
            Ent e = pathIds ? quick(dir, name) : child(dir, name); return e != null && !e.dir ? e : make(dir, name, mime);
        }
    }

    // ------------------------------------------------------------ 이전 책 되살리기 (and the folder allowed)
    /** The folder the person chose. 다운로드/반듯스캔 itself: kept as the app's folder (read and write) - from now on
     *  its files are written over by name. Its book folders listed (a book is the photos in its folder) and its
     *  책목록.json read (of it and its copies, the one written last). The page hears window.onRestore({ok, folder,
     *  books: [folder names], cat: text|null}) or {ok: false, why}. */
    private void restoreFromTree(final Uri t) {
        if (t == null) { toJs("window.onRestore && window.onRestore({\"ok\":false,\"why\":\"cancel\"})"); return; }
        new Thread(() -> {
            JSONObject res = new JSONObject();
            try {
                ContentResolver cr = getContentResolver();
                boolean rw = false;
                try { cr.takePersistableUriPermission(t, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); rw = true; }
                catch (Exception e) { try { cr.takePersistableUriPermission(t, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { } }
                boolean mine = rw && Build.VERSION.SDK_INT >= 29 && isOurFolder(t);
                if (mine) {
                    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(TREE_KEY, t.toString()).apply();
                    tree = t; treeAt = System.currentTimeMillis();
                    for (UriPermission p : cr.getPersistedUriPermissions()) if (!p.getUri().equals(t))   // (folders allowed before: let go)
                        try { cr.releasePersistableUriPermission(p.getUri(), Intent.FLAG_GRANT_READ_URI_PERMISSION | (p.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0)); } catch (Exception ignored) { }
                }
                Folder F = new Folder(new DocFs(t), DocumentsContract.getTreeDocumentId(t), EXT_DOCS.equals(t.getAuthority()));
                JSONArray books = new JSONArray(); String cat = null;
                Folder.Ent c0 = F.newest(F.root, "책목록.json");
                if (c0 != null) try (InputStream in = cr.openInputStream(du(F, c0))) { if (in != null) cat = new String(readAll(in), "UTF-8"); } catch (Exception ignored) { }
                for (Folder.Ent k : F.kids(F.root)) if (k.dir) books.put(k.name);      // (책 폴더들: 책 = 그 안의 사진들)
                res.put("ok", true); res.put("folder", mine); res.put("books", books); res.put("cat", cat == null ? JSONObject.NULL : cat);
            } catch (Exception e) {
                try { res.put("ok", false); res.put("why", String.valueOf(e.getMessage())); } catch (Exception ignored) { }
            }
            toJs("window.onRestore && window.onRestore(" + res + ")");
        }).start();
    }
    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream(); byte[] buf = new byte[1 << 16]; int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        return bos.toByteArray();
    }
    /** 책 목록 사본: Download/반듯스캔/책목록.json (one file, written over). */
    private void publishCatalog(byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver();
            Folder F = folder();
            if (F != null) {                                                // the folder allowed: the one 책목록.json (its copies removed)
                Folder.Ent e = F.one(F.root, "책목록.json", "application/json");
                try (OutputStream out = cr.openOutputStream(du(F, e), "wt")) { if (out != null) out.write(bytes); }
                return;
            }
            Uri coll = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String rel = Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/";
            Uri uri = oneOf(rel, "책목록.json");                          // (한 파일을 고쳐 씀; 전에 생긴 '책목록 (1).json'들은 지움)
            if (uri == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, "책목록.json");
                v.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                v.put(MediaStore.Downloads.RELATIVE_PATH, rel);
                uri = cr.insert(coll, v);
                if (uri == null) return;
            }
            try (OutputStream out = cr.openOutputStream(uri, "wt")) { if (out != null) out.write(bytes); }
            return;
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) return;
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        try (FileOutputStream out = new FileOutputStream(new File(dir, "책목록.json"))) { out.write(bytes); }
    }
    /** The Download copy read back (null: none this app can read - after the app was installed again it is the
     *  folder allowed, 이전 책 되살리기, that reaches it). Of it and its copies, the one written last. */
    private String readCatalogCopy() {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                Folder F = folder();
                if (F != null) {
                    Folder.Ent e = F.newest(F.root, "책목록.json");
                    if (e == null) return null;
                    try (InputStream in = getContentResolver().openInputStream(du(F, e))) { return in == null ? null : new String(readAll(in), "UTF-8"); }
                }
                Uri u = oneOf(Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/", "책목록.json");
                if (u != null) try (InputStream in = getContentResolver().openInputStream(u)) { return in == null ? null : new String(readAll(in), "UTF-8"); }
                return null;
            }
            File f = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔"), "책목록.json");
            if (!f.exists()) return null;
            try (InputStream in = new FileInputStream(f)) { return new String(readAll(in), "UTF-8"); }
        } catch (Exception e) { return null; }
    }

    // ------------------------------------------------------------ 책 = 사진들: 책 폴더의 파일, 사진 내주기, PDF 이어 쓰기
    /** A file of the book's folder: name, size, time and how to open it (a document of the folder allowed, a media store
     *  entry, or a file on Android 9 and older). */
    private static final class Pf { String n; long s, m; Uri u; File f; }
    private InputStream openPf(Pf p) throws java.io.IOException { return p.f != null ? new FileInputStream(p.f) : getContentResolver().openInputStream(p.u); }
    /** This app's files in a folder with their sizes and times (the media store; the folder compared as in filesIn). */
    @android.annotation.TargetApi(29)
    private List<Pf> mediaFiles(Uri coll, String rel) {
        List<Pf> out = new ArrayList<>(); String want = normRel(rel);
        try (Cursor c = getContentResolver().query(coll, new String[]{MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED},
                MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? OR " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                new String[]{"%" + lastDir(rel) + "%", "%" + java.text.Normalizer.normalize(lastDir(rel), java.text.Normalizer.Form.NFD) + "%"}, null)) {
            while (c != null && c.moveToNext()) if (want.equals(normRel(c.getString(2)))) {
                Pf p = new Pf(); p.u = ContentUris.withAppendedId(coll, c.getLong(0)); p.n = Folder.nfc(c.getString(1)); p.s = c.isNull(3) ? -1 : c.getLong(3); p.m = c.isNull(4) ? 0 : c.getLong(4) * 1000; out.add(p);
            }
        } catch (Exception ignored) { }
        return out;
    }
    /** The files of the book's folder (다운로드/반듯스캔/<책>/; and photos of the older folder Pictures/반듯스캔/<책>/ not
     *  moved yet). The folder allowed: all of them; else this app's. */
    private List<Pf> bookFilesOf(String title) {
        List<Pf> out = new ArrayList<>(); String bn = bookName(title);
        if (Build.VERSION.SDK_INT >= 29) {
            Folder F = folder();
            if (F != null) { Folder.Ent bd = F.dirIf(bn); if (bd != null) for (Folder.Ent x : F.kids(bd.id)) if (!x.dir) { Pf p = new Pf(); p.n = x.name; p.s = x.size; p.m = x.mod; p.u = du(F, x); out.add(p); } }
            else out.addAll(mediaFiles(dlColl(), bookRel(title)));
            // (v2.7.18) 예전 사진 폴더(사진/반듯스캔/<책>/)는 보지 않음 - 12-08 사용자: "없으면 비워놔. 픽처스를 찾아볼 필요 없어" (쪽이 섞임)
        } else {
            java.util.Set<String> have = new java.util.HashSet<>();
            for (File d : new File[]{bookDirF(title)}) { File[] l = d.listFiles(); if (l != null) for (File x : l) if (x.isFile() && have.add(x.getName())) { Pf p = new Pf(); p.n = x.getName(); p.s = x.length(); p.m = x.lastModified(); p.f = x; out.add(p); } }
        }
        return out;
    }
    private Pf bookFileNamed(String title, String name) { String n = Folder.nfc(name); for (Pf p : bookFilesOf(title)) if (n.equals(p.n)) return p; return null; }
    private static void readFully(InputStream in, byte[] b) throws java.io.IOException { int o = 0; while (o < b.length) { int k = in.read(b, o, b.length - o); if (k < 0) throw new java.io.EOFException(); o += k; } }
    private static void skipFully(InputStream in, long n) throws java.io.IOException { while (n > 0) { long k = in.skip(n); if (k <= 0) { if (in.read() < 0) throw new java.io.EOFException(); k = 1; } n -= k; } }
    /** A JPEG's size and colour channels from its frame header, and (notes) the page's note ("BDSCAN1 " comments joined). */
    private static JSONObject jpegHead(InputStream in0, boolean notes) {
        JSONObject o = new JSONObject();
        try (InputStream in = new java.io.BufferedInputStream(in0, 1 << 16)) {
            if (in.read() != 0xFF || in.read() != 0xD8) return null;
            StringBuilder note = new StringBuilder(); boolean frame = false;
            while (true) {
                int b = in.read(); if (b < 0) break; if (b != 0xFF) break;
                int m = in.read(); while (m == 0xFF) m = in.read(); if (m < 0) break;
                if (m == 0xD8 || m == 0x01 || (m >= 0xD0 && m <= 0xD7)) continue;
                if (m == 0xDA || m == 0xD9) break;
                int L = (in.read() << 8) | in.read(); if (L < 2) break; int n = L - 2;
                if (m >= 0xC0 && m <= 0xCF && m != 0xC4 && m != 0xC8 && m != 0xCC) {
                    byte[] d = new byte[n]; readFully(in, d); o.put("h", ((d[1] & 255) << 8) | (d[2] & 255)); o.put("w", ((d[3] & 255) << 8) | (d[4] & 255)); o.put("c", d[5] & 255); frame = true;
                    if (!notes) break;
                } else if (m == 0xFE && notes) {
                    byte[] d = new byte[n]; readFully(in, d); String t = new String(d, "UTF-8"); if (t.startsWith("BDSCAN1 ")) note.append(t.substring(8));
                } else skipFully(in, n);
            }
            if (!frame) return null;
            if (notes && note.length() > 0) o.put("note", note.toString());
            return o;
        } catch (Exception e) { return null; }
    }
    /** 책 넘겨보기: /photo/<폭>/<책>/<이름> - the photo itself (폭 0) or made small (long side about 폭). */
    private WebResourceResponse photoResponse(String path) {
        try {
            String[] a = path.split("/", 3); if (a.length < 3) return null;
            int w = Integer.parseInt(a[0]); Pf p = bookFileNamed(a[1], a[2]); if (p == null) return null;
            if (w <= 0) return new WebResourceResponse("image/jpeg", null, openPf(p));
            byte[] b; try (InputStream in = openPf(p)) { b = readAll(in); }
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(b, 0, b.length, o);
            int sm = 1; while (o.outWidth / (sm * 2) >= w) sm *= 2;
            o = new BitmapFactory.Options(); o.inSampleSize = sm; Bitmap bm = BitmapFactory.decodeByteArray(b, 0, b.length, o); if (bm == null) return null;
            if (bm.getWidth() > w * 1.3) { Bitmap s2 = Bitmap.createScaledBitmap(bm, w, Math.max(1, Math.round(bm.getHeight() * (float) w / bm.getWidth())), true); bm.recycle(); bm = s2; }
            ByteArrayOutputStream bos = new ByteArrayOutputStream(); bm.compress(Bitmap.CompressFormat.JPEG, 85, bos); bm.recycle();
            return new WebResourceResponse("image/jpeg", null, new java.io.ByteArrayInputStream(bos.toByteArray()));
        } catch (Exception e) { return null; }
    }
    /** PDF 만들기: the parts the page planned - PDF text ({t}, Latin-1), the hidden text's font ({b}, base64), photos of the
     *  book's folder ({f, s}) - written one after another into 다운로드/반듯스캔/<책>/<책>.pdf (written whole, over the one
     *  before). Every photo is checked first (there, the size the page counted with): nothing is written otherwise. */
    private long pdfWriteNow(String title, JSONArray parts, String suffix) throws Exception {
        java.util.Map<String, Pf> by = new java.util.HashMap<>(); for (Pf p : bookFilesOf(title)) by.put(p.n, p);
        int nf = 0;
        for (int i = 0; i < parts.length(); i++) { JSONObject x = parts.getJSONObject(i); if (!x.has("f")) continue; nf++;
            Pf p = by.get(Folder.nfc(x.getString("f"))); if (p == null) throw new Exception("사진이 없습니다 · " + x.getString("f"));
            if (p.s != x.getLong("s")) throw new Exception("사진이 바뀌었습니다 · 다시 만들어 주세요"); }
        String bn = bookName(title), name = bn + suffix + ".pdf"; ContentResolver cr = getContentResolver(); OutputStream out; File ff = null; Folder F = null;
        if (Build.VERSION.SDK_INT >= 29) {
            F = folder();
            if (F != null) out = cr.openOutputStream(du(F, F.one(F.dirMake(bn).id, name, "application/pdf")), "wt");
            else {
                Uri uri = oneOf(bookRel(title), name);
                if (uri == null) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, bookRel(title)); uri = cr.insert(dlColl(), v); }
                if (uri == null) throw new Exception("저장 위치를 만들지 못했습니다");
                out = cr.openOutputStream(uri, "wt");
            }
        } else {
            if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) throw new Exception("저장 권한이 없습니다");
            File d = bookDirF(title); //noinspection ResultOfMethodCallIgnored
            d.mkdirs(); ff = new File(d, name); out = new FileOutputStream(ff);
        }
        if (out == null) throw new Exception("파일을 열지 못했습니다");
        long total = 0; int k = 0; byte[] buf = new byte[1 << 16];
        try (OutputStream o = new java.io.BufferedOutputStream(out, 1 << 17)) {
            for (int i = 0; i < parts.length(); i++) {
                JSONObject x = parts.getJSONObject(i);
                if (x.has("t")) { byte[] b = x.getString("t").getBytes("ISO-8859-1"); o.write(b); total += b.length; }
                else if (x.has("b")) { byte[] b = Base64.decode(x.getString("b"), Base64.DEFAULT); o.write(b); total += b.length; }
                else {
                    Pf p = by.get(Folder.nfc(x.getString("f"))); long want = x.getLong("s"), got = 0;
                    try (InputStream in = openPf(p)) { int n; while ((n = in.read(buf)) > 0) { o.write(buf, 0, n); got += n; } }
                    if (got != want) throw new Exception("사진이 바뀌었습니다 · 다시 만들어 주세요");
                    total += got; k++;
                    if (k % 8 == 0 || k == nf) { final int kk = k, nn = nf; toJs("window.onPdfProgress && window.onPdfProgress(" + JSONObject.quote(title) + "," + kk + "," + nn + ")"); }
                }
            }
        }
        if (F != null) scanIn(bn, name); else if (ff != null) MediaScannerConnection.scanFile(this, new String[]{ff.getAbsolutePath()}, new String[]{"application/pdf"}, null);
        return total;
    }

    // ------------------------------------------------------------ JavaScript bridge
    /** A book's file name from its title: no path or reserved characters, at most 80 characters. */
    private static String bookName(String title) {
        String t = title == null ? "" : title.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", " ").replaceAll("\\s+", " ").trim();
        if (t.isEmpty()) t = "책";
        if (t.length() > 80) t = t.substring(0, 80).trim();
        return t;
    }
    /** The book's own copy (the one appended to) in the app's private files. */
    private File bookFile(String title) {
        File dir = new File(getFilesDir(), "books");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        return new File(dir, bookName(title) + ".pdf");
    }
    // ------------------------------------------------------------ 책 폴더: 다운로드/반듯스캔/<책 이름>/
    // the book's PDF and its photos (앞표지·목차·본문) in one folder. (Android keeps PDFs out of Pictures, so the folder is
    // under Download; books made before are moved here by bookMove: their photos from Pictures/반듯스캔/<책 이름>/, their
    // PDF from Download/반듯스캔/<책 이름>.pdf.) The person's PDF is one file, brought up to date in place.
    private static String bookRel(String title) { return Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/" + bookName(title) + "/"; }
    private static String oldRel(String title) { return Environment.DIRECTORY_PICTURES + "/반듯스캔/" + bookName(title) + "/"; }
    private static File bookDirF(String title) { return new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔"), bookName(title)); }
    private static File oldDirF(String title) { return new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔"), bookName(title)); }
    /** This app's files in a folder (Android 10+): [uri, name]. coll: the Downloads or the Images collection. The
     *  folder is compared here (Unicode NFC, no trailing slash, any case), not in the query: a phone that keeps the
     *  path in another form would find nothing and a second file would be made each time ('책목록 (1).json'). */
    @android.annotation.TargetApi(29)
    private java.util.List<Object[]> filesIn(Uri coll, String rel) {
        java.util.List<Object[]> out = new java.util.ArrayList<>(); String want = normRel(rel);
        try (Cursor c = getContentResolver().query(coll, new String[]{MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH},
                MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? OR " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                new String[]{"%" + lastDir(rel) + "%", "%" + java.text.Normalizer.normalize(lastDir(rel), java.text.Normalizer.Form.NFD) + "%"}, MediaStore.MediaColumns.DATE_MODIFIED + " DESC")) {
            while (c != null && c.moveToNext()) if (want.equals(normRel(c.getString(2)))) out.add(new Object[]{ContentUris.withAppendedId(coll, c.getLong(0)), c.getString(1)});
        } catch (Exception ignored) { }
        return out;
    }
    private static String normRel(String r) { if (r == null) return ""; String t = java.text.Normalizer.normalize(r, java.text.Normalizer.Form.NFC).trim(); while (t.endsWith("/")) t = t.substring(0, t.length() - 1); return t.toLowerCase(); }
    private static String lastDir(String rel) { String t = rel; while (t.endsWith("/")) t = t.substring(0, t.length() - 1); int i = t.lastIndexOf('/'); return java.text.Normalizer.normalize(i >= 0 ? t.substring(i + 1) : t, java.text.Normalizer.Form.NFC); }
    /** One file of that name in the folder: the others the phone made beside it ('이름 (1).확장자') removed. (The folder
     *  not allowed: a file the install before made is hidden - then the app's own copy is the one kept.) */
    @android.annotation.TargetApi(29)
    private Uri oneOf(String rel, String name) {
        int dot = name.lastIndexOf('.'); String base = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        Uri keep = null, copy = null; java.util.List<Uri> extra = new java.util.ArrayList<>();
        for (Object[] f : filesIn(dlColl(), rel)) { String n = f[1] == null ? null : java.text.Normalizer.normalize((String) f[1], java.text.Normalizer.Form.NFC); if (n == null) continue;
            if (n.equals(name)) { if (keep == null) keep = (Uri) f[0]; else extra.add((Uri) f[0]); }
            else if (n.startsWith(base + " (") && n.endsWith(")" + ext) && n.substring(base.length() + 2, n.length() - 1 - ext.length()).matches("\\d+")) { if (copy == null) copy = (Uri) f[0]; else extra.add((Uri) f[0]); } }
        if (keep == null) keep = copy; else if (copy != null) extra.add(copy);   // (예전 설치의 파일은 안 보임: 앱의 사본 하나를 계속 씀)
        for (Uri u : extra) try { getContentResolver().delete(u, null, null); } catch (Exception ignored) { }
        return keep;
    }
    @android.annotation.TargetApi(29)
    private static Uri dlColl() { return MediaStore.Downloads.EXTERNAL_CONTENT_URI; }
    @android.annotation.TargetApi(29)
    private static Uri imColl() { return MediaStore.Images.Media.EXTERNAL_CONTENT_URI; }
    /** The names of the files in the book's folder (the folder allowed: all of them; else this app's). */
    @android.annotation.TargetApi(29)
    private List<String> bookDlNames(String title) {
        List<String> out = new ArrayList<>(); Folder F = folder();
        if (F != null) { Folder.Ent bd = F.dirIf(bookName(title)); if (bd != null) for (Folder.Ent x : F.kids(bd.id)) if (!x.dir) out.add(x.name); }
        else for (Object[] x : filesIn(dlColl(), bookRel(title))) out.add((String) x[1]);
        return out;
    }
    /** A file of the book's folder found by name (the folder, then the older photo folder): its uri, or null. */
    @android.annotation.TargetApi(29)
    private Uri findInBook(String title, String name) {
        Folder F = folder();
        if (F != null) { Folder.Ent bd = F.dirIf(bookName(title)), e = bd == null ? null : F.child(bd.id, name); if (e != null && !e.dir) return du(F, e); }
        else for (Object[] f : filesIn(dlColl(), bookRel(title))) if (name.equals(f[1])) return (Uri) f[0];
        return null;   // (v2.7.18 예전 사진 폴더는 보지 않음)
    }
    /** bytes written into the book's folder as name (one of that name there already: written over, not a second one). */
    @android.annotation.TargetApi(29)
    private Uri writeInBook(String title, String name, String mime, byte[] bytes) throws Exception {
        ContentResolver cr = getContentResolver(); Folder F = folder();
        if (F != null) {
            String bn = bookName(title); Folder.Ent bd = F.dirMake(bn), e = F.put(bd.id, name, mime); Uri u = du(F, e);
            try (OutputStream out = cr.openOutputStream(u, "wt")) { if (out == null) throw new Exception("파일을 열지 못했습니다"); out.write(bytes); }
            scanIn(bn, e.name);
            return u;
        }
        String rel = bookRel(title); Uri have = oneOf(rel, name);
        if (have != null) try (OutputStream out = cr.openOutputStream(have, "wt")) { if (out != null) { out.write(bytes); return have; } } catch (Exception ignored) { }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = cr.insert(dlColl(), v);
        if (u == null) throw new Exception("저장 위치를 만들지 못했습니다");
        try (OutputStream out = cr.openOutputStream(u)) { if (out == null) throw new Exception("파일을 열지 못했습니다"); out.write(bytes); }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, v, null, null);
        return u;
    }
    private static void copy(InputStream in, OutputStream out, long n) throws java.io.IOException {
        byte[] buf = new byte[1 << 16]; long left = n < 0 ? Long.MAX_VALUE : n; int k;
        while (left > 0 && (k = in.read(buf, 0, (int) Math.min(buf.length, left))) > 0) { out.write(buf, 0, k); left -= k; }
    }
    /** The 256 bytes before at in both: the same (the copy is the book's PDF as it was, so only what was added goes on). */
    private boolean samePrefix(File src, InputStream other, long at) {
        int k = (int) Math.min(256, at); byte[] a = new byte[k], b = new byte[k];
        try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(src, "r")) { r.seek(at - k); r.readFully(a); } catch (Exception e) { return false; }
        try { long skip = at - k; while (skip > 0) { long d = other.skip(skip); if (d <= 0) return false; skip -= d; }
            int o = 0; while (o < k) { int n = other.read(b, o, k - o); if (n <= 0) return false; o += n; } } catch (Exception e) { return false; }
        return java.util.Arrays.equals(a, b);
    }
    /** The person's PDF: 다운로드/반듯스캔/<책 이름>/<책 이름>.pdf - one file. Pages added: only the added part written on
     *  its end; anything else (a new book, a copy that differs): written whole over it. Copies made by older versions
     *  (Download/반듯스캔/<책 이름>.pdf, '<책 이름> (1).pdf') are removed. */
    private String publishBook(String title) throws Exception {
        File src = bookFile(title); String on = bookName(title), name = on + ".pdf"; long L = src.length();
        boolean fresh = freshBooks.remove(on);
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver(); Folder F = folder(); Uri uri; long have = -1;
            if (F != null) {                                                  // the folder allowed: every file in it reached
                Folder.Ent top = F.dirIf("");
                if (top != null) for (Folder.Ent x : F.kids(top.id)) {           // (older versions: 다운로드/반듯스캔/<책 이름>.pdf and its copies)
                    if (x.dir) continue;
                    boolean mineCopy = !x.name.equals(name) && Folder.plain(x.name).equals(name) && !new File(src.getParentFile(), x.name).exists();   // (not another book's: '수학 (1).pdf')
                    if (x.name.equals(name) || mineCopy) F.fs.delete(x.id);
                }
                Folder.Ent e = F.one(F.dirMake(on).id, name, "application/pdf");
                uri = du(F, e); have = e.size;
                if (have <= 0) fresh = true;
            } else {
                uri = oneOf(bookRel(title), name);
                for (Object[] f : filesIn(dlColl(), Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/")) {
                    String n = (String) f[1];
                    if (n != null && (n.equals(name) || n.startsWith(on + " (") && n.endsWith(").pdf"))) try { cr.delete((Uri) f[0], null, null); } catch (Exception ignored) { }
                }
                if (uri == null) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, bookRel(title));
                    uri = cr.insert(dlColl(), v); fresh = true;
                    if (uri == null) return "err:저장 위치를 만들지 못했습니다";
                }
                try (ParcelFileDescriptor pfd = cr.openFileDescriptor(uri, "r")) { if (pfd != null) have = pfd.getStatSize(); } catch (Exception ignored) { }
            }
            if (!fresh && have == L) return "ok:" + L;
            boolean done = false;
            if (!fresh && have > 0 && have < L) {
                boolean same;
                try (InputStream in = cr.openInputStream(uri)) { same = in != null && samePrefix(src, in, have); }
                if (same) try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(src, "r"); OutputStream out = cr.openOutputStream(uri, "wa")) {
                    if (out != null) { r.seek(have); copy(new FileInputStream(r.getFD()), out, L - have); done = true; }
                } catch (Exception ignored) { }   // (written whole below)
            }
            if (!done) try (InputStream in = new FileInputStream(src); OutputStream out = cr.openOutputStream(uri, "wt")) {
                if (out == null) return "err:파일을 열지 못했습니다";
                copy(in, out, -1);
            }
            if (F != null) scanIn(on, name);
            return "ok:" + L;
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
            return "perm";
        }
        File dir = bookDirF(title);
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File old = new File(dir.getParentFile(), name);
        if (old.exists()) { //noinspection ResultOfMethodCallIgnored
            old.delete(); MediaScannerConnection.scanFile(MainActivity.this, new String[]{old.getAbsolutePath()}, null, null); }
        File f = new File(dir, name); long have = f.exists() ? f.length() : -1;
        if (!fresh && have == L) return "ok:" + L;
        boolean done = false;
        if (!fresh && have > 0 && have < L) {
            boolean same; try (InputStream in = new FileInputStream(f)) { same = samePrefix(src, in, have); }
            if (same) try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(src, "r"); FileOutputStream out = new FileOutputStream(f, true)) {
                r.seek(have); copy(new FileInputStream(r.getFD()), out, L - have); done = true;
            } catch (Exception ignored) { }
        }
        if (!done) try (InputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(f)) { copy(in, out, -1); }
        MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"application/pdf"}, null);
        return "ok:" + L;
    }
    /** A book made before: its photos (Pictures/반듯스캔/<책 이름>/) moved into its folder and its PDF copy brought there.
     *  {moved, kept} - kept: photos this app cannot move (written before it was installed again). */
    private int[] moveBook(String title) {
        int moved = 0, kept = 0;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContentResolver();
                java.util.Set<String> have = new java.util.HashSet<>(bookDlNames(title));
                for (Object[] f : filesIn(imColl(), oldRel(title))) {
                    String n = (String) f[1]; Uri u = (Uri) f[0];
                    try {
                        if (n != null && !have.contains(n)) { byte[] b; try (InputStream in = cr.openInputStream(u)) { b = in == null ? null : readAll(in); } if (b == null) { kept++; continue; } writeInBook(title, n, "image/jpeg", b); }
                        if (cr.delete(u, null, null) > 0) moved++; else kept++;
                    } catch (Exception e) { kept++; }
                }
            } else if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED) {
                File od = oldDirF(title), nd = bookDirF(title); File[] list = od.listFiles();
                if (list != null) {
                    //noinspection ResultOfMethodCallIgnored
                    nd.mkdirs();
                    java.util.List<String> paths = new java.util.ArrayList<>();
                    for (File x : list) { File y = new File(nd, x.getName()); if (y.exists() ? x.delete() : x.renameTo(y)) { moved++; paths.add(x.getAbsolutePath()); paths.add(y.getAbsolutePath()); } else kept++; }
                    if (kept == 0) { //noinspection ResultOfMethodCallIgnored
                        od.delete(); }
                    if (!paths.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, paths.toArray(new String[0]), null, null);
                }
            }
            if (bookFile(title).exists()) publishBook(title);
        } catch (Exception e) { kept = Math.max(kept, 1); }
        return new int[]{moved, kept};
    }

    // ------------------------------------------------------------ 글자 인식 (ML Kit, on the phone)
    private final Map<String, TextRecognizer> ocrClients = new HashMap<>();
    private final ExecutorService ocrExec = Executors.newSingleThreadExecutor();
    private final ExecutorService prepExec = Executors.newSingleThreadExecutor();   // (a language being fetched waits here, not in the readers' line)
    private TextRecognizer ocrClient(String s) {
        synchronized (ocrClients) {
            TextRecognizer r = ocrClients.get(s);
            if (r != null) return r;
            switch (s) {
                case "ja": r = TextRecognition.getClient(new JapaneseTextRecognizerOptions.Builder().build()); break;
                case "zh": r = TextRecognition.getClient(new ChineseTextRecognizerOptions.Builder().build()); break;
                case "hi": r = TextRecognition.getClient(new DevanagariTextRecognizerOptions.Builder().build()); break;
                default: r = TextRecognition.getClient(new KoreanTextRecognizerOptions.Builder().build()); break;   // 한국어 + 영어
            }
            ocrClients.put(s, r);
            return r;
        }
    }
    private void toJs(String js) { runOnUiThread(() -> web.evaluateJavascript(js, null)); }
    private static JSONArray box(Rect r) { JSONArray a = new JSONArray(); a.put(r.left); a.put(r.top); a.put(r.right); a.put(r.bottom); return a; }
    /** How much of a reading is in the script's own letters (Latin counts for all): the reading of the script that
     *  fits the page best is kept when more than one language is on. */
    private static int scriptScore(String s, String t) {
        int n = 0;
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            boolean latin = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');
            boolean hangul = c >= 0xAC00 && c <= 0xD7A3, kana = c >= 0x3040 && c <= 0x30FF, han = c >= 0x4E00 && c <= 0x9FFF, deva = c >= 0x0900 && c <= 0x097F;
            if (latin || (s.equals("ko") && hangul) || (s.equals("ja") && (kana || han)) || (s.equals("zh") && han) || (s.equals("hi") && deva)) n++;
        }
        return n;
    }

    private class Bridge {
        /** 글자 인식: a page (JPEG) read on the phone, in the languages given ("ko" always, then "ja", "zh", "hi"); the
         *  answer comes back as window.onOcr(id, {s, w, h, lines: [{t, b: [l, t, r, b], c, w: [{t, b}]}]}) or null. */
        @JavascriptInterface
        public void ocr(final String id, final String base64, final String scripts) {
            ocrExec.execute(() -> {
                String out = "null";
                try {
                    byte[] b = Base64.decode(base64, Base64.DEFAULT);
                    Bitmap bm = BitmapFactory.decodeByteArray(b, 0, b.length);
                    if (bm != null) {
                        InputImage img = InputImage.fromBitmap(bm, 0);
                        JSONObject best = null; int bestScore = -1;
                        for (String sc : (scripts == null || scripts.isEmpty() ? "ko" : scripts).split(",")) {
                            if (sc.isEmpty()) continue;
                            Text t;
                            try { t = Tasks.await(ocrClient(sc).process(img)); } catch (Exception e) { continue; }   // (a language still being fetched: left out)
                            JSONArray lines = new JSONArray(); int score = 0;
                            for (Text.TextBlock blk : t.getTextBlocks()) for (Text.Line ln : blk.getLines()) {
                                Rect r = ln.getBoundingBox(); if (r == null) continue;
                                JSONObject L = new JSONObject(); L.put("t", ln.getText()); L.put("b", box(r)); L.put("c", Math.round(ln.getConfidence() * 100) / 100.0); L.put("a", Math.round(ln.getAngle()));   // (c: how sure 0-1 - 0 when the Play services reader does not tell; a: the line's turn, clockwise -180..180)
                                JSONArray ws = new JSONArray();
                                for (Text.Element el : ln.getElements()) { Rect er = el.getBoundingBox(); if (er == null) continue; JSONObject W = new JSONObject(); W.put("t", el.getText()); W.put("b", box(er)); ws.put(W); }
                                L.put("w", ws); lines.put(L); score += scriptScore(sc, ln.getText());
                            }
                            if (score > bestScore) { bestScore = score; best = new JSONObject(); best.put("s", sc); best.put("w", bm.getWidth()); best.put("h", bm.getHeight()); best.put("lines", lines); }
                        }
                        bm.recycle();
                        if (best != null) out = best.toString();
                    }
                } catch (Exception e) { out = "null"; }
                toJs("window.onOcr && window.onOcr(" + JSONObject.quote(id) + "," + out + ")");
            });
        }

        /** 글자 인식: a language turned on in 설정 - its model made ready (Google Play services fetches it the first time);
         *  tells window.onOcrState(lang, "downloading" | "ready" | "failed"). */
        @JavascriptInterface
        public void ocrPrepare(final String lang) {
            prepExec.execute(() -> {
                Bitmap bm = Bitmap.createBitmap(64, 32, Bitmap.Config.ARGB_8888);
                InputImage img = InputImage.fromBitmap(bm, 0);
                String state = "failed";
                for (int i = 0; i < 90; i++) {                      // up to ~6 minutes for the first fetch
                    try { Tasks.await(ocrClient(lang).process(img)); state = "ready"; break; }
                    catch (Exception e) {
                        String m = String.valueOf(e.getMessage()).toLowerCase();
                        if (!(m.contains("download") || m.contains("unavailable") || m.contains("waiting"))) { state = "failed"; break; }
                        if (i == 0) toJs("window.onOcrState && window.onOcrState(" + JSONObject.quote(lang) + ",\"downloading\")");
                        try { Thread.sleep(4000); } catch (InterruptedException ie) { break; }
                    }
                }
                bm.recycle();
                toJs("window.onOcrState && window.onOcrState(" + JSONObject.quote(lang) + "," + JSONObject.quote(state) + ")");
            });
        }

        /** 책: bytes written to the book's own PDF (a new file, or added at its end - the page writes them as a PDF
         *  update), then, if asked, the person's copy in the book's folder brought up to date. Returns "ok:<size>",
         *  "perm" or "err:<message>". */
        @JavascriptInterface
        public String bookWrite(String title, String base64, boolean append, boolean publish) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File f = bookFile(title);
                if (!append) freshBooks.add(bookName(title));                 // (a new PDF: the person's copy written whole)
                try (FileOutputStream out = new FileOutputStream(f, append)) { out.write(bytes); }
                return publish ? publishBook(title) : "ok:" + f.length();
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** The size of the book's own PDF, -1 if there is none (the page checks it against what it wrote). */
        @JavascriptInterface
        public long bookSize(String title) {
            File f = bookFile(title);
            return f.exists() ? f.length() : -1;
        }

        /** 책 목록: the book's own PDF (size, -1: none) and its photos in its folder counted (and in the older photo folder
         *  not moved yet) - body pages ("<title>_p0001…", "_n0005…"), cover ("_0_표지…"), 목차 ("_1_목차…"). photos -1:
         *  they could not be counted. */
        @JavascriptInterface
        public String bookInfo(String title) {
            long size = -1, a4 = -1; int body = 0, cover = 0, toc = 0, all = 0;
            String on = bookName(title);
            try {
                for (Pf p : bookFilesOf(title)) {
                    String n = p.n; if (n == null) continue;
                    if (n.equals(on + ".pdf")) { size = p.s; continue; }
                    if (n.equals(on + "_A4.pdf")) { a4 = p.s; continue; }
                    if (!n.toLowerCase().matches(".*\\.jpe?g")) continue;
                    all++;
                    String r = n.startsWith(on + "_") ? n.substring(on.length() + 1) : n;
                    if (r.matches("[pn]\\d{4}.*")) body++;
                    else if (r.startsWith("0_표지") || r.startsWith("표지")) cover++;
                    else if (r.startsWith("1_목차") || r.startsWith("목차")) toc++;
                }
            } catch (Exception e) { all = -1; }
            return "{\"size\":" + size + ",\"a4\":" + a4 + ",\"body\":" + body + ",\"cover\":" + cover + ",\"toc\":" + toc + ",\"photos\":" + all + "}";
        }

        /** 책 = 사진들: the book's photos [{n, s, m}] (+ w, h, c and the page's note with notes) - {"photos": [...]}. */
        @JavascriptInterface
        public String photoList(String title, boolean notes) {
            JSONArray a = new JSONArray(); String on = bookName(title);
            try {
                for (Pf p : bookFilesOf(title)) {
                    if (p.n == null || !p.n.startsWith(on + "_") || !p.n.toLowerCase().matches(".*\\.jpe?g")) continue;
                    JSONObject o = new JSONObject(); o.put("n", p.n); o.put("s", p.s); o.put("m", p.m);
                    if (notes) { JSONObject h = null; try { h = jpegHead(openPf(p), true); } catch (Exception ignored) { } if (h != null) { o.put("w", h.optInt("w")); o.put("h", h.optInt("h")); o.put("c", h.optInt("c")); if (h.has("note")) o.put("note", h.getString("note")); } }
                    a.put(o);
                }
                return new JSONObject().put("photos", a).toString();
            } catch (Exception e) { return "{\"photos\":[]}"; }
        }

        /** PDF 만들기 (off the page's thread): the page hears window.onPdfProgress(title, k, n) and then
         *  window.onPdfMade(title, "ok:<size>" | "err:<message>"). */
        @JavascriptInterface
        public void pdfWrite(final String title, final String plan) { pdfWriteAs(title, plan, ""); }

        /** The same, to the book's A4 PDF ("<책>_A4.pdf") when suffix is "_A4" (책 메뉴의 [A4] 탭); "" is the book's own PDF. */
        @JavascriptInterface
        public void pdfWriteAs(final String title, final String plan, final String suffix) {
            final String sf = "_A4".equals(suffix) ? "_A4" : "";
            new Thread(() -> {
                String r; try { r = "ok:" + pdfWriteNow(title, new JSONArray(plan), sf); } catch (Exception e) { r = "err:" + e.getMessage(); }
                toJs("window.onPdfMade && window.onPdfMade(" + JSONObject.quote(title) + "," + JSONObject.quote(r) + ")");
            }).start();
        }

        /** The book folders in 다운로드/반듯스캔 (their names): a book whose record is missing is put back from its photos. */
        @JavascriptInterface
        public String bookFolders() {
            JSONArray a = new JSONArray(); java.util.Set<String> seen = new java.util.HashSet<>();
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    Folder F = folder();
                    if (F != null) { Folder.Ent top = F.dirIf(""); if (top != null) for (Folder.Ent x : F.kids(top.id)) if (x.dir && seen.add(x.name)) a.put(x.name); }
                    else {
                        String base = normRel(Environment.DIRECTORY_DOWNLOADS + "/반듯스캔");
                        try (Cursor c = getContentResolver().query(dlColl(), new String[]{MediaStore.MediaColumns.RELATIVE_PATH}, MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?", new String[]{"%반듯스캔/%"}, null)) {
                            while (c != null && c.moveToNext()) { String r = normRel(c.getString(0)); if (!r.startsWith(base + "/")) continue; String rest = r.substring(base.length() + 1); if (rest.contains("/") || rest.isEmpty()) continue;
                                String orig = Folder.nfc(c.getString(0)).trim(); while (orig.endsWith("/")) orig = orig.substring(0, orig.length() - 1); String nm = orig.substring(orig.lastIndexOf('/') + 1); if (seen.add(nm)) a.put(nm); }
                        }
                    }
                } else { File[] l = dlBase().listFiles(); if (l != null) for (File x : l) if (x.isDirectory() && seen.add(x.getName())) a.put(x.getName()); }
            } catch (Exception ignored) { }
            return a.toString();
        }

        /** 예전 판: the books' PDFs kept inside the app (books/<책>.pdf, the one appended to) removed - the photos are the book
         *  now. Returns how many. */
        @JavascriptInterface
        public int oldPdfsClear() {
            int n = 0; File[] l = new File(getFilesDir(), "books").listFiles();
            if (l != null) for (File x : l) { String nm = x.getName(); if ((nm.endsWith(".pdf") || nm.endsWith(".pdf.part")) && x.delete()) n++; }
            return n;
        }

        /** 책 목록 메뉴: the book's PDF opened in a PDF viewer (send false) or handed to the share sheet (send true).
         *  "ok", "none" (no PDF yet), "noapp" (nothing on the phone opens PDFs) or "err:<message>". */
        @JavascriptInterface
        public String bookOpen(String title, boolean send) { return bookOpenAs(title, send, ""); }

        /** The same for the book's A4 PDF (suffix "_A4"). */
        @JavascriptInterface
        public String bookOpenAs(String title, boolean send, String suffix) {
            try {
                Pf p = bookFileNamed(title, bookName(title) + ("_A4".equals(suffix) ? "_A4" : "") + ".pdf");
                if (p == null) return "none";
                Uri uri = p.u;
                if (uri == null) {                                    // (안드로이드 9 이하: 파일 - 앱 임시 폴더로 옮겨 넘김)
                    File dir = new File(getCacheDir(), "share"); //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs(); File f = new File(dir, p.n);
                    try (InputStream in = new FileInputStream(p.f); FileOutputStream out = new FileOutputStream(f)) { copy(in, out, -1); }
                    uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                }
                Intent it;
                if (send) {
                    Intent s0 = new Intent(Intent.ACTION_SEND);
                    s0.setType("application/pdf");
                    s0.putExtra(Intent.EXTRA_STREAM, uri);
                    s0.setClipData(android.content.ClipData.newRawUri("", uri));
                    s0.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    it = Intent.createChooser(s0, "책 PDF 공유");
                } else {
                    it = new Intent(Intent.ACTION_VIEW);
                    it.setDataAndType(uri, "application/pdf");
                    it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    if (it.resolveActivity(getPackageManager()) == null && getPackageManager().queryIntentActivities(it, 0).isEmpty()) return "noapp";
                }
                final Intent go = it;
                runOnUiThread(() -> {
                    try { startActivity(go); }
                    catch (ActivityNotFoundException e) { toJs("window.onBookOpen && window.onBookOpen(\"noapp\")"); }
                });
                return "ok";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 책 전체 지우기: the book's own PDF and its folder (PDF and photos; and the older photo folder and PDF copy)
         *  removed from the phone. Files this app cannot remove (written before it was installed again, the folder not
         *  allowed) are left: counted in kept. Returns {"pdf":n,"photos":n,"kept":n} or "err:<message>". */
        @JavascriptInterface
        public String bookDelete(String title) {
            int pdf = 0, photos = 0, kept = 0;
            String on = bookName(title);
            try {
                File f = bookFile(title);
                if (f.exists() && f.delete()) pdf++;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver(); Folder F = folder();
                    java.util.List<Object[]> fs = new java.util.ArrayList<>();
                    if (F != null) {                                          // the folder allowed: the book's folder whole
                        Folder.Ent bd = F.dirIf(on), top = F.dirIf("");
                        if (bd != null) {
                            int p0 = 0, h0 = 0; List<Folder.Ent> ks = F.kids(bd.id);
                            for (Folder.Ent x : ks) if (!x.dir) { if (x.name.toLowerCase().endsWith(".pdf")) p0++; else h0++; }
                            if (F.fs.delete(bd.id)) { pdf += p0; photos += h0; }
                            else for (Folder.Ent x : ks) { if (x.dir) continue; if (F.fs.delete(x.id)) { if (x.name.toLowerCase().endsWith(".pdf")) pdf++; else photos++; } else kept++; }
                        }
                        if (top != null) { Folder.Ent o = F.child(top.id, on + ".pdf"); if (o != null && !o.dir) { if (F.fs.delete(o.id)) pdf++; else kept++; } }
                    } else {
                        fs.addAll(filesIn(dlColl(), bookRel(title)));
                        for (Object[] x : filesIn(dlColl(), Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/")) if ((on + ".pdf").equals(x[1])) fs.add(x);
                    }
                    for (Object[] x : fs) {   // (v2.7.18 예전 사진 폴더는 건드리지 않음)
                        boolean isPdf = String.valueOf(x[1]).toLowerCase().endsWith(".pdf");
                        try { if (cr.delete((Uri) x[0], null, null) > 0) { if (isPdf) pdf++; else photos++; } else kept++; } catch (Exception e) { kept++; }
                    }
                } else {
                    java.util.List<String> gone = new java.util.ArrayList<>();
                    File od = new File(bookDirF(title).getParentFile(), on + ".pdf");
                    if (od.exists() && od.delete()) { pdf++; gone.add(od.getAbsolutePath()); }
                    for (File dir : new File[]{bookDirF(title)}) {
                        File[] list = dir.listFiles(); int k0 = kept;
                        if (list != null) for (File x : list) { if (x.delete()) { if (x.getName().toLowerCase().endsWith(".pdf")) pdf++; else photos++; gone.add(x.getAbsolutePath()); } else kept++; }
                        if (kept == k0) { //noinspection ResultOfMethodCallIgnored
                            dir.delete(); }
                    }
                    if (!gone.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, gone.toArray(new String[0]), null, null);
                }
                return "{\"pdf\":" + pdf + ",\"photos\":" + photos + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 책 이름 바꾸기: the book's own PDF renamed; its folder moved to the new name with "<old>_" at the start of its
         *  files' names made "<new>_" (and its PDF "<new>.pdf"). Older photos not moved into the folder yet are moved
         *  first. Returns {"ok":true,"photos":moved,"kept":left} - files this app cannot change (written before it was
         *  installed again, the folder not allowed) are left where they are - or "exists" / "err:<message>". */
        @JavascriptInterface
        public String bookRename(String oldTitle, String newTitle) {
            try {
                String on = bookName(oldTitle), nn = bookName(newTitle);
                if (on.equals(nn)) return "{\"ok\":true,\"photos\":0,\"kept\":0}";
                File of = bookFile(oldTitle), nf = bookFile(newTitle);
                if (nf.exists()) return "exists";
                if (of.exists() && !of.renameTo(nf)) return "err:책 파일 이름을 바꾸지 못했습니다";
                int moved = 0, kept = 0;   // (v2.7.18 예전 사진 폴더에서 옮겨 오지 않음)
                Folder F = Build.VERSION.SDK_INT >= 29 ? folder() : null;
                if (F != null) {                                              // the folder allowed: the folder renamed, then its files
                    Folder.Ent od = F.dirIf(on), nd = F.dirIf(nn);
                    if (od != null) {
                        if (nd == null) nd = F.fs.rename(od.id, nn);
                        else {                                                // (a folder of the new name was there: the files moved into it)
                            for (Folder.Ent x : F.kids(od.id)) if (!F.fs.move(x.id, od.id, nd.id)) kept++;
                            if (F.kids(od.id).isEmpty()) F.fs.delete(od.id);
                        }
                    }
                    if (nd != null) for (Folder.Ent x : F.kids(nd.id)) {
                        String dn = x.name, to = dn.equals(on + ".pdf") ? nn + ".pdf" : dn.startsWith(on + "_") ? nn + "_" + dn.substring(on.length() + 1) : null;
                        if (to == null || x.dir) continue;
                        Folder.Ent there = F.child(nd.id, to); if (there != null && !there.id.equals(x.id)) F.fs.delete(there.id);   // (one file of a name)
                        Folder.Ent r = null; try { r = F.fs.rename(x.id, to); } catch (Exception ignored) { }
                        if (r != null && r.name.equals(Folder.nfc(to))) { if (!to.endsWith(".pdf")) moved++; } else kept++;
                    }
                } else if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    for (Object[] x : filesIn(dlColl(), bookRel(oldTitle))) {
                        String dn = (String) x[1]; ContentValues v = new ContentValues();
                        v.put(MediaStore.MediaColumns.RELATIVE_PATH, bookRel(newTitle));
                        if (dn != null && dn.equals(on + ".pdf")) v.put(MediaStore.MediaColumns.DISPLAY_NAME, nn + ".pdf");
                        else if (dn != null && dn.startsWith(on + "_")) v.put(MediaStore.MediaColumns.DISPLAY_NAME, nn + "_" + dn.substring(on.length() + 1));
                        try { if (cr.update((Uri) x[0], v, null, null) > 0) { if (dn == null || !dn.endsWith(".pdf")) moved++; } else kept++; } catch (Exception e) { kept++; }
                    }
                } else {
                    File op = bookDirF(oldTitle), np = bookDirF(newTitle);
                    File[] list = op.isDirectory() ? op.listFiles() : null;
                    if (list != null) {
                        //noinspection ResultOfMethodCallIgnored
                        np.mkdirs();
                        java.util.List<String> paths = new java.util.ArrayList<>(); int k0 = kept;
                        for (File x : list) {
                            String dn = x.getName(), to = dn.equals(on + ".pdf") ? nn + ".pdf" : dn.startsWith(on + "_") ? nn + "_" + dn.substring(on.length() + 1) : dn;
                            File y = new File(np, to);
                            if (x.renameTo(y)) { if (!to.endsWith(".pdf")) moved++; paths.add(y.getAbsolutePath()); paths.add(x.getAbsolutePath()); } else kept++;
                        }
                        if (kept == k0) { //noinspection ResultOfMethodCallIgnored
                            op.delete(); }
                        if (!paths.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, paths.toArray(new String[0]), null, null);
                    }
                }
                if (nf.exists()) publishBook(newTitle);
                return "{\"ok\":true,\"photos\":" + moved + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 목차 [+ 넣기]: the next gallery opens in the book's folder (asked just before the page opens it). */
        @JavascriptInterface
        public void pickFrom(String title) { pickDir = bookName(title); pickDirAt = System.currentTimeMillis(); }

        /** One photo in the book's folder renamed (a body page moved into 목차). "ok", "none" (not there), "kept"
         *  (not this app's to change: written before it was installed again) or "err:<message>". */
        @JavascriptInterface
        public String photoRename(String title, String oldName, String newName) {
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    Folder F = folder();
                    if (F != null) {
                        Folder.Ent bd = F.dirIf(bookName(title)), e = bd == null ? null : F.child(bd.id, oldName);
                        if (e != null && !e.dir) {
                            Folder.Ent there = F.child(bd.id, newName); if (there != null && !there.id.equals(e.id)) F.fs.delete(there.id);   // (one file of a name)
                            Folder.Ent r = F.fs.rename(e.id, newName);
                            if (r == null || !r.name.equals(Folder.nfc(newName))) return "kept";
                            scanIn(bookName(title), r.name);
                            return "ok";
                        }
                    }
                    Uri u = findInBook(title, oldName);
                    if (u == null) return "none";
                    ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, newName);
                    try { return getContentResolver().update(u, v, null, null) > 0 ? "ok" : "kept"; } catch (Exception e) { return "kept"; }
                }
                for (File dir : new File[]{bookDirF(title)}) {
                    File a = new File(dir, oldName), b = new File(dir, newName);
                    if (!a.exists()) continue;
                    if (!a.renameTo(b)) return "kept";
                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{a.getAbsolutePath(), b.getAbsolutePath()}, null, null);
                    return "ok";
                }
                return "none";
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** (v2.7.20) 책 넘겨보기 [이 쪽 지우기]: one photo in the book's folder removed. "ok", "none" (not there), "kept"
         *  (not this app's to remove: written before it was installed again) or "err:<message>". */
        @JavascriptInterface
        public String photoDelete(String title, String name) {
            try {
                if (name == null || name.contains("/") || !name.startsWith(bookName(title) + "_")) return "err:이 책의 사진이 아닙니다";
                if (Build.VERSION.SDK_INT >= 29) {
                    Folder F = folder();
                    if (F != null) {
                        Folder.Ent bd = F.dirIf(bookName(title)), e = bd == null ? null : F.child(bd.id, name);
                        if (e != null && !e.dir) return F.fs.delete(e.id) ? "ok" : "kept";
                    }
                    Uri u = findInBook(title, name);
                    if (u == null) return "none";
                    try { return getContentResolver().delete(u, null, null) > 0 ? "ok" : "kept"; } catch (Exception e) { return "kept"; }
                }
                File a = new File(bookDirF(title), name);
                if (!a.exists()) return "none";
                if (!a.delete()) return "kept";
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{a.getAbsolutePath()}, null, null);
                return "ok";
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** 앞표지는 한 장: the book's photos whose names start with prefix, other than keep, removed (a cover put in again
         *  replaces the one before; older versions named each cover by its time). Returns how many were removed. */
        @JavascriptInterface
        public int photoClean(String title, String prefix, String keep) {
            int n = 0;
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    Folder F = folder(); java.util.List<Object[]> fs = new java.util.ArrayList<>();
                    if (F != null) {
                        Folder.Ent bd = F.dirIf(bookName(title));
                        if (bd != null) for (Folder.Ent x : F.kids(bd.id)) if (!x.dir && x.name.startsWith(Folder.nfc(prefix)) && !x.name.equals(Folder.nfc(keep)) && F.fs.delete(x.id)) n++;
                    } else fs.addAll(filesIn(dlColl(), bookRel(title)));   // (v2.7.18 예전 사진 폴더는 건드리지 않음)
                    for (Object[] x : fs) { String dn = (String) x[1]; if (dn == null || !dn.startsWith(prefix) || dn.equals(keep) && x[0].toString().startsWith(dlColl().toString())) continue;
                        try { if (getContentResolver().delete((Uri) x[0], null, null) > 0) n++; } catch (Exception ignored) { } }
                    return n;
                }
                java.util.List<String> gone = new java.util.ArrayList<>();
                for (File dir : new File[]{bookDirF(title)}) {
                    File[] list = dir.listFiles(); if (list == null) continue;
                    for (File x : list) if (x.getName().startsWith(prefix) && !(x.getName().equals(keep) && dir.equals(bookDirF(title))) && x.delete()) { n++; gone.add(x.getAbsolutePath()); }
                }
                if (!gone.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, gone.toArray(new String[0]), null, null);
            } catch (Exception ignored) { }
            return n;
        }

        /** 같은 쪽 견주기: a photo of the book's folder made small (long side max px) as a JPEG (base64), "" if none. */
        @JavascriptInterface
        public String photoThumb(String title, String name, int max) {
            try {
                byte[] b = null;
                if (Build.VERSION.SDK_INT >= 29) {
                    Uri u = findInBook(title, name);
                    if (u != null) try (InputStream in = getContentResolver().openInputStream(u)) { if (in != null) b = readAll(in); }
                } else {
                    for (File dir : new File[]{bookDirF(title)}) { File x = new File(dir, name); if (x.exists()) { try (InputStream in = new FileInputStream(x)) { b = readAll(in); } break; } }
                }
                if (b == null) return "";
                BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true; BitmapFactory.decodeByteArray(b, 0, b.length, o);
                int s = 1; while (Math.max(o.outWidth, o.outHeight) / (s * 2) >= max) s *= 2;
                o = new BitmapFactory.Options(); o.inSampleSize = s; Bitmap bm = BitmapFactory.decodeByteArray(b, 0, b.length, o);
                if (bm == null) return "";
                float k = Math.min(1f, (float) max / Math.max(bm.getWidth(), bm.getHeight()));
                if (k < 1f) { Bitmap sm = Bitmap.createScaledBitmap(bm, Math.round(bm.getWidth() * k), Math.round(bm.getHeight() * k), true); bm.recycle(); bm = sm; }
                ByteArrayOutputStream bos = new ByteArrayOutputStream(); bm.compress(Bitmap.CompressFormat.JPEG, 82, bos); bm.recycle();
                return Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }

        /** A book made before this version: moved into its folder (다운로드/반듯스캔/<책 이름>/) off the page's thread;
         *  the page hears window.onBookMoved(title, {moved, kept}). */
        @JavascriptInterface
        public void bookMove(final String title) {
            new Thread(() -> {
                int[] r = {0, 0};   // (v2.7.18) 예전 사진 폴더에서 옮겨 오지 않음 - 페이지는 '옮김 끝'으로 적고 다시 묻지 않음
                toJs("window.onBookMoved && window.onBookMoved(" + JSONObject.quote(title) + ",{\"moved\":" + r[0] + ",\"kept\":" + r[1] + "})");
            }).start();
        }

        /** 책 목록 파일: books/책목록.json written (and its copy in Download/반듯스캔). "ok" or "err:<message>". */
        @JavascriptInterface
        public String catalogSave(String json) {
            try {
                byte[] b = json.getBytes("UTF-8");
                File dir = new File(getFilesDir(), "books");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File tmp = new File(dir, "책목록.json.part"), f = new File(dir, "책목록.json");
                try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(b); }
                if (!tmp.renameTo(f)) { try (FileOutputStream out = new FileOutputStream(f)) { out.write(b); } //noinspection ResultOfMethodCallIgnored
                    tmp.delete(); }
                try { publishCatalog(b); } catch (Exception ignored) { }
                return "ok";
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** Both copies of 책목록.json: {"app": text|null, "dl": text|null}. */
        @JavascriptInterface
        public String catalogLoad() {
            try {
                JSONObject o = new JSONObject(); String app = null;
                File f = new File(new File(getFilesDir(), "books"), "책목록.json");
                if (f.exists()) try (InputStream in = new FileInputStream(f)) { app = new String(readAll(in), "UTF-8"); }
                String dl = readCatalogCopy();
                o.put("app", app == null ? JSONObject.NULL : app); o.put("dl", dl == null ? JSONObject.NULL : dl);
                return o.toString();
            } catch (Exception e) { return "{\"app\":null,\"dl\":null}"; }
        }

        /** The PDFs in the app's books/ folder: [{"n": name, "s": size}] (a book missing from the list is put back). */
        @JavascriptInterface
        public String bookFiles() {
            JSONArray a = new JSONArray();
            try {
                File[] list = new File(getFilesDir(), "books").listFiles();
                if (list != null) for (File x : list) { String n = x.getName(); if (!n.endsWith(".pdf")) continue; JSONObject o = new JSONObject(); o.put("n", n.substring(0, n.length() - 4)); o.put("s", x.length()); a.put(o); }
            } catch (Exception ignored) { }
            return a.toString();
        }

        /** The last bytes of a book's PDF (base64): its last update tells its pages (the page reads them back). */
        @JavascriptInterface
        public String bookTail(String title, int n) {
            File f = bookFile(title);
            if (!f.exists()) return "";
            try (java.io.RandomAccessFile r = new java.io.RandomAccessFile(f, "r")) {
                long len = r.length(); int k = (int) Math.min(len, Math.max(1024, n)); byte[] b = new byte[k];
                r.seek(len - k); r.readFully(b);
                return Base64.encodeToString(b, Base64.NO_WRAP);
            } catch (Exception e) { return ""; }
        }

        /** 다운로드/반듯스캔 폴더: "ok" (allowed - or Android 9 and older, where files are reached by path), "none" (never
         *  allowed) or "lost" (allowed once, no longer: taken back, the folder removed, the app installed again). */
        @JavascriptInterface
        public String folderState() {
            if (Build.VERSION.SDK_INT < 29) return "ok";
            treeAt = 0;
            if (folder() != null) return "ok";
            return getSharedPreferences(PREFS, MODE_PRIVATE).getString(TREE_KEY, null) != null ? "lost" : "none";
        }

        /** 이전 책 되살리기 · 폴더 허락: the system folder screen, opened at Download/반듯스캔 (made first if it is not there,
         *  so it can be chosen); what was chosen is read in restoreFromTree (window.onRestore). */
        @JavascriptInterface
        public void restoreFrom() {
            runOnUiThread(() -> {
                File d = dlBase();
                if (!d.exists()) {                                            // (no folder yet: made, so it can be chosen)
                    //noinspection ResultOfMethodCallIgnored
                    d.mkdirs();
                    if (!d.exists() && Build.VERSION.SDK_INT >= 29) try { publishCatalog("{\"app\":\"반듯스캔\",\"v\":1,\"saved\":0,\"books\":{}}".getBytes("UTF-8")); } catch (Exception ignored) { }
                }
                Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                if (Build.VERSION.SDK_INT >= 26) it.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                        EXT_DOCS, "primary:" + Environment.DIRECTORY_DOWNLOADS + "/반듯스캔"));
                it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                        | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                try { startActivityForResult(it, REQ_TREE); }
                catch (ActivityNotFoundException e) { toJs("window.onRestore && window.onRestore({\"ok\":false,\"why\":\"noapp\"})"); }
            });
        }

        /** Saves a JPEG into the book's folder (다운로드/반듯스캔/<folder>/; the same name there: written over, not a second
         *  copy). Returns "ok:<folder>", "perm" or "err:<message>". */
        @JavascriptInterface
        public String saveImageIn(String base64, String name, String folder) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) { writeInBook(folder, name, "image/jpeg", bytes); return "ok:" + bookRel(folder); }
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
                    return "perm";
                }
                File dir = bookDirF(folder);
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
                return "ok:" + bookRel(folder);
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** Saves a JPEG into Pictures/반듯스캔. Returns "ok:<folder>", "perm" or "err:<message>". */
        @JavascriptInterface
        public String saveImage(String base64, String name) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                    v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/반듯스캔");
                    v.put(MediaStore.Images.Media.IS_PENDING, 1);
                    Uri uri = cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) return "err:저장 위치를 만들지 못했습니다";
                    try (OutputStream out = cr.openOutputStream(uri)) {
                        if (out == null) return "err:파일을 열지 못했습니다";
                        out.write(bytes);
                    }
                    v.clear();
                    v.put(MediaStore.Images.Media.IS_PENDING, 0);
                    cr.update(uri, v, null, null);
                    return "ok:Pictures/반듯스캔";
                }
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
                    return "perm";
                }
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
                return "ok:Pictures/반듯스캔";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** Opens the Android share sheet for a JPEG (KakaoTalk, mail, Drive...). */
        @JavascriptInterface
        public String shareImage(String base64, String name) {
            try {
                File dir = new File(getCacheDir(), "share");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(Base64.decode(base64, Base64.DEFAULT)); }
                final Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                final Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("image/jpeg");
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                runOnUiThread(() -> startActivity(Intent.createChooser(send, "스캔본 보내기")));
                return "ok";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** True when the phone can print: Android's printing is there and a print service (the built-in one,
         *  Mopria, a printer maker's plugin) is installed. Which printers are on the Wi-Fi only the print
         *  screen itself finds out. */
        @JavascriptInterface
        public boolean canPrint() {
            try {
                if (!PrintHelper.systemSupportsPrint()) return false;
                List<ResolveInfo> s = getPackageManager().queryIntentServices(new Intent("android.printservice.PrintService"), 0);
                return s != null && !s.isEmpty();
            } catch (Exception e) { return false; }
        }

        /** Opens Android's print screen for a JPEG, fitted to the paper, upright or sideways as the picture is. */
        @JavascriptInterface
        public String printImage(String base64, String name) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                final Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bmp == null) return "err:그림을 읽지 못했습니다";
                runOnUiThread(() -> {
                    try {
                        PrintHelper ph = new PrintHelper(MainActivity.this);
                        ph.setScaleMode(PrintHelper.SCALE_MODE_FIT);
                        ph.setColorMode(PrintHelper.COLOR_MODE_COLOR);
                        ph.setOrientation(bmp.getWidth() > bmp.getHeight() ? PrintHelper.ORIENTATION_LANDSCAPE : PrintHelper.ORIENTATION_PORTRAIT);
                        ph.printBitmap(name, bmp);
                    } catch (Exception e) {
                        web.evaluateJavascript("window.onPrintError && window.onPrintError()", null);
                    }
                });
                return "ok";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        @JavascriptInterface
        public void haptic() {                                   // a light tap, as the system keyboard gives
            runOnUiThread(() -> web.performHapticFeedback(Build.VERSION.SDK_INT >= 30
                    ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY));
        }

        // (시험용, v2.7.14) 폰 온도 - 화면 위 시간 표시에: 배터리 온도(°C, 폰 안쪽 온도의 대신), 열 상태(0 보통 ~ 6, 안드로이드 10+),
        // 열 여유(1.0에 가까우면 곧 느려짐, 안드로이드 11+; 10초에 한 번 넘게 물으면 NaN)
        @JavascriptInterface
        public String thermal() {
            try {
                Intent b = registerReceiver(null, new android.content.IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                int t = b != null ? b.getIntExtra(android.os.BatteryManager.EXTRA_TEMPERATURE, Integer.MIN_VALUE) : Integer.MIN_VALUE;
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(POWER_SERVICE);
                int st = Build.VERSION.SDK_INT >= 29 && pm != null ? pm.getCurrentThermalStatus() : -1;
                float hr = Build.VERSION.SDK_INT >= 30 && pm != null ? pm.getThermalHeadroom(0) : Float.NaN;
                return "{\"bat\":" + (t == Integer.MIN_VALUE ? "null" : String.valueOf(t / 10.0)) + ",\"st\":" + st
                    + ",\"hr\":" + (Float.isNaN(hr) || Float.isInfinite(hr) ? "null" : String.valueOf(hr)) + "}";
            } catch (Throwable e) { return "{}"; }
        }

        /** (v2.7.16 확인용) 허용 목록 상태와 웹 화면 부품 판 */
        @JavascriptInterface
        public String coi() {
            String v = "";
            try { android.content.pm.PackageInfo pi = WebViewCompat.getCurrentWebViewPackage(MainActivity.this); if (pi != null) v = pi.versionName; } catch (Throwable ignored) { }
            try { return new JSONObject().put("st", coiState).put("wv", v).toString(); } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) { return ""; }
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
