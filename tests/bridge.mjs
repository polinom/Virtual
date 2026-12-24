import { strict as assert } from "node:assert"
import { readFileSync, writeFileSync } from "node:fs"
import { load } from "./host.mjs"

const files = ["module.wasm", "index.html"].map((path) => ({
  path,
  bytes: readFileSync("build/Virtual.wclap/" + path),
}))
const wasm = new WebAssembly.Module(files[0].bytes)
assert(WebAssembly.Module.imports(wasm).every((e) => e.module === "wasi_snapshot_preview1"))
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length)
const frequency = (audio, sr) =>
  (audio.filter((v, i) => v >= 0 && audio[i - 1] < 0).length * sr) / audio.length
const data = (bytes) => JSON.parse(new TextDecoder().decode(bytes))
const h = await load(files)
assert(h.plugins[0].features.includes("instrument"))
assert.deepEqual(h.statuses.at(-1).inputs, [])
assert.equal(h.params.length, 903)
assert.equal(new Set(h.params.map((p) => p.id)).size, h.params.length)
assert(h.params.every((p) => p.value >= p.min && p.value <= p.max))
assert.equal(h.open().uri, "/index.html")
assert.deepEqual(h.resize(900, 600), { width: 900, height: 600 })
h.send({ read: true })
const controls = Object.fromEntries(h.messages.at(-1).params.map(([key, id]) => [key, id]))
assert.equal(rms(h.render(4096)), 0)
h.note(69, 0.85)
const time = performance.now()
const audio = h.render(96000)
const ms = performance.now() - time
assert(rms(audio) > 0.05)
assert(Math.abs(frequency(audio, 48000) - 440) < 2)
console.log("A4", { rms: rms(audio), hz: frequency(audio, 48000), msForTwoSeconds: ms })
h.send({ scope: true })
h.process()
h.send({ scope: true })
assert.deepEqual(h.messages.at(-1).trace, Array.from(h.left))
h.set(controls.osc_1_transpose, 12)
h.render(2048)
const up = h.render(24000)
function tone(a, hz) {
  let x = 0,
    y = 0
  for (let i = 0; i < a.length; i++) {
    const phase = (2 * Math.PI * hz * i) / 48000
    x += a[i] * Math.cos(phase)
    y += a[i] * Math.sin(phase)
  }
  return (Math.hypot(x, y) * 2) / a.length
}
console.log("Octave shift, 440 and 880 Hz amplitudes", tone(up, 440), tone(up, 880))
assert(tone(up, 880) > 0.09 && tone(up, 440) < 0.001)
h.set(controls.osc_1_level, 0.6, -0.6)
assert(rms(h.render(12000).slice(-2048)) < 1e-5)
h.save()
assert(Math.abs(data(h.state).settings.osc_1_level - 0.6) < 1e-5)
h.set(controls.osc_1_level, 0.6)
assert(rms(h.render(12000)) > 0.04)
h.note(69)
assert(rms(h.render(48000).slice(-2048)) < 1e-5)
for (const n of [1, 2, 3, 7, 19, 64, 127, 128]) {
  h.note(60, 0.6)
  h.process(n)
  h.note(60)
  h.process(n)
  assert(h.left.subarray(0, n).every(Number.isFinite))
}
h.reset()
h.send({ id: controls.osc_1_transpose, value: -12 })
h.save()
assert(h.changes.some((c) => c.id === controls.osc_1_transpose && c.value === -12))
assert.equal(data(h.state).settings.osc_1_transpose, -12)

