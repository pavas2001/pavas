package in.pixberry.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/**
 * Pixberry for Android: the café's Pixberry in a full-screen app (no browser, no address bar).
 * The café address arrives as a scrambled "connect code" from the café's own Download app page
 * (pixberry://connect?c=CODE), so staff never type it and it is never shown.
 */
public class MainActivity extends Activity {
    private static final byte[] KEY = "pixberry-erp".getBytes(StandardCharsets.UTF_8);
    private static final int FILE_REQ = 7, LOC_REQ = 8;
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private String home;

    @SuppressLint("SetJavaScriptEnabled")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.parseColor("#241a3d"));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);   // counter / kitchen tablets stay awake
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setGeolocationEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);   // order alerts sound without a tap first
        s.setUserAgentString(s.getUserAgentString() + " PixberryApp/3.6");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new Bridge(), "PixberryApp");

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if ("pixberry".equals(u.getScheme())) { handleConnect(u); return true; }
                if (home != null && u.getHost() != null && u.getHost().equals(Uri.parse(home).getHost())) return false;   // the café's own pages stay in the app
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception e) { toast("No app can open this link."); }   // WhatsApp, UPI, phone …
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {   // dish photos, logo, imports
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                try { startActivityForResult(p.createIntent(), FILE_REQ); } catch (Exception e) { fileCb = null; return false; }
                return true;
            }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {   // Setup → Use my current location
                if (Build.VERSION.SDK_INT >= 23 && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, LOC_REQ);
                cb.invoke(origin, true, false);
            }
        });
        web.setDownloadListener((url, ua, disposition, mime, len) -> {   // CSV reports, backups, print bridge
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                req.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
                req.addRequestHeader("User-Agent", ua);
                String name = URLUtil.guessFileName(url, disposition, mime);
                req.setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                   .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(req);
                toast("Downloading " + name);
            } catch (Exception e) { toast("Download failed."); }
        });

        if (getIntent() != null && getIntent().getData() != null && "pixberry".equals(getIntent().getData().getScheme())) handleConnect(getIntent().getData());
        else open();
    }

    private SharedPreferences prefs() { return getSharedPreferences("pixberry", MODE_PRIVATE); }

    private void open() {
        String url = prefs().getString("url", null);
        if (url == null) { showSetup(); return; }
        home = url;
        web.loadUrl(url + (url.endsWith("/") ? "" : "/") + "admin.php?app=1");
    }

    // connect code = base64url(xor(json {u, n}))
    private boolean connect(String code) {
        try {
            byte[] b = Base64.decode(code.trim(), Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
            for (int i = 0; i < b.length; i++) b[i] ^= KEY[i % KEY.length];
            JSONObject j = new JSONObject(new String(b, StandardCharsets.UTF_8));
            String u = j.getString("u");
            if (!u.startsWith("https://") && !u.startsWith("http://")) return false;
            prefs().edit().putString("url", u).putString("name", j.optString("n", "")).apply();
            return true;
        } catch (Exception e) { return false; }
    }

    private void handleConnect(Uri u) {
        String c = u.getQueryParameter("c");
        if (c != null && connect(c)) { toast("Connected to " + prefs().getString("name", "your café")); open(); }
        else { toast("That connect link didn't work. Open it again from Setup → Download app."); if (home == null) showSetup(); }
    }

    private void showSetup() {
        home = null;
        String html = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><style>"
            + "body{margin:0;font-family:sans-serif;background:#241a3d;color:#fff;display:grid;place-items:center;min-height:100vh}"
            + ".c{background:#fff;color:#241a3d;border-radius:18px;padding:24px;width:86vw;max-width:420px}h1{margin:0 0 6px;color:#5b2d9e}p{color:#5d5275;line-height:1.45}"
            + "input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #cdc1e2;border-radius:10px;font-size:16px}"
            + "button{margin-top:14px;width:100%;padding:14px;border:0;border-radius:12px;background:#a8d672;color:#1d2c0f;font-size:17px;font-weight:700}</style>"
            + "<div class=c><h1>Connect Pixberry</h1><p>On this phone, open your café's Pixberry in Chrome, sign in, go to <b>Setup → Download app</b> and tap <b>Connect the Android app</b>.</p>"
            + "<p>Or paste the <b>connect code</b> from that page:</p><input id=k placeholder='Connect code'><button onclick=\"PixberryApp.connectCode(document.getElementById('k').value)\">Connect</button></div>";
        web.loadDataWithBaseURL("https://pixberry.app/", html, "text/html", "utf-8", null);
    }

    /** window.PixberryApp in the page: printing and connecting. */
    private class Bridge {
        @JavascriptInterface public boolean isApp() { return true; }
        @JavascriptInterface public void connectCode(String code) {
            runOnUiThread(() -> { if (connect(code)) { toast("Connected"); open(); } else toast("That code didn't work. Copy it again."); });
        }
        // bills and KOTs: Android's printing (any installed print service / printer app)
        @JavascriptInterface public void print(String html) {
            runOnUiThread(() -> {
                WebView pv = new WebView(MainActivity.this);
                pv.setWebViewClient(new WebViewClient() {
                    @Override public void onPageFinished(WebView v, String url) {
                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        PrintDocumentAdapter ad = v.createPrintDocumentAdapter("Pixberry");
                        pm.print("Pixberry bill", ad, new PrintAttributes.Builder().build());
                    }
                });
                pv.loadDataWithBaseURL(home != null ? home : "https://pixberry.app/", html, "text/html", "utf-8", null);
            });
        }
    }

    private void toast(String m) { Toast.makeText(this, m, Toast.LENGTH_LONG).show(); }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i != null && i.getData() != null && "pixberry".equals(i.getData().getScheme())) handleConnect(i.getData());
    }
    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == FILE_REQ && fileCb != null) { fileCb.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data)); fileCb = null; return; }
        super.onActivityResult(req, res, data);
    }
    @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); CookieManager.getInstance().flush(); }
    @Override protected void onPause() { CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }
}
