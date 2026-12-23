'use strict';
// Baut die Web-Oberfläche für Android: dist/index.html mit eingebettetem Kern, Analyse-Worker und Audio-Worklet.
const fs = require('fs');
const path = require('path');

const R = path.join(__dirname, '..');
const CORE = path.join(R, 'core');
const DIST = path.join(R, 'dist');
// Reihenfolge wie im Desktop-Projekt: spätere Dateien nutzen frühere
const CORE_FILES = ['util.js', 'model.js', 'layout.js', 'order.js', 'podcast.js', 'tags.js', 'dsp.js', 'engine.js', 'store.js', 'library.js', 'id3.js'];
const read = f => { const t = fs.readFileSync(f, 'utf8'); if (t.includes('</script')) throw new Error(path.relative(R, f) + ' darf kein </script enthalten'); return t; };

const core = CORE_FILES.map(f => '// ===== core/' + f + ' =====\n' + read(path.join(CORE, f))).join('\n');
const worker = read(path.join(CORE, 'vendor', 'signalsmith-stretch.js')) + '\n' + read(path.join(CORE, 'analysis.js'));
const worklet = read(path.join(CORE, 'worklet.js'));
const lock = JSON.parse(fs.readFileSync(path.join(R, 'core.lock'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(R, 'package.json'), 'utf8'));
const icon = 'data:image/png;base64,' + fs.readFileSync(path.join(R, 'assets', 'icon-white-256.png')).toString('base64');

let html = fs.readFileSync(path.join(R, 'src', 'index.src.html'), 'utf8');
for (const k of ['/*CORE*/', '/*WORKER*/', '/*WORKLET*/']) if (html.split(k).length !== 2) throw new Error('index.src.html braucht genau eine Stelle ' + k);
html = html.replace('/*CORE*/', () => core).replace('/*WORKER*/', () => worker).replace('/*WORKLET*/', () => worklet)
  .split('/*ICON*/').join(icon).split('/*VERSION*/').join(pkg.version).split('/*CORECOMMIT*/').join(lock.commit.slice(0, 7));

// Jedes Skript muss gültiges JavaScript sein
const vm = require('vm'); const re = /<script(\s[^>]*)?>([\s\S]*?)<\/script>/g; let m, k = 0;
while ((m = re.exec(html))) { k++; if (/type="text\/plain"/.test(m[1] || '')) { try { new vm.Script(m[2]); } catch (e) { console.error('Fehler in eingebettetem Skript ' + k + ': ' + e.message); process.exit(1); } continue; }
  try { new vm.Script(m[2], { filename: 'index.html #' + k }); } catch (e) { console.error('Fehler in Skript ' + k + ': ' + e.message); process.exit(1); } }

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(path.join(DIST, 'fonts'), { recursive: true });
fs.writeFileSync(path.join(DIST, 'index.html'), html);
for (const f of fs.readdirSync(path.join(R, 'assets', 'fonts'))) if (f.endsWith('.ttf')) fs.copyFileSync(path.join(R, 'assets', 'fonts', f), path.join(DIST, 'fonts', f));
// MP3-Encoder mitliefern (sonst lädt die App ihn beim Export aus dem Netz)
const lame = path.join(R, 'node_modules', 'lamejs', 'lame.min.js');
fs.mkdirSync(path.join(DIST, 'vendor'), { recursive: true });
if (fs.existsSync(lame)) fs.copyFileSync(lame, path.join(DIST, 'vendor', 'lame.min.js'));
else console.warn('Hinweis: lamejs nicht installiert – MP3-Export lädt den Encoder dann aus dem Netz.');
console.log('Web-Oberfläche gebaut: dist/index.html', (html.length / 1024).toFixed(0) + ' KB, Kern ' + lock.commit.slice(0, 7));