// Generate an original patch in memory. No installed content is needed.
const patch = data(h.state)
patch.preset_name = "Glass test"
const s = patch.settings
s.osc_1_random_phase = 0
s.osc_1_transpose = 0
s.osc_1_level = 0.5
s.macro_control_1 = 0.25
s.modulations[0] = { source: "macro_control_1", destination: "osc_1_level" }
s.modulation_1_amount = 0.5
const sine = Float32Array.from({ length: 2048 }, (_, i) => Math.sin((2 * Math.PI * i) / 2048))
s.wavetables[0].name = "Test sine"
s.wavetables[0].groups[0].components[0].keyframes[0].wave_data = Buffer.from(sine.buffer).toString("base64")
s.sample = {
  name: "Silence",
  length: 1024,
  sample_rate: 44100,
  samples: Buffer.alloc(2048).toString("base64"),
}
h.changes.length = 0
h.send(patch)
h.save()
assert(h.changes.some((c) => c.id === controls.osc_1_transpose && c.value === 0))
assert(h.changes.some((c) => c.id === controls.osc_1_level && c.value === 0.5))
assert.equal(h.messages.at(-1).name, patch.preset_name, h.messages.at(-1).error)
h.note(69, 0.85)
const sineOut = h.render(48000)
console.log("Test patch", { rms: rms(sineOut), hz: frequency(sineOut, 48000) })
assert(Math.abs(frequency(sineOut, 48000) - 440) < 3)
const before = rms(sineOut.slice(-4096))
h.set(controls.macro_control_1, 0.85)
assert(rms(h.render(8000).slice(-4096)) > before * 1.4)
// Exercise the same live route edits used by the assignment menu.
function levelsAfterEdit(name, value) {
  h.send({ id: controls["modulation_1_" + name], value })
  h.render(8192)
  return [rms(h.left), rms(h.right)]
}
const [off] = levelsAfterEdit("bypass", 1)
const [on] = levelsAfterEdit("bypass", 0)
assert(on > off * 1.8)
const [bipolar] = levelsAfterEdit("bipolar", 1)
assert(bipolar > off && bipolar < on)
const [left, right] = levelsAfterEdit("stereo", 1)
assert(left > right * 2)
levelsAfterEdit("stereo", 0)
levelsAfterEdit("bipolar", 0)
h.set(controls.macro_control_1, 0.25)
h.process()
h.note(69)
h.save()
h.send({ export: true })
assert.deepEqual(h.messages.at(-1), data(h.state))
writeFileSync("build/test.vital", h.state)
const saved = Buffer.from(h.state).toString("base64")
for (const damage of [
  (s) => {
    s.lfos[0].num_points = 500
  },
  (s) => {
    s.sample.samples = "AAAA"
  },
  (s) => {
    s.wavetables[0].groups[0].components[0].keyframes[0].wave_data = "AAAA"
  },
  (s) => {
    s.modulations[0].source = "unavailable"
  },
  (s) => {
    s.modulations.push({ source: "", destination: "" })
  },
]) {
  const invalid = structuredClone(patch)
  damage(invalid.settings)
  h.send(invalid)
  assert(h.messages.at(-1).error)
  h.send({ export: true })
  assert.deepEqual(h.messages.at(-1), data(h.state))
}
// A long, inactive PCM slot and later 1.x spectral parameters should survive
// editing without using unavailable engine inputs or moving subsequent routes.
const newer = structuredClone(patch)
const ns = newer.settings
newer.synth_version = "1.5.5"
ns.sample = {
  name: "Silence",
  sample_rate: 44100,
  length: 524288,
  samples: Buffer.alloc(1048576).toString("base64"),
}
ns.custom_warps = [{ name: "Ramp", num_points: 2, points: [0, 1, 1, 0], powers: [0, 0], smooth: false }]
ns.osc_1_spectral_morph_phase = 0.25
ns.osc_1_spectral_morph_type = 13
ns.modulations[0] = { source: "lfo_1", destination: "osc_1_spectral_morph_phase" }
ns.modulations[1] = { source: "macro_control_1", destination: "osc_1_level" }
h.send(newer)
assert.deepEqual(h.messages.at(-1).inactiveRoutes, [])
assert.deepEqual(h.messages.at(-1).inactiveMorphs, {})
h.send({ export: true })
const retained = h.messages.at(-1).settings
assert.deepEqual(retained.sample, ns.sample)
assert.equal(retained.osc_1_spectral_morph_type, 13)
assert.deepEqual(retained.custom_warps[0], ns.custom_warps[0])
assert.equal(retained.osc_1_spectral_morph_phase, 0.25)
assert.deepEqual(retained.modulations.slice(0, 2), ns.modulations.slice(0, 2))
h.send({ id: controls.osc_1_spectral_morph_type, value: 0 })
h.send({ export: true })
assert.equal(h.messages.at(-1).settings.osc_1_spectral_morph_type, 0)
for (const mode of [17, 255]) {
  ns.osc_1_spectral_morph_type = mode
  h.send(newer)
  assert.equal(h.messages.at(-1).inactiveMorphs.osc_1_spectral_morph_type, mode)
}
h.send({ init: true })
h.send({ tuning: { name: "Whole tone", steps: [0, 2, 4, 6, 8, 10, 12] } })
assert.equal(h.messages.at(-1).tuning, "Whole tone")
h.note(66, 0.85)
// The band-limited saw can cross zero several times per cycle.
const wholeTone = h.render(48000)
assert(tone(wholeTone, 523.25) > 0.1)
assert(tone(wholeTone, 370) < 0.001)
h.note(66)
h.send({ tuning: null })
assert.equal(h.messages.at(-1).tuning, "")
// Vital 1.6.4 writes tuning metadata even for standard equal temperament.
const tuning = {
  default: true, mapping_name: "", reference_midi_note: 0,
  scale: Array.from({ length: 13 }, (_, i) => i), scale_start_midi_note: 60, tuning_name: "",
}
h.send({ synth_version: "1.6.4", preset_name: "Embedded tuning", settings: { osc_1_transpose: -12 }, tuning })
assert.equal(h.messages.at(-1).name, "Embedded tuning")
h.send({ capture: true })
const imported = h.messages.at(-1).captured
assert.equal(imported.settings.osc_1_transpose, -12)
assert.deepEqual(imported.tuning, tuning)
assert(!("virtual_tuning" in imported))
ns.custom_warps = [{ num_points: -1 }]
h.send(newer)
assert(h.messages.at(-1).error)
h.close()
h.release()

