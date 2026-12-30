package app.puyefolio.piano;

import android.app.Activity;
import android.content.Intent;
import android.content.res.AssetManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;

/** Standalone, offline viewer. All requests are resolved from the APK or rejected. */
public final class MainActivity extends Activity {
    private static final int OPEN = 102, SAVE = 103;
    private static final String HOST = "appassets.androidplatform.net";
    private static final String INDEX = "https://" + HOST + "/index.html";
    private WebView web;
    private PianoMic mic;
    private PianoMidi midi;
    private ValueCallback<Uri[]> openCallback;
    private byte[] pdf;
    private boolean readerFullscreen;
    private int libraryBarBehavior;

    private static boolean local(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(Color.WHITE);
        web.setKeepScreenOn(true);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri uri = r.getUrl();
                String name = uri.getPath();
                if (local(uri) && "GET".equals(r.getMethod()) && name != null &&
                        name.matches("/[A-Za-z0-9_./-]+") && !name.contains("..")) {
                    try {
                        return new WebResourceResponse(mime(name), null, 200, "OK",
                            Collections.singletonMap("Cache-Control","no-store"),
                            getAssets().open("www" + name, AssetManager.ACCESS_STREAMING));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (openCallback != null) openCallback.onReceiveValue(null);
                openCallback = callback;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                java.util.ArrayList<String> types = new java.util.ArrayList<>();
                for (String value : params.getAcceptTypes()) {
                    for (String type : value.split(",")) {
                        if (type.trim().contains("/")) types.add(type.trim());
                    }
                }
                if (!types.isEmpty()) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(pick, OPEN);
                return true;
            }
        });
        web.addJavascriptInterface(new FolioFiles(), "FolioFiles");
        midi = new PianoMidi(this, web, INDEX);
        web.addJavascriptInterface(midi, "FolioMidi");
        mic = new PianoMic(this, web, INDEX);
        web.addJavascriptInterface(mic, "FolioMic");
        web.loadUrl(INDEX);
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".mp3")) return "audio/mpeg";
        if (path.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == PianoMidi.REQUEST) midi.permissionResult(results);
        if (code == PianoMic.REQUEST) mic.permissionResult();
    }

    // Android 11+ handles transient edge swipes without resizing the score.
    // Reapply only on focus/configuration changes, never on a bar visibility event.
    @SuppressWarnings("deprecation")
    private void applyReaderFullscreen() {
        View decor = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) return;
            int bars = WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars();
            if (readerFullscreen) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(bars);
            } else {
                controller.setSystemBarsBehavior(libraryBarBehavior);
                controller.show(bars);
            }
        } else {
            int flags = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
            decor.setSystemUiVisibility(readerFullscreen ? libraryBarBehavior | flags : libraryBarBehavior);
        }
        decor.requestApplyInsets();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && readerFullscreen) applyReaderFullscreen();
    }

    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (readerFullscreen) applyReaderFullscreen();
    }

    private final class FolioFiles {
        @SuppressWarnings("deprecation")
        @JavascriptInterface public void setReaderFullscreen(boolean enabled) {
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed() || !INDEX.equals(web.getUrl()) || readerFullscreen == enabled) return;
                if (enabled) {
                    if (Build.VERSION.SDK_INT >= 30) {
                        WindowInsetsController controller = getWindow().getInsetsController();
                        if (controller != null) libraryBarBehavior = controller.getSystemBarsBehavior();
                    } else {
                        libraryBarBehavior = getWindow().getDecorView().getSystemUiVisibility();
                    }
                }
                readerFullscreen = enabled;
                if (!enabled) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
                applyReaderFullscreen();
            });
        }

        @JavascriptInterface public void setReaderOrientation(String mode) {
            runOnUiThread(() -> {
                if (!readerFullscreen || isFinishing() || isDestroyed() || !INDEX.equals(web.getUrl())) return;
                setRequestedOrientation("portrait".equals(mode)
                    ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    : "landscape".equals(mode)
                    ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
            });
        }

        // A system picker always asks the person where to write the annotated copy.
        @JavascriptInterface public void save(String base64) {
            if (base64 == null || !base64.startsWith("JVBERi0") || base64.length() > 64000000) return;
            byte[] bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
            runOnUiThread(() -> {
                if (pdf != null || isFinishing()) return;
                pdf = bytes;
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                create.setType("application/pdf").putExtra(Intent.EXTRA_TITLE, "自由钢琴谱标注.pdf");
                startActivityForResult(create, SAVE);
            });
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri != null && !"content".equals(uri.getScheme())) uri = null;
        if (code == OPEN && openCallback != null) {
            java.util.Set<Uri> files = new java.util.LinkedHashSet<>();
            android.content.ClipData clip = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri item = clip.getItemAt(i).getUri();
                    if (item != null && "content".equals(item.getScheme())) files.add(item);
                }
            }
            if (uri != null) files.add(uri);
            openCallback.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            openCallback = null;
        } else if (code == SAVE) {
            final byte[] bytes = pdf;
            pdf = null;
            final Uri selected = uri;
            if (selected != null && bytes != null) new Thread(() -> {
                try (OutputStream out = getContentResolver().openOutputStream(selected, "wt")) {
                    if (out == null) throw new IOException();
                    out.write(bytes);
                } catch (IOException | SecurityException error) {
                    runOnUiThread(() -> Toast.makeText(this,"无法保存 PDF",Toast.LENGTH_LONG).show());
                }
            }).start();
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(){if(!document.querySelector('.reader'))return false;" +
            "window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));return true})()",
            handled -> { if (!"true".equals(handled)) finish(); });
    }
    @Override protected void onResume() {
        super.onResume();
        if (readerFullscreen) applyReaderFullscreen();
        midi.resume();
        mic.resume();
    }
    @Override protected void onPause() {
        mic.pause();
        super.onPause();
    }
    @Override protected void onStop() {
        midi.background();
        mic.background();
        web.evaluateJavascript("window.dispatchEvent(new Event('folio-background'))", null);
        web.onPause();
        super.onStop();
    }
    @Override protected void onStart() {
        super.onStart();
        web.onResume();
    }
    @Override protected void onDestroy() {
        midi.destroy();
        mic.destroy();
        if (openCallback != null) openCallback.onReceiveValue(null);
        web.destroy();
        super.onDestroy();
    }
}
