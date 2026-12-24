# Virtual 0.3.22 preview

Virtual is a modified, independent GPLv3 WebCLAP instrument. No affiliation or endorsement is implied. The license and third-party notices accompany the module. Distribute the corresponding source archive with the module.

* Synthesis, parameters, wavetables, KISS FFT and JSON come from [mtytel/vital at 636ca0e](https://github.com/mtytel/vital/tree/636ca0ef517a4db087a6a08a6a8a5e704e21f836). Copyright 2013–2019 Matt Tytel. The Virtual changes dated 19 December 2026 add spectral filter parameters and processing, oscillator preview capture, fractional frame selection and sample-rate propagation to idle processors. On 21 December 2026 Virtual added Data Compress, Spectral Flanger, Spectral Phaser and Spectral Contrast processing and labels. Modified files carry a dated comment. See the upstream README and license there for the original notices and distribution restrictions.
* KISS FFT is copyright 2003–2010 Mark Borgerding, BSD-3-Clause. JSON for Modern C++ 3.1.2 is copyright 2013–2018 Niels Lohmann, MIT.
* [CLAP headers at a47f6ba](https://github.com/free-audio/clap/tree/a47f6badb49d948fd009998f28309cdab78979c9) are provided under the MIT license in `vendor/clap/LICENSE`.
* The new platform adapter, preset mapping, host integration, editor, tests and build scripts were added on 18 December 2026. See `LICENSE` for the GNU GPL version 3. The build omits the desktop application, accounts, web services and factory library.

* Virtual 0.3.22 imports Vital palette themes locally in Advanced → Display.
* Virtual 0.3.21 aligns the stereo Analysis waveform to the played note and corrects spectrum clipping, decay and grid spacing.
* Virtual 0.3.20 groups Matrix destinations in a two-column picker and adds a stereo headphones icon.
* Virtual 0.3.19 adds 18 loopable SMP sounds and stereo WAV bank export.
* Virtual 0.3.18 keeps keyboard focus on the selected preset and removes clipped row outlines.
* Virtual 0.3.17 speeds up preset switching, graph traversal, spectral interpolation and bank browsing.
* Virtual 0.3.16 avoids redundant openDAW autosaves on keyboard previews.
* Virtual 0.3.15 adds on-demand bank and individual preset downloads. Catalog content is separate from this distribution.
* Virtual 0.3.14 captures both oscillator channels for stereo wavetable previews and updates modulation feedback in the editor.
* Virtual 0.3.13 adds stack styles and legacy stack migration, corrects positive pulse saturation in the oscillator, updates random LFO endpoints on stereo switches and adds stereo phase and filter displays.
* Virtual 0.3.11 adds per-route slew controls to the engine parameter list and modulation connection processor.

## Virtual Starter

The twelve Virtual Starter presets and their generator are part of Virtual under GNU GPL version 3. The oscillator tables are generated from harmonic coefficients in `presets.py`. The inactive sample slot contains zeroes. No third-party preset files, recorded samples or factory wavetables are included. Copy `presets.py` to an empty folder and run `python3 presets.py` there to regenerate the standalone patches.

The browser, controls and effect ordering follow the corresponding open-source desktop editor and synthesis code at the pinned revision above. The wavetable and sample selectors generate their own sounds locally using `gui/tones.js`.
