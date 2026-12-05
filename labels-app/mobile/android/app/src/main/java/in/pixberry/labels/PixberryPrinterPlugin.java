package in.pixberry.labels;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbConstants;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbEndpoint;
import android.hardware.usb.UsbInterface;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.IOException;
import java.io.OutputStream;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Printing for Pixberry Labels on Android.
 *  - listPrinters: Bluetooth printers paired in Android settings, and USB printers on an OTG cable.
 *  - sendBytes:    sends ESC/POS bytes (the label as a raster image, feed and cut) to one of them.
 *  - printImage:   prints the slip image through the Android print dialog (any print service).
 */
@CapacitorPlugin(
    name = "PixberryPrinter",
    permissions = { @Permission(strings = { Manifest.permission.BLUETOOTH_CONNECT }, alias = "bluetooth") }
)
public class PixberryPrinterPlugin extends Plugin {

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final String USB_PERMISSION = "in.pixberry.labels.USB_PERMISSION";
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private WebView printView; // kept alive while Android prints it

    // ---------- Listing ----------

    private boolean needsBtPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    @PluginMethod
    public void listPrinters(PluginCall call) {
        if (needsBtPermission()) {
            requestPermissionForAlias("bluetooth", call, "listAfterPermission");
            return;
        }
        call.resolve(listAll());
    }

    @PermissionCallback
    private void listAfterPermission(PluginCall call) {
        call.resolve(listAll()); // USB printers are listed even if Bluetooth was refused
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null ? m.getAdapter() : null;
    }

    @SuppressLint("MissingPermission")
    private JSObject listAll() {
        JSArray list = new JSArray();
        BluetoothAdapter bt = adapter();
        if (bt != null && bt.isEnabled() && !needsBtPermission()) {
            for (BluetoothDevice d : bt.getBondedDevices()) {
                JSObject o = new JSObject();
                o.put("id", d.getAddress());
                o.put("name", d.getName() != null ? d.getName() : d.getAddress());
                o.put("type", "bt");
                o.put("detail", "Bluetooth");
                list.put(o);
            }
        }
        UsbManager usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        if (usb != null) {
            for (UsbDevice d : usb.getDeviceList().values()) {
                if (findOut(d) == null) continue;
                JSObject o = new JSObject();
                o.put("id", d.getDeviceName());
                String name = d.getProductName();
                o.put("name", name != null ? name : String.format(Locale.ROOT, "USB printer %04x:%04x", d.getVendorId(), d.getProductId()));
                o.put("type", "usb");
                o.put("detail", "USB");
                list.put(o);
            }
        }
        JSObject res = new JSObject();
        res.put("printers", list);
        return res;
    }

    /** The interface and bulk OUT endpoint to send print data to; printer-class interfaces first. */
    private Object[] findOut(UsbDevice d) {
        Object[] best = null;
        for (int i = 0; i < d.getInterfaceCount(); i++) {
            UsbInterface itf = d.getInterface(i);
            for (int e = 0; e < itf.getEndpointCount(); e++) {
                UsbEndpoint ep = itf.getEndpoint(e);
                if (ep.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.getDirection() == UsbConstants.USB_DIR_OUT) {
                    if (itf.getInterfaceClass() == UsbConstants.USB_CLASS_PRINTER) return new Object[] { itf, ep };
                    if (best == null) best = new Object[] { itf, ep };
                }
            }
        }
        return best;
    }

    // ---------- ESC/POS bytes to Bluetooth or USB ----------

    @PluginMethod
    public void sendBytes(PluginCall call) {
        String id = call.getString("printer");
        String type = call.getString("type", "bt");
        String b64 = call.getString("base64");
        if (id == null || b64 == null) {
            call.reject("Missing printer or data");
            return;
        }
        byte[] data = Base64.decode(b64, Base64.DEFAULT);
        if ("usb".equals(type)) {
            sendUsb(call, id, data);
        } else if (needsBtPermission()) {
            call.reject("Allow \"Nearby devices\" for Pixberry Labels in Android settings, then try again.");
        } else {
            io.execute(() -> sendBt(call, id, data));
        }
    }

