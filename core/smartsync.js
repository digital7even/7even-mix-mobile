// 7evenMIX – gemeinsamer Kern: SmartSync.
// Gleicht gezielt ausgewählte Playlists samt Mix zwischen zwei Geräten ab (PC ↔ Handy), nie die ganze Bibliothek.
// Dieser Teil ist reine Logik: Datensätze bilden, mit dem letzten gemeinsamen Stand vergleichen, Änderungen anwenden.
// Übertragung (WLAN, Datei …) und Speichern übernimmt die jeweilige App.
//
// Datensätze (Schlüssel → Inhalt):
//   f:<id>  Playlist        t:<id>  Track (mit Analyse, ohne Gerätedaten)
//   m:<id>  Mix der Playlist (ohne Podcast-Teil)        p:<id>  eigene Übergangs-Vorlage, die ein gesyncter Mix benutzt
//   s:shared  gemeinsame Einstellungen (SS_SHARED)
// Podcasts sind ausgenommen: m.pod wird nie übertragen und bleibt beim Übernehmen auf dem Gerät erhalten.

const SS_FMT = 1;
// Einstellungen, die auf beiden Geräten gleich sein sollen (alles andere bleibt gerätebezogen)
const SS_SHARED = ['lufs', 'bpmLo', 'bpmHi', 'aPre', 'aBars', 'newKl', 'dj', 'vdPre'];
// Gerätebezogene Felder eines Tracks: Pfad, Cloud-Verweis, Wellenform (wird vor Ort berechnet), Analysezustand
const SS_TRACK_LOCAL = ['path', 'opath', 'cloud', 'wave', 'status', 'err', 'folders', 'mt', 'ssLocal'];
// Gerätebezogene oder ausgenommene Felder eines Mixes
const SS_MIX_LOCAL = ['pod', 'seen', 'exportedAt', 'mt', 'tarch', 'rng']; // tarch: Ablage alter Übergänge, rng: Render-Bereich – je Gerät

// Stabiler Text eines Objekts (Schlüssel sortiert), damit gleicher Inhalt auf beiden Geräten den gleichen Prüfwert ergibt
function ssStable(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if (ArrayBuffer.isView(v)) return '[' + Array.from(v).join(',') + ']';
  if (Array.isArray(v)) return '[' + v.map(ssStable).join(',') + ']';
  return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + ssStable(v[k])).join(',') + '}';
}
function ssHash(s) { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 2246822519); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
const ssTok = rec => ssHash(ssStable(rec));
const ssOmit = (o, keys) => { const r = {}; for (const k of Object.keys(o)) if (!keys.includes(k)) r[k] = o[k]; return r; };
// Gleiche Datei auf zwei Geräten: Dateiname und Größe (ah = Prüfwert aus dem Audio, falls vorhanden, hat Vorrang)
const ssFp = t => t.ah ? 'a:' + t.ah : `f:${t.file || ''}|${t.size || 0}`;

// Was gehört zur Auswahl? sel = Liste von Playlist-IDs
function ssScope(st, sel) {
  const pls = new Set((sel || []).filter(id => st.folders.some(f => f.id === id && f.kind !== 'episode'))); // Podcasts bleiben am PC
  const mixes = st.mixes.filter(m => m.pl && pls.has(m.pl) && !m.ep);
  const tids = new Set();
  for (const t of st.tracks) if ((t.folders || []).some(f => pls.has(f))) tids.add(t.id);
  for (const m of mixes) for (const it of m.items || []) if (it.tid) tids.add(it.tid);
  const pids = new Set(); for (const m of mixes) for (const tr of m.trans || []) if (tr.preset && !/^b/.test(tr.preset) && tr.preset !== 'custom') pids.add(tr.preset);
  return { pls, mixes, tids, pids };
}

// Datensätze eines Geräts für die Auswahl. st = { tracks, folders, mixes, presets, set }
function ssRecords(st, sel) {
  const sc = ssScope(st, sel), out = new Map();
  const put = (k, rec, mt) => out.set(k, { k, rec, tok: ssTok(rec), mt: mt || 0 }); // mt: letzte Änderung (nur für die Wahl bei gleichzeitigen Änderungen)
  for (const f of st.folders) if (sc.pls.has(f.id)) put('f:' + f.id, { id: f.id, name: f.name, kind: f.kind || 'dj' });
  for (const t of st.tracks) if (sc.tids.has(t.id) && t.bpm) { // nur fertig analysierte Tracks
    const r = ssOmit(t, SS_TRACK_LOCAL); r.pls = (t.folders || []).filter(f => sc.pls.has(f)).sort(); put('t:' + t.id, r, t.mt || t.added); }
  for (const m of sc.mixes) put('m:' + m.id, ssOmit(m, SS_MIX_LOCAL), m.mt);
  for (const p of st.presets || []) if (sc.pids.has(p.id)) put('p:' + p.id, p);
  const sh = {}; for (const k of SS_SHARED) if (st.set && st.set[k] !== undefined) sh[k] = st.set[k]; put('s:shared', sh);
  return out;
}

