const assert = require("node:assert/strict")
const fs = require("node:fs")
module.exports = async (page, inner) => {
  await page.setViewportSize({ width: 1950, height: 1140 })
  const sel = (s) => inner.locator(s)
  const param = (k) => sel('[data-param="' + k + '"]')
  const read = async (k) => Number(await param(k).getAttribute("aria-valuenow"))
  async function drag(node, dx, dy) {
    const r = await node.boundingBox(),
      x = r.x + r.width / 2,
      y = r.y + r.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  }
  await sel("nav").getByText("Effects").click()
  for (const name of ["Chorus", "Flanger", "Phaser", "Reverb"])
    await sel(".effect-choice").getByText(name, { exact: true }).click()
  const rack = sel(".fx-chain")
  await rack.evaluate((node) => {
    window.samples = []
    window.addEventListener("message", (e) => {
      if (!(e.data instanceof ArrayBuffer)) return
      const f = new Float32Array(e.data, 0, Math.floor(e.data.byteLength / 4))
      if (f[0] === 12346 || f[0] === 12345)
        window.samples.push([f[0], ...f.slice(f[0] === 12346 ? 1 : 108, f[0] === 12346 ? 21 : 128)])
    })
  })
  async function advance(n) {
    await page.evaluate((n) => host.render(n), n)
    await page.waitForTimeout(100)
    return rack.evaluate(() => window.samples.splice(0))
  }
  const pixels = () => sel(".effect-meter").evaluateAll((nodes) => nodes.map((n) => n.toDataURL()))
  const a = await advance(24000)
  const before = await pixels()
  const b = await advance(16000)
  const after = await pixels()
  assert(a.length > 0 && b.length > 0)
  await rack.screenshot({ path: "build/effects-initial.png" })
  assert.equal(a.at(-1)[0], 12346)
  assert.equal(before.length, 3)
  for (const i of [0, 1, 2]) assert(before[i] !== after[i], "frozen graph " + i)
  for (const i of [1, 17, 19])
    assert(
      b.some((f) => Math.abs(f[i] - f[i + 1]) > 0.01),
      "stereo " + i,
    )
  for (const k of ["flanger", "phaser"]) {
    await param(k + "_phase_offset").press("Home")
    await drag(sel("." + k + "-response"), 30, -24)
    assert((await read(k + "_feedback")) > 0.5)
  }
  await page.evaluate(() => host.note(60, 0.8))
  const notes = await advance(22000)
  const f = notes.at(-1)
  assert(notes.length > 0)
  assert.equal(f[0], 12345)
  for (const i of [17, 19]) assert(Math.abs(f[i] - f[i + 1]) < 0.01)
  for (const k of ["flanger", "phaser"]) await param(k + "_phase_offset").dblclick({ modifiers: ["Shift"] })
  await drag(param("phaser_blend"), 54, 0)
  assert((await read("phaser_blend")) > 1)
  const reverb = sel('[data-effect="reverb"]')
  assert.equal(await reverb.locator(".knob:visible").count(), 10)
  await drag(sel('.reverb-eq [data-shelf="low"].point'), 62, 96)
  const low = await read("reverb_low_shelf_cutoff")
  assert(low > 20)
  await drag(sel('.reverb-eq [data-shelf="high"].point'), 14, 50)
  assert(await param("reverb_high_shelf_gain").isVisible())
  const highGain = await read("reverb_high_shelf_gain")
  assert(highGain < -2)
  await sel(".shelf-tabs").getByText("low", { exact: true }).click()
  assert.equal(await read("reverb_low_shelf_cutoff"), low)
  await param("reverb_low_shelf_gain").press("ArrowUp")
  await param("reverb_chorus_amount").press("ArrowUp")
  await param("reverb_decay_time").click({ button: "right" })
  await sel("input.readout").fill("4")
  await sel("input.readout").press("Enter")
  assert.equal(await read("reverb_decay_time"), 2)
  await page.mouse.move(50, 40)
  await reverb.evaluate((node) => node.ownerDocument.activeElement.blur())
  await advance(24000)
  await page.waitForTimeout(900)
  const box = await rack.boundingBox()
  const last = await reverb.boundingBox()
  await page.screenshot({
    path: "build/effects-rack.png",
    clip: { ...box, height: last.y + last.height - box.y },
  })
  await page.screenshot({ path: "build/effects.png" })
  const event = page.waitForEvent("download")
  await sel("#download").click()
  const file = await (await event).path()
  const data = JSON.parse(fs.readFileSync(file)).settings
  for (const [key, expected] of Object.entries({
    reverb_low_shelf_cutoff: low,
    reverb_high_shelf_gain: highGain,
    phaser_blend: await read("phaser_blend"),
    reverb_chorus_amount: await read("reverb_chorus_amount"),
  })) {
    assert(Math.abs(data[key] - expected) < 0.0001, key)
  }
  await page.evaluate(() => host.note(60))
  await sel("#file").setInputFiles({
    name: "Effects.vital",
    mimeType: "application/json",
    buffer: fs.readFileSync(file),
  })
  await sel(".shelf-tabs").getByText("high", { exact: true }).click()
  assert(Math.abs((await read("reverb_high_shelf_gain")) - highGain) < 0.0001)
  assert.equal(await read("reverb_decay_time"), 2)
  await sel("nav").getByText("Voice").click()
  console.log(
    "PASS: silent and active channel motion, zero offset, response dragging, blend and both reverb shelves in exported preset",
  )
}
