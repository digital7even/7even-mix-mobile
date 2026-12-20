// 7evenMIX – gemeinsamer Kern: Zeitlinie des Mixes.
// Tonart-Verträglichkeit, Abschnitte, Beatgrid (fest und Flex), Sicherheit des Rasters,
// Lage der Übergänge und des Nachlaufs, Tempo-Spur, Kurvenwerte und Vocal-Drop-Geometrie.
// Braucht util.js und model.js. Tracks kommen über find(id) herein, damit der Kern keinen App-Zustand kennt.

const cam = t => { if (!t || t.key == null) return null; const pc = t.minor ? (t.key + 3) % 12 : t.key; return { n: ((pc * 7) % 12 + 7) % 12 + 1, l: t.minor ? 'A' : 'B' }; };
function compat(a, b) { const x = cam(a), y = cam(b); if (!x || !y) return -1; const d = Math.min((x.n - y.n + 12) % 12, (y.n - x.n + 12) % 12); if (d === 0 || (x.l === y.l && d === 1)) return 2; if ((x.l === y.l && d === 2) || (x.l !== y.l && d === 1)) return 1; return 0; }

/* Abschnitte eines Tracks: t.parts = [{ b: Startschlag, type, u: unsicher }], Ende = nächster Start bzw. Track-Ende */
const PT = { intro: { n: 'Intro', c: '#4a86ef' }, midintro: { n: 'Midintro', c: '#14c9d6' }, break: { n: 'Break', c: '#8a8a8a' }, climax: { n: 'Climax', c: '#ff2e93' }, outro: { n: 'Kick Outro', c: '#a634e7' } };
const PTK = Object.keys(PT);
function partsOf(t, mult) {
  if (!t || !t.parts || !t.parts.length || !t.bpm || !t.dur) return [];
  mult = mult || 1; const nB = gridOf(t, 1).bAt(t.dur), cnt = {}, tot = {};
  t.parts.forEach(p => tot[p.type] = (tot[p.type] || 0) + 1);
  return t.parts.map((p, i) => { cnt[p.type] = (cnt[p.type] || 0) + 1; const e = i + 1 < t.parts.length ? t.parts[i + 1].b : nB;
    return { i, b: p.b * mult, e: e * mult, type: p.type, u: !!p.u, label: PT[p.type].n + (tot[p.type] > 1 ? ' ' + cnt[p.type] : '') }; });
}

/* Beatgrid eines Tracks: fest (bpm, t0) oder Flex-Grid (Marker {b, t}).
   mult: halbes/doppeltes Tempo im Mix (Schläge werden umgezählt). */
/* Wie sicher sitzt das Beatgrid? Je 16 Schläge wird die Anschlags-Hüllkurve (wave.ka) über eine Schlagperiode gefaltet.
   Bei einem passenden Raster liegt der stärkste Anschlag in vielen Fenstern direkt auf der Linie (±10 ms);
   bei Versatz, halbem Schlag daneben oder falschem Tempo kaum noch. Gilt auch für von Hand geänderte Raster. */
