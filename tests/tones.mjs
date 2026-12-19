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
assert.equal(tables.length, 30)
assert.equal(samples.length, 6)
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
  const state = send({ asset: "sample", index: 0, data: sample.make() })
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
console.log("PASS: rendered 30 original tables, 6 samples and all nine effect switches")
h.release()
