# Virtual

Virtual is a polyphonic WebCLAP wavetable synthesizer for openDAW. This preview runs the open-source synthesis engine in WebAssembly with a new HTML editor. It needs a browser with WebAssembly SIMD, exception handling and service workers. It runs locally without accounts or cloud assets.

## Play it in Studio

1. Choose **Add instrument → WebCLAP → Load Plugin → Import WebCLAP...** and select `dist/Virtual.wclap.tar.gz` as downloaded.
2. Click **Open UI**. Play the keyboard or add notes to the track. Choose **☰ → Open External Preset** for local `.vital` files. Click the download icon to export the current patch.
3. Drag a knob up or right to increase it. Hold Command or Ctrl for fine control. Shift drags pitch in octaves. Hover to see the value. Double-click or Alt-click to type a value in the displayed units. Enter applies it and Escape cancels. Shift-double-click resets to the default. Use **☰ → Refresh from host** to read back automation.
4. Save the Studio project. **Save Bundle File to Disk...** includes the instrument for transfer to a different browser. Use **Open Bundle** on the receiving Studio dashboard.

For the original **Night Glass** example, import the generated preset, then choose **Import MIDI File...** from the track menu and load the matching MIDI file at 120 BPM. Raise Macro 1 to brighten the pluck.

## Editor