const GC_MIN = 0.22;
function gridConf(t) {
  const w = t && t.wave, ka = w && w.ka; if (!ka || !ka.length || !t.bpm) return null;
  const key = [t.bpm, t.t0, t.gm ? JSON.stringify(t.gm) : '', ka.length].join('|'); if (t._gc && t._gc.k === key) return t._gc.v;
  const g = gridOf(t), R = w.hr || 1000, n = ka.length, nb = Math.floor(g.bAt(n / R)); let clear = 0, hit = 0;
  for (let b = Math.max(0, Math.ceil(g.bAt(0))); b + 16 <= nb; b += 16) {
    const P = (g.bt(b + 16) - g.bt(b)) / 16, h = Math.round(P * R / 2); if (h < 20) continue; const prof = new Float64Array(2 * h); let used = 0;
    for (let k = b; k < b + 16; k++) { const c = Math.round(g.bt(k) * R); if (c - h < 0 || c + h >= n) continue; for (let o = -h; o < h; o++) prof[o + h] += ka[c + o]; used++; }
    if (used < 8) continue;
    let bi = 0, mean = 0, mx = -1; for (let i = 0; i < 2 * h; i++) { const v = (prof[Math.max(0, i - 1)] + prof[i] + prof[Math.min(2 * h - 1, i + 1)]) / 3; mean += v; if (v > mx) { mx = v; bi = i; } }
    mean /= 2 * h; if (mx / (mean || 1) < 1.5) continue;
    clear++; if (Math.abs(bi - h) / R <= 0.010) hit++;
  }
  const v = clear >= 8 ? { s: hit / clear, n: clear, ok: hit / clear >= GC_MIN } : { s: 0, n: clear, ok: false, few: true };
  Object.defineProperty(t, '_gc', { value: { k: key, v }, enumerable: false, configurable: true, writable: true }); return v;
}
// unsicher = Raster sollte man sich ansehen (noch nicht von Hand bestätigt)
const gridUnsure = t => { if (t.gridOk) return false; const c = gridConf(t); return !!c && !c.ok; };
function gridOf(t, mult) {
  mult = mult || 1;
  const gm = t.gm && t.gm.length >= 2 ? t.gm : null, P = 60 / t.bpm;
  const seg = b => { let i = 0; while (i < gm.length - 2 && b > gm[i + 1].b) i++; return i; };
  const segT = s => { let i = 0; while (i < gm.length - 2 && s > gm[i + 1].t) i++; return i; };
  const bt = b => { if (!gm) return t.t0 + b * P; const i = seg(b), a = gm[i], c = gm[i + 1]; return a.t + (b - a.b) * (c.t - a.t) / (c.b - a.b); };
  const bAt = s => { if (!gm) return (s - t.t0) / P; const i = segT(s), a = gm[i], c = gm[i + 1]; return a.b + (s - a.t) * (c.b - a.b) / (c.t - a.t); };
  const bpmAt = b => { if (!gm) return t.bpm; const i = seg(b); return 60 * (gm[i + 1].b - gm[i].b) / (gm[i + 1].t - gm[i].t); };
  return { bt: b => bt(b / mult), bAt: s => bAt(s) * mult, bpmAt: b => bpmAt(b / mult) * mult, bpm: t.bpm * mult, flex: !!gm };
}
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 120; };
function autoOut(g, dur, minB, len, t, mult) {
  const nB = Math.floor(g.bAt(dur)), ps = partsOf(t, mult), lc = ps.filter(p => p.type === 'climax').pop();
  if (lc) { // Übergang beginnt am Ende des letzten Climax; endet der Track mit dem Climax, läuft der Übergang in dessen letzte Takte
    let out = lc.e >= nB - 2 ? lc.e - len : lc.e;
    if (out + len > nB) out = nB - len;
    return Math.max(minB, Math.floor(out / 4) * 4);
  }
  let end = Math.floor(nB / 16) * 16; if (end - len < minB) end = Math.floor(nB / 4) * 4;
  return Math.max(minB, end - len);
}
/* Mix-Layout in Beats. β = Master-Schlag (Schlag 0 = Downbeat des ersten Tracks).
   Tempo-Spur: In Solo-Abschnitten läuft jeder Track in seinem eigenen Tempo; im Übergang
   gleichen sich beide an, je nach Einstellung mit Tempo-Range vor, im oder nach dem Übergang. */
