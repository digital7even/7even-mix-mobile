'use strict';
// Übersetzung beim Bauen: findet sichtbare Texte (HTML-Text, Attribute wie title/placeholder, JS-Zeichenketten)
// und ersetzt sie anhand eines Wörterbuchs (deutscher Text → Übersetzung). So bleibt der Quelltext deutsch,
// die englische Oberfläche entsteht als eigene Datei.

const ATTR = /\b(title|placeholder|aria-label|alt|data-tip|label)\s*=\s*(")([^"]*)"/g;
const KEYW = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);

// Läuft durch JavaScript und meldet jede Zeichenkette / jedes Stück Template-Text: { a, b } (Inhalt ohne Anführungszeichen)
function jsStrings(src, from, to, out) {
  let i = from, lastSig = '', lastWord = '';
  const stack = []; // offene Template-Literale: Klammertiefe beim ${
  let depth = 0;
  const sig = c => { lastSig = c; if (!/[\w$]/.test(c)) lastWord = ''; };
  while (i < to) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < to && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? to : e + 2; continue; }
    if (c === '\'' || c === '"') {
      const a = i + 1; i++;
      while (i < to && src[i] !== c) { if (src[i] === '\\') i++; i++; }
      out.push({ a, b: i, q: c, ctx: ctxOf(src, a - 1, i + 1) }); i++; sig('"'); continue;
    }
    if (c === '`' || (c === '}' && stack.length && stack[stack.length - 1] === depth)) {
      if (c === '}') stack.pop();
      const a = i + 1; i++;
      while (i < to) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '`') break;
        if (src[i] === '$' && src[i + 1] === '{') break;
        i++;
      }
      out.push({ a, b: i, q: '`', ctx: '' });
      if (src[i] === '`') { i++; sig('"'); continue; }
      stack.push(depth); i += 2; sig('{'); continue;
    }
    if (c === '/') {
      const regexOk = !lastSig || /[(,=:[!&|?{};+\-*%<>~^]/.test(lastSig) || KEYW.has(lastWord);
      if (regexOk) {
        i++; let cls = false;
        while (i < to) { const d = src[i]; if (d === '\\') { i += 2; continue; } if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; else if (d === '\n') break; i++; }
        i++; while (/[a-z]/.test(src[i] || '')) i++; sig('r'); continue;
      }
    }
    if (c === '{') depth++;
    if (c === '}') depth--;
    if (/[\w$]/.test(c)) { let j = i; while (j < to && /[\w$]/.test(src[j])) j++; lastWord = src.slice(i, j); lastSig = 'w'; i = j; continue; }
    if (!/\s/.test(c)) sig(c);
    i++;
  }
  return out;
}
// Steht die Zeichenkette in einem Vergleich oder als Schlüssel? Dann ist sie Logik, kein sichtbarer Text.
function ctxOf(src, a, b) {
  const before = src.slice(Math.max(0, a - 12), a), after = src.slice(b, b + 8);
  if (/(===|!==|==|!=)\s*$/.test(before) || /^\s*(===|!==|==|!=)/.test(after) || /\bcase\s*$/.test(before)) return 'cmp';
  if (/^\s*:/.test(after) && /[{,]\s*$/.test(before)) return 'key';
  if (/\bstatus\s*[:=]\s*$/.test(before)) return 'logic'; // gespeicherter Analysezustand, wird verglichen
  if (/\[\s*$/.test(before) && /^\s*\]/.test(after)) return 'idx';
  return '';
}

// Zerlegt ein Stück Text (HTML-Markup oder schlichter Text) in übersetzbare Abschnitte { a, b }
function textRuns(src, a, b, out) {
  const s = src.slice(a, b);
  if (!/[<>]/.test(s) && !/=\s*"/.test(s)) { push(out, src, a, b); return; }
  // Attributwerte
  ATTR.lastIndex = 0; let m;
  while ((m = ATTR.exec(s))) { const st = a + m.index + m[0].indexOf('"') + 1; push(out, src, st, st + m[3].length); }
  // Text zwischen Tags
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    const end = lt < 0 ? s.length : lt;
    // Text vor dem ersten Tag eines Stücks kann noch zu einem offenen Tag gehören (Attributreste) – nur nehmen, wenn kein '>' davor fehlt
    if (end > i) { const seg = s.slice(i, end); if (!(i === 0 && /^[^<]*>/.test(s) && !seg.includes('>') && /=|"/.test(seg))) { const gt = i === 0 ? seg.lastIndexOf('>') : -1; const st = gt >= 0 ? i + gt + 1 : i; if (!(i === 0 && gt < 0 && /^\s*[\w-]+=|"\s*$|^\s*"/.test(seg))) push(out, src, a + st, a + end); } }
    if (lt < 0) break;
    const gt = s.indexOf('>', lt);
    if (gt < 0) break; // Tag läuft über ein ${…} hinaus
    i = gt + 1;
  }
}
function push(out, src, a, b) {
  while (a < b && /\s/.test(src[a])) a++;
  while (b > a && /\s/.test(src[b - 1])) b--;
  if (b > a && /\p{L}/u.test(src.slice(a, b))) out.push({ a, b });
}

// Alle übersetzbaren Abschnitte einer Datei. kind: 'html' (index.src.html) oder 'js'
function runs(src, kind) {
  const out = [];
  const js = (a, b) => { const ss = jsStrings(src, a, b, []); for (const s of ss) { if (s.ctx) continue; textRuns(src, s.a, s.b, out); } };
  if (kind === 'js') { js(0, src.length); return out; }
  const re = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/g; let last = 0, m;
  while ((m = re.exec(src))) {
    textRuns(src, last, m.index, out);
    const body = m.index + m[0].indexOf('>') + 1, bEnd = body + m[2].length;
    if (m[1] === 'script' && !/type="text\/plain"/.test(m[0])) js(body, bEnd);
    last = m.index + m[0].length;
  }
  textRuns(src, last, src.length, out);
  return out;
}

// Sieht der Abschnitt nach Code statt nach sichtbarem Text aus?
function codeLike(t) {
  if (/^[\w$.#:-]+$/.test(t) && !/[äöüÄÖÜß]/.test(t) && !/^[A-ZÄÖÜ][A-Za-zäöüß]*[a-zäöüß][A-Za-zäöüß]*(-[A-Za-zÄÖÜäöüß]+)*-?[:.]?$/.test(t) && !/^[A-ZÄÖÜ]+-[A-ZÄÖÜa-zäöüß-]+[:.]?$/.test(t)) return true; // ids, Klassen, einzelne Kleinwörter
  if (/^[\w$.#\[\]=:>*,\s-]+$/.test(t) && (/[#\[]/.test(t) || /^\.?[a-z][\w-]*(\.[\w-]+)+$/.test(t))) return true; // CSS-Selektoren
  if (/^(https?:|data:|app:|\.\/|\/)/.test(t)) return true;
  if (/^(rgba?|hsla?|var)\(/.test(t) || /\b\d+px\b|sans-serif|system-ui/.test(t) || /^\(.*:.*\)$/.test(t) || /\[[\w-]+(=|\])/.test(t)) return true; // Farben, Schriften, Media-Queries, Selektoren
  if (/^[\d\s.,:;%+\-×x·/()]*$/.test(t)) return true;
  if (/[{};]\s*$/.test(t) && /[:;]/.test(t)) return true; // CSS
  return false;
}

function translate(src, kind, dict, missing, rest) {
  const rs = runs(src, kind).sort((x, y) => x.a - y.a);
  // rest: Umwandlung für alles, was nicht aus dem Wörterbuch kommt (z. B. deutsche Anführungszeichen „…“ → englische “…”)
  const keep = rest || (x => x);
  let out = '', pos = 0;
  for (const r of rs) {
    if (r.a < pos) continue;
    const t = src.slice(r.a, r.b);
    if (Object.prototype.hasOwnProperty.call(dict, t)) { out += keep(src.slice(pos, r.a)) + dict[t]; pos = r.b; }
    else if (missing && !codeLike(t)) missing.add(t);
  }
  return out + keep(src.slice(pos));
}

module.exports = { runs, translate, codeLike };
