// 7evenMIX – gemeinsamer Kern: Tags direkt in Audiodateien schreiben.
// MP3 (ID3v2 vorne, ID3v1 hinten), FLAC (Vorbis-Kommentar und PICTURE), WAV und AIFF (ID3-Chunk).
// M4A/AAC und OGG werden nicht verändert (tagWrite liefert dann null).
// Felder: title, artist, album, genre, year, bpm, key, comment, label, rating (0–5).
// pic: { mime, data } = neues Cover, null = Cover entfernen, undefined = vorhandenes Cover behalten.
// Andere Angaben in der Datei (z. B. Songtexte, ReplayGain, MusicBrainz-IDs) bleiben erhalten.

const TAG_ID3 = { title: 'TIT2', artist: 'TPE1', album: 'TALB', genre: 'TCON', bpm: 'TBPM', key: 'TKEY', label: 'TPUB' };
const TAG_ID3_OWN = new Set(['TIT2', 'TPE1', 'TALB', 'TCON', 'TYER', 'TDRC', 'TBPM', 'TKEY', 'TPUB', 'COMM', 'POPM']);
const TAG_VORBIS_OWN = new Set(['TITLE', 'ARTIST', 'ALBUM', 'GENRE', 'DATE', 'YEAR', 'BPM', 'TEMPO', 'INITIALKEY', 'KEY', 'COMMENT', 'DESCRIPTION', 'LABEL', 'ORGANIZATION', 'PUBLISHER', 'RATING']);
const tgCat = arr => { const n = arr.reduce((a, x) => a + x.length, 0), out = new Uint8Array(n); let p = 0; for (const x of arr) { out.set(x, p); p += x.length; } return out; };
const tgBe32 = v => new Uint8Array([v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255]);
const tgLe32 = v => new Uint8Array([v & 255, v >>> 8 & 255, v >>> 16 & 255, v >>> 24 & 255]);
const tgSafe = v => new Uint8Array([v >> 21 & 127, v >> 14 & 127, v >> 7 & 127, v & 127]);
const tgU32 = (d, p) => ((d[p] << 24) | (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3]) >>> 0;
const tgU32le = (d, p) => (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
const tgSafeAt = (d, p) => (d[p] << 21) | (d[p + 1] << 14) | (d[p + 2] << 7) | d[p + 3];
const tgStr = (d, p) => String.fromCharCode(d[p], d[p + 1], d[p + 2], d[p + 3]);
const tgVal = (f, k) => { const v = f[k]; return v == null ? '' : String(v).trim(); };

// Welches Format? Bestimmt, ob und wie geschrieben werden kann
function tagFormat(d) {
  if (!d || d.length < 12) return null;
  const s4 = tgStr(d, 0), s8 = tgStr(d, 8);
  if (s4.startsWith('ID3')) return 'mp3';
  if (s4 === 'fLaC') return 'flac';
  if (s4 === 'RIFF' && s8 === 'WAVE') return 'wav';
  if (s4 === 'FORM' && (s8 === 'AIFF' || s8 === 'AIFC')) return 'aiff';
  if (d[0] === 0xFF && (d[1] & 0xE0) === 0xE0) return 'mp3'; // MPEG-Frame ohne ID3
  return null;
}
const tagWritable = d => !!tagFormat(d);

// Vorhandene ID3v2-Frames zerlegen (nur v2.3/v2.4, ohne Unsynchronisation); liefert null, wenn nichts Brauchbares da ist
function tgId3Frames(d) {
  if (!d || d.length < 10 || d[0] !== 73 || d[1] !== 68 || d[2] !== 51) return null;
  const ver = d[3], flags = d[5], size = tgSafeAt(d, 6);
  if ((ver !== 3 && ver !== 4) || (flags & 0x80)) return { ver: ver === 4 ? 4 : 3, frames: [], len: 10 + size + (flags & 0x10 ? 10 : 0) };
  let p = 10; const end = Math.min(d.length, 10 + size), frames = [];
  if (flags & 0x40) p += ver === 4 ? tgSafeAt(d, 10) : tgU32(d, 10) + 4;
  while (p + 10 <= end) {
    const id = tgStr(d, p); if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const sz = ver === 4 ? tgSafeAt(d, p + 4) : tgU32(d, p + 4); if (p + 10 + sz > end) break;
    frames.push({ id, fl: d.subarray(p + 8, p + 10), body: d.subarray(p + 10, p + 10 + sz) }); p += 10 + sz;
  }
  return { ver, frames, len: 10 + size + (flags & 0x10 ? 10 : 0) };
}
const tgU16 = str => { const b = new Uint8Array(2 + str.length * 2); b[0] = 0xFF; b[1] = 0xFE; for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); b[2 + 2 * i] = c & 255; b[3 + 2 * i] = c >> 8; } return b; };
// Neuer ID3v2-Block: eigene Felder neu, fremde Frames unverändert übernehmen
function tgId3Build(old, f, pic) {
  const ver = old ? old.ver : 3, enc = new TextEncoder(), out = [];
  const frame = (id, body, fl) => tgCat([enc.encode(id), ver === 4 ? tgSafe(body.length) : tgBe32(body.length), fl || new Uint8Array(2), body]);
  const text = (id, v) => { if (v) out.push(frame(id, tgCat([new Uint8Array([1]), tgU16(v)]))); };
  for (const [k, id] of Object.entries(TAG_ID3)) text(id, tgVal(f, k));
  text(ver === 4 ? 'TDRC' : 'TYER', tgVal(f, 'year'));
  const cm = tgVal(f, 'comment'); if (cm) out.push(frame('COMM', tgCat([new Uint8Array([1]), enc.encode('eng'), tgU16(''), new Uint8Array([0, 0]), tgU16(cm)])));
  const r = Math.round(+f.rating || 0); if (r > 0) out.push(frame('POPM', tgCat([enc.encode('Windows Media Player 9 Series'), new Uint8Array([0, [0, 1, 64, 128, 196, 255][Math.min(5, r)]])])));
  if (pic && pic.data) out.push(frame('APIC', tgCat([new Uint8Array([0]), enc.encode(pic.mime || 'image/jpeg'), new Uint8Array([0, 3, 0]), pic.data])));
  for (const fr of old ? old.frames : []) {
    if (TAG_ID3_OWN.has(fr.id)) continue;
    if (fr.id === 'APIC' && pic !== undefined) continue; // neues Cover oder entfernt
    out.push(frame(fr.id, fr.body, fr.fl));
  }
  const body = tgCat(out), pad = 2048;
  return tgCat([enc.encode('ID3'), new Uint8Array([ver, 0, 0]), tgSafe(body.length + pad), body, new Uint8Array(pad)]);
}
// ID3v1 am Dateiende (128 Byte) mit den neuen Angaben füllen, falls vorhanden
function tgId3v1(d, f) {
  if (d.length < 128 || d[d.length - 128] !== 84 || d[d.length - 127] !== 65 || d[d.length - 126] !== 71) return d;
  const out = d.slice(), b = out.subarray(out.length - 128), put = (o, n, s) => { s = String(s || '').normalize('NFD').replace(/[^\x20-\x7e]/g, ''); for (let i = 0; i < n; i++) b[o + i] = i < s.length ? s.charCodeAt(i) : 0; };
  put(3, 30, tgVal(f, 'title')); put(33, 30, tgVal(f, 'artist')); put(63, 30, tgVal(f, 'album')); put(93, 4, tgVal(f, 'year'));
  put(97, b[125] === 0 && b[126] !== 0 ? 28 : 30, tgVal(f, 'comment')); return out;
}
function tgMp3(d, f, pic) {
  const old = tgId3Frames(d), audio = d.subarray(old ? Math.min(d.length, old.len) : 0);
  return tgCat([tgId3Build(old, f, pic), tgId3v1(audio, f)]);
}