function mixLayout(m, find) {
  const its = m.items.map(it => ({ t: find(it.tid), mult: it.mult || 1 }));
  const ok = its.length && its.every(x => x.t && x.t.bpm && x.t.dur);
  if (!ok) return { ok: false, T: [], X: [], total: 0, Bm: m.tempo && m.tempo.bpm || 150, Pm: 0.4 };
  const n = its.length, G = its.map(x => gridOf(x.t, x.mult)), off = [0], bS = [G[0].bAt(0)], bE = [], X = [];
  for (let i = 0; i < n; i++) {
    bE[i] = off[i] + G[i].bAt(its[i].t.dur);
    if (i < n - 1) {
      const tr = m.trans[i], len = tr.bars * 4, prev = i > 0 ? m.trans[i - 1] : null;
      const minB = prev ? prev.in + prev.bars * 4 : Math.ceil(G[i].bAt(0));
      const out = tr.out == null ? autoOut(G[i], its[i].t.dur, prev ? minB : 0, len, its[i].t, its[i].mult) : tr.out;
      let warn = '';
      if (prev && out < minB) warn = 'Position liegt im vorherigen Übergang – Übergänge überlappen.';
      const bTs = off[i] + out, bTe = bTs + len;
      if (bTe > bE[i] + 0.1) warn = warn || 'Track A ist zu Ende, bevor der Übergang fertig ist.';
      bE[i] = Math.min(bE[i], bTe);
      off[i + 1] = bTs - tr.in + (tr.nudge || 0) / 1000 * G[i + 1].bpm / 60;
      bS[i + 1] = Math.max(bTs, off[i + 1] + G[i + 1].bAt(0));
      X.push({ bTs, bTe, out, len, warn, inB: tr.in });
    }
  }
  // Nachlauf: Track A läuft nach dem Übergang weiter (höchstens bis sein Track endet bzw. bis der nächste Übergang von Track B beginnt)
  for (let i = 0; i < n - 1; i++) { const tl = tailOf(m.trans[i]); if (!tl.len) continue; const x = X[i], endA = off[i] + G[i].bAt(its[i].t.dur), lim = X[i + 1] ? X[i + 1].bTs : Infinity;
    bE[i] = Math.max(x.bTe, Math.min(endA, lim, tl.len < 0 ? Infinity : x.bTe + tl.len)); x.tail = bE[i] - x.bTe; }
  const nat = (i, b) => G[i].bpmAt(b - off[i]);
  const fixed = m.tempo && m.tempo.mode === 'fixed', Bf = (m.tempo && m.tempo.bpm) || G[0].bpm;
  // Tempo-Bereiche: {a, b, f(β)} in Master-Schlägen
  const regs = [];
  if (!fixed) {
    let solo0 = bS[0];
    for (let i = 0; i < n - 1; i++) {
      const x = X[i], tr = m.trans[i], R = Math.max(1, (tr.ramp && tr.ramp.bars) || 16) * 4, pos = (tr.ramp && tr.ramp.pos) || 'in';
      const prevB = i > 0 ? X[i - 1].bTe : bS[0], nextB = i + 1 < n - 1 ? X[i + 1].bTs : bE[i + 1];
      let r0, r1, l0, l1, lockTrack;
      if (pos === 'custom') { // eigener Bereich: Beginn/Ende in Schlägen ab Übergangsbeginn, frei vor, in oder nach den Übergang
        const ra = tr.ramp.a != null ? tr.ramp.a : 0, rb = tr.ramp.b != null ? tr.ramp.b : x.bTe - x.bTs;
        r0 = clamp(x.bTs + ra, Math.max(prevB, solo0), nextB - 0.25); r1 = clamp(x.bTs + rb, r0 + 0.25, nextB); l0 = l1 = null; }
      else if (pos === 'before') { r0 = Math.max(prevB, x.bTs - R); r1 = x.bTs; l0 = x.bTs; l1 = x.bTe; lockTrack = i + 1; }
      else if (pos === 'after') { l0 = x.bTs; l1 = x.bTe; r0 = x.bTe; r1 = Math.min(nextB, x.bTe + R); lockTrack = i; }
      else { r0 = x.bTs; r1 = x.bTe; l0 = l1 = null; }
      const soloEnd = pos === 'before' || pos === 'custom' ? r0 : x.bTs;
      if (soloEnd > solo0) regs.push({ a: solo0, b: soloEnd, f: (k => b => nat(k, b))(i) });
      const ta = nat(i, r0), tb = nat(i + 1, r1);
      if (pos === 'after') { regs.push({ a: l0, b: l1, f: b => nat(i, b) }); }
      if (r1 > r0) { const sh = rampShape(tr.ramp && tr.ramp.shape, r1 - r0); regs.push({ a: r0, b: r1, f: b => ta + (tb - ta) * sh((b - r0) / (r1 - r0)) }); }
      if (pos === 'before') regs.push({ a: l0, b: l1, f: b => nat(i + 1, b) });
      x.r0 = r0; x.r1 = r1; x.tA = ta; x.tB = tb;
      solo0 = pos === 'after' || pos === 'custom' ? r1 : x.bTe;
    }
    regs.push({ a: solo0, b: bE[n - 1] + 1, f: b => nat(n - 1, b) });
  }
  const tempoAt = b => {
    if (fixed) return Bf;
    for (const r of regs) if (b >= r.a && b < r.b) return r.f(b);
    return b < bS[0] ? nat(0, b) : nat(n - 1, b);
  };
  // Zeitachse: Viertelschläge aufsummieren
  const b0 = bS[0], bEnd = bE[n - 1], K = Math.ceil((bEnd - b0) * 4) + 2, tc = new Float64Array(K), tq = new Float32Array(K);
  for (let k = 0; k < K; k++) tq[k] = tempoAt(b0 + k / 4);
  for (let k = 1; k < K; k++) tc[k] = tc[k - 1] + 0.25 * 60 / ((tq[k - 1] + tq[k]) / 2);
  const tOfB = b => { const x = (b - b0) * 4, k = clamp(Math.floor(x), 0, K - 2), f = x - k; return tc[k] + f * (tc[k + 1] - tc[k]); };
  const bOfT = t => { let lo = 0, hi = K - 1; while (hi - lo > 1) { const md = (lo + hi) >> 1; if (tc[md] <= t) lo = md; else hi = md; } const f = tc[hi] > tc[lo] ? (t - tc[lo]) / (tc[hi] - tc[lo]) : 0; return b0 + (lo + f) / 4; };
  const T = its.map((x, i) => {
    const e = { i, t: x.t, mult: x.mult, g: G[i], off: off[i], bS: bS[i], bE: bE[i], S: tOfB(bS[i]), E: tOfB(bE[i]) };
    e.tauAt = T2 => G[i].bt(bOfT(T2) - off[i]);
    e.rateAt = T2 => { const b = bOfT(T2); return tempoAt(b) / nat(i, b); };
    // Stützstellen Ausgabezeit → Quellzeit für die Zeitverzerrung (Viertelschläge)
    e.map = () => {
      const mt = [], ms = [];
      for (let b = bS[i]; ; b = Math.min(bE[i], Math.floor(b * 4 + 1e-6) / 4 + 0.25)) { mt.push(tOfB(b) - e.S); ms.push(G[i].bt(b - off[i])); if (b >= bE[i]) break; }
      if (mt.length < 2) { mt.push(mt[0] + 0.01); ms.push(ms[0] + 0.01); }
      return { mapT: Float64Array.from(mt), mapS: Float64Array.from(ms) };
    };
    const rs = []; for (let b = bS[i]; b <= bE[i]; b += 4) rs.push(tempoAt(b) / nat(i, b)); e.rMin = Math.min(...rs); e.rMax = Math.max(...rs);
    return e;
  });
  for (const x of X) { x.Ts = tOfB(x.bTs); x.Te = tOfB(x.bTe); x.Tt = tOfB(x.bTe + (x.tail || 0)); if (x.r0 != null) { x.Tr0 = tOfB(x.r0); x.Tr1 = tOfB(x.r1); } }
  const Bm = tempoAt(bS[0]);
  return { ok: true, T, X, total: tOfB(bEnd), Bm, Pm: 60 / Bm, fixed, tempoAt, tOfB, bOfT, b0 };
}

