// 7evenMIX – gemeinsamer Kern: Datenbank.
// IndexedDB „7evenmix“ mit den Bereichen folders, tracks, blobs (Audiodateien) und kv (Mixe, Presets, Einstellungen).
// Ohne IndexedDB (z. B. gesperrt) läuft alles im Arbeitsspeicher weiter. onChange() meldet Änderungen, die synchronisiert werden sollen.
function makeStore(onChange) {
  const MEM = { folders: new Map(), tracks: new Map(), blobs: new Map(), kv: new Map() };
  let idb = null;
  const tx = (st, mode, fn) => new Promise((res, rej) => { const t = idb.transaction(st, mode), q = fn(t.objectStore(st)); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); });
  return {
    MEM,
    open() {
      return new Promise(res => {
        try {
          const r = indexedDB.open('7evenmix', 1);
          r.onupgradeneeded = () => { const d = r.result; for (const s of ['folders', 'tracks', 'blobs', 'kv']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' }); };
          r.onsuccess = () => { idb = r.result; res(); }; r.onerror = () => res();
        } catch { res(); }
      });
    },
    close() { try { idb && idb.close(); } catch { } },
    async put(st, v, raw) { if (!raw && (st === 'tracks' || st === 'folders')) { v.mt = Date.now(); onChange(); } if (st === 'kv' && (v.id === 'presets' || v.id === 'mixes')) onChange(); MEM[st].set(v.id, v); if (idb) try { await tx(st, 'readwrite', s => s.put(v)); } catch (e) { console.warn(e); } },
    async del(st, id) { if (st === 'tracks' || st === 'folders') onChange(); MEM[st].delete(id); if (idb) try { await tx(st, 'readwrite', s => s.delete(id)); } catch { } },
    async get(st, id) { if (MEM[st].has(id)) return MEM[st].get(id); if (idb) try { return await tx(st, 'readonly', s => s.get(id)); } catch { } },
    async all(st) { if (idb) try { return await tx(st, 'readonly', s => s.getAll()); } catch { } return [...MEM[st].values()]; }
  };
}
