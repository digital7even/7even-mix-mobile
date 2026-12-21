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
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        fullscreen();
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
console.log(`Android angepasst: Vollbild, Icons, ${n} Startbilder, Version ${versionName || '-'} (${versionCode || '-'}), ${signed ? 'fester Schlüssel' : 'Test-Schlüssel'}`);
