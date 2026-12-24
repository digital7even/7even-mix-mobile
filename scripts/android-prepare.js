'use strict';
// Passt das von Capacitor erzeugte Android-Projekt an: App-Icons, Startbild, Versionsnummer.
// Aufruf nach „npx cap add android“: node scripts/android-prepare.js <versionName> <versionCode>
const fs = require('fs');
const path = require('path');

const R = path.join(__dirname, '..');
const RES = path.join(R, 'android', 'app', 'src', 'main', 'res');
const [versionName, versionCode] = process.argv.slice(2);
if (!fs.existsSync(RES)) { console.error('Android-Projekt fehlt – zuerst „npx cap add android“'); process.exit(1); }

// Icons und Farben überschreiben
const copyDir = (src, dst) => { for (const f of fs.readdirSync(src, { withFileTypes: true })) { const s = path.join(src, f.name), d = path.join(dst, f.name);
  if (f.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d); } else fs.copyFileSync(s, d); } };
copyDir(path.join(R, 'resources', 'android', 'res'), RES);

// Startbild: alle splash.png der Vorlage ersetzen
let n = 0;
for (const d of fs.readdirSync(RES)) { const f = path.join(RES, d, 'splash.png'); if (d.startsWith('drawable') && fs.existsSync(f)) { fs.copyFileSync(path.join(R, 'resources', 'android', 'splash.png'), f); n++; } }

