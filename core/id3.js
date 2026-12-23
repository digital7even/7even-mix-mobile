// Export-Tags und Mix-Cover – gemeinsam für Desktop und Mobil.
// id3Tag baut einen ID3v2.3-Block (Titel, Artist, Album, Genre, Jahr, Kommentar, Cover, Kapitel per CHAP/CTOC).
// coverCanvas legt die Cover aller Tracks zu einem Bild zusammen: 'band' (Verlauf), 'mosaic' (Mosaik), 'blend' (Überlagert).
// Kapitel für den Export aus der Tracklist: jeder Eintrag bis zum nächsten
function tagChaptersOf(T) { return T.list.map((x, i) => ({ at: x.at, end: i + 1 < T.list.length ? T.list[i + 1].at : T.dur, name: (x.artist ? x.artist + ' - ' : '') + x.title, artist: x.artist || '' })); }
// ID3v2.3 (läuft in den meisten Playern): Titel, Artist, Album, Genre, Jahr, Kommentar, Cover und Kapitel (CHAP/CTOC)
function id3Tag(o) {
  const enc = new TextEncoder(), parts = [];
  const u16 = str => { const b = new Uint8Array(2 + str.length * 2 + 2); b[0] = 0xFF; b[1] = 0xFE; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); b[2 + 2 * i] = c & 255; b[3 + 2 * i] = c >> 8; } return b; }; // UTF-16 mit BOM, endet mit 00 00
  const cat = arr => { const n = arr.reduce((a, x) => a + x.length, 0), out = new Uint8Array(n); let p = 0; for (const x of arr) { out.set(x, p); p += x.length; } return out; };
  const be32 = v => new Uint8Array([v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255]);
  const frame = (id, body) => cat([enc.encode(id), be32(body.length), new Uint8Array(2), body]);
  const text = (id, v) => { v = String(v || '').trim(); if (v) parts.push(frame(id, cat([new Uint8Array([1]), u16(v).subarray(0, -2)]))); };
  text('TIT2', o.title); text('TPE1', o.artist); text('TALB', o.album); text('TCON', o.genre); text('TYER', o.year); text('TPE2', o.artist);
  if (o.comment) parts.push(frame('COMM', cat([new Uint8Array([1]), enc.encode('deu'), u16(''), u16(o.comment).subarray(0, -2)])));
  if (o.cover) parts.push(frame('APIC', cat([new Uint8Array([0]), enc.encode('image/jpeg'), new Uint8Array([0, 3]), new Uint8Array([0]), o.cover])));
  const ch = (o.chapters || []).filter(c => c.end > c.at);
  if (ch.length) { const ids = ch.map((_, i) => enc.encode('ch' + i));
    parts.push(frame('CTOC', cat([enc.encode('toc'), new Uint8Array([0, 3, ch.length]), ...ids.map(x => cat([x, new Uint8Array([0])])), frame('TIT2', cat([new Uint8Array([1]), u16(o.title || 'Mix').subarray(0, -2)]))])));
    ch.forEach((c, i) => parts.push(frame('CHAP', cat([ids[i], new Uint8Array([0]), be32(Math.round(c.at * 1000)), be32(Math.round(c.end * 1000)), be32(0xFFFFFFFF), be32(0xFFFFFFFF),
      frame('TIT2', cat([new Uint8Array([1]), u16(c.name).subarray(0, -2)])), ...(c.artist ? [frame('TPE1', cat([new Uint8Array([1]), u16(c.artist).subarray(0, -2)]))] : [])])))); }
  const body = cat(parts), pad = 1024, size = body.length + pad, ss = [size >> 21 & 127, size >> 14 & 127, size >> 7 & 127, size & 127];
  return cat([enc.encode('ID3'), new Uint8Array([3, 0, 0, ...ss]), body, new Uint8Array(pad)]);
}
// opt.canvas(w, h) liefert eine leere Zeichenfläche (Oberfläche: document.createElement, Worker: OffscreenCanvas), opt.font die Schrift
async function coverCanvas(list, style, S0, opt) {
  opt = opt || {}; const mk = opt.canvas || ((w, h) => new OffscreenCanvas(w, h)), newCv = n => { const x = mk(n, n); x.width = x.height = n; return x; };
  const c = newCv(S0); const g = c.getContext('2d');
  const fill = (x2, img, x, y, w, h) => { const iw0 = img.width || img.naturalWidth, ih0 = img.height || img.naturalHeight, k = Math.max(w / iw0, h / ih0), iw = iw0 * k, ih = ih0 * k; x2.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); };
  if (!list.length) { const gr = g.createLinearGradient(0, 0, S0, S0); gr.addColorStop(0, '#ff3d9a'); gr.addColorStop(.5, '#8b5cff'); gr.addColorStop(1, '#2ea8ff'); g.fillStyle = gr; g.fillRect(0, 0, S0, S0); }
  else if (style === 'mosaic') { const n = list.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols), cw = S0 / cols, rh = S0 / rows; g.fillStyle = '#000'; g.fillRect(0, 0, S0, S0);
    list.forEach((img, i) => { const cx = (i % cols) * cw, cy = Math.floor(i / cols) * rh, f = Math.min(cw, rh) * .28, cv = newCv(S0); const x2 = cv.getContext('2d');
      fill(x2, img, cx - f, cy - f, cw + 2 * f, rh + 2 * f); x2.globalCompositeOperation = 'destination-in'; const r = x2.createRadialGradient(cx + cw / 2, cy + rh / 2, Math.min(cw, rh) * .35, cx + cw / 2, cy + rh / 2, Math.max(cw, rh) * .85); r.addColorStop(0, '#000'); r.addColorStop(1, 'rgba(0,0,0,0)'); x2.fillStyle = r; x2.fillRect(0, 0, S0, S0);
      g.globalCompositeOperation = i ? 'lighter' : 'source-over'; g.globalAlpha = i ? .85 : 1; g.drawImage(cv, 0, 0); g.globalAlpha = 1; }); g.globalCompositeOperation = 'source-over'; }
  else if (style === 'blend') { fill(g, list[0], 0, 0, S0, S0); list.slice(1).forEach((img, i) => { g.globalCompositeOperation = ['screen', 'overlay', 'soft-light', 'lighten'][i % 4]; g.globalAlpha = .55; const off = (i % 2 ? 1 : -1) * S0 * .06 * (i + 1) / list.length; fill(g, img, off - S0 * .08, -off - S0 * .08, S0 * 1.16, S0 * 1.16); });
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; const v = g.createRadialGradient(S0 / 2, S0 / 2, S0 * .3, S0 / 2, S0 / 2, S0 * .75); v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.55)'); g.fillStyle = v; g.fillRect(0, 0, S0, S0); }
  else { const n = list.length, Lw = S0 * 1.6, bw = Lw / n; g.save(); g.translate(S0 / 2, S0 / 2); g.rotate(-.32); // schräge Bänder, jedes Cover blendet weich ins nächste
    for (let i = 0; i < n; i++) { const fe = bw * .55, cv = newCv(S0 * 2); const x2 = cv.getContext('2d'), x0 = S0 - Lw / 2 + i * bw;
      fill(x2, list[i], x0 - fe, 0, bw + fe * 2, S0 * 2); x2.globalCompositeOperation = 'destination-in'; const mg = x2.createLinearGradient(x0 - fe, 0, x0 + bw + fe, 0), q = fe / (bw + fe * 2);
      mg.addColorStop(0, i ? 'rgba(0,0,0,0)' : '#000'); mg.addColorStop(q, '#000'); mg.addColorStop(1 - q, '#000'); mg.addColorStop(1, i < n - 1 ? 'rgba(0,0,0,0)' : '#000'); x2.fillStyle = mg; x2.fillRect(0, 0, S0 * 2, S0 * 2); g.drawImage(cv, -S0, -S0); }
    g.restore(); }
  if (opt.text && (opt.title || opt.artist) && S0 >= 600) { const sh = g.createLinearGradient(0, S0 * .58, 0, S0); sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.78)'); g.fillStyle = sh; g.fillRect(0, S0 * .58, S0, S0 * .42);
    try { if (opt.loadFont) await opt.loadFont(`700 120px ${opt.font || 'P'}`); } catch { } g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 30; let fs = 120; g.font = `700 ${fs}px ${opt.font || 'P'}, sans-serif`; while (g.measureText(opt.title || '').width > S0 - 180 && fs > 56) { fs -= 6; g.font = `700 ${fs}px ${opt.font || 'P'}, sans-serif`; }
    if (opt.title) g.fillText(opt.title, 90, S0 - (opt.artist ? 190 : 110)); g.shadowBlur = 0; if (opt.artist) { g.font = `600 72px ${opt.font || 'P'}, sans-serif`; g.fillStyle = 'rgba(255,255,255,.82)'; g.fillText(opt.artist, 94, S0 - 95); } }
  return c;
}
const canvasJpeg = async c => { const b = c.convertToBlob ? await c.convertToBlob({ type: 'image/jpeg', quality: .9 }) : await new Promise(r => c.toBlob(r, 'image/jpeg', .9)); return b ? new Uint8Array(await b.arrayBuffer()) : null; };
