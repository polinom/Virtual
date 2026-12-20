const assert = require("node:assert/strict")
module.exports = async (page, inner) => {
  await page.setViewportSize({ width: 2600, height: 1520 })
  const source = inner.locator('[data-source="lfo_1"]')
  const ring = source.locator(".depth").first()
  const menu = inner.locator(".assignment-menu")
  const param = (key) => inner.locator('[data-param="' + key + '"]').first()
  const open = async (node = ring) => {
    await node.click({ button: "right" })
    await menu.waitFor()
  }
  const pick = (text) => menu.getByText(text, { exact: true }).click()
  const expectSetting = (key, v) =>
    page.waitForFunction(
      ([key, v]) => {
        host.send({ capture: true })
        return host.messages.at(-1).captured.settings[key] === v
      },
      [key, v],
      { polling: 80, timeout: 3000 },
    )
  const sendCC = (cc, v) => ring.evaluate((el, args) => el.ownerDocument.defaultView.sendCC(...args), [cc, v])
  const color = (node) => node.evaluate((el) => getComputedStyle(el).backgroundImage)
  await source.dragTo(param("osc_1_pan"))
  await ring.waitFor()
  assert.match(await color(ring), /173, 134, 255/)
  await open()
  assert.deepEqual(await menu.locator("button").allTextContents(), [
    "Remove",
    "Bypass",
    "Make Bipolar",
    "Make Stereo",
    "Learn MIDI Assignment",
    "Enter Value",
  ])
  await page.keyboard.press("Escape")
  await menu.waitFor({ state: "hidden" })
  await open()
  await pick("Bypass")
  await expectSetting("modulation_1_bypass", 1)
  assert(await ring.evaluate((n) => n.classList.contains("bypassed")))
  await open()
  await pick("Unbypass")
  await ring.click({ button: "middle" })
  await expectSetting("modulation_1_bypass", 1)
  await ring.click({ button: "middle" })
  await expectSetting("modulation_1_bypass", 0)
  await open()
  await pick("Make Bipolar")
  await open()
  await pick("Make Stereo")
  await open()
  assert(await menu.getByText("Make Mono").isVisible())
  assert(await menu.getByText("Make Unipolar").isVisible())
  await pick("Enter Value")
  await inner.locator("input.readout").fill("-0.375")
  await inner.locator("input.readout").press("Enter")
  await expectSetting("modulation_1_amount", -0.375)
  await expectSetting("modulation_1_stereo", 1)
  await expectSetting("modulation_1_bipolar", 1)
  await open()
  await pick("Learn MIDI Assignment")
  await inner.locator(".learn-cc").waitFor()
  await sendCC(73, 0)
  await expectSetting("modulation_1_amount", -1)
  await sendCC(73, 127)
  await expectSetting("modulation_1_amount", 1)
  await sendCC(74, 0)
  assert.equal(await ring.getAttribute("aria-valuenow"), "1")
  await open()
  await pick("Clear MIDI Assignment")
  await sendCC(73, 0)
  assert.equal(await ring.getAttribute("aria-valuenow"), "1")
  await open()
  await pick("Bypass")
  await open()
  await pick("Remove")
  await ring.waitFor({ state: "detached" })
  await source.dragTo(param("filter_1_cutoff"))
  await ring.waitFor()
  assert.match(await color(ring), /255, 179, 44/)
  for (const suffix of ["bypass", "bipolar", "stereo"]) await expectSetting("modulation_1_" + suffix, 0)
  await page.evaluate(() => {
    host.send({
      synth_version: "1.0.7",
      preset_name: "Orbit Lines",
      settings: {
        filter_1_on: 1,
        filter_2_on: 1,
        filter_fx_on: 1,
        reverb_on: 1,
        flanger_on: 1,
        modulation_1_amount: 0.5,
        modulation_2_amount: -0.2,
        modulation_3_amount: 0.24,
        modulation_4_amount: 0.3,
        modulations: [
          { source: "lfo_1", destination: "reverb_dry_wet" },
          { source: "lfo_2", destination: "osc_1_level" },
          { source: "lfo_3", destination: "filter_2_cutoff" },
          { source: "lfo_4", destination: "flanger_dry_wet" },
        ],
      },
    })
  })
  const other = inner.locator('[data-source="lfo_4"] .depth')
  await other.waitFor()
  assert.match(await color(other), /255, 216, 0/)
  assert.match(await color(ring), /141, 162, 255/)
  await inner.locator("nav").getByText("Effects").click()
  await open()
  const bounds = await ring.boundingBox()
  await page.screenshot({ path: "build/assignments.png" })
  await page.screenshot({
    path: "build/assignment-menu.png",
    clip: { x: bounds.x - 214, y: bounds.y - 98, width: 678, height: 434 },
  })
  await page.mouse.click(10, 10)
  await menu.waitFor({ state: "hidden" })
  await open(other)
  await pick("Remove")
  await other.waitFor({ state: "detached" })
  assert(await ring.isVisible())
  await source.dragTo(param("flanger_feedback"))
  const second = source.locator(".depth").nth(1)
  await second.waitFor()
  assert.match(await color(second), /255, 216, 0/)
  await second.press("Shift+F10")
  await menu.waitFor()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expectSetting("modulation_4_bypass", 1)
  await expectSetting("modulation_1_bypass", 0)
  await open(second)
  await pick("Learn MIDI Assignment")
  await inner.locator(".learn-cc").waitFor()
  await page.keyboard.press("Escape")
  await inner.locator(".learn-cc").waitFor({ state: "detached" })
  console.log(
    "PASS: assignment menus, destination colors, route state, removal, slot reuse and simulated MIDI CC learn/clear",
  )
}