// Verify migration of 1.0.x stack IDs and idempotence across project saves.
for (const [version, index, expected] of [["1.0.7", 3, 3], ["1.0.8", 4, 5], ["1.0.7", 10, 11],
  ["1.5.5", 4, 4], ["1.5.5", 12, 12]]) {
  const synth = await load(files)
  synth.open()
  synth.send({ synth_version: version, preset_name: "Stack", settings: { osc_1_stack_style: index } })
  for (let i = 0; i < 2; i++) {
    synth.save()
    const saved = data(synth.state)
    assert.equal(saved.settings.osc_1_stack_style, expected)
    synth.send(saved)
  }
  synth.close()
  synth.release()
}

let dry
for (const mode of [0, 12, 14, 15, 16]) {
  const synth = await load(files)
  synth.open()
  synth.send({ synth_version: "1.5.5", preset_name: "Modes", settings: {
    osc_1_random_phase: 0, osc_1_spectral_morph_type: mode,
    osc_1_spectral_morph_amount: 0.75, osc_1_spectral_morph_phase: 0.25,
  } })
  assert.deepEqual(synth.messages.at(-1).inactiveMorphs, {})
  synth.save()
  assert.equal(data(synth.state).settings.osc_1_spectral_morph_type, mode)
  synth.note(60, 0.85)
  const audio = synth.render(12000)
  assert(rms(audio) > 0.00001)
  if (!mode) dry = audio
  else assert(rms(audio.map((x, i) => x - dry[i])) > 0.00001, "inactive mode " + mode)
  synth.close()
  synth.release()
}

for (const rate of [44100, 48000, 96000]) {
  const reopened = await load(files, rate, saved)
  assert(!reopened.statuses.some((status) => status.message.includes("rejected")))
  assert.equal(reopened.params.find((p) => p.id === controls.osc_1_level).value, 0.5)
  reopened.note(69, 0.85)
  const restored = reopened.render(rate)
  assert(Math.abs(frequency(restored, rate) - 440) < 3)
  if (rate === 48000) assert(rms(restored.map((v, i) => v - sineOut[i])) < 1e-6)
  reopened.note(69)
  assert(rms(reopened.render(rate).slice(-2048)) < 1e-5)
  reopened.release()
}
console.log("PASS: host, events, automation, custom wave, modulation, invalid imports, state and rates")

