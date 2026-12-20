/* 7evenAudio – fester Audio-Thread für die Mix-Wiedergabe.
   Hält die (bereits zeitverzerrten) Track-Puffer und rechnet Lautstärke, EQ, Filter und Echo-Out selbst.
   Start, Stopp und Sprünge sind nur Nachrichten – es wird nichts neu aufgebaut. */
const TAU = Math.PI * 2;
class Biq {
  constructor() { this.b0 = 1; this.b1 = this.b2 = this.a1 = this.a2 = 0; this.z = [0, 0, 0, 0]; this.kt = ''; this.kf = -1; this.kg = NaN; }
  // Koeffizienten wie im Web-Audio-Standard (gleicher Klang wie das bisherige Knoten-Gerüst)
  set(type, f, q, g, sr) {
    // Nur neu rechnen, wenn sich etwas merklich ändert – ohne Zeichenketten, damit im Audio-Thread kein Müll für die Speicherbereinigung entsteht
    f = Math.min(Math.max(f, 1), sr * 0.49); if (type === this.kt && Math.abs(f - this.kf) < 0.05 && Math.abs(g - this.kg) < 0.005) return; this.kt = type; this.kf = f; this.kg = g;
    const w = TAU * f / sr, c = Math.cos(w), s = Math.sin(w), A = Math.pow(10, g / 40);
    let b0, b1, b2, a0, a1, a2, al;
    if (type === 'lp' || type === 'hp') {
      al = s / (2 * Math.pow(10, q / 20)); a0 = 1 + al; a1 = -2 * c; a2 = 1 - al;
      if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    } else if (type === 'pk') {
      al = s / (2 * q); b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A;
    } else {
      al = s / 2 * Math.SQRT2; const r = 2 * Math.sqrt(A) * al;
      if (type === 'ls') { b0 = A * ((A + 1) - (A - 1) * c + r); b1 = 2 * A * ((A - 1) - (A + 1) * c); b2 = A * ((A + 1) - (A - 1) * c - r); a0 = (A + 1) + (A - 1) * c + r; a1 = -2 * ((A - 1) + (A + 1) * c); a2 = (A + 1) + (A - 1) * c - r; }
      else { b0 = A * ((A + 1) + (A - 1) * c + r); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - r); a0 = (A + 1) - (A - 1) * c + r; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - r; }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x, ch) { const z = this.z, o = ch * 2, y = this.b0 * x + z[o]; z[o] = this.b1 * x - this.a1 * y + z[o + 1]; z[o + 1] = this.b2 * x - this.a2 * y; return y; }
  reset() { this.z.fill(0); }
}
// Automationskurve: Stützpunkte (Zeit, Wert), linear dazwischen
function at(c, T) {
  const t = c.t, v = c.v, n = t.length; if (T <= t[0]) return v[0]; if (T >= t[n - 1]) return v[n - 1];
  let i = c.i; if (i >= n - 1 || t[i] > T) { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= T) lo = m; else hi = m; } i = lo; } else while (i < n - 2 && t[i + 1] <= T) i++;
  c.i = i; const d = t[i + 1] - t[i]; return d > 0 ? v[i] + (v[i + 1] - v[i]) * (T - t[i]) / d : v[i + 1];
}
class SevenAudio extends AudioWorkletProcessor {
  constructor() {
    super(); this.tr = new Map(); this.list = []; this.on = false; this.T0 = 0; this.T1 = 0; this.at = 0; this.env = 0; this.dir = 0; this.next = null;
    this.port.onmessage = e => { this.msg(e.data); this.list = [...this.tr.values()]; }; // feste Liste: im Audio-Takt keine Iteratoren anlegen
  }
  msg(d) {
    if (d.type === 'track') {
      const t = d; t.f = { bass: new Biq(), low: new Biq(), mid: new Biq(), high: new Biq(), hp: new Biq(), lp: new Biq(), tone: new Biq() };
      if (t.echo) { t.dl = [new Float32Array(Math.ceil(sampleRate * 4) + 2), new Float32Array(Math.ceil(sampleRate * 4) + 2)]; t.dw = 0; t.q = [new Float32Array(128), new Float32Array(128)]; t.qi = 0; t.f.tone.set('hp', 180, 0.7, 0, sampleRate); }
      this.tr.set(d.i, t);
    } else if (d.type === 'drop') this.tr.delete(d.i);
    else if (d.type === 'clear') this.tr.clear();
    else if (d.type === 'play') { if (this.on && this.env > 0) { this.next = d; this.dir = -1; } else this.start(d); }
    else if (d.type === 'stop') { this.next = null; this.dir = -1; }
  }
  start(d) {
    this.T0 = d.T0; this.T1 = d.T1; this.at = d.at; this.on = true; this.dir = 1; this.env = 0; this.next = null;
    for (const t of this.tr.values()) { for (const k in t.f) if (k !== 'tone') t.f[k].reset(); t.f.tone.reset(); if (t.dl) { t.dl[0].fill(0); t.dl[1].fill(0); t.q[0].fill(0); t.q[1].fill(0); } }
  }
  process(_in, outs) {
    const out = outs[0], L = out[0], R = out[1] || out[0], n = L.length, sr = sampleRate;
    if (!this.on) return true;
    const t0 = currentFrame / sr, Tb = this.T0 + (t0 - this.at), dt = 1 / sr;
    const k0 = Math.max(0, Math.min(n, Math.ceil((this.at - t0) * sr)));
    const fadeStep = 1 / (0.004 * sr);
    for (let ti = 0; ti < this.list.length; ti++) { const t = this.list[ti];
      const bE = Math.min(t.b, this.T1), Te = Tb + n * dt;
      if (Te < t.a || Tb >= bE + (t.echo ? t.echo.tail : 0)) continue;
      const A = t.auto, f = t.f, live = Te > t.a && Tb < bE;
      if (live) {
        f.bass.set('ls', 110, 0, at(A.bass, Tb), sr); f.low.set('pk', 330, 1, at(A.low, Tb), sr); f.mid.set('pk', 1500, 0.9, at(A.mid, Tb), sr);
        f.high.set('hs', 5200, 0, at(A.high, Tb), sr); f.hp.set('hp', at(A.hp, Tb), 0.75, 0, sr); f.lp.set('lp', at(A.lp, Tb), 0.75, 0, sr);
      }
      const v0 = at(A.vol, Tb), v1 = at(A.vol, Te), s0 = t.echo ? at(A.send, Tb) : 0, s1 = t.echo ? at(A.send, Te) : 0;
      const ch = t.ch, c0 = ch[0], c1 = ch[1] || ch[0], len = c0.length, step = t.sr * dt, g = t.gain;
      let pos = (Tb - t.t0) * t.sr;
      for (let k = k0; k < n; k++, pos += step) {
        const T = Tb + k * dt; let xl = 0, xr = 0;
        if (T >= t.a && T < bE) {
          const i = Math.floor(pos), fr = pos - i;
          if (i >= 1 && i < len - 2) { // kubische Interpolation (Track-Rate ≠ Ausgabe-Rate)
            let a = c0[i - 1], b = c0[i], c = c0[i + 1], d = c0[i + 2]; xl = b + 0.5 * fr * (c - a + fr * (2 * a - 5 * b + 4 * c - d + fr * (3 * (b - c) + d - a)));
            a = c1[i - 1]; b = c1[i]; c = c1[i + 1]; d = c1[i + 2]; xr = b + 0.5 * fr * (c - a + fr * (2 * a - 5 * b + 4 * c - d + fr * (3 * (b - c) + d - a)));
          } else if (i >= 0 && i < len) { xl = c0[i]; xr = c1[i]; }
          xl *= g; xr *= g;
          xl = f.lp.run(f.hp.run(f.high.run(f.mid.run(f.low.run(f.bass.run(xl, 0), 0), 0), 0), 0), 0);
          xr = f.lp.run(f.hp.run(f.high.run(f.mid.run(f.low.run(f.bass.run(xr, 1), 1), 1), 1), 1), 1);
          const v = v0 + (v1 - v0) * k / n; xl *= v; xr *= v;
        }
        if (t.echo) {
          const s = s0 + (s1 - s0) * k / n, dl = t.dl, N = dl[0].length, ds = t.echo.d * sr;
          let r = t.dw - ds; while (r < 0) r += N; const ri = Math.floor(r), rf = r - ri, rj = ri + 1 === N ? 0 : ri + 1;
          const el = dl[0][ri] + (dl[0][rj] - dl[0][ri]) * rf, er = dl[1][ri] + (dl[1][rj] - dl[1][ri]) * rf;
          // Rückkopplung wie im Knoten-Gerüst: der Kreis über den Delay-Knoten verzögert um einen Block (128 Frames) zusätzlich
          const q = t.qi, fl = t.q[0][q], fr2 = t.q[1][q]; t.q[0][q] = el; t.q[1][q] = er; t.qi = (q + 1) & 127;
          dl[0][t.dw] = f.tone.run(xl * s, 0) + fl * t.echo.fb; dl[1][t.dw] = f.tone.run(xr * s, 1) + fr2 * t.echo.fb;
          t.dw = t.dw + 1 === N ? 0 : t.dw + 1;
          xl += el * 0.85; xr += er * 0.85;
        }
        L[k] += xl; if (R !== L) R[k] += xr;
      }
    }
    // weiches Ein- und Ausblenden (4 ms) – kein Knacksen bei Start, Stopp und Sprüngen
    for (let k = k0; k < n; k++) {
      if (this.dir > 0 && this.env < 1) this.env = Math.min(1, this.env + fadeStep);
      else if (this.dir < 0) this.env = Math.max(0, this.env - fadeStep);
      if (this.env < 1) { L[k] *= this.env; if (R !== L) R[k] *= this.env; }
    }
    for (let k = 0; k < k0; k++) { L[k] = 0; if (R !== L) R[k] = 0; }
    if (this.dir < 0 && this.env <= 0) { if (this.next) this.start(this.next); else this.on = false; }
    return true;
  }
}
registerProcessor('seven-audio', SevenAudio);
