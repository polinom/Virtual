const assert = require("node:assert/strict")
const fs = require("node:fs")
const { execFileSync } = require("node:child_process")
module.exports = async (page, inner) => {
  await page.setViewportSize({ width: 1660, height: 976 })
  const loc = (id) => inner.locator("#" + id)
  const click = (id) => loc(id).click()
  const action = async (id) => {
    await click("options")
    await click(id)
  }
  const download = async (file) => {
    const pending = page.waitForEvent("download", { timeout: 20000 })
    await click("bank-submit")
    const dl = await pending
    assert(dl.suggestedFilename().endsWith(".vitalbank"))
    await dl.saveAs(file)
    await loc("bank-dialog").waitFor({ state: "hidden" })
  }
  const load = async (file) => {
    await click("options")
    const pending = page.waitForEvent("filechooser")
    await click("import-bank")
    await (await pending).setFiles(file)
  }
  const folder = (name) => inner.locator("#folders .folder-name").getByText(name, { exact: true })
  await click("options")
  await page.screenshot({ path: "build/bank-menu.png" })
  await click("export-bank")
  assert.equal(await loc("bank-source").inputValue(), "starter")
  await loc("bank-name").fill("Virtual Essentials")
  for (const i of [1, 2, 3]) {
    await loc("bank-types").locator("button").nth(i).click()
    await click("bank-all")
  }
  assert.equal(await loc("bank-count").textContent(), "95 selected")
  await loc("bank-types").locator("button").first().click()
  await page.screenshot({ path: "build/bank-export.png" })
  await download("build/Virtual Essentials.vitalbank")
  await load("build/Virtual Essentials.vitalbank")
  await folder("Virtual Essentials").waitFor({ timeout: 15000 })
  assert.equal(await inner.locator(".preset-row").count(), 12)
  await loc("choices").getByText("Vowel Bloom", { exact: true }).click()
  await loc("name").getByText("Vowel Bloom").waitFor()
  assert(
    await page.evaluate(() => {
      host.note(60, 0.8)
      return host.render(12000).some((x) => Math.abs(x) > 0.001)
    }),
  )
  await page.evaluate(() => {
    host.note(60)
    host.render(4800)
  })
  await click("dismiss")
  await inner.locator(".table-name").first().click()
  await inner.locator(".table-folders").getByText("Virtual Essentials", { exact: true }).click()
  assert.equal(await inner.locator(".wt-name").count(), 42)
  await inner.locator(".wt-name").getByText("Prism Fold", { exact: true }).click()
  await inner.locator(".table-name").first().filter({ hasText: "Prism Fold" }).waitFor()
  await page.keyboard.press("Escape")
  await inner.locator(".sampler .table-name").click()
  await inner.locator(".table-folders").getByText("Virtual Essentials", { exact: true }).click()
  assert.equal(await inner.locator(".wt-name").count(), 36)
  await inner.locator(".wt-name").getByText("Heavy Rain", { exact: true }).click()
  await inner.locator(".sampler .table-name").filter({ hasText: "Heavy Rain" }).waitFor()
  assert(await page.evaluate(() => {
    host.send({capture:true})
    const sample = host.messages.at(-1).captured.settings.sample
    return sample.samples_stereo && sample.samples !== sample.samples_stereo && sample.length === 128000
  }))
  await inner.locator(".wt-name").getByText("Wood Tap", { exact: true }).click()
  await inner.locator(".sampler .table-name").first().filter({ hasText: "Wood Tap" }).waitFor()
  await page.keyboard.press("Escape")
  const lfo = inner.getByLabel("LFO shape")
  await lfo.selectOption({ label: "Virtual Essentials · Saw up" })
  await lfo.locator("option:checked").getByText("Virtual Essentials · Saw up").waitFor({ state: "attached" })
  await page.reload()
  await inner.locator(".knob").first().waitFor()
  await action("menu-browse")
  await folder("Virtual Essentials").click()
  await action("export-bank")
  await loc("bank-name").fill("Round Trip")
  await download("build/round-trip.vitalbank")
  await action("export-bank")
  await loc("bank-source").selectOption("starter")
  await click("bank-none")
  assert(await loc("bank-submit").isDisabled())
  await loc("bank-search").fill("velvet")
  await click("bank-all")
  await download("build/subset.vitalbank")
  execFileSync("python3", [
    "-c",
    `
import zipfile, pathlib, struct, json
with zipfile.ZipFile("build/titles.vitalbank","w") as z:
 doc=json.loads(pathlib.Path("build/test.vital").read_text())
 doc.pop("preset_name",None)
 z.writestr("Titles/Presets/Named File.vital",json.dumps(doc))
 doc["preset_name"]="UNTITLED"
 z.writestr("Titles/Presets/Second.vital",json.dumps(doc))
with zipfile.ZipFile("build/subset.vitalbank") as z:
 assert z.namelist()==["Virtual Starter/Presets/Velvet Tines.vital"]
with zipfile.ZipFile("build/Virtual Essentials.vitalbank") as a, zipfile.ZipFile("build/round-trip.vitalbank") as b:
 assert len(a.namelist())==len(b.namelist())==95
 assert not a.testzip() and not b.testzip()
 for path in a.namelist():
  assert a.read(path)==b.read(path.replace("Virtual Essentials/","Round Trip/",1))
with zipfile.ZipFile("build/test-bank.vitalbank","w",zipfile.ZIP_STORED) as z:
 z.write("build/test.vital","Bank Ü/Presets/Sub/Test.vital")
 z.writestr("Bank Ü/Presets/bad.vital","{}")
with zipfile.ZipFile("build/bad-bank.vitalbank","w") as z:
 z.write("build/test.vital","../Presets/escape.vital")
with zipfile.ZipFile("build/large.vitalbank","w",zipfile.ZIP_DEFLATED) as z:
 z.writestr("Large/Presets/Big.vital",pathlib.Path("build/test.vital").read_bytes().rstrip(bytes([0]))+b" "*4194304)
for name,offset,value in [("damaged",16,1),("huge",24,268435457)]:
 data=bytearray(pathlib.Path("build/test-bank.vitalbank").read_bytes())
 struct.pack_into("<I",data,data.index(b"PK"+bytes([1,2]))+offset,value)
 pathlib.Path("build/"+name+".vitalbank").write_bytes(data)
`,
  ])
  await load("build/test-bank.vitalbank")
  await folder("Bank Ü").waitFor()
  assert.equal(await inner.locator(".preset-row").count(), 1)
  await loc("choices").getByText("Test", { exact: true }).click()
  await loc("name").getByText("Glass test").waitFor()
  for (const [file, match] of [
    ["bad-bank", /Unsafe bank path/],
    ["damaged", /Damaged bank entry/],
    ["huge", /256 MiB/],
  ]) {
    await load("build/" + file + ".vitalbank")
    await loc("notice").filter({ hasText: match }).waitFor()
    assert.equal(await loc("name").textContent(), "Glass test")
    await loc("notice").click()
  }
  await load("build/large.vitalbank")
  await folder("Large").waitFor()
  await loc("choices").getByText("Big", { exact:true }).click()
  await loc("name").getByText("Glass test").waitFor()
  await folder("Bank Ü").click()
  await action("export-bank")
  await loc("bank-source").selectOption("bank/Large")
  await download("build/large-again.vitalbank")
  execFileSync("python3", [
    "-c",
    `
import zipfile
with zipfile.ZipFile("build/large.vitalbank") as a,zipfile.ZipFile("build/large-again.vitalbank") as b:
 assert a.read(a.namelist()[0])==b.read(b.namelist()[0])
`,
  ])
  await action("export-bank")
  await click("bank-remove")
  await click("bank-remove")
  await folder("Bank Ü").waitFor({ state: "detached" })
  await click("dismiss")
  await inner.locator('[data-param="osc_1_pan"]').first().press("End")
  await action("menu-save")
  await loc("bank-name").fill("My edited patch")
  await click("bank-submit")
  await loc("name").getByText("My edited patch").waitFor()
  await action("export-bank")
  assert.equal(await loc("bank-source").inputValue(), "user")
  await download("build/user-bank.vitalbank")
  await action("export-bank")
  await loc("bank-source").selectOption("current")
  await download("build/current-bank.vitalbank")
  execFileSync("python3", [
    "-c",
    `
import zipfile,json
for f in ["current","user"]:
 with zipfile.ZipFile("build/"+f+"-bank.vitalbank") as z:
  assert len(z.namelist())==1
  assert json.loads(z.read(z.namelist()[0]))["settings"]["osc_1_pan"]==1
`,
  ])
  await load("build/titles.vitalbank")
  await folder("Titles").waitFor()
  for (const title of ["Named File", "Second"]) {
    await loc("choices").getByText(title, { exact: true }).click()
    await loc("name").getByText(title, { exact: true }).waitFor()
    assert.equal(await loc("preset-name").textContent(), title)
  }
  for (const [file, name, count] of JSON.parse(process.env.TEST_BANKS || "[]")) {
    await load(file)
    await folder(name).waitFor({ timeout: 30000 })
    assert.equal(await inner.locator(".preset-row").count(), count)
    console.log("Imported local presets", count)
    if (await loc("notice").isVisible()) {
      console.log(await loc("notice").textContent())
      await loc("notice").click()
    }
  }
  console.log(
    "PASS: bank export/import, 95 byte-matched files, picker assets, persistence, removal, malformed paths and live edits",
  )
}
