# Virtual

Virtual is a polyphonic WebCLAP wavetable synthesizer for openDAW. This preview runs the open-source synthesis engine in WebAssembly with a new HTML editor. It needs a browser with WebAssembly SIMD, exception handling and service workers. It runs locally without accounts or cloud assets.

## Play it in Studio

1. Choose **Add instrument → WebCLAP → Load Plugin → Import WebCLAP...** and select `dist/Virtual.wclap.tar.gz` as downloaded.
2. Click **Open UI**. Play the keyboard or add notes to the track. Use **Import** for a compatible `.vital` patch and **Export** to save a copy.
3. Drag a knob vertically. Hold Shift for finer control or double-click to reset it. **Matrix** assigns modulation sources and targets. **Advanced** searches all 772 parameters by name. Click **↻** to read back host automation.
4. Save the Studio project. **Save Bundle File to Disk...** includes the instrument for transfer to a different browser. Use **Open Bundle** on the receiving Studio dashboard.

For the original **Night Glass** example, import the generated preset, then choose **Import MIDI File...** from the track menu and load the matching MIDI file at 120 BPM. Raise Macro 1 to brighten the pluck.

## Build

Use GNU Make, Python 3 and an activated Emscripten 3.1.51 SDK with `em++` on PATH. All engine sources and CLAP headers are vendored. The plugin build requires neither the desktop app nor openDAW.

```sh
source /path/to/emsdk/emsdk_env.sh
make -j3
```

The output is `dist/Virtual.wclap.tar.gz` plus the corresponding `dist/Virtual-source.tar.gz`. The archives use fixed timestamps. Extract the source archive, enter `Virtual` and run the same build to reproduce the module.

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
node tests/browser.cjs studio
node tests/browser.cjs bundle
```

- `make test` exercises note events, short buffers, automated pitch and modulation, preset rejection, all ten wavetable component types and state reload at 44.1, 48 and 96 kHz. It generates `dist/Night Glass.vital`, `.mid` and a ten-second, peak-normalized stereo `.wav` with a short fade.
- `make compare` compares eight generated patches with the installed macOS reference (tested with 1.5.5). Each plays A4 for 640 ms followed by 360 ms of release at 48 kHz. Both channels must reach correlation above 0.999 and residual RMS below 0.001. The tests use fixed phases and cover harmonics, a filter, envelopes, distortion, delay and layered oscillators. These measurements apply only to those fixtures. The installed binary and factory content stay outside the build.
- Browser tests use a loopback server and a fresh muted Chrome profile. They replace online catalogs with empty lists and exercise the file input fallback. The Studio test measures the audio signal, imports the MIDI part, saves and reopens a local project, checks the exported preset byte for byte and writes `build/Virtual.odb`. The bundle test reopens it in another fresh profile, checks the patch and audio, and reports aggregate browser renderer CPU usage during idle and playback.

## Compatibility and limits

- The adapter supports stereo output, CLAP notes, tempo, host parameters, global modulation and state. Raw MIDI, MPE, independent note IDs and per-note expression are unfinished. Host tempo takes precedence. Oversampling changes are manual. Some desktop-only controls have no effect here.
- Presets are 1.x JSON targeting the open-source 1.0.7 format. The loader handles embedded PCM, oscillator tables, LFO curves and modulation routes. It limits the document to 4 MiB, samples to 16–441,000 frames, and tables to 16 groups of 16 components each. Legacy tables before 0.7.7 and unsupported routes are rejected. Unknown fields may survive a round trip without affecting the sound. Keep the originals.
- The web editor has simplified plots and shape selectors. The oscillator plot shows the first frame. Full graphical wavetable and curve editing, the desktop preset browser and exact visual and sonic parity remain open.
- Each instance starts with 128 MiB of WebAssembly memory that can grow to 512 MiB. Preset and routing changes build a replacement graph. These operations and oversampling changes can interrupt playback. Stop the transport before changing them.

## Source and license

`src/plugin.cpp` provides the CLAP entry point, event handling, state and webview. `src/patch.cpp` maps presets and parameters to the engine. `src/common.cpp` and the compatibility headers select the headless engine code. The editor lives in `gui/`.

Virtual is licensed under the GNU GPL version 3. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for provenance, pinned revisions and third-party notices. Include the matching source archive with any shared binary or project that embeds it. No factory presets or installed binaries are included.
