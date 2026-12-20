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
fs.writeFileSync(gradle, g);
console.log(`Android angepasst: Icons, ${n} Startbilder, Version ${versionName || '-'} (${versionCode || '-'})`);
