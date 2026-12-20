// 7evenMIX – gemeinsamer Kern: Bibliothek.
// Stand der Analyse und das Übernehmen eines Analyse-Ergebnisses in einen Track.
const ANA_V = 9; // Stand der Analyse; bei älteren Ergebnissen wird beim Start gefragt, ob neu analysiert werden soll
// Einstellungen für den Analyse-Worker: Tempo-Bereich; bei einer Aktualisierung (only) bleibt das vorhandene Raster
const analysisOpts = (set, t, only) => ({ bpmLo: set.bpmLo, bpmHi: set.bpmHi || set.bpmLo * 2, grid: only ? { bpm: t.bpm, t0: t.t0, gm: t.gm } : null });
// mode: 'wave' = nur Wellenform, 'parts' = Abschnitte und Wellenform, 'full' = komplette Analyse (sr, ch: Abtastrate und Kanäle der Datei)
function applyAnalysis(t, r, mode, sr, ch) {
  if (mode === 'wave') t.wave = r.wave;
  else if (mode === 'parts') Object.assign(t, { av: ANA_V, parts: r.parts, partsCheck: r.partsCheck, wave: r.wave });
  else Object.assign(t, { av: ANA_V, parts: r.parts, partsCheck: r.partsCheck, partsOk: false, dur: r.dur, bpm: r.bpm, bpmA: r.bpm, t0: r.t0, t0A: r.t0, gm: r.gm || null, gmA: r.gm || null, sec: r.sec || null, key: r.key, minor: r.minor, keyConf: r.keyConf, lufs: r.lufs, peak: r.peak, energy: r.energy, wave: r.wave, sr, ch, status: 'fertig' });
  return t;
}
