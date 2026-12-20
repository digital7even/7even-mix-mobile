// 7evenMIX – gemeinsamer Kern: Podcast.
// Zeit in Mix-Sekunden (0 = Start von Track 1), das Intro darf davor liegen (negative Zeit).
// planPodcast berechnet Lautstärke-Hüllkurve (G), Tiefpass (F), Ducking unter Sprache (D) und die Sprachspur (V).
// podOn: Podcast-Funktion eingeschaltet (Folgen einer Serie haben ihn immer). Braucht util.js und layout.js.
const dbLin = d => Math.pow(10, d / 20);
function planPodcast(m, L, podOn) {
  const P = m.pod; if (!(podOn || m.ep) || !P || !L || !L.ok) return null;
  const bed = dbLin(P.bed ?? -16), duck = dbLin(P.duck ?? -14);
  const G = [], F = [], D = [], V = []; let Tmin = 0, Tend = L.total, Mend = L.total, intro = null, outro = null;
  if (P.intro && P.intro.on !== false) {
    const I = P.intro, lead = I.lead ?? 8, build = I.build ?? 6, TI = lead - I.se;
    intro = { TI, lead, build }; Tmin = Math.min(0, TI);
    V.push({ id: I.id, at: TI, dur: I.dur, vol: I.vol ?? 1, kind: 'intro', name: I.name });
    // Musik kommt leise und dumpf hervor, nach der Sprache baut sie sich vollständig auf
    G.push([0, 0.0001], [Math.min(2, lead), bed], [lead, bed], [lead + build, 1]);
    F.push([0, 300], [lead, 450], [lead + build, 20000]);
  }
  if (P.outro && P.outro.on !== false && L.T.length) {
    const O = P.outro, n = L.T.length, e = L.T[n - 1], fade = O.fade ?? 6;
    const ps = partsOf(e.t, e.mult), lc = ps.filter(x => x.type === 'climax').pop(), nB = Math.floor(gridOf(e.t, e.mult).bAt(e.t.dur));
    let Os = lc && lc.e < nB - 8 ? L.tOfB(lc.e + e.off) : e.E - 40;
    if (O.shift) Os = L.tOfB(L.bOfT(Os) + 4 * O.shift);
    const lo = (n > 1 ? L.X[n - 2].Te : e.S) + fade + 1; Os = clamp(Os, Math.min(lo, e.E - 2), e.E - 1);
    Mend = Math.min(e.E, Os + O.se + 4); Tend = Math.max(Mend, Os + O.dur);
    outro = { Os, fade, Mend };
    V.push({ id: O.id, at: Os, dur: O.dur, vol: O.vol ?? 1, kind: 'outro', name: O.name });
    G.push([Os - fade, 1], [Os, bed], [Os + O.se, bed], [Mend, 0.0001]);
    F.push([Os - fade, 20000], [Os, 600]);
  }
  for (const c of P.clips || []) {
    V.push({ id: c.id, at: c.at, dur: c.dur, vol: c.vol ?? 1, kind: 'clip', name: c.name });
    D.push([c.at - 0.35, 1], [c.at, duck], [c.at + c.se, duck], [c.at + c.se + 0.9, 1]);
  }
  const srt = a => a.sort((x, y) => x[0] - y[0]);
  return { G: srt(G), F: srt(F), D: srt(D), V, Tmin, Tend, Mend, intro, outro };
}
// Wert einer Hüllkurve zur Zeit T (linear oder geometrisch)
function envAt(pts, T, def, geo) {
  if (!pts.length) return def; if (T <= pts[0][0]) return pts[0][1]; if (T >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let i = 0; while (pts[i + 1][0] < T) i++; const [a, va] = pts[i], [b, vb] = pts[i + 1], f = (T - a) / Math.max(1e-6, b - a);
  return geo ? va * Math.pow(vb / va, f) : va + (vb - va) * f;
}
