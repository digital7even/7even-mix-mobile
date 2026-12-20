# 7evenMIX Mobile

Android-Version von [7evenMIX](https://github.com/digital7even/7even-mix): komplette DJ-Mixe beatgenau auf dem Handy bauen und rendern.

> In Arbeit. Noch keine fertige App.

## Aufbau

- **Kern (`core/`)**: Analyse, Beatgrid, Übergänge, Kurven und Rendern kommen unverändert aus dem Desktop-Projekt (`src/core`). Hier wird der Kern nie bearbeitet, nur übernommen.
- **Oberfläche (`src/`)**: eigene Touch-Bedienung für Android, im Hochformat und Querformat.
- **Android-Hülle**: Capacitor, die App läuft im WebView von Android.

## Kern übernehmen

`core.lock` hält fest, aus welchem Stand des Desktop-Projekts der Kern stammt. Neuen Stand übernehmen:

```
node scripts/update-core.js <Pfad zum 7even-mix-Ordner>
```

Das kopiert `src/core` nach `core/` und schreibt den Commit in `core.lock`.
