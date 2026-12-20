// 7evenMIX – gemeinsamer Kern: Klang-Rechnungen ohne Web Audio.
// Prüfsummen und Schlüssel für Zwischenspeicher, Format des Platten-Zwischenspeichers, Biquad-Filter,
// Schläge für den Keylock und das fertige Rechnen eines Vocal-Drops. Braucht util.js und layout.js.
// Die eigentliche Zeitverzerrung läuft im Rechen-Worker (analysis.js + vendor/signalsmith-stretch.js).
const hashArr = a => { let h = 2166136261; for (let i = 0; i < a.length; i += Math.max(1, a.length >> 9)) { h ^= Math.round(a[i] * 1e5) & 0xffffffff; h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + a.length + ':' + Math.round(a[a.length - 1] * 1e5); };
function fnvHex(str) {
  let a = 2166136261, b = 0x9747b28c;
  for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a ^= c; a = Math.imul(a, 16777619); b ^= c; b = Math.imul(b, 0x5bd1e995); b ^= b >>> 15; }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0') + (str.length >>> 0).toString(16).padStart(8, '0');
}
// Puffer ↔ Datei: Kopf „D7W1“, Abtastrate, Kanäle, Länge, dann je Kanal 16-Bit-Werte
function wcPack(out, sr) {
  const n = out[0].length, buf = new ArrayBuffer(16 + out.length * n * 2), h = new DataView(buf);
  h.setUint32(0, 0x44375731); h.setUint32(4, sr, true); h.setUint32(8, out.length, true); h.setUint32(12, n, true);
  out.forEach((c, k) => { const d = new Int16Array(buf, 16 + k * n * 2, n); for (let i = 0; i < n; i++) { const v = c[i] * 32767; d[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : Math.round(v); } });
  return new Uint8Array(buf);
}
// Schlüssel für den Zwischenspeicher im Speicher: Track, Keylock, Tempoverlauf und Bereich
const wKey = (e, kl, a, b) => { const { mapT, mapS } = e.map(); return [e.t.id, kl ? 1 : 0, hashArr(mapT), hashArr(mapS), (a - e.S).toFixed(3), (b - e.S).toFixed(3)].join('|'); };
// Schläge des Tracks (Quellzeit) im Bereich der Stützstellen mapS – dort übernimmt der Keylock die Kick-Anschläge 1:1
function warpBeats(t, mapS) { const g = gridOf(t), s0 = Math.min(...mapS), s1 = Math.max(...mapS), beats = []; for (let k = Math.ceil(g.bAt(Math.max(0, s0))); ; k++) { const x = g.bt(k); if (x > s1) break; if (x >= 0) beats.push(x); if (beats.length > 20000) break; } return beats; }
// Biquad (RBJ) in JS – für die paar Sekunden eines Vocal-Drops schnell genug
function bq(type, f, q, gainDb, sr) {
  const w = 2 * Math.PI * f / sr, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q), A = Math.pow(10, (gainDb || 0) / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A; } // peaking
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
function bqRun(x, c) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let n = 0; n < x.length; n++) { const v = x[n], y = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[n] = y; } }
const dropKey = (g, kl) => JSON.stringify([g.eB.t.id, g.eB.mult, kl, g.d.src, g.d.len, g.d.gain, g.d.vf, g.d.echo, Math.round(g.T0 * 1e4), Math.round(g.T1 * 1e4), Math.round(g.bl * 1e5)]);
// Stützstellen Ausgabezeit → Quellzeit (Viertelschläge) für den Ausschnitt eines Vocal-Drops aus Track B
function dropMaps(g) {
  const gB = g.eB.g, len = g.P1 - g.P0, src = Math.max(0, g.d.src || 0), mt = [], ms = [];
  for (let k = 0; k <= Math.round(len * 4); k++) { const b = k / 4; mt.push(g.tOf(g.P0 + b) - g.T0); ms.push(gB.bt(src + b)); }
  return { mapT: Float64Array.from(mt), mapS: Float64Array.from(ms) };
}
// Vocal-Drop fertig rechnen: Vocal-Filter (Mitte betonen, Bass und Kick raus), Lautstärke mit kurzen Blenden, Echo-Fahne.
// out = zeitverzerrter Ausschnitt [L, R?], d = Einstellungen des Drops, trackGain = Lautheits-Angleichung von Track B (linear), bl = Schlaglänge (s)
function dropProcess(out, d, trackGain, bl, sr) {
  let l = out[0].slice(), r = (out[1] || out[0]).slice(); const n = l.length;
  if (d.vf !== false) { // Vocal-Filter: Mitte betonen (Stimmen liegen fast immer in der Mitte), Bass und Kick raus, Stimmbereich etwas anheben
    for (let k = 0; k < n; k++) { const M = (l[k] + r[k]) / 2, S2 = (l[k] - r[k]) / 2 * 0.35; l[k] = M + S2; r[k] = M - S2; }
    for (const x of [l, r]) { bqRun(x, bq('hp', 190, 0.707, 0, sr)); bqRun(x, bq('hp', 190, 0.707, 0, sr)); bqRun(x, bq('pk', 2800, 1, 3, sr)); }
  }
  const gn = clamp(d.gain == null ? 1 : d.gain, 0, 2) * trackGain, fd = Math.round(0.005 * sr); // gleiche Lautheits-Angleichung wie der Track selbst
  for (let k = 0; k < n; k++) { const f = Math.min(1, k / fd, (n - 1 - k) / fd); l[k] *= gn * f; r[k] *= gn * f; }
  let tail = 0; const dl = Math.round(0.5 * bl * sr), fb = 0.45;
  if (d.echo) tail = Math.ceil(Math.log(0.001) / Math.log(fb)) * dl;
  const L2 = new Float32Array(n + tail), R2 = new Float32Array(n + tail);
  L2.set(l); R2.set(r);
  if (d.echo) { // Echo am Ende: der letzte Schlag geht (ohne Bass) in ein Delay von einem halben Schlag und klingt nach
    const s0 = Math.max(0, n - Math.round(bl * sr));
    for (const [x, y] of [[l, L2], [r, R2]]) {
      const sendv = new Float32Array(n + tail); sendv.set(x.subarray(s0, n), s0); bqRun(sendv, bq('hp', 180, 0.7, 0, sr));
      const wet = new Float32Array(n + tail); for (let k = dl; k < n + tail; k++) wet[k] = sendv[k - dl] + fb * wet[k - dl];
      for (let k = 0; k < n + tail; k++) y[k] += wet[k] * 0.8;
    }
  }
  return { L2, R2, n, tail };
}
