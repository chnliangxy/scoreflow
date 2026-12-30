package app.puyefolio.piano;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.*;
import android.bluetooth.le.*;
import android.content.pm.PackageManager;
import android.media.midi.*;
import android.os.*;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** All device ownership changes run on the UI thread. Only the selected
 * instrument's output is connected; never transmit to a piano. */
public final class PianoMidi {
    static final int REQUEST = 104;
    private final Activity activity;
    private final WebView web;
    private final String origin;
    private final MidiManager manager;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Map<String,BluetoothDevice> nearby = new LinkedHashMap<>();
    private int token, permissionToken, deviceId = -1, nextBleId;
    private boolean visible, listing;
    private MidiDevice opened;
    private MidiOutputPort port;
    private BluetoothLeScanner scanner;
    private ScanCallback callback;
    private final MidiManager.DeviceCallback devices = new MidiManager.DeviceCallback() {
        @Override public void onDeviceAdded(MidiDeviceInfo info) { if (listing) publish(); }
        @Override public void onDeviceRemoved(MidiDeviceInfo info) {
            if (listing) publish();
            else if (deviceId == info.getId()) error("MIDI 已断开，请重新连接设备");
        }
    };

    private final MidiManager.DeviceCallback umpDevices = new MidiManager.DeviceCallback() {
        @Override public void onDeviceAdded(MidiDeviceInfo info) { devices.onDeviceAdded(info); }
        @Override public void onDeviceRemoved(MidiDeviceInfo info) { devices.onDeviceRemoved(info); }
    };

    private java.util.List<MidiDeviceInfo> inputs() {
        java.util.List<MidiDeviceInfo> all = new java.util.ArrayList<>();
        Collections.addAll(all, manager.getDevices());
        if (Build.VERSION.SDK_INT >= 33) all.addAll(manager.getDevicesForTransport(
            MidiManager.TRANSPORT_UNIVERSAL_MIDI_PACKETS));
        return all;
    }

    PianoMidi(Activity a, WebView w, String index) {
        activity = a;
        web = w;
        origin = index;
        manager = a.getSystemService(MidiManager.class);
        if (manager != null) {
            manager.registerDeviceCallback(devices, ui);
            if (Build.VERSION.SDK_INT >= 33) manager.registerDeviceCallback(
                MidiManager.TRANSPORT_UNIVERSAL_MIDI_PACKETS, ui::post, umpDevices);
        }
    }

    private boolean active(int id) {
        return visible && id > 0 && token == id && origin.equals(web.getUrl());
    }
    private void emit(int id, String type, String payload, long ms) {
        if (active(id)) web.evaluateJavascript("window.__folioMidi?.(" + id + ",'" + type + "',"
            + JSONObject.quote(payload) + "," + ms + ")", null);
    }
    private void error(String message) {
        emit(token, "error", message, 0);
        clear();
    }

    private void publish() {
        if (!active(token) || !listing) return;
        JSONArray ports = new JSONArray();
        try {
            for (MidiDeviceInfo info : inputs()) {
                String kind = info.getType() == MidiDeviceInfo.TYPE_USB ? "usb" :
                    info.getType() == MidiDeviceInfo.TYPE_BLUETOOTH ? "ble" : "system";
                String name = info.getProperties().getString(MidiDeviceInfo.PROPERTY_NAME, "MIDI " + info.getId());
                if (Build.VERSION.SDK_INT >= 33 && info.getDefaultProtocol() != MidiDeviceInfo.PROTOCOL_UNKNOWN)
                    name += " · UMP";
                for (MidiDeviceInfo.PortInfo p : info.getPorts()) {
                    if (p.getType() != MidiDeviceInfo.PortInfo.TYPE_OUTPUT) continue;
                    String label = name + (info.getOutputPortCount() > 1 ?
                        " · " + (p.getPortNumber()+1) + " " + p.getName() : "");
                    ports.put(new JSONObject().put("id",info.getId()+":"+p.getPortNumber())
                        .put("name",label).put("kind",kind));
                }
            }
            int i = 0;
            for (Map.Entry<String,BluetoothDevice> e : nearby.entrySet()) {
                String name = e.getValue().getName();
                ports.put(new JSONObject().put("id",e.getKey()).put("kind","ble")
                    .put("name",(name == null ? "BLE MIDI" : name) + " · " + (++i)));
            }
            emit(token,"ports",ports.toString(),0);
        } catch (Exception e) { error("读取 MIDI 设备失败，请检查应用权限"); }
    }

    @JavascriptInterface public void scan(int id, boolean bluetooth) {
        ui.post(() -> {
            if (!visible || !origin.equals(web.getUrl())) return;
            clear();
            token = id;
            listing = true;
            nearby.clear();
            if (manager == null) { error("本机没有 Android MIDI 服务"); return; }
            publish();
            if (!bluetooth || !active(id)) return;
            String[] permissions = Build.VERSION.SDK_INT >= 31 ?
                new String[]{Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_CONNECT} :
                new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
            for (String p : permissions) {
                if (activity.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
                    permissionToken = id;
                    activity.requestPermissions(permissions, REQUEST);
                    return;
                }
            }
            beginScan(id);
        });
    }

    void permissionResult(int[] results) {
        if (!active(permissionToken)) return;
        boolean ok = results.length > 0;
        for (int result : results) ok &= result == PackageManager.PERMISSION_GRANTED;
        if (ok) beginScan(permissionToken);
        else showPermissionHelp();
    }

