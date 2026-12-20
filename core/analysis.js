// 7evenMix Analyse-Engine (läuft im Web Worker)
// Onset-Funktion (Spectral Flux) -> Autokorrelation -> konstantes Beatgrid (Phasen-Histogramm)
// Downbeat über Energie-Neuheit pro Takt, Key über Chroma + Krumhansl-Profile, LUFS nach ITU-R BS.1770
const FFTC = {};
function fftTables(n) {
  if (FFTC[n]) return FFTC[n];
  const rev = new Uint32Array(n), bits = Math.log2(n);
  for (let i = 0; i < n; i++) { let r = 0, x = i; for (let b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(-2 * Math.PI * i / n); sin[i] = Math.sin(-2 * Math.PI * i / n); }
  return (FFTC[n] = { rev, cos, sin });
}
function fft(re, im) {
  const n = re.length, { rev, cos, sin } = fftTables(n);
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, c = cos[k], s = sin[k];
        const tr = re[b] * c - im[b] * s, ti = re[b] * s + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}
function hann(n) { const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n); return w; }

function biq(type, f, fs, q, g) {
  const w0 = 2 * Math.PI * f / fs, c = Math.cos(w0), al = Math.sin(w0) / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'hs') {
    const A = Math.pow(10, g / 40), s = 2 * Math.sqrt(A) * al;
    b0 = A * ((A + 1) + (A - 1) * c + s); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - s);
    a0 = (A + 1) - (A - 1) * c + s; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - s;
  } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}
function loudness(chs, fs) {
  const seg = Math.round(fs * 0.1), nseg = Math.floor(chs[0].length / seg);
  const pw = new Float64Array(nseg);
  const k1 = biq('hs', 1681.97, fs, 0.7072, 3.9998), k2 = biq('hp', 38.135, fs, 0.5003);
  let peak = 0;
  for (const x of chs) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0, w1 = 0, w2 = 0;
    const n = nseg * seg;
    for (let i = 0; i < n; i++) {
      const v = x[i]; const av = v < 0 ? -v : v; if (av > peak) peak = av;
      const y = k1[0] * v + k1[1] * x1 + k1[2] * x2 - k1[3] * y1 - k1[4] * y2; x2 = x1; x1 = v; y2 = y1; y1 = y;
      const z = k2[0] * y + k2[1] * z1 + k2[2] * z2 - k2[3] * w1 - k2[4] * w2; z2 = z1; z1 = y; w2 = w1; w1 = z;
      pw[(i / seg) | 0] += z * z;
    }
  }
  const blocks = [];
  for (let i = 0; i + 4 <= nseg; i++) blocks.push((pw[i] + pw[i + 1] + pw[i + 2] + pw[i + 3]) / (4 * seg));
  const L = p => -0.691 + 10 * Math.log10(p + 1e-12);
  let g1 = blocks.filter(p => L(p) > -70);
  if (!g1.length) return { lufs: -70, peak: 20 * Math.log10(peak + 1e-9) };
  const m1 = g1.reduce((a, b) => a + b, 0) / g1.length, thr = L(m1) - 10;
  const g2 = g1.filter(p => L(p) > thr), m2 = g2.reduce((a, b) => a + b, 0) / Math.max(1, g2.length);
  return { lufs: L(m2), peak: 20 * Math.log10(peak + 1e-9) };
}

const KMAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KMIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) {
  const n = a.length; let ma = 0, mb = 0; for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; } ma /= n; mb /= n;
  let s = 0, sa = 0, sb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; s += x * y; sa += x * x; sb += y * y; }
  return s / Math.sqrt(sa * sb + 1e-12);
}


// Feinausrichtung am echten Kick: Der ganze Track wird für viele Tempo-Kandidaten auf einen Schlag
// „gefaltet“ (0,5 ms Auflösung). Das Tempo, bei dem der Anschlag am schärfsten wird, gewinnt;
// die Grid-Linie liegt dann auf dem steilsten Anstieg – also dem Klick der Kick, nicht ihrem Körper.
function foldProfile(env, rate, bpm) {
  const P = 60 / bpm * rate, nb = Math.max(8, Math.round(P)), f = new Float64Array(nb), c = new Float64Array(nb);
  // Rundungsfest einsortieren: bei glatten Perioden (z. B. 150 BPM = genau 800 Werte) fielen sonst einzelne Fächer leer
  for (let j = 0; j < env.length; j++) { const k = Math.min(nb - 1, Math.floor((j % P) * nb / P + 1e-6)); f[k] += env[j]; c[k]++; }
  for (let k = 0; k < nb; k++) if (!c[k]) { const a = (k + nb - 1) % nb, b = (k + 1) % nb; f[k] = (f[a] / (c[a] || 1) + f[b] / (c[b] || 1)) / 2; c[k] = 1; } // leere Fächer auffüllen statt als Einbruch zu werten
  let mean = 0; for (let k = 0; k < nb; k++) { f[k] /= c[k] || 1; mean += f[k]; } mean /= nb;
  const sm = new Float64Array(nb); for (let k = 0; k < nb; k++) sm[k] = (f[(k + nb - 1) % nb] + f[k] + f[(k + 1) % nb]) / 3;
  let best = -Infinity, at = 0;
  for (let k = 0; k < nb; k++) { const d = sm[(k + 4) % nb] - sm[k]; if (d > best) { best = d; at = k; } }
  return { score: best / (mean || 1), at, sm, nb, P };
}
const SNAP = 0.2; // BPM-Abstand zur ganzen Zahl, bis zu dem automatisch gerundet wird
function refineGrid(mono, sr, bpm, t0) {
  const rate = 2000, h = sr / rate, m = Math.floor(mono.length / h), env = new Float32Array(m);
  // Mittelwert statt Spitze: Hardstyle-Master sind so limitiert, dass Spitzen fast konstant sind
  for (let j = 0; j < m; j++) { let sum = 0; const s0 = Math.floor(j * h), s1 = Math.floor((j + 1) * h); for (let i = s0; i < s1; i++) sum += mono[i] < 0 ? -mono[i] : mono[i]; env[j] = sum / Math.max(1, s1 - s0); }
  let best = null;
  const tryB = b => { const r = foldProfile(env, rate, b); if (!best || r.score > best.score) best = Object.assign(r, { bpm: b }); return r; };
  for (let b = bpm - 0.15; b <= bpm + 0.15; b += 0.005) tryB(b);
  const c0 = best.bpm; for (let b = c0 - 0.005; b <= c0 + 0.005; b += 0.0005) tryB(b);
  if (!(best.score > 0.08)) return { bpm, t0, refined: false, env, rate };
  // Produzierte Tracks laufen praktisch immer auf ganzen (oder halben) BPM
  // Glatte Tempi: bis 0,20 neben einer ganzen Zahl wird gerundet (157,80 → 158, 158,20 → 158),
  // alles dazwischen bleibt so, wie es gemessen wurde. Die Phase wird für das gerundete Tempo neu bestimmt.
  { const c = Math.round(best.bpm); if (Math.abs(best.bpm - c) <= SNAP + 1e-9) best = Object.assign(foldProfile(env, rate, c), { bpm: c }); }
  // Anschlag = halbe Höhe des steilsten Sprungs
  const { sm, nb, at } = best, lo = sm[at], hi = sm[(at + 6) % nb];
  let k = at, steps = 0; while (steps < 8 && sm[k % nb] < lo + 0.5 * (hi - lo)) { k++; steps++; }
  let phase = (k % nb) / nb * (60 / best.bpm);
  // Kick-Anschlag über den Klick (Höhenanteil) bestimmen: Bei Kicks, deren Körper erst nach dem Anschlag
  // laut wird (typisch bei stark limitierten Hardstyle-Mastern), liegt der Lautstärke-Anstieg sonst zu spät.
  { const hf = new Float32Array(m); let px = 0;
    for (let j = 0; j < m; j++) { let sum = 0; const s0 = Math.floor(j * h), s1 = Math.floor((j + 1) * h); for (let i = s0; i < s1; i++) { const d = mono[i] - px; sum += d < 0 ? -d : d; px = mono[i]; } hf[j] = sum / Math.max(1, s1 - s0); }
    const fp = foldProfile(hf, rate, best.bpm), sm2 = fp.sm, n2 = fp.nb;
    let at2 = 0; for (let q = 0; q < n2; q++) if (sm2[q] > sm2[at2]) at2 = q;
    const srt = Array.from(sm2).sort((a, b) => a - b), med = srt[n2 >> 1], mean = srt.reduce((a, b) => a + b, 0) / n2;
    if (sm2[at2] > 1.5 * med) {
      const half = mean + 0.5 * (sm2[at2] - mean); let q = at2, st = 0; while (st < 20 && sm2[(q - 1 + n2) % n2] > half) { q--; st++; }
      const P = 60 / best.bpm, ph2 = ((q + n2) % n2) / n2 * P;
      let dd = ph2 - phase; dd -= Math.round(dd / P) * P;           // Abstand zum bisherigen Anschlag, auf ±½ Schlag gebracht
      // Nur übernehmen, wenn der Klick vor dem Lautstärke-Anstieg liegt (bis knapp ½ Schlag davor). Offbeat-Hi-Hats liegen
      // ½ Schlag hinter der Kick und damit nie davor. Rollende Bässe nach der Kick verschieben den Anstieg sonst weit nach hinten.
      // Liegt der Klick genau „gegenüber“ (etwa ½ Schlag), entscheidet die grobe Onset-Phase aus der Tempo-Erkennung,
      // welcher der beiden Kandidaten die Kick ist (lauter Bass auf dem Offbeat vs. helle Offbeat-Hi-Hat).
      const cd = (a, b) => { let d = Math.abs(a - b) % P; return Math.min(d, P - d); }, t0c = ((t0 % P) + P) % P;
      const nearer = isFinite(t0) && cd(ph2, t0c) + 0.02 < cd(phase, t0c);
      if ((dd <= 0.01 && dd >= -0.48 * P) || nearer) phase = ((phase + dd) % P + P) % P;
    } }
  return { bpm: Math.round(best.bpm * 10000) / 10000, t0: phase, refined: true, score: best.score, env, rate };
}

