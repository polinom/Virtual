import { readZip, writeZip } from "./zip.js"
import { local, localAsset } from "./tables.js"
import { tables, samples, importWav } from "./tones.js"

const $ = (selector) => document.querySelector(selector)
const types = ["Presets", "Wavetables", "LFOs", "Samples"]
const extensions = [".vital", ".vitaltable", ".vitallfo", ".wav"]
const json = (data) => new Blob([JSON.stringify(data)])
const clean = (name) =>
  name
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 100)
const fileName = (name, type) => (clean(name) || "Untitled") + extensions[type]
const decoder = new TextDecoder("utf-8", { fatal: true })

// Store local Files, never the contents of the installation's preset folders.
// A complete import is one record so a cancelled or failed read leaves no half-bank.
async function storage(operation) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open("com.polinom.virtual.banks", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("banks", { keyPath: "id" })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => resolve(open.result)
  })
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("banks", operation ? "readwrite" : "readonly")
      const store = tx.objectStore("banks")
      const request = operation ? operation(store) : store.getAll()
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

// Virtual's generated sample library uses mono or stereo 16-bit PCM.
function wav(sample) {
  const channels = sample.samples_stereo ? [sample.samples, sample.samples_stereo] : [sample.samples]
  const stride = channels.length * 2
  const pcm = new Uint8Array(sample.length * stride)
  channels.forEach((encoded, channel) => {
    const bytes = atob(encoded)
    for (let i = 0, j = channel * 2; i < bytes.length; i += 2, j += stride) {
      pcm[j] = bytes.charCodeAt(i)
      pcm[j + 1] = bytes.charCodeAt(i + 1)
    }
  })
  const header = new DataView(new ArrayBuffer(44))
  const tag = (i, s) => new Uint8Array(header.buffer, i, s.length).set(new TextEncoder().encode(s))
  tag(0, "RIFF")
  header.setUint32(4, 36 + pcm.length, true)
  tag(8, "WAVEfmt ")
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, channels.length, true)
  header.setUint32(24, sample.sample_rate, true)
  header.setUint32(28, sample.sample_rate * stride, true)
  header.setUint16(32, stride, true)
  header.setUint16(34, 16, true)
  tag(36, "data")
  header.setUint32(40, pcm.length, true)
  return new Blob([header, pcm])
}

async function unpack(input, progress) {
  const files = await readZip(input)
  const category = (x) => types.some((t) => t.toLowerCase() === x.toLowerCase())
  const items = [],
    roots = new Set(),
    seen = new Set()
  let skipped = 0
  for (const member of files) {
    const parts = member.path.split("/")
    const type = extensions.findIndex((ext) => member.path.toLowerCase().endsWith(ext))
    if (type < 0) {
      skipped++
      continue
    }
    const parent =
      parts.length >= 3 && parts[1].toLowerCase() === types[type].toLowerCase()
        ? 1
        : parts.findIndex(category)
    if (parent >= 0 && parts[parent].toLowerCase() !== types[type].toLowerCase()) {
      skipped++
      continue
    }
    if (parent > 0) roots.add(parts[parent - 1])
    const path = parts.slice(parent + 1).join("/")
    const key = type + "/" + path.toLowerCase()
    if (seen.has(key)) throw Error("Duplicate bank entry: " + path)
    seen.add(key)
    if (member.size > (type === 0 ? 16 : type === 3 ? 8 : 4) * 1024 * 1024) {
      skipped++
      continue
    }
    progress(items.length + skipped, files.length)
    const file = await member.read()
    let line
    try {
      if (type === 3) importWav(await file.arrayBuffer(), file.name)
      else {
        const data = JSON.parse(decoder.decode(await file.arrayBuffer()).replace(/\0+$/, ""))
        if (
          type === 0 &&
          (!data?.settings ||
            typeof data.settings !== "object" ||
            Array.isArray(data.settings) ||
            (!data.synth_version?.startsWith("1.") && data.synth_version !== "0.8.6"))
        )
          throw Error()
        if (type === 1 && (!Array.isArray(data?.groups) || !data.groups.length)) throw Error()
        if (type === 2) {
          const n = data.num_points
          if (
            !Number.isInteger(n) ||
            n < 2 ||
            n > 100 ||
            data.points?.length !== n * 2 ||
            data.powers?.length !== n
          )
            throw Error()
          if (
            !Array.isArray(data.points) ||
            !Array.isArray(data.powers) ||
            !data.points.every(
              (v, i, a) => Number.isFinite(v) && v >= 0 && v <= 1 && (i < 2 || i % 2 || v >= a[i - 2]),
            ) ||
            !data.powers.every((v) => Number.isFinite(v) && Math.abs(v) <= 100)
          )
            throw Error()
          line = { num_points: n, points: data.points, powers: data.powers, smooth: data.smooth === true }
        }
      }
    } catch {
      skipped++
      continue
    }
    items.push({ file, type, path, line })
  }
  if (!items.length) throw Error("No supported presets, wavetables, LFOs or samples in this bank.")
  const name = clean(roots.size === 1 ? [...roots][0] : input.name.replace(/\.[^.]+$/, "")) || "Imported"
  return { items, name, skipped }
}