    private void showPermissionHelp() {
        String permission = Build.VERSION.SDK_INT >= 31 ? "附近的设备" : "位置信息";
        error("请在系统设置中打开「自由钢琴谱 → 权限」，允许使用「" + permission + "」，然后返回刷新。");
    }

    private void beginScan(int id) { beginScan(id, true); }

    private void beginScan(int id, boolean filtered) {
        try {
            BluetoothManager service = activity.getSystemService(BluetoothManager.class);
            BluetoothAdapter adapter = service == null ? null : service.getAdapter();
            if (adapter == null || !adapter.isEnabled()) { error("请先开启设备蓝牙"); return; }
            if (Build.VERSION.SDK_INT >= 28 && Build.VERSION.SDK_INT < 31 &&
                !activity.getSystemService(android.location.LocationManager.class).isLocationEnabled()) {
                error("请在系统设置中开启「定位服务」，然后返回刷新，重新搜索蓝牙钢琴。"); return;
            }
            scanner = adapter.getBluetoothLeScanner();
            if (scanner == null) { error("蓝牙扫描器不可用，请重新开启蓝牙"); return; }
            ScanFilter filter = new ScanFilter.Builder().setServiceUuid(
                ParcelUuid.fromString("03b80e5a-ede8-4b33-a751-6ce34ec4c700")).build();
            callback = new ScanCallback() {
                @Override public void onScanResult(int type, ScanResult result) {
                    if (!active(id) || callback != this) return;
                    if (!filtered && !filter.matches(result)) return;
                    BluetoothDevice d = result.getDevice();
                    if (!nearby.containsValue(d)) {
                        nearby.put("ble:"+(++nextBleId),d);
                        publish();
                    }
                }
                @Override public void onScanFailed(int code) {
                    if (!active(id) || callback != this) return;
                    if (filtered && code >= 2 && code <= 5) {
                        stopScan();
                        beginScan(id, false);
                    } else error("蓝牙扫描失败（Android " + code + "），请稍后重试");
                }
            };
            ScanCallback current = callback;
            scanner.startScan(filtered ? Collections.singletonList(filter) : null, new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),callback);
            ui.postDelayed(() -> { if (active(id) && callback == current) { stopScan(); emit(id,"done","",0); } },12000);
        } catch (SecurityException e) { showPermissionHelp(); }
        catch (RuntimeException e) { error("无法扫描蓝牙 MIDI（" + e.getClass().getSimpleName() + "）"); }
    }

    @JavascriptInterface public void open(int id, String key) {
        ui.post(() -> {
            if (!visible || !origin.equals(web.getUrl())) return;
            clear();
            token = id;
            try {
                BluetoothDevice d = nearby.get(key);
                if (d != null) {
                    manager.openBluetoothDevice(d, device -> connect(id, device, 0), ui);
                    return;
                }
                for (MidiDeviceInfo info : inputs()) {
                    for (int i=0; i<info.getOutputPortCount(); i++) {
                        if (!key.equals(info.getId()+":"+i)) continue;
                        final int index = i;
                        manager.openDevice(info, device -> connect(id,device,index),ui);
                        return;
                    }
                }
                error("设备已离线，请重新选择 MIDI 端口");
            } catch (RuntimeException e) { error("无法打开 MIDI 设备，请检查连接和权限"); }
        });
    }

    private void connect(int id, MidiDevice device, int index) {
        if (!active(id)) {
            if (device != null) try { device.close(); } catch (IOException ignored) {}
            return;
        }
        if (device == null) { error("MIDI 连接失败，请检查设备是否已被占用"); return; }
        opened = device;
        try {
            deviceId = device.getInfo().getId();
            port = device.openOutputPort(index);
            if (port == null) { error("无法打开设备的 MIDI 输出端口"); return; }
            final boolean ump = Build.VERSION.SDK_INT >= 33 &&
                device.getInfo().getDefaultProtocol() != MidiDeviceInfo.PROTOCOL_UNKNOWN;
            port.connect(new MidiReceiver() {
                @Override public void onSend(byte[] data, int offset, int count, long timestamp) {
                    if (count == 1 && (data[offset] & 255) >= 248) return;
                    long ms = (timestamp > 0 ? timestamp : System.nanoTime()) / 1000000;
                    String packet = Base64.encodeToString(data,offset,count,Base64.NO_WRAP);
                    ui.post(() -> emit(id,ump ? "ump" : "bytes",packet,ms));
                }
            });
            emit(id,"ready","",0);
        } catch (RuntimeException e) { error("MIDI 端口连接中断"); }
    }

    @JavascriptInterface public void stop(int id) { ui.post(() -> { if (id == token) clear(); }); }
    private void stopScan() {
        if (scanner != null && callback != null) try { scanner.stopScan(callback); } catch (RuntimeException ignored) {}
        callback = null;
        scanner = null;
    }
    private void clear() {
        token = 0;
        listing = false;
        deviceId = -1;
        stopScan();
        if (port != null) try { port.close(); } catch (IOException ignored) {}
        if (opened != null) try { opened.close(); } catch (IOException ignored) {}
        port = null;
        opened = null;
    }
    void resume() { visible = true; }
    void background() { visible = false; clear(); }
    void destroy() {
        background();
        if (manager != null) manager.unregisterDeviceCallback(devices);
        if (manager != null && Build.VERSION.SDK_INT >= 33) manager.unregisterDeviceCallback(umpDevices);
    }
}