// Beat-Tracker: folgt Schlag für Schlag der Kick, indem jede Stelle mit der Kick-Vorlage des
// Tracks verglichen wird. Liefert beobachtete Schlagzeiten (oder null, wo keine Kick ist).
function trackBeats(env, rate, bpm, t0, dur) {
  const prof = foldProfile(env, rate, bpm), { sm, nb, at } = prof;
  const A = 20, B = 60, L = A + B, tpl = new Float64Array(L); // Vorlage −10 … +30 ms um den Anschlag
  for (let i = 0; i < L; i++) tpl[i] = sm[((at + 2 - A + i) % nb + nb) % nb];
  let mu = 0; for (const v of tpl) mu += v; mu /= L; let nt = 0; for (let i = 0; i < L; i++) { tpl[i] -= mu; nt += tpl[i] * tpl[i]; } nt = Math.sqrt(nt) || 1;
  const corrAt = c => {
    if (c - A < 0 || c + B >= env.length) return -1;
    let m = 0; for (let i = 0; i < L; i++) m += env[c - A + i]; m /= L;
    let s = 0, n = 0; for (let i = 0; i < L; i++) { const v = env[c - A + i] - m; s += v * tpl[i]; n += v * v; }
    return s / (nt * Math.sqrt(n || 1e-12));
  };
  const P0 = 60 / bpm, W = Math.round(0.15 * P0 * rate);
  const search = c0 => { let best = -1, bd = 0; for (let d = -W; d <= W; d++) { const r = corrAt(c0 + d); if (r > best) { best = r; bd = d; } } return { best, bd }; };
  // Schwelle aus dem Track selbst: Kicks sind dort, wo die Vorlage deutlich passt
  const probe = []; for (let t = t0; t < dur - 0.05; t += P0 * 3) probe.push(search(Math.round(t * rate)).best);
  probe.sort((x, y) => x - y); const thr = Math.max(0.3, 0.5 * (probe[Math.floor(probe.length * 0.9)] || 0.8));
  const out = [], hist = [];
  let pred = t0;
  for (let k = 0; pred < dur - 0.05; k++) {
    const c0 = Math.round(pred * rate), r = search(c0);
    if (r.best > thr) { const obs = (c0 + r.bd) / rate; out.push({ k, t: obs, c: r.best }); hist.push({ k, t: obs }); if (hist.length > 8) hist.shift(); }
    else out.push(null);
    // nächste Position: lokales Tempo aus den letzten beobachteten Schlägen (lineare Regression)
    if (hist.length >= 3) {
      let sk = 0, st = 0, skk = 0, skt = 0; for (const h of hist) { sk += h.k; st += h.t; skk += h.k * h.k; skt += h.k * h.t; }
      const n = hist.length, den = n * skk - sk * sk, slope = den ? (n * skt - sk * st) / den : P0;
      const Pl = Math.abs(slope / P0 - 1) < 0.08 ? slope : P0, ic = (st - Pl * sk) / n;
      pred = ic + Pl * (k + 1);
    } else pred = (hist.length ? hist[hist.length - 1].t + (k + 1 - hist[hist.length - 1].k) * P0 : t0 + (k + 1) * P0);
  }
  return out;
}
// Flex-Grid: Der Track wird in Abschnitte von 64 Schlägen geteilt; jeder bekommt per Faltung
// sein eigenes Tempo. Nur wenn mindestens zwei aufeinanderfolgende, klar messbare Abschnitte
// übereinstimmend vom Gesamttempo abweichen, entstehen Grid-Marker – sonst bleibt das Raster fest.
function segFold(env, rate, a, b, bpm) {
  const sub = env.subarray(Math.max(0, a), Math.min(env.length, b));
  let best = null;
  for (let c = bpm * 0.96; c <= bpm * 1.04; c += 0.05) { const r = foldProfile(sub, rate, c); if (!best || r.score > best.score) best = Object.assign(r, { bpm: c }); }
  const c0 = best.bpm; for (let c = c0 - 0.05; c <= c0 + 0.05; c += 0.005) { const r = foldProfile(sub, rate, c); if (r.score > best.score) best = Object.assign(r, { bpm: c }); }
  const { sm, nb, at } = best, lo = sm[at], hi = sm[(at + 6) % nb];
  let k = at, st = 0; while (st < 8 && sm[k % nb] < lo + 0.5 * (hi - lo)) { k++; st++; }
  return { bpm: best.bpm, score: best.score, phase: (k % nb) / nb * (60 / best.bpm) };
}
/* Flex-Grid: Tempowechsel und Versatz nach Breaks.
   1) Tiefton-Onsets (Kick, < 120 Hz) mit 400 Hz Auflösung.
   2) Tempo-Verlauf: je 8-s-Fenster (Schritt 2 s) Faltungs-Kontrast für Tempi ±15 % ums Grundtempo,
      dann Viterbi-Pfad mit Strafe für Wechsel – einzelne unklare Fenster (Breaks, Leads) springen nicht.
   3) Abschnitte mit abweichendem Tempo werden über ihre ganze Länge fein vermessen und nur behalten,
      wenn sie dort deutlich besser falten als im Grundtempo.
   4) Je Abschnitt Phase messen (wie bei der Grundanalyse); an den Übergängen das Ende des alten und den Anfang des neuen Rasters
      per Beat-Tracking verbinden (Tempo-Ranges, Versatz im Break); Ziel-Periode aus dem gemessenen Tempo im Übergang. */
function kickOnsets(mono, sr) {
  const R = 400, h = sr / R, m = Math.floor(mono.length / h), on = new Float32Array(m), k = 1 - Math.exp(-2 * Math.PI * 120 / sr);
  let y1 = 0, y2 = 0, pe = 0, j = 0, s = 0, c = 0, nx = h;
  for (let i = 0; i < mono.length && j < m; i++) {
    y1 += k * (mono[i] - y1); y2 += k * (y1 - y2); s += y2 * y2; c++;
    if (i + 1 >= nx) { const e = Math.sqrt(s / c); on[j] = Math.max(0, e - pe); pe = e; j++; s = 0; c = 0; nx = (j + 1) * h; }
  }
  return { on, R };
}
function foldContrast(on, R, s, e, T) {
  const P = R * 60 / T, B = 40, hb = new Float64Array(B); let tot = 0;
  s = Math.max(0, s); e = Math.min(on.length, e);
  for (let i = s; i < e; i++) { hb[Math.floor(((i - s) / P) % 1 * B)] += on[i]; tot += on[i]; }
  let mx = 0; for (let b = 0; b < B; b++) if (hb[b] > mx) mx = hb[b];
  return mx / (tot / B || 1);
}
function tempoPath(on, R, bpm) {
  const W = 8 * R, S = 2 * R, Ts = [], st = 0.25, nd = Math.floor(bpm * 0.15 / st);
  for (let d = -nd; d <= nd; d++) Ts.push(bpm + d * st);
  const K = Ts.length, v = [];
  for (let s = 0; s + W <= on.length; s += S) { const r = new Float32Array(K); for (let k = 0; k < K; k++) r[k] = Math.log(foldContrast(on, R, s, s + W, Ts[k])); v.push(r); }
  const N = v.length; if (N < 8) return null;
  const LB = 1.5, LS = 0.3, bp = []; let sc = Float64Array.from(v[0]);
  for (let w = 1; w < N; w++) {
    let bi = 0; for (let k = 1; k < K; k++) if (sc[k] > sc[bi]) bi = k;
    const ns = new Float64Array(K), b = new Int16Array(K);
    for (let k = 0; k < K; k++) {
      let best = sc[bi] - (k === nd ? LB / 3 : LB), bk = bi; // zurück ins Grundtempo ist wahrscheinlicher als hinaus
      for (let d = -2; d <= 2; d++) { const q = k + d; if (q < 0 || q >= K) continue; const x = sc[q] - LS * Math.abs(d); if (x > best) { best = x; bk = q; } }
      ns[k] = best + v[w][k]; b[k] = bk;
    }
    sc = ns; bp.push(b);
  }
  let k = 0; for (let i = 1; i < K; i++) if (sc[i] > sc[k]) k = i;
  const path = new Array(N); path[N - 1] = Ts[k];
  for (let w = N - 1; w > 0; w--) { k = bp[w - 1][k]; path[w - 1] = Ts[k]; }
  // dazu je Fenster das beste Tempo ohne Glättung und wie deutlich es heraussticht (für Tempo-Ranges in Übergängen)
  const raw = v.map(r => { let bi = 0; for (let q = 1; q < K; q++) if (r[q] > r[bi]) bi = q; const srt = Array.from(r).sort((x, y) => x - y); return { T: Ts[bi], m: r[bi] - srt[K >> 1] }; });
  return { path, raw, t: path.map((_, i) => (i * S + W / 2) / R) };
}
/* Anschlags-Hüllkurve (1 kHz): Anstieg der Log-Energie im Kick-Band (< 150 Hz, doppelt gewichtet) plus Höhen (> 2 kHz),
   je Band auf das 99. Perzentil normiert. Der Gipfel liegt am Anschlag – unabhängig davon, wie laut der Master ist. */
