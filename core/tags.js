// 7evenMIX – gemeinsamer Kern: Tags.
// Titel, Interpret und eingebettetes Cover aus MP3, FLAC, M4A/MP4, WAV und AIFF lesen.
// Braucht nur Blob und TextDecoder (Browser und Node).
/* Tags lesen: Titel, Interpret und eingebettetes Cover (ID3v2 in MP3/WAV/AIFF, FLAC-PICTURE, MP4-„covr“) */
const u32 = (d, p) => ((d[p] << 24) | (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3]) >>> 0, u32le = (d, p) => (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
const TAG_RD = { TIT2: 'title', TPE1: 'artist', TALB: 'album', TCON: 'genre', TYER: 'year', TDRC: 'year', TBPM: 'bpm', TKEY: 'key', TPUB: 'label' };
const TAG_VC = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', GENRE: 'genre', DATE: 'year', YEAR: 'year', BPM: 'bpm', INITIALKEY: 'key', KEY: 'key', COMMENT: 'comment', DESCRIPTION: 'comment', LABEL: 'label', ORGANIZATION: 'label' };
function parseID3(d) { // d beginnt mit "ID3"
  const out = {}; if (d[0] !== 73 || d[1] !== 68 || d[2] !== 51) return out;
  const ver = d[3], size = (d[6] << 21) | (d[7] << 14) | (d[8] << 7) | d[9]; let p = 10, end = Math.min(d.length, 10 + size);
  if (d[5] & 0x40) p += ver === 4 ? ((d[10] << 21) | (d[11] << 14) | (d[12] << 7) | d[13]) : u32(d, 10) + 4; // erweiterter Header
  while (p + 10 < end) {
    const id = String.fromCharCode(d[p], d[p + 1], d[p + 2], d[p + 3]); if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const sz = ver === 4 ? (d[p + 4] << 21) | (d[p + 5] << 14) | (d[p + 6] << 7) | d[p + 7] : u32(d, p + 4);
    const b = d.subarray(p + 10, Math.min(end, p + 10 + sz)), enc = b[0];
    const dec = x => new TextDecoder(enc === 0 ? 'latin1' : enc === 3 ? 'utf-8' : enc === 2 ? 'utf-16be' : 'utf-16').decode(x);
    if (TAG_RD[id]) { const txt = dec(b.subarray(1)).replace(/\u0000/g, '').trim(); if (txt && !out[TAG_RD[id]]) out[TAG_RD[id]] = id === 'TCON' ? txt.replace(/^\(\d+\)/, '').trim() || txt : txt; }
    else if (id === 'COMM' && out.comment == null) { const r = b.subarray(4), w = enc === 1 || enc === 2; let q = 0; if (w) { while (q + 1 < r.length && (r[q] || r[q + 1])) q += 2; q += 2; } else { while (q < r.length && r[q]) q++; q++; } out.comment = dec(r.subarray(q)).replace(/\u0000/g, '').trim(); }
    else if (id === 'POPM' && out.rating == null) { const q = b.indexOf(0); if (q >= 0 && q + 1 < b.length) { const v = b[q + 1]; out.rating = v === 0 ? 0 : v < 32 ? 1 : v < 96 ? 2 : v < 160 ? 3 : v < 224 ? 4 : 5; } }
    else if (id === 'APIC') {
      let q = b.indexOf(0, 1); const mime = new TextDecoder('latin1').decode(b.subarray(1, q)); const ptype = b[q + 1]; q += 2;
      if (enc === 1 || enc === 2) { while (q + 1 < b.length && (b[q] || b[q + 1])) q += 2; q += 2; } else { while (q < b.length && b[q]) q++; q++; }
      if (!out.pic || ptype === 3) out.pic = { mime: mime || 'image/jpeg', data: b.subarray(q) };
    }
    p += 10 + sz;
  }
  return out;
}
function parseFLAC(d) {
  const out = {}; let p = 4;
  while (p + 4 <= d.length) {
    const last = d[p] & 0x80, type = d[p] & 0x7f, len = (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3], b = d.subarray(p + 4, p + 4 + len);
    if (type === 4) { let q = 4 + u32le(b, 0); const n = u32le(b, q); q += 4; for (let i = 0; i < n && q < b.length; i++) { const l = u32le(b, q), c = new TextDecoder().decode(b.subarray(q + 4, q + 4 + l)), k = c.indexOf('='); q += 4 + l;
        const key = c.slice(0, k).toUpperCase(), v = c.slice(k + 1); if (TAG_VC[key] && out[TAG_VC[key]] == null) out[TAG_VC[key]] = TAG_VC[key] === 'year' ? v.slice(0, 4) : v; if (key === 'RATING' && out.rating == null) out.rating = Math.round(+v / 20) || 0; } }
    if (type === 6 && !out.pic) { let q = 4; const ml = u32(b, q); const mime = new TextDecoder('latin1').decode(b.subarray(q + 4, q + 4 + ml)); q += 4 + ml; q += 4 + u32(b, q); q += 16; const dl = u32(b, q); out.pic = { mime, data: b.subarray(q + 4, q + 4 + dl) }; }
    if (last) break; p += 4 + len;
  }
  return out;
}
const TAG_MP4 = { '©nam': 'title', '©ART': 'artist', '©alb': 'album', '©gen': 'genre', '©day': 'year', '©cmt': 'comment', tmpo: 'bpm' };
function parseMP4(d) {
  const out = {}, walk = (a, b, depth) => {
    for (let p = a; p + 8 <= b;) {
      let sz = u32(d, p); const ty = String.fromCharCode(d[p + 4], d[p + 5], d[p + 6], d[p + 7]); if (sz === 1) sz = u32(d, p + 12); if (sz < 8) break; const e = Math.min(b, p + sz);
      if (ty === 'moov' || ty === 'udta' || ty === 'ilst') walk(p + 8, e, depth + 1);
      else if (ty === 'meta') walk(p + 12, e, depth + 1);
      else if (ty === 'covr' || TAG_MP4[ty]) { const q = p + 8; if (q + 16 <= e && String.fromCharCode(d[q + 4], d[q + 5], d[q + 6], d[q + 7]) === 'data') { const dt = d.subarray(q + 16, q + u32(d, q));
          if (ty === 'covr') { if (!out.pic) out.pic = { mime: d[q + 11] === 14 ? 'image/png' : 'image/jpeg', data: dt }; } else if (ty === 'tmpo') out.bpm = String((dt[0] << 8) | dt[1]); else out[TAG_MP4[ty]] = TAG_MP4[ty] === 'year' ? new TextDecoder().decode(dt).slice(0, 4) : new TextDecoder().decode(dt); } }
      p += sz;
    }
  };
  walk(0, d.length, 0); return out;
}
// RIFF/WAV und AIFF: ID3v2 steckt in einem eigenen Chunk
function parseChunks(d, le) {
  for (let p = 12; p + 8 <= d.length;) { const id = String.fromCharCode(d[p], d[p + 1], d[p + 2], d[p + 3]).toLowerCase(), sz = le ? u32le(d, p + 4) : u32(d, p + 4); if (id === 'id3 ') return parseID3(d.subarray(p + 8, p + 8 + sz)); p += 8 + sz + (sz & 1); }
  return {};
}
async function readTags(blob) {
  try {
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer()), s4 = String.fromCharCode(...head.subarray(0, 4)), s8 = String.fromCharCode(...head.subarray(4, 8));
    const all = async (max) => new Uint8Array(await blob.slice(0, Math.min(blob.size, max)).arrayBuffer());
    if (s4.startsWith('ID3')) { const sz = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9]; return parseID3(await all(10 + sz)); }
    if (s4 === 'fLaC') return parseFLAC(await all(16 << 20));
    if (s8 === 'ftyp') return parseMP4(await all(blob.size)); // moov kann am Ende liegen
    if (s4 === 'RIFF' || s4 === 'FORM') return parseChunks(await all(blob.size), s4 === 'RIFF');
  } catch { }
  return {};
}
const readID3 = readTags; // alter Name
