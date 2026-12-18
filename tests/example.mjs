// Render a short original polyphonic patch through openDAW's bridge. No
// samples, presets or third-party instrument binaries are used as input.
import { readFileSync, writeFileSync } from "node:fs"
import { strict as assert } from "node:assert"
import { load } from "./host.mjs"
const host = await load([{ path: "module.wasm", bytes: readFileSync("build/Virtual.wclap/module.wasm") }])
host.open()
const waveform = (name, fn) => {
  const frame = Float32Array.from({ length: 2048 }, (_, i) => fn((i * Math.PI) / 1024))
  const wave_data = Buffer.from(frame.buffer).toString("base64")
  return {
    name,
    author: "",
    version: "1.0.7",
    full_normalize: true,
    remove_all_dc: true,
    groups: [
      {
        components: [
          {
            type: "Wave Source",
            interpolation: 1,
            interpolation_style: 1,
            keyframes: [{ position: 0, wave_data }],
          },
        ],
      },
    ],
  }
}
host.send({
  synth_version: "1.0.7",
  preset_name: "Night Glass",
  preset_style: "Pluck",
  author: "Virtual",
  comments: "Raise Macro 1 to brighten the attack.",
  macro1: "Brightness",
  macro2: "Macro 2",
  macro3: "Macro 3",
  macro4: "Macro 4",
  settings: {
    wavetables: [
      waveform(
        "Glass",
        (t) => 0.72 * Math.sin(t) + 0.22 * Math.sin(2 * t) + 0.16 * Math.sin(5 * t) + 0.07 * Math.sin(11 * t),
      ),
      waveform("Spark", (t) => 0.8 * Math.sin(t) + 0.24 * Math.sin(3 * t) + 0.14 * Math.sin(7 * t)),
      waveform("Triangle", (t) => (2 * Math.asin(Math.sin(t))) / Math.PI),
    ],
    sample: { name: "Silence", length: 1024, sample_rate: 44100, samples: Buffer.alloc(2048).toString("base64") },
    osc_1_on: 1,
    osc_1_level: 0.55,
    osc_1_unison_voices: 3,
    osc_1_unison_detune: 1.95,
    osc_1_random_phase: 0.26,
    osc_2_on: 1,
    osc_2_level: 0.27,
    osc_2_transpose: 12,
    osc_2_tune: 0.04,
    osc_2_pan: 0.18,
    osc_3_on: 1,
    osc_3_level: 0.34,
    osc_3_transpose: -12,
    osc_3_pan: -0.1,
    env_1_attack: 0.27,
    env_1_decay: 0.92,
    env_1_sustain: 0.21,
    env_1_release: 0.96,
    env_2_attack: 0.2,
    env_2_decay: 0.72,
    env_2_sustain: 0.04,
    env_2_release: 0.86,
    filter_1_on: 1,
    filter_1_cutoff: 75,
    filter_1_resonance: 0.17,
    macro_control_1: 0.32,
    modulation_1_amount: 0.27,
    modulation_2_amount: 0.2,
    velocity_track: 0.6,
    polyphony: 12,
    modulations: [
      { source: "env_2", destination: "filter_1_cutoff" },
      { source: "macro_control_1", destination: "filter_1_cutoff" },
    ],
    delay_on: 1,
    delay_dry_wet: 0.16,
    delay_tempo: 9,
    delay_feedback: 0.28,
    delay_style: 2,
    reverb_on: 1,
    reverb_size: 0.57,
    reverb_dry_wet: 0.23,
    reverb_decay_time: 0.72,
  },
})
assert.equal(host.messages.at(-1).name, "Night Glass", host.messages.at(-1).error)
host.save()
writeFileSync("dist/Night Glass.vital", host.state)
const sampleRate = 48000,
  count = sampleRate * 10
const pcm = new Float32Array(count * 2)
const notes = new Map()
function add(start, key, ticks, amplitude) {
  for (const [time, velocity] of [
    [start, amplitude],
    [start + ticks, 0],
  ]) {
    const frame = Math.round((time * sampleRate) / 4)
    if (!notes.has(frame)) notes.set(frame, [])
    notes.get(frame).push([key, velocity])
  }
}
const chords = [
  [50, 57, 65, 69, 76],
  [46, 53, 62, 69, 72],
  [48, 55, 64, 67, 74],
  [45, 52, 60, 67, 71],
]
for (const [bar, c] of chords.entries()) {
  add(bar * 8, c[0], 5, 0.73)
  add(bar * 8, c[2], 3, 0.53)
  for (const [step, index] of [1, 3, 4, 3, 2, 4, 3].entries())
    add(bar * 8 + step + 1, c[index], 0.8, step % 2 === 0 ? 0.74 : 0.6)
}
let pos = 0,
  peak = 0,
  difference = 0
const start = performance.now()
for (const limit of [...notes.keys(), count].sort((a, b) => a - b)) {
  while (pos < limit) {
    const n = Math.min(128, limit - pos)
    host.process(n)
    for (let i = 0; i < n; ++i) {
      const l = host.left[i],
        r = host.right[i]
      peak = Math.max(peak, Math.abs(l), Math.abs(r))
      difference += Math.abs(l - r)
      pcm[2 * pos] = l
      pcm[2 * pos + 1] = r
      ++pos
    }
  }
  for (const [key, v] of notes.get(limit) ?? []) host.note(key, v)
}
console.log("Night Glass", { msForTenSeconds: performance.now() - start, peak, difference })
assert(peak > 0.01 && peak < 1 && difference > 1)
const wav = Buffer.alloc(44 + pcm.length * 2)
wav.write("RIFF")
wav.writeUInt32LE(wav.length - 8, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(2, 22)
wav.writeUInt32LE(sampleRate, 24)
wav.writeUInt32LE(4 * sampleRate, 28)
wav.writeUInt16LE(4, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(pcm.length * 2, 40)
for (let i = 0; i < pcm.length; ++i) {
  const fade = Math.min(1, (pcm.length - i) / (sampleRate * 0.4))
  wav.writeInt16LE(Math.round((29000 * fade * pcm[i]) / peak), 44 + 2 * i)
}
writeFileSync("dist/Night Glass.wav", wav)
host.close()
host.release()

// Type 0 MIDI gives Studio the same four bars at its default 120 BPM.
function variableLength(value) {
  const bytes = [value & 127]
  while ((value >>= 7)) bytes.unshift((value & 127) | 128)
  return bytes
}
const track = [0, 0xff, 0x51, 3, 7, 0xa1, 0x20]
let last = 0
for (const frame of [...notes.keys()].sort((a, b) => a - b)) {
  const tick = Math.round((frame * 960) / sampleRate)
  for (const [key, velocity] of notes.get(frame)) {
    track.push(...variableLength(tick - last), velocity ? 0x90 : 0x80, key, Math.round(127 * velocity))
    last = tick
  }
}
track.push(...variableLength(16 * 480 - last), 0xff, 0x2f, 0)
const header = Buffer.from("4d546864000000060000000101e04d54726b00000000", "hex")
header.writeUInt32BE(track.length, 18)
writeFileSync("dist/Night Glass.mid", Buffer.concat([header, Buffer.from(track)]))