function bqAtk(sr, fc, hp) {
  const w = 2 * Math.PI * fc / sr, al = Math.sin(w) / (2 * 0.707), c = Math.cos(w), a0 = 1 + al;
  const b0 = (hp ? 1 + c : 1 - c) / 2 / a0, b1 = (hp ? -(1 + c) : 1 - c) / a0, b2 = b0, a1 = -2 * c / a0, a2 = (1 - al) / a0; let z1 = 0, z2 = 0;
  return x => { const y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; };
}
function attackEnv(mono, sr) {
  const l1 = bqAtk(sr, 150), l2 = bqAtk(sr, 150), h1 = bqAtk(sr, 2000, true), R = 1000, st = sr / R, n = Math.floor(mono.length / st);
  const lo = new Float64Array(n), hi = new Float64Array(n); let al = 0, ah = 0, c = 0, j = 0, nx = st;
  for (let i = 0; i < mono.length && j < n; i++) { const v = mono[i], l = l2(l1(v)), h = h1(v); al += l * l; ah += h * h; c++; if (i + 1 >= nx) { lo[j] = al / c; hi[j] = ah / c; al = ah = c = 0; j++; nx += st; } }
  const der = e => {
    const d = new Float32Array(e.length); for (let i = 2; i < e.length; i++) { const v = Math.log(1e-10 + e[i]) - Math.log(1e-10 + e[i - 2]); if (v > 0) d[i] = v; }
    const q = []; for (let i = 0; i < d.length; i += 3) q.push(d[i]); q.sort((a, b) => a - b); const p = q[Math.floor(0.99 * (q.length - 1))] || 1;
    for (let i = 0; i < d.length; i++) d[i] = Math.min(d[i] / p, 3); return d;
  };
  const dl = der(lo), dh = der(hi), env = new Float32Array(n); for (let i = 0; i < n; i++) env[i] = 2 * dl[i] + dh[i];
  return { env, lo, R };
}
// Wo liegen die Anschläge relativ zu den Schlägen? Faltung ±45 ms, Gipfel mit Feinanteil; sh = Schärfe (Gipfel / Mittel)
function alignOff(A, beats) {
  const w = 45, prof = new Float64Array(2 * w + 1); let used = 0;
  for (const b of beats) { const c = Math.round(b * A.R); if (c - w < 0 || c + w >= A.env.length) continue; for (let o = -w; o <= w; o++) prof[o + w] += A.env[c + o]; used++; }
  if (used < 8) return { off: 0, sh: 0 };
  const sm = prof.map((_, i) => (prof[Math.max(0, i - 1)] + prof[i] + prof[Math.min(2 * w, i + 1)]) / 3);
  let bi = 0, mean = 0; sm.forEach((v, i) => { mean += v; if (v > sm[bi]) bi = i; }); mean /= sm.length;
  let pos = bi - w; if (bi > 0 && bi < 2 * w) { const l = sm[bi - 1], c = sm[bi], r = sm[bi + 1], den = l - 2 * c + r; if (den < 0) pos += Math.max(-0.5, Math.min(0.5, 0.5 * (l - r) / den)); }
  let z = 0; for (let o = -3; o <= 3; o++) z = Math.max(z, sm[w + o]); // wie stark ist es genau auf der Linie?
  return { off: pos / A.R, sh: sm[bi] / (mean || 1), at0: z / (sm[bi] || 1) };
}
// Je 16 Schläge: 1, wenn die Anschläge klar und höchstens 15 ms neben den Schlaglinien liegen, sonst 0
function gridHits(A, bt, nb) {
  const v = [];
  for (let b = 0; b + 16 <= nb; b += 16) { const bs = []; for (let k = b; k < b + 16; k++) bs.push(bt(k)); const r = alignOff(A, bs); v.push(r.sh >= 1.5 && Math.abs(r.off) <= 0.015 ? 1 : 0); }
  return v;
}
// Robuster Versatz aus den 16-Schlag-Fenstern mit klaren Anschlägen (Ausreißer wie Clap-Gipfel zählen nicht)
function robustOff(A, bs) {
  const o = [];
  for (let i = 0; i + 16 <= bs.length; i += 16) { const r = alignOff(A, bs.slice(i, i + 16)); if (r.sh >= 1.5) o.push(r.off); }
  if (o.length < 3) return null;
  // größte Gruppe innerhalb von 6 ms; sie muss mindestens die Hälfte der klaren Fenster stellen
  o.sort((x, y) => x - y); let bi = 0, bn = 0;
  for (let i = 0, j = 0; i < o.length; i++) { while (o[i] - o[j] > 0.006) j++; if (i - j + 1 > bn) { bn = i - j + 1; bi = j; } }
  return bn >= 3 && bn >= o.length / 2 ? o[bi + (bn >> 1)] : null;
}
function flexGrid(mono, sr, env, rate, bpm, t0, dur, AE0) {
  const P = 60 / bpm, AE = AE0 || attackEnv(mono, sr);
  // Wie gut trifft das feste Raster die Anschläge? Passt es fast überall (≥ 90 % der Fenster), bleibt es fest.
  const nbF = Math.floor((dur - t0) / P), hitsF = gridHits(AE, b => t0 + b * P, nbF);
  const { on, R } = kickOnsets(mono, sr);
  const tp = tempoPath(on, R, bpm); if (!tp) return null;
  // Abschnitte gleichen Tempos (innerhalb 1,5 % des Grundtempos zählt als Grundtempo)
  let segs = [];
  tp.path.forEach((T, i) => {
    const g = Math.abs(T - bpm) / bpm <= 0.015 ? bpm : T, l = segs[segs.length - 1];
    if (l && Math.abs(l.T - g) < 0.6) l.e = i; else segs.push({ s: i, e: i, T: g });
  });
  const span = sg => [sg.s === 0 ? 0 : tp.t[sg.s], sg.e === tp.path.length - 1 ? dur : tp.t[sg.e]];
  const merge = () => { const o = []; for (const sg of segs) { const l = o[o.length - 1]; if (l && Math.abs(l.T - sg.T) < 0.6) l.e = sg.e; else o.push(Object.assign({}, sg)); } segs = o; };
  // Abweichende Abschnitte prüfen und fein vermessen
  for (const sg of segs) {
    if (sg.T === bpm) continue;
    const [a, b] = span(sg), s = Math.round((a + 2) * R), e = Math.round((b - 2) * R);
    if (b - a < 16) { sg.T = bpm; continue; }
    let bT = sg.T, bc = 0;
    for (let T = sg.T - 1; T <= sg.T + 1; T += 0.01) { const c = foldContrast(on, R, s, e, T); if (c > bc) { bc = c; bT = T; } }
    if (Math.abs(bT - Math.round(bT)) <= 0.15) bT = Math.round(bT); else if (Math.abs(bT * 2 - Math.round(bT * 2)) <= 0.1) bT = Math.round(bT * 2) / 2;
    const cB = foldContrast(on, R, s, e, bpm), cT = foldContrast(on, R, s, e, bT);
    sg.T = cT >= cB * 1.12 && cT >= 1.35 ? bT : bpm;
  }
  merge();
  // kurze Reste (< 12 s) gehen im längeren Nachbarn auf
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < segs.length; i++) { const [a, b] = span(segs[i]); if (b - a >= 12 || segs.length < 2) continue; const L = segs[i - 1], Rr = segs[i + 1]; const ln = x => { if (!x) return -1; const q = span(x); return q[1] - q[0]; }; segs[i].T = (ln(L) >= ln(Rr) ? L : Rr).T; }
    merge();
  }
  // Phase je Abschnitt (Kick-Onsets); systematischen Versatz zur Grundanalyse am ersten Grundtempo-Abschnitt ausgleichen
  // Phase wie bei der Grundanalyse: Faltung der Breitband-Hüllkurve, Anstiegspunkt der Kick
  const risePh = (a, b, T) => {
    const s0 = Math.max(0, Math.round(a * rate)), sub = env.subarray(s0, Math.min(env.length, Math.round(b * rate)));
    const { sm, nb, at } = foldProfile(sub, rate, T), lo = sm[at], hi = sm[(at + 6) % nb];
    let k = at, st = 0; while (st < 8 && sm[k % nb] < lo + 0.5 * (hi - lo)) { k++; st++; }
    return s0 / rate + (k % nb) / nb * 60 / T;
  };
  // Kern je Abschnitt: von den Rändern her nur Fenster, deren eigenes Tempo wirklich passt (Tempo-Ranges und Breaks fallen in den Übergang)
  const fits = (w, T) => Math.abs(tp.raw[w].T - T) <= 0.2;
  const grids = segs.map((sg, i) => {
    let s0 = sg.s, e0 = sg.e;
    if (i > 0) while (s0 < e0 && !fits(s0, sg.T)) s0++;
    if (i < segs.length - 1) while (e0 > s0 && !fits(e0, sg.T)) e0--;
    const a = i > 0 ? tp.t[s0] - 2 : 0, b = i < segs.length - 1 ? tp.t[e0] + 2 : dur;
    const [pa, pb] = b - a >= 10 ? [a, b] : span(sg);
    return { a: pa, b: pb, T: sg.T, Pk: 60 / sg.T, ph: risePh(pa + 1, pb - 1, sg.T) };
  });
  const g0 = grids.find(g => g.T === bpm);
  let dl = 0; if (g0) { const k = Math.round((t0 - g0.ph) / P); dl = t0 - (g0.ph + k * P); }
  grids.forEach(g => { g.ph += dl; });
  const beatsIn = (g, a, b) => { const out = []; let k = Math.ceil((a - g.ph) / g.Pk - 1e-9); for (let t = g.ph + k * g.Pk; t <= b + 1e-9; t = g.ph + (++k) * g.Pk) out.push(t); return out; };
  // Feinausrichtung auf den Anschlag (nur bei klarer, in beiden Hälften gleicher Messung); das Grundraster ab t0 bleibt unangetastet
  const measure = bs => bs.length < 48 ? null : robustOff(AE, bs);
  for (const g of grids) {
    if (g === g0) continue;
    for (let it = 0; it < 3; it++) { const o = measure(beatsIn(g, g.a, g.b)); if (o === null || Math.abs(o) < 0.001) break; g.ph += o; }
  }
  // Versatz bei gleichem Tempo: Kick-Abschnitte (getrennt durch ≥ 8 Schläge ohne Kick) einzeln vermessen
  const pieces = [];
  for (const g of grids) {
    const bs = beatsIn(g, g.a, g.b), ks = bs.map(t => { let m = 0; for (let i = Math.max(0, Math.round(t * AE.R)); i <= Math.min(AE.lo.length - 1, Math.round((t + 0.06) * AE.R)); i++) m += AE.lo[i]; return m; });
    const srt = ks.slice().sort((x, y) => x - y), thr = 0.1 * (srt[Math.floor(srt.length * 0.8)] || 0); // Kick = Tiefbass-Energie direkt nach dem Schlag
    const secs = []; let cur = null, gap = 0;
    ks.forEach((v, k) => { if (v > thr) { if (cur && gap < 8) cur.e = k; else secs.push(cur = { s: k, e: k }); gap = 0; } else gap++; });
    const ps = [];
    for (const sc of secs) {
      if (sc.e - sc.s < 48) continue;
      let o = measure(bs.slice(sc.s, sc.e + 1));
      // liegt auch genau auf der Linie ein kräftiger Anschlag (Klick vorn, Körper der Kick später), ist das kein Versatz
      if (o !== null && alignOff(AE, bs.slice(sc.s, sc.e + 1)).at0 >= 0.5) o = null;
      ps.push({ a: bs[sc.s] - 0.05, b: bs[sc.e] + 0.05, sh: o !== null && Math.abs(o) >= 0.010 ? o : 0 });
    }
    // gleiche Phase zusammenfassen; ohne echten Versatz bleibt der Abschnitt ein Stück
    const mg = []; for (const q of ps) { const l = mg[mg.length - 1]; if (l && Math.abs(l.sh - q.sh) < 0.004) l.b = q.b; else mg.push(Object.assign({}, q)); }
    if (mg.length < 2 && !(mg.length === 1 && mg[0].sh)) { pieces.push(g); continue; }
    mg[0].a = g.a; mg[mg.length - 1].b = g.b;
    mg.forEach(q => pieces.push({ a: q.a, b: q.b, T: g.T, Pk: g.Pk, ph: g.ph + q.sh }));
  }
  grids.length = 0; grids.push(...pieces);
  if (grids.length < 2) return null;
  // Übergänge: zwischen sicherem Ende des alten und sicherem Anfang des neuen Rasters Schläge per DP verfolgen
  // (Ziel-Periode gleitet vom alten zum neuen Tempo; so passen auch Tempo-Ranges und Versatz in Breaks)
  let pk = []; for (let i = 0; i < on.length; i += 7) pk.push(on[i]); pk.sort((x, y) => x - y);
  const oRef = pk[Math.floor(pk.length * 0.97)] || 1; pk = null;
  const marks = [];
  const tStart = beatsIn(grids[0], t0 - grids[0].Pk / 2, dur)[0]; // Takt 1 bleibt beim Schlag der Grundanalyse (ggf. um den gemessenen Versatz korrigiert)
  marks.push({ b: 0, t: tStart });
  let bCur = 0, tCur = tStart;
  for (let i = 0; i + 1 < grids.length; i++) {
    const A = grids[i], B = grids[i + 1];
    const ga = Math.max(tCur + A.Pk, A.b - 2), gb = Math.min(dur - 1, B.a + 2);
    const tS = beatsIn(A, ga, dur)[0], tE = beatsIn(B, Math.max(tS + 2 * B.Pk, gb), dur)[0];
    if (tS === undefined || tE === undefined || tE >= dur) return null;
    const i0 = Math.round(tS * R), i1 = Math.round(tE * R), Nn = i1 - i0 + 1;
    const sc = new Float64Array(Nn).fill(-1e9), from = new Int32Array(Nn).fill(-1); sc[0] = 0;
    // Ziel-Periode: gemessenes Tempo der Fenster im Übergang (nur deutliche), dazwischen linear
    const kn = [{ t: tS, P: A.Pk }];
    tp.t.forEach((tc, w) => { const q = tp.raw[w]; if (tc > tS + 2 && tc < tE - 2 && q.m > 0.25 && q.T >= Math.min(A.T, B.T) - 1.5 && q.T <= Math.max(A.T, B.T) + 1.5) kn.push({ t: tc, P: 60 / q.T }); });
    kn.push({ t: tE, P: B.Pk });
    const PtAt = t => { let k = 0; while (k < kn.length - 2 && t > kn[k + 1].t) k++; const a = kn[k], c = kn[k + 1]; return a.P + (c.P - a.P) * Math.max(0, Math.min(1, (t - a.t) / (c.t - a.t || 1))); };
    for (let x = 1; x < Nn; x++) {
      const Pt = R * PtAt((i0 + x) / R);
      const j0 = Math.max(0, Math.floor(x - 1.3 * Pt)), j1 = Math.ceil(x - 0.75 * Pt);
      let best = -1e9, bj = -1;
      for (let j = j0; j <= j1; j++) { if (sc[j] <= -1e8) continue; const lr = Math.log((x - j) / Pt), v = sc[j] - 200 * lr * lr; if (v > best) { best = v; bj = j; } }
      if (bj >= 0) { sc[x] = best + Math.min(1.5, (on[i0 + x] || 0) / oRef); from[x] = bj; }
    }
    if (from[Nn - 1] < 0) return null;
    const raw = [tS]; { const tmp = []; for (let x = Nn - 1; x > 0; x = from[x]) tmp.unshift((i0 + x) / R); raw.push(...tmp); }
    // glätten: lokale Gerade über ±4 Schläge (einzelne Off-Beat-Bässe ziehen nicht am Raster)
    const bt = raw.slice(1).map((_, q) => { const c = q + 1; if (c === raw.length - 1) return raw[c]; const lo = Math.max(0, c - 4), hi = Math.min(raw.length - 1, c + 4); let sx = 0, sy = 0, sxx = 0, sxy = 0, nn = 0; for (let k = lo; k <= hi; k++) { sx += k; sy += raw[k]; sxx += k * k; sxy += k * raw[k]; nn++; } const sl = (nn * sxy - sx * sy) / (nn * sxx - sx * sx); return (sy - sl * sx) / nn + sl * c; });
    const bS = bCur + Math.round((tS - tCur) / A.Pk);
    marks.push({ b: bS, t: tS });
    bt.forEach((t, k) => marks.push({ b: bS + k + 1, t, dp: k < bt.length - 1 }));
    bCur = bS + bt.length; tCur = tE; marks[marks.length - 1].t = tE;
  }
  const L = grids[grids.length - 1], nEnd = Math.floor((dur - tCur) / L.Pk);
  if (nEnd > 0) marks.push({ b: bCur + nEnd, t: tCur + nEnd * L.Pk });
  // Vereinfachen: nur Marken behalten, ohne die das Raster spürbar abweichen würde (Douglas-Peucker, 3 ms)
  const keep = new Uint8Array(marks.length); keep[0] = keep[marks.length - 1] = 1;
  marks.forEach((m, i) => { if (!m.dp) keep[i] = 1; });
  const dpS = (i, j) => {
    let mx = 0, mi = -1;
    for (let k = i + 1; k < j; k++) { const t = marks[i].t + (marks[k].b - marks[i].b) * (marks[j].t - marks[i].t) / (marks[j].b - marks[i].b); const d = Math.abs(t - marks[k].t); if (d > mx) { mx = d; mi = k; } }
    if (mx > 0.003 && mi > 0) { keep[mi] = 1; dpS(i, mi); dpS(mi, j); }
  };
  let last = 0; for (let i = 1; i < marks.length; i++) if (keep[i]) { dpS(last, i); last = i; }
  const out = marks.filter((m, i) => keep[i]);
  if (out.length < 2) return null;
  const gm = out.map(p => ({ b: p.b, t: Math.round(p.t * 100000) / 100000 })), fb = beatTimeFn({ bpm, t0, gm });
  // Treffer je 16 Schläge des festen Rasters mit denselben Zeitfenstern im Flex-Grid vergleichen
  const fa = beatAtFn({ bpm, t0, gm }), hitsX = [];
  for (let w = 0; w < hitsF.length; w++) { const b0 = Math.round(fa(t0 + w * 16 * P)); hitsX.push(gridHits(AE, k => fb(b0 + k), 16)[0] || 0); }
  let gain = 0; for (let w = 0; w < hitsF.length; w++) gain += hitsX[w] - hitsF[w];
  // Tempowechsel sind über das Tempo selbst belegt; ein reiner Versatz bei gleichem Tempo muss die Anschläge klar besser treffen
  return grids.some(g => g.T !== bpm) || gain >= 2 ? gm : null;
}
// Beatgrid als Funktion Schlag → Zeit (fest oder Flex-Grid mit Markern {b, t})
function beatTimeFn(g) {
  const gm = g.gm && g.gm.length >= 2 ? g.gm : null, P = 60 / g.bpm;
  return b => { if (!gm) return g.t0 + b * P; let i = 0; while (i < gm.length - 2 && b > gm[i + 1].b) i++; const a = gm[i], c = gm[i + 1]; return a.t + (b - a.b) * (c.t - a.t) / (c.b - a.b); };
}
function beatAtFn(g) {
  const gm = g.gm && g.gm.length >= 2 ? g.gm : null, P = 60 / g.bpm;
  return s => { if (!gm) return (s - g.t0) / P; let i = 0; while (i < gm.length - 2 && s > gm[i + 1].t) i++; const a = gm[i], c = gm[i + 1]; return a.b + (s - a.t) * (c.b - a.b) / (c.t - a.t); };
}
/* Abschnitte aus Takt-Merkmalen.
   Klassen je Takt: C = voll (Kick + Bass + Lead, lautester Teil), B = Break (kein Kick/Tiefbass oder nur Flächen),
   K = Kick-Part (Kick ohne volle Dichte). Danach Glättung auf 4-Takt-Phrasen und Benennung nach Position:
   K am Anfang = Intro, K zwischen Climax/Breaks = Midintro, K am Ende = Outro (nur wenn deutlich ruhiger als der Climax). */
