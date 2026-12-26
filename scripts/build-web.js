'use strict';
// Baut die Web-Oberfläche für Android: dist/index.html mit eingebettetem Kern, Analyse-Worker und Audio-Worklet.
const fs = require('fs');
const path = require('path');

const R = path.join(__dirname, '..');
const CORE = path.join(R, 'core');
const DIST = path.join(R, 'dist');
// Reihenfolge wie im Desktop-Projekt: spätere Dateien nutzen frühere
const CORE_FILES = ['util.js', 'model.js', 'layout.js', 'order.js', 'podcast.js', 'tags.js', 'dsp.js', 'engine.js', 'store.js', 'library.js', 'id3.js', 'tagedit.js', 'smartsync.js'];
const read = f => { const t = fs.readFileSync(f, 'utf8'); if (t.includes('</script')) throw new Error(path.relative(R, f) + ' darf kein </script enthalten'); return t; };

const core = CORE_FILES.map(f => '// ===== core/' + f + ' =====\n' + read(path.join(CORE, f))).join('\n');
const worker = read(path.join(CORE, 'vendor', 'signalsmith-stretch.js')) + '\n' + read(path.join(CORE, 'analysis.js'));
const worklet = read(path.join(CORE, 'worklet.js'));
const lock = JSON.parse(fs.readFileSync(path.join(R, 'core.lock'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(R, 'package.json'), 'utf8'));
const icon = 'data:image/png;base64,' + fs.readFileSync(path.join(R, 'assets', 'icon-white-256.png')).toString('base64');

const I18N = require('./i18n');
let src = fs.readFileSync(path.join(R, 'src', 'index.src.html'), 'utf8');
for (const k of ['/*CORE*/', '/*WORKER*/', '/*WORKLET*/']) if (src.split(k).length !== 2) throw new Error('index.src.html braucht genau eine Stelle ' + k);
src = src.replace('/*CORE*/', () => core);
// Englische Fassung beim Bauen: Wörterbuch Deutsch<TAB>English (src/lang/en.tsv), Quelltext bleibt deutsch
const dict = {};
for (const l of fs.readFileSync(path.join(R, 'src', 'lang', 'en.tsv'), 'utf8').split(/\r?\n/)) { if (!l || l.startsWith('#')) continue; const i = l.indexOf('\t'); if (i > 0) dict[l.slice(0, i)] = l.slice(i + 1); }
const missing = new Set();
const en = (t, kind) => I18N.translate(t, kind, dict, missing, x => x.replace(/“/g, '”').replace(/„/g, '“'));
const SRC_LANG = "const UI_LANG = 'de';";
if (!src.includes(SRC_LANG)) throw new Error('UI_LANG fehlt in index.src.html');
const page = (h, w, wl) => h.replace('/*WORKER*/', () => w).replace('/*WORKLET*/', () => wl)
  .split('/*ICON*/').join(icon).split('/*VERSION*/').join(pkg.version).split('/*CORECOMMIT*/').join(lock.commit.slice(0, 7));
const html = page(src, worker, worklet);
const htmlEn = page(en(src.replace(SRC_LANG, "const UI_LANG = 'en';"), 'html'), en(worker, 'js'), en(worklet, 'js')).replace('<html lang="de">', '<html lang="en">');

// Jedes Skript muss gültiges JavaScript sein – in beiden Sprachen
const vm = require('vm');
for (const [name, h] of [['index.html', html], ['index.en.html', htmlEn]]) { const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g; let m, k = 0;
  while ((m = re.exec(h))) { k++; try { new vm.Script(m[2], { filename: name + ' #' + k }); } catch (e) { console.error(`Fehler: ${name}, Skript ${k}: ${e.message}`); process.exit(1); } } }

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'fonts'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'index.html'), html);
fs.writeFileSync(path.join(DIST, 'index.en.html'), htmlEn);
for (const f of fs.readdirSync(path.join(R, 'assets', 'fonts'))) if (f.endsWith('.ttf')) fs.copyFileSync(path.join(R, 'assets', 'fonts', f), path.join(DIST, 'fonts', f));
// MP3-Encoder mitliefern (sonst lädt die App ihn beim Export aus dem Netz)
const lame = path.join(R, 'node_modules', 'lamejs', 'lame.min.js');
fs.mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
if (fs.existsSync(lame)) fs.copyFileSync(lame, path.join(DIST, 'vendor', 'lame.min.js'));
else console.warn('Hinweis: lamejs nicht installiert – MP3-Export lädt den Encoder dann aus dem Netz.');
if (missing.size) console.warn(`Hinweis: ${missing.size} Texte ohne englische Übersetzung (node scripts/build-web.js --missing zeigt sie)`);
if (process.argv.includes('--missing') || process.argv.includes('--strict')) for (const t of missing) console.log('  ' + t);
if (process.argv.includes('--strict') && missing.size) { console.error(`Fehler: ${missing.size} Texte ohne englische Übersetzung (src/lang/en.tsv ergänzen)`); process.exit(1); }
console.log('Web-Oberfläche gebaut: dist/index.html', (html.length / 1024).toFixed(0) + ' KB, Kern ' + lock.commit.slice(0, 7));