const bend = (t, c) => Math.abs(c) < 1e-3 ? t : (Math.exp(6 * c * t) - 1) / (Math.exp(6 * c) - 1);
function curveVal(pts, u) {
  if (u <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb, c] = pts[i]; return b - a < 1e-9 ? vb : va + (vb - va) * bend((u - a) / (b - a), c || 0); }
  return pts[pts.length - 1][1];
}
// Wirksame Kurvenpunkte: Mit Nachlauf sitzt der letzte Lautstärkepunkt von Track A am Ende des Nachlaufs (gespeichert bleibt u = 1)
function effPts(pts, lane, side, x) {
  if (lane !== 'vol' || side !== 'A' || !x || !(x.tail > 0) || !pts.length) return pts;
  const q = pts.slice(), k = q.length - 1; q[k] = [1 + x.tail / x.len, q[k][1], q[k][2]]; return q;
}
function laneVal(m, L, i, lane, T) {
  const xo = L.X[i], xi = i > 0 ? L.X[i - 1] : null, d = LANES.find(l => l.k === lane).d;
  if (xo && T >= xo.Ts) { const pts = effPts(m.trans[i].lanes[lane].A, lane, 'A', xo); return curveVal(pts, clamp((T - xo.Ts) / (xo.Te - xo.Ts), 0, Math.max(1, pts[pts.length - 1][0]))); }
  if (xi) return curveVal(m.trans[i - 1].lanes[lane].B, clamp((T - xi.Ts) / (xi.Te - xi.Ts), 0, 1));
  return d;
}
const dbOf = v => v >= .5 ? (v - .5) * 12 : 20 * Math.log10(Math.max(v / .5, .01));
const lpF = v => v < .5 ? 70 * Math.pow(20000 / 70, v / .5) : 20000;
const hpF = v => v > .5 ? 10 * Math.pow(9000 / 10, (v - .5) / .5) : 10;

