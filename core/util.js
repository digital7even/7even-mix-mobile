// 7evenMIX – gemeinsamer Kern: kleine Hilfsfunktionen.
// Kern-Dateien enthalten nur Logik ohne Bildschirm (kein DOM, kein Zustand der Oberfläche),
// damit Desktop und Mobil dieselbe Rechnung verwenden. Der Build fügt sie vor dem Oberflächen-Code ein.
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const clone = o => JSON.parse(JSON.stringify(o));
