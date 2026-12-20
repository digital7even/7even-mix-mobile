# 7evenMIX Mobile

Android-Version von [7evenMIX](https://github.com/digital7even/7even-mix): komplette DJ-Mixe beatgenau auf dem Handy bauen und rendern.

> In Arbeit. Noch keine fertige App.

## Aufbau

- **Kern (`core/`)**: kommt unverändert aus dem Desktop-Projekt (`src/core`). Hier wird der Kern nie bearbeitet, nur übernommen.
  - `util.js`, `model.js`: Hilfsfunktionen, Übergänge, Presets
  - `layout.js`: Beatgrid, Zeitlinie, Tempo-Spur, Kurven, Vocal-Drop-Geometrie
  - `order.js`, `podcast.js`: Reihenfolge, Podcast-Ablauf
  - `tags.js`, `library.js`, `store.js`: Tags lesen, Analyse übernehmen, Datenbank
  - `dsp.js`, `engine.js`: Klang-Rechnungen, Audio-Kette und Rendern
  - `analysis.js` (+ `vendor/`): Analyse- und Zeitverzerrungs-Worker, `worklet.js`: Audio-Thread
- **Oberfläche (`src/`)**: eigene Touch-Bedienung für Android, im Hochformat und Querformat.
- **Android-Hülle**: Capacitor, die App läuft im WebView von Android.

## Kern übernehmen

`core.lock` hält fest, aus welchem Stand des Desktop-Projekts der Kern stammt. Neuen Stand übernehmen:

```
node scripts/update-core.js <Pfad zum 7even-mix-Ordner>
```

Das kopiert `src/core` nach `core/` und schreibt den Commit in `core.lock`.

## Bauen

Die APK baut GitHub Actions bei jedem Push auf `main` („Android bauen“) und veröffentlicht sie als Test-Release.
Dabei wird das Android-Projekt jedes Mal frisch mit Capacitor erzeugt und angepasst (`scripts/android-prepare.js`: Icons, Startbild, Version).

Lokal nur die Web-Oberfläche: `node scripts/build-web.js` → `dist/index.html`.