// A full step takes 500 ms up and 250 ms down. Check the cursor, the
// destination and rendered audio separately, including after a state reload.
for (const rate of [48000, 96000]) {
  let frame
  const test = await load(files, rate, undefined, (buf) => {
    if (buf.byteLength === 3149 * 4) frame = new Float32Array(buf)
  })
  test.open()
  test.send({ visuals: true })
  test.send({ remapSlot: 0 })
  test.send({
    synth_version: "1.6.4",
    preset_name: "Glide",
    settings: {
      osc_1_level: 0.1,
      modulations: [{ source: "macro_control_1", destination: "osc_1_level" }],
      modulation_1_amount: 0.5,
      modulation_1_ramp_up: -1,
      modulation_1_ramp_down: -2,
    },
  })
  test.save()
  const doc = data(test.state)
  assert.equal(doc.settings.modulation_1_ramp_up, -1)
  assert.equal(doc.settings.modulation_1_ramp_down, -2)
  test.send(doc)
  test.note(60, 0.8)
  test.render(rate / 10)
  test.set(controls.macro_control_1, 1)
  const start = test.render(rate / 10)
  assert(Math.abs(frame.at(-1) - 0.2) < 0.01)
  assert(Math.abs(frame[8] - 0.2) < 0.015)
  const end = test.render(rate / 2)
  assert(rms(end.slice(-2048)) > rms(start) * 3)
  test.set(controls.macro_control_1, 0)
  test.render(rate / 10)
  assert(Math.abs(frame.at(-1) - 0.6) < 0.01)
  test.set(controls.modulation_1_ramp_down, -10)
  test.render(rate / 10)
  assert.equal(frame.at(-1), 0)
  test.send({ route: 0, source: "", destination: "" })
  test.save()
  assert.equal(data(test.state).settings.modulation_1_ramp_up, -10)
  test.close()
  test.release()
}
console.log("PASS: independent remap ramps, timing, audio, recall and slot reset")

// Exercise all the component readers with generated data, including a
// second keyframe, an audio source, and each available modifier.
const extra = structuredClone(patch)
const [first, second, third] = extra.settings.wavetables
const parts = first.groups[0].components
parts[0].keyframes.push({ ...parts[0].keyframes[0], position: 32 })
function part(type, values, options = {}) {
  return { type, ...options, interpolation_style: 1, keyframes: [{ position: 0, ...values }] }
}
parts.push(
  part("Phase Shift", { phase: 0.12, mix: 0.4 }, { style: 0 }),
  part("Slew Limiter", { up_run_rise: 0.1, down_run_rise: 0.1 }),
  part("Wave Folder", { fold_boost: 1.4 }),
  part("Wave Window", { left_position: 0.2, right_position: 0.8 }, { window_shape: 0 }),
  part("Frequency Filter", { cutoff: 6, shape: 0.4 }, { style: 0, normalize: true }),
  part(
    "Wave Warp",
    { horizontal_power: 0.15, vertical_power: 0.2 },
    { horizontal_asymmetric: false, vertical_asymmetric: false },
  ),
)
second.groups[0].components = [
  part("Line Source", { line: s.lfos[0], pull_power: 0 }, { num_points: s.lfos[0].num_points }),
]
// Eight seconds of synthetic PCM, with a frame beyond the desktop import limit.
const pcm = new Int16Array(8 * 44100)
for (let i = 0; i < pcm.length; ++i) pcm[i] = Math.round(32000 * sine[i % sine.length])
third.groups[0].components = [
  part(
    "Audio File Source",
    { start_position: 0, window_size: 2048, window_fade: 0 },
    {
      audio_file: Buffer.from(pcm.buffer).toString("base64"),
      window_size: 2048,
      normalize_gain: false,
      fade_style: 1,
    },
  ),
]
const source = third.groups[0].components[0]
source.keyframes.push({ ...source.keyframes[0], position: 256, start_position: pcm.length - 2048 })
const multi = await load(files)
multi.open()
multi.send(extra)
assert.equal(multi.messages.at(-1).name, extra.preset_name, multi.messages.at(-1).error)
const oversized = structuredClone(extra)
oversized.settings.wavetables[2].groups[0].components[0].audio_file = Buffer.alloc(1200001 * 2).toString(
  "base64",
)
multi.send(oversized)
assert.match(multi.messages.at(-1).error, /invalid audio source/)
multi.save()
assert.equal(data(multi.state).settings.wavetables[2].groups[0].components[0].audio_file, source.audio_file)
multi.note(60, 0.8)
assert(rms(multi.render(8000)) > 0.005)
multi.note(60)
second.groups[0].components[0] = { ...parts[0], type: "Shepard Tone Source" }
multi.send(extra)
assert.equal(multi.messages.at(-1).name, extra.preset_name, multi.messages.at(-1).error)
multi.send({ wave: 0, shape: 3 })
multi.send({ line: 1, shape: 4 })
multi.send({ route: 1, source: "lfo_2", destination: "osc_1_pan" })
multi.send({ export: true })
const updated = multi.messages.at(-1).settings
assert.equal(updated.wavetables[0].name, "Square")
assert.equal(updated.lfos[1].name, "Square")
assert.equal(updated.modulations[1].destination, "osc_1_pan")
multi.send({ init: true })
multi.save()
assert.equal(data(multi.state).preset_name, "Init")
multi.close()
multi.release()
console.log("PASS: generated components, editor changes and reset")

