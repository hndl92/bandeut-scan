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
import android.graphics.Color;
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
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.HapticFeedbackConstants;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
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
    private static final int REQ_CAMERA = 8;   // (v2.8.0) 앱 안 카메라: 카메라 허락
    private PermissionRequest camAsk;          // 웹 화면이 카메라를 달라고 한 요청(허락 창이 닫힐 때까지 들고 있음)
    private static final int REQ_STORAGE = 2;
    private static final int REQ_TREE = 3;
    private static final int REQ_PDFDEL = 6, REQ_STALE = 7;   // (v2.7.33) 고쳐 쓴 남의 사진: 예전 것 지우기 허락   // (v2.7.33) 가져온 PDF의 원래 파일 지우기 허락
    private static final int REQ_PHOTOS = 4, REQ_ADOPT = 5;   // (v2.7.31) 사진 접근 허용 / 다시 깐 앞의 책 사진을 이 앱 것으로

    private static final int BAR = 0xFF0F6B5C;   // title bar colour, continued under the status bar
    private static final int BG = 0xFFEEF0EE;

    private WebView web;
    private LinearLayout root;
    private View statusSpace, navSpace;
    private volatile int insTop = 0, insBot = 0;   // (v2.8.4) 상태 표시줄·내비게이션 바 높이(CSS px)

    /** (v2.8.4) 두 줄의 높이를 웹 화면에: window.onAppInsets(위, 아래) */
    private void sendInsets() {
        if (web != null) web.evaluateJavascript("window.onAppInsets && window.onAppInsets(" + insTop + "," + insBot + ")", null);
    }
    private ValueCallback<Uri[]> pendingPick;
    private String docPickMime = null;
    private volatile String photoPermAsked = null;   // (v2.7.33) the photo permission asked last           // (v2.7.33) 파일 화면이 PDF를 고르는 중: 고른 PDF의 쓰기 권한을 기억함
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
                .addPathHandler("/nat/", this::natResponse)              // (시험) 앱 엔진이 편 결과: /nat/<번호>/<파일>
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
                    if (path != null && (path.endsWith(".mjs") || path.endsWith(".js"))) r.setMimeType("text/javascript");   // (v2.8.0) 모델 실행기(.mjs): 종류를 못 맞히면 모듈로 불러오지 못함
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
                sendInsets();   // (v2.8.4)
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            // (v2.8.0) 앱 안 카메라(실시간 테두리 화면): 웹 화면이 카메라 영상을 달라고 하면, 이 앱의 화면(HOME과 같은 곳)일 때만
            // 안드로이드 카메라 허락을 확인하고 넘겨줌. 영상(카메라)만 허락하고 마이크는 주지 않음
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean video = false;
                    for (String r : request.getResources()) if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true;
                    Uri o = request.getOrigin();
                    boolean mine = o != null && "appassets.androidplatform.net".equals(o.getHost());
                    if (!video || !mine) { request.deny(); return; }
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                    } else {
                        if (camAsk != null) camAsk.deny();
                        camAsk = request;
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                });
            }
            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) { if (camAsk == request) camAsk = null; }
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
                String docType = docTypeOf(params);   // (v2.7.31) [⤓ 가져오기] PDF · 설정 [복구] JSON: 파일 화면
                docPickMime = docType;
                if (docType != null) { if (!openDocsOf(docType)) { pendingPick.onReceiveValue(null); pendingPick = null; } }
                else if (params != null && params.isCaptureEnabled()) openCamera();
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
            // (v2.8.4) 화면 끝까지: 웹 화면이 상태 표시줄·내비게이션 바 밑까지 그려지고(테마 재질이 끝까지 이어짐),
            // 두 줄의 높이는 웹 화면에 넘겨(--sat·--sab) 제목 줄·아래 단추 판이 그만큼 늘어남. 글자판이 뜨면 그때만 아래 판(navSpace)이 글자판 높이.
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(b.left, 0, b.right, 0);
                statusSpace.getLayoutParams().height = 0;
                Insets ime = insets.getInsets(WindowInsets.Type.ime());   // (v2.7.30) 글자판이 뜨면 그만큼 화면을 줄여 아래 단추 판이 그 위로
                boolean kb = ime.bottom > b.bottom;
                navSpace.getLayoutParams().height = kb ? ime.bottom : 0;
                float dn = getResources().getDisplayMetrics().density;
                insTop = Math.round(b.top / dn); insBot = kb ? 0 : Math.round(b.bottom / dn);
                statusSpace.requestLayout();
                navSpace.requestLayout();
                sendInsets();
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

    /** (v2.7.31) The kind of file the page's input asks for when it is not photos: "application/pdf" or
     *  "application/json" (else null - photos, the gallery). */
    private static String docTypeOf(WebChromeClient.FileChooserParams params) {
        if (params == null || params.getAcceptTypes() == null) return null;
        for (String a : params.getAcceptTypes()) {
            if (a == null) continue; String t = a.toLowerCase();
            if (t.contains("pdf")) return "application/pdf";
            if (t.contains("json")) return "application/json";
        }
        return null;
    }
    /** A PDF or a backup file from the system file screen, opened at Download/반듯스캔. */
    private boolean openDocsOf(String mime) {
        cameraUri = null;
        Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("application/json".equals(mime) ? "*/*" : mime);   // (JSON은 휴대폰마다 종류 이름이 달라 다 보임)
        it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (Build.VERSION.SDK_INT >= 26) it.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                EXT_DOCS, "primary:" + Environment.DIRECTORY_DOWNLOADS + "/반듯스캔"));
        try { startActivityForResult(it, REQ_PICK); return true; } catch (ActivityNotFoundException | SecurityException e) { return false; }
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
                "com.android.externalstorage.documents", "primary:" + Environment.DIRECTORY_PICTURES + "/반듯스캔/" + sub));   // (v2.7.31 책 사진 자리)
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
        if (requestCode == REQ_ADOPT) { adoptDone(resultCode == RESULT_OK); return; }
        if (requestCode == REQ_PDFDEL) { pdfAdoptDone(resultCode == RESULT_OK); return; }
        if (requestCode == REQ_STALE) { staleDone(resultCode == RESULT_OK); return; }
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
        if ("application/pdf".equals(docPickMime) && result != null) { pdfPicked.clear(); for (Uri u : result) { pdfGrantKeep(u); String dn = displayName(u); if (dn != null) pdfPicked.put(Folder.plain(dn), u); } }   // (v2.7.33)
        docPickMime = null;
        natRemember(result);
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
        if (requestCode == REQ_CAMERA && camAsk != null) {   // (v2.8.0) 카메라 허락 창의 답을 웹 화면에 그대로
            PermissionRequest r = camAsk; camAsk = null;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) r.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else r.deny();
        }
        if (requestCode == REQ_STORAGE) {
            final boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            web.evaluateJavascript("window.onStoragePermission && window.onStoragePermission(" + ok + ")", null);
        }
        if (requestCode == REQ_PHOTOS) {
            String st = photoPermNow();   // (v2.7.33) 두 번 거절하면 안드로이드가 창을 더 띄우지 않음: "blocked" - 설정에서 켜야 함
            if ("none".equals(st) && photoPermAsked != null && Build.VERSION.SDK_INT >= 23 && !shouldShowRequestPermissionRationale(photoPermAsked)) st = "blocked";
            toJs("window.onPhotoPerm && window.onPhotoPerm(" + JSONObject.quote(st) + ")");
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
    // ------------------------------------------------------------ (v2.7.31) 저장 자리
    // 책 사진 = 사진/반듯스캔/<책>/ (갤러리에 책마다 앨범 - 앱을 지워도 남고, 사진만으로 책을 다시 세움),
    // PDF = 다운로드/반듯스캔/<책>.pdf (· <책>_A4.pdf, 넘겨 주는 파일 - 늘 덮어씀), 책 목록·설정은 앱 안에만.
    // v2.7.30까지의 책 폴더 다운로드/반듯스캔/<책>/(사진 + PDF)은 storeMigrate가 한 번 옮김 - 다 옮기기 전에는 그 자리도 읽음.
    private static String picRel(String title) { return Environment.DIRECTORY_PICTURES + "/반듯스캔/" + bookName(title) + "/"; }
    private static String pdfRel() { return Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/"; }
    private static File picBaseF() { return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔"); }
    private static File picDirF(String title) { return new File(picBaseF(), bookName(title)); }
    private static boolean isPdfOf(String n, String bn) { return n != null && (n.equals(bn + ".pdf") || n.equals(bn + "_A4.pdf")); }
    private static boolean isJpeg(String n) { return n != null && n.toLowerCase().matches(".*\\.jpe?g"); }
    private boolean store2() { return getSharedPreferences(PREFS, MODE_PRIVATE).getInt("store", 0) >= 2; }
    private static Pf pfOf(File x) { Pf p = new Pf(); p.n = x.getName(); p.s = x.length(); p.m = x.lastModified(); p.f = x; return p; }
    /** v2.7.30 and before: the book's folder Download/반듯스캔/<책>/ (the folder allowed: all of it; else this app's). */
    private List<Pf> legacyFilesOf(String title) {
        List<Pf> out = new ArrayList<>(); String bn = bookName(title);
        if (Build.VERSION.SDK_INT >= 29) {
            Folder F = folder();
            if (F != null) { Folder.Ent bd = F.dirIf(bn); if (bd != null) for (Folder.Ent x : F.kids(bd.id)) if (!x.dir) { Pf p = new Pf(); p.n = x.name; p.s = x.size; p.m = x.mod; p.u = du(F, x); out.add(p); } }
            else out.addAll(mediaFiles(dlColl(), bookRel(title)));
        } else { File[] l = bookDirF(title).listFiles(); if (l != null) for (File x : l) if (x.isFile()) out.add(pfOf(x)); }
        return out;
    }
    /** The book's files: its photos (사진/반듯스캔/<책>/) and its PDFs (다운로드/반듯스캔/<책>.pdf, <책>_A4.pdf). With the
     *  photo access allowed (the app installed again) the photos made before are among them too. A name the phone gave
     *  a copy ('이름 (1).jpg': a file of that name there that this app could not see) counts as the name - of the two,
     *  the one written last. */
    private List<Pf> bookFilesOf(String title) {
        List<Pf> all = new ArrayList<>(); String bn = bookName(title);
        if (Build.VERSION.SDK_INT >= 29) {
            for (Pf p : mediaFiles(imColl(), picRel(title))) if (isJpeg(p.n)) all.add(p);
            for (Pf p : mediaFiles(dlColl(), pdfRel())) if (isPdfOf(Folder.plain(p.n), bn)) all.add(p);
        } else {
            File[] l = picDirF(title).listFiles(); if (l != null) for (File x : l) if (x.isFile() && isJpeg(x.getName())) all.add(pfOf(x));
            for (String n : new String[]{bn + ".pdf", bn + "_A4.pdf"}) { File x = new File(dlBase(), n); if (x.isFile()) all.add(pfOf(x)); }
        }
        java.util.Map<String, Pf> by = new java.util.LinkedHashMap<>();
        for (Pf p : all) { String k = Folder.plain(p.n); Pf q = by.get(k); if (q == null || p.m > q.m || (p.m == q.m && p.n.equals(k))) { p.n = k; by.put(k, p); } }
        if (Build.VERSION.SDK_INT >= 29) for (String n : new String[]{bn + ".pdf", bn + "_A4.pdf"}) if (!by.containsKey(n)) {   // (v2.7.33 가져올 때 권한을 받은 PDF)
            Uri g = pdfGrant(n); if (g != null) { Pf p = new Pf(); p.n = n; p.u = g; p.s = sizeOf(g); p.m = System.currentTimeMillis(); by.put(n, p); } }
        if (!store2()) for (Pf p : legacyFilesOf(title)) { String k = Folder.plain(p.n); if (!by.containsKey(k) && (isJpeg(k) || isPdfOf(k, bn))) { p.n = k; by.put(k, p); } }   // (옮기기 전: 예전 자리)
        return new ArrayList<>(by.values());
    }
    /** A file of the book removed: true when it is gone. */
    private boolean pfDelete(Pf p) {
        try {
            if (p.f != null) { boolean ok = p.f.delete(); if (ok) MediaScannerConnection.scanFile(this, new String[]{p.f.getAbsolutePath()}, null, null); return ok; }
            if (p.u == null) return false;
            if (EXT_DOCS.equals(p.u.getAuthority()) || DocumentsContract.isDocumentUri(this, p.u)) return DocumentsContract.deleteDocument(getContentResolver(), p.u);
            return getContentResolver().delete(p.u, null, null) > 0;
        } catch (Exception e) { return false; }
    }
    // (v2.7.33) 가져온 PDF의 쓰기 권한: [⤓ 가져오기] [PDF 파일]로 고른 PDF는 파일 화면이 준 읽기·쓰기 권한을 오래 쓰는 것으로 받아
    // 그 이름(사본 번호 ' (1)'은 뗀 이름)으로 기억함. 이 앱이 만든 같은 이름 파일이 안 보일 때(앱을 다시 깐 뒤) 그 책 PDF는 그 파일에 덮어씀 -
    // '<책> (1).pdf'가 따로 생기지 않음. 그 파일이 지워졌거나 권한을 거둬 가면 기억을 지우고 예전처럼 새로 만듦.
    private static final String GRANT = "pdfGrant:";
    private final java.util.Map<String, Uri> pdfPicked = new java.util.HashMap<>();   // (v2.7.33) 방금 고른 PDF들: 이름 → 주소
    private void pdfGrantForget(Uri u) {
        android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE); android.content.SharedPreferences.Editor ed = sp.edit();
        for (Map.Entry<String, ?> e : sp.getAll().entrySet()) if (e.getKey().startsWith(GRANT) && u.toString().equals(String.valueOf(e.getValue()))) ed.remove(e.getKey());
        ed.apply();
        try { getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { }
    }
    /** The picked file is in Download/반듯스캔 itself: true / false, null when it cannot be told. */
    private Boolean inOurFolder(Uri u) {
        try {
            String want = normRel(pdfRel());
            if (DocumentsContract.isDocumentUri(this, u)) {
                String id = Folder.nfc(DocumentsContract.getDocumentId(u));
                if (EXT_DOCS.equals(u.getAuthority())) { int c = id.indexOf(':'); String q = c >= 0 ? id.substring(c + 1) : id; int k = q.lastIndexOf('/'); return normRel(k >= 0 ? q.substring(0, k) : "").equals(want); }
                if (id.startsWith("raw:")) { File f = new File(id.substring(4)).getParentFile(); return f != null && Folder.nfc(f.getAbsolutePath()).equalsIgnoreCase(Folder.nfc(dlBase().getAbsolutePath())); }
            }
            if (Build.VERSION.SDK_INT >= 30) {
                Uri mu = MediaStore.getMediaUri(this, u);
                if (mu != null) try (Cursor c = getContentResolver().query(mu, new String[]{MediaStore.MediaColumns.RELATIVE_PATH}, null, null, null)) { if (c != null && c.moveToFirst()) return normRel(c.getString(0)).equals(want); }
            }
        } catch (Exception ignored) { }
        return null;
    }
    /** A copy of the picked PDF made in Download/반듯스캔 as this app's own file. */
    @android.annotation.TargetApi(29)
    private Uri pdfCopyIn(Uri from, String name) throws Exception {
        ContentResolver cr = getContentResolver(); ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, pdfRel()); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = cr.insert(dlColl(), v); if (u == null) return null;
        try (InputStream in = cr.openInputStream(from); OutputStream out = cr.openOutputStream(u, "wt")) { if (in == null || out == null) throw new Exception("open"); copy(in, out, -1); }
        catch (Exception e) { try { cr.delete(u, null, null); } catch (Exception ignored) { } throw e; }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, v, null, null);
        return u;
    }
    private String adoptPdfTarget = null; private Uri adoptPdfTmp = null, adoptPdfOrig = null;
    /** 가져온 PDF를 이 앱 파일로 (Android 10+): its copy made in Download/반듯스캔 as this app's own file. When the picked file
     *  was in that folder itself, it is removed (by the grant the file screen gave, or the system's delete screen once) and the
     *  copy takes its name; a file picked elsewhere is left where it is. From then on the book's PDF is this app's: written
     *  over, renamed and removed like any other. The page hears window.onPdfAdopt(target, {how, size}): how = "moved",
     *  "copied", "have" (this app's file of that name is there already), "kept" (not allowed to remove the original: it is
     *  written through the grant as before), "none" or "err". */
    private void pdfAdoptRun(String target, String fromName) {
        try {
            if (Build.VERSION.SDK_INT < 29) { pdfAdoptReport(target, "old", 0); return; }
            Uri u = pdfPicked.get(Folder.plain(Folder.nfc(fromName == null ? "" : fromName)));
            if (u == null && pdfPicked.size() == 1) u = pdfPicked.values().iterator().next();
            if (u == null) { pdfAdoptReport(target, "none", 0); return; }
            ContentResolver cr = getContentResolver();
            if (oneOf(pdfRel(), target) != null) { pdfAdoptReport(target, "have", 0); return; }
            Boolean ours = inOurFolder(u); boolean mv = Boolean.TRUE.equals(ours); long want = sizeOf(u);
            Uri cp = pdfCopyIn(u, mv ? "~" + target : target);
            if (cp == null || (want >= 0 && sizeOf(cp) != want)) { if (cp != null) cr.delete(cp, null, null); pdfAdoptReport(target, "err", 0); return; }
            if (!mv) { pdfGrantForget(u); pdfAdoptReport(target, "copied", sizeOf(cp)); return; }
            boolean gone = false; try { gone = DocumentsContract.deleteDocument(cr, u); } catch (Exception ignored) { }
            if (gone) { pdfAdoptName(cp, target, u); return; }
            if (Build.VERSION.SDK_INT >= 30) {
                Uri mu = null; try { mu = MediaStore.getMediaUri(this, u); } catch (Exception ignored) { }
                if (mu != null) {
                    adoptPdfTarget = target; adoptPdfTmp = cp; adoptPdfOrig = u;
                    final android.app.PendingIntent pi = MediaStore.createDeleteRequest(cr, java.util.Collections.singletonList(mu));
                    runOnUiThread(() -> { try { startIntentSenderForResult(pi.getIntentSender(), REQ_PDFDEL, null, 0, 0, 0); } catch (Exception e) { pdfAdoptDone(false); } });
                    return;
                }
            }
            cr.delete(cp, null, null); pdfAdoptReport(target, "kept", 0);
        } catch (Exception e) { pdfAdoptReport(target, "err", 0); }
    }
    private void pdfAdoptDone(final boolean ok) {
        final String t = adoptPdfTarget; final Uri cp = adoptPdfTmp, orig = adoptPdfOrig; adoptPdfTarget = null; adoptPdfTmp = null; adoptPdfOrig = null;
        if (t == null) return;
        new Thread(() -> {
            if (ok) { pdfAdoptName(cp, t, orig); return; }
            try { getContentResolver().delete(cp, null, null); } catch (Exception ignored) { }
            pdfAdoptReport(t, "kept", 0);
        }).start();
    }
    private void pdfAdoptName(Uri cp, String target, Uri orig) {
        try { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, target); getContentResolver().update(cp, v, null, null); } catch (Exception ignored) { }
        pdfGrantForget(orig); pdfAdoptReport(target, "moved", sizeOf(cp));
    }
    private void pdfAdoptReport(String target, String how, long size) {
        toJs("window.onPdfAdopt && window.onPdfAdopt(" + JSONObject.quote(target) + ",{\"how\":" + JSONObject.quote(how) + ",\"size\":" + size + "})");
    }
    private void pdfGrantKeep(Uri u) {
        try {
            String name = displayName(u); if (name == null || !name.toLowerCase().endsWith(".pdf")) return;
            getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(GRANT + Folder.plain(Folder.nfc(name)), u.toString()).apply();
        } catch (Exception ignored) { }   // (쓰기 권한을 주지 않는 곳: 기억 안 함)
    }
    private String displayName(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) { return c != null && c.moveToFirst() ? Folder.nfc(c.getString(0)) : null; } catch (Exception e) { return null; }
    }
    private long sizeOf(Uri u) {
        try (ParcelFileDescriptor pfd = getContentResolver().openFileDescriptor(u, "r")) { return pfd == null ? -1 : pfd.getStatSize(); } catch (Exception e) { return -1; }
    }
    /** The remembered PDF of that name, if it is still there and still ours to write; else null (and forgotten). */
    private Uri pdfGrant(String name) {
        android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE); String k = GRANT + Folder.nfc(name), s = sp.getString(k, null);
        if (s == null) return null; Uri u = Uri.parse(s); boolean held = false;
        for (UriPermission p : getContentResolver().getPersistedUriPermissions()) if (p.getUri().equals(u) && p.isWritePermission()) { held = true; break; }
        if (held && sizeOf(u) >= 0) return u;
        sp.edit().remove(k).apply();
        if (held) try { getContentResolver().releasePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception ignored) { }
        return null;
    }
    private Uri lastPdfUri = null; private File lastPdfFile = null;   // (the PDF pdfOut opened last: its size checked after writing)
    /** The output for a PDF of Download/반듯스캔 (written over: the one file of that name). */
    private OutputStream pdfOut(String name) throws Exception {
        ContentResolver cr = getContentResolver(); lastPdfUri = null; lastPdfFile = null;
        if (Build.VERSION.SDK_INT >= 29) {
            Uri uri = oneOf(pdfRel(), name);
            if (uri == null) uri = pdfGrant(name);   // (v2.7.33) 이 앱 것이 없으면 가져올 때 권한을 받은 그 파일
            if (uri == null) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, pdfRel()); uri = cr.insert(dlColl(), v); }
            if (uri == null) throw new Exception("저장 위치를 만들지 못했습니다");
            OutputStream o = cr.openOutputStream(uri, "wt"); if (o == null) throw new Exception("파일을 열지 못했습니다"); lastPdfUri = uri; return o;
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) throw new Exception("저장 권한이 없습니다");
        File d = dlBase(); //noinspection ResultOfMethodCallIgnored
        d.mkdirs(); lastPdfFile = new File(d, name); return new FileOutputStream(lastPdfFile);
    }
    /** (v2.7.33) PDF 만든 뒤 크기 확인: the file just written, read back - its size must be what was written. */
    private void pdfCheck(long want) throws Exception {
        long got = lastPdfFile != null ? lastPdfFile.length() : lastPdfUri != null ? sizeOf(lastPdfUri) : -1;
        if (got >= 0 && got != want) throw new Exception("만든 PDF 크기가 맞지 않습니다(" + got + "/" + want + ") · 다시 만들어 주세요");
    }
    private void pdfScanned(String name) { if (Build.VERSION.SDK_INT < 29) MediaScannerConnection.scanFile(this, new String[]{new File(dlBase(), name).getAbsolutePath()}, new String[]{"application/pdf"}, null); }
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
        String bn = bookName(title), name = bn + suffix + ".pdf"; OutputStream out = pdfOut(name);   // (v2.7.31 다운로드/반듯스캔/<책>.pdf, 덮어씀)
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
        pdfCheck(total);   // (v2.7.33)
        pdfScanned(name);
        return total;
    }

    // ------------------------------------------------------------ (v2.7.31) 옮기기 · 사진 접근 · 가져오기
    private String photoPermNow() {
        if (Build.VERSION.SDK_INT < 29) return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED ? "ok" : "none";
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.READ_MEDIA_IMAGES") == PackageManager.PERMISSION_GRANTED) return "ok";
            if (Build.VERSION.SDK_INT >= 34 && checkSelfPermission("android.permission.READ_MEDIA_VISUAL_USER_SELECTED") == PackageManager.PERMISSION_GRANTED) return "partial";
            return "none";
        }
        return checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED ? "ok" : "none";
    }
    /** The book folders: 사진/반듯스캔/<책>/ (and with legacy, not moved yet: 다운로드/반듯스캔/<책>/). */
    private java.util.Set<String> folderNames(boolean legacy) {
        java.util.Set<String> out = new java.util.LinkedHashSet<>();
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                String base = normRel(Environment.DIRECTORY_PICTURES + "/반듯스캔");
                try (Cursor c = getContentResolver().query(imColl(), new String[]{MediaStore.MediaColumns.RELATIVE_PATH}, MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?", new String[]{"%/%"}, null)) {
                    while (c != null && c.moveToNext()) { String r = normRel(c.getString(0)); if (!r.startsWith(base + "/")) continue; String rest = r.substring(base.length() + 1); if (rest.contains("/") || rest.isEmpty()) continue;
                        String orig = Folder.nfc(c.getString(0)).trim(); while (orig.endsWith("/")) orig = orig.substring(0, orig.length() - 1); out.add(orig.substring(orig.lastIndexOf('/') + 1)); }
                }
                if (legacy && !store2()) out.addAll(legacyNames());
            } else {
                File[] l = picBaseF().listFiles(); if (l != null) for (File x : l) if (x.isDirectory()) out.add(x.getName());
                if (legacy && !store2()) { File[] o = dlBase().listFiles(); if (o != null) for (File x : o) if (x.isDirectory()) out.add(x.getName()); }
            }
        } catch (Exception ignored) { }
        return out;
    }
    /** v2.7.30's book folders in 다운로드/반듯스캔. */
    private java.util.Set<String> legacyNames() {
        java.util.Set<String> out = new java.util.LinkedHashSet<>();
        if (Build.VERSION.SDK_INT < 29) { File[] o = dlBase().listFiles(); if (o != null) for (File x : o) if (x.isDirectory()) out.add(x.getName()); return out; }
        Folder F = folder();
        if (F != null) { Folder.Ent top = F.dirIf(""); if (top != null) for (Folder.Ent x : F.kids(top.id)) if (x.dir) out.add(x.name); return out; }
        String base = normRel(pdfRel());
        try (Cursor c = getContentResolver().query(dlColl(), new String[]{MediaStore.MediaColumns.RELATIVE_PATH}, MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?", new String[]{"%반듯스캔/%"}, null)) {
            while (c != null && c.moveToNext()) { String r = normRel(c.getString(0)); if (!r.startsWith(base + "/")) continue; String rest = r.substring(base.length() + 1); if (rest.contains("/") || rest.isEmpty()) continue;
                String orig = Folder.nfc(c.getString(0)).trim(); while (orig.endsWith("/")) orig = orig.substring(0, orig.length() - 1); out.add(orig.substring(orig.lastIndexOf('/') + 1)); }
        } catch (Exception ignored) { }
        return out;
    }
    /** {books, photos, kept, done(1)}: v2.7.30's book folders moved (see storeMigrate). */
    private int[] migrateAll() {
        int books = 0, photos = 0, kept = 0;
        if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) return new int[]{0, 0, 0, 0};
        for (String bn : legacyNames()) {
            boolean any = false;
            for (Pf p : legacyFilesOf(bn)) {
                String n = Folder.plain(p.n);
                try {
                    if (isPdfOf(n, bn)) { try (InputStream in = openPf(p); OutputStream out = pdfOut(n)) { copy(in, out, -1); } pdfScanned(n); }
                    else if (isJpeg(n)) {
                        byte[] b; try (InputStream in = openPf(p)) { b = readAll(in); }
                        if (Build.VERSION.SDK_INT >= 29) writeInBook(bn, n, "image/jpeg", b);
                        else { File d = picDirF(bn); //noinspection ResultOfMethodCallIgnored
                            d.mkdirs(); File y = new File(d, n); try (FileOutputStream out = new FileOutputStream(y)) { out.write(b); } MediaScannerConnection.scanFile(this, new String[]{y.getAbsolutePath()}, new String[]{"image/jpeg"}, null); }
                        photos++;
                    } else continue;
                    any = true;
                    if (!pfDelete(p)) kept++;
                } catch (Exception e) { kept++; }
            }
            if (any) books++;
            if (Build.VERSION.SDK_INT < 29) { //noinspection ResultOfMethodCallIgnored
                bookDirF(bn).delete(); }
            else { Folder F = folder(); if (F != null) { Folder.Ent d = F.dirIf(bn); if (d != null && F.kids(d.id).isEmpty()) F.fs.delete(d.id); } }
        }
        try {                                                     // (예전 책목록.json 사본: 이제 쓰지 않음)
            if (Build.VERSION.SDK_INT >= 29) { Folder F = folder(); if (F != null) { Folder.Ent top = F.dirIf(""); if (top != null) for (Folder.Ent x : F.kids(top.id)) if (!x.dir && Folder.plain(x.name).equals("책목록.json")) F.fs.delete(x.id); }
                for (Object[] f : filesIn(dlColl(), pdfRel())) if (f[1] != null && Folder.plain(Folder.nfc((String) f[1])).equals("책목록.json")) getContentResolver().delete((Uri) f[0], null, null); }
            else { //noinspection ResultOfMethodCallIgnored
                new File(dlBase(), "책목록.json").delete(); }
        } catch (Exception ignored) { }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putInt("store", 2).apply();
        return new int[]{books, photos, kept, 1};
    }
    /** The photos of 사진/반듯스캔/<name>/: [uri, name, mine]. */
    @android.annotation.TargetApi(29)
    private List<Object[]> ownedIn(String name) {
        List<Object[]> out = new ArrayList<>(); String want = normRel(picRel(name)), me = getPackageName();
        try (Cursor c = getContentResolver().query(imColl(), new String[]{MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.OWNER_PACKAGE_NAME},
                MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ? OR " + MediaStore.MediaColumns.RELATIVE_PATH + " LIKE ?",
                new String[]{"%" + lastDir(picRel(name)) + "%", "%" + java.text.Normalizer.normalize(lastDir(picRel(name)), java.text.Normalizer.Form.NFD) + "%"}, null)) {
            while (c != null && c.moveToNext()) if (want.equals(normRel(c.getString(2))) && isJpeg(c.getString(1)))
                out.add(new Object[]{ContentUris.withAppendedId(imColl(), c.getLong(0)), Folder.nfc(c.getString(1)), me.equals(c.getString(3))});
        } catch (Exception ignored) { }
        return out;
    }
    private volatile String adoptName = null;
    private volatile List<Object[]> adoptOld = null, adoptTmp = null;   // [uri, name]
    private void adoptReport(String name, boolean ok, int n, int kept) { toJs("window.onAdopt && window.onAdopt(" + JSONObject.quote(name) + ",{\"ok\":" + ok + ",\"n\":" + n + ",\"kept\":" + kept + "})"); }
    private void adoptStart(String name) {
        if (Build.VERSION.SDK_INT < 29) { adoptReport(name, true, 0, 0); return; }   // (안드로이드 9 이하: 파일 경로 - 모두 이 앱이 씀)
        if (Build.VERSION.SDK_INT == 29) {   // (v2.7.33 안드로이드 10: 지우기 허락 창이 없음 - 이 앱 사본만 만들고 예전 것은 남김, 화면이 직접 지우라고 알림)
            ContentResolver cr = getContentResolver(); java.util.Set<String> mine = new java.util.HashSet<>(); List<Object[]> all = ownedIn(name); int n = 0, kept = 0;
            for (Object[] x : all) if ((Boolean) x[2]) mine.add(Folder.plain((String) x[1]));
            for (Object[] x : all) {
                if ((Boolean) x[2]) continue; kept++; String nm = (String) x[1]; if (mine.contains(Folder.plain(nm))) continue;
                try { byte[] b; try (InputStream in = cr.openInputStream((Uri) x[0])) { b = in == null ? null : readAll(in); } if (b == null) continue;
                    ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, nm); v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, picRel(name));
                    Uri u = cr.insert(imColl(), v); if (u == null) continue; try (OutputStream out = cr.openOutputStream(u)) { if (out != null) out.write(b); } n++; mine.add(Folder.plain(nm));
                } catch (Exception ignored) { }
            }
            toJs("window.onAdopt && window.onAdopt(" + JSONObject.quote(name) + ",{\"ok\":true,\"n\":" + n + ",\"kept\":" + kept + ",\"a10\":true})");
            return;
        }
        List<Object[]> old = new ArrayList<>(), tmp = new ArrayList<>(); adoptCollect(name, old, tmp);
        if (old.isEmpty()) { adoptReport(name, true, 0, 0); return; }
        List<Uri> us = new ArrayList<>(); for (Object[] x : old) us.add((Uri) x[0]);
        adoptName = name; adoptOld = old; adoptTmp = tmp; adoptAll = null;
        try {
            final android.app.PendingIntent pi = MediaStore.createDeleteRequest(getContentResolver(), us);
            runOnUiThread(() -> { try { startIntentSenderForResult(pi.getIntentSender(), REQ_ADOPT, null, 0, 0, 0); } catch (Exception e) { adoptDone(false); } });
        } catch (Exception e) { adoptDone(false); }
    }
    /** One book folder: photos from before the app was installed again copied under a passing name (tmp [uri, name, book]); the old ones listed (old [uri, name, ?, book]). */
    private void adoptCollect(String name, List<Object[]> old, List<Object[]> tmp) {
        ContentResolver cr = getContentResolver();
        java.util.Set<String> mine = new java.util.HashSet<>();
        List<Object[]> all = ownedIn(name);
        for (Object[] x : all) if ((Boolean) x[2]) mine.add(Folder.plain((String) x[1]));
        for (Object[] x : all) {
            if ((Boolean) x[2]) continue;
            String n = (String) x[1]; if (mine.contains(Folder.plain(n))) { old.add(new Object[]{x[0], x[1], x[2], name}); continue; }   // (이미 이 앱 사본이 있는 쪽: 옛것만 지움)
            try {
                byte[] b; try (InputStream in = cr.openInputStream((Uri) x[0])) { b = in == null ? null : readAll(in); } if (b == null) continue;
                ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, "~" + n); v.put(MediaStore.MediaColumns.MIME_TYPE, "image/jpeg");
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, picRel(name)); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri u = cr.insert(imColl(), v); if (u == null) continue;
                try (OutputStream out = cr.openOutputStream(u)) { if (out != null) out.write(b); }
                v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, v, null, null);
                tmp.add(new Object[]{u, n, name}); old.add(new Object[]{x[0], x[1], x[2], name});
            } catch (Exception ignored) { }
        }
    }
    /** (v2.8.24 사용자: 예전 책을 가져올 때 책마다 지우기 허락 창이 떠서 계속 묻는 것 같음) 여러 책을 한 번에 - 허락 창은 한 번. 책마다 window.onAdopt, 끝에 window.onAdoptAll({ok, n, kept}). */
    private volatile List<String> adoptAll = null;
    private void adoptStartAll(List<String> names) {
        if (Build.VERSION.SDK_INT < 30) { for (String n : names) adoptStart(n); toJs("window.onAdoptAll && window.onAdoptAll({\"ok\":true,\"n\":0,\"kept\":0})"); return; }   // (안드로이드 10 이하: 허락 창 없음 - 책마다 그대로)
        List<Object[]> old = new ArrayList<>(), tmp = new ArrayList<>();
        for (String n : names) adoptCollect(n, old, tmp);
        if (old.isEmpty()) { for (String n : names) adoptReport(n, true, 0, 0); toJs("window.onAdoptAll && window.onAdoptAll({\"ok\":true,\"n\":0,\"kept\":0})"); return; }
        List<Uri> us = new ArrayList<>(); for (Object[] x : old) us.add((Uri) x[0]);
        adoptName = "\u0000all"; adoptOld = old; adoptTmp = tmp; adoptAll = names;
        try {
            final android.app.PendingIntent pi = MediaStore.createDeleteRequest(getContentResolver(), us);
            runOnUiThread(() -> { try { startIntentSenderForResult(pi.getIntentSender(), REQ_ADOPT, null, 0, 0, 0); } catch (Exception e) { adoptDone(false); } });
        } catch (Exception e) { adoptDone(false); }
    }
    /** After the system screen: allowed - the copies take the names; not - the copies removed, the old photos stay. */
    private void adoptDone(final boolean ok) {
        final String name = adoptName; final List<Object[]> old = adoptOld, tmp = adoptTmp; final List<String> names = adoptAll; adoptName = null; adoptOld = null; adoptTmp = null; adoptAll = null;
        if (name == null) return;
        new Thread(() -> {
            ContentResolver cr = getContentResolver(); int n = 0;
            for (Object[] t : tmp) {
                try {
                    if (ok) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, (String) t[1]); if (cr.update((Uri) t[0], v, null, null) > 0) n++; }
                    else cr.delete((Uri) t[0], null, null);
                } catch (Exception ignored) { }
            }
            if (names == null) { adoptReport(name, ok, n, ok ? 0 : old.size()); return; }
            for (String b : names) { int k = 0, m = 0; for (Object[] x : old) if (b.equals(x[3])) k++; if (ok) for (Object[] t : tmp) if (b.equals(t[2])) m++; adoptReport(b, ok, ok ? m : 0, ok ? 0 : k); }
            toJs("window.onAdoptAll && window.onAdoptAll({\"ok\":" + ok + ",\"n\":" + n + ",\"kept\":" + (ok ? 0 : old.size()) + "})");
        }).start();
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
    /** (v2.7.31) bytes written as one of the book's photos (사진/반듯스캔/<책>/name; the book's photo of that name written
     *  over - if it is not this app's to write (made before the app was installed again), a new one beside it, which
     *  then counts as that page). */
    @android.annotation.TargetApi(29)
    private Uri writeInBook(String title, String name, String mime, byte[] bytes) throws Exception {
        ContentResolver cr = getContentResolver(); String rel = picRel(title), n = Folder.nfc(name);
        Uri done = null; List<Uri> others = new ArrayList<>();
        for (Pf p : mediaFiles(imColl(), rel)) if (n.equals(Folder.plain(p.n)) && p.u != null) {
            if (done == null) try (OutputStream out = cr.openOutputStream(p.u, "wt")) { if (out != null) { out.write(bytes); done = p.u; continue; } } catch (Exception ignored) { }   // (남의 사진: 새로)
            others.add(p.u);
        }
        if (done != null) { staleAdd(others, done, name, title); return done; }
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, rel); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = cr.insert(imColl(), v);
        if (u == null) throw new Exception("저장 위치를 만들지 못했습니다");
        try (OutputStream out = cr.openOutputStream(u)) { if (out == null) throw new Exception("파일을 열지 못했습니다"); out.write(bytes); }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); cr.update(u, v, null, null);
        staleAdd(others, u, name, title);
        return u;
    }
    // (v2.7.33) 남의 사진(앱을 다시 깔기 전 것)을 고쳐 쓰면 새 사진이 옆에 생기고('이름 (1).jpg') 그것이 그 쪽: 예전 것은 여기 모아 두었다가
    // 저장이 끝난 뒤 한 번에 지우기 허락 창(staleClean) - 허락하면 지우고 새 사진이 원래 이름을 가짐
    // (v2.8.24 사용자: 고칠 때 묻는 건 그 폴더를 한 번에 - 다른 쪽을 고칠 때 또 묻지 않게) 그 책의 나머지 예전 사진도 같은 창에서: 사본을 만들어
    // 두고(adoptCollect) 허락하면 사본이 원래 이름을 가짐 - 그 책은 모두 이 앱 것이 되어 다시 묻지 않음
    private final List<Object[]> stale = java.util.Collections.synchronizedList(new ArrayList<>());   // {old uri, new uri, name, book}
    private List<Object[]> staleNow = null, staleTmp = null;
    private void staleAdd(List<Uri> others, Uri now, String name, String book) {
        if (Build.VERSION.SDK_INT < 30) return;
        for (Uri o : others) if (!o.equals(now)) stale.add(new Object[]{o, now, name, book});
    }
    private void staleDone(final boolean ok) {
        final List<Object[]> s0 = staleNow, t0 = staleTmp; staleNow = null; staleTmp = null; if (s0 == null) return;
        new Thread(() -> {
            int n = 0; ContentResolver cr = getContentResolver();
            if (ok) for (Object[] x : s0) try { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, (String) x[2]); cr.update((Uri) x[1], v, null, null); n++; } catch (Exception ignored) { }
            if (t0 != null) for (Object[] x : t0) try {
                if (ok) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, (String) x[1]); if (cr.update((Uri) x[0], v, null, null) > 0) n++; }
                else cr.delete((Uri) x[0], null, null);
            } catch (Exception ignored) { }
            toJs("window.onStale && window.onStale({\"ok\":" + ok + ",\"n\":" + (ok ? n : s0.size()) + "})");
        }).start();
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
    // ===== 네이티브 엔진 (시험, v2.8.42): 한 장 펴기를 C++(libbdscan.so, arm64)로. 라이브러리가 없거나 실패하면 페이지가 웹 엔진으로 처리 =====
    private static boolean NAT_OK = false;
    static { try { System.loadLibrary("bdscan"); NAT_OK = true; } catch (Throwable e) { NAT_OK = false; } }
    /** 사진 파일(in) + 모서리(q: 작업본 sw x sh 화소, 돌림 rot) → outDir 에 tru.bin · ng.bin(또는 bw8.bin) · info.json. "ok" 또는 웹 엔진으로 넘길 까닭. */
    private static native String natScanFile(String in, String outDir, double[] q, double sw, double sh, int rot, double longSide, int flags, double f35);
    /** (v2.9.0) 문서 모서리 찾기: 작업본(sw x sh, 돌림 rot) 화소로 "ok x0 y0 .. x3 y3 uncertain found ms" 또는 까닭. 푼 사진은 펴기 때 다시 씀 → natForget 로 지움. */
    private static native String natCornersFile(String in, double sw, double sh, int rot);
    private static native void natForget(String in);
    private static native String natOpFile(String op, String in, String outDir, double[] a, int rot);   // (v2.9.1) "kind" · "crop" · "near"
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
    private final ExecutorService natExec = Executors.newFixedThreadPool(2);
    private File natDir(String id) { return new File(new File(getCacheDir(), "nat"), id == null ? "x" : id.replaceAll("[^A-Za-z0-9]", "")); }
    private static void natWipe(File d) { File[] fs = d.listFiles(); if (fs != null) for (File f : fs) { //noinspection ResultOfMethodCallIgnored
            f.delete(); } //noinspection ResultOfMethodCallIgnored
        d.delete(); }
    private WebResourceResponse natResponse(String path) {
        try {
            String[] a = path.split("/", 2); if (a.length < 2 || !a[1].matches("[a-z0-9]+\\.(bin|json)")) return null;
            File f = new File(natDir(a[0]), a[1]); if (!f.isFile()) return null;
            return new WebResourceResponse(a[1].endsWith(".json") ? "application/json" : "application/octet-stream", null, new FileInputStream(f));
        } catch (Exception e) { return null; }
    }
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
        /** (시험) 앱 엔진: 있나 · 사진 파일 받기(base64 조각, first 면 새로) · 펴기(끝나면 window.natDone(id, "ok" 또는 까닭)) · 임시 파일 지우기 */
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
        /** (v2.9.0) 방금 고른 사진을 앱이 직접 읽어 둠(이름·크기로 찾음). 못 찾으면 false → 페이지가 natPut 으로 보냄 */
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
        /** (v2.9.1) 같은 사진(앱이 한 번 푼 것)으로 종류 살피기 · 모델에 줄 조각(crop.bin) · 모델 뒤 다듬기 - 끝나면 window.natDone(rid, 결과) */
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
        @JavascriptInterface
        public void natScan(final String id, final String job) {
            natExec.execute(() -> {
                String st;
                try {
                    JSONObject j = new JSONObject(job); JSONArray qa = j.getJSONArray("q"); double[] q = new double[8]; for (int i = 0; i < 8; i++) q[i] = qa.getDouble(i);
                    File d = natDir(id);
                    st = !NAT_OK ? "nolib" : natScanFile(new File(d, "in.jpg").getPath(), d.getPath(), q, j.getDouble("sw"), j.getDouble("sh"), j.optInt("rot", 0), j.getDouble("long"),
                            (j.optBoolean("noOrient") ? 1 : 0) | (j.optBoolean("picTone") ? 2 : 0) | (j.optInt("xf", 0) & 152) | (j.optBoolean("flat") ? 64 : 0) | (j.optBoolean("fin") ? 4 : 0), j.optDouble("f35", 0));
                } catch (Throwable e) { st = "java " + e.getClass().getSimpleName(); }
                final String js = "window.natDone&&window.natDone(" + JSONObject.quote(id) + "," + JSONObject.quote(st == null ? "null" : st) + ")";
                runOnUiThread(() -> web.evaluateJavascript(js, null));
            });
        }
        @JavascriptInterface
        public void natDrop(String id) { try { File d = natDir(id); if (NAT_OK) natForget(new File(d, "in.jpg").getPath()); natWipe(d); } catch (Throwable e) { /* 다음에 지움 */ } }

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
        /** (12-17) 카메라 렌즈 목록: 번호(웹의 "camera2 N"과 같음)·방향·초점거리·센서 크기 → 35mm 환산 초점거리(eq). 웹 카메라가 1배 렌즈를 고르는 데 씀 */
        @JavascriptInterface
        public String camList() {
            try {
                android.hardware.camera2.CameraManager cm = (android.hardware.camera2.CameraManager) getSystemService(CAMERA_SERVICE);
                org.json.JSONArray a = new org.json.JSONArray();
                for (String id : cm.getCameraIdList()) {
                    android.hardware.camera2.CameraCharacteristics ch = cm.getCameraCharacteristics(id);
                    org.json.JSONObject o = new org.json.JSONObject(); o.put("id", id);
                    Integer fc = ch.get(android.hardware.camera2.CameraCharacteristics.LENS_FACING);
                    o.put("facing", fc == null ? "?" : fc == android.hardware.camera2.CameraCharacteristics.LENS_FACING_BACK ? "back" : fc == android.hardware.camera2.CameraCharacteristics.LENS_FACING_FRONT ? "front" : "ext");
                    float[] fl = ch.get(android.hardware.camera2.CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
                    android.util.SizeF ss = ch.get(android.hardware.camera2.CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
                    if (fl != null && fl.length > 0 && ss != null) { double d = Math.hypot(ss.getWidth(), ss.getHeight()); o.put("f", fl[0]); if (d > 0) o.put("eq", Math.round(fl[0] * 43.27 / d * 10) / 10.0); }
                    if (Build.VERSION.SDK_INT >= 30) { android.util.Range<Float> zr = ch.get(android.hardware.camera2.CameraCharacteristics.CONTROL_ZOOM_RATIO_RANGE); if (zr != null) { o.put("zmin", zr.getLower()); o.put("zmax", zr.getUpper()); } }
                    a.put(o);
                }
                return a.toString();
            } catch (Exception e) { return "[]"; }
        }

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
        /** (v2.8.4) 화면 끝까지 그릴 때 상태 표시줄·내비게이션 바 높이 "위,아래"(CSS px) */
        @JavascriptInterface
        public String getInsets() { return insTop + "," + insBot; }

        /** (v2.8.4) 내비게이션 바 아이콘: true = 밝은 바탕(짙은 아이콘), false = 짙은 바탕(흰 아이콘) */
        @JavascriptInterface
        public void setNavLight(final boolean light) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 30) return;
                WindowInsetsController c = getWindow().getInsetsController();
                if (c != null) c.setSystemBarsAppearance(light ? WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS : 0, WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            });
        }

        /** (v2.8.21) 상태 표시줄 아이콘: true = 밝은 제목 줄(짙은 아이콘), false = 짙은 제목 줄(흰 아이콘) - 재질 테마는 제목 줄이 그 재질 판 */
        @JavascriptInterface
        public void setStatusLight(final boolean light) {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 30) {
                        WindowInsetsController c = getWindow().getInsetsController();
                        if (c != null) c.setSystemBarsAppearance(light ? WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS : 0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
                    } else if (Build.VERSION.SDK_INT >= 23) {
                        getWindow().getDecorView().setSystemUiVisibility(light ? android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : 0);
                    }
                } catch (Exception e) {}
            });
        }

        /** (v2.8.2) 테마: 제목 줄 색 "#rrggbb"을 폰 상태 표시줄 자리에도 */
        @JavascriptInterface
        public void setBar(final String hex) {
            runOnUiThread(() -> {
                try { int c = android.graphics.Color.parseColor(hex); statusSpace.setBackgroundColor(c); if (Build.VERSION.SDK_INT < 30) getWindow().setStatusBarColor(c); } catch (Exception e) {}
            });
        }

        /** (12-18 22:29) 기본·유리·직물 단추 소리 = 폰의 시스템 클릭 소리. v = 앱 소리 크기 0~1 */
        @JavascriptInterface
        public void clickSound(final float v) {
            try {
                android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                if (am != null) am.playSoundEffect(android.media.AudioManager.FX_KEY_CLICK, Math.max(0f, Math.min(1f, v)));
            } catch (Exception e) {}
        }

        /** (v2.8.0) 폰 소리 상태: "normal" | "vibrate" | "silent" - 무음·진동이면 앱 안 카메라가 찰칵 소리를 내지 않음 */
        @JavascriptInterface
        public String ringer() {
            try {
                android.media.AudioManager am = (android.media.AudioManager) getSystemService(AUDIO_SERVICE);
                int m = am == null ? android.media.AudioManager.RINGER_MODE_NORMAL : am.getRingerMode();
                return m == android.media.AudioManager.RINGER_MODE_SILENT ? "silent" : m == android.media.AudioManager.RINGER_MODE_VIBRATE ? "vibrate" : "normal";
            } catch (Exception e) { return "normal"; }
        }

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

        /** (v2.7.31) The book folders in 사진/반듯스캔 (and, not moved yet, 다운로드/반듯스캔): a book whose record is missing
         *  is put back from its photos. Photos made before the app was installed again: with the photo access allowed. */
        @JavascriptInterface
        public String bookFolders() {
            JSONArray a = new JSONArray();
            for (String n : folderNames(true)) a.put(n);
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

        /** 책 전체 지우기: the book's photos and PDFs (and its own copy in the app) removed from the phone. Files this app
         *  cannot remove (made before it was installed again) are left: counted in kept. {"pdf":n,"photos":n,"kept":n} */
        @JavascriptInterface
        public String bookDelete(String title) {
            int pdf = 0, photos = 0, kept = 0;
            try {
                File f = bookFile(title);
                if (f.exists() && f.delete()) pdf++;
                for (Pf p : bookFilesOf(title)) { boolean isPdf = p.n.toLowerCase().endsWith(".pdf"); if (pfDelete(p)) { if (isPdf) pdf++; else photos++; } else kept++; }
                if (Build.VERSION.SDK_INT < 29) { //noinspection ResultOfMethodCallIgnored
                    picDirF(title).delete(); }
                return "{\"pdf\":" + pdf + ",\"photos\":" + photos + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 책 이름 바꾸기: the book's photos moved to 사진/반듯스캔/<new>/ with "<old>_" at the start of their names made
         *  "<new>_", its PDFs renamed "<new>.pdf". {"ok":true,"photos":moved,"kept":left} - files this app cannot change
         *  (made before it was installed again) are left - or "exists" / "err:<message>". */
        @JavascriptInterface
        public String bookRename(String oldTitle, String newTitle) {
            try {
                String on = bookName(oldTitle), nn = bookName(newTitle);
                if (on.equals(nn)) return "{\"ok\":true,\"photos\":0,\"kept\":0}";
                File of = bookFile(oldTitle), nf = bookFile(newTitle);
                if (nf.exists()) return "exists";
                if (of.exists() && !of.renameTo(nf)) return "err:책 파일 이름을 바꾸지 못했습니다";
                int moved = 0, kept = 0; java.util.List<String> paths = new java.util.ArrayList<>();
                for (Pf p : bookFilesOf(oldTitle)) {
                    String dn = p.n, to = dn.equals(on + ".pdf") ? nn + ".pdf" : dn.equals(on + "_A4.pdf") ? nn + "_A4.pdf" : dn.startsWith(on + "_") ? nn + "_" + dn.substring(on.length() + 1) : dn;
                    boolean isPdf = dn.toLowerCase().endsWith(".pdf");
                    try {
                        if (p.f != null) {
                            File dir = isPdf ? dlBase() : picDirF(newTitle); //noinspection ResultOfMethodCallIgnored
                            dir.mkdirs(); File y = new File(dir, to);
                            if (p.f.renameTo(y)) { if (!isPdf) moved++; paths.add(y.getAbsolutePath()); paths.add(p.f.getAbsolutePath()); } else kept++;
                        } else if (p.u != null && !EXT_DOCS.equals(p.u.getAuthority())) {
                            ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, to);
                            if (!isPdf) v.put(MediaStore.MediaColumns.RELATIVE_PATH, picRel(newTitle));
                            if (getContentResolver().update(p.u, v, null, null) > 0) { if (!isPdf) moved++; } else kept++;
                        } else kept++;
                    } catch (Exception e) { kept++; }
                }
                if (Build.VERSION.SDK_INT < 29) { //noinspection ResultOfMethodCallIgnored
                    picDirF(oldTitle).delete(); if (!paths.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, paths.toArray(new String[0]), null, null); }
                return "{\"ok\":true,\"photos\":" + moved + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 목차 [+ 넣기]: the next gallery opens in the book's folder (asked just before the page opens it). */
        @JavascriptInterface
        public void pickFrom(String title) { pickDir = bookName(title); pickDirAt = System.currentTimeMillis(); }

        /** One photo of the book renamed (a body page moved into 목차). "ok", "none" (not there), "kept" (not this app's
         *  to change: made before it was installed again) or "err:<message>". */
        @JavascriptInterface
        public String photoRename(String title, String oldName, String newName) {
            try {
                Pf p = bookFileNamed(title, oldName); if (p == null) return "none";
                Pf there = bookFileNamed(title, newName); if (there != null && !newName.equals(oldName)) pfDelete(there);   // (one file of a name)
                if (p.f != null) { File b = new File(p.f.getParentFile(), newName); if (!p.f.renameTo(b)) return "kept";
                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{p.f.getAbsolutePath(), b.getAbsolutePath()}, null, null); return "ok"; }
                if (p.u == null || EXT_DOCS.equals(p.u.getAuthority())) return "kept";
                ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, newName);
                try { return getContentResolver().update(p.u, v, null, null) > 0 ? "ok" : "kept"; } catch (Exception e) { return "kept"; }
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** (v2.7.20) 책 넘겨보기 [이 쪽 지우기]: one photo of the book removed. "ok", "none" (not there), "kept" (not this
         *  app's to remove: made before it was installed again) or "err:<message>". */
        @JavascriptInterface
        public String photoDelete(String title, String name) {
            try {
                if (name == null || name.contains("/") || !name.startsWith(bookName(title) + "_")) return "err:이 책의 사진이 아닙니다";
                Pf p = bookFileNamed(title, name); if (p == null) return "none";
                return pfDelete(p) ? "ok" : "kept";
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** 앞표지는 한 장: the book's photos whose names start with prefix, other than keep, removed (a cover put in again
         *  replaces the one before). Returns how many were removed. */
        @JavascriptInterface
        public int photoClean(String title, String prefix, String keep) {
            int n = 0; String pf = Folder.nfc(prefix), kp = Folder.nfc(keep);
            try { for (Pf p : bookFilesOf(title)) if (isJpeg(p.n) && p.n.startsWith(pf) && !p.n.equals(kp) && pfDelete(p)) n++; } catch (Exception ignored) { }
            return n;
        }

        /** 같은 쪽 견주기: a photo of the book's folder made small (long side max px) as a JPEG (base64), "" if none. */
        @JavascriptInterface
        public String photoThumb(String title, String name, int max) {
            try {
                byte[] b = null; Pf p = bookFileNamed(title, name);
                if (p != null) try (InputStream in = openPf(p)) { b = readAll(in); }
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
                return "ok";   // (v2.7.31 다운로드 사본은 쓰지 않음 - 책 목록은 앱 안에만, 넘기는 것은 PDF와 설정 백업)
            } catch (Exception e) { return "err:" + e.getMessage(); }
        }

        /** Both copies of 책목록.json: {"app": text|null, "dl": text|null}. */
        @JavascriptInterface
        public String catalogLoad() {
            try {
                JSONObject o = new JSONObject(); String app = null;
                File f = new File(new File(getFilesDir(), "books"), "책목록.json");
                if (f.exists()) try (InputStream in = new FileInputStream(f)) { app = new String(readAll(in), "UTF-8"); }
                String dl = null;   // (v2.7.31 다운로드 사본은 읽지 않음)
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
                if (Build.VERSION.SDK_INT >= 29) { writeInBook(folder, name, "image/jpeg", bytes); return "ok:" + picRel(folder); }
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
                    return "perm";
                }
                File dir = picDirF(folder);
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
                return "ok:" + picRel(folder);
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** (v2.7.31) v2.7.30까지의 책 폴더(다운로드/반듯스캔/<책>/)를 새 자리로 한 번 옮김 (사진 → 사진/반듯스캔/<책>/, PDF →
         *  다운로드/반듯스캔/<책>.pdf, 옛 책목록.json 사본 지움), off the page's thread: the page hears
         *  window.onStoreMoved({books, photos, kept, done}). Done once (kept: files this app could not remove - copied,
         *  the old ones left where they were). */
        @JavascriptInterface
        public void storeMigrate() {
            if (store2()) { toJs("window.onStoreMoved && window.onStoreMoved({\"books\":0,\"photos\":0,\"kept\":0,\"done\":true})"); return; }
            new Thread(() -> {
                int[] r = migrateAll();
                toJs("window.onStoreMoved && window.onStoreMoved({\"books\":" + r[0] + ",\"photos\":" + r[1] + ",\"kept\":" + r[2] + ",\"done\":" + (r[3] == 1) + "})");
            }).start();
        }

        /** 사진 접근: "ok" (all photos), "partial" (Android 14+: only photos chosen) or "none". */
        @JavascriptInterface
        public String photoPerm() { return photoPermNow(); }
        /** 사진 접근 허용을 묻는 창; the page hears window.onPhotoPerm(state). */
        @JavascriptInterface
        public void photoPermAsk() {
            String[] p = Build.VERSION.SDK_INT >= 34 ? new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"}
                    : Build.VERSION.SDK_INT >= 33 ? new String[]{"android.permission.READ_MEDIA_IMAGES"}
                    : Build.VERSION.SDK_INT >= 29 ? new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}
                    : new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE};
            photoPermAsked = p[0];
            runOnUiThread(() -> requestPermissions(p, REQ_PHOTOS));
        }
        /** 이 앱의 설정 화면 (사진 접근을 '모두 허용'으로 바꿀 때). */
        @JavascriptInterface
        public void appSettings() {
            runOnUiThread(() -> { try { startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { } });
        }
        /** [⤓ 가져오기] [사진 폴더]: the book folders found, with how many photos and how many of them are not this app's
         *  (made before it was installed again): [{"n": name, "c": count, "o": others}]. */
        @JavascriptInterface
        public String foundBooks() {
            JSONArray a = new JSONArray();
            try {
                for (String n : folderNames(true)) {
                    int c = 0, o = 0;
                    if (Build.VERSION.SDK_INT >= 29) { for (Object[] x : ownedIn(n)) { c++; if (!(Boolean) x[2]) o++; } }
                    else { File[] l = picDirF(n).listFiles(); if (l != null) for (File x : l) if (isJpeg(x.getName())) c++; }
                    if (c > 0) a.put(new JSONObject().put("n", n).put("c", c).put("o", o));
                }
            } catch (Exception ignored) { }
            return a.toString();
        }
        /** A book's photos made before the app was installed again made this app's own (Android 11+): each copied under a
         *  passing name, the old ones removed after the person allows it (one system screen), the copies given their names.
         *  The page hears window.onAdopt(name, {ok, n, kept}). */
        @JavascriptInterface
        public void bookAdopt(final String name) { new Thread(() -> adoptStart(name)).start(); }
        /** (v2.8.24) 여러 책 폴더를 한 번에 이 앱 것으로 - 지우기 허락 창은 한 번 (names = JSON 배열). */
        @JavascriptInterface
        public void bookAdoptAll(final String namesJson) { new Thread(() -> { List<String> ns = new ArrayList<>(); try { org.json.JSONArray a = new org.json.JSONArray(namesJson); for (int i = 0; i < a.length(); i++) ns.add(a.getString(i)); } catch (Exception ignored) { } adoptStartAll(ns); }).start(); }

        /** (v2.7.33) 고쳐 쓴 남의 사진의 예전 것: 몇 장 / 지우기 허락 창 한 번 (window.onStale({ok, n})). */
        @JavascriptInterface
        public int staleCount() { return stale.size(); }
        @JavascriptInterface
        public void staleClean() {
            if (Build.VERSION.SDK_INT < 30 || stale.isEmpty() || staleNow != null) { toJs("window.onStale && window.onStale({\"ok\":true,\"n\":0})"); return; }
            List<Object[]> s0; synchronized (stale) { s0 = new ArrayList<>(stale); stale.clear(); }
            staleNow = s0;
            new Thread(() -> { try {
                java.util.LinkedHashSet<Uri> us = new java.util.LinkedHashSet<>(); for (Object[] x : s0) us.add((Uri) x[0]);
                java.util.LinkedHashSet<String> books = new java.util.LinkedHashSet<>(); for (Object[] x : s0) if (x.length > 3 && x[3] != null) books.add((String) x[3]);
                List<Object[]> old = new ArrayList<>(), tmp = new ArrayList<>(); for (String b : books) adoptCollect(b, old, tmp);
                for (Object[] x : old) us.add((Uri) x[0]); staleTmp = tmp;
                final android.app.PendingIntent pi = MediaStore.createDeleteRequest(getContentResolver(), new ArrayList<>(us));
                runOnUiThread(() -> { try { startIntentSenderForResult(pi.getIntentSender(), REQ_STALE, null, 0, 0, 0); } catch (Exception e) { staleDone(false); } });
            } catch (Exception e) { staleDone(false); } }).start();
        }
        /** (v2.7.33) 다운로드/반듯스캔에 남은 폴더 수 (v2.7.30까지의 책 폴더 - 다시 깔기 전 것이면 이 앱이 지울 수 없음). 빈 것은 지우고 셈. */
        @JavascriptInterface
        public int oldLeft() {
            int n = 0; File[] l = dlBase().listFiles();
            if (l != null) for (File d : l) if (d.isDirectory()) { File[] k = d.listFiles(); if ((k == null || k.length == 0) && d.delete()) continue; n++; }
            return n;
        }

        /** (v2.7.33) 가져온 PDF를 이 앱 파일로 - see pdfAdoptRun. target: the book's PDF name ("<책>.pdf" / "<책>_A4.pdf"). */
        @JavascriptInterface
        public void pdfAdopt(final String target, final String fromName) {
            final String t = target == null ? "" : target.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", " ").trim();
            if (!t.toLowerCase().endsWith(".pdf")) { pdfAdoptReport(String.valueOf(target), "err", 0); return; }
            new Thread(() -> pdfAdoptRun(t, fromName)).start();
        }

        /** 다른 앱이 만든 PDF 가져오기: its bytes (base64, in parts) gathered, then written as 다운로드/반듯스캔/<name>.pdf.
         *  "ok:<size>" or "err:<message>". */
        @JavascriptInterface
        public String extPdfPart(String title, String base64, boolean append) {
            try { File d = new File(getCacheDir(), "extpdf"); //noinspection ResultOfMethodCallIgnored
                d.mkdirs(); try (FileOutputStream out = new FileOutputStream(new File(d, "in.pdf"), append)) { out.write(Base64.decode(base64, Base64.DEFAULT)); }
                return "ok"; } catch (Exception e) { return "err:" + e.getMessage(); }
        }
        @JavascriptInterface
        public String extPdfDone(String title) {
            File f = new File(new File(getCacheDir(), "extpdf"), "in.pdf");
            try { String name = bookName(title) + ".pdf"; long n;
                try (InputStream in = new FileInputStream(f); OutputStream out = pdfOut(name)) { copy(in, out, -1); n = f.length(); }
                pdfCheck(n); pdfScanned(name); return "ok:" + n;
            } catch (Exception e) { return "err:" + e.getMessage(); } finally { //noinspection ResultOfMethodCallIgnored
                f.delete(); }
        }
        /** 설정 백업 [저장]: text written as 다운로드/반듯스캔/<name> (the same name: written over). "ok:<where>" or "err:<message>". */
        @JavascriptInterface
        public String dlSave(String name, String text) {
            try {
                byte[] b = text.getBytes("UTF-8"); String nm = name.replaceAll("[\\\\/:*?\"<>|]", " ").trim();
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver(); Uri uri = oneOf(pdfRel(), nm);
                    if (uri == null) { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, nm); v.put(MediaStore.MediaColumns.MIME_TYPE, "application/json"); v.put(MediaStore.MediaColumns.RELATIVE_PATH, pdfRel()); uri = cr.insert(dlColl(), v); }
                    if (uri == null) return "err:저장 위치를 만들지 못했습니다";
                    try (OutputStream out = cr.openOutputStream(uri, "wt")) { if (out == null) return "err:파일을 열지 못했습니다"; out.write(b); }
                } else {
                    if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) { runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE)); return "perm"; }
                    File d = dlBase(); //noinspection ResultOfMethodCallIgnored
                    d.mkdirs(); File f = new File(d, nm); try (FileOutputStream out = new FileOutputStream(f)) { out.write(b); }
                    MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, null, null);
                }
                return "ok:" + pdfRel() + nm;
            } catch (Exception e) { return "err:" + e.getMessage(); }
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