- **Voice** has three oscillators, a sampler and two filters. Click the waveform name to search 42 original wavetables or the sample name for 36 generated sounds. The new Noise, Weather, Air, Engines and Voices sounds are synthesized four-second loops. Turn on Loop for sustained textures and leave key tracking off for natural playback speed. Choose **Add files** or **Add folder** in either picker to browse your local `.vitaltable` or mono/stereo PCM or float32 `.wav` files. Folder lists last for this session. Selected assets are embedded in saved patches. Only share patches when you can redistribute the content. Click a star to save a favorite locally. Click successive rows to audition them while holding a MIDI key. Each selection retriggers held notes. Double-click a row or press Escape to close the picker. Drag up on a waveform to scan frames. Click the view label to cycle through 2D, 3D and spectral views. Click the pencil to edit that oscillator’s wavetable.
- **Wavetable editor** applies edits when you release the pointer. Draw the wave or paint the first 128 harmonic amplitudes and phases. Shift bypasses snapping. Click a diamond to edit a source frame, double-click an empty position to copy the nearest keyframe, drag to move it or right-click to delete. Drag the ruler to hear and see the combined result. Use the arrows to undo and redo while the editor is open.
- Add generated sources and stack modifiers. Imported line and audio sources retain their original data and show a rendered preview. Name the table at the top and use the menu to save to the User library, import or export a .vitaltable, or export the rendered frames as mono 16-bit WAV. Synthesize Preset to Table records 32 cycles at A0 from an isolated instance. Transposition, effects and pitch modulation can produce discontinuities between cycles.
- **Effects** lists all nine processors. Click a tile to enable or bypass it. Drag tiles to change the processing order. Scroll through enabled effects on the right. Drag EQ points to set cutoff and gain or drag a filter plot to adjust cutoff and resonance together.
- **Reverb** has separate input cuts and Low and High feedback shelves. Select a tab or drag its point horizontally for cutoff and vertically for gain. The two shelves keep independent settings. Time is in seconds and Delay is in milliseconds.
- **Chorus** shows the running delay taps. **Flanger** and **Phaser** plot separate left and right responses. Drag the graph to change Center and Feedback. Offset separates the channels and the slider above Phaser adjusts Blend. The graphs use the engine’s delay frequencies and cutoff values while the host processes audio, including between notes.
- Drag a modulation source onto a filter graph to target cutoff (X for Formant). While playing, split LFO phases show two cursors and different channel responses draw separate curves. Dragging **Stereo** creates a bipolar offset. Editing the Matrix routing retriggers held keys.
- **RAND** displays the active random modulation while a note plays. Stereo shows the left channel in teal and the right in blue. The newest values enter on the left. Each of the four tabs keeps its own recent history.
- On a modulated knob the white pointer stays at your setting. When channels differ, separate arcs show the left channel in green and the right in blue. The same colors mark stereo wavetable positions and slider values.
- **Matrix** holds 64 routes. Drag a source tile to highlight available controls and drop it on a destination or choose a source and destination in the empty row. Click a row number to bypass the route or choose the dash to clear it. Drag the amount, curve or small depth marker on the source. Select a row to edit its remap below.
- **Ramp Up** and **Ramp Down** independently limit the speed of the input to that row’s curve. Drag the times or press Enter to type seconds for a full 0–1 change. A half-range step takes half as long. Shift-double-click either direction to turn it off. For sample-and-glide, route a sample-and-hold random source to pitch and start with 0.1 s in both directions. Virtual interprets the preset values as log₂ seconds with −10 off and a maximum of 32 seconds. This timing model has not been verified against Vital 1.6.4.
- Right-click a small ring on an LFO, envelope, macro or other source to edit that assignment. The ring uses the destination color, including purple for oscillators, amber for filters and each effect’s own color. Drag for depth or use **Enter Value** (−1 to +1). Middle-click to bypass or restore. The menu also switches polarity and stereo mode, and **Remove** frees the Matrix row.
- **Learn MIDI Assignment** listens for the next MIDI controller (CC 0–119) and maps it to that ring’s depth. Press Escape to cancel or choose **Clear MIDI Assignment** to unlink. This requires a host and browser that allow Web MIDI in the editor. Mappings last while the editor stays open and the route stays in its slot. The preset saves modulation settings separately from controller bindings.
- Drag the envelope nodes or their curve handles. Scroll the envelope to zoom. Double-click an LFO or remap line to add a point, an interior point to remove it, or a curve handle to straighten the segment. Hold Alt to move points without snapping. Scroll the source tabs for more envelopes, LFOs and random generators.
- **Advanced** controls oscillator tracking, interpolation, unison stacks, detune and spread, voice priority and override, tuning, MPE and 1× through 8× oversampling. The magnifier next to Analysis opens the searchable list of 903 parameters. Load a Scala `.scl` scale relative to MIDI 60. This scale is stored in the Virtual-specific `virtual_tuning` field. Display units are a session preference.
- **Advanced → Display → Theme → Load theme…** imports a local `.vitaltheme` file (up to 2 MiB). Choose an imported name, Default or Midnight to switch. Reimporting a filename updates its saved palette. Remove current theme clears only the local copy. The browser saves palettes and the selection for this site when storage is available. Projects and exported presets stay independent of the theme.
- Virtual maps global and section colors, graph strokes and fills, and selected measurements onto its own controls. It scales bright HDR colors for standard displays. Custom shaders, arbitrary layout changes and the older `.vitalskin` format are unsupported.
- Click the pitch dots to snap transpose to selected semitones. Global Snap includes the played note. Choose a model and style in either filter menu. The response plot follows the selected filter. Drag it to change cutoff and resonance or the formant position.
- **Key Trk** follows the played pitch relative to middle C (MIDI 60). Enable the filter and route a sounding oscillator through it. With the cutoff at 60, playing MIDI 72 gives a cutoff of 72 at +100%, 60 at zero and 48 at −100%. The graph and slider follow the playing voice while the saved cutoff stays fixed.
- On either filter, **Formant → AOIE** or **AIUO** shows **Peak**, **Mix** and **Spread**. Positive Spread pulls the four vowel peaks toward MIDI 80. Negative Spread moves them apart. The graph approximates their combined response.
- For independent **Stereo spread**, click **▾** beside **Key Trk** or **Spread**. At +100% the left cutoff rises an octave and the right falls an octave. Negative values reverse the channels. Formant mode shifts all four peaks together on each side. This uses one Stereo route in the Matrix per destination, created on the first nonzero setting. **Center** zeros its depth. Clear the route in the Matrix to free the row.

## Preset browser

