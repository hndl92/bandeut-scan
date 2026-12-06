package io.github.hndl92.bandeutscan;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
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
    private Uri cameraUri;
    private ArrayList<Uri> pendingShared;
    private boolean pageReady = false;
    private String pickDir = null;          // 목차: the next gallery opens in this book's photo folder (set by the page just before)
    private long pickDirAt = 0;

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
                return loader.shouldInterceptRequest(request.getUrl());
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
                if (pendingPick != null) pendingPick.onReceiveValue(null);
                pendingPick = callback;
                boolean multi = params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                String dir = pickDir != null && System.currentTimeMillis() - pickDirAt < 5000 ? pickDir : null; pickDir = null;
                if (params != null && params.isCaptureEnabled()) openCamera();
                else if (dir == null || !openDocsIn(dir, multi)) openPicker(multi);
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.loadUrl(HOME);
        handleIntent(getIntent());
        if (Build.VERSION.SDK_INT >= 33) {
            // Android 13+ (and required on 16+ for apps targeting 36): back gestures arrive here
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::stepBack);
        }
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
                navSpace.getLayoutParams().height = b.bottom;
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
                "com.android.externalstorage.documents", "primary:" + Environment.DIRECTORY_PICTURES + "/반듯스캔/" + sub));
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

    // ------------------------------------------------------------ 이전 책 되살리기
    /** The folder the person chose (Download/반듯스캔, from an earlier install): its PDFs copied into the app's
     *  books/ (one of the same name and size already there: left), and its 책목록.json read. The page hears
     *  window.onRestore({ok, pdfs: [{n, s, copied}], cat: text|null}) or {ok: false, why}. */
    private void restoreFromTree(final Uri tree) {
        if (tree == null) { toJs("window.onRestore && window.onRestore({\"ok\":false,\"why\":\"cancel\"})"); return; }
        new Thread(() -> {
            JSONObject res = new JSONObject();
            try {
                try { getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION); } catch (Exception ignored) { }
                ContentResolver cr = getContentResolver();
                Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                JSONArray pdfs = new JSONArray(); String cat = null;
                File dir = new File(getFilesDir(), "books");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                try (Cursor c = cr.query(kids, new String[]{DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_SIZE}, null, null, null)) {
                    while (c != null && c.moveToNext()) {
                        String id = c.getString(0), name = c.getString(1); long size = c.isNull(2) ? -1 : c.getLong(2);
                        if (name == null) continue;
                        Uri u = DocumentsContract.buildDocumentUriUsingTree(tree, id);
                        if (name.equals("책목록.json")) {
                            try (InputStream in = cr.openInputStream(u)) { if (in != null) cat = new String(readAll(in), "UTF-8"); } catch (Exception ignored) { }
                        } else if (name.toLowerCase().endsWith(".pdf")) {
                            File f = new File(dir, bookName(name.substring(0, name.length() - 4)) + ".pdf");
                            boolean copied = false;
                            if (!f.exists() || (size > 0 && f.length() != size)) {
                                File tmp = new File(dir, f.getName() + ".part");
                                try (InputStream in = cr.openInputStream(u); FileOutputStream out = new FileOutputStream(tmp)) {
                                    if (in != null) { byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n); }
                                }
                                if (tmp.length() > 0 && (!f.exists() || f.delete()) && tmp.renameTo(f)) copied = true;
                                else //noinspection ResultOfMethodCallIgnored
                                    tmp.delete();
                            }
                            JSONObject o = new JSONObject(); o.put("n", f.getName().substring(0, f.getName().length() - 4)); o.put("s", f.length()); o.put("copied", copied); pdfs.put(o);
                        }
                    }
                }
                res.put("ok", true); res.put("pdfs", pdfs); res.put("cat", cat == null ? JSONObject.NULL : cat);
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
    /** 책 목록 사본: Download/반듯스캔/책목록.json (the app's own entry, written over). */
    private void publishCatalog(byte[] bytes) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver();
            Uri coll = MediaStore.Downloads.EXTERNAL_CONTENT_URI, uri = null;
            String rel = Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/";
            try (Cursor c = cr.query(coll, new String[]{MediaStore.Downloads._ID},
                    MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?", new String[]{"책목록.json", rel}, null)) {
                if (c != null && c.moveToFirst()) uri = Uri.withAppendedPath(coll, String.valueOf(c.getLong(0)));
            } catch (Exception ignored) { }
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
     *  person's choice of folder, 이전 책 되살리기, that reaches it). */
    private String readCatalogCopy() {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContentResolver(); Uri coll = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                try (Cursor c = cr.query(coll, new String[]{MediaStore.Downloads._ID},
                        MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?", new String[]{"책목록.json", Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/"}, null)) {
                    if (c != null && c.moveToFirst()) try (InputStream in = cr.openInputStream(Uri.withAppendedPath(coll, String.valueOf(c.getLong(0))))) { return in == null ? null : new String(readAll(in), "UTF-8"); }
                }
                return null;
            }
            File f = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔"), "책목록.json");
            if (!f.exists()) return null;
            try (InputStream in = new FileInputStream(f)) { return new String(readAll(in), "UTF-8"); }
        } catch (Exception e) { return null; }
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
    /** The book's copy for the person: Download/반듯스캔/<title>.pdf, written over each time (the app's own entry). */
    private String publishBook(String title) throws Exception {
        File src = bookFile(title);
        String name = bookName(title) + ".pdf";
        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver();
            Uri coll = MediaStore.Downloads.EXTERNAL_CONTENT_URI, uri = null;
            String rel = Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/";
            try (Cursor c = cr.query(coll, new String[]{MediaStore.Downloads._ID},
                    MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?", new String[]{name, rel}, null)) {
                if (c != null && c.moveToFirst()) uri = Uri.withAppendedPath(coll, String.valueOf(c.getLong(0)));
            } catch (Exception ignored) { }
            if (uri == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, name);
                v.put(MediaStore.Downloads.MIME_TYPE, "application/pdf");
                v.put(MediaStore.Downloads.RELATIVE_PATH, rel);
                uri = cr.insert(coll, v);
                if (uri == null) return "err:저장 위치를 만들지 못했습니다";
            }
            try (InputStream in = new FileInputStream(src); OutputStream out = cr.openOutputStream(uri, "wt")) {
                if (out == null) return "err:파일을 열지 못했습니다";
                byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            return "ok:" + src.length();
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
            return "perm";
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File f = new File(dir, name);
        try (InputStream in = new FileInputStream(src); FileOutputStream out = new FileOutputStream(f)) {
            byte[] buf = new byte[1 << 16]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"application/pdf"}, null);
        return "ok:" + src.length();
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
                                JSONObject L = new JSONObject(); L.put("t", ln.getText()); L.put("b", box(r)); L.put("c", Math.round(ln.getConfidence() * 100) / 100.0);   // (c: how sure, 0-1 - text upside down reads as unsure scraps)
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
         *  update), then, if asked, the person's copy in Download/반듯스캔 brought up to date. Returns "ok:<size>",
         *  "perm" or "err:<message>". */
        @JavascriptInterface
        public String bookWrite(String title, String base64, boolean append, boolean publish) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File f = bookFile(title);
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

        /** 책 목록: the book's own PDF (size, -1: none) and its photos in Pictures/반듯스캔/<title>/ counted - body pages
         *  ("<title>_p0001…", "_n0005…"), cover ("_0_표지…"), 목차 ("_1_목차…"). photos -1: they could not be counted. */
        @JavascriptInterface
        public String bookInfo(String title) {
            File f = bookFile(title);
            long size = f.exists() ? f.length() : -1;
            int body = 0, cover = 0, toc = 0, all = 0;
            String on = bookName(title);
            try {
                java.util.List<String> names = new java.util.ArrayList<>();
                if (Build.VERSION.SDK_INT >= 29) {
                    try (Cursor c = getContentResolver().query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, new String[]{MediaStore.Images.Media.DISPLAY_NAME},
                            MediaStore.Images.Media.RELATIVE_PATH + "=?", new String[]{Environment.DIRECTORY_PICTURES + "/반듯스캔/" + on + "/"}, null)) {
                        while (c != null && c.moveToNext()) names.add(c.getString(0));
                    }
                } else {
                    File[] list = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔"), on).listFiles();
                    if (list != null) for (File x : list) names.add(x.getName());
                }
                for (String n : names) {
                    if (n == null) continue;
                    all++;
                    String r = n.startsWith(on + "_") ? n.substring(on.length() + 1) : n;
                    if (r.matches("[pn]\\d{4}.*")) body++;
                    else if (r.startsWith("0_표지") || r.startsWith("표지")) cover++;
                    else if (r.startsWith("1_목차") || r.startsWith("목차")) toc++;
                }
            } catch (Exception e) { all = -1; }
            return "{\"size\":" + size + ",\"body\":" + body + ",\"cover\":" + cover + ",\"toc\":" + toc + ",\"photos\":" + all + "}";
        }

        /** 책 목록 메뉴: the book's PDF opened in a PDF viewer (send false) or handed to the share sheet (send true).
         *  "ok", "none" (no PDF yet), "noapp" (nothing on the phone opens PDFs) or "err:<message>". */
        @JavascriptInterface
        public String bookOpen(String title, boolean send) {
            try {
                File f = bookFile(title);
                if (!f.exists()) return "none";
                Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                Intent it;
                if (send) {
                    Intent s0 = new Intent(Intent.ACTION_SEND);
                    s0.setType("application/pdf");
                    s0.putExtra(Intent.EXTRA_STREAM, uri);
                    s0.setClipData(android.content.ClipData.newRawUri("", uri));
                    s0.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    it = Intent.createChooser(s0, "책 PDF 보내기");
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

        /** 책 전체 지우기: the book's own PDF, its Download copy and its photos folder, removed from the phone. Photos
         *  this app cannot remove (written before it was installed again) are left: counted in kept.
         *  Returns {"pdf":n,"photos":n,"kept":n} or "err:<message>". */
        @JavascriptInterface
        public String bookDelete(String title) {
            int pdf = 0, photos = 0, kept = 0;
            String on = bookName(title);
            try {
                File f = bookFile(title);
                if (f.exists() && f.delete()) pdf++;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    Uri dl = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    try (Cursor c = cr.query(dl, new String[]{MediaStore.Downloads._ID},
                            MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?",
                            new String[]{on + ".pdf", Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/"}, null)) {
                        while (c != null && c.moveToNext()) {
                            try { if (cr.delete(Uri.withAppendedPath(dl, String.valueOf(c.getLong(0))), null, null) > 0) pdf++; } catch (Exception ignored) { }
                        }
                    } catch (Exception ignored) { }
                    Uri im = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    try (Cursor c = cr.query(im, new String[]{MediaStore.Images.Media._ID},
                            MediaStore.Images.Media.RELATIVE_PATH + "=?", new String[]{Environment.DIRECTORY_PICTURES + "/반듯스캔/" + on + "/"}, null)) {
                        while (c != null && c.moveToNext()) {
                            try { if (cr.delete(Uri.withAppendedPath(im, String.valueOf(c.getLong(0))), null, null) > 0) photos++; else kept++; } catch (Exception e) { kept++; }
                        }
                    } catch (Exception ignored) { }
                } else {
                    File od = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔"), on + ".pdf");
                    if (od.exists() && od.delete()) pdf++;
                    File dir = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔"), on);
                    File[] list = dir.listFiles();
                    java.util.List<String> gone = new java.util.ArrayList<>();
                    if (list != null) for (File x : list) { if (x.delete()) { photos++; gone.add(x.getAbsolutePath()); } else kept++; }
                    if (kept == 0) { //noinspection ResultOfMethodCallIgnored
                        dir.delete(); }
                    if (!gone.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, gone.toArray(new String[0]), null, null);
                }
                return "{\"pdf\":" + pdf + ",\"photos\":" + photos + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 책 이름 바꾸기: the book's own PDF renamed; its Download copy written again under the new name (the old one
         *  removed); its photos moved from Pictures/반듯스캔/<old>/ to <new>/ with "<old>_" at the start of their names
         *  made "<new>_". Returns {"ok":true,"photos":moved,"kept":left} - photos this app cannot change (written
         *  before it was installed again) are left where they are - or "exists" / "err:<message>". */
        @JavascriptInterface
        public String bookRename(String oldTitle, String newTitle) {
            try {
                String on = bookName(oldTitle), nn = bookName(newTitle);
                if (on.equals(nn)) return "{\"ok\":true,\"photos\":0,\"kept\":0}";
                File of = bookFile(oldTitle), nf = bookFile(newTitle);
                if (nf.exists()) return "exists";
                if (of.exists() && !of.renameTo(nf)) return "err:책 파일 이름을 바꾸지 못했습니다";
                int moved = 0, kept = 0; boolean hadCopy = false;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    Uri dl = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    try (Cursor c = cr.query(dl, new String[]{MediaStore.Downloads._ID},
                            MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?",
                            new String[]{on + ".pdf", Environment.DIRECTORY_DOWNLOADS + "/반듯스캔/"}, null)) {
                        while (c != null && c.moveToNext()) {
                            hadCopy = true;
                            try { cr.delete(Uri.withAppendedPath(dl, String.valueOf(c.getLong(0))), null, null); } catch (Exception ignored) { }
                        }
                    } catch (Exception ignored) { }
                    Uri im = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    String base = Environment.DIRECTORY_PICTURES + "/반듯스캔/";
                    try (Cursor c = cr.query(im, new String[]{MediaStore.Images.Media._ID, MediaStore.Images.Media.DISPLAY_NAME},
                            MediaStore.Images.Media.RELATIVE_PATH + "=?", new String[]{base + on + "/"}, null)) {
                        while (c != null && c.moveToNext()) {
                            Uri u = Uri.withAppendedPath(im, String.valueOf(c.getLong(0)));
                            String dn = c.getString(1);
                            ContentValues v = new ContentValues();
                            v.put(MediaStore.Images.Media.RELATIVE_PATH, base + nn);
                            if (dn != null && dn.startsWith(on + "_")) v.put(MediaStore.Images.Media.DISPLAY_NAME, nn + "_" + dn.substring(on.length() + 1));
                            try { if (cr.update(u, v, null, null) > 0) moved++; else kept++; } catch (Exception e) { kept++; }
                        }
                    } catch (Exception ignored) { }
                } else {
                    File dd = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "반듯스캔");
                    File od = new File(dd, on + ".pdf");
                    if (od.exists()) { hadCopy = true; //noinspection ResultOfMethodCallIgnored
                        od.delete(); }
                    File pd = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔");
                    File op = new File(pd, on), np = new File(pd, nn);
                    File[] list = op.isDirectory() ? op.listFiles() : null;
                    if (list != null) {
                        //noinspection ResultOfMethodCallIgnored
                        np.mkdirs();
                        java.util.List<String> paths = new java.util.ArrayList<>();
                        for (File x : list) {
                            String dn = x.getName(), to = dn.startsWith(on + "_") ? nn + "_" + dn.substring(on.length() + 1) : dn;
                            File y = new File(np, to);
                            if (x.renameTo(y)) { moved++; paths.add(y.getAbsolutePath()); paths.add(x.getAbsolutePath()); } else kept++;
                        }
                        if (kept == 0) { //noinspection ResultOfMethodCallIgnored
                            op.delete(); }
                        if (!paths.isEmpty()) MediaScannerConnection.scanFile(MainActivity.this, paths.toArray(new String[0]), null, null);
                    }
                }
                if (hadCopy && nf.exists()) publishBook(newTitle);
                return "{\"ok\":true,\"photos\":" + moved + ",\"kept\":" + kept + "}";
            } catch (Exception e) {
                return "err:" + e.getMessage();
            }
        }

        /** 목차 [+ 넣기]: the next gallery opens in the book's photo folder (asked just before the page opens it). */
        @JavascriptInterface
        public void pickFrom(String title) { pickDir = bookName(title); pickDirAt = System.currentTimeMillis(); }

        /** One photo in the book's folder renamed (a body page moved into 목차). "ok", "none" (not there), "kept"
         *  (not this app's to change: written before it was installed again) or "err:<message>". */
        @JavascriptInterface
        public String photoRename(String title, String oldName, String newName) {
            String on = bookName(title);
            try {
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver(); Uri im = MediaStore.Images.Media.EXTERNAL_CONTENT_URI; Uri u = null;
                    try (Cursor c = cr.query(im, new String[]{MediaStore.Images.Media._ID},
                            MediaStore.Images.Media.DISPLAY_NAME + "=? AND " + MediaStore.Images.Media.RELATIVE_PATH + "=?",
                            new String[]{oldName, Environment.DIRECTORY_PICTURES + "/반듯스캔/" + on + "/"}, null)) {
                        if (c != null && c.moveToFirst()) u = Uri.withAppendedPath(im, String.valueOf(c.getLong(0)));
                    }
                    if (u == null) return "none";
                    ContentValues v = new ContentValues(); v.put(MediaStore.Images.Media.DISPLAY_NAME, newName);
                    try { return cr.update(u, v, null, null) > 0 ? "ok" : "kept"; } catch (Exception e) { return "kept"; }
                }
                File dir = new File(new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "반듯스캔"), on);
                File a = new File(dir, oldName), b = new File(dir, newName);
                if (!a.exists()) return "none";
                if (!a.renameTo(b)) return "kept";
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{a.getAbsolutePath(), b.getAbsolutePath()}, null, null);
                return "ok";
            } catch (Exception e) { return "err:" + e.getMessage(); }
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

        /** 이전 책 되살리기: the system folder picker, opened at Download/반듯스캔; what was chosen is read in
         *  restoreFromTree (window.onRestore). */
        @JavascriptInterface
        public void restoreFrom() {
            runOnUiThread(() -> {
                Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                if (Build.VERSION.SDK_INT >= 26) it.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                        "com.android.externalstorage.documents", "primary:" + Environment.DIRECTORY_DOWNLOADS + "/반듯스캔"));
                it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
                try { startActivityForResult(it, REQ_TREE); }
                catch (ActivityNotFoundException e) { toJs("window.onRestore && window.onRestore({\"ok\":false,\"why\":\"noapp\"})"); }
            });
        }

        /** Saves a JPEG into Pictures/반듯스캔/<folder> (a book's own folder). Returns "ok:<folder>", "perm" or "err:<message>". */
        @JavascriptInterface
        public String saveImageIn(String base64, String name, String folder) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String sub = "반듯스캔/" + bookName(folder);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentResolver cr = getContentResolver();
                    // the same name in the book's folder already (a page made again): written over, not a second copy
                    Uri im = MediaStore.Images.Media.EXTERNAL_CONTENT_URI, have = null;
                    try (Cursor c = cr.query(im, new String[]{MediaStore.Images.Media._ID},
                            MediaStore.Images.Media.DISPLAY_NAME + "=? AND " + MediaStore.Images.Media.RELATIVE_PATH + "=?",
                            new String[]{name, Environment.DIRECTORY_PICTURES + "/" + sub + "/"}, null)) {
                        if (c != null && c.moveToFirst()) have = Uri.withAppendedPath(im, String.valueOf(c.getLong(0)));
                    } catch (Exception ignored) { }
                    if (have != null) {
                        try (OutputStream out = cr.openOutputStream(have, "wt")) {
                            if (out != null) { out.write(bytes); return "ok:Pictures/" + sub; }
                        } catch (Exception ignored) { }   // (not this app's: a new one beside it)
                    }
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
                    v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + sub);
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
                    return "ok:Pictures/" + sub;
                }
                if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
                    return "perm";
                }
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), sub);
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File f = new File(dir, name);
                try (FileOutputStream out = new FileOutputStream(f)) { out.write(bytes); }
                MediaScannerConnection.scanFile(MainActivity.this, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
                return "ok:Pictures/" + sub;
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
