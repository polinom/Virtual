const assert = require("node:assert/strict")
const path = require("node:path")
const fs = require("node:fs")

// Pass additional local .vitaltheme paths after "themes" to check real palettes.
module.exports = async (page, inner, files) => {
  const tab = name => inner.locator("nav").getByText(name, { exact: true }).click()
  const picker = inner.locator('select[aria-label="Theme"]')
  const choose = label => picker.selectOption({ label })
  const selected = () => picker.evaluate(s => s.selectedOptions[0].label)
  const css = (selector, key) => inner.locator(selector).first().evaluate(
    (el, k) => getComputedStyle(el).getPropertyValue(k).trim(), key)
  const load = async file => {
    const chooser = page.waitForEvent("filechooser")
    await choose("Load theme…")
    await (await chooser).setFiles(file)
  }
  const state = () => page.evaluate(() => {
    host.save()
    return new TextDecoder().decode(host.state)
  })
  const fixture = (name, data) => ({
    name: name + ".vitaltheme", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  })
  const palette = {
    colors: [{ 0: { r: 0, g: 0, b: 0, a: 1 } }, { 0: { r: 0.25, g: 0.2, b: 0, a: 1, h: 2 } }],
    color_map: { Global: { Background: 0, PanelBody: 0, LineColor: 1 }, Filter: { LineColor: -1 } },
  }
  await page.setViewportSize({ width: 1396, height: 814 })
  const before = await state()
  const original = await css("body", "background-color")
  await tab("Advanced")
  await load(fixture("Test", { palette, custom_shaders: "throw Error()" }))
  await inner.locator("body.themed").waitFor()
  assert.equal(await selected(), "Test")
  assert.equal(await css("body", "--LineColor"), "#806600ff")
  await load(fixture("Broken", { palette: { ...palette, colors: [] } }))
  await inner.locator("#notice").getByText(/Theme unchanged/).waitFor()
  assert.equal(await selected(), "Test")
  await inner.locator("#notice").click()
  await choose("Remove current theme")
  assert.equal(await selected(), "Default")
  assert.equal(await css("body", "background-color"), original)
  const names = []
  for (const [index, file] of files.entries()) {
    const name = path.basename(file, ".vitaltheme")
    const { palette: p } = JSON.parse(fs.readFileSync(file, "utf8"))
    const rgb = p.colors[p.color_map.Global.Background][0]
    const expected = "rgb(" + [rgb.r, rgb.g, rgb.b].map(c => Math.round(c * 255)).join(", ") + ")"
    await load(file)
    await picker.locator("option").filter({ hasText: name }).waitFor({ state: "attached" })
    assert.equal(await selected(), name)
    assert.equal(await css("body", "background-color"), expected)
    await page.screenshot({ path: "build/theme-" + index + "-advanced.png" })
    await tab("Voice")
    // The wavetable canvas is painted before it joins the DOM.
    const alpha = await inner.locator("canvas.wavetable").first().evaluate(c =>
      c.getContext("2d").getImageData(c.width / 4, 0.55 * c.height, 1, 1).data[3])
    const slot = p.color_map.Oscillator?.LineFillColor
    const fill = p.colors[slot >= 0 ? slot : p.color_map.Global.LineFillColor]
    if (fill?.style === 0) assert.ok(Math.abs(alpha - fill[0].a * 255) <= 1)
    console.log("Wave fill alpha", alpha, "oscillator and filter strokes",
      await css(".oscillator", "--LineColor"), await css(".filter-unit", "--LineColor"))
    await page.screenshot({ path: "build/theme-" + index + ".png" })
    await tab("Effects")
    await page.screenshot({ path: "build/theme-" + index + "-effects.png" })
    await tab("Matrix")
    await page.screenshot({ path: "build/theme-" + index + "-matrix.png" })
    await tab("Advanced")
    names.push(name)
    console.log("Imported", name, expected)
  }
  assert.ok(await state() === before, "Changing theme affected preset state")
  if (names.length) {
    await page.reload()
    await tab("Advanced")
    assert.equal(await selected(), names.at(-1))
    await choose(names[0])
    assert.equal(await selected(), names[0])
    await tab("Effects")
    for (const name of ["Chorus", "Delay", "Phaser", "Reverb"])
      await inner.locator(".effect-choice").getByText(name, { exact: true }).click()
    await page.evaluate(() => { host.note(60, 0.7); host.render(4800); host.note(60); host.render(4800) })
    await inner.locator('[data-effect="reverb"]').waitFor()
    await page.screenshot({ path: "build/theme-active-effects.png" })
    await tab("Advanced")
  }
  await choose("Midnight")
  assert.equal(await css("body", "background-color"), "rgb(21, 30, 44)")
  await choose("Default")
  assert.equal(await css("body", "background-color"), original)
  console.log("PASS: import, invalid palette rollback, removal, built-ins, preset isolation")
}