// Vergleich: lokal (L), Gegenseite (R), letzter gemeinsamer Stand (B: Schlüssel → tok).
// Ergebnis: send (lokal → Gegenseite), take (Gegenseite → lokal), del* (auf einer Seite gelöscht), conflicts (beide geändert)
function ssPlan(L, R, B) {
  const keys = new Set([...L.keys(), ...R.keys(), ...Object.keys(B || {})]), plan = { send: [], take: [], delLocal: [], delRemote: [], conflicts: [], same: 0 };
  for (const k of keys) {
    const l = L.get(k), r = R.get(k), b = B ? B[k] : undefined;
    const lt = l ? l.tok : null, rt = r ? r.tok : null;
    if (lt === rt) { if (lt) plan.same++; continue; }
    if (!l && !r) continue;
    if (!b) { // neu seit dem letzten Abgleich
      if (l && !r) plan.send.push(k); else if (r && !l) plan.take.push(k);
      else plan.conflicts.push(k); // auf beiden Seiten neu angelegt, aber verschieden
      continue; }
    if (lt === b) { if (r) plan.take.push(k); else plan.delLocal.push(k); continue; } // nur drüben geändert/gelöscht
    if (rt === b) { if (l) plan.send.push(k); else plan.delRemote.push(k); continue; } // nur hier geändert/gelöscht
    if (!l || !r) { (l ? plan.send : plan.take).push(k); continue; } // gelöscht vs. geändert: die Änderung gewinnt
    if (k === 's:shared' || k[0] === 't' || k[0] === 'f' || k[0] === 'p') plan[(l.mt || 0) >= (r.mt || 0) ? 'send' : 'take'].push(k); // ohne Rückfrage: neuere Fassung, bei Gleichstand die eigene
    else plan.conflicts.push(k); // Mix auf beiden Seiten geändert → nachfragen
  }
  return plan;
}

