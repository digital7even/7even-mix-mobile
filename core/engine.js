// 7evenMIX – gemeinsamer Kern: Audio-Engine (Web Audio, ohne Bildschirm).
// Kurven-Automation, Audio-Kette je Track (EQ, Filter, Lautstärke, Echo-Out), Vocal-Drops, Podcast-Bus und Sprachspur,
// Kurven für den Audio-Thread, Sanft-Begrenzer, CRC und das Rendern in Abschnitten. Läuft mit jedem AudioContext/OfflineAudioContext.
// Braucht util.js, layout.js, podcast.js und dsp.js. Was die App beisteuert, kommt über Hooks H: gainDb(track), log(text), voice(id).
function auto(p, map, f, a, b, segs, toC) {
  p.setValueAtTime(map(f(a)), toC(a));
  let last = toC(a), hold = null;
  for (const seg of segs) {
    const [s0, s1] = seg, s = Math.max(s0, a), e = Math.min(s1, b); if (e - s < 0.002) continue;
    let cs = toC(s);
    if (hold != null && cs > last + 0.004) { p.setValueAtTime(hold, last + 0.002); last += 0.002; }
    if (cs <= last + 1e-4) cs = last + 2e-4;
    const n = Math.max(2, Math.ceil((e - s) * (seg[2] || 120))), arr = new Float32Array(n);
    for (let j = 0; j < n; j++) arr[j] = map(f(s + (e - s) * j / (n - 1)));
    const ce = toC(e); if (ce - cs < 0.002) continue;
    p.setValueCurveAtTime(arr, cs, ce - cs); last = ce; hold = map(f(e + 0.01));
  }
  if (hold != null) p.setValueAtTime(hold, last + 0.002);
}
function schedTrackWith(ctx, m, L, i, wb, a, b, toC, dest, H) {
  const e = L.T[i]; a = Math.max(a, e.S, wb.t0); b = Math.min(b, e.E, wb.t0 + wb.buf.duration);
  // Nie in die Vergangenheit planen: Web Audio würde vergangene Zeitpunkte auf „jetzt“ ziehen und dann mit den Kurven kollidieren (Track fiel dann aus)
  if (!(ctx instanceof OfflineAudioContext)) { const lag = ctx.currentTime + 0.06 - toC(a); if (lag > 0) a += lag; }
  if (b - a < 0.01) return null;
  // Puffer ist bereits zeitverzerrt (Tempo-Spur/Keylock) und läuft mit Rate 1
  const src = ctx.createBufferSource(); src.buffer = wb.buf;
  const mk = (type, f, q, gv) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; if (q) n.Q.value = q; if (gv != null) n.gain.value = gv; return n; };
  const g = ctx.createGain(); g.gain.value = Math.pow(10, H.gainDb(e.t) / 20);
  const bass = mk('lowshelf', 110, 0, 0), low = mk('peaking', 330, 1, 0), mid = mk('peaking', 1500, .9, 0), high = mk('highshelf', 5200, 0, 0), hp = mk('highpass', 10, .75), lp = mk('lowpass', 20000, .75), vol = ctx.createGain();
  src.connect(g); g.connect(bass); bass.connect(low); low.connect(mid); mid.connect(high); high.connect(hp); hp.connect(lp); lp.connect(vol); vol.connect(dest);
  const DG = dropGeo(m, L).filter(g => g.i === i), segs = trackSegs(L, i, DG);
  const f = lane => T => laneValD(m, L, i, lane, T, DG);
  // Jede Kurve einzeln absichern: scheitert eine, läuft der Track trotzdem (dann ohne diese eine Automation) statt ganz zu fehlen
  const safe = (prm, map, fn) => { try { auto(prm, map, fn, a, b, segs, toC); } catch (err) { H.log('Automation übersprungen: ' + err.message); try { prm.cancelScheduledValues(0); prm.setValueAtTime(map(fn(a)), toC(a)); } catch { } } };
  safe(vol.gain, v => v, f('vol'));
  safe(bass.gain, dbOf, f('bass')); safe(low.gain, dbOf, f('low'));
  safe(mid.gain, dbOf, f('mid')); safe(high.gain, dbOf, f('high'));
  safe(hp.frequency, hpF, f('filterHP')); safe(lp.frequency, lpF, f('filter'));
  // Echo-Out: Signal nach dem Fader in ein Delay mit Rückkopplung – klingt nach, wenn der Track endet
  const x = L.X[i], ec = x && m.trans[i].fx && m.trans[i].fx.echo;
  if (ec && ec.on) {
    const dly = ctx.createDelay(4), fbk = ctx.createGain(), send = ctx.createGain(), wet = ctx.createGain(), tone = mk('highpass', 180, .7);
    dly.delayTime.value = clamp(ec.len * 60 / L.tempoAt(x.bTe - 0.5), 0.05, 3.9); fbk.gain.value = clamp(ec.fb, 0, 0.85); wet.gain.value = 0.85;
    vol.connect(send); send.connect(tone); tone.connect(dly); dly.connect(fbk); fbk.connect(dly); dly.connect(wet); wet.connect(dest);
    const Tst = x.Ts + ec.at * (x.Te - x.Ts);
    send.gain.setValueAtTime(a >= Tst ? 1 : 0, toC(a));
    if (Tst > a && Tst < b) { send.gain.setValueAtTime(0, toC(Tst)); send.gain.linearRampToValueAtTime(1, toC(Tst) + 0.03); }
  }
  src.start(toC(a), Math.max(0, a - wb.t0)); src.stop(toC(b));
  return src;
}
function schedDrop(ctx, g, buf, a, b, toC, dest) {
  const s0 = Math.max(a, g.T0), s1 = Math.min(b, g.T0 + buf.duration); if (s1 - s0 < 0.01) return null;
  if (!(ctx instanceof OfflineAudioContext) && toC(s0) < ctx.currentTime + 0.02) return null;
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(dest); s.start(toC(s0), s0 - g.T0); s.stop(toC(s1)); return s;
}
// Kurve als Stützpunkte – genauso gehalten und abgetastet wie auto() es für die Knoten plant
function wlCurve(fn, map, a, b, segs) {
  const t = [a], v = [map(fn(a))]; let hold = v[0];
  for (const seg of segs) {
    const [s0, s1] = seg, s = Math.max(s0, a), e = Math.min(s1, b); if (e - s < 0.002) continue;
    if (s > t[t.length - 1] + 1e-4) { t.push(s); v.push(hold); }
    const n = Math.max(2, Math.ceil((e - s) * (seg[2] || 120)));
    for (let j = 0; j < n; j++) { const T = s + (e - s) * j / (n - 1); t.push(Math.max(T, t[t.length - 1] + 1e-5)); v.push(map(fn(T))); }
    hold = map(fn(e + 0.01)); t.push(e + 2e-3); v.push(hold);
  }
  return { t: Float64Array.from(t), v: Float32Array.from(v), i: 0 };
}
function schedEnv(param, pts, def, toC, Ta, Tb, geo) {
  param.setValueAtTime(envAt(pts, Ta, def, geo), Math.max(0, toC(Ta)));
  for (const [T, v] of pts) if (T > Ta && T <= Tb + 1) geo ? param.exponentialRampToValueAtTime(Math.max(1e-4, v), toC(T)) : param.linearRampToValueAtTime(v, toC(T));
}
// Musik-Bus aufbauen; gibt den Eingang zurück, an den die Tracks angeschlossen werden
function podBus(ctx, plan, toC, Ta, Tb, master) {
  if (!plan) return master;
  const g = ctx.createGain(), d = ctx.createGain(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5;
  g.connect(d); d.connect(lp); lp.connect(master);
  schedEnv(g.gain, plan.G, 1, toC, Ta, Tb); schedEnv(d.gain, plan.D, 1, toC, Ta, Tb); schedEnv(lp.frequency, plan.F, 20000, toC, Ta, Tb, true);
  return g;
}
function podVoicesWith(ctx, plan, toC, Ta, Tb, master, voice) {
  const out = []; if (!plan) return out;
  for (const v of plan.V) {
    if (v.at + v.dur <= Ta || v.at >= Tb) continue; const b = voice(v.id); if (!b) continue;
    const s = ctx.createBufferSource(), gn = ctx.createGain(); s.buffer = b; gn.gain.value = v.vol; s.connect(gn); gn.connect(master);
    const off = Math.max(0, Ta - v.at); s.start(Math.max(0, toC(Math.max(v.at, Ta))), off); out.push(s);
  }
  return out;
}
// Sanft-Begrenzer vor der Ausgabe: bis −1 dB unverändert, darüber weich (tanh) gegen 0 dB
const softClip = (() => { const T = 0.891; return x => { const a = Math.abs(x); if (a <= T) return x; return Math.sign(x) * (T + (1 - T) * Math.tanh((a - T) / (1 - T))); }; })();
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crcUp = (c, b) => { for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return c; };
// Mix im Bereich [tA, tB] offline rendern, in Abschnitten von CH Sekunden (mit Vorlauf PRE, bei Echo-Fahnen mehr).
// Für jeden Abschnitt kommt onChunk(l, r, s0, cnt) mit den fertigen Kanälen ab Sample s0; die Ausgabe (WAV, MP3, Datei) macht der Aufrufer.
// warp(e, onp) und drop(g) liefern die zeitverzerrten Puffer, H die Hooks der App (gainDb, log, voice).
async function renderRange({ m, L, plan, tA, tB, sr, gain, CH, PRE, N, H, warp, drop, onStat, onProg, onChunk }) {
  const total = tB - tA;
  let written = 0;
  // Echo-Fahnen über Abschnittsgrenzen: Vorlauf so wählen, dass das Delay ab Echo-Start mitläuft
  const DGR = dropGeo(m, L);
  const echoes = L.X.map((x, k) => { const ec = m.trans[k].fx && m.trans[k].fx.echo; return ec && ec.on ? { st: x.Ts + ec.at * (x.Te - x.Ts), end: x.Te + echoTail(L, x, ec) } : null; }).filter(Boolean);
  for (let c = tA; c < tB; c += CH) {
    onStat(c - tA, null);
    let pre = PRE; for (const ec of echoes) if (ec.end > c && ec.st < c) pre = Math.max(pre, Math.min(30, c - ec.st + 0.2));
    const w0 = c - pre, w1 = Math.min(tB, c + CH), len = Math.ceil((w1 - w0) * sr) + 1;
    const ctx = new OfflineAudioContext(2, len, sr), mg = ctx.createGain(); mg.gain.value = gain; mg.connect(ctx.destination);
    const bus = podBus(ctx, plan, T2 => T2 - w0, w0, w1, mg); podVoicesWith(ctx, plan, T2 => T2 - w0, w0, w1, mg, H.voice);
    for (const e of L.T) {
      if (e.E <= Math.max(0, w0) || e.S >= w1 || (plan && e.S >= plan.Mend)) continue;
      const wb = await warp(e, p => onStat(c - tA, e, p));
      onStat(c - tA, null);
      schedTrackWith(ctx, m, L, e.i, wb, Math.max(0, w0), Math.min(w1, plan ? plan.Mend : w1), T2 => T2 - w0, bus, H);
    }
    for (const g of DGR) { if (g.T0 >= w1 || g.T1 + 4 <= Math.max(0, w0) || (plan && g.T0 >= plan.Mend)) continue;
      const buf = await drop(g); schedDrop(ctx, g, buf, Math.max(0, w0), Math.min(w1, plan ? plan.Mend : w1), T2 => T2 - w0, bus); }
    const rb = await ctx.startRendering();
    const s0 = Math.round(pre * sr), cnt = Math.min(Math.round(CH * sr), N - written, rb.length - s0);
    const l = rb.getChannelData(0), r = rb.getChannelData(1);
    await onChunk(l, r, s0, cnt);
    written += cnt; onProg(Math.min(1, (w1 - tA) / total)); await new Promise(r => setTimeout(r, 0));
  }
}
