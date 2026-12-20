'use strict';
// Übernimmt den gemeinsamen Kern aus dem Desktop-Projekt: kopiert <desktop>/src/core nach core/
// und hält in core.lock fest, aus welchem Commit er stammt. Der Kern wird hier nie bearbeitet.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const desk = process.argv[2];
if (!desk) { console.error('Aufruf: node scripts/update-core.js <Pfad zum 7even-mix-Ordner>'); process.exit(1); }
const src = path.join(desk, 'src', 'core');
if (!fs.existsSync(src)) { console.error('Kein src/core gefunden in ' + desk); process.exit(1); }
const dirty = execFileSync('git', ['-C', desk, 'status', '--porcelain', '--', 'src/core'], { encoding: 'utf8' }).trim();
if (dirty) { console.error('src/core hat dort nicht eingecheckte Änderungen. Erst committen.'); process.exit(1); }
const commit = execFileSync('git', ['-C', desk, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

const dst = path.join(__dirname, '..', 'core');
fs.rmSync(dst, { recursive: true, force: true });
fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src).filter(f => f.endsWith('.js')).sort();
for (const f of files) fs.copyFileSync(path.join(src, f), path.join(dst, f));
fs.writeFileSync(path.join(__dirname, '..', 'core.lock'), JSON.stringify({ repo: 'digital7even/7even-mix', commit, files }, null, 2) + '\n');
console.log(`Kern übernommen: ${files.length} Dateien aus ${commit.slice(0, 7)}`);
