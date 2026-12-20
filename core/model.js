// 7evenMIX – gemeinsamer Kern: Datenmodell der Übergänge.
// Spuren und Modi, Kurven aus Modi, eingebaute Presets, Preset anwenden, Tempo-Rampe
// und das Reparieren älterer Übergänge und Mixe. Braucht util.js.

// Spuren eines Übergangs. c = Farbe der Kurve auf der Zeitleiste.
const LANES = [
  { k: 'vol', n: 'Lautstärke', s: 'VOL', d: 1, c: '#ffffff' },
  { k: 'bass', n: 'Bass', s: 'BASS', d: .5, c: '#ff9f2e' },
  { k: 'low', n: 'Tiefen', s: 'LOW', d: .5, c: '#ffd84a' },
  { k: 'mid', n: 'Mitten', s: 'MID', d: .5, c: '#5fd68f' },
  { k: 'high', n: 'Höhen', s: 'HIGH', d: .5, c: '#4aa8ff' },
  { k: 'filter', n: 'Filter', s: 'FLT', d: .5, c: '#c77dff' }
];
const laneOf = k => LANES.find(l => l.k === k);
// Modi wie am Pult: v = Länge (Crossfade, Fades) bzw. Position (Swap) in Prozent des Übergangs
const MODES = [
  { m: 'none', n: 'Keine', s: '–' },
  { m: 'cf', n: 'Crossfade', s: 'CF', v: 1, lbl: 'Länge' },
  { m: 'fin', n: 'Einblenden', s: 'IN', v: 1, lbl: 'Länge' },
  { m: 'fout', n: 'Ausblenden', s: 'OUT', v: 1, lbl: 'Länge' },
  { m: 'swap', n: 'Swap', s: 'SW', v: .5, lbl: 'Position' },
  { m: 'swapf', n: 'Swap-Fade', s: 'SWF', v: .5, lbl: 'Position' },
  { m: 'man', n: 'Manuell', s: 'M' }
];
const modeOf = m => MODES.find(x => x.m === m) || MODES[6];
const flat = v => [[0, v], [1, v]];
// Kurve aus einem Modus erzeugen. Punkte: [u, Wert, Biegung des Segments davor]
function genLane(k, md) {
  const L = laneOf(k), d = L.d, v = md.v ?? modeOf(md.m).v ?? 1;
  const loA = k === 'vol' ? 0 : k === 'filter' ? .95 : 0, loB = k === 'vol' ? 0 : k === 'filter' ? .05 : 0;
  const bA = k === 'vol' ? .55 : .3, bB = -bA; // Lautstärke: hält länger, steigt schneller (Equal-Power-artig)
  const fade = (s, e) => ({ A: [[0, d], [s, d], [e, loA, bA], [1, loA]], B: [[0, loB], [s, loB], [e, d, bB], [1, d]] });
  const fix = p => p.filter((q, i) => i === 0 || q[0] > p[i - 1][0] + 1e-4 || i === p.length - 1).map((q, i, a) => (i === a.length - 1 ? [1, q[1], q[2] || 0] : q));
  let r;
  switch (md.m) {
    case 'cf': { const w = clamp(v, .05, 1); r = fade(.5 - w / 2, .5 + w / 2); break; }
    case 'fin': { const w = clamp(v, .05, 1); r = { A: flat(d), B: [[0, loB], [w, d, bB], [1, d]] }; break; }
    case 'fout': { const w = clamp(v, .05, 1); r = { A: [[0, d], [1 - w, d], [1, loA, bA]], B: flat(d) }; break; }
    case 'swap': { const p = clamp(v, .01, .99); r = fade(p - .003, p + .003); break; }
    case 'swapf': { const p = clamp(v, .07, .93); r = fade(p - .06, p + .06); break; }
    default: r = { A: flat(d), B: flat(d) };
  }
  return { A: fix(r.A), B: fix(r.B) };
}
function lanesFromModes(modes, base) {
  const r = {};
  for (const l of LANES) { const md = modes[l.k] || { m: 'none' }; r[l.k] = md.m === 'man' && base && base[l.k] ? clone(base[l.k]) : genLane(l.k, md); }
  return r;
}
const MD = (m, v) => ({ m, v });
const BUILTIN = [
  { id: 'b-swap', name: 'Bass-Swap', modes: { vol: MD('cf', .5), bass: MD('swap', .5) } },
  { id: 'b-blend', name: 'Crossfade', modes: { vol: MD('cf', 1), bass: MD('cf', .5) } },
  { id: 'b-3band', name: 'Höhen zuerst', modes: { vol: MD('cf', .75), high: MD('swap', .25), mid: MD('swap', .5), low: MD('swap', .75), bass: MD('swap', .75) } },
  { id: 'b-l2h', name: 'Bass zuerst', modes: { vol: MD('cf', .75), bass: MD('swap', .25), low: MD('swap', .25), mid: MD('swap', .5), high: MD('swap', .75) } },
  { id: 'b-filter', name: 'Filter-Fade', modes: { vol: MD('cf', .4), filter: MD('cf', 1), bass: MD('swap', .5) } },
  { id: 'b-echo', name: 'Echo-Out', modes: { vol: MD('swap', .75), bass: MD('swap', .75) }, fx: { echo: { on: true, at: .7, len: .75, fb: .5 } } },
  { id: 'b-cut', name: 'Quick Cut', modes: { vol: MD('swap', .98) } }
];
const FX0 = () => ({ echo: { on: false, at: .75, len: .75, fb: .45 } });
// Nachlauf von Track A nach dem Übergang: len in Schlägen (0 = endet mit dem Übergang, −1 = bis zum Trackende), cv = Kurve fürs Ausklingen. Steckt in fx, damit Presets und Kopieren ihn mitnehmen.
const tailOf = tr => (tr && tr.fx && tr.fx.tail) || { len: 0, cv: 'soft' };
for (const p of BUILTIN) { for (const l of LANES) p.modes[l.k] = p.modes[l.k] || MD('none'); p.lanes = lanesFromModes(p.modes); }
// Vorgefertigt: Hardstyle (Kurven von Hand gezeichnet, deshalb mit festen Spuren statt aus Modi berechnet)
const BUILTIN_HS = [
  {"id":"b-hs-climax","name":"Climax zu Intro","genre":"hs","sub":"Hardstyle","modes":{"vol":{"m":"man"},"bass":{"m":"man"},"low":{"m":"man"},"mid":{"m":"none"},"high":{"m":"none"},"filter":{"m":"man"}},"lanes":{"vol":{"A":[[0,1],[0.9999,0.9071006348974677,0.55],[1,0,0]],"B":[[0,0],[0.46875,0.19667226154856599,0.5888888888888889],[0.5,0.4955849084142159,0],[1,1,0.8944444444444444],[1,1,0]]},"bass":{"A":[[0,0.5],[0.25,0.5],[0.75,0.5,1],[0.953125,0.5,0],[1,0,0]],"B":[[0,0],[0.25,0],[0.953125,0,1],[1,0.5,0]]},"low":{"A":[[0,0.5],[0.90625,0.5,0],[1,0.37415164562504566,0.6]],"B":[[0,0.5],[1,0.5,0]]},"mid":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"high":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"filter":{"A":[[0,0.5],[0.9375,0.5,0],[1,0.7015981901773334,0]],"B":[[0,0.5],[1,0.5,0]]}},"fx":{"echo":{"on":false,"at":0.75,"len":0.75,"fb":0.45}},"bars":16},
  {"id":"b-hs-climax-s","name":"Climax zu Intro (Short)","genre":"hs","sub":"Hardstyle","modes":{"vol":{"m":"man"},"bass":{"m":"man"},"low":{"m":"man"},"mid":{"m":"none"},"high":{"m":"none"},"filter":{"m":"man"}},"lanes":{"vol":{"A":[[0,1],[0.9999,0.9071006348974677,0.55],[1,0,0]],"B":[[0,0],[0.46875,0.19667226154856599,0.5888888888888889],[0.5,0.4955849084142159,0],[1,1,0.8944444444444444],[1,1,0]]},"bass":{"A":[[0,0.5],[0.25,0.5],[0.75,0.5,1],[0.953125,0.5,0],[1,0,0]],"B":[[0,0],[0.25,0],[0.953125,0,1],[1,0.5,0]]},"low":{"A":[[0,0.5],[0.90625,0.5,0],[1,0.37415164562504566,0.6]],"B":[[0,0.5],[1,0.5,0]]},"mid":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"high":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"filter":{"A":[[0,0.5],[0.9375,0.5,0],[1,0.7015981901773334,0]],"B":[[0,0.5],[1,0.5,0]]}},"fx":{"echo":{"on":false,"at":0.75,"len":0.75,"fb":0.45}},"bars":8},
  {"id":"b-hs-midintro","name":"Midintro zu Intro","genre":"hs","sub":"Hardstyle","modes":{"vol":{"m":"man"},"bass":{"m":"man"},"low":{"m":"none"},"mid":{"m":"none"},"high":{"m":"none"},"filter":{"m":"none"}},"lanes":{"vol":{"A":[[0,1],[0.9999,0.9538057359702254,0.55],[1,0,0]],"B":[[0,0],[0.46875,0.19667226154856599,0.5888888888888889],[0.5,0.4955849084142159,0],[1,1,1],[1,1,0]]},"bass":{"A":[[0,0.5],[0.25,0.5],[0.75,0.5,1],[0.953125,0.5,0],[1,0,0]],"B":[[0,0],[0.25,0],[0.953125,0,1],[1,0.5,0]]},"low":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"mid":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"high":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]},"filter":{"A":[[0,0.5],[1,0.5,0]],"B":[[0,0.5],[1,0.5,0]]}},"fx":{"echo":{"on":false,"at":0.75,"len":0.75,"fb":0.45}},"bars":16}
];

