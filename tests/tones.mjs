import { strict as assert } from "node:assert"
import { readFileSync } from "node:fs"
import { tables, samples } from "../gui/tones.js"
import { load } from "./host.mjs"
const h = await load(
  ["module.wasm", "index.html"].map((path) => ({ path, bytes: readFileSync("build/Virtual.wclap/" + path) })),
)
h.open()
const send = (msg) => {
  h.send(msg)
  const data = h.messages.at(-1)
  assert(!data.error, data.error)
  return data
}
const init = send({ read: true })
const ids = Object.fromEntries(init.params.map(([key, id]) => [key, id]))
const set = (k, v) => h.set(ids[k], v)
function play() {
  h.note(57, 0.8)
  const signal = h.render(8192)
  h.note(57)
  assert(signal.some((v) => Math.abs(v) > 0.0001))
  return signal
}
assert.equal(tables.length, 42)
assert.equal(samples.length, 36)
for (const table of tables) {
  const data = table.make()
  const state = send({ asset: "table", index: 0, data })
  assert.equal(state.tables[0].name, table.name)
  if (data.groups[0].components[0].keyframes.length > 1) {
    const frames = state.tables[0].frames
    assert.notDeepEqual(frames[0], frames.at(-1), table.name)
  }
  set("osc_1_wave_frame", 123)
  play()
}
set("sample_on", 1)
set("osc_1_on", 0)
h.process()
for (const sample of samples) {
  const data = sample.make()
  const state = send({ asset: "sample", index: 0, data })
  if (data.sample_rate === 32000) {
    assert.deepEqual(sample.make(), data)
    h.save()
    assert.deepEqual(JSON.parse(new TextDecoder().decode(h.state)).settings.sample, data)
    for (const channel of [data.samples, data.samples_stereo].filter(Boolean)) {
      const pcm = new Int16Array(Uint8Array.from(Buffer.from(channel, "base64")).buffer)
      assert.equal(pcm.length, 4 * data.sample_rate)
      assert(pcm.every(x => Math.abs(x) < 28000))
      let maxStep = 0
      for (let i = 1; i < pcm.length; i++) maxStep = Math.max(maxStep, Math.abs(pcm[i] - pcm[i-1]))
      assert(Math.abs(pcm.at(-1) - pcm[0]) <= maxStep, sample.name)
    }
  }
  assert.equal(state.sample, sample.name)
  play()
}
const fx = ["chorus", "compressor", "delay", "distortion", "eq", "filter_fx", "flanger", "phaser", "reverb"]
for (const name of fx) {
  send({ init: true })
  set(name + "_on", 1)
  h.process()
  play()
  assert.equal(send({ capture: true }).captured.settings[name + "_on"], 1)
}
console.log("PASS: rendered 42 original tables, 36 samples and all nine effect switches")
// Compare a held note well after cutoff smoothing, with phases fixed.
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
for (const [asset, bank] of [
  ["table", tables],
  ["sample", samples],
]) {
  send({ init: true })
  set("osc_1_on", +(asset === "table"))
  set("osc_1_random_phase", 0)
  set("sample_on", +(asset === "sample"))
  set("sample_random_phase", 0)
  h.note(57, 0.8)
  h.process()
  let previous
  for (const item of bank.slice(0, 3)) {
    send({ asset, index: 0, data: item.make() })
    const signal = h.render(8192)
    assert(rms(signal) > 0.0001, item.name + " should sound while holding a key")
    if (previous) assert(rms(signal.map((x, i) => x - previous[i])) > 0.0001)
    previous = signal
  }
  h.note(57)
  h.render(48000)
  assert(rms(h.left) < 0.00001, "Stuck note after browsing " + asset)
}
console.log("PASS: held notes retrigger and release across three table and sample changes")
for (const filter of [1, 2]) {
  const p = "filter_" + filter + "_"
  function sound(track, cut = 60, split = 0, formant = false, note = 72) {
    send({
      synth_version: "1.0.7",
      settings: {
        osc_1_destination: filter - 1,
        osc_1_random_phase: 0,
        [p + "on"]: 1,
        [p + "cutoff"]: cut,
        [p + "keytrack"]: track,
        [p + "model"]: formant ? 5 : 0,
      },
    })
    if (split) {
      const destination = p + (formant ? "formant_transpose" : "cutoff")
      send({ route: 0, source: "stereo", destination, amount: split, stereoSplit: true })
      const saved = send({ capture: true }).captured
      assert.equal(saved.settings.modulation_1_bipolar, 1)
      send(saved)
    }
    h.note(note, 0.85)
    h.render(24576)
    const result = [rms(h.left), rms(h.right)]
    h.note(note)
    h.process()
    return result
  }
  const [fixed, right] = sound(0)
  assert(Math.abs(fixed - right) < 1e-6)
  for (const sign of [-1, 1]) {
    const [tracked] = sound(sign)
    const [expected] = sound(0, 60 + 12 * sign)
    assert(Math.abs(tracked - expected) < 0.0001)
    assert((tracked - fixed) * sign > 0.001)
    assert(Math.abs(sound(sign, 60, 0, false, 60)[0] - sound(0, 60, 0, false, 60)[0]) < 0.0001)
  }
  for (const formant of [false, true]) {
    const depth = formant ? 1 : 0.1875
    const [l, r] = sound(0, 60, depth, formant)
    const [reverseL, reverseR] = sound(0, 60, -depth, formant)
    assert(Math.abs(l - r) > 0.001)
    assert(Math.abs(l - reverseR) < 0.0001 && Math.abs(r - reverseL) < 0.0001)
  }
}
console.log("PASS: tracking at middle C and one octave above, stereo reversals after reload on both filters")
h.release()