const PART_TYPES = ['intro', 'midintro', 'break', 'climax', 'outro'];
function sections(feat) {
  const n = feat.length;
  if (n < 8) return { parts: [{ b: 0, type: 'climax', u: true }], check: true };
  const ok = feat.map(f => f || { lo: -120, md: -120, rms: -120, flat: 0.3, kick: 1, mel: 0 });
  const pct = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const rL = pct(ok.map(f => f.lo), 0.95), rM = pct(ok.map(f => f.md), 0.95), rA = pct(ok.map(f => f.rms), 0.95);
  const F = ok.map(f => ({ lo: f.lo - rL, md: f.md - rM, rms: f.rms - rA, flat: f.flat, kick: f.kick, mel: f.mel }));
  const cls = F.map(f => f.rms > -3.5 && f.lo > -6 ? 'C' : (f.lo < -18 || f.rms < -9.5 || f.flat < 0.1) ? 'B' : 'K');
  // 4-Takt-Mehrheit
  const lab = [];
  for (let i = 0; i < n; i += 4) {
    const g = cls.slice(i, i + 4), cnt = { C: 0, B: 0, K: 0 }; g.forEach(c => cnt[c]++);
    let w = 'K'; for (const c of ['C', 'B', 'K']) if (cnt[c] > cnt[w]) w = c;
    for (let j = 0; j < g.length; j++) lab.push(w);
  }
  let seg = [];
  const rebuild = () => { const o = []; for (let i = 0; i < n; i++) { if (o.length && o[o.length - 1].c === lab[i]) o[o.length - 1].e = i + 1; else o.push({ s: i, e: i + 1, c: lab[i] }); } return o; };
  seg = rebuild();
  // kurze Inseln (< 8 Takte) zwischen gleichen Nachbarn auflösen, z. B. 4 Takte Dropout im Climax
  const mean = (s, k) => { let v = 0; for (let i = s.s; i < s.e; i++) v += F[i][k]; return v / (s.e - s.s); };
  // echte kurze Breaks (deutlich leiser) bleiben stehen, andere kurze Inseln gehen im Umfeld auf
  const keep = s => s.c === 'B' && mean(s, 'rms') < -9;
  for (let k = 1; k + 1 < seg.length; k++) if (seg[k].e - seg[k].s < 8 && seg[k - 1].c === seg[k + 1].c && !keep(seg[k])) for (let i = seg[k].s; i < seg[k].e; i++) lab[i] = seg[k - 1].c;
  seg = rebuild();
  for (let k = 1; k < seg.length - 1; k++) if (seg[k].e - seg[k].s < 8 && !keep(seg[k])) { const tgt = seg[k - 1].c; for (let i = seg[k].s; i < seg[k].e; i++) lab[i] = tgt; }
  seg = rebuild();
  const med = (s, k) => { const v = []; for (let i = s.s; i < s.e; i++) v.push(F[i][k]); v.sort((a, b) => a - b); return v[v.length >> 1]; };
  const purity = s => { let c = 0; for (let i = s.s; i < s.e; i++) if (cls[i] === s.c) c++; return c / (s.e - s.s); };
  // Ausklang (kurzer Break/Fade am Ende) dem letzten Teil zuschlagen
  if (seg.length > 1 && seg[seg.length - 1].c === 'B' && seg[seg.length - 1].e - seg[seg.length - 1].s <= 8) { seg[seg.length - 2].e = n; seg.pop(); }
  const cIdx = seg.map((s, i) => s.c === 'C' ? i : -1).filter(i => i >= 0);
  let check = false;
  if (!cIdx.length) { // kein Climax gefunden: lautesten Kick-Teil nehmen und prüfen lassen
    let bi = -1, bv = -1e9; seg.forEach((s, i) => { if (s.c !== 'B') { const v = mean(s, 'rms') + mean(s, 'lo'); if (v > bv) { bv = v; bi = i; } } });
    if (bi >= 0) { seg[bi].c = 'C'; cIdx.push(bi); }
    check = true;
  }
  const firstC = cIdx[0], lastC = cIdx[cIdx.length - 1];
  const cMel = cIdx.reduce((a, i) => a + mean(seg[i], 'mel'), 0) / Math.max(1, cIdx.length);
  const cRms = cIdx.reduce((a, i) => a + mean(seg[i], 'rms'), 0) / Math.max(1, cIdx.length);
  const cMd = cIdx.reduce((a, i) => a + mean(seg[i], 'md'), 0) / Math.max(1, cIdx.length);
  const head = (s, k, m) => { let v = 0, c = 0; for (let i = s.s; i < Math.min(s.e, s.s + m); i++) { v += F[i][k]; c++; } return v / Math.max(1, c); };
  const out = [];
  seg.forEach((s, i) => {
    let type, u = purity(i === seg.length - 1 ? { s: s.s, e: Math.max(s.s + 4, s.e - 8), c: s.c } : s) < 0.6;
    const len = s.e - s.s, rms = mean(s, 'rms');
    if (s.c === 'C') {
      type = 'climax';
      // Letzter Teil nach einem Climax: Kick-lastig, ohne Melodie und mit weniger Lead in den Mitten = Midintro
      if (i === seg.length - 1 && i > firstC) {
        const dMel = cMel - mean(s, 'mel'), dLead = cMd - mean(s, 'md');
        if (dMel > 0.2 && dLead > 2) type = 'midintro';
        else if ((dMel > 0.35 && dLead > 0) || (dLead > 4 && dMel > 0)) u = true; // nur ein Merkmal spricht deutlich für Midintro
      }
      if (med(s, 'rms') < -4.5) u = true;
    } else if (s.c === 'B') {
      type = i === 0 && head(s, 'kick', 8) > 1.4 ? 'intro' : 'break'; // leises Kick-Intro zählt als Intro
    } else {
      if (out.every(p => p.type === 'intro') && i < firstC) type = 'intro';
      else if (i > lastC) { type = len >= 16 && rms < cRms - 4 ? 'outro' : 'midintro'; if (len >= 12 && Math.abs(rms - (cRms - 4)) < 1.5) u = true; }
      else type = 'midintro';
    }
    if (out.length && out[out.length - 1].type === type) { out[out.length - 1].e = s.e; out[out.length - 1].u = out[out.length - 1].u || u; }
    else out.push({ s: s.s, e: s.e, type, u });
  });
  const nC = out.filter(p => p.type === 'climax').length;
  if (!nC || nC > 3) check = true;
  if (out.some(p => p.u)) check = true;
  return { parts: out.map(p => ({ b: p.s * 4, type: p.type, u: !!p.u })), check };
}