export function createBanks({ entries, describe, view, refresh, render, warn, linePresets, capture, cloud, save }) {
  const banks = new Map()
  const dialog = $("#bank-dialog"),
    title = $("#bank-title"),
    input = $("#bank-name"),
    source = $("#bank-source"),
    search = $("#bank-search"),
    list = $("#bank-items"),
    status = $("#bank-status"),
    submit = $("#bank-submit"),
    remove = $("#bank-remove")
  let busy = false,
    mode,
    items = [],
    type = 0,
    shown = [],
    confirming = false,
    lastBank
  async function install(bank) {
    const presets = []
    const assets = []
    for (const { file, type, path, line } of bank.items) {
      const id = bank.id + "/" + path
      if (type === 0) {
        presets.push({ ...(await describe(file)), id, folder: bank.id, folderName: bank.name, path })
      } else if (type === 2) {
        const name = bank.name + " · " + path.replace(/\.vitallfo$/i, "")
        assets.push([local.lfos, name, { ...line, name }])
      } else {
        const map = type === 3 ? local.samples : local.tables
        assets.push([map, id, localAsset(file, bank.name, type === 3)])
      }
    }
    for (const entry of presets) entries.set(entry.id, entry)
    for (const [map, key, value] of assets) map.set(key, value)
    banks.set(bank.id, { ...bank, presets, assets })
  }
  const ready = (async () => {
    let records
    try {
      records = await storage()
    } catch {
      return
    }
    for (const record of records) {
      try {
        if (record.saved) entries.set(record.id, record)
        else await install(record)
      } catch {
        warn("Could not restore " + record.name + ".")
      }
    }
    if (records.length) {
      refresh()
      render()
    }
  })().catch(() => warn("Some browser banks could not be restored."))
  function progress(i, n) {
    status.textContent = i + 1 + " / " + n
  }
  function lock(value) {
    busy = value
    for (const control of dialog.querySelectorAll("button,input,select")) control.disabled = value
  }
  function open(action) {
    mode = action
    confirming = false
    status.textContent = ""
    title.textContent = submit.textContent = action
    $("#bank-options").hidden = action !== "Export Bank"
    $("#bank-label").hidden = submit.hidden = action === "Import Bank"
    $("#bank-label span").textContent = action === "Save Preset" ? "Preset name" : "Bank name"
    remove.hidden = true
    dialog.showModal()
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  $("#bank-close").onclick = () => dialog.close()
  $("#import-bank").onclick = () => $("#bank-file").click()
  $("#bank-file").onchange = async (e) => {
    const file = e.target.files[0]
    e.target.value = ""
    if (!file || busy) return
    $("#notice").hidden = true
    open("Import Bank")
    lock(true)
    try {
      await ready
      const bank = await unpack(file, progress)
      const base = bank.name
      const used = new Set([...entries.values()].map((x) => x.folderName))
      for (let n = 2; used.has(bank.name) || banks.has("bank/" + bank.name) || bank.name === "User"; n++)
        bank.name = base + " (" + n + ")"
      bank.id = "bank/" + bank.name
      await install(bank)
      let temporary = false
      try {
        await storage((store) => store.add(bank))
      } catch {
        temporary = true
        banks.get(bank.id).temporary = true
      }
      lastBank = bank.id
      dialog.close()
      const hasPresets = banks.get(bank.id).presets.length
      refresh(hasPresets ? bank.id : undefined)
      render()
      const notices = []
      if (!hasPresets)
        notices.push(bank.name + " added to the relevant sound selectors.")
      if (bank.skipped)
        notices.push(
          "Skipped " +
            bank.skipped +
            " unsupported or unreadable " +
            (bank.skipped === 1 ? "file." : "files."),
        )
      if (temporary) notices.push("Storage unavailable. Bank is available in this session only.")
      if (notices.length) warn(notices.join(" "))
    } catch (error) {
      dialog.close()
      warn("Bank unchanged. " + error.message)
    } finally {
      lock(false)
    }
  }

  function options() {
    const { folder, visible, selected } = view()
    const groups = new Map()
    for (const entry of entries.values())
      if (!entry.pack || cloud.has(entry)) groups.set(entry.folder, entry.folderName)
    for (const bank of banks.values()) groups.set(bank.id, bank.name)
    if ([...local.tables.values(), ...local.samples.values()].some((item) => item.standalone))
      groups.set("assets", "Local assets")
    source.replaceChildren(
      ...[
        ...groups,
        ["view", "Filtered presets (" + visible.filter(e => !e.pack || cloud.has(e)).length + ")"],
        ["current", "Current sound with edits"],
      ].map(([id, label]) => new Option(label, id)),
    )
    source.value = groups.has(folder)
      ? folder
      : folder === "favorites"
        ? "view"
        : lastBank || (groups.has(selected?.folder) ? selected.folder : "starter")
    selectSource()
  }
  function selectSource() {
    const id = source.value,
      bank = banks.get(id)
    status.textContent = ""
    confirming = false
    remove.hidden = !bank
    remove.textContent = "Remove Bank"
    items = []
    const add = (type, path, read, selected = false) => items.push({ type, path, read, selected })
    input.value = clean(id === "view" || id === "current" ? "My Bank" : source.selectedOptions[0].textContent)
    if (bank) {
      for (const { file, type, path } of bank.items) add(type, path, () => file, true)
    } else if (id === "assets") {
      for (const map of [local.tables, local.samples])
        for (const item of map.values()) {
          if (item.standalone) add(map === local.tables ? 1 : 3, item.file.name, () => item.file, true)
        }
    } else if (id === "current") {
      const name = view().name
      add(0, fileName(name, 0), async () => json(await capture()), true)
    } else {
      for (const entry of id === "view" ? view().visible : entries.values()) {
        if (id !== "view" && entry.folder !== id) continue
        if (entry.pack && !cloud.has(entry)) continue
        add(
          0,
          entry.path || entry.file?.name || fileName(entry.name, 0),
          () => entry.pack ? cloud.read(entry) : entry.file || json(entry.data),
          true,
        )
      }
      if (id === "starter") {
        for (const t of tables) add(1, fileName(t.name, 1), () => json(t.make()))
        for (const [name, points] of Object.entries(linePresets)) {
          if (name === "Linear") continue
          add(2, fileName(name, 2), () =>
            json({
              name,
              points,
              num_points: points.length / 2,
              powers: Array(points.length / 2).fill(0),
              smooth: name === "Sine",
            }),
          )
        }
        for (const t of samples) add(3, fileName(t.name, 3), () => wav(t.make()))
      }
    }
    type = items[0]?.type ?? 0
    search.value = ""
    draw()
  }
  source.onchange = selectSource
  function count() {
    const n = items.filter((i) => i.selected).length
    $("#bank-count").textContent = n + " selected"
    submit.disabled = !n
    for (const [index, button] of [...$("#bank-types").children].entries()) {
      const members = items.filter((item) => item.type === index)
      button.disabled = !members.length
      button.textContent =
        types[index] + " · " + members.filter((i) => i.selected).length + "/" + members.length
      button.setAttribute("aria-pressed", index === type)
    }
  }
  for (const [i, label] of types.entries()) {
    const tab = document.createElement("button")
    tab.type = "button"
    tab.textContent = label
    tab.onclick = () => {
      type = i
      search.value = ""
      draw()
    }
    $("#bank-types").append(tab)
  }
  function draw() {
    shown = items.filter(
      (item) => item.type === type && item.path.toLowerCase().includes(search.value.trim().toLowerCase()),
    )
    list.replaceChildren(
      ...shown.map((item) => {
        const row = document.createElement("label"),
          check = document.createElement("input")
        check.type = "checkbox"
        check.checked = item.selected
        check.onchange = () => {
          item.selected = check.checked
          count()
        }
        row.append(check, document.createTextNode(item.path))
        return row
      }),
    )
    if (!shown.length) list.textContent = "No matching files"
    list.scrollTop = 0
    count()
  }
  search.oninput = draw
  for (const [id, selected] of [
    ["#bank-all", true],
    ["#bank-none", false],
  ]) {
    $(id).onclick = () => {
      for (const item of shown) item.selected = selected
      draw()
    }
  }
  remove.onclick = async () => {
    const bank = banks.get(source.value)
    if (!bank) return
    if (!confirming) {
      confirming = true
      remove.textContent = "Confirm removal"
      status.textContent = "Remove this bank from the browser?"
      return
    }
    lock(true)
    try {
      if (!bank.temporary) await storage((store) => store.delete(bank.id))
      banks.delete(bank.id)
      lastBank = null
      for (const entry of bank.presets) entries.delete(entry.id)
      for (const [map, key] of bank.assets) map.delete(key)
      dialog.close()
      refresh("all")
      render()
    } catch {
      status.textContent = "Could not remove the bank."
    } finally {
      lock(false)
      count()
    }
  }
  $("#export-bank").onclick = async () => {
    await ready
    open("Export Bank")
    options()
    input.select()
  }
  $("#menu-save").onclick = () => {
    open("Save Preset")
    input.value = clean(view().name)
    submit.disabled = false
    input.select()
  }
  $("#bank-form").onsubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    const name = clean(input.value)
    if (!name) {
      status.textContent = "Enter a name."
      return
    }
    lock(true)
    try {
      if (mode === "Save Preset") {
        await ready
        const data = await capture()
        data.preset_name = name
        const id = "saved/" + name
        if (entries.has(id)) throw Error("That preset already exists. Choose another name.")
        if (json(data).size > 16777216) throw Error("Preset exceeds 16 MiB.")
        const entry = {
          saved: true,
          id,
          folder: "user",
          folderName: "User",
          name,
          title: name,
          style: data.preset_style || "",
          author: data.author || "",
          date: Date.now(),
          data,
        }
        try {
          await storage((store) => store.add(entry))
        } catch {
          throw Error("Storage unavailable. Use Export Preset instead.")
        }
        entries.set(id, entry)
        refresh("user")
        save(entry)
      } else {
        const used = new Set()
        const files = items
          .filter((i) => i.selected)
          .map(({ type, path, read }) => {
            const base = name + "/" + types[type] + "/" + path
            let unique = base
            for (let n = 2; used.has(unique.toLowerCase()); n++)
              unique = base.replace(/\.[^.]+$/, " (" + n + ")$&")
            used.add(unique.toLowerCase())
            return { path: unique, read }
          })
        const blob = await writeZip(files, progress)
        const link = document.createElement("a")
        link.download = name + ".vitalbank"
        link.href = URL.createObjectURL(blob)
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      }
      dialog.close()
    } catch (error) {
      status.textContent = error.message
    } finally {
      lock(false)
      if (mode === "Export Bank") count()
    }
  }
}
