const assert = require("node:assert/strict")
module.exports = async (page, inner) => {
  const q = (s) => inner.locator(s)
  const click = (text) => inner.getByRole("button", { name: text, exact: true }).click({ timeout: 3000 })
  await click("Draw wavetable 1")
  await q(".we-wave").waitFor({ timeout: 3000 })
  await page.screenshot({ path: "build/waveedit.png" })
  const ready = async () => {
    await q(".wave-editor:not(.waiting)").waitFor({ timeout: 3000 })
    assert.equal(await q(".we-notice").textContent(), "")
  }
  const capture = () =>
    page.evaluate(() => {
      host.send({ capture: true })
      return host.messages.at(-1).captured.settings.wavetables[0]
    })
  const source = async () => (await capture()).groups[0].components[0].keyframes
  for (const s of [".we-wave", ".we-mag", ".we-phase"]) {
    const before = (await source())[0].wave_data
    const r = await q(s).boundingBox()
    await page.mouse.move(r.x + r.width * 0.05, r.y + r.height * 0.65)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width * 0.2, r.y + r.height * 0.8, { steps: 8 })
    await page.mouse.up()
    await ready()
    assert.notEqual((await source())[0].wave_data, before)
  }
  await q(".we-row").first().dblclick()
  await ready()
  assert.equal((await source()).length, 2)
  await inner.getByLabel("Add Modifier").first().selectOption({ label: "Wave Folder" })
  await ready()
  assert.equal((await capture()).groups[0].components.length, 2)
  await click("Undo table edit")
  await ready()
  assert.equal((await capture()).groups[0].components.length, 1)
  await click("Redo table edit")
  await ready()
  await inner.getByLabel("Add Source").first().selectOption({ label: "Sine" })
  await ready()
  assert.equal((await capture()).groups.length, 2)
  await page.screenshot({ path: "build/layers.png" })
  await q(".we-ruler").click()
  assert(
    await page.evaluate(() => {
      host.note(57, 0.85)
      const samples = host.render(8192)
      host.note(57)
      return samples.some((x) => Math.abs(x) > 0.001)
    }),
  )
  const action = async (name) => {
    await click("Wavetable menu")
    await click(name)
  }
  for (const [name, ext] of [
    ["Export Wavetable", "vitaltable"],
    ["Export to .wav File", "wav"],
  ]) {
    const dl = page.waitForEvent("download", { timeout: 5000 })
    await action(name)
    await (await dl).saveAs("build/edited." + ext)
  }
  const wav = require("fs").readFileSync("build/edited.wav")
  assert.equal(wav.toString("ascii", 0, 4), "RIFF")
  assert.equal(wav.length, 44 + 4096 * ((await source()).at(-1).position + 1))
  assert(wav.length >= 4140 && wav.subarray(44).some(Boolean))
  await action("Synthesize Preset to Table")
  await q(".we-name input").evaluate((el) => el.value)
  await page.waitForTimeout(250)
  await ready()
  assert.equal((await source()).length, 32)
  const picker = page.waitForEvent("filechooser")
  await action("Import Wavetable")
  await (await picker).setFiles("build/edited.vitaltable")
  await page.waitForTimeout(250)
  await ready()
  assert.equal((await capture()).groups.length, 2)
  await action("Save As Wavetable")
  await inner.getByLabel("Save table as").fill("Layered Tone")
  await q(".we-save button").last().click()
  await q(".we-notice").getByText("Saved to User · Layered Tone").waitFor({ timeout: 3000 })
  await q(".we-close").click()
  await page.reload()
  await q(".table-name").first().click()
  await q(".wt-name").getByText("Layered Tone", { exact: true }).waitFor({ timeout: 2000 })
  console.log(
    "PASS: waveform, harmonics, phase, keyframes, modifier, history, layers, exports and resynthesis",
  )
}
