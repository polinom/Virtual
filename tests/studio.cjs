const assert = require("node:assert/strict")
module.exports = async (page) => {
  const click = async (text) => {
    const item = page.getByText(text, { exact: true }).first()
    await item.waitFor({ timeout: 3200 })
    await item.scrollIntoViewIfNeeded()
    const { x, y, width, height } = await item.boundingBox()
    await page.mouse.move(x + width / 2, y + height / 2)
    await page.waitForTimeout(85)
    await page.mouse.click(x + width / 2, y + height / 2)
    await page.waitForTimeout(240)
  }
  const pause = (ms) => page.waitForTimeout(ms)
  const gui = page.frameLocator('iframe[src*="wclap-frame"]').frameLocator("iframe")
  const peak = () =>
    page.evaluate(() =>
      Math.max(
        ...taps.map((t) => {
          const v = new Float32Array(t.fftSize)
          t.getFloatTimeDomainData(v)
          return Math.max(...v)
        }),
      ),
    )
  const checkPreset = async () => {
    if (await page.getByText("Not now", { exact: true }).isVisible()) await click("Not now")
    if (
      !(await page.getByText("Close UI", { exact: true }).isVisible()) &&
      !(await page.getByText("Open UI", { exact: true }).isVisible())
    )
      await page.mouse.click(395, 148)
    if (!(await page.getByText("Close UI", { exact: true }).isVisible())) await click("Open UI")
    await gui.locator("#name").getByText("Night Glass").waitFor()
    console.log("Reopened", await gui.locator("#name").innerText())
    const download = page.waitForEvent("download")
    await gui.locator("#download").click()
    await (await download).saveAs("build/reopened.vital")
    const fs = require("fs")
    assert(fs.readFileSync("build/reopened.vital").equals(fs.readFileSync("dist/Night Glass.vital")))
    await click("Close UI")
  }
  try {
    if (process.argv[2] === "bundle") {
      const chooser = page.waitForEvent("filechooser")
      await click("Open Bundle")
      await (await chooser).setFiles("build/Virtual.odb")
      await page.getByText("Add instrument", { exact: true }).first().waitFor({ timeout: 20000 })
      await pause(1000)
      await checkPreset()
      // Includes the whole Studio renderer and UI. The delta is a diagnostic,
      // not a per-plugin CPU meter or a performance assertion.
      const cdp = await page.context().browser().newBrowserCDPSession()
      const cpu = async () =>
        (await cdp.send("SystemInfo.getProcessInfo")).processInfo
          .filter((p) => p.type === "renderer")
          .reduce((s, p) => s + p.cpuTime, 0)
      const measure = async () => {
        const c = await cpu()
        const time = performance.now()
        await pause(3000)
        return (((await cpu()) - c) * 1000) / (performance.now() - time)
      }
      await pause(1200)
      const idle = await measure()
      await page.keyboard.press("Space")
      await pause(700)
      const volume = await peak()
      const playing = await measure()
      await page.keyboard.press("Space")
      console.log("Renderer CPU seconds per wall second", { idle, playing, volume })
      assert(volume > 0.001)
      console.log("PASS: imported .odb has identical preset and playable notes")
      return
    }
    await click("New Project")
    await click("Not now")
    await click("Add instrument")
    await pause(250)
    await click("WebCLAP")
    await pause(350)
    await click("Load Plugin")
    const chooser = page.waitForEvent("filechooser", { timeout: 4000 }).catch(() => null)
    await click("Import WebCLAP...")
    const dialog = await chooser
    if (!dialog) throw Error("file chooser unavailable")
    await dialog.setFiles("dist/Virtual.wclap.tar.gz")
    await pause(900)
    await click("Open UI")
    await pause(1000)
    await gui.locator(".knob").first().waitFor()
    if (process.argv[2] === "studio-catalog") {
      await gui.locator("#browse").click()
      const search = gui.locator("#search")
      for (const name of ["SEQ The Cube", "SCP Orbit"]) {
        await search.fill(name)
        const row = gui.locator('.patch[data-cloud="remote"]').filter({hasText:name}).first()
        await row.waitFor({timeout:20000})
        const title = await row.locator("b").textContent()
        await row.click()
        await gui.locator("#cloud-dialog .confirm").click()
        await gui.locator("#name").getByText(title,{exact:true}).waitFor({timeout:60000})
        await gui.getByLabel("Preview note 60",{exact:true}).hover()
        await page.mouse.down()
        await pause(900)
        const level = await peak()
        await page.mouse.up()
        console.log("Studio catalog",title,level)
        assert(Number.isFinite(level) && level > 0.00001)
      }
      await search.fill("")
      await page.screenshot({path:"build/studio-catalog.png"})
      return
    }
    if (process.env.VIRTUAL_TEST_PRESET) {
      const fs = require("node:fs")
      const path = process.env.VIRTUAL_TEST_PRESET
      const original = JSON.parse(fs.readFileSync(path, "utf8").replace(/\0$/, ""))
      await gui.locator("#options").click()
      const picker = page.waitForEvent("filechooser")
      await gui.locator("#add-files").click()
      await (await picker).setFiles(path)
      await gui.locator("#name").getByText(original.preset_name, { exact: true }).waitFor({ timeout: 20000 })
      const notice = gui.locator("#notice")
      if (await notice.isVisible()) {
        console.log(await notice.innerText())
        await notice.click()
      }
      await gui.getByLabel("Preview note 60", { exact: true }).hover()
      await page.mouse.down()
      await pause(750)
      const level = await peak()
      await page.mouse.up()
      assert(Number.isFinite(level) && level > 0.0001)
      await gui.locator("nav").getByText("Matrix").click()
      const download = page.waitForEvent("download")
      await gui.locator("#download").click()
      const exported = JSON.parse(fs.readFileSync(await (await download).path()))
      assert.deepEqual(exported.settings.sample, original.settings.sample)
      assert.deepEqual(exported.settings.wavetables, original.settings.wavetables)
      assert.deepEqual(exported.settings.modulations, original.settings.modulations)
      for (const [k, v] of Object.entries(original.settings))
        if (k.endsWith("_spectral_morph_type")) assert.equal(exported.settings[k], v)
      console.log(
        "PASS: local Studio import, preview and retained sample, wavetables, spectral modes and routing",
        level,
      )
      return
    }
    await gui.locator("#browse").click()
    const presets = gui.locator(".patch")
    assert.equal(await presets.count(), 12)
    const names = await presets.locator("b").allTextContents()
    for (const [index, name] of names.entries()) {
      await presets.nth(index).click()
      await gui.locator("#name").getByText(name, { exact: true }).waitFor()
      await gui.getByLabel("Preview note 60", { exact: true }).hover()
      await page.mouse.down()
      await pause(210)
      const level = await peak()
      await page.mouse.up()
      console.log(name, level)
      assert(level > 0.0001, name)
    }
    await page.mouse.move(55, 455)
    await page.screenshot({ path: "build/starter-studio.png" })
    await gui.locator("#dismiss").click()
    await gui.locator("#options").click()
    await gui.locator("#export-bank").click()
    await gui.locator("#bank-name").fill("Studio Round Trip")
    const bankDownload = page.waitForEvent("download")
    await gui.locator("#bank-submit").click()
    const archive = await bankDownload
    assert.equal(archive.suggestedFilename(), "Studio Round Trip.vitalbank")
    await gui.locator("#options").click()
    const bankPicker = page.waitForEvent("filechooser")
    await gui.locator("#import-bank").click()
    await (await bankPicker).setFiles(await archive.path())
    await gui.locator("#folders").getByText("Studio Round Trip", { exact: true }).waitFor()
    assert.equal(await presets.count(), 12)
    await gui.locator("#choices").getByText("Kiln", { exact: true }).click()
    await gui.locator("#name").getByText("Kiln", { exact: true }).waitFor()
    await gui.locator("#dismiss").click()
    console.log("PASS: export and import bank in Studio")
    await gui.locator("#file").setInputFiles("dist/Night Glass.vital")
    await gui.locator("#name").getByText("Night Glass").waitFor()
    await pause(900)
    await page.mouse.move(60, 500)
    await pause(250)
    await page.screenshot({ path: "build/plugin-studio.png" })
    const before = await peak()
    const key = gui.getByLabel("Preview note 69", { exact: true })
    await key.hover()
    await page.mouse.down()
    await pause(270)
    const held = await peak()
    await page.mouse.up()
    await pause(2600)
    const tail = await peak()
    console.log({ before, held, tail })
    assert(before === 0 && held > 0.001 && tail < 0.05 * held)
    await click("Close UI")
    await page.mouse.click(587, 151)
    await pause(350)
    const midi = page.waitForEvent("filechooser")
    await click("Import MIDI File...")
    await (await midi).setFiles("dist/Night Glass.mid")
    await pause(800)
    await page.keyboard.press("Space")
    await pause(850)
    const playback = await peak()
    console.log({ playback })
    assert(playback > 0.001, "No audio from the imported MIDI region")
    await page.keyboard.press("Space")
    await pause(300)
    await page.keyboard.press("ControlOrMeta+s")
    const name = page.getByPlaceholder("Enter a name")
    await name.fill("Virtual - Night Glass")
    await name.press("Enter")
    await pause(1200)
    console.log("Saved", page.url())
    await page.reload()
    await pause(1250)
    if (await page.getByText("Not now", { exact: true }).isVisible()) await click("Not now")
    if (
      (await page.getByText("Virtual - Night Glass", { exact: true }).first().isVisible()) &&
      !(await page.getByText("Add instrument", { exact: true }).isVisible())
    ) {
      await page.getByText("Virtual - Night Glass", { exact: true }).first().dblclick({ force: true })
      await page.getByText("Add instrument", { exact: true }).first().waitFor({ timeout: 20000 })
      await pause(1200)
    }
    await checkPreset()
    console.log("PASS: Studio audio and byte-identical preset after project save, reload and reopen")
    await page.mouse.click(35, 20)
    await pause(300)
    await click("Save Bundle File to Disk...")
    const bundle = page.waitForEvent("download")
    await click("Save")
    await (await bundle).saveAs("build/Virtual.odb")
  } finally {
    if (!process.env.VIRTUAL_TEST_PRESET) await page.screenshot({ path: "build/studio.png" })
  }
}
