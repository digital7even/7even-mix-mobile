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
