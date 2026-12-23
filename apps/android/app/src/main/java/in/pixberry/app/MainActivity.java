package in.pixberry.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.IntentFilter;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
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
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

/**
 * PIXBN for Android: the café's PIXBN in a full-screen app (no browser, no address bar).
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
        getWindow().setStatusBarColor(Color.parseColor("#0b1b33"));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);   // counter / kitchen tablets stay awake
        web = new WebView(this);
        FrameLayout root = new FrameLayout(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // boot logo: only when the app really starts (after a restart, or after it was removed from recents),
        // never when it comes back from the background or the screen rotates
        if (state == null) { splash = bootView(); root.addView(splash, new FrameLayout.LayoutParams(-1, -1)); splashAt = SystemClock.uptimeMillis();
            new Handler(Looper.getMainLooper()).postDelayed(this::hideSplash, 9000); }   // never stuck on the logo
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
            @Override public void onPageFinished(WebView v, String url) {   // the page is ready: let the logo stay at least 1.6 s, then fade it out
                if (splash == null) return;
                long left = 1600 - (SystemClock.uptimeMillis() - splashAt);
                new Handler(Looper.getMainLooper()).postDelayed(MainActivity.this::hideSplash, Math.max(0, left) + 250);
            }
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

    private View splash; private long splashAt;
    private void hideSplash() {
        final View s = splash; if (s == null) return; splash = null;
        s.animate().alpha(0f).setDuration(350).withEndAction(() -> { if (s.getParent() != null) ((FrameLayout) s.getParent()).removeView(s); }).start();
    }
    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    /** PIXBN Plus boot screen: logo, name, "by Pixberry" on navy. */
    private View bootView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL); box.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[]{Color.parseColor("#13305c"), Color.parseColor("#0b1b33"), Color.parseColor("#071224")});
        box.setBackground(bg); box.setClickable(true);
        ImageView logo = new ImageView(this); logo.setImageResource(R.mipmap.ic_launcher);
        GradientDrawable tile = new GradientDrawable(); tile.setColor(Color.WHITE); tile.setCornerRadius(dp(26));
        logo.setBackground(tile); logo.setPadding(dp(10), dp(10), dp(10), dp(10)); logo.setElevation(dp(10));
        box.addView(logo, new LinearLayout.LayoutParams(dp(108), dp(108)));
        LinearLayout name = new LinearLayout(this); name.setOrientation(LinearLayout.HORIZONTAL); name.setGravity(Gravity.CENTER_VERTICAL);
        TextView t = new TextView(this); t.setText("PIXBN"); t.setTextColor(Color.WHITE); t.setTextSize(34); t.setTypeface(Typeface.DEFAULT_BOLD); t.setLetterSpacing(0.04f);
        TextView plus = new TextView(this); plus.setText("PLUS"); plus.setTextColor(Color.parseColor("#0b1b33")); plus.setTextSize(13); plus.setTypeface(Typeface.DEFAULT_BOLD); plus.setLetterSpacing(0.08f);
        GradientDrawable pill = new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, new int[]{Color.parseColor("#93c5fd"), Color.parseColor("#60a5fa")}); pill.setCornerRadius(dp(7));
        plus.setBackground(pill); plus.setPadding(dp(8), dp(2), dp(8), dp(2));
        name.addView(t); LinearLayout.LayoutParams pl = new LinearLayout.LayoutParams(-2, -2); pl.leftMargin = dp(10); name.addView(plus, pl);
        LinearLayout.LayoutParams nl = new LinearLayout.LayoutParams(-2, -2); nl.topMargin = dp(26); box.addView(name, nl);
        TextView by = new TextView(this); by.setText("Café ERP  ·  by Pixberry"); by.setTextColor(Color.parseColor("#9fb3d1")); by.setTextSize(14);
        LinearLayout.LayoutParams bl = new LinearLayout.LayoutParams(-2, -2); bl.topMargin = dp(8); box.addView(by, bl);
        android.widget.ProgressBar pb = new android.widget.ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        pb.setIndeterminate(true); pb.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#60a5fa")));
        LinearLayout.LayoutParams ql = new LinearLayout.LayoutParams(dp(140), dp(6)); ql.topMargin = dp(34); box.addView(pb, ql);
        logo.setAlpha(0f); logo.setScaleX(.8f); logo.setScaleY(.8f); logo.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(500).start();
        name.setAlpha(0f); name.setTranslationY(dp(12)); name.animate().alpha(1f).translationY(0).setStartDelay(200).setDuration(500).start();
        return box;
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
            + "body{margin:0;font-family:sans-serif;background:#0b1b33;color:#fff;display:grid;place-items:center;min-height:100vh}"
            + ".c{background:#fff;color:#0b1b33;border-radius:18px;padding:24px;width:86vw;max-width:420px}h1{margin:0 0 6px;color:#2563eb}p{color:#4a5a77;line-height:1.45}"
            + "input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c4d1e2;border-radius:10px;font-size:16px}"
            + "button{margin-top:14px;width:100%;padding:14px;border:0;border-radius:12px;background:#2563eb;color:#ffffff;font-size:17px;font-weight:700}</style>"
            + "<div class=c><h1>Connect PIXBN</h1><p>On this phone, open your café's PIXBN in Chrome, sign in, go to <b>Setup → Download app</b> and tap <b>Connect the Android app</b>.</p>"
            + "<p>Or paste the <b>connect code</b> from that page:</p><input id=k placeholder='Connect code'><button onclick=\"PixberryApp.connectCode(document.getElementById('k').value)\">Connect</button></div>";
        web.loadDataWithBaseURL("https://pixberry.app/", html, "text/html", "utf-8", null);
    }

    // ---------- USB receipt printers (ESC/POS) through Android's USB host: works inside the app, unlike WebUSB ----------
    private static final String USB_PERMISSION = "in.pixberry.app.USB_PERMISSION";
    private UsbManager usb() { return (UsbManager) getSystemService(Context.USB_SERVICE); }
    private UsbDevice findUsb(int vid, int pid) {
        for (UsbDevice d : usb().getDeviceList().values()) if (d.getVendorId() == vid && d.getProductId() == pid) return d;
        return null;
    }
    private void usbDone(int id, boolean ok, String err) {
        runOnUiThread(() -> web.evaluateJavascript("window.__pbUsbDone&&window.__pbUsbDone(" + id + "," + ok + "," + JSONObject.quote(err == null ? "" : err) + ")", null));
    }
    private void usbSend(int id, UsbDevice d, byte[] data) {
        new Thread(() -> {
            UsbInterface intf = null; UsbEndpoint out = null;
            for (int i = 0; i < d.getInterfaceCount() && out == null; i++) {   // the printer interface (class 7) first, else any bulk OUT
                UsbInterface it = d.getInterface(i);
                for (int e = 0; e < it.getEndpointCount(); e++) {
                    UsbEndpoint ep = it.getEndpoint(e);
                    if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.getDirection() == UsbConstants.USB_DIR_OUT
                        && (it.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER || out == null)) { intf = it; out = ep; }
                }
            }
            if (out == null) { usbDone(id, false, "This USB device is not a printer."); return; }
            UsbDeviceConnection c = usb().openDevice(d);
            if (c == null) { usbDone(id, false, "Could not open the USB printer."); return; }
            try {
                if (!c.claimInterface(intf, true)) { usbDone(id, false, "The USB printer is busy."); return; }
                int off = 0;
                while (off < data.length) {
                    int n = Math.min(4096, data.length - off);
                    int sent = c.bulkTransfer(out, data, off, n, 8000);
                    if (sent <= 0) { usbDone(id, false, "The printer stopped taking data. Check paper and cable."); return; }
                    off += sent;
                }
                usbDone(id, true, null);
            } finally { try { c.releaseInterface(intf); } catch (Exception ignored) { } c.close(); }
        }).start();
    }

    // ---------- Bluetooth receipt printers (classic Bluetooth, serial port profile): pair the printer in Android's Bluetooth settings first ----------
    private static final java.util.UUID SPP = java.util.UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int BT_REQ = 7;
    private final Object btLock = new Object();
    private BluetoothAdapter bt() { BluetoothManager m = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE); return m == null ? null : m.getAdapter(); }
    private boolean btAllowed() {
        if (Build.VERSION.SDK_INT < 31) return true;
        if (checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) return true;
        runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, BT_REQ));
        return false;
    }
    @SuppressLint("MissingPermission")
    private void btSend(int id, String addr, byte[] data) {
        new Thread(() -> {
            synchronized (btLock) {   // one ticket at a time: a printer takes one Bluetooth connection
                BluetoothAdapter a = bt();
                if (a == null) { usbDone(id, false, "This device has no Bluetooth."); return; }
                if (!a.isEnabled()) { usbDone(id, false, "Bluetooth is off. Turn it on and print again."); return; }
                if (!BluetoothAdapter.checkBluetoothAddress(addr)) { usbDone(id, false, "Choose the Bluetooth printer again in Printer setup."); return; }
                BluetoothDevice d = a.getRemoteDevice(addr);
                try { a.cancelDiscovery(); } catch (Exception ignored) { }
                BluetoothSocket sk = null;
                try {
                    try { sk = d.createRfcommSocketToServiceRecord(SPP); sk.connect(); }
                    catch (Exception first) { try { if (sk != null) sk.close(); } catch (Exception ignored) { } sk = d.createInsecureRfcommSocketToServiceRecord(SPP); sk.connect(); }
                    java.io.OutputStream o = sk.getOutputStream();
                    for (int off = 0; off < data.length; off += 512) { o.write(data, off, Math.min(512, data.length - off)); o.flush(); try { Thread.sleep(20); } catch (InterruptedException ignored) { } }
                    try { Thread.sleep(Math.min(3000, 400 + data.length / 20)); } catch (InterruptedException ignored) { }   // let the printer take the last bytes before closing
                    usbDone(id, true, null);
                } catch (Exception e) {
                    usbDone(id, false, "The Bluetooth printer did not answer. Check it is on, charged and near this device, and that no other phone is connected to it.");
                } finally { try { if (sk != null) sk.close(); } catch (Exception ignored) { } }
            }
        }).start();
    }

    private static boolean isLanIp(String h) {
        if (h == null || !h.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return false;
        String[] p = h.split("\\."); int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
        for (String x : p) if (Integer.parseInt(x) > 255) return false;
        return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) || (a == 169 && b == 254);
    }

    /** window.PixberryApp in the page: printing and connecting. */
    private class Bridge {
        // USB devices plugged into this phone / tablet / POS terminal
        @JavascriptInterface public String usbList() {
            JSONArray a = new JSONArray();
            for (UsbDevice d : usb().getDeviceList().values()) {
                try {
                    String name = null; try { name = d.getProductName(); } catch (Exception ignored) { }
                    String mk = null; try { mk = d.getManufacturerName(); } catch (Exception ignored) { }
                    a.put(new JSONObject().put("vendorId", d.getVendorId()).put("productId", d.getProductId())
                        .put("name", ((mk != null ? mk + " " : "") + (name != null ? name : "USB device")).trim()));
                } catch (Exception ignored) { }
            }
            return a.toString();
        }
        // send ready-made ESC/POS bytes; Android asks once for permission to use the printer
        @JavascriptInterface public void usbPrint(int id, String b64, int vid, int pid) {
            runOnUiThread(() -> {
                UsbDevice d = findUsb(vid, pid);
                if (d == null) { usbDone(id, false, "The USB printer is not plugged in."); return; }
                byte[] data = Base64.decode(b64, Base64.DEFAULT);
                if (usb().hasPermission(d)) { usbSend(id, d, data); return; }
                BroadcastReceiver r = new BroadcastReceiver() {
                    @Override public void onReceive(Context ctx, Intent i) {
                        try { unregisterReceiver(this); } catch (Exception ignored) { }
                        if (i.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) usbSend(id, d, data);
                        else usbDone(id, false, "PIXBN was not allowed to use the USB printer. Print again and tap OK.");
                    }
                };
                IntentFilter f = new IntentFilter(USB_PERMISSION);
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(r, f, Context.RECEIVER_NOT_EXPORTED); else registerReceiver(r, f);
                int flags = Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0;
                usb().requestPermission(d, PendingIntent.getBroadcast(MainActivity.this, 0, new Intent(USB_PERMISSION).setPackage(getPackageName()), flags));
            });
        }
        // network (LAN cable / Wi-Fi) receipt printers: raw ESC/POS to port 9100 straight from this phone, no PC bridge needed.
        // Only printers on the café's own network (private addresses) can be reached.
        @JavascriptInterface public void netPrint(int id, String b64, String host, int port) {
            if (!isLanIp(host) || port < 1 || port > 65535) { usbDone(id, false, "Use the printer's local address, for example 192.168.1.87:9100."); return; }
            byte[] data = Base64.decode(b64, Base64.DEFAULT);
            new Thread(() -> {
                try (java.net.Socket sk = new java.net.Socket()) {
                    sk.connect(new java.net.InetSocketAddress(host, port), 5000);
                    sk.setSoTimeout(10000);
                    java.io.OutputStream o = sk.getOutputStream(); o.write(data); o.flush();
                    try { Thread.sleep(300); } catch (InterruptedException ignored) { }
                    usbDone(id, true, null);
                } catch (Exception e) {
                    usbDone(id, false, "The printer at " + host + ":" + port + " did not answer. Check it is on, the cable is in, and this phone is on the café Wi-Fi.");
                }
            }).start();
        }
        // Bluetooth printers paired with this phone / tablet (Android Settings → Bluetooth)
        @SuppressLint("MissingPermission")
        @JavascriptInterface public String btList() {
            JSONArray a = new JSONArray();
            BluetoothAdapter ad = bt();
            if (ad == null) return "{\"error\":\"This device has no Bluetooth.\"}";
            if (!btAllowed()) return "{\"error\":\"Allow PIXBN to use nearby devices (Bluetooth), then try again.\"}";
            if (!ad.isEnabled()) return "{\"error\":\"Bluetooth is off. Turn it on, then try again.\"}";
            try {
                for (BluetoothDevice d : ad.getBondedDevices()) {
                    int cls = 0; try { cls = d.getBluetoothClass() != null ? d.getBluetoothClass().getMajorDeviceClass() : 0; } catch (Exception ignored) { }
                    a.put(new JSONObject().put("address", d.getAddress()).put("name", d.getName() != null ? d.getName() : d.getAddress())
                        .put("printer", cls == android.bluetooth.BluetoothClass.Device.Major.IMAGING));
                }
            } catch (Exception ignored) { }
            return a.toString();
        }
        @JavascriptInterface public void btPrint(int id, String b64, String address) {
            if (!btAllowed()) { usbDone(id, false, "Allow PIXBN to use nearby devices (Bluetooth), then print again."); return; }
            btSend(id, address, Base64.decode(b64, Base64.DEFAULT));
        }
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
                        PrintDocumentAdapter ad = v.createPrintDocumentAdapter("PIXBN");
                        pm.print("PIXBN bill", ad, new PrintAttributes.Builder().build());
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
    // back: PIXBN closes a pop-up or goes back a screen itself; only from Home does the app close
    @Override public void onBackPressed() {
        web.evaluateJavascript("(window.__pbBack && window.__pbBack()) ? 1 : 0", r -> {
            if ("1".equals(r)) return;
            if (web.canGoBack() && !String.valueOf(web.getUrl()).contains("admin.php")) web.goBack();
            else moveTaskToBack(true);   // keep PIXBN running in the background instead of closing it
        });
    }
    @Override protected void onResume() { super.onResume(); web.onResume(); CookieManager.getInstance().flush(); }
    @Override protected void onPause() { CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }
}
