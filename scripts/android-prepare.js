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
console.log(`Android angepasst: Vollbild, Icons, ${n} Startbilder, Version ${versionName || '-'} (${versionCode || '-'}), ${signed ? 'fester Schlüssel' : 'Test-Schlüssel'}`);