function applyPreset(tr, p) {
  tr.modes = clone(p.modes || Object.fromEntries(LANES.map(l => [l.k, MD('man')])));
  tr.lanes = lanesFromModes(tr.modes, p.lanes); tr.preset = p.id;
  tr.fx = clone(p.fx || FX0());
  if (p.bars) tr.bars = p.bars;
}
// Verlauf der Tempo-Rampe (u = 0…1): gleichmäßig, weich (S-Kurve) oder in Stufen alle 4 Takte
function rampShape(sh, beats) {
  if (sh === 'smooth') return u => u * u * (3 - 2 * u);
  if (sh === 'steps') { const k = Math.max(1, Math.round(beats / 16)); return u => u >= 1 ? 1 : Math.floor(u * k + 1e-9) / k; }
  return u => u;
}
function fixTrans(t) { // ältere Übergänge ohne Modi gelten als „Manuell“
  if (!t.modes) t.modes = Object.fromEntries(LANES.map(l => [l.k, MD('man')]));
  for (const l of LANES) if (!t.lanes[l.k]) t.lanes[l.k] = { A: flat(l.d), B: flat(l.d) };
  if (!t.ramp) t.ramp = { pos: 'in', bars: 16 };
  if (!t.fx) t.fx = FX0();
  return t;
}
function fixMix(m) { // ältere Mixe: festes Master-Tempo → Tempo-Einstellung
  if (!m.tempo) m.tempo = m.bpm ? { mode: 'fixed', bpm: m.bpm } : { mode: 'track', bpm: 155 };
  delete m.bpm; if (m.keylock == null) m.keylock = true;
  for (const t of m.trans || []) if (t.drops) { t.drops = t.drops.filter(d => !d.draft); t.drops.forEach(d => delete d.hide); } // nicht übernommene Vorhör-Entwürfe
  for (const it of m.items) if (!it.mult) it.mult = 1;
}
