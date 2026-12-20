const assert = require("node:assert/strict")
module.exports = async (page, inner) => {
  await page.setViewportSize({ width: 2050, height: 1200 })
  const sel = (s) => inner.locator(s)
  const tab = (i) => sel('[data-source="random_' + i + '"]')
  const chart = sel(".random-view")
  const level = sel('[data-param="osc_1_level"]').first()
  const read = () =>
    level.evaluate((el) => ({
      value: el.getAttribute("aria-valuenow"),
      pointer: getComputedStyle(el.querySelector(".face"), "::after").transform,
      arc: getComputedStyle(el.querySelector(".mod-arc")).backgroundImage,
    }))
  const image = () => chart.evaluate((c) => c.toDataURL())
  const colors = () =>
    chart.evaluate((c) => {
      const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data
      let green = 0,
        blue = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 170) continue
        if (pixels[i + 1] - pixels[i + 2] > 20) green++
        if (pixels[i + 2] - pixels[i + 1] > 20) blue++
      }
      return { green, blue }
    })
  await chart.evaluate(() => {
    window.framesSeen = []
    window.addEventListener("message", (e) => {
      if (e.data?.byteLength !== 2756 * 4) return
      const f = new Float32Array(e.data)
      if (f[0] === 12345)
        window.framesSeen.push([f[100], f[2752], f[101], f[2753], f[8], f[2688], f[9], f[2689]])
    })
  })
  const advance = async (n) => {
    await page.evaluate((n) => {
      host.render(n)
    }, n)
    await page.waitForTimeout(140)
    return chart.evaluate(() => window.framesSeen.splice(0))
  }
  for (const stereo of [0, 1]) {
    await page.evaluate((stereo) => {
      host.send({ capture: true })
      const doc = host.messages.at(-1).captured,
        s = doc.settings
      doc.preset_name = stereo ? "Stereo motion" : "Mono motion"
      Object.assign(s, {
        osc_1_level: 0.25,
        osc_1_pan: 0,
        osc_1_random_phase: 0,
        modulation_1_amount: 0.65,
        modulation_2_amount: 0.4,
        random_1_stereo: stereo,
        random_2_stereo: stereo,
        random_1_style: 0,
        random_2_style: 1,
        random_1_tempo: 9,
        random_2_tempo: 8,
      })
      s.modulations[0] = { source: "random_1", destination: "osc_1_level" }
      s.modulations[1] = { source: "random_2", destination: "osc_1_pan" }
      host.send(doc)
    }, stereo)
    await sel("#name")
      .getByText(stereo ? "Stereo motion" : "Mono motion")
      .waitFor()
    await tab(1).click()
    const base = await read()
    assert.equal(base.arc, "none")
    await page.evaluate(() => host.note(60, 0.8))
    const frames = await advance(112000)
    assert(frames.length >= 64)
    for (const i of [0, 2, 4, 6]) {
      const split = frames.some((f) => Math.abs(f[i] - f[i + 1]) > 0.001)
      assert.equal(split, !!stereo, "source / destination at " + i)
    }
    const current = await read()
    assert.equal(current.pointer, base.pointer)
    assert.equal(current.value, base.value)
    assert.match(current.arc, /conic-gradient/)
    const a = await colors()
    assert(a.green > 0)
    assert.equal(a.blue > 0, !!stereo)
    const graph = await image()
    await tab(2).click()
    const b = await colors()
    assert(b.green > 0)
    assert.equal(b.blue > 0, !!stereo)
    assert.notEqual(await image(), graph)
    await tab(1).click()
    assert.equal(await image(), graph)
    await advance(6500)
    const later = await read()
    assert.notEqual(later.arc, current.arc)
    assert.equal(later.pointer, base.pointer)
    if (stereo) {
      await page.mouse.move(10, 10)
      await page.screenshot({ path: "build/random-stereo.png" })
      await chart.screenshot({ path: "build/random-1.png" })
      await tab(2).click()
      await chart.screenshot({ path: "build/random-2.png" })
      await sel(".random-content").getByText("Stereo", { exact: true }).click()
      assert.equal((await colors()).blue, 0)
      await tab(1).click()
      assert((await colors()).blue > 0)
    }
    await page.evaluate(() => host.note(60))
    await advance(96000)
    assert.equal((await read()).arc, "none")
    assert.equal((await colors()).green, 0)
  }
  console.log(
    "PASS: RAND 1 and 2 stereo/mono source and destination channels, independent histories, fixed pointer and moving modulation arcs",
  )
}