function analyze(chs, sr, opt, progress) {
  opt = opt || {}; progress = progress || (() => {});
  const lo = opt.bpmLo || 80, hi = opt.bpmHi || lo * 2;
  const n = chs[0].length, dur = n / sr;
  progress(0.05);
  const loud = loudness(chs, sr);
  progress(0.2);
  const mono = new Float32Array(n);
  for (const c of chs) for (let i = 0; i < n; i++) mono[i] += c[i] / chs.length;
  const f = Math.max(1, Math.round(sr / 11025)), sr2 = sr / f, m = Math.floor(n / f);
  const x = new Float32Array(m);
  for (let i = 0; i < m; i++) { let s = 0; const o = i * f; for (let j = 0; j < f; j++) s += mono[o + j]; x[i] = s / f; }
  // Kurzzeit-Spektrum
  const N = 1024, H = 128, fr = sr2 / H;
  const nf = Math.max(1, Math.floor((m - N) / H) + 1);
  const win = hann(N), re = new Float32Array(N), im = new Float32Array(N);
  const prev = new Float32Array(N / 2);
  const fluxA = new Float32Array(nf), fluxL = new Float32Array(nf);
  const eL = new Float32Array(nf), eM = new Float32Array(nf), eH = new Float32Array(nf), pk = new Float32Array(nf);
  const bL = Math.max(2, Math.round(150 * N / sr2)), bM = Math.round(2000 * N / sr2);
  // Für die Abschnitts-Erkennung: Tiefbass (40–150 Hz), Mitten (250–4000 Hz) und deren spektrale Flachheit
  const b40 = Math.max(1, Math.round(40 * N / sr2)), b250 = Math.round(250 * N / sr2), b4k = Math.min(N / 2 - 1, Math.round(4000 * N / sr2));
  const eB = new Float32Array(nf), eMd = new Float32Array(nf), flt = new Float32Array(nf), eA = new Float32Array(nf);
  for (let t = 0; t < nf; t++) {
    const o = t * H;
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let fa = 0, fl = 0, l = 0, mi = 0, h = 0, bb = 0, md = 0, lg = 0;
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k], lm = Math.log(1 + 100 * Math.sqrt(p));
      const d = lm - prev[k]; prev[k] = lm;
      if (d > 0) { fa += d; if (k < bL) fl += d; }
      if (k < bL) l += p; else if (k < bM) mi += p; else h += p;
      if (k >= b40 && k < bL) bb += p;
      if (k >= b250 && k < b4k) { md += p; lg += Math.log(p + 1e-12); }
    }
    fluxA[t] = fa; fluxL[t] = fl; eL[t] = l; eM[t] = mi; eH[t] = h;
    eB[t] = bb; eMd[t] = md; eA[t] = l + mi + h; flt[t] = Math.exp(lg / (b4k - b250)) / (md / (b4k - b250) + 1e-12);
    // Peak im Original (für die Wellenform)
    let mx = 0; const s0 = o * f, s1 = Math.min(n, (o + H) * f);
    for (let i = s0; i < s1; i++) { const v = mono[i] < 0 ? -mono[i] : mono[i]; if (v > mx) mx = v; }
    pk[t] = mx;
    if ((t & 1023) === 0) progress(0.2 + 0.45 * t / nf);
  }
  const rect = (a, w) => { // lokale Mittelwertbefreiung
    const o = new Float32Array(a.length); let s = 0; const q = [];
    const cs = new Float64Array(a.length + 1); for (let i = 0; i < a.length; i++) cs[i + 1] = cs[i] + a[i];
    for (let i = 0; i < a.length; i++) { const i0 = Math.max(0, i - w), i1 = Math.min(a.length, i + w + 1); const mu = (cs[i1] - cs[i0]) / (i1 - i0); o[i] = Math.max(0, a[i] - mu); }
    let mean = 0; for (const v of o) mean += v; mean = mean / o.length || 1; for (let i = 0; i < o.length; i++) o[i] /= mean;
    return o;
  };
  const OA = rect(fluxA, 16), OL = rect(fluxL, 16);
  const O = new Float32Array(nf); for (let i = 0; i < nf; i++) O[i] = OA[i] + OL[i];
  // Tempo: Autokorrelation + Kammfilter
  const maxLag = Math.min(nf - 1, Math.ceil(fr * 60 / 50) * 4 + 2);
  const ac = new Float32Array(maxLag + 1);
  for (let L = 1; L <= maxLag; L++) { let s = 0; for (let i = 0; i + L < nf; i++) s += O[i] * O[i + L]; ac[L] = s / (nf - L); }
  const aci = v => { const i = Math.floor(v), fr2 = v - i; if (i + 1 > maxLag) return 0; return ac[i] * (1 - fr2) + ac[i + 1] * fr2; };
  let best = 120, bs = -1;
  for (let b = lo; b < hi; b += 0.05) {
    const L = fr * 60 / b; let s = 0;
    for (let k = 1; k <= 4; k++) s += aci(k * L);
    if (s > bs) { bs = s; best = b; }
  }
  progress(0.75);
  // Grid-Fit: Tempo und Phase so wählen, dass Onsets (v.a. Bass/Kick) maximal auf dem Raster liegen
  // Phase vor allem am Bass-Einsatz (Kick) ausrichten, damit Offbeat-Hi-Hats nicht einrasten.
  const OP = new Float32Array(nf); for (let i = 0; i < nf; i++) OP[i] = OL[i] + 0.25 * OA[i];
  const B = 240, hist = new Float64Array(B);
  const phaseFit = bpm => {
    const L = fr * 60 / bpm; hist.fill(0);
    for (let i = 0; i < nf; i++) { const v = OP[i]; if (v > 0) { const ph = (i / L) % 1; hist[(ph * B) | 0] += v; } }
    // Glättung über eine Framebreite, sonst bevorzugt die Frame-Quantisierung krumme Tempi
    const w = Math.max(1, Math.round(B / L / 2));
    let mx = -1, mi = 0;
    for (let i = 0; i < B; i++) { let s = 0; for (let d = -w; d <= w; d++) s += hist[(i + d + B) % B] * (w + 1 - Math.abs(d)); if (s > mx) { mx = s; mi = i; } }
    return { score: mx, idx: mi };
  };
  let fb = best, fs = -1;
  const span = Math.max(0.6, best * 0.015); // Autokorrelation ist auf Frames gerastert – großzügig nachsuchen
  for (let b = best - span; b <= best + span; b += 0.01) { const r = phaseFit(b); if (r.score > fs) { fs = r.score; fb = b; } }
  for (let b = fb - 0.012; b <= fb + 0.012; b += 0.001) { const r = phaseFit(b); if (r.score > fs) { fs = r.score; fb = b; } }
  // Ganzzahlige / glatte BPM bevorzugen, wenn sie praktisch gleich gut passen
  const rnd = Math.round(fb * 100) / 100;
  const cands = [Math.round(fb), Math.round(fb * 2) / 2, Math.round(fb * 10) / 10, rnd];
  for (const c of cands) { const r = phaseFit(c); if (r.score >= fs * 0.985) { fb = c; break; } }
  const pf = phaseFit(fb);
  // Zirkulärer Mittelwert um das Maximum
  let sx = 0, sy = 0;
  for (let d = -8; d <= 8; d++) { const i = (pf.idx + d + B) % B, a = 2 * Math.PI * (pf.idx + d + 0.5) / B; sx += hist[i] * Math.cos(a); sy += hist[i] * Math.sin(a); }
  let ph = Math.atan2(sy, sx) / (2 * Math.PI); if (ph < 0) ph += 1;
  let Lf = fr * 60 / fb;
  const C = (N / 2) / sr2 - 0.5 * H / sr2 + 0.0365 + (opt.lat || 0); // grobe Latenz-Kompensation der Onset-Funktion
  let tb = ph * Lf / fr + C;
  // Feinausrichtung am Anschlag der echten Kick (Bass-Energie je Schlag als Gewicht)
  const rf = refineGrid(mono, sr, fb, tb);
  fb = rf.bpm; tb = rf.t0;
  if (Math.abs(fb - Math.round(fb)) <= SNAP + 1e-9) fb = Math.round(fb); // auch ohne Feinanalyse glattes Tempo
  progress(0.78);
  const P = 60 / fb; Lf = fr * 60 / fb;
  tb = ((tb % P) + P) % P;
  // Downbeat: Energie-Neuheit pro Schlag, Phase 0..3
  const nb = Math.floor((dur - tb) / P);
  const SH = Math.round(N / 2 / H); // Spektralframes sind um N/2 vorausschauend
  const be = [];
  for (let b = 0; b < nb; b++) {
    const a0 = Math.max(0, Math.floor((tb + b * P) * fr) - SH + 2), a1 = Math.min(nf, Math.floor((tb + (b + 1) * P) * fr) - SH - 2); let l = 0, mm = 0, h = 0;
    for (let i = a0; i < a1; i++) { l += eL[i]; mm += eM[i]; h += eH[i]; }
    const c = Math.max(1, a1 - a0); be.push([Math.log(1e-6 + l / c), Math.log(1e-6 + mm / c), Math.log(1e-6 + h / c)]);
  }
  for (let q = 0; q < 3; q++) { // Stille nicht überbewerten
    const srt = be.map(v => v[q]).sort((a, b) => a - b), fl = (srt[srt.length >> 1] || 0) - 3;
    for (const v of be) v[q] = Math.max(v[q], fl);
  }
  const ds = [0, 0, 0, 0], med4 = a => { const q = a.slice().sort((x, y) => x - y); return (q[1] + q[2]) / 2; };
  for (let b = 4; b + 8 <= nb; b++) {
    let d = 0, acc = 0;
    for (let q = 0; q < 3; q++) {
      const u = [], v = []; for (let j = 0; j < 4; j++) { u.push(be[b + j][q]); v.push(be[b - 4 + j][q]); }
      d += Math.abs(med4(u) - med4(v));
      acc += Math.max(0, be[b][q] - Math.max(be[b - 1][q], be[b + 1][q]));
    }
    ds[b % 4] += d * d + acc;
  }
  let dp = 0; for (let p = 1; p < 4; p++) if (ds[p] > ds[dp]) dp = p;
  // Fast gleichauf? Dann entscheidet die erste Kick des Tracks: DJ-Versionen beginnen fast immer mit Takt 1
  {
    const lowAt0 = tt => { const i0 = Math.max(0, Math.floor(tt * fr) - SH), i1 = Math.min(nf, i0 + Math.max(2, Math.round(0.12 * fr))); let v = 0; for (let i = i0; i < i1; i++) v += eL[i]; return v / Math.max(1, i1 - i0); };
    const ref = []; for (let b = 0; b < nb; b++) ref.push(lowAt0(tb + b * P)); ref.sort((a, b) => a - b); const thr = 0.25 * (ref[Math.floor(ref.length * 0.75)] || 0);
    let fk = -1; for (let b = 0; b < Math.min(nb, 64); b++) if (lowAt0(tb + b * P) > thr) { fk = b; break; }
    if (fk >= 0) { const cp = fk % 4; if (cp !== dp && ds[cp] >= ds[dp] * 0.97) dp = cp; }
  }
  let t0 = tb + dp * P; while (t0 - 4 * P >= -0.03) t0 -= 4 * P; // erster Kick direkt am Dateianfang zählt als Takt 1
  // Takt 1 liegt auf dem ersten Kick nach dem Anfang bzw. nach anfänglicher Stille (nicht irgendwo in der Stille)
  {
    let pkMax = 0; for (let i = 0; i < nf; i++) pkMax = Math.max(pkMax, pk[i]);
    let fs = 0; while (fs < nf && pk[fs] < pkMax * 0.05) fs++;
    const firstSound = fs * H / sr2;
    if (firstSound > 0.05) { // auch bei kurzer Stille (z. B. 0,1 s): Takt 1 auf der ersten Kick danach
      const lowAt = tt => { const i0 = Math.max(0, Math.floor(tt * fr) - SH), i1 = Math.min(nf, i0 + Math.max(2, Math.round(0.12 * fr))); let v = 0; for (let i = i0; i < i1; i++) v += eL[i]; return v / Math.max(1, i1 - i0); };
      const ref = []; for (let b = 0; b < nb; b++) ref.push(lowAt(tb + b * P)); ref.sort((a, b) => a - b); const thr = 0.25 * (ref[Math.floor(ref.length * 0.75)] || 0);
      for (let b = 0; b < nb; b++) { const tt = tb + b * P; if (tt < firstSound - 0.06) continue; if (lowAt(tt) > thr) { t0 = tt; break; } if (tt > firstSound + 8 * P) break; }
    }
  }
  if (t0 < 0 && t0 > -0.005) t0 = 0; // Kick direkt am Dateianfang: Takt 1 genau auf 0 statt minimal davor (sonst liegt er außerhalb der Anzeige)
  // Beat-Tracking: Flex-Grid (nur bei echten Tempowechseln oder Versatz) und Abschnitte mit/ohne Kick
  // Anschlags-Hüllkurve (Kick-Band + Höhen, 1 kHz): Flex-Grid nutzt sie, und sie wird als wave.ka gespeichert,
  // damit die Oberfläche bei jedem (auch von Hand geänderten) Raster prüfen kann, wie sicher es sitzt
  const AE = attackEnv(mono, sr);
  let gm = null, kickBeat = null;
  if (rf.env) {
    const obs = trackBeats(rf.env, rf.rate, fb, t0, dur);
    if (rf.refined && opt.flex !== false) gm = flexGrid(mono, sr, rf.env, rf.rate, fb, t0, dur, AE);
    kickBeat = obs.map(o => !!o);
  }
  const bars = gm ? Math.floor(beatAtFn({ bpm: fb, t0, gm })(dur) / 4) : Math.floor((dur - t0) / (4 * P));
  const isK = [];
  for (let k = 0; k < bars; k++) {
    if (kickBeat) { let c = 0; for (let j = 0; j < 4; j++) if (kickBeat[k * 4 + j]) c++; isK.push(c >= 2); }
    else isK.push(true);
  }
  for (let k = 1; k + 1 < isK.length; k++) if (isK[k - 1] === isK[k + 1] && isK[k] !== isK[k - 1]) isK[k] = isK[k - 1];
  const sec = [];
  for (let k = 0; k < isK.length; k++) { if (!sec.length || sec[sec.length - 1].kick !== isK[k]) sec.push({ s: k, e: k + 1, kick: isK[k] }); else sec[sec.length - 1].e = k + 1; }
  progress(0.82);
  // Key: Chroma über große FFT
  const N2 = 8192, H2 = 4096, chroma = new Float64Array(12), chT = [], chF = [];
  const re2 = new Float32Array(N2), im2 = new Float32Array(N2), w2 = hann(N2);
  const pcOf = new Int8Array(N2 / 2).fill(-1);
  for (let k = 1; k < N2 / 2; k++) { const fq = k * sr2 / N2; if (fq < 90 || fq > 2200) continue; const mid = 12 * Math.log2(fq / 440) + 69; pcOf[k] = ((Math.round(mid) % 12) + 12) % 12; }
  const fc = new Float64Array(12), mg = new Float32Array(N2 / 2 + 64);
  const kLo = Math.ceil(90 * N2 / sr2), kHi = Math.min(N2 / 2 - 60, Math.floor(2200 * N2 / sr2));
  for (let o = 0; o + N2 <= m; o += H2) {
    for (let i = 0; i < N2; i++) { re2[i] = x[o + i] * w2[i]; im2[i] = 0; }
    fft(re2, im2); fc.fill(0);
    for (let k = 1; k < kHi + 40; k++) mg[k] = Math.sqrt(re2[k] * re2[k] + im2[k] * im2[k]);
    // Spektral-Whitening: nur tonale Spitzen über dem lokalen Mittel zählen (Kicks/Rauschen fallen raus)
    for (let k = kLo; k < kHi; k++) {
      if (pcOf[k] < 0 || mg[k] < mg[k - 1] || mg[k] < mg[k + 1]) continue;
      const w = Math.max(3, Math.round(k * 0.06)); let a = 0; for (let j = k - w; j <= k + w; j++) a += mg[j]; a /= 2 * w + 1;
      const v = mg[k] - 1.5 * a; if (v > 0) fc[pcOf[k]] += v;
    }
    let nrm = 0; for (const v of fc) nrm += v * v; nrm = Math.sqrt(nrm);
    if (nrm > 1e-3) for (let p = 0; p < 12; p++) chroma[p] += fc[p] / nrm;
    chT.push((o + N2 / 2) / sr2); chF.push(Float32Array.from(fc));
  }
  const sc = [];
  for (let r = 0; r < 12; r++) {
    const rot = Array.from({ length: 12 }, (_, i) => chroma[(i + r) % 12]);
    sc.push(corr(rot, KMAJ));
  }
  for (let r = 0; r < 12; r++) { const rot = Array.from({ length: 12 }, (_, i) => chroma[(i + r) % 12]); sc.push(corr(rot, KMIN)); }
  let ki = 0; for (let i = 1; i < 24; i++) if (sc[i] > sc[ki]) ki = i;
  const srt = sc.slice().sort((a, b) => b - a);
  progress(0.92);
  // Energie (Schätzung 1–10) aus Lautheit, Onset-Dichte und Helligkeit
  let sl = 0, sm = 0, sh = 0; for (let i = 0; i < nf; i++) { sl += eL[i]; sm += eM[i]; sh += eH[i]; }
  let od = 0; for (let i = 0; i < nf; i++) od += fluxA[i]; od /= nf;
  const cl = v => Math.max(0, Math.min(1, v));
  const en = 1 + 9 * (0.5 * cl((loud.lufs + 20) / 14) + 0.3 * cl((od - 20) / 60) + 0.2 * cl((sh / (sl + sm + sh + 1e-9)) / 0.12));
  // Wellenform-Daten (8 bit)
  let mE = 1e-12; for (let i = 0; i < nf; i++) mE = Math.max(mE, Math.sqrt(eL[i]), Math.sqrt(eM[i]) * 1.6, Math.sqrt(eH[i]) * 3);
  let mP = 1e-9; for (let i = 0; i < nf; i++) mP = Math.max(mP, pk[i]);
  const q8 = (a, s) => { const o = new Uint8Array(nf); for (let i = 0; i < nf; i++) o[i] = Math.min(255, Math.round(255 * a(i) / s)); return o; };
  // Hochaufgelöste Hüllkurve (1 ms): Spitze und Effektivwert aus den Originalsamples, damit Kicks auch stark gezoomt exakt sitzen
  const HR = 1000, nh = Math.floor(n / sr * HR), hpk = new Float32Array(nh), hrm = new Float32Array(nh);
  let mxP = 1e-9, mxR = 1e-9;
  for (let j = 0; j < nh; j++) {
    const a0 = Math.floor(j * sr / HR), a1 = Math.min(n, Math.floor((j + 1) * sr / HR)); let p = 0, q = 0;
    for (let i = a0; i < a1; i++) { const v = mono[i] < 0 ? -mono[i] : mono[i]; if (v > p) p = v; q += mono[i] * mono[i]; }
    hpk[j] = p; hrm[j] = Math.sqrt(q / Math.max(1, a1 - a0)); if (p > mxP) mxP = p; if (hrm[j] > mxR) mxR = hrm[j];
  }
  const h8 = (a, m) => { const o = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) o[i] = Math.min(255, Math.round(255 * a[i] / m)); return o; };
  const wave = {
    v: 2, hr: HR, hp: h8(hpk, mxP), hq: h8(hrm, mxP), sh: N / 2 / sr2, ka: Uint8Array.from(AE.env, v => Math.min(255, Math.round(v * 28))),
    fr, pk: q8(i => pk[i], mP),
    lo: q8(i => Math.sqrt(eL[Math.max(0, i - 4)]), mE), mi: q8(i => Math.sqrt(eM[Math.max(0, i - 4)]) * 1.6, mE), hi: q8(i => Math.sqrt(eH[Math.max(0, i - 4)]) * 3, mE)
  };
  // Abschnitte (Intro, Midintro, Break, Climax, Outro) – Merkmale je Takt
  const G = opt.grid || { bpm: fb, t0, gm };
  const gbt = beatTimeFn(G);
  const SHf = (N / 2) / sr2; // Spektralframes sind um N/2 vorausschauend
  const fi = tt => Math.max(0, Math.min(nf, Math.round((tt - SHf) * fr)));
  const feat = [];
  const nBar = Math.floor(beatAtFn(G)(dur) / 4);
  for (let b = 0; b < nBar; b++) {
    const s0 = Math.max(0, gbt(b * 4)), s1 = gbt(b * 4 + 4); if (s1 <= 0) { feat.push(null); continue; }
    const a0 = fi(s0), a1 = Math.max(a0 + 1, fi(s1)); let lo = 0, mdv = 0, al = 0; const fv = [];
    for (let i = a0; i < a1 && i < nf; i++) { lo += eB[i]; mdv += eMd[i]; al += eA[i]; }
    // Flachheit nur in der 2. Beathälfte (zwischen den Kicks), Kick-Faltung über Breitband-Onsets
    const prof = new Float64Array(16), pc = new Float64Array(16);
    for (let j = 0; j < 4; j++) {
      const bs = gbt(b * 4 + j), be2 = gbt(b * 4 + j + 1), PP = be2 - bs;
      for (let i = fi(bs - 0.05 * PP); i < fi(be2 - 0.05 * PP) && i < nf; i++) {
        const ph = ((i / fr + SHf - bs) / PP + 1.03) % 1; const q = Math.min(15, Math.floor(ph * 16)); prof[q] += fluxA[i]; pc[q]++;
        if (ph > 0.45) fv.push(flt[i]);
      }
    }
    for (let q = 0; q < 16; q++) prof[q] /= Math.max(1, pc[q]);
    const pm = Array.from(prof).sort((u, v) => u - v)[8] || 1e-9;
    fv.sort((u, v) => u - v);
    const c = new Float64Array(12);
    for (let i = 0; i < chT.length; i++) if (chT[i] >= s0 && chT[i] < s1) for (let p = 0; p < 12; p++) c[p] += chF[i][p];
    const n2 = Math.max(1, a1 - a0);
    feat.push({ lo: 10 * Math.log10(lo / n2 + 1e-12), md: 10 * Math.log10(mdv / n2 + 1e-12), rms: 10 * Math.log10(al / n2 + 1e-12), flat: fv.length ? fv[fv.length >> 1] : 0.3, kick: Math.max(prof[0], prof[1], prof[15]) / pm, mel: corr(Array.from(c), Array.from(chroma)) || 0 });
  }
  const parts = sections(feat);
  progress(1);
  return {
    dur, bpm: Math.round(fb * 1000) / 1000, t0, key: ki % 12, minor: ki >= 12, keyConf: srt[0] - srt[1],
    lufs: loud.lufs, peak: loud.peak, energy: Math.round(en * 10) / 10, bars, gm, sec, wave, parts: parts.parts, partsCheck: parts.check
  };
}