// Datensätze der Gegenseite (Liste [k, rec, mt]) in die Form von ssRecords bringen
const ssFromList = list => new Map((list || []).map(([k, rec, mt]) => [k, { k, rec, tok: ssTok(rec), mt: mt || 0 }]));
// Gleiche Datei, auf beiden Geräten getrennt importiert: der lokale Track übernimmt die ID der Gegenseite (der PC bleibt maßgeblich).
// Ändert st (Track-ID, Verweise in Mixen) und gibt die Paare [alt, neu] zurück, damit die App sie speichern kann.
function ssAdopt(st, remote) {
  const ids = new Set(st.tracks.map(t => t.id)), rids = new Set(), out = [];
  for (const [k, r] of remote) if (k[0] === 't') rids.add(r.rec.id);
  const byFp = new Map(); for (const t of st.tracks) if (!rids.has(t.id)) byFp.set(ssFp(t), t);
  for (const [k, r] of remote) {
    if (k[0] !== 't' || ids.has(r.rec.id)) continue;
    const t = byFp.get(ssFp(r.rec)) || byFp.get(`f:${r.rec.file || ''}|${r.rec.size || 0}`); if (!t) continue;
    const old = t.id; byFp.delete(ssFp(t)); t.id = r.rec.id; ids.delete(old); ids.add(t.id);
    for (const m of st.mixes) for (const it of m.items || []) if (it.tid === old) it.tid = t.id;
    out.push([old, t.id]);
  }
  return out;
}
// Empfangenen Datensatz in den lokalen Stand übernehmen (ändert st). Gibt zurück, was sich geändert hat.
function ssApply(st, k, rec, sel) {
  const kind = k[0], id = k.slice(2), pls = new Set(sel || []);
  if (kind === 'f') { const f = st.folders.find(x => x.id === id); if (f) { f.name = rec.name; return { kind, id, upd: true }; } st.folders.push({ id, name: rec.name, kind: rec.kind || 'dj' }); return { kind, id, add: true }; }
  if (kind === 't') {
    const t = st.tracks.find(x => x.id === id), base = ssOmit(rec, ['pls']);
    // Playlists: gesyncte von drüben, nicht gesyncte von hier behalten
    const keep = t ? (t.folders || []).filter(f => !pls.has(f)) : [], folders = [...new Set([...keep, ...(rec.pls || [])])];
    if (t) { const loc = {}; for (const f of SS_TRACK_LOCAL) if (t[f] !== undefined) loc[f] = t[f]; for (const kk of Object.keys(t)) delete t[kk]; Object.assign(t, base, loc, { folders }); return { kind, id, upd: true }; }
    st.tracks.push(Object.assign({}, base, { folders, status: 'fertig', ssLocal: { needAudio: true } })); return { kind, id, add: true, needAudio: true };
  }
  if (kind === 'm') { const m = st.mixes.find(x => x.id === id), loc = {};
    if (m) { for (const f of SS_MIX_LOCAL) if (m[f] !== undefined) loc[f] = m[f]; for (const kk of Object.keys(m)) delete m[kk]; Object.assign(m, rec, loc); return { kind, id, upd: true }; }
    st.mixes.push(Object.assign({}, rec)); return { kind, id, add: true }; }
  if (kind === 'p') { const i = (st.presets || []).findIndex(x => x.id === id); if (i >= 0) st.presets[i] = rec; else (st.presets || (st.presets = [])).push(rec); return { kind, id, upd: i >= 0, add: i < 0 }; }
  if (kind === 's') { for (const kk of SS_SHARED) { if (rec[kk] !== undefined) st.set[kk] = rec[kk]; else delete st.set[kk]; } return { kind, id, upd: true }; }
  return null;
}
// Gemeinsame Ablaufplanung für das Gerät, das den Abgleich führt (Handy): eigener Stand st, Datensätze der Gegenseite (Liste), letzter Stand base.
// Gibt den Plan und die aufbereiteten Datensätze beider Seiten zurück; Konflikte ohne gemeinsamen Stand (erster Abgleich) gehen an die Gegenseite, außer bei Mixen.
function ssPrepare(st, list, base, sel) {
  const R = ssFromList(list), adopted = ssAdopt(st, R), L = ssRecords(st, sel), plan = ssPlan(L, R, base);
  if (!base) { const keep = []; for (const k of plan.conflicts) (k[0] === 'm' ? keep : plan.take).push(k); plan.conflicts = keep;
    // Einstellungen beim ersten Abgleich zusammenführen: Werte des PCs gelten, was nur hier gesetzt ist (z. B. DJ-Name), bleibt und geht an den PC
    const l = L.get('s:shared'), r = R.get('s:shared');
    if (l && r && l.tok !== r.tok) { const rec = Object.assign({}, l.rec, r.rec), e = { k: 's:shared', rec, tok: ssTok(rec), mt: r.mt }; L.set('s:shared', e); R.set('s:shared', Object.assign({}, e));
      if (!plan.take.includes('s:shared')) plan.take.push('s:shared'); plan.send = plan.send.filter(k => k !== 's:shared'); if (rec && ssTok(rec) !== r.tok) plan.send.push('s:shared'); } }
  return { L, R, plan, adopted };
}
// Lokal entfernen, weil drüben gelöscht (Tracks nur aus den gesyncten Playlists nehmen, nie aus der Bibliothek löschen)
function ssRemove(st, k, sel) {
  const kind = k[0], id = k.slice(2), pls = new Set(sel || []);
  if (kind === 'm') { const i = st.mixes.findIndex(x => x.id === id); if (i >= 0) st.mixes.splice(i, 1); return { kind, id, del: true }; }
  if (kind === 'f') { const i = st.folders.findIndex(x => x.id === id); if (i >= 0) st.folders.splice(i, 1); for (const t of st.tracks) if (t.folders) t.folders = t.folders.filter(f => f !== id); return { kind, id, del: true }; }
  if (kind === 't') { const t = st.tracks.find(x => x.id === id); if (t) t.folders = (t.folders || []).filter(f => !pls.has(f)); return { kind, id, upd: true }; }
  return null;
}
// Neuer gemeinsamer Stand nach einem Abgleich: Schlüssel → tok
const ssBase = recs => { const b = {}; for (const [k, r] of recs) b[k] = r.tok; return b; };
// Übersicht für die Anzeige
function ssSummary(plan) {
  const c = ks => ({ tracks: ks.filter(k => k[0] === 't').length, mixes: ks.filter(k => k[0] === 'm').length, pls: ks.filter(k => k[0] === 'f').length, presets: ks.filter(k => k[0] === 'p').length });
  return { send: c(plan.send), take: c(plan.take), conflicts: plan.conflicts.slice(), same: plan.same };
}
