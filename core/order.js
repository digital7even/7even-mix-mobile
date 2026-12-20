// 7evenMIX – gemeinsamer Kern: Reihenfolge.
// Bewertet einen Übergang (Tempo soll stetig steigen, Tonarten harmonisch, Energie nicht einbrechen)
// und ordnet Tracks nach Tempo, Tonart oder automatisch an. Braucht layout.js (compat).
// makeOrder(trk) bekommt die Track-Suche der App, damit der Kern keinen App-Zustand kennt.
function makeOrder(trk) {
  const itBpm = it => { const t = trk(it.tid); return t && t.bpm ? t.bpm * (it.mult || 1) : 0; };
  function orderCost(a, b) { // Übergang a → b: Tempo soll stetig steigen, Tonarten harmonisch, Energie nicht einbrechen
    const ta = trk(a.tid), tb = trk(b.tid), d = itBpm(b) - itBpm(a), c = compat(ta, tb);
    return (d < -0.05 ? 5 + 6 * -d : Math.max(0, d - 5) * 0.7 + d * 0.05) + (c < 0 ? 2 : (2 - c) * 2.2) + Math.max(0, ((ta && ta.energy) || 5) - ((tb && tb.energy) || 5)) * 0.6;
  }
  const pathCost = a => { let s = 0; for (let i = 1; i < a.length; i++) s += orderCost(a[i - 1], a[i]); return s; };
  function arrange(items, mode) {
    const a = items.slice(), byT = (x, y) => itBpm(x) - itBpm(y) || ((trk(x.tid).energy || 0) - (trk(y.tid).energy || 0));
    if (mode === 'tempo') return a.sort(byT);
    // Start beim langsamsten Track, dann jeweils den passendsten Nachfolger
    const rest = a.sort(byT), out = [rest.shift()];
    while (rest.length) {
      const cur = out[out.length - 1]; let bi = 0, bv = 1e9;
      rest.forEach((x, i) => { const c = compat(trk(cur.tid), trk(x.tid)), d = itBpm(x) - itBpm(cur);
        const v = mode === 'key' ? (2 - Math.max(0, c)) * 10 + (d < 0 ? -d * 0.5 : d * 0.05) : orderCost(cur, x); if (v < bv) { bv = v; bi = i; } });
      out.push(rest.splice(bi, 1)[0]);
    }
    if (mode === 'auto') { // Verbessern: einzelne Tracks an jede andere Stelle probieren
      let best = pathCost(out), better = true, guard = 0;
      while (better && guard++ < 40) { better = false;
        for (let i = 0; i < out.length; i++) for (let j = 0; j < out.length; j++) { if (i === j) continue; const b = out.slice(), [x] = b.splice(i, 1); b.splice(j, 0, x); const c = pathCost(b); if (c < best - 1e-6) { best = c; out.splice(0, out.length, ...b); better = true; } } }
    }
    return out;
  }
  return { itBpm, orderCost, pathCost, arrange };
}