// Keylock: Tempo ändern, Tonhöhe halten (WSOLA – überlappende Fenster, phasenrichtig ausgerichtet)
// r = Abspielrate (1.05 = 5 % schneller). Ausgabe ist um den Faktor 1/r länger bzw. kürzer.
function stretch(chs, r, progress) {
  progress = progress || (() => {});
  const W = 2048, Hs = W / 2, Ha = Hs * r, n = chs[0].length;
  const nOut = Math.floor(n / r), win = hann(W);
  const out = chs.map(() => new Float32Array(nOut + W));
  const D = 4, T = 256, TC = T / D, OV = Hs / D; // grobe Suche auf 1/4 Abtastrate
  const mono = new Float32Array(Math.ceil(n / D) + 2);
  for (let i = 0; i < mono.length; i++) { let s = 0, c = 0; for (let j = 0; j < D; j++) { const k = i * D + j; if (k < n) for (const ch of chs) { s += ch[k]; c++; } } mono[i] = c ? s / c : 0; }
  const full = chs.length > 1 ? (k => (chs[0][k] + chs[1][k]) * 0.5) : (k => chs[0][k]);
  let prev = 0; // tatsächliche Leseposition des vorigen Fensters
  const frames = Math.ceil(nOut / Hs);
  for (let f = 0; f < frames; f++) {
    const nom = Math.round(f * Ha);
    let pos = nom;
    if (f > 0) {
      const tpl = prev + Hs; // natürliche Fortsetzung des vorigen Fensters
      let best = -Infinity, bd = 0;
      const tc = Math.round(tpl / D);
      for (let d = -TC; d <= TC; d++) {
        const c0 = Math.round(nom / D) + d; if (c0 < 0 || c0 + OV >= mono.length || tc + OV >= mono.length) continue;
        let s = 0; for (let i = 0; i < OV; i++) s += mono[tc + i] * mono[c0 + i];
        if (s > best) { best = s; bd = c0 * D - nom; }
      }
      let fb = -Infinity, fd = bd;
      for (let d = bd - D; d <= bd + D; d++) {
        const c0 = nom + d; if (c0 < 0 || c0 + Hs >= n || tpl + Hs >= n) continue;
        let s = 0; for (let i = 0; i < Hs; i += 2) s += full(tpl + i) * full(c0 + i);
        if (s > fb) { fb = s; fd = d; }
      }
      pos = Math.max(0, nom + fd);
    }
    const o = f * Hs;
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c], y = out[c];
      for (let i = 0; i < W; i++) { const k = pos + i; if (k >= n) break; y[o + i] += x[k] * win[i]; }
    }
    prev = pos;
    if ((f & 511) === 0) progress(f / frames);
  }
  progress(1);
  return out.map(y => y.subarray(0, nOut).slice());
}

