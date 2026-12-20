// Generate comparison inputs from original patches. Match the reference MIDI
// velocity exactly and disable randomized phases for sample-wise comparisons.
import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { load } from "./host.mjs"

const reference = process.argv[2]
const files = [{ path: "module.wasm", bytes: readFileSync("build/Virtual.wclap/module.wasm") }]
const original = JSON.parse(readFileSync("build/test.vital"))
const glass = {
  ...JSON.parse(readFileSync("dist/Night Glass.vital")).settings,
  osc_1_random_phase: 0,
  osc_2_random_phase: 0,
  osc_3_random_phase: 0,
  velocity_track: 0,
}
const cases = {
  sine: {},
  harmonics: { wavetables: glass.wavetables },
  filter: { filter_1_on: 1, filter_1_cutoff: 75, filter_1_resonance: 0.25 },
  keytrack: { filter_1_on: 1, filter_1_cutoff: 65, filter_1_keytrack: 1, osc_1_destination: 0 },
  formant: {
    filter_2_on: 1,
    filter_2_model: 5,
    filter_2_style: 0,
    filter_2_formant_spread: -0.2,
    osc_1_destination: 1,
  },
  envelope: { env_1_attack: 0.4, env_1_decay: 0.92, env_1_sustain: 0.32 },
  distortion: { distortion_on: 1, distortion_drive: 12, distortion_mix: 0.55 },
  chorus: { chorus_on: 1, chorus_dry_wet: 0.55 },
  flanger: { flanger_on: 1, flanger_dry_wet: 0.5 },
  delay: { delay_on: 1, delay_tempo: 9, delay_dry_wet: 0.2, delay_feedback: 0.2 },
  layered: { ...glass, osc_1_unison_voices: 1, reverb_on: 0, delay_on: 0 },
  glass,
}

const bank = JSON.parse(readFileSync("build/Virtual.wclap/bank.js", "utf8").slice("export default ".length))
const generated = Object.entries(cases).map(([name, settings]) => ({
  ...original,
  preset_name: name,
  settings: { ...original.settings, ...settings },
}))
for (const patch of [...bank, ...generated]) {
  const name = patch.preset_name
  const host = await load(files)
  host.open()
  host.send(patch)
  assert.equal(host.messages.at(-1).name, name, host.messages.at(-1).error)
  // Test standalone files as shipped, including the defaulted parameters.
  // Use serialized plugin state for the separate round-trip fixtures.
  if (bank.includes(patch)) writeFileSync("build/compare.vital", JSON.stringify(patch))
  else {
    host.save()
    writeFileSync("build/compare.vital", host.state)
  }
  const stereo = new Float32Array(48000 * 2)
  host.note(69, 108 / 127)
  for (let i = 0; i < 375; i++) {
    if (i === 240) host.note(69)
    host.process(128)
    stereo.set(host.left, i * 128)
    stereo.set(host.right, 48000 + i * 128)
  }
  host.close()
  host.release()
  writeFileSync("build/compare.f32", stereo)
  console.log(name)
  execFileSync("build/reference", [reference, reference + "/Contents/MacOS/Vital"], { stdio: "inherit" })
}