// FLAC: Metadatenblöcke neu zusammensetzen
function tgFlac(d, f, pic) {
  const blocks = []; let p = 4, last = false;
  while (!last && p + 4 <= d.length) { last = !!(d[p] & 0x80); const type = d[p] & 0x7f, len = (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3]; blocks.push({ type, body: d.subarray(p + 4, p + 4 + len) }); p += 4 + len; }
  if (!blocks.length || blocks[0].type !== 0) throw new Error('FLAC ohne STREAMINFO');
  const enc = new TextEncoder(), audio = d.subarray(p); let vendor = enc.encode('7evenMIX'), keep = [];
  const vc = blocks.find(b => b.type === 4);
  if (vc) { const b = vc.body, vl = tgU32le(b, 0); vendor = b.subarray(4, 4 + vl); let q = 4 + vl; const n = tgU32le(b, q); q += 4;
    for (let i = 0; i < n && q + 4 <= b.length; i++) { const l = tgU32le(b, q), c = b.subarray(q + 4, q + 4 + l), s = new TextDecoder().decode(c), k = s.slice(0, s.indexOf('=')).toUpperCase(); q += 4 + l; if (!TAG_VORBIS_OWN.has(k)) keep.push(c); } }
  const com = [], add = (k, v) => { if (v) com.push(enc.encode(k + '=' + v)); };
  add('TITLE', tgVal(f, 'title')); add('ARTIST', tgVal(f, 'artist')); add('ALBUM', tgVal(f, 'album')); add('GENRE', tgVal(f, 'genre')); add('DATE', tgVal(f, 'year'));
  add('BPM', tgVal(f, 'bpm')); add('INITIALKEY', tgVal(f, 'key')); add('COMMENT', tgVal(f, 'comment')); add('LABEL', tgVal(f, 'label'));
  const r = Math.round(+f.rating || 0); if (r > 0) add('RATING', String(r * 20));
  const all = com.concat(keep), vcb = tgCat([tgLe32(vendor.length), vendor, tgLe32(all.length), ...all.map(c => tgCat([tgLe32(c.length), c]))]);
  const out = [blocks[0]];
  for (const b of blocks.slice(1)) { if (b.type === 1 || b.type === 4) continue; if (b.type === 6 && pic !== undefined && (pic === null || tgU32(b.body, 0) === 3)) continue; out.push(b); }
  out.splice(1, 0, { type: 4, body: vcb });
  if (pic && pic.data) { const mime = enc.encode(pic.mime || 'image/jpeg'); out.push({ type: 6, body: tgCat([tgBe32(3), tgBe32(mime.length), mime, tgBe32(0), tgBe32(0), tgBe32(0), tgBe32(0), tgBe32(0), tgBe32(pic.data.length), pic.data]) }); }
  out.push({ type: 1, body: new Uint8Array(2048) });
  for (const b of out) if (b.body.length > 0xFFFFFF) throw new Error('Block zu groß');
  return tgCat([enc.encode('fLaC'), ...out.map((b, i) => tgCat([new Uint8Array([(i === out.length - 1 ? 0x80 : 0) | b.type, b.body.length >> 16 & 255, b.body.length >> 8 & 255, b.body.length & 255]), b.body])), audio]);
}

