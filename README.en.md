<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/icon-white.png">
    <img src="docs/icon-dark.png" alt="" width="96">
  </picture>
</p>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/wordmark-dark.png">
    <img src="docs/wordmark-light.png" alt="7evenMIX" width="360">
  </picture>
</p>

<p align="center"><b>Build complete, beat-accurate DJ mixes on your phone and render them as MP3 or WAV.</b><br>
For Android · runs entirely on your phone · no account, no subscription</p>

<p align="center"><a href="../../releases/latest"><b>Download the latest version</b></a> · <a href="https://7evenmix.digital7even.de/#mobile"><b>Website</b></a> · <a href="https://github.com/digital7even/7even-mix"><b>7evenMIX for Windows and Linux</b></a> · <a href="README.md">🇩🇪 Deutsche Version</a> · <b>English</b></p>

![7evenMIX Mobile: tracks, beatgrid, order and mix](docs/screens/en/hero.png)

---

## What is it?

7evenMIX Mobile is the Android version of [7evenMIX](https://github.com/digital7even/7even-mix). It lets you build a complete mix right on your phone, with no controller and no computer. Add music from your phone, the app detects tempo, beatgrid and key, and lines up the transitions automatically, bar by bar. Then you shape each transition with your finger: swap the bass, bring in the highs, open the filter, echo out. Finally, the app renders the whole mix into a single file.

It uses the same audio core as the desktop version, so a mix sounds exactly the same on your phone as on your computer.

**At a glance**

- Automatic analysis: BPM, beatgrid, downbeat, key, loudness and energy
- Guided workflow in four steps: Tracks → Beatgrid → Order → Mix
- Playlists, each with its own mix
- Landscape mix editor with two decks and curves drawn right on the waveform
- Tempo changes, keylock, flex grid, echo out, vocal drops
- Presets, automix, copy & paste, undo
- Export as MP3 (up to 320 kbps) or WAV, straight into a folder of your choice
- Tracklist with timestamps for YouTube, SoundCloud, Mixcloud and cue sheets
- In-app update notice, diagnostics and error report
- Built for touch, full screen, in portrait and landscape

> The app is available in English and German. You pick the language on first start, and can change it later under **Settings → Display**.

---

## Installation

<img src="docs/qr-apk.png" alt="QR code for downloading" width="140" align="right">

The quickest way: scan the QR code with your phone, the download of the latest version starts right away. Or like this:

1. Download **`7evenMIX-Mobile-<version>.apk`** from [Releases](../../releases/latest) onto your phone.
2. Open the file. The first time, Android asks whether your browser or file manager may install apps. Allow it once.
3. Tap **Install**. 7evenMIX then appears among your apps.

Requires Android 6 or newer.

<br clear="right">

### Updates

7evenMIX checks for new versions by itself. When one is available, a notice with the release notes appears at the bottom. **Download update now** fetches it and opens the Android installer. On the first update, Android asks once whether 7evenMIX may install apps. Your library, mixes and presets are kept with every update.

You can also check yourself: **Start → Settings → Check for updates**.

---

## How it works

### 1. Tracks

<img src="docs/screens/en/tracks.png" alt="Tracks" width="260" align="right">

Tap **+ Tracks** and pick music from your phone. While adding, choose a playlist or create a new one. Each track is analysed in the background: tempo, beatgrid, key and loudness.

- Switch between playlists at the top, or show all tracks.
- Search by title, artist, key or BPM, and sort the list.
- Long-press a track to select several and copy them into another playlist.
- Under **Track info** you can rate a track, add a comment or adjust its gain.

<br clear="right">

### 2. Beatgrid

<img src="docs/screens/en/grid.png" alt="Beatgrid" width="260" align="right">

Check that the grid sits on the beat. The red lines mark the bars.

- **Swipe** to move the view, **two fingers** to zoom.
- **Hold a line for 1.5 seconds** and drag to shift the grid.
- Fine-tune the tempo, halve or double it.
- **Options** offers the flex grid for tracks with a drifting tempo, with flex in, flex out and single markers.
- Tap the title or cover for the track list; swipe across the title to jump to the next track.
- When it fits, tap **Grid is correct**.

<br clear="right">

### 3. Order

<img src="docs/screens/en/order.png" alt="Order" width="260" align="right">

All tracks of the playlist go into the mix automatically. The overview shows the tempo curve, key clashes and tracks whose beatgrid hasn't been checked yet.

- **Automatic** orders by tempo, key and energy.
- **By tempo** or **By key** sorts the list.
- Drag the handle on the left to move a track.

<br clear="right">

### 4. Mix

<img src="docs/screens/en/mix.png" alt="Mix" width="260" align="right">

Listen to the mix and to each transition on its own. For detailed work, turn your phone to landscape and the mix editor opens.

- Swipe between **Transitions** and **Tracks in the mix**.
- **＋** adds tracks or removes them from the mix.
- **Listen** plays the transition, **Edit** opens it in the editor.

<br clear="right">

---

## Mix editor

![Landscape mix editor](docs/screens/en/editor.png)

In landscape, both decks sit on top of each other. Each deck has its own curves for volume, bass, lows, mids, highs and filter.

- **Drag points** to shape a curve, **double-tap** to add or delete a point.
- **Long-press** opens menus for points, tracks and vocal drops. On track B this also moves its entry point.
- **Long-press the timeline** to set a range. It plays as a loop and can be rendered on its own.
- The side panel on the right shows transition, curves, tempo and effects. Drag its handle to open it; past 80 % of the width it opens fully.
- Presets, length in bars, start and entry, echo out, tail, tempo changes and keylock.
- Copy and paste points and whole transitions, your own presets, undo and redo.

### Vocal drops

![Vocal drop](docs/screens/en/vocal.png)

A vocal drop lays a short snippet from another track over the running mix, such as a vocal line over a break. Pick the snippet on the waveform on the left; set vocal filter, volume, ducking of track A, bass cut and echo on the right. Drops can be copied and saved as presets.

### Rendering and tracklist

![Rendering and tracklist](docs/screens/en/render.png)

Tap **Export** at the top. On the left you choose format, master level and range; on the right is the finished tracklist with timestamps for YouTube, SoundCloud, Mixcloud, cue sheets or plain text. The first time you render, you pick a folder; every export after that goes straight there. The screen stays on while rendering, and a progress bar shows the time remaining.

---

## SmartSync with your PC

With **SmartSync** you sync chosen playlists and their mix directly with 7evenMIX on your PC, without any cloud, whenever both are on the same Wi-Fi.

- **Pairing:** on the PC, Settings → SmartSync → *Pair phone*. On the phone, tap *SmartSync* on the start page and scan the QR code or enter the code.
- **Choice:** you pick the playlists, and the choice applies to both devices. New tracks come along, including the audio files (mix tracks only, all or no audio). Interrupted transfers continue, and the screen stays on while syncing.
- **Automatic or manual,** never during playback or rendering. If the same mix was changed on both sides, the app asks. Podcasts stay on the PC.
- If you take a playlist out of the selection, the app asks whether to keep it on the phone or remove it to free up space.

## Privacy

7evenMIX runs entirely on your phone. Your music is never uploaded anywhere (SmartSync only sends it directly over Wi-Fi to your own PC), there's no account and no ads. The app only contacts GitHub to check for updates.

## Problems?

**Start → Settings** has two tools:

- **Diagnostics** tests memory, CPU, audio, rendering and export in about a minute and shows where things get stuck.
- **Error report** collects device info and a log of recent events, without any audio files. You can copy or share it.

Please report bugs and ideas as an [issue](../../issues).

---

## For developers

- **Core (`core/`)**: taken unchanged from the desktop project (`src/core`) and never edited here. `core.lock` records which desktop commit it comes from; update it with `node scripts/update-core.js <path to 7even-mix>`.
- **Interface (`src/`)**: a touch interface of its own for Android, in portrait and landscape.
- **Android shell**: Capacitor; the app runs in Android's WebView. `scripts/android-prepare.js` adjusts the project at build time: icons, splash screen, full screen, version, signing and a small native module for folder access, keeping the screen on and updates.
- **Builds**: every push to `main` builds the APK with GitHub Actions ("Android bauen") and publishes it as a **beta** (pre-release), with release notes from `NOTES.md`. The **"Beta freigeben"** workflow turns a beta into a regular release; only then does the app announce the update to everyone.
- Web interface only, locally: `node scripts/build-web.js` → `dist/index.html`.
