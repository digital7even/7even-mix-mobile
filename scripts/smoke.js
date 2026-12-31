// Selbsttest vor dem Bauen der APK: lädt die fertige Web-Oberfläche in Chrome (Handy-Größe),
// importiert drei kurze Test-Tracks (erzeugte Klicks, keine echte Musik), wartet auf die Analyse
// und geht alle Seiten und wichtigen Fenster durch – auf Deutsch und Englisch, hoch und quer.
// Jeder JavaScript-Fehler auf der Seite lässt den Test (und damit den Build) scheitern.
// Aufruf: node scripts/smoke.js   (braucht playwright-core und Chrome; CHROME=… setzt den Pfad)
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
let pw; try { pw = require('playwright-core'); } catch { pw = require(process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright'); }
const DIST = path.join(__dirname, '..', 'dist');
const CHROME = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(f => fs.existsSync(f));

// Test-Track: Kick-ähnliche Klicks im festen Tempo, 24 Sekunden, Mono-WAV
function wav(bpm) {
  const sr = 22050, n = sr * 24, d = Buffer.alloc(44 + n * 2), beat = 60 / bpm * sr;
  d.write('RIFF', 0); d.writeUInt32LE(36 + n * 2, 4); d.write('WAVEfmt ', 8); d.writeUInt32LE(16, 16); d.writeUInt16LE(1, 20); d.writeUInt16LE(1, 22);
  d.writeUInt32LE(sr, 24); d.writeUInt32LE(sr * 2, 28); d.writeUInt16LE(2, 32); d.writeUInt16LE(16, 34); d.write('data', 36); d.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const ph = i % beat, k = ph < sr * 0.12 ? Math.sin(2 * Math.PI * (60 + 90 * Math.exp(-ph / 300)) * ph / sr) * Math.exp(-ph / 1800) : 0, hat = (i + beat / 2) % beat < 300 ? (Math.random() - .5) * .2 : 0;
    d.writeInt16LE(Math.round(Math.max(-1, Math.min(1, k * .9 + hat)) * 32000), 44 + i * 2); }
  return d;
}

const server = http.createServer((q, r) => { const f = path.join(DIST, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });

(async () => {
  if (!CHROME) throw new Error('Chrome nicht gefunden (CHROME setzen)');
  await new Promise(ok => server.listen(0, '127.0.0.1', ok)); const base = `http://127.0.0.1:${server.address().port}/`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), '7m-smoke-')), files = [150, 152, 155].map((b, i) => { const f = path.join(tmp, `Testtrack ${i + 1}.wav`); fs.writeFileSync(f, wav(b)); return f; });
  const fails = [], ok = [];
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'] });
  for (const lang of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort()); // kein Netz: Update-Prüfung u. ä. laufen ins Leere
    const p = await ctx.newPage(); p.setDefaultTimeout(8000);
    p.on('pageerror', e => fails.push(`${lang}: ${e.message}`));
    const step = async (name, fn) => { try { await fn(); ok.push(`${lang} ${name}`); } catch (e) { fails.push(`${lang} ${name}: ${e.message.split('\n')[0]}`); } };
    const go = v => p.evaluate(v => window.__app.go(v), v);
    await step('laden', async () => { await p.goto(base + 'index.html'); await p.evaluate(l => localStorage.setItem('lang7', l), lang); await p.goto(base + (lang === 'en' ? 'index.en.html' : 'index.html') + '?smoke=1'); await p.waitForFunction(() => window.__app && window.__app.S, null, { timeout: 15000 }); });
    for (const v of ['start', 'tracks', 'grid', 'order', 'mix']) await step('leer ' + v, async () => { await go(v); await p.waitForTimeout(400); });
    await step('import', async () => { await go('tracks'); await p.setInputFiles('#file', files);
      await p.waitForFunction(() => window.__app.S.tracks.length === 3 && window.__app.S.tracks.every(t => t.bpm && t.wave), null, { timeout: 120000 }); });
    await step('track-fenster', async () => { const r = await (await p.$('#v-tracks .row')).boundingBox(); // lange drücken = auswählen, dann „Infos“
      await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.down(); await p.waitForTimeout(800); await p.mouse.up();
      await p.click('#selbar [data-s="more"]'); await p.click('.sheet-bg [data-a="info"]'); await p.waitForSelector('[data-a="edit"]'); });
    await step('bearbeiten', async () => { await p.click('[data-a="edit"]'); await p.fill('[data-k="title"]', 'Smoke Title'); await p.fill('[data-k="album"]', 'Smoke Album'); await p.click('[data-a="ok"]');
      await p.waitForFunction(() => window.__app.S.tracks.some(t => t.title === 'Smoke Title' && t.tagMt), null, { timeout: 15000 }); });
    for (const v of ['grid', 'order', 'mix', 'start']) await step('seite ' + v, async () => { await go(v); await p.waitForTimeout(700); });
    await step('einstellungen', async () => { await go('mix'); await p.waitForTimeout(500); const b = await p.$('[data-e2="set"]'); if (b) { await b.click(); await p.waitForTimeout(500); await p.keyboard.press('Escape'); await p.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(x => x.remove())); } });
    await step('render-fenster', async () => { const b = await p.$('[data-e2="render"]'); if (!b) return; await b.click(); await p.waitForTimeout(600);
      for (const t of ['mix', 'snip', 'soc']) { const r = await p.$(`[data-rt="${t}"]`); if (r) { await r.click(); await p.waitForTimeout(800); } }
      await p.evaluate(() => document.querySelectorAll('.sheet-bg').forEach(x => x.remove())); });
    await step('querformat', async () => { await p.setViewportSize({ width: 844, height: 390 }); await go('mix'); await p.waitForTimeout(800); await go('tracks'); await p.waitForTimeout(400); await p.setViewportSize({ width: 390, height: 844 }); });
    await ctx.close();
  }
  await browser.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`Selbsttest: ${ok.length} Schritte ok, ${fails.length} Fehler`);
  if (fails.length) { for (const f of fails) console.error('  ✗ ' + f); process.exit(1); }
})().catch(e => { console.error('Selbsttest abgebrochen:', e.message); server.close(); process.exit(1); });