// Zeitverzerrung entlang einer Zuordnung Ausgabezeit → Quellzeit (Tempo-Spur, Flex-Grid, Tempo-Ranges).
// keylock: WSOLA (Tonhöhe bleibt); sonst Resampling wie ein Plattenspieler (Tonhöhe folgt dem Tempo).
// mapT/mapS: monotone Stützstellen in Sekunden; erzeugt wird der Ausgabebereich [o0, o1).
function warp(chs, sr, mapT, mapS, o0, o1, keylock, progress) {
  progress = progress || (() => {});
  const n = chs[0].length, nOut = Math.max(1, Math.round((o1 - o0) * sr)), M = mapT.length;
  let j = 0;
  const srcAt = o => {
    while (j < M - 2 && o > mapT[j + 1]) j++;
    while (j > 0 && o < mapT[j]) j--;
    const a = mapT[j], b = mapT[j + 1], f = b > a ? (o - a) / (b - a) : 0;
    return mapS[j] + f * (mapS[j + 1] - mapS[j]);
  };
  const out = chs.map(() => new Float32Array(nOut));
  if (!keylock) {
    for (let k = 0; k < nOut; k++) {
      const s = srcAt(o0 + k / sr) * sr, i = Math.floor(s), f = s - i;
      for (let c = 0; c < chs.length; c++) {
        const x = chs[c], xm = x[i - 1] || 0, x0 = x[i] || 0, x1 = x[i + 1] || 0, x2 = x[i + 2] || 0;
        out[c][k] = x0 + 0.5 * f * (x1 - xm + f * (2 * xm - 5 * x0 + 4 * x1 - x2 + f * (3 * (x0 - x1) + x2 - xm)));
      }
      if ((k & 262143) === 0) progress(k / nOut);
    }
    progress(1); return out;
  }
  const W = 2048, Hs = W / 2, win = hann(W), D = 4, T = 128, TC = T / D, OV = Hs / D;
  const mono = new Float32Array(Math.ceil(n / D) + 2);
  for (let i = 0; i < mono.length; i++) { let s = 0, c = 0; for (let q = 0; q < D; q++) { const k = i * D + q; if (k < n) for (const ch of chs) { s += ch[k]; c++; } } mono[i] = c ? s / c : 0; }
  const full = chs.length > 1 ? (k => (chs[0][k] + chs[1][k]) * 0.5) : (k => chs[0][k]);
  const buf = chs.map(() => new Float32Array(nOut + 2 * W));
  let prev = null;
  const frames = Math.ceil(nOut / Hs) + 1;
  for (let f = -1; f < frames; f++) {
    const oc = o0 + (f * Hs) / sr, nom = Math.round(srcAt(oc) * sr);
    let pos = nom;
    // Läuft der Track hier im Originaltempo und liegt die vorige Position auf Soll: exakt kopieren
    if (prev != null && Math.abs(nom - (prev + Hs)) <= 1) pos = prev + Hs;
    else if (prev != null) {
      const tpl = prev + Hs, tc = Math.round(tpl / D);
      let best = -Infinity, bd = 0;
      for (let d = -TC; d <= TC; d++) {
        const c0 = Math.round(nom / D) + d; if (c0 < 0 || c0 + OV >= mono.length || tc < 0 || tc + OV >= mono.length) continue;
        let s = 0; for (let i = 0; i < OV; i++) s += mono[tc + i] * mono[c0 + i];
        if (s > best) { best = s; bd = c0 * D - nom; }
      }
      let fb = -Infinity, fd = bd;
      for (let d = bd - D; d <= bd + D; d++) {
        const c0 = nom + d; if (c0 < 0 || c0 + Hs >= n || tpl < 0 || tpl + Hs >= n) continue;
        let s = 0; for (let i = 0; i < Hs; i += 2) s += full(tpl + i) * full(c0 + i);
        if (s > fb) { fb = s; fd = d; }
      }
      pos = nom + fd;
    }
    const ob = (f + 1) * Hs; // im Puffer um ein Fenster versetzt, damit der Anfang voll überlappt ist
    for (let c = 0; c < chs.length; c++) { const x = chs[c], y = buf[c]; for (let i = 0; i < W; i++) { const k = pos + i; if (k >= 0 && k < n) y[ob + i] += x[k] * win[i]; } }
    prev = pos;
    if ((f & 511) === 0) progress(Math.max(0, f) / frames);
  }
  for (let c = 0; c < chs.length; c++) out[c].set(buf[c].subarray(Hs * 2 - Hs, Hs * 2 - Hs + nOut));
  progress(1); return out;
}