// Versionsnummer
const gradle = path.join(R, 'android', 'app', 'build.gradle');
let g = fs.readFileSync(gradle, 'utf8');
if (versionName) g = g.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
if (versionCode) g = g.replace(/versionCode\s+\d+/, `versionCode ${+versionCode}`);
// Fester Signierschlüssel (nur auf GitHub, aus den Secrets): Datei und Passwort kommen über Umgebungsvariablen, nie ins Repo
let signed = false;
if (process.env.ANDROID_KEYSTORE_FILE) {
  if (!/signingConfigs\s*\{/.test(g)) g = g.replace(/(\n\s*buildTypes\s*\{)/, `
    signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_FILE"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias "7evenmix"
            keyPassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
        }
    }$1`);
  g = g.replace(/(buildTypes\s*\{\s*release\s*\{)/, '$1\n            signingConfig signingConfigs.release');
  signed = /signingConfig signingConfigs\.release/.test(g);
  if (!signed) { console.error('Signatur konnte nicht in build.gradle eingetragen werden'); process.exit(1); }
}
fs.writeFileSync(gradle, g);
// Updates: Erlaubnis, eine geladene APK zu installieren (Android fragt beim ersten Mal nach), Zwischenspeicher für den FileProvider freigeben
{ const man = path.join(R, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'); let m = fs.readFileSync(man, 'utf8');
  if (!m.includes('REQUEST_INSTALL_PACKAGES')) m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />');
  fs.writeFileSync(man, m);
  const fp = path.join(R, 'android', 'app', 'src', 'main', 'res', 'xml', 'file_paths.xml'); fs.mkdirSync(path.dirname(fp), { recursive: true });
  fs.writeFileSync(fp, `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
</paths>
`);
  if (!m.includes('.fileprovider')) { console.error('FileProvider fehlt im Manifest'); process.exit(1); } }
// Vollbild: Status- und Navigationsleiste ausblenden (wischen vom Rand holt sie kurz zurück), Kamera-Aussparung mitnutzen
const MA = path.join(R, 'android', 'app', 'src', 'main', 'java', 'de', 'digital7even', 'mix', 'MainActivity.java');
if (!fs.existsSync(MA)) { console.error('MainActivity.java nicht gefunden'); process.exit(1); }
fs.writeFileSync(MA, `package de.digital7even.mix;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaveFolderPlugin.class);
        registerPlugin(SmartSyncPlugin.class);
        registerPlugin(FsPlugin.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        fullscreen();
        // Kein Dehnen/Federn der ganzen Ansicht am Anfang und Ende einer Liste (Android 12+): Kopf- und Navigationsleiste bleiben ruhig
        try { getBridge().getWebView().setOverScrollMode(android.view.View.OVER_SCROLL_NEVER); } catch (Exception e) { }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) fullscreen();
    }

    private void fullscreen() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
`);
// Speicherort wählen: Android-Ordnerauswahl (Storage Access Framework), Berechtigung bleibt für den Ordner erhalten, Datei wird stückweise geschrieben
fs.writeFileSync(path.join(path.dirname(MA), 'SaveFolderPlugin.java'), `package de.digital7even.mix;

import android.app.Activity;
import android.content.Intent;
import android.content.UriPermission;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.UUID;

@CapacitorPlugin(name = "SaveFolder")
public class SaveFolderPlugin extends Plugin {
    private final HashMap<String, OutputStream> streams = new HashMap<>();

    @PluginMethod
    public void pick(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult r) {
        if (call == null) return;
        if (r.getResultCode() != Activity.RESULT_OK || r.getData() == null || r.getData().getData() == null) { call.reject("abgebrochen"); return; }
        Uri u = r.getData().getData();
        try { getContext().getContentResolver().takePersistableUriPermission(u, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION); } catch (Exception e) { }
        JSObject o = new JSObject(); o.put("uri", u.toString()); o.put("name", nameOf(u)); call.resolve(o);
    }

    private String nameOf(Uri tree) {
        try { String id = DocumentsContract.getTreeDocumentId(tree); int k = id.indexOf(':'); String vol = k >= 0 ? id.substring(0, k) : id, p = k >= 0 ? id.substring(k + 1) : "";
            return (vol.equals("primary") ? "Interner Speicher" : vol) + (p.isEmpty() ? "" : "/" + p); } catch (Exception e) { return tree.getLastPathSegment(); }
    }

    @PluginMethod
    public void check(PluginCall call) {
        String t = call.getString("tree", ""); boolean ok = false;
        for (UriPermission p : getContext().getContentResolver().getPersistedUriPermissions()) if (p.getUri().toString().equals(t) && p.isWritePermission()) ok = true;
        JSObject o = new JSObject(); o.put("ok", ok); call.resolve(o);
    }

    @PluginMethod
    public void open(PluginCall call) {
        try {
            Uri tree = Uri.parse(call.getString("tree"));
            Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
            Uri doc = DocumentsContract.createDocument(getContext().getContentResolver(), dir, call.getString("mime", "application/octet-stream"), call.getString("name", "Mix"));
            if (doc == null) { call.reject("Datei konnte nicht angelegt werden"); return; }
            OutputStream os = getContext().getContentResolver().openOutputStream(doc, "w");
            String id = UUID.randomUUID().toString(); streams.put(id, os);
            JSObject o = new JSObject(); o.put("id", id); o.put("uri", doc.toString()); call.resolve(o);
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    @PluginMethod
    public void write(PluginCall call) {
        try { OutputStream os = streams.get(call.getString("id")); if (os == null) { call.reject("Datei ist nicht offen"); return; }
            os.write(Base64.decode(call.getString("data", ""), Base64.DEFAULT)); call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }

    // App-Update: neue APK von GitHub laden und den Android-Installer öffnen (Bibliothek bleibt erhalten, gleicher Schlüssel)
    @PluginMethod
    public void installApk(PluginCall call) {
        final String url = call.getString("url"), name = call.getString("name", "update.apk");
        if (url == null) { call.reject("Keine Adresse"); return; }
        if (android.os.Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            android.content.Intent i = new android.content.Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK); getContext().startActivity(i);
            JSObject r = new JSObject(); r.put("needPermission", true); call.resolve(r); return;
        }
        new Thread(() -> {
            try {
                java.io.File dir = new java.io.File(getContext().getCacheDir(), "updates"); dir.mkdirs();
                java.io.File[] old = dir.listFiles(); if (old != null) for (java.io.File f : old) f.delete();
                java.io.File out = new java.io.File(dir, name.replaceAll("[^A-Za-z0-9._-]", "_"));
                java.net.HttpURLConnection c = null; String u = url;
                for (int hop = 0; hop < 6; hop++) { // GitHub leitet zum Dateispeicher weiter
                    c = (java.net.HttpURLConnection) new java.net.URL(u).openConnection(); c.setInstanceFollowRedirects(false); c.setConnectTimeout(20000); c.setReadTimeout(30000);
                    c.setRequestProperty("User-Agent", "7evenMIX-Mobile"); int code = c.getResponseCode();
                    if (code >= 300 && code < 400) { u = c.getHeaderField("Location"); c.disconnect(); continue; }
                    if (code != 200) throw new Exception("Download fehlgeschlagen (" + code + ")"); break;
                }
                long total = c.getContentLengthLong(), got = 0; int last = -1; byte[] buf = new byte[65536];
                try (java.io.InputStream in = c.getInputStream(); java.io.OutputStream os = new java.io.FileOutputStream(out)) {
                    for (int n; (n = in.read(buf)) > 0; ) { os.write(buf, 0, n); got += n; if (total > 0) { int p = (int) (got * 100 / total); if (p != last) { last = p; JSObject e = new JSObject(); e.put("percent", p); notifyListeners("updateProgress", e); } } }
                }
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                JSObject r = new JSObject(); r.put("started", true); call.resolve(r);
            } catch (Exception e) { call.reject(e.getMessage() == null ? e.toString() : e.getMessage()); }
        }).start();
    }

    @PluginMethod
    public void keepAwake(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> { if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        call.resolve();
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject o = new JSObject();
        try { android.app.ActivityManager am = (android.app.ActivityManager) getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE); android.app.ActivityManager.MemoryInfo mi = new android.app.ActivityManager.MemoryInfo(); am.getMemoryInfo(mi);
            o.put("ramMb", mi.totalMem / 1048576L); o.put("freeMb", mi.availMem / 1048576L); o.put("lowRam", mi.lowMemory); o.put("appLimitMb", am.getMemoryClass()); o.put("appLargeMb", am.getLargeMemoryClass()); } catch (Exception e) { }
        Runtime rt = Runtime.getRuntime(); o.put("javaMb", (rt.totalMemory() - rt.freeMemory()) / 1048576L);
        o.put("android", android.os.Build.VERSION.RELEASE); o.put("sdk", android.os.Build.VERSION.SDK_INT); o.put("model", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
        call.resolve(o);
    }

    @PluginMethod
    public void close(PluginCall call) {
        try { OutputStream os = streams.remove(call.getString("id")); if (os != null) { os.flush(); os.close(); } call.resolve(); } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
    }
}
`);

// SmartSync: PC im WLAN finden, verschlüsselte Nachrichten an den PC schicken, Schlüssel im Android-Schlüsselspeicher, QR-Code scannen
fs.writeFileSync(path.join(path.dirname(MA), 'SmartSyncPlugin.java'), `package de.digital7even.mix;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "SmartSync")
public class SmartSyncPlugin extends Plugin {
    private static final String ALIAS = "7evenmix-smartsync";

    // PC im WLAN suchen: Broadcast an Port 47861, die PCs antworten mit ihren Daten
    @PluginMethod
    public void discover(PluginCall call) {
        final int ms = call.getInt("ms", 1500);
        new Thread(() -> {
            JSArray out = new JSArray(); HashSet<String> seen = new HashSet<>();
            try (DatagramSocket s = new DatagramSocket()) {
                s.setBroadcast(true); s.setSoTimeout(250);
                byte[] q = "7evenMIX?".getBytes(StandardCharsets.UTF_8);
                List<InetAddress> targets = new ArrayList<>(); targets.add(InetAddress.getByName("255.255.255.255"));
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) if (ia.getBroadcast() != null) targets.add(ia.getBroadcast());
                }
                long end = System.currentTimeMillis() + ms, next = 0; byte[] buf = new byte[2048];
                while (System.currentTimeMillis() < end) {
                    if (System.currentTimeMillis() >= next) { for (InetAddress a : targets) { try { s.send(new DatagramPacket(q, q.length, a, 47861)); } catch (Exception e) { } } next = System.currentTimeMillis() + 500; }
                    try { DatagramPacket p = new DatagramPacket(buf, buf.length); s.receive(p);
                        String host = p.getAddress().getHostAddress(), txt = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                        if (seen.add(host)) { JSObject o = new JSObject(); o.put("host", host); o.put("info", txt); out.put(o); }
                    } catch (SocketTimeoutException e) { }
                }
            } catch (Exception e) { }
            JSObject r = new JSObject(); r.put("list", out); call.resolve(r);
        }).start();
    }

    // Anfrage an den PC (POST mit JSON); der Inhalt ist bereits verschlüsselt
    @PluginMethod
    public void post(PluginCall call) {
        final String url = call.getString("url"), body = call.getString("body", "{}"); final int to = call.getInt("timeout", 20000);
        if (url == null || !url.startsWith("http://")) { call.reject("Ungültige Adresse"); return; }
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection(); c.setConnectTimeout(Math.min(to, 5000)); c.setReadTimeout(to);
                c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json");
                byte[] b = body.getBytes(StandardCharsets.UTF_8); c.setFixedLengthStreamingMode(b.length);
                try (OutputStream os = c.getOutputStream()) { os.write(b); }
                int code = c.getResponseCode(); InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); if (in != null) { byte[] buf = new byte[65536]; for (int n; (n = in.read(buf)) > 0; ) bo.write(buf, 0, n); in.close(); }
                JSObject r = new JSObject(); r.put("status", code); r.put("body", new String(bo.toByteArray(), StandardCharsets.UTF_8)); call.resolve(r);
            } catch (Exception e) { call.reject("offline"); }
            finally { if (c != null) c.disconnect(); }
        }).start();
    }

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null);
        if (ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return g.generateKey();
    }
    private SharedPreferences prefs() { return getContext().getSharedPreferences("smartsync", Context.MODE_PRIVATE); }

    // Geheimnis ablegen: mit einem Schlüssel aus dem Android-Schlüsselspeicher verschlüsselt (verlässt das Gerät nie)
    @PluginMethod
    public void secretPut(PluginCall call) {
        try { Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key());
            byte[] ct = c.doFinal(call.getString("v", "").getBytes(StandardCharsets.UTF_8));
            prefs().edit().putString("k_" + call.getString("k"), Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(ct, Base64.NO_WRAP)).apply(); call.resolve();
        } catch (Exception e) { call.reject("Schlüsselspeicher nicht verfügbar"); }
    }
    @PluginMethod
    public void secretGet(PluginCall call) {
        JSObject r = new JSObject();
        try { String s = prefs().getString("k_" + call.getString("k"), null);
            if (s != null) { String[] p = s.split(":"); Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
                r.put("v", new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8)); }
        } catch (Exception e) { }
        call.resolve(r);
    }
    @PluginMethod
    public void secretDel(PluginCall call) { prefs().edit().remove("k_" + call.getString("k")).apply(); call.resolve(); }

    // QR-Code vom PC scannen (Google-Scanner, braucht keine Kamera-Berechtigung der App)
    @PluginMethod
    public void scan(PluginCall call) {
        try {
            GmsBarcodeScannerOptions o = new GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build();
            GmsBarcodeScanner sc = GmsBarcodeScanning.getClient(getActivity(), o);
            sc.startScan()
                .addOnSuccessListener(b -> { JSObject r = new JSObject(); r.put("text", b.getRawValue()); call.resolve(r); })
                .addOnCanceledListener(() -> { JSObject r = new JSObject(); r.put("cancel", true); call.resolve(r); })
                .addOnFailureListener(e -> call.reject("Scanner nicht verfügbar"));
        } catch (Exception e) { call.reject("Scanner nicht verfügbar"); }
    }
}
`);
// Scanner (Google Play-Dienste) und unverschlüsseltes HTTP im WLAN (die Inhalte sind selbst verschlüsselt)
{ let g2 = fs.readFileSync(gradle, 'utf8'); if (!g2.includes('play-services-code-scanner')) g2 = g2.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.android.gms:play-services-code-scanner:16.1.0'"); fs.writeFileSync(gradle, g2);
  const man = path.join(R, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'); let m = fs.readFileSync(man, 'utf8');
  if (!m.includes('usesCleartextTraffic')) m = m.replace(/<application\b/, '<application android:usesCleartextTraffic="true"');
  if (!m.includes('ACCESS_WIFI_STATE')) m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />');
  if (!m.includes('android.permission.INTERNET')) m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.INTERNET" />');
  fs.writeFileSync(man, m); }

// Dateibrowser: Zugriff auf alle Ordner (Android „Zugriff auf alle Dateien“), Ordner auflisten und anlegen, Dateien direkt schreiben
fs.writeFileSync(path.join(path.dirname(MA), 'FsPlugin.java'), `package de.digital7even.mix;

import android.Manifest;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.UUID;

@CapacitorPlugin(name = "Fs")
public class FsPlugin extends Plugin {
    private final HashMap<String, OutputStream> outs = new HashMap<>();
    private final HashMap<String, File> files = new HashMap<>();
    private final HashMap<String, Uri> pend = new HashMap<>();

    private boolean all() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return getContext().checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject r = new JSObject(); r.put("all", all()); r.put("api", Build.VERSION.SDK_INT);
        JSArray roots = new JSArray(); String main = Environment.getExternalStorageDirectory().getAbsolutePath();
        try { for (File f : getContext().getExternalFilesDirs(null)) { if (f == null) continue; String p = f.getAbsolutePath(); int i = p.indexOf("/Android/data/");
            if (i > 0) { JSObject o = new JSObject(); String root = p.substring(0, i); o.put("path", root); o.put("primary", root.equals(main)); roots.put(o); } } } catch (Exception e) { }
        if (roots.length() == 0) { JSObject o = new JSObject(); o.put("path", main); o.put("primary", true); roots.put(o); }
        r.put("roots", roots); call.resolve(r);
    }

    @PluginMethod
    public void grant(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                try { getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + getContext().getPackageName()))); }
                catch (Exception e) { getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)); }
            } else ActivityCompat.requestPermissions(getActivity(), new String[] { Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE }, 7707);
            call.resolve();
        } catch (Exception e) { call.reject("Einstellungen nicht erreichbar"); }
    }

    @PluginMethod
    public void list(PluginCall call) {
        File d = new File(call.getString("path", "")); File[] l = d.listFiles();
        if (l == null) { call.reject("Kein Zugriff auf diesen Ordner"); return; }
        Arrays.sort(l, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
        JSArray dirs = new JSArray(), fl = new JSArray();
        for (File f : l) { JSObject o = new JSObject(); o.put("name", f.getName());
            if (f.isDirectory()) { String[] k = f.list(); o.put("n", k == null ? 0 : k.length); dirs.put(o); } else { o.put("size", f.length()); fl.put(o); } }
        JSObject r = new JSObject(); r.put("path", d.getAbsolutePath()); r.put("dirs", dirs); r.put("files", fl); r.put("canWrite", d.canWrite()); call.resolve(r);
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        String n = call.getString("name", "").replaceAll("[\\\\\\\\/:*?\\"<>|]", "_").trim();
        if (n.isEmpty() || n.startsWith(".")) { call.reject("Ungültiger Name"); return; }
        File d = new File(call.getString("path", ""), n);
        if (d.isDirectory() || d.mkdirs()) { JSObject r = new JSObject(); r.put("path", d.getAbsolutePath()); call.resolve(r); } else call.reject("Ordner konnte nicht angelegt werden");
    }

    @PluginMethod
    public void check(PluginCall call) {
        File d = new File(call.getString("path", "")); JSObject r = new JSObject(); r.put("ok", all() && d.isDirectory() && d.canWrite()); call.resolve(r);
    }

    @PluginMethod
    public void open(PluginCall call) {
        try {
            File d = new File(call.getString("path", "")); if (!d.isDirectory()) d.mkdirs();
            String name = call.getString("name", "Datei").replaceAll("[\\\\\\\\/:*?\\"<>|]", "_"); int dot = name.lastIndexOf('.');
            String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
            File f = new File(d, name); for (int k = 2; f.exists(); k++) f = new File(d, stem + " (" + k + ")" + ext);
            String id = UUID.randomUUID().toString(); outs.put(id, new FileOutputStream(f)); files.put(id, f);
            JSObject r = new JSObject(); r.put("id", id); r.put("name", f.getName()); call.resolve(r);
        } catch (Exception e) { call.reject("Datei konnte nicht angelegt werden: " + e.getMessage()); }
    }

    // In die Galerie: Bilder nach Bilder/<Album>, Videos nach Filme/<Album> (ab Android 10 über MediaStore, davor als Datei)
    @PluginMethod
    public void galOpen(PluginCall call) {
        try {
            String name = call.getString("name", "Datei").replaceAll("[\\\\\\\\/:*?\\"<>|]", "_"), mime = call.getString("mime", "image/jpeg"), album = call.getString("album", "7evenMIX").replaceAll("[\\\\\\\\/:*?\\"<>|]", "_");
            boolean video = mime.startsWith("video"); String id = UUID.randomUUID().toString();
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, name); v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, (video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES) + "/" + album); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri coll = video ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) : MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                Uri u = getContext().getContentResolver().insert(coll, v); if (u == null) { call.reject("Galerie nicht verfügbar"); return; }
                outs.put(id, getContext().getContentResolver().openOutputStream(u)); pend.put(id, u);
            } else {
                File d = new File(Environment.getExternalStoragePublicDirectory(video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES), album); d.mkdirs();
                int dot = name.lastIndexOf('.'); String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
                File f = new File(d, name); for (int k = 2; f.exists(); k++) f = new File(d, stem + " (" + k + ")" + ext);
                outs.put(id, new FileOutputStream(f)); files.put(id, f);
            }
            JSObject r = new JSObject(); r.put("id", id); call.resolve(r);
        } catch (Exception e) { call.reject("Speichern in der Galerie fehlgeschlagen: " + e.getMessage()); }
    }

    @PluginMethod
    public void write(PluginCall call) {
        OutputStream o = outs.get(call.getString("id", "")); if (o == null) { call.reject("Datei nicht offen"); return; }
        try { o.write(Base64.decode(call.getString("data", ""), Base64.NO_WRAP)); call.resolve(); } catch (Exception e) { call.reject("Schreiben fehlgeschlagen: " + e.getMessage()); }
    }

    @PluginMethod
    public void close(PluginCall call) {
        String id = call.getString("id", ""); OutputStream o = outs.remove(id); File f = files.remove(id); Uri u = pend.remove(id);
        try { if (o != null) o.close(); } catch (Exception e) { }
        if (u != null) { try { ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); getContext().getContentResolver().update(u, v, null, null); } catch (Exception e) { } }
        if (f != null) MediaScannerConnection.scanFile(getContext(), new String[] { f.getAbsolutePath() }, null, null); // sofort in Musik-, Galerie- und Datei-Apps sichtbar
        JSObject r = new JSObject(); r.put("path", f != null ? f.getAbsolutePath() : ""); call.resolve(r);
    }
}
`);
{ const man = path.join(R, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'); let m = fs.readFileSync(man, 'utf8');
  if (!m.includes('MANAGE_EXTERNAL_STORAGE')) m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />\n    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />\n    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />');
  if (!m.includes('requestLegacyExternalStorage')) m = m.replace(/<application\b/, '<application android:requestLegacyExternalStorage="true"');
  fs.writeFileSync(man, m); }
console.log(`Android angepasst: Vollbild, Icons, ${n} Startbilder, Version ${versionName || '-'} (${versionCode || '-'}), ${signed ? 'fester Schlüssel' : 'Test-Schlüssel'}`);