// WAV: Angaben im LIST/INFO-Chunk ebenfalls ersetzen, damit Player, die nur INFO lesen, nichts Veraltetes zeigen
function tgInfo(b, f) {
  const enc = new TextEncoder(), own = { INAM: 'title', IART: 'artist', IPRD: 'album', IGNR: 'genre', ICRD: 'year', ICMT: 'comment' }, parts = [enc.encode('INFO')];
  const sub = (id, v) => { const t = tgCat([enc.encode(v), new Uint8Array(1)]); parts.push(tgCat([enc.encode(id), tgLe32(t.length), t, new Uint8Array(t.length & 1)])); };
  for (const [id, k] of Object.entries(own)) { const v = tgVal(f, k); if (v) sub(id, v); }
  for (let q = 0; q + 8 <= b.length;) { const id = tgStr(b, q), n = tgU32le(b, q + 4), e = Math.min(b.length, q + 8 + n + (n & 1)); if (!own[id]) parts.push(b.subarray(q, e)); q = e; }
  const body = tgCat(parts); return tgCat([enc.encode('LIST'), tgLe32(body.length), body]);
}
// WAV (RIFF, little endian) und AIFF (FORM, big endian): ID3 als eigener Chunk
function tgChunks(d, f, pic, le) {
  const sz = (p) => le ? tgU32le(d, p) : tgU32(d, p), keep = []; let old = null;
  for (let p = 12; p + 8 <= d.length;) { const id = tgStr(d, p), n = sz(p + 4), end = Math.min(d.length, p + 8 + n + (n & 1));
    if (id.toLowerCase() === 'id3 ') old = tgId3Frames(d.subarray(p + 8, p + 8 + n));
    else if (le && id === 'LIST' && tgStr(d, p + 8) === 'INFO') keep.push(tgInfo(d.subarray(p + 12, p + 8 + n), f));
    else keep.push(d.subarray(p, end));
    p = end; }
  const tag = tgId3Build(old, f, pic), enc = new TextEncoder();
  const chunk = tgCat([enc.encode(le ? 'id3 ' : 'ID3 '), le ? tgLe32(tag.length) : tgBe32(tag.length), tag, new Uint8Array(tag.length & 1)]);
  const body = tgCat([d.subarray(8, 12), ...keep, chunk]);
  return tgCat([d.subarray(0, 4), le ? tgLe32(body.length) : tgBe32(body.length), body]);
}

// Hauptfunktion: liefert die neue Datei (Uint8Array) oder null, wenn das Format nicht beschrieben werden kann
function tagWrite(d, f, pic) {
  const fmt = tagFormat(d); if (!fmt) return null;
  if (fmt === 'mp3') return tgMp3(d, f, pic);
  if (fmt === 'flac') return tgFlac(d, f, pic);
  return tgChunks(d, f, pic, fmt === 'wav');
}