// Wie lange ein Echo-Out nachklingt (Sekunden)
const echoTail = (L, x, ec) => { const d = ec.len * 60 / L.tempoAt(x.bTe - 0.5); return Math.min(10, d * Math.log(0.001) / Math.log(Math.max(0.05, ec.fb))); };

/* ---------- Vocal-Drop: kurzer Ausschnitt aus Track B, schon in Track A eingeblendet ----------
   Gespeichert am Übergang i (A = Track i, B = Track i+1): tr.drops = [{ at: Beginn in Schlägen ab Übergangsbeginn (auch davor),
   src: Beginn im Track B (seine eigenen Schläge), len: Länge in Schlägen, gain, vf: Vocal-Filter, echo,
   vol: { on, db, fi, fo (ms), cv }, flt: { on, amt (0–1), fi, fo (Schläge), cv } }].
   Der Ausschnitt wird wie ein Track zeitverzerrt (Tempo an dieser Stelle, Keylock), dann gefiltert und fertig in einen Puffer gerechnet.
   Track A wird für die Dauer gedrosselt: Lautstärke und Hochpass (Bass raus) mit eigenem Ein- und Ausblenden. */
const DROP_DEF = () => ({ len: 8, gain: 1, vf: true, echo: false, vol: { on: true, db: -18, fi: 5, fo: 5, cv: 'lin' }, flt: { on: true, amt: 0.7, fi: 0.5, fo: 1, cv: 'soft' } });
const dropsOf = tr => (tr && tr.drops) || [];
function dropGeo(m, L) {
  const out = []; if (!L || !L.ok) return out;
  L.X.forEach((x, i) => {
    const eA = L.T[i], eB = L.T[i + 1]; if (!eB) return;
    dropsOf(m.trans[i]).forEach((d, j) => {
      if (d.hide) return;
      const len = Math.max(1, d.len || 8), P0 = clamp(x.bTs + (d.at || 0), eA.bS, Math.max(eA.bS, eA.bE - len)), P1 = P0 + len;
      const T0 = L.tOfB(P0), T1 = L.tOfB(P1), bl = 60 / L.tempoAt(P0);
      const v = d.vol || {}, fl = d.flt || {};
      const pre = Math.max(v.on ? (v.fi || 0) / 1000 : 0, fl.on ? (fl.fi || 0) * bl : 0), post = Math.max(v.on ? (v.fo || 0) / 1000 : 0, fl.on ? (fl.fo || 0) * bl : 0);
      out.push({ i, j, d, eB, P0, P1, T0, T1, bl, pre, post, tOf: L.tOfB });
    });
  });
  return out;
}
const dShape = (cv, u) => { u = clamp(u, 0, 1); return cv === 'soft' ? u * u * (3 - 2 * u) : cv === 'steep' ? 1 - Math.pow(1 - u, 3) : u; };
function duckW(T, T0, T1, fi, fo, cv) {
  if (T < T0 - fi || T > T1 + fo) return 0;
  if (T < T0) return fi > 0 ? dShape(cv, (T - (T0 - fi)) / fi) : 1;
  if (T <= T1) return 1;
  return fo > 0 ? 1 - dShape(cv, (T - T1) / fo) : 0;
}
const duckGain = db => db <= -60 ? 0 : Math.pow(10, db / 20);
// Kurvenwert von Track i einschließlich Vocal-Drops: 'vol' wird gedrosselt, 'filterHP' (nur der Hochpass) angehoben
function laneValD(m, L, i, lane, T, DG) {
  if (lane === 'filterHP') {
    let v = laneVal(m, L, i, 'filter', T);
    for (const g of DG) { const fl = g.d.flt; if (!fl || !fl.on || g.i !== i) continue; const w = duckW(T, g.T0, g.T1, (fl.fi || 0) * g.bl, (fl.fo || 0) * g.bl, fl.cv); if (w > 0) v = Math.max(v, 0.5 + w * clamp(fl.amt, 0, 1) * 0.35); }
    return v;
  }
  let v = laneVal(m, L, i, lane, T);
  if (lane === 'vol') for (const g of DG) { const vo = g.d.vol; if (!vo || !vo.on || g.i !== i) continue; const w = duckW(T, g.T0, g.T1, (vo.fi || 0) / 1000, (vo.fo || 0) / 1000, vo.cv); if (w > 0) v *= 1 - w * (1 - duckGain(vo.db)); }
  return v;
}
// Abschnitte, in denen Kurven abgetastet werden: Übergänge (120/s) und Vocal-Drops (fein, für kurze Blenden); ohne Überlappung
function trackSegs(L, i, DG) {
  const raw = []; if (i > 0) raw.push([L.X[i - 1].Ts, L.X[i - 1].Te, 120]); if (L.X[i]) raw.push([L.X[i].Ts, L.X[i].Te, 120]); if (L.X[i] && L.X[i].tail > 0) raw.push([L.X[i].Te, L.X[i].Tt + 0.01, 120]);
  for (const g of DG) if (g.i === i) raw.push([g.T0 - g.pre - 0.01, g.T1 + g.post + 0.01, 1000]);
  const pts = [...new Set(raw.flatMap(r => [r[0], r[1]]))].sort((a, b) => a - b), out = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1], mid = (a + b) / 2; let dens = 0;
    for (const r of raw) if (mid > r[0] && mid < r[1]) dens = Math.max(dens, r[2]);
    if (!dens) continue; const last = out[out.length - 1];
    if (last && Math.abs(last[1] - a) < 1e-9 && last[2] === dens) last[1] = b; else out.push([a, b, dens]);
  }
  return out;
}