    @SuppressLint("MissingPermission")
    private void sendBt(PluginCall call, String address, byte[] data) {
        BluetoothAdapter bt = adapter();
        if (bt == null || !bt.isEnabled()) {
            call.reject("Turn on Bluetooth, then try again.");
            return;
        }
        BluetoothSocket socket = null;
        try {
            bt.cancelDiscovery();
            BluetoothDevice dev = bt.getRemoteDevice(address);
            try {
                socket = dev.createRfcommSocketToServiceRecord(SPP);
                socket.connect();
            } catch (IOException first) {
                closeQuietly(socket);
                socket = dev.createInsecureRfcommSocketToServiceRecord(SPP);
                socket.connect();
            }
            OutputStream out = socket.getOutputStream();
            for (int i = 0; i < data.length; i += 1024) {
                out.write(data, i, Math.min(1024, data.length - i));
                out.flush();
                Thread.sleep(10); // cheap printers have small buffers
            }
            Thread.sleep(Math.max(600, data.length / 40)); // let the last bytes reach the printer before closing
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not print over Bluetooth. Check the printer is on and paired. (" + e.getMessage() + ")");
        } finally {
            closeQuietly(socket);
        }
    }

    private static void closeQuietly(BluetoothSocket s) {
        if (s == null) return;
        try { s.close(); } catch (IOException ignored) { }
    }

    private void sendUsb(PluginCall call, String name, byte[] data) {
        UsbManager usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        UsbDevice dev = usb != null ? usb.getDeviceList().get(name) : null;
        if (dev == null) {
            call.reject("USB printer not found. Plug it in, then try again.");
            return;
        }
        if (usb.hasPermission(dev)) {
            io.execute(() -> writeUsb(call, usb, dev, data));
            return;
        }
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                try { getContext().unregisterReceiver(this); } catch (Exception ignored) { }
                if (intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) io.execute(() -> writeUsb(call, usb, dev, data));
                else call.reject("Permission to use the USB printer was not given.");
            }
        };
        ContextCompat.registerReceiver(getContext(), receiver, new IntentFilter(USB_PERMISSION), ContextCompat.RECEIVER_NOT_EXPORTED);
        Intent intent = new Intent(USB_PERMISSION).setPackage(getContext().getPackageName());
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
        usb.requestPermission(dev, PendingIntent.getBroadcast(getContext(), 0, intent, flags));
    }

    private void writeUsb(PluginCall call, UsbManager usb, UsbDevice dev, byte[] data) {
        Object[] out = findOut(dev);
        if (out == null) {
            call.reject("This USB device has no print channel.");
            return;
        }
        UsbInterface itf = (UsbInterface) out[0];
        UsbEndpoint ep = (UsbEndpoint) out[1];
        UsbDeviceConnection conn = usb.openDevice(dev);
        if (conn == null) {
            call.reject("Could not open the USB printer.");
            return;
        }
        try {
            if (!conn.claimInterface(itf, true)) {
                call.reject("The USB printer is busy.");
                return;
            }
            for (int off = 0; off < data.length; ) {
                int n = conn.bulkTransfer(ep, data, off, Math.min(16384, data.length - off), 5000);
                if (n < 0) {
                    call.reject("The USB printer stopped responding.");
                    return;
                }
                off += n;
            }
            call.resolve();
        } finally {
            conn.releaseInterface(itf);
            conn.close();
        }
    }

    // ---------- Android print dialog ----------

    @PluginMethod
    public void printImage(PluginCall call) {
        String png = call.getString("png");
        if (png == null || !png.startsWith("data:image/png;base64,")) {
            call.reject("Bad image");
            return;
        }
        double w = Math.max(20, Math.min(300, call.getDouble("widthMm", 72.0)));
        double h = Math.max(20, Math.min(600, call.getDouble("heightMm", 90.0)));
        int copies = Math.max(1, Math.min(500, call.getInt("copies", 1)));
        StringBuilder imgs = new StringBuilder();
        for (int i = 0; i < copies; i++) imgs.append("<img src=\"").append(png).append("\">");
        String html = String.format(Locale.ROOT,
            "<!doctype html><html><head><meta charset=\"utf-8\"><style>@page{size:%.1fmm %.1fmm;margin:0}html,body{margin:0;padding:0}" +
            "img{display:block;width:%.1fmm;height:%.1fmm;page-break-after:always}img:last-child{page-break-after:auto}</style></head><body>%s</body></html>",
            w, h, w, h, imgs);
        getActivity().runOnUiThread(() -> {
            WebView view = new WebView(getActivity());
            view.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView v, String url) {
                    PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(new PrintAttributes.MediaSize("pixberry_slip",
                            String.format(Locale.ROOT, "Label slip %.0f × %.0f mm", w, h), mils(w), mils(h)))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .setColorMode(PrintAttributes.COLOR_MODE_MONOCHROME)
                        .build();
                    pm.print("Pixberry label", v.createPrintDocumentAdapter("Pixberry label"), attrs);
                    call.resolve();
                }
            });
            printView = view;
            view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }

    private static int mils(double mm) {
        return (int) Math.round(mm / 25.4 * 1000);
    }
}
