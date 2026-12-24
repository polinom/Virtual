const assert = require("node:assert/strict")
const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path")
const studio = path.resolve(process.env.OPENDAW ?? "..", "packages/app/studio")
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost")
  let rel
  try {
    rel = decodeURIComponent(url.pathname).slice(1)
  } catch {
    return res.writeHead(400).end()
  }
  if (rel.includes("..")) return res.writeHead(400).end()
  const base = ["wclap-frame.html", "wclap-sw.js"].includes(rel)
    ? studio + "/public"
    : rel.match(/^(tests\/(browser\.html|host\.mjs)|build\/(bridge.mjs|Virtual.wclap\/[\w.]+))$/)
      ? process.cwd()
      : studio + "/dist"
  if (!rel || !path.extname(rel)) rel = "index.html"
  const file = path.join(base, rel)
  res.setHeader("Cross-Origin-Embedder-Policy", "require-corp")
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin")
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Content-Type", mime[path.extname(file)] || "application/octet-stream")
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end()
  fs.createReadStream(file).pipe(res)
})
const { chromium } = require("playwright")
server.listen(0, "127.0.0.1", async () => {
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--mute-audio", "--disable-background-networking"],
  })
  try {
    const url = "http://127.0.0.1:" + server.address().port
    const page = await browser.newPage({ viewport: { width: 1090, height: 696 } })
    await page.route("**/*", (r) =>
      r
        .request()
        .url()
        .startsWith(url + "/") || r.request().url().startsWith("blob:")
        ? r.continue()
        : r.abort(),
    )
    const liveCatalog = ["catalog", "studio-catalog"].includes(process.argv[2])
    await page.route("https://d2nc3t8oyw41ej.cloudfront.net/catalog/public/**", r =>
      liveCatalog ? r.continue() : r.fulfill({
        headers: { "Access-Control-Allow-Origin": "*" }, json: {version:1,banks:[]},
      }))
    await page.route("https://assets.opendaw.studio/{samples,soundfonts,wclaps}/index.json*", (r) =>
      r.fulfill({
        status: 200,
        headers: { "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin" },
        json: { version: 1, folders: [] },
      }),
    )
    page.on("pageerror", (e) => {
      console.error(e)
      process.exitCode = 1
    })
    page.on("console", (m) => {
      if (
        !m.text().includes("net::ERR_FAILED") &&
        (["warning", "error"].includes(m.type()) ||
          /wclap|wasm|loading project|exception|closed|fatal/i.test(m.text()))
      )
        console.log(m.text().slice(0, 240))
    })
    page.setDefaultTimeout(6000)
    if (["studio", "bundle", "studio-catalog"].includes(process.argv[2])) {
      await page.setViewportSize({ width: 1480, height: 930 })
      await page.addInitScript(() => {
        delete window.showOpenFilePicker
        delete window.showSaveFilePicker
        const connect = AudioNode.prototype.connect
        window.taps = []
        AudioNode.prototype.connect = function (to, ...rest) {
          if (to === this.context.destination && this.context instanceof AudioContext) {
            const meter = this.context.createAnalyser()
            meter.fftSize = 4096
            window.taps.push(meter)
            connect.call(this, meter)
          }
          return connect.call(this, to, ...rest)
        }
      })
      await page.goto(url + "/create")
      await page.waitForTimeout(1100)
      await require("./studio.cjs")(page)
      return
    }
    if (process.argv[2] === "assignments") {
      // Emulate the Web MIDI input device only. The editor and Wasm bridge run unchanged.
      await page.addInitScript(() => {
        const input = { id: "test", state: "connected" }
        window.sendCC = (cc, value) =>
          input.onmidimessage?.({ currentTarget: input, data: [0xb0, cc, value] })
        Object.defineProperty(navigator, "requestMIDIAccess", {
          value: async () => ({ inputs: new Map([[input.id, input]]) }),
        })
      })
    }
    await page.goto(url + "/tests/browser.html")
    const inner = page.frameLocator("iframe").frameLocator("iframe")
    await inner.locator("#keys button").first().waitFor()
    await inner.locator(".knob").first().waitFor()
    await page.screenshot({ path: "build/editor.png" })
    if (process.argv[2] === "themes") return await require("./themes.cjs")(page, inner, process.argv.slice(3))
    if (process.argv[2] === "catalog") return await require("./catalog.cjs")(page, inner)
    if (process.argv[2] === "feedback") {
      const wave = inner.locator("canvas.wavetable").first()
      for (const selector of [".oscillator.is-off", ".filter-unit.is-off"]) {
        const knob = inner.locator(selector + " .knob").first()
        const appearance = () => knob.evaluate(el => [getComputedStyle(el.querySelector("span")).color,
          ...Array.from(el.closest(".is-off").children, n => getComputedStyle(n).opacity)])
        const before = await appearance()
        await knob.hover({timeout: 3000})
        await page.waitForTimeout(300)
        assert.deepEqual(await appearance(), before)
      }
      const move = async node => {
        const r = await node.boundingBox()
        await page.mouse.move(r.x+r.width/2, r.y+r.height/2, {steps: 5})
      }
      const lfo = inner.locator('[data-source="lfo_1"]')
      await move(lfo)
      await page.mouse.down()
      await move(wave)
      assert(await inner.locator(".knob.assignable").count() > 5)
      assert(await wave.evaluate(c => c.matches(".assignable.drop")))
      await page.screenshot({path:"build/targets.png"})
      await page.mouse.up()
      await lfo.locator(".depth").first().waitFor({timeout:3000})
      assert.equal(await inner.locator(".assignable").count(), 0)
      await page.mouse.move(1,1)
      const advance = async () => {
        await page.evaluate(() => host.render(18000))
        await page.waitForTimeout(220)
      }
      const checkKnob = async k => {
        const arcs = await inner.locator('.knob[data-param="' + k + '"]').first().evaluate(el =>
          [".mod-arc", ".right-arc"].map(s => getComputedStyle(el.querySelector(s)).backgroundImage))
        assert(arcs[0].includes("29, 233, 182") && arcs[1].includes("64, 196, 255"), arcs.join("/"))
      }
      for (const source of ["lfo_1", "random_1"]) {
        await page.evaluate(async source => {
          const {tables} = await import("/build/Virtual.wclap/tones.js")
          host.send({synth_version:"1.5.5",preset_name:source,settings:{
            osc_1_view_2d:0, osc_1_on:1, osc_1_random_phase:0, osc_1_wave_frame:20, osc_1_level:0.2,
            lfo_1_stereo:0.35, random_1_stereo:1, random_1_tempo:9, delay_on:1, delay_filter_cutoff:28,
            modulation_1_amount:0.8, modulation_2_amount:0.65, modulation_3_amount:0.4,
            modulations:["osc_1_wave_frame","osc_1_level","delay_filter_cutoff"].map(destination=>({source,destination})),
            wavetables:[tables[4].make()]
          }})
          host.note(60,0.85)
          host.render(6000)
        },source)
        await inner.locator("#name").getByText(source).waitFor({timeout:3000})
        await advance()
        await checkKnob("osc_1_level")
        // Independent random channels can briefly coincide.
        const readPositions = () => inner.locator(".track.vertical").first().evaluate(el =>
          ["--left","--right"].map(k=>parseFloat(el.style.getPropertyValue(k))))
        let positions = await readPositions()
        for (let i=0; i<6 && Math.abs(positions[0]-positions[1])<0.04; i++) {
          await advance()
          positions = await readPositions()
        }
        assert(Math.abs(positions[0]-positions[1])>0.001,positions.join("/"))
        const colors = await wave.evaluate(c => {
          const px = c.getContext("2d").getImageData(0,0,c.width,c.height).data
          let blue=0, green=0
          for(let i=0;i<px.length;i+=4) if(px[i]<90 && px[i+3]>170) {
            if(px[i+1]>215 && px[i+2]<205) green++
            if(px[i+1]>160 && px[i+2]>230) blue++
          }
          return [blue,green]
        })
        assert(colors.every(n=>n>5),colors.join("/"))
        await page.screenshot({path:"build/feedback.png"})
        await inner.locator("nav").getByText("Effects").click()
        await advance()
        await checkKnob("delay_filter_cutoff")
        await inner.locator("nav").getByText("Voice").click()
        await page.evaluate(()=>host.note(60))
        console.log("PASS: disabled hover, drag feedback, stereo wave, knob and delay",source)
      }
      return
    }
    if (process.argv[2] === "stereo") {
      const filter = inner.locator('canvas[data-drop-param="filter_1_cutoff"]')
      const curve = inner.locator(".shape .curve")
      for (const source of ["lfo_1", "random_1", "random_2", "stereo"]) {
        await page.evaluate((source) => {
          host.send({ synth_version: "1.5.5", preset_name: source, settings: {
            osc_1_random_phase: 0, osc_1_destination: 0, filter_1_on: 1, filter_1_cutoff: 63,
            filter_1_resonance: 0.5, random_1_tempo: 9, random_2_tempo: 8,
          } })
          host.note(60, 0.85)
          host.render(6000)
        }, source)
        await inner.locator("#name").getByText(source).waitFor({ timeout: 3000 })
        const tab = inner.locator('[data-source="' + source + '"]')
        await tab.dragTo(filter, { timeout: 3000 })
        await tab.locator(".depth").first().waitFor({ timeout: 3000 })
        const advance = async () => {
          const diff = await page.evaluate(() => {
            host.render(24000)
            let diff = 0
            for (let n = 0; n < 64; n++) {
              host.process(128)
              for (let i = 0; i < 128; i++) diff += (host.left[i] - host.right[i]) ** 2
            }
            return diff
          })
          await page.waitForTimeout(150)
          return diff
        }
        if (source !== "stereo") {
          assert.equal(await advance(), 0)
          if (source === "lfo_1") {
            await inner.locator('[data-param="lfo_1_stereo"]').dblclick()
            await inner.locator("input.readout").fill("0.35")
            await inner.locator("input.readout").press("Enter")
          } else {
            await tab.click()
            await inner.locator(".random-content .switch").filter({ hasText: "Stereo" }).click({ timeout: 3000 })
          }
        }
        if (source !== "stereo") await page.waitForFunction(source => {
          host.send({ capture: true })
          return host.messages.at(-1).captured.settings[source + "_stereo"] > 0
        }, source, { timeout: 3000 })
        const delta = await advance()
        assert(delta > 0.001, source + " did not produce stereo audio")
        if (source === "lfo_1") {
          const phases = await curve.evaluate(el => [el.classList.contains("split-phase"),
            ...["--position", "--right-position"].map(k => parseFloat(el.style.getPropertyValue(k)))])
          assert(phases[0] && Math.abs(phases[1] - phases[2]) > 30)
        }
        const overlay = await filter.evaluate(c => {
          const pixels = c.getContext("2d").getImageData(0, 0, c.width, c.height).data
          for (let i = 0; i < pixels.length; i += 4)
            if (pixels[i+1] > 195 && pixels[i+2] > 115 && pixels[i+3] > 200) return true
          return false
        })
        assert(overlay, source + " missing second curve")
        await page.screenshot({ path: "build/split-" + source + ".png" })
        await page.evaluate(() => host.note(60))
        console.log("PASS: held note, filter drop, stereo audio and overlay", source)
      }
      return
    }
    if (process.argv[2] === "values") {
      const param = k => inner.locator('[data-param="' + k + '"]').first()
      const level = param("osc_1_level")
      await level.hover()
      const tip = inner.locator("output.readout")
      await tip.waitFor({ timeout: 3000 })
      assert.equal(await tip.textContent(), "50%")
      await page.screenshot({ path: "build/values.png" })
      await level.dblclick()
      const input = inner.locator("input.readout")
      await input.fill("invalid")
      await input.press("Enter")
      assert.equal(await input.getAttribute("aria-invalid"), "true")
      await input.fill("25%")
      await input.press("Enter")
      assert.equal(await level.getAttribute("aria-valuenow"), "0.5")
      await level.dblclick()
      await input.fill("70%")
      await input.press("Escape")
      assert.equal(await level.getAttribute("aria-valuenow"), "0.5")
      const attack = param("env_1_attack")
      await attack.dblclick()
      await input.fill("0.5 s")
      await input.press("Enter")
      assert.equal(await attack.getAttribute("aria-valuetext"), "500 ms")
      const morph = inner.locator('select:has(option:text-is("Spectral Phaser"))').first()
      for (const label of ["Data Compress", "Spectral Flanger", "Spectral Phaser", "Spectral Contrast"])
        await morph.selectOption({ label }, { timeout: 3000 })
      return
    }
    if (process.argv[2] === "ramps") {
      await page.evaluate(() => {
        host.send({ capture: true })
        const doc = host.messages.at(-1).captured
        doc.preset_name = "Ramp test"
        doc.settings.modulations[0] = { source: "macro_control_1", destination: "osc_1_level" }
        doc.settings.modulation_1_amount = 0.5
        doc.settings.macro_control_1 = 0
        host.send(doc)
      })
      await inner.locator("#name").getByText("Ramp test").waitFor()
      await inner.locator("nav").getByText("Matrix").click()
      for (const [direction, seconds] of [["up", "0.5"], ["down", "0.25"]]) {
        const node = inner.locator('[data-param="modulation_1_ramp_' + direction + '"]')
        assert.equal(await node.getAttribute("aria-valuetext"), "Off")
        await node.press("Enter")
        const input = inner.locator("input.readout")
        await input.fill(seconds)
        await input.press("Enter")
        assert.equal(await node.getAttribute("aria-valuetext"), seconds + " s")
      }
      await page.evaluate(() => {
        host.note(60, 0.8)
        const id = host.messages.findLast(m => m.params).params.find(([key]) => key === "macro_control_1")[1]
        host.set(id, 1)
        host.render(12000)
      })
      await inner.locator(".remap .curve.playing").waitFor({ timeout: 3000 })
      const position = await inner.locator(".remap .curve").evaluate(n => n.style.getPropertyValue("--position"))
      assert(Math.abs(parseFloat(position) - 50) < 8, position)
      await inner.locator(".remap").screenshot({ path: "build/ramps.png" })
      return
    }
    if (process.argv[2] === "eq") {
      await page.evaluate(() => {
        host.send({ capture: true })
        const doc = host.messages.at(-1).captured
        doc.preset_name = "EQ test"
        Object.assign(doc.settings, {
          eq_on: 1,
          eq_low_mode: 1,
          eq_low_cutoff: 49,
          eq_low_gain: 5,
          eq_band_gain: -8,
          eq_high_gain: -15,
          eq_high_cutoff: 136,
        })
        host.send(doc)
      })
      await inner.locator("#name").getByText("EQ test").waitFor()
      await inner.locator("nav").getByText("Effects").click()
      const eq = inner.locator('[data-effect="eq"].effect')
      await eq.screenshot({ path: "build/eq.png" })
      const chart = eq.locator(".eq-curve")
      assert.equal(
        await chart.evaluate((node) => {
          const r = node.getBoundingClientRect()
          return [...node.querySelectorAll(".point")].every((dot) => {
            const b = dot.getBoundingClientRect()
            return b.left >= r.left && b.right <= r.right && b.top >= r.top && b.bottom <= r.bottom
          })
        }),
        true,
      )
      const curve = () => chart.locator("canvas").evaluate((c) => c.toDataURL())
      const before = await curve()
      await eq.locator(".switch").first().click()
      assert.ok(before !== (await curve()))
      return
    }
    if (process.argv[2] === "assignments") return await require("./assignments.cjs")(page, inner)
    if (process.argv[2] === "spectrum") {
      if (process.env.TEST_PRESET) {
        await inner.locator("#file").setInputFiles(process.env.TEST_PRESET)
        await page.waitForTimeout(650)
      }
      await inner.locator("nav").getByText("Advanced").click()
      await page.evaluate(() => host.note(36, 0.85))
      for (let i = 0; i < 18; i++) {
        await page.evaluate(() => {
          host.render(1600)
        })
        await page.waitForTimeout(33)
      }
      const scope = inner.locator(".analysis-wave")
      const result = await scope.evaluate((c) => c.audio.map((a) => a.filter((x) => x !== 0).length))
      assert(result.every((n) => n > 16000))
      console.log("Stereo history", result, await inner.locator("#name").textContent())
      await page.screenshot({ path: "build/spectrum.png" })
      const fft = inner.locator(".analysis-spectrum")
      await fft.screenshot({ path: "build/fft.png" })
      await scope.locator("..").screenshot({ path: "build/analysis-playing.png" })
      if (!process.env.TEST_PRESET) {
        // Init at MIDI 36, 48 kHz. The scope decimates 2:1 and spans one full
        // fundamental plus part of the next. Its gain must stay at unity.
        const check = await scope.evaluate((c) => {
          const start = c.audio[1].length - c.pending.age
          const levels = c.levels[0]
          return {
            age: c.pending.age,
            peakHz: 9.2 * (21000 / 9.2) ** (levels.indexOf(Math.max(...levels)) / (levels.length - 1)),
            matches: c.wave.every((y, i) => Math.abs(1 - 2 * y - c.audio[1][start + 2 * i]) < 1e-6),
          }
        })
        assert.ok(check.age >= 1467 && check.age <= 2937 && check.matches, JSON.stringify(check))
        assert.ok(Math.abs(check.peakHz - 65.41) < 4, JSON.stringify(check))
        const hasTrace = () => fft.evaluate((c) =>
          c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v) => v !== 0))
        assert.ok(await hasTrace())
        await page.evaluate(() => {
          host.note(36)
          host.render(96000)
        })
        await scope.evaluate(async (c) => {
          const deadline = performance.now() + 4000
          while (c.queued || c.pending.active) {
            if (performance.now() > deadline) throw Error("Analysis did not settle")
            await new Promise(requestAnimationFrame)
          }
        })
        assert.ok(await scope.evaluate((c) => c.wave.every((y) => y === 0.5)))
        assert.equal(await hasTrace(), false, "No false line at the spectrum floor")
        assert.ok(await fft.evaluate((c) => getComputedStyle(c).backgroundImage.startsWith("linear-gradient")))
        await scope.locator("..").screenshot({ path: "build/analysis-idle.png" })
        console.log("PASS: note-locked sweep, gain, spectrum peak and silence", check)
      }
      return
    }
    if (process.argv[2] === "osc-dimming") {
      const rows = inner.locator(".oscillator:not(.sampler)")
      const opacity = (row) => row.evaluate((el) => getComputedStyle(el).opacity)
      await inner.locator("#browse").click()
      await inner.locator(".patch b").getByText("Star Relay", { exact: true }).click()
      await inner.locator("#name").getByText("Star Relay").waitFor()
      await inner.locator("#dismiss").click()
      for (let i = 0; i < 3; i++) {
        const row = rows.nth(i)
        const power = row.locator(".power")
        if ((await power.getAttribute("aria-pressed")) === "false") await power.click()
        await power.click()
        assert.equal(await opacity(row), "0.24")
        await row.locator("canvas.wavetable").hover()
        assert.equal(await opacity(row), "0.24")
        await power.click()
        assert.equal(await opacity(row), "1")
        if (i > 0) await power.click()
      }
      await page.screenshot({ path: "build/osc-dimming.png" })
      console.log("PASS: all oscillator rows remain dim on hover and focus, and restore on activation")
      return
    }
    if (process.argv[2] === "dimming") {
      await inner.locator("nav").getByText("Advanced").click()
      const states = () => inner.locator(".adv-box > .stack").evaluateAll((nodes) =>
        nodes.map((node) => Number(getComputedStyle(node).opacity)),
      )
      assert.deepEqual(await states(), [1, 0.3, 0.3, 0.3, 0.3, 0.3])
      await page.evaluate(() => {
        host.send({ capture: true })
        const doc = host.messages.at(-1).captured
        doc.preset_name = "Unison test"
        Object.assign(doc.settings, {
          osc_1_unison_voices: 2,
          osc_2_unison_voices: 6,
          osc_3_on: 1,
        })
        host.send(doc)
      })
      await inner.locator("#name").getByText("Unison test").waitFor()
      await inner.locator(".adv-box").nth(3).hover()
      assert.deepEqual(await states(), [1, 1, 0.3, 0.3, 1, 0.3])
      console.log("PASS: oscillator power and single vs multiple unison voices")
      return
    }
    if (process.argv[2] === "motion") {
      await page.evaluate(() => {
        host.send({ capture: true })
        const doc = host.messages.at(-1).captured,
          s = doc.settings
        doc.preset_name = "Spread study"
        Object.assign(s, {
          osc_1_unison_voices: 8,
          osc_1_wave_frame: 50,
          osc_1_pan: -0.35,
          osc_1_spectral_morph_amount: 0.2,
          osc_1_distortion_amount: 0.2,
          modulation_1_amount: 0.35,
        })
        s.modulations[0] = { source: "lfo_1", destination: "osc_1_wave_frame" }
        host.send(doc)
      })
      await inner.locator("#name").getByText("Spread study").waitFor()
      await inner.locator("nav").getByText("Advanced").click()
      const chart = inner.locator("canvas.voices").first()
      const rows = () =>
        chart.evaluate((c) =>
          [20, 54, 88].map((y) =>
            Array.from(c.getContext("2d").getImageData(0, y, c.width, 1).data)
              .filter((v, i) => i % 4 === 3 && v)
              .join(","),
          ),
        )
      for (const [i, key] of ["frame_spread", "spectral_morph_spread", "distortion_spread"].entries()) {
        const before = await rows()
        const r = await inner
          .locator('[data-param="osc_1_' + key + '"]')
          .first()
          .boundingBox()
        await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
        await page.mouse.down()
        await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2 - 25, { steps: 4 })
        await page.mouse.up()
        const after = await rows()
        assert(after[i].length > before[i].length, key)
      }
      await chart.evaluate(() => {
        window.stereoFrames = 0
        window.addEventListener("message", (e) => {
          if (e.data?.byteLength !== 5197 * 4) return
          const a = new Float32Array(e.data)
          if (a.subarray(640, 2688).some((x, i) => Math.abs(x - a[3148 + i]) > 0.0001)) window.stereoFrames++
        })
      })
      const image = () => chart.evaluate((c) => c.toDataURL())
      await page.evaluate(() => {
        host.note(60, 0.8)
        host.render(9600)
      })
      await page.waitForTimeout(250)
      const a = await image()
      await page.evaluate(() => {
        host.render(9600)
      })
      await page.waitForTimeout(250)
      assert.notEqual(await image(), a)
      const count = await chart.evaluate(() => window.stereoFrames)
      assert(count >= 21, count)
      await page.screenshot({ path: "build/motion.png" })
      console.log("PASS: three spread rows, moving LFO, stereo frames", count)
      return
    }
    if (process.argv[2] === "browse") {
      for (const [width, height] of [
        [1368, 874],
        [1090, 635],
      ]) {
        await page.setViewportSize({ width, height })
        let reference
        for (const tab of ["Voice", "Effects", "Matrix", "Advanced"]) {
          await inner.locator("nav").getByText(tab, { exact: true }).click()
          for (const viaMenu of [true, false]) {
            if (viaMenu) await inner.locator("#options").click()
            await inner.locator(viaMenu ? "#menu-browse" : "#name").click()
            await inner.locator("#bank").waitFor()
            if (width === 1368 && tab === "Advanced" && viaMenu)
              await page.screenshot({ path: "build/browse.png" })
            const layout = await inner.locator("body").evaluate((body) =>
              ["#bank", "#catalog", "#filters", "aside", "#keys"].map((selector) => {
                const { x, y, width, height } = body.querySelector(selector).getBoundingClientRect()
                return [x, y, width, height]
              }),
            )
            reference ??= layout
            assert.deepEqual(layout, reference, tab + (viaMenu ? " menu" : " title"))
            assert(layout[0][3] > height * 0.8)
            assert(layout[4][1] >= layout[0][1] + layout[0][3])
            assert(await inner.locator("article").isHidden())
            await inner.locator("#dismiss").click()
            assert(await inner.locator("article." + tab.toLowerCase()).isVisible())
          }
        }
      }
      console.log("PASS: matching preset browser layout from menu and title across four tabs and two sizes")
      return
    }
    if (process.argv[2] === "waveedit") return await require("./waveedit.cjs")(page, inner)
    if (process.argv[2] === "random") return await require("./random.cjs")(page, inner)
    if (process.argv[2] === "effects") return await require("./effects.cjs")(page, inner)
    if (process.argv[2] === "banks") return await require("./banks.cjs")(page, inner)
    if (process.argv[2] === "filters") {
      for (const [slot, sounds] of [
        [0, ["Sine", "Saw", "Triangle"]],
        [1, ["Square", "Sine", "Pulse Width"]],
        [2, ["Saw", "Triangle", "Square"]],
        [3, ["Rose Dust", "Pink Noise", "Brown Noise", "Blowing Air", "Wind Gusts", "Heavy Rain", "Car Engine Rev", "Choir Ooh"]],
      ]) {
        const title = inner.locator(".table-name").nth(slot)
        await title.click()
        for (const name of sounds) {
          await inner.locator(".wt-name").getByText(name, { exact: true }).click()
          await title.getByText(name, { exact: true }).waitFor({ timeout: 2000 })
          assert(await inner.locator(".table-picker").isVisible())
        }
        await page.keyboard.press("Escape")
        const doc = await page.evaluate(() => {
          host.send({ capture: true })
          return host.messages.at(-1).captured.settings
        })
        assert.equal(slot === 3 ? doc.sample.name : doc.wavetables[slot].name, sounds.at(-1))
      }
      console.log("PASS: three selections without reopening in all four browsers")
      await page.setViewportSize({ width: 1536, height: 904 })
      const filter = inner.locator(".filter-unit"),
        first = filter.first(),
        second = filter.last()
      await first.locator(".power").click()
      await second.locator(".power").click()
      await second.locator(".filter-name").click()
      await inner.locator(".filter-picker").getByText("Formant", { exact: true }).click()
      await inner.locator(".filter-picker").getByText("AOIE", { exact: true }).click()
      const spread = second.locator('[data-param="filter_2_formant_spread"]')
      await spread.waitFor()
      assert.equal(await second.locator('[data-param="filter_2_keytrack"]').count(), 0)
      const shape = (box) => box.locator(".response").evaluate((c) => c.toDataURL())
      const before = await shape(second)
      await spread.press("End")
      assert.notEqual(await shape(second), before)
      await spread.dblclick({ modifiers: ["Shift"] })
      await spread.click({ button: "right" })
      const numeric = inner.locator("input.readout")
      await numeric.fill("-20")
      await numeric.press("Enter")
      assert.equal(await spread.getAttribute("aria-valuetext"), "-20%")
      await second.locator('[data-param="filter_2_formant_x"]').press("Home")
      for (const name of ["OSC2", "OSC3", "SMP", "FIL1"])
        await second.locator(".routing").getByText(name, { exact: true }).click()
      const keytrack = first.locator('[data-param="filter_1_keytrack"]')
      const waitParam = (key, v) =>
        page.waitForFunction(
          ([key, v]) => {
            host.send({ capture: true })
            return host.messages.at(-1).captured.settings[key] === v
          },
          [key, v],
          { timeout: 3000, polling: 75 },
        )
      await keytrack.press("End")
      await waitParam("filter_1_keytrack", 1)
      const base = await shape(first)
      await page.evaluate(() => {
        host.note(72, 0.85)
        host.render(16384)
      })
      await inner.locator(".key.sounding").waitFor()
      await page.waitForTimeout(120)
      const high = await shape(first)
      assert(base !== high, "Key tracking should move the filter response")
      await keytrack.press("Home")
      await waitParam("filter_1_keytrack", -1)
      await page.evaluate(() => {
        host.render(8192)
      })
      await page.waitForTimeout(120)
      const low = await shape(first)
      assert(low !== high && low !== base)
      const settings = () =>
        page.evaluate(() => {
          host.send({ capture: true })
          return host.messages.at(-1).captured.settings
        })
      assert.equal((await settings()).filter_1_cutoff, 60)
      await page.mouse.move(10, 10)
      await page.waitForTimeout(800)
      await page.screenshot({ path: "build/filters.png" })
      await page.evaluate(() => {
        host.note(72)
        host.render(48000)
      })
      await second.locator(".split-menu").click()
      const slider = inner.locator(".split-panel input")
      await slider.press("End")
      await inner.locator(".split-panel").waitFor({ state: "detached", timeout: 3000 })
      const doc = await settings()
      assert.equal(doc.modulations[0].destination, "filter_2_formant_transpose")
      assert.equal(doc.modulation_1_amount, 1)
      await second.locator(".split-menu").click()
      await page.screenshot({ path: "build/stereo-spread.png" })
      await slider.press("Home", { timeout: 3000 })
      assert.equal(await slider.inputValue(), "-100")
      await waitParam("modulation_1_amount", -1)
      await inner.locator(".split-panel").getByText("Center").click()
      await waitParam("modulation_1_amount", 0)
      assert.equal((await settings()).filter_2_formant_spread, doc.filter_2_formant_spread)
      console.log("PASS: key tracking, formant spread, independent stereo offsets and recall")
      return
    }
    if (process.argv[2] === "gestures") return await require("./gestures.cjs")(page, inner)
    if (process.argv[2] === "panels") {
      await page.setViewportSize({ width: 1536, height: 904 })
      const tab = (name) => inner.locator("nav").getByText(name, { exact: true }).click()
      const capture = async (name) => {
        await page.mouse.move(10, 10)
        await page.waitForTimeout(160)
        await page.screenshot({ path: "build/" + name + ".png" })
      }
      const render = () =>
        page.evaluate(() => {
          host.render(4800)
        })
      await inner.locator(".dots").first().click()
      await inner.locator(".quantize button").first().click()
      await inner.getByText("Global Snap").click()
      await page.keyboard.press("Escape")
      await inner.locator('[data-param="osc_1_unison_voices"]').press("End")
      assert.equal(await inner.locator(".mini-voices").first().getAttribute("data-voices"), "16")
      await inner.locator(".filter-head .power").last().click()
      await inner.locator(".filter-name").last().click()
      await inner.locator(".filter-picker").getByText("Comb", { exact: true }).click()
      await inner.locator(".filter-picker").getByText("Low High Flange+", { exact: true }).click()
      await inner.locator(".filter-name").last().click()
      await capture("comb")
      await page.keyboard.press("Escape")
      await tab("Effects")
      await inner.locator(".effect-choice").nth(2).click()
      await inner.locator(".repeats").waitFor()
      await capture("delay")
      await tab("Voice")
      if (process.env.TEST_PRESET) {
        await inner.locator("#file").setInputFiles(process.env.TEST_PRESET)
        await page.waitForTimeout(600)
        assert(await inner.locator("#notice").isHidden())
        assert.equal(await inner.locator(".osc-right select").first().inputValue(), "13")
      }
      await page.evaluate(() => host.note(60, 0.8))
      await render()
      await inner.locator(".envelope.playing").waitFor()
      await inner.locator(".key.sounding").waitFor()
      await capture("playing")
      if (process.env.TEST_PRESET) {
        const knob = inner.locator('[data-param="osc_1_spectral_morph_amount"]').first()
        const base = await knob.getAttribute("aria-valuenow")
        const pointer = () =>
          knob.evaluate((el) => getComputedStyle(el.querySelector(".face"), "::after").transform)
        const initial = await pointer()
        const before = await knob.getAttribute("style")
        await render()
        await page.waitForTimeout(180)
        assert.notEqual(await knob.getAttribute("style"), before)
        assert.equal(await pointer(), initial)
        assert.equal(await knob.getAttribute("aria-valuenow"), base)
      }
      await tab("Advanced")
      await render()
      await capture("advanced")
      assert.equal(await inner.locator(".adv-row").count(), 3)
      await inner.getByText("4× (High CPU)").click()
      await render()
      await inner.getByText("2× (Recommended)").click()
      await page.evaluate(() => host.note(60))
      await render()
      await tab("Voice")
      await inner.locator(".table-name").first().click()
      await inner.getByText("Add files").waitFor()
      for (const [key, selector] of [
        ["TEST_TABLE", ".table-name"],
        ["TEST_SAMPLE", ".sampler .table-name"],
      ]) {
        const file = process.env[key]
        if (!file) continue
        if (key === "TEST_SAMPLE") await inner.locator(selector).click()
        const picker = page.waitForEvent("filechooser")
        await inner.getByText("Add files").click()
        await (await picker).setFiles(file)
        await inner.locator(selector).first().getByText(path.parse(file).name, { exact: true }).waitFor()
      }
      console.log("PASS: pitch snap, unison, filter picker, delay, live notes, Advanced, oversampling")
      return
    }
    if (process.argv[2] === "design") {
      await page.setViewportSize({ width: 1536, height: 904 })
      await page.waitForTimeout(150)
      for (const i of [1, 2, 3, 4, 5]) await inner.locator("article .power").nth(i).click()
      await page.mouse.move(12, 20)
      await page.screenshot({ path: "build/voice.png" })
      await inner.locator(".table-name").first().click()
      await inner.getByText("Prism Fold", { exact: true }).click()
      await page.waitForTimeout(300)
      await page.keyboard.press("Escape")
      await inner.locator(".view-mode").first().click()
      await inner.locator(".table-name").first().click()
      await page.screenshot({ path: "build/tables.png" })
      await page.keyboard.press("Escape")
      await inner.locator("nav").getByText("Effects").click()
      for (const i of [8, 7, 6, 5, 4, 3, 1, 0]) await inner.locator(".effect-choice").nth(i).click()
      await page.waitForTimeout(250)
      await page.screenshot({ path: "build/rack.png" })
      await inner.locator("#browse").click()
      await inner.locator(".patch").first().click()
      await inner.locator("#name").getByText("Velvet Tines").waitFor()
      await inner.locator("#dismiss").click()
      await inner.locator("nav").getByText("Matrix").click()
      await page.mouse.move(12, 20)
      await page.screenshot({ path: "build/matrix.png" })
      return
    }
    await inner.locator("#browse").click()
    await page.mouse.move(6, 200)
    await page.setViewportSize({ width: 2048, height: 1208 })
    await page.waitForTimeout(180)
    await page.screenshot({ path: "build/reference.png" })
    await page.setViewportSize({ width: 1090, height: 696 })
    assert.equal(await inner.locator(".patch").count(), 12)
    const clicked = inner.locator(".patch").filter({ hasText: "Vowel Bloom" })
    await clicked.click()
    await inner.locator("#name").getByText("Vowel Bloom").waitFor()
    await page.keyboard.press("ArrowDown")
    await inner.locator("#name").getByText("Polar Veil").waitFor()
    assert.equal(await clicked.evaluate(b => b.matches(":focus")), false)
    assert(await inner.locator('.patch[aria-current="true"]').evaluate(b =>
      b.matches(":focus-visible") && getComputedStyle(b).outlineStyle === "none"))
    await page.keyboard.press("ArrowUp")
    await inner.locator("#name").getByText("Vowel Bloom").waitFor()
    assert(await clicked.evaluate(b => b.matches(":focus")))
    assert.equal(await inner.locator(".loading-preset").count(), 0)
    await inner.getByLabel("Next preset").click()
    await inner.locator("#name").getByText("Polar Veil").waitFor()
    await inner.getByLabel("Previous preset").click()
    await inner.locator("#name").getByText("Vowel Bloom").waitFor()
    const rows = inner.locator(".patch")
    const search = inner.locator("#search")
    const folder = (id) => inner.locator('#folders button[data-folder="' + id + '"]')
    await inner.locator("#undo").click()
    await inner.locator("#name").getByText("Polar Veil").waitFor()
    await inner.locator("#redo").click()
    await inner.locator("#name").getByText("Vowel Bloom").waitFor()
    assert.equal(await inner.locator("#author").textContent(), "Virtual")
    assert.match(await inner.locator("#comments").textContent(), /vowel/i)
    assert.equal(await inner.locator("#keys button").count(), 128)
    for (const name of ["Rain Dial", "Low Orbit", "Vowel Bloom"])
      await inner.getByLabel("Favorite " + name, { exact: true }).click()
    await page.mouse.move(4, 200)
    await inner.locator("#bank").focus()
    await page.screenshot({ path: "build/bank.png" })
    await folder("favorites").click()
    assert.equal(await rows.count(), 3)
    await page.keyboard.press("ArrowDown")
    await inner.locator("#name").getByText("Rain Dial").waitFor()
    await folder("all").click()
    await inner.locator("#styles").getByText("Pad", { exact: true }).click()
    assert.equal(await rows.count(), 2)
    await inner.locator("#styles").getByText("Lead", { exact: true }).click()
    assert.equal(await rows.count(), 4)
    await search.fill("vir bloom")
    assert.equal(await rows.count(), 1)
    await search.press("Escape")
    assert.equal(await rows.count(), 4)
    await search.fill("missing")
    await inner.locator("#reset-filters").click()
    await inner.locator("#columns [data-key=name]").click()
    assert.equal(await rows.first().locator("b").textContent(), "Copper Pipes")
    await inner.getByLabel("Rename macro 1").click()
    const edit = inner.getByLabel("Macro 1 name")
    await edit.fill("Glow")
    await edit.press("Enter")
    await inner.locator("aside").getByText("Glow").waitFor()
    await inner.locator("#options").click()
    await inner.locator("#add-folder").waitFor()
    await page.keyboard.press("Escape")
    const testBank = "build/test-bank"
    fs.mkdirSync(testBank + "/Presets", { recursive: true })
    const fixture = JSON.parse(fs.readFileSync("build/test.vital"))
    for (const id of [10, 2]) {
      const data = {
        ...fixture,
        author: "Tester",
        comments: "Local file",
        preset_name: "Demo " + id,
        preset_style: "Lead",
      }
      fs.writeFileSync(testBank + "/Presets/Demo " + id + ".vital", JSON.stringify(data))
    }
    fs.writeFileSync(testBank + "/Presets/readme.txt", "ignore")
    await inner.locator("#directory").setInputFiles(testBank)
    await folder("local/test-bank").waitFor()
    assert.equal(await rows.count(), 2)
    assert.equal(await rows.first().locator("b").textContent(), "Demo 2")
    await rows.first().click()
    await inner.locator("#author").getByText("Tester").waitFor()
    assert.equal(await inner.locator("#comments").textContent(), "Local file")
    // Exercise a large file list without reading or packaging a private library.
    await inner.locator("#file").evaluate((input) => {
      const batch = new DataTransfer()
      const header = JSON.stringify({
        author: "Tester",
        preset_style: "Pad",
        preset_name: "",
        settings: {},
        synth_version: "1.0.7",
      })
      for (let i = 1; i <= 2306; i++) batch.items.add(new File([header], "Test " + i + ".vital"))
      input.files = batch.files
      input.dispatchEvent(new Event("change"))
    })
    await folder("local/Imported").waitFor({ timeout: 30000 })
    assert((await rows.count()) <= 120)
    const choices = inner.locator("#choices")
    await choices.evaluate(list => { list.scrollTop = list.scrollHeight })
    await choices.getByText("Test 2306", { exact: true }).waitFor()
    assert.equal(await rows.last().locator("b").textContent(), "Test 2306")
    // Multiple clicks while the file and engine are pending must land on
    // the most recent choice, even at the bottom of a windowed list.
    await choices.evaluate(list => {
      const buttons = list.querySelectorAll(".patch")
      for (const offset of [3, 2, 1]) buttons[buttons.length - offset].click()
    })
    await inner.locator("#name").getByText("Test 2306", { exact: true }).waitFor()
    await inner.locator("#undo").click()
    await inner.locator("#name").getByText("Test 2304", { exact: true }).waitFor()
    await inner.locator("#redo").click()
    await inner.locator("#name").getByText("Test 2306", { exact: true }).waitFor()
    await search.fill("2306 tester")
    assert.equal(await rows.count(), 1)
    await page.reload()
    await inner.locator(".knob").first().waitFor()
    await inner.locator("#browse").click()
    await folder("favorites").click()
    assert.equal(await rows.count(), 3)
    await folder("all").click()
    assert.equal(await rows.count(), 12)
    console.log("PASS: preset history, filters, stars, macro labels and local banks")
    await page.keyboard.press("Escape")
    await inner.locator("#bank").waitFor({ state: "hidden" })
    await inner.locator("#options").click()
    await inner.locator("#initialize").click()
    await inner.locator("#name").getByText("Init").waitFor()
    const note = inner.getByLabel("Preview note 69", { exact: true })
    await note.hover()
    await page.mouse.down()
    await page.waitForTimeout(80)
    assert((await page.evaluate(() => Math.max(...host.render(2048)))) > 0.01)
    await page.mouse.up()
    await inner.locator(".table-name").first().click()
    await inner.locator(".wt-name").getByText("Sine", { exact: true }).click()
    await page.keyboard.press("Escape")
    await page.waitForTimeout(180)
    await inner.locator("nav").getByText("Effects", { exact: true }).click()
    await page.screenshot({ path: "build/fx.png" })
    await inner.getByText("Matrix", { exact: true }).click()
    await inner.getByLabel("Source 1", { exact: true }).selectOption({ label: "Lfo 1" })
    const destination = inner.getByLabel("Destination 1", { exact: true })
    const picker = inner.locator(".destination-picker")
    const category = name => picker.locator(".destination-groups").getByText(name, {exact:true})
    await destination.click()
    const displayed = await picker.evaluate(menu => {
      const result = []
      for (const b of menu.querySelectorAll(".destination-groups button:not(:first-child)")) {
        b.click()
        result.push(...Array.from(menu.querySelectorAll("[data-target]"), x => x.dataset.target))
      }
      return result.sort()
    })
    assert.deepEqual(displayed, await page.evaluate(() => host.messages.findLast(m => m.targets).targets.slice().sort()))
    await category("LFOs").hover()
    await picker.getByText("LFO 1 Tempo", {exact:true}).click()
    await destination.getByText("LFO 1 Tempo", {exact:true}).waitFor()
    await destination.click()
    assert.equal(await category("LFOs").getAttribute("aria-pressed"), "true")
    assert.equal(await picker.locator('[data-target="lfo_1_tempo"]').getAttribute("aria-pressed"), "true")
    await page.screenshot({path:"build/destination.png"})
    await page.keyboard.press("Escape")
    await picker.waitFor({state:"hidden"})
    await destination.click()
    await category("Oscillator 1").click()
    await picker.getByText("Osc 1 Pan", {exact:true}).click()
    await inner.locator(".matrix-row:not(.unused)").waitFor()
    await inner.getByText("Advanced", { exact: true }).click()
    await inner.locator(".find-param").click()
    await inner.locator("article input[type=search]").fill("osc_1_pan")
    await inner.locator("input[type=number]").fill("0.25")
    await inner.locator("input[type=number]").press("Tab")
    await inner.getByText("Voice", { exact: true }).first().click()
    const download = page.waitForEvent("download")
    await inner.locator("#download").click()
    await (await download).saveAs("build/from_gui.vital")
    const saved = JSON.parse(fs.readFileSync("build/from_gui.vital"))
    assert.equal(saved.settings.osc_1_pan, 0.25)
    assert.equal(saved.settings.modulations[0].source, "lfo_1")
    assert.equal(saved.settings.wavetables[0].name, "Sine")
    await inner.locator("#file").setInputFiles("build/test.vital")
    await inner.locator("#name").getByText("Glass test").waitFor()
    console.log("Import", await inner.locator("#name").innerText())
    await page.setViewportSize({ width: 840, height: 570 })
    await page.screenshot({ path: "build/narrow.png" })
    assert(
      await inner
        .locator("body")
        .evaluate((el) => el.getBoundingClientRect().bottom <= el.ownerDocument.defaultView.innerHeight + 1),
    )
    await inner.locator("#browse").click()
    assert(
      await inner
        .locator("#bank")
        .evaluate(
          (el) => el.getBoundingClientRect().right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1,
        ),
    )
    await inner.locator("#dismiss").click()
    console.log("PASS: editor controls, audition, matrix, export and import")
  } finally {
    await browser.close()
    server.close()
  }
})
