// Opt-in live integration smoke test. Chrome gets an empty temporary profile.
const assert = require("node:assert/strict")
module.exports = async (page, inner) => {
  const $ = (s) => inner.locator(s)
  const bank = $('#folders [data-folder^="cloud/2K Sub"]')
  const dialog = $("#cloud-dialog")
  const confirm = dialog.locator(".confirm")
  const cancel = dialog.getByText("Cancel")
  const first = $(".patch").first()
  const wait = (state) =>
    $('#folders [data-folder^="cloud/2K Sub"][data-cloud="' + state + '"]').waitFor({ timeout: 20000 })
  const requests = []
  page.on("response", (r) => {
    if (r.url().includes("/catalog/public/")) {
      console.log(r.status(), r.url().split("/").at(-1))
      if (r.url().endsWith(".pack")) requests.push(r.status())
    }
  })
  await $("#browse").click()
  await bank.waitFor({ timeout: 20000 })
  await page.screenshot({ path: "build/catalog.png" })
  await bank.click()
  await cancel.click()
  assert.equal(requests.length, 0)
  const name = await first.locator("b").textContent()
  await first.click()
  await page.waitForTimeout(180)
  await page.screenshot({ path: "build/download.png" })
  await confirm.click()
  await wait("partial")
  await $("#name").getByText(name, { exact: true }).waitFor({ timeout: 5000 })
  const peak = await page.evaluate(() => {
    host.note(60, 0.9)
    let peak = 0
    for (let i = 0; i < 360; i++) {
      host.process(128)
      for (const v of host.left) peak = Math.max(peak, Math.abs(v))
    }
    host.note(60)
    return peak
  })
  assert(peak > 0.00001)
  console.log("preset", name, "peak", peak)
  await bank.click()
  await confirm.click()
  await wait("local")
  assert.deepEqual(requests, [206, 200])
  await page.screenshot({ path: "build/installed.png" })
  await page.route("**/catalog/public/**", (r) => r.abort())
  await page.reload()
  await $("#browse").click()
  await wait("local")
  await bank.click()
  await first.click()
  await page.waitForTimeout(180)
  await $("#name").getByText(name, { exact: true }).waitFor({ timeout: 5000 })
  await first.click({ button: "right" })
  await confirm.click()
  await wait("partial")
  await bank.click({ button: "right" })
  await confirm.click()
  await wait("remote")
  assert.equal(await $(".patch[data-cloud=local]").count(), 0)
  // Blocked network must not change the active patch or mark a file installed.
  await $(".patch").nth(1).click()
  await confirm.click()
  await $("#notice").filter({ hasText: "Download failed" }).waitFor()
  await wait("remote")
  await $("#name").getByText(name, { exact: true }).waitFor()
  console.log("PASS: offline download failure preserves selection")
  console.log("PASS: cloud bank, single range, audio, offline reload, preset and bank removal")
}
