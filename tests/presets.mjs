import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { load } from "./host.mjs"

const files = [{ path: "module.wasm", bytes: readFileSync("build/Virtual.wclap/module.wasm") }]
const bank = JSON.parse(readFileSync("build/Virtual.wclap/bank.js", "utf8").slice("export default ".length))
assert.equal(bank.length, 12)
assert.equal(new Set(bank.map((p) => p.preset_name)).size, bank.length)
const host = await load(files)
host.open()
const rate = 48000
const preview = []
const peak = (a) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x*x, 0) / a.length)

for (const patch of bank) {
  const name = patch.preset_name
  host.send(patch)
  const msg = host.messages.at(-1)
  assert.equal(msg.name, name, msg.error)
  assert.deepEqual(msg.macros, ["Tone", "Shape", "Space", "Tail"])
  const byKey = Object.fromEntries(msg.params.map(([k, id, v]) => [k, { id, v }]))
  for (const [key, v] of Object.entries(patch.settings)) {
    if (typeof v === "number")
      assert(Math.abs(byKey[key]?.v - v) < 1e-5, name + " " + key + " " + v + " vs " + byKey[key]?.v)
  }
  host.save()
  const state = host.state
  const { settings } = JSON.parse(new TextDecoder().decode(state))
  assert.deepEqual(settings.wavetables, patch.settings.wavetables)
  assert(!Buffer.from(settings.sample.samples, "base64").some(Boolean))

  // A four-second phrase for each slot. Keep stereo levels relative across patches.
  const notes = {
    Bass: [[38], [38], [45], [48], [41], [36], [38], []],
    Lead: [[69], [72], [74], [77], [76], [72], [69], []],
    Pluck: [[50], [57], [65], [69], [76], [69], [65], [57]],
    Keys: [[50, 57, 65], [], [69], [76], [48, 55, 64], [], [67], [72]],
    Pad: [[50, 57, 65, 76]],
    Sequence: [[50, 57, 65, 76]],
  }[patch.preset_style]
  const phrase = new Float32Array(rate * 8)
  let frame = 0
  function renderUntil(end) {
    while (frame < end) {
      const n = Math.min(128, end - frame)
      host.process(n)
      for (let i = 0; i < n; i++) {
        phrase[frame * 2] = host.left[i]
        phrase[frame * 2 + 1] = host.right[i]
        frame++
      }
    }
  }
  for (const [i, chord] of notes.entries()) {
    const step = notes.length === 1 ? rate * 2.75 : rate * .3125
    renderUntil(i * step)
    for (const key of chord) host.note(key, i % 2 ? .73 : .87)
    const sustain = chord.length > 1 && notes.length > 1 ? 1.85 : .9
    renderUntil(Math.round((i + sustain) * step))
    for (const key of chord) host.note(key)
  }
  renderUntil(rate * 4)
  console.log(name, "peak", peak(phrase).toFixed(4), "rms", rms(phrase).toFixed(4))
  assert(peak(phrase) < .98 && rms(phrase) > .002, name)
  preview.push(phrase)

  for (let i = 1; i <= 4; ++i) host.set(byKey["macro_control_" + i].id, .8)
  host.note(60, .8)
  assert(peak(host.render(16000)) > .001)
  host.note(60)
  host.send(JSON.parse(new TextDecoder().decode(state)))
  host.save()
  assert.deepEqual(Buffer.from(host.state), Buffer.from(state))
}
host.close()
host.release()

const bytes = preview.length * preview[0].length * 2
const wav = Buffer.alloc(44 + bytes)
wav.write("RIFF")
wav.writeUInt32LE(bytes + 36, 4)
wav.write("WAVEfmt ", 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(2, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 4, 28)
wav.writeUInt16LE(4, 32)
wav.writeUInt16LE(16, 34)
wav.write("data", 36)
wav.writeUInt32LE(bytes, 40)
const gain = 29000 / Math.max(...preview.map(peak))
let offset = 44
for (const phrase of preview) {
  for (let i = 0; i < phrase.length; ++i) {
    const fade = Math.min(1, (phrase.length - 1 - i) / (rate * .6))
    wav.writeInt16LE(Math.round(phrase[i] * gain * fade), offset)
    offset += 2
  }
}
writeFileSync("dist/Virtual-Starter.wav", wav)
console.log("PASS: all presets, state recall and stereo preview")
