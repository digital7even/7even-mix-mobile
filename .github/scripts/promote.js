// Beta freigeben: Pre-Release → normales Release („Latest“). Erst dann meldet die App das Update allen Nutzern.
// Die Versionshinweise aller übersprungenen Betas werden zusammengeführt. Es wird nichts neu gebaut.
const { execFileSync } = require('child_process');
const fs = require('fs');
const REPO = process.env.REPO, WANT = String(process.env.VERSION || '').trim().replace(/^v/, '');
const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
const ver = t => t.replace(/^v/, '').split('.').map(Number);
const cmp = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
const summary = s => { console.log(s); if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, s + '\n'); };

const all = JSON.parse(gh('api', `repos/${REPO}/releases?per_page=100`)).filter(r => !r.draft);
const stable = all.filter(r => !r.prerelease).sort((a, b) => cmp(b.tag_name, a.tag_name))[0];
const betas = all.filter(r => r.prerelease && (!stable || cmp(r.tag_name, stable.tag_name) > 0)).sort((a, b) => cmp(a.tag_name, b.tag_name));
if (!betas.length) { summary('Keine Beta-Version gefunden, die neuer ist als ' + (stable ? stable.tag_name : '–') + '.'); process.exit(1); }
const target = WANT ? betas.find(r => r.tag_name === 'v' + WANT) : betas[betas.length - 1];
if (!target) { summary(`Beta v${WANT} nicht gefunden. Verfügbar: ${betas.map(r => r.tag_name).join(', ')}`); process.exit(1); }

// Zweisprachig: „Neu in dieser Version“ (Deutsch) und „New in this version“ (Englisch) getrennt einsammeln
const sec = (body, title) => { const m = new RegExp('## ' + title + '\\s*\\n([\\s\\S]*?)(?=\\n## |\\s*$)').exec(body || ''); return m ? m[1].trim() : ''; };
const incl = betas.filter(r => cmp(r.tag_name, target.tag_name) <= 0).reverse();
const de = incl.map(r => sec(r.body, 'Neu in dieser Version')).filter(Boolean);
const en = incl.map(r => sec(r.body, 'New in this version')).filter(Boolean);
const inst = /\n## Installation[\s\S]*$/.exec(target.body || '');
const body = '## Neu in dieser Version\n\n' + de.join('\n') + '\n' + (en.length ? '\n## New in this version\n\n' + en.join('\n') + '\n' : '') + (inst ? inst[0] : '');
fs.writeFileSync('notes.md', body);

const v = target.tag_name.replace(/^v/, '');
gh('release', 'edit', target.tag_name, '--repo', REPO, '--prerelease=false', '--latest', '--title', `7evenMIX Mobile ${v}`, '--notes-file', 'notes.md');
summary(`### 7evenMIX Mobile ${v} ist jetzt für alle freigegeben\n\nEnthält die Betas: ${incl.map(r => r.tag_name).reverse().join(', ')}\n\n` + body);
