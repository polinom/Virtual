const assert = require("node:assert/strict")
const fs = require("node:fs")
module.exports = async (page, inner) => {
  const loc = (selector) => inner.locator(selector).first()
  const param = (k) => loc('[data-param="' + k + '"]')
  const read = async (k) => Number(await param(k).getAttribute("aria-valuenow"))
  const drag = async (node, dx, dy, modifier) => {
    const r = await node.boundingBox()
    assert(r)
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2
    await page.mouse.move(x, y)
    if (modifier) await page.keyboard.down(modifier)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
    if (modifier) await page.keyboard.up(modifier)
  }
  const tab = (name) => inner.locator("nav").getByText(name).click()
  const save = async () => {
    const event = page.waitForEvent("download")
    await loc("#download").click()
    const file = await event
    return JSON.parse(fs.readFileSync(await file.path())).settings
  }
  await drag(param("osc_1_pan"), 28, -12)
  assert(Math.abs((await read("osc_1_pan")) - 0.4) < 0.015)
  await drag(param("osc_1_pan"), 0, -40, "Control")
  assert(Math.abs((await read("osc_1_pan")) - 0.44) < 0.015)
  await param("osc_1_pan").dblclick({ modifiers: ["Shift"] })
  assert.equal(await read("osc_1_pan"), 0)
  await drag(param("osc_1_transpose"), 0, -22, "Shift")
  assert.equal(await read("osc_1_transpose"), 12)
  await drag(param("pitch_wheel"), 0, -40)
  assert.equal(await read("pitch_wheel"), 0)
  await loc(".filter-head .power").click()
  await drag(loc(".response"), 35, -12)
  assert((await read("filter_1_cutoff")) > 65)
  assert((await read("filter_1_resonance")) > 0.55)
  await drag(loc('[data-handle="decay"]'), 12, 32)
  assert((await read("env_1_sustain")) < 0.9)
  await drag(loc('.shape [data-index="1"]'), 36, 20)
  await loc(".shape .chooser select")
    .locator("option:checked")
    .getByText("Custom")
    .waitFor({ state: "attached" })
  await loc(".table-name").click()
  assert.equal(await inner.locator(".wt-name").count(), 42)
  await loc(".table-picker input").fill("prism")
  assert.equal(await inner.locator(".wt-name").count(), 1)
  await loc(".wt-star").click()
  await loc(".starred").click()
  await loc(".wt-name").click()
  await page.keyboard.press("Escape")
  await inner.locator(".table-name").getByText("Prism Fold").waitFor()
  await loc(".view-mode").click()
  assert.equal(await loc(".view-mode").textContent(), "3D")
  await drag(loc(".wavetable"), 0, -38)
  assert((await read("osc_1_wave_frame")) > 50)
  await drag(loc(".track.vertical"), 0, -18)
  assert((await read("osc_1_wave_frame")) > 100)
  await loc(".sampler .table-name").click()
  await inner.locator(".table-folders").getByText("Percussion").click()
  await inner.locator(".wt-name").getByText("Wood Tap").click()
  await page.keyboard.press("Escape")
  await inner.locator(".sampler").getByText("Wood Tap").waitFor()
  await loc('[data-source="lfo_1"]').dragTo(param("osc_1_pan"))
  await loc('[data-source="lfo_1"] .depth').waitFor()
  await tab("Matrix")
  await loc(".matrix-row:not(.unused)").waitFor()
  await drag(param("modulation_1_amount"), 16, 0)
  await loc(".matrix-row .switch").click()
  await loc(".matrix-row .switch:nth-child(4)").click()
  await drag(loc(".remap .bend"), 0, -41)
  await page.waitForTimeout(250)
  const state = await save()
  assert.equal(state.modulations[0].destination, "osc_1_pan")
  assert.equal(state.modulation_1_stereo, 1)
  assert.equal(state.modulation_1_bipolar, 1)
  assert(state.modulation_1_amount > 0.25)
  assert.notEqual(state.modulations[0].line_mapping.powers[0], 0)
  assert(state.lfos[0].points[2] > 0.52)
  assert.equal(state.wavetables[0].groups[0].components[0].keyframes.length, 9)
  assert.equal(state.sample.name, "Wood Tap")
  await tab("Effects")
  for (let i = 0; i < 9; i++) await inner.locator(".effect-choice").nth(i).click()
  assert.equal(await inner.locator(".effect").count(), 9)
  await drag(loc(".effect-choice"), 0, 74)
  assert.equal(await loc(".effect-choice").textContent(), "Compressor")
  const final = await save()
  assert(final.effect_chain_order > 0)
  for (const k of [
    "chorus",
    "compressor",
    "delay",
    "distortion",
    "eq",
    "filter_fx",
    "flanger",
    "phaser",
    "reverb",
  ])
    assert.equal(final[k + "_on"], 1)
  await loc(".effect-choice").click()
  assert.equal(await inner.locator(".effect").count(), 8)
  await loc("#file").setInputFiles({
    name: "Roundtrip.vital",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ synth_version: "1.0.7", preset_name: "Roundtrip", settings: final }),
    ),
  })
  await inner.locator("#name").getByText("Roundtrip").waitFor()
  assert.equal(await inner.locator(".effect").count(), 9)
  assert.deepEqual(await save(), final)
  const peak = await page.evaluate(() => {
    host.note(60, 0.7)
    return Math.max(...host.render(16000))
  })
  assert(peak > 0.0001)
  console.log(
    "PASS: pointer gestures, modulation drag, remap, wavetable, sample, FX order, save & reload",
    peak,
  )
}