Click the preset name at the top of the editor. Select a row to load a sound, then play the keyboard along the bottom. Click **×** or press Escape to return to the synth. The layout and navigation follow the [open-source desktop browser](https://github.com/mtytel/vital/blob/636ca0ef517a4db087a6a08a6a8a5e704e21f836/src/interface/editor_sections/preset_browser.cpp).

- Search by name, author or style. Combine words to narrow the results. Try `pluck` to find Rain Dial and Kiln. Selecting multiple style buttons includes any of those styles. Escape clears an active search first.
- Click a column heading to sort. The arrows cycle through the filtered results. Click a star to add a favorite without loading it. Favorites are stored in this browser when site storage is available.
- Choose **Open folder…** for a local bank, or use the menu to import individual files. Virtual reads compatible `.vital` files up to 16 MiB each locally. Reopen the folder each time you reopen the editor. The project saves the loaded patch, including its embedded assets. Check permissions before sharing a project with imported sounds.
- Use the curved arrows to undo or redo preset changes. The editor keeps up to 12 changes until it closes. Click the download icon to keep a separate copy of your edits. Meters follow audio from the host and preview keyboard. The engine targets 30 display frames per second during playback and 60 in Advanced. Analysis overlays both channels on a note-synchronized waveform and a logarithmic FFT spectrum. Modulation updates displayed controls without changing the base value.

### Online presets

Opening the browser requests a small public index from CloudFront. Virtual does not send presets or project data. The list includes remote sounds in search, favorites and bank folders. A purple cloud means online, an amber cloud means partly downloaded and a check means downloaded. Select a bank and cancel its download prompt to browse individual sounds. Confirm a preset download to play it immediately, or confirm the bank to store all of its presets. Completed sounds survive a cancelled transfer.

Right-click a downloaded sound or bank and confirm **Delete download**. This removes local copies only. Downloads and the last catalog are stored in IndexedDB for this browser and site. Clearing site data removes them. Projects keep their active patch independently. Bank export includes downloaded sounds only. Cloud banks contain presets and their embedded assets, not separate samples, wavetables or LFO files from the original archives.

Each immutable bank is a concatenation of independent gzip members. One preset uses an HTTP range request. A bank uses a single streaming request. Virtual checks the expanded length and SHA-256 of each member before storing it. The catalog is hosted separately from the plugin and its source license.

## Banks

Choose **☰ → Import Bank** and select a Vital `.vitalbank` or compatible ZIP. Open the new folder in Browse Presets, click an oscillator or sample name to browse its sounds, or use the LFO shape selector. Importing a bank leaves the current sound playing until you choose a preset.

- **Save Preset** saves the edited sound to the browser’s User folder. **Export Preset** downloads a single `.vital` file.
- **Export Bank** downloads a `.vitalbank`. Choose a folder, the filtered preset list, local assets or the current sound with edits. Select files in the Presets, Wavetables, LFOs and Samples tabs. Search and **Select all shown** act on the current tab. Virtual Starter initially selects just the twelve presets. Imported banks initially select every retained file.
- Imported banks and saved sounds use site storage in this browser. Virtual warns if a bank will only last for the session. A project stores the active patch. Export a bank separately for backup or transfer. To remove an imported bank, select it under **Export Bank** and confirm **Remove Bank**. Only share sounds you have permission to distribute.
- Banks use ZIP32 with stored or deflated files under `Bank Name/Presets`, `Wavetables`, `LFOs` and `Samples`. The limits are 4,096 entries and 256 MiB each for the archive and its expanded contents. Virtual supports compatible `.vital` files up to 16 MiB, `.vitaltable` files up to 4 MiB, `.vitallfo` curves and WAV samples up to 8 MiB. Unsupported files are skipped. Keep the original archive.

## Virtual Starter

**Tone** opens the filter, **Shape** moves through the main wavetable, **Space** adds reverb and **Tail** extends the release.

| Sound | First in pair | Second in pair | Preview starts |
| --- | --- | --- | --- |
| Keys | Velvet Tines | Copper Pipes | 0:00 |
| Pluck | Rain Dial | Kiln | 0:08 |
| Bass | Low Orbit | Rail Switch | 0:16 |
| Lead | Pilot Light | Daybreak | 0:24 |
| Pad | Vowel Bloom | Polar Veil | 0:32 |
| Sequence | Side Street | Star Relay | 0:40 |

Each sound gets four seconds in `dist/Virtual-Starter.wav`. Hold a chord to hear the two rhythmic patches. The standalone files in `dist/Virtual-Starter.zip` load through **☰ → Open External Preset** after extraction. All twelve sounds are generated by `presets.py` without reading any local preset libraries.

## Build

Use GNU Make, Python 3 and an activated Emscripten 3.1.51 SDK with `em++` on PATH. All engine sources and CLAP headers are vendored. The plugin build requires neither the desktop app nor openDAW.

```sh
source /path/to/emsdk/emsdk_env.sh
make -j3
```

The outputs are `dist/Virtual.wclap.tar.gz`, `dist/Virtual-Starter.zip` and the corresponding `dist/Virtual-source.tar.gz`. The archives use fixed timestamps. Extract the source archive, enter `Virtual` and run the same build to reproduce the module.

## Test

Use Node 24 and a separate openDAW checkout with its npm dependencies installed. The default checkout path is the parent directory. The bridge tests bundle openDAW's own WebCLAP bridge with esbuild. The Studio test also requires an existing production build in `packages/app/studio/dist`, Google Chrome and Playwright (tested with 1.65.0).

```sh
export OPENDAW=/path/to/openDAW
make test
# Optional macOS comparison against a locally installed CLAP
make compare
# Optional browser checks after make test
npm install --no-save --package-lock=false playwright@1.65.0
node tests/browser.cjs
node tests/browser.cjs gestures
node tests/browser.cjs design
node tests/browser.cjs filters
node tests/browser.cjs assignments
node tests/browser.cjs banks
node tests/browser.cjs effects
node tests/browser.cjs random
node tests/browser.cjs panels
node tests/browser.cjs studio
node tests/browser.cjs bundle
# Optional tests using the live CDN
node tests/browser.cjs catalog
node tests/browser.cjs studio-catalog
```

- After `make test`, run `node tests/audit.mjs /path/to/presets > report.json` to compare local .vital files with the compiled parameter list. The report includes local paths. Range flags can include inactive settings and rounding differences. Passing this check does not establish audio equivalence. Virtual upgrades 1.0.x stack styles 4–10 to the 1.1 numbering on export. LFO Point Cycle (mode 6) currently clamps to Loop Hold.
- `make test` exercises note events, short buffers, automated pitch and modulation, preset rejection, all ten wavetable component types and state reload at 44.1, 48 and 96 kHz. It renders the starter bank, checks preset recall and generates `dist/Night Glass.vital`, `.mid` and a ten-second, peak-normalized stereo `.wav` with a short fade.
- `make compare` compares all twelve starter presets plus twelve generated test patches with the installed macOS reference (tested with 1.5.5). Each plays A4 for 640 ms followed by 360 ms of release at 48 kHz. Both channels must reach correlation above 0.999 and residual RMS below 0.001. The tests use fixed phases and cover harmonics, analog and formant filters, key tracking, envelopes, distortion, chorus, flanger, delay and layered oscillators. These measurements apply only to those fixtures. The installed binary and factory content stay outside the build.
- Browser tests use a loopback server and a fresh muted Chrome profile. Except for the live tests, they replace online catalogs with empty lists and exercise the file input fallback. The Studio test measures the audio signal, imports the MIDI part, saves and reopens a local project, checks the exported preset byte for byte and writes `build/Virtual.odb`. The bundle test reopens it in another fresh profile, checks the patch and audio, and reports aggregate browser renderer CPU usage during idle and playback.

## Compatibility and limits

- The adapter supports stereo output, CLAP notes, tempo, host parameters, global modulation and state. MPE mode handles CLAP note expression for pressure, brightness and pitch when the host supplies separate channels. Raw MIDI and independent note IDs are unsupported. Hardware MPE is unverified. Host tempo takes precedence. Oversampling changes are manual. Some desktop-only controls have no effect here.
- Presets use 1.x JSON (also accepts 0.8.6) targeting the open-source 1.0.7 format. The loader handles embedded PCM, oscillator tables, LFO curves and modulation routes. It limits the document to 16 MiB, sampler PCM to 16–2,500,000 frames, wavetable audio sources to 4–1,200,000 frames within that size limit, and tables to 16 groups of 16 components each. Mode 13 uses the custom spectral filter curve and phase routes. Makeup gain is approximate. Random phase and random LFO sequences can differ from Vital 1.5.5. Data Compress (12), Spectral Flanger (14), Spectral Phaser (15) and Spectral Contrast (16) are supported. Flanger and Phaser use the custom curve and phase. Modes above 16 are retained but inactive. The editor flags them on load. Choosing another spectral mode replaces the retained value. The local table picker converts older standalone tables. Embedded tables before 0.7.7 and unsupported routes are rejected. Unknown fields may survive a round trip without affecting the sound. Keep the originals.
- Idle wavetable previews interpolate downsampled frames. During playback the editor displays a sampled cycle after spectral processing, before distortion and unison mixing. Filter and effect plots are visual approximations. The editor does not reproduce every desktop gesture, meter, wavetable editor or context menu.
- Each instance starts with 128 MiB of WebAssembly memory that can grow to 768 MiB. Preset and routing changes build a replacement graph. These operations and oversampling changes can interrupt playback. Stop the transport before changing them.

## Source and license

`src/plugin.cpp` provides the CLAP entry point, event handling, state and webview. `src/patch.cpp` maps presets and parameters to the engine. `src/common.cpp` and the compatibility headers select the headless engine code. The editor lives in `gui/`.

Virtual is licensed under the GNU GPL version 3. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for provenance, pinned revisions and third-party notices. Include the matching source archive with any shared binary or project that embeds it. No factory presets or installed binaries are included.