/* Keylock mit Signalsmith Stretch (Klang) + Kick-Anschläge 1:1 aus dem Original (Beatgrid).
   Wo der Track im Originaltempo läuft, wird nicht gestreckt, sondern exakt kopiert; Übergänge dazwischen werden kurz überblendet.
   Signalsmith wird blockweise direkt angesteuert: jeder Block bekommt genau die Quellposition aus der Tempo-Zuordnung (taktgenau auch in Tempo-Ranges). */
let SSM = null;
function ssModule() {
  if (SSM) return SSM;
  const F = typeof SignalsmithStretch === 'function' ? SignalsmithStretch : (typeof require === 'function' ? (() => { try { return require('./vendor/signalsmith-stretch.js'); } catch { return null; } })() : null);
  SSM = F ? F().then(M => { if (M._main) M._main(); return M; }) : Promise.reject(new Error('Signalsmith nicht verfügbar'));
  return SSM;
}
async function warpKeylock(chs, sr, mapT, mapS, o0, o1, beats, progress) {
  progress = progress || (() => {});
  const M = await ssModule(), C = chs.length, n = chs[0].length, nOut = Math.max(1, Math.round((o1 - o0) * sr)), K = mapT.length;
  const srcAt = o => { let lo = 0, hi = K - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (mapT[m] <= o) lo = m; else hi = m; } const a = mapT[lo], b = mapT[hi], f = b > a ? Math.min(1, Math.max(0, (o - a) / (b - a))) : 0; return mapS[lo] + f * (mapS[hi] - mapS[lo]); };
  const rateAt = o => { let lo = 0, hi = K - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (mapT[m] <= o) lo = m; else hi = m; } const dt = mapT[hi] - mapT[lo]; return dt > 0 ? (mapS[hi] - mapS[lo]) / dt : 1; };
  const tOf = x => { let lo = 0, hi = K - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (mapS[m] <= x) lo = m; else hi = m; } const a = mapS[lo], b = mapS[hi], f = b > a ? (x - a) / (b - a) : 0; return mapT[lo] + f * (mapT[hi] - mapT[lo]); };
  const out = chs.map(() => new Float32Array(nOut));
  // 1) überall exakt kopieren (kubische Interpolation, Tonhöhe bleibt bei Rate 1 ohnehin gleich)
  for (let k = 0; k < nOut; k++) {
    const s = srcAt(o0 + k / sr) * sr, i = Math.floor(s), f = s - i;
    for (let c = 0; c < C; c++) { const x = chs[c], xm = x[i - 1] || 0, x0 = x[i] || 0, x1 = x[i + 1] || 0, x2 = x[i + 2] || 0; out[c][k] = x0 + 0.5 * f * (x1 - xm + f * (2 * xm - 5 * x0 + 4 * x1 - x2 + f * (3 * (x0 - x1) + x2 - xm))); }
  }
  // 2) Bereiche mit anderem Tempo finden (Ausgabezeit), mit Rand
  const spans = []; const step = Math.round(0.01 * sr);
  for (let k = 0; k < nOut; k += step) { const r = rateAt(o0 + k / sr); if (Math.abs(r - 1) > 1e-5) { const a = Math.max(0, k - Math.round(0.15 * sr)), b = Math.min(nOut, k + step + Math.round(0.15 * sr)); if (spans.length && a <= spans[spans.length - 1][1]) spans[spans.length - 1][1] = b; else spans.push([a, b]); } }
  if (!spans.length) { progress(1); return out; }
  M._presetDefault(C, sr);
  const inL = M._inputLatency(), outL = M._outputLatency(), BL = inL + outL, ptr = M._setBuffers(C, BL), bytes = BL * 4, mem = () => (M.exports ? M.exports.memory.buffer : M.HEAP8.buffer);
  const inP = [], outP = []; for (let c = 0; c < C; c++) { inP.push(ptr + bytes * c); outP.push(ptr + bytes * (c + C)); }
  const B = 512, X = Math.round(0.02 * sr), total = spans.reduce((a, [p, q]) => a + q - p, 0); let done = 0;
  for (const [a, b] of spans) {
    M._reset(); const len = b - a, buf = chs.map(() => new Float32Array(len + B));
    for (let o = -B * 8; o < len; o += B) { // vor dem Bereich einschwingen lassen
      // ein Block, der jetzt entsteht, gehört (Latenz des Verfahrens) zur Quellstelle etwas weiter vorn – so liegt das Ergebnis taktgenau
      const T = o0 + (a + o + 2 * outL) / sr, end = Math.round(srcAt(T) * sr), st = end - BL, m1 = mem();
      for (let c = 0; c < C; c++) { const dst = new Float32Array(m1, inP[c], BL), x = chs[c]; for (let i = 0; i < BL; i++) { const k = st + i; dst[i] = k >= 0 && k < n ? x[k] : 0; } }
      M._seek(BL, rateAt(T)); M._process(0, B);
      if (o >= 0) { const m2 = mem(); for (let c = 0; c < C; c++) buf[c].set(new Float32Array(m2, outP[c], B).subarray(0, Math.min(B, len - o)), o); }
      done += o >= 0 ? B : 0; if (((o / B) & 63) === 0) progress(Math.min(0.99, done / total));
    }
    // Kick-Anschläge 1:1 aus dem Original: ~45 ms ab jedem Schlag, fein ausgerichtet, weich eingeblendet
    const pre = Math.round(0.003 * sr), hold = Math.round(0.025 * sr), fade = Math.round(0.02 * sr), L = pre + hold + fade, srch = Math.round(0.004 * sr);
    for (const bs of beats || []) {
      const ok = (o0 + a / sr) - 0, oc = Math.round((tOf(bs) - o0) * sr) - a - pre, so = Math.round(bs * sr) - pre;
      if (oc - srch < X || oc + L + srch > len - X || so < 0 || so + L >= n) continue;
      let best = -Infinity, bd = 0;
      for (let d = -srch; d <= srch; d++) { let q = 0; for (let i = 0; i < L; i += 2) { let u = 0, v = 0; for (let c = 0; c < C; c++) { u += chs[c][so + i]; v += buf[c][oc + d + i]; } q += u * v; } if (q > best) { best = q; bd = d; } }
      for (let i = 0; i < L; i++) { const w = i < pre ? 0.5 - 0.5 * Math.cos(Math.PI * i / pre) : i < pre + hold ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (i - pre - hold) / fade), k = oc + bd + i;
        for (let c = 0; c < C; c++) buf[c][k] = buf[c][k] * (1 - w) + chs[c][so + i] * w; }
    }
    // Bereich einsetzen; an den Rändern (wo vorher kopiert wurde) 20 ms überblenden
    for (let i = 0; i < len; i++) { const k = a + i; let w = 1; if (a > 0 && i < X) w = 0.5 - 0.5 * Math.cos(Math.PI * i / X); if (b < nOut && i > len - X) w = Math.min(w, 0.5 - 0.5 * Math.cos(Math.PI * (len - i) / X));
      for (let c = 0; c < C; c++) out[c][k] = out[c][k] * (1 - w) + buf[c][i] * w; }
  }
  progress(1); return out;
}

if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof module === 'undefined') {
  const SRC = new Map(); // dekodierte Quellen für die Zeitverzerrung
  self.onmessage = async e => {
    const { id, chs, sr, opt, type, rate } = e.data;
    try {
      if (type === 'drop') { SRC.delete(e.data.key); self.postMessage({ id, result: true }); return; }
      if (type === 'src') { SRC.set(e.data.key, { chs, sr }); while (SRC.size > 2) SRC.delete(SRC.keys().next().value); self.postMessage({ id, result: true }); return; }
      if (type === 'warp') {
        const src = SRC.get(e.data.key); if (!src) { self.postMessage({ id, error: 'nosrc' }); return; }
        const prog = p => self.postMessage({ id, progress: p }); let out = null, eng = 'old';
        if (e.data.kl) { try { out = await warpKeylock(src.chs, src.sr, e.data.mapT, e.data.mapS, e.data.o0, e.data.o1, e.data.beats, prog); eng = 'ss'; } catch (err) { out = null; self.postMessage({ id, note: 'Signalsmith: ' + String(err && err.message || err) }); } }
        if (!out) out = warp(src.chs, src.sr, e.data.mapT, e.data.mapS, e.data.o0, e.data.o1, e.data.kl, prog);
        self.postMessage({ id, result: out, eng }, out.map(c => c.buffer));
        return;
      }
      if (type === 'stretch') {
        const out = stretch(chs, rate, p => self.postMessage({ id, progress: p }));
        self.postMessage({ id, result: out }, out.map(c => c.buffer));
        return;
      }
      const r = analyze(chs, sr, opt, p => self.postMessage({ id, progress: p }));
      self.postMessage({ id, result: r });
    } catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
  };
}
if (typeof module !== 'undefined') module.exports = { analyze, stretch, warp, warpKeylock, sections, beatTimeFn, beatAtFn, attackEnv };