// The openDAW bridge requests state after 40 blocks of quiet. Studio also
// asks at 250 ms. Check both without depending on wall-clock performance.
async function auditionPath(editor) {
  const host = await load(files)
  host.open()
  host.send({ synth_version:"1.5.5", preset_name:"Preview", settings:{osc_1_random_phase:0} })
  const id = host.messages.at(-1).params.find(([k]) => k === "osc_1_level")[1]
  host.render(128 * 48)
  host.save()
  const before = host.state.slice()
  const audio = []
  for (const [key, velocity] of [[60, 0.8], [60, 0], [64, 0.8], [64, 0]]) {
    host.saveRequested = false
    if (editor) host.send({ note: velocity ? key : -1 })
    else host.note(key, velocity)
    for (let i=0; i<100; i++) {
      host.process()
      audio.push(...host.left, ...host.right)
      if (i === 39) assert.equal(!!host.saveRequested, editor)
      if (editor && (i === 39 || i === 93)) {
        // The bridge copies every state chunk with Uint8Array.slice before
        // deduplication. Even an identical full write would stall rendering.
        const slice = Uint8Array.prototype.slice
        let copied = 0
        try {
          Uint8Array.prototype.slice = function (...args) {
            copied += this.byteLength
            return slice.apply(this, args)
          }
          host.save()
        } finally { Uint8Array.prototype.slice = slice }
        assert.equal(copied, 0)
        assert.deepEqual(host.state, before)
      }
    }
  }
  if (editor) {
    host.send({ note:60 })
    host.send({ id, value:0.25 })
    host.send({ note:-1 })
    host.save()
    assert.equal(data(host.state).settings.osc_1_level, 0.25)
    host.send({ note:62 })
    host.set(id, 0.5)
    host.process()
    host.save()
    assert.equal(data(host.state).settings.osc_1_level, 0.5)
    host.send({ note:-1 })
    host.send({ macroLabel:1, label:"After preview" })
    host.save()
    assert.equal(data(host.state).macro1, "After preview")
  }
  host.close()
  host.release()
  return Float32Array.from(audio)
}
const fromEditor = await auditionPath(true)
assert(rms(fromEditor)>0.001)
assert.deepEqual(fromEditor, await auditionPath(false))
console.log("PASS: identical preview and host audio, no redundant preview state copies, edits saved")
