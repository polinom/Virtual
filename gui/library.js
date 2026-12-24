import { themePaint } from "./theme.js"
import { createCatalog } from "./catalog.js"
import bank from "./bank.js"
import { createBanks } from "./banks.js"

const $ = (selector) => document.querySelector(selector)
const favoritesKey = "com.polinom.virtual.favorites.1"
const starter = "Virtual Starter"
const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" })
const text = (value) => (typeof value === "string" ? value : "")
const fileLimit = 16777216

function element(tag, label, cls) {
  const node = document.createElement(tag)
  node.textContent = label
  if (cls) node.className = cls
  return node
}

function action(label, fn, cls) {
  const node = element("button", label, cls)
  node.onclick = fn
  return node
}

function star() {
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  const path = document.createElementNS(icon.namespaceURI, "path")
  icon.setAttribute("viewBox", "0 0 24 24")
  icon.setAttribute("aria-hidden", "true")
  path.setAttribute("d", "M12 2 15 8.5 22 9.3 17 14.4 18.2 21.5 12 18 5.8 21.5 7 14.4 2 9.3 9 8.5Z")
  icon.append(path)
  return icon
}

function readFavorites() {
  try {
    return new Set(JSON.parse(localStorage.getItem(favoritesKey) || "[]"))
  } catch {
    return new Set()
  }
}

// Only retain the File handle and metadata when indexing a folder. Native
// presets put metadata before "settings", often followed by megabytes of PCM.
function fileTitle(title, file) {
  return !text(title).trim() || /^untitled$/i.test(title.trim()) ? file.name.replace(/\.vital$/i, "") : title
}
async function describe(file) {
  const path = file.webkitRelativePath || file.name
  const folders = path.split("/").slice(0, -1)
  const parent = folders.findIndex((s) => s.toLowerCase() === "presets")
  const folder = folders[parent > 0 ? parent - 1 : folders.length - 1] || "Imported"
  const head = await file.slice(0, 8192).text()
  let info
  try {
    const settings = head.search(/,\s*"settings"\s*:/)
    if (settings < 0) throw Error()
    info = JSON.parse(head.slice(0, settings) + "}")
    if (info.preset_name == null || info.author == null || info.preset_style == null) throw Error()
  } catch {
    info = JSON.parse((await file.text()).replace(/\0$/, ""))
    if (!info?.settings || !info.synth_version) throw Error()
  }
  return {
    id: "file/" + path,
    file,
    path:
      parent >= 0
        ? path
            .split("/")
            .slice(parent + 1)
            .join("/")
        : file.name,
    folder: "local/" + folder,
    folderName: folder,
    name: file.name.replace(/\.vital$/i, ""),
    title: fileTitle(info.preset_name, file),
    style: text(info.preset_style),
    author: text(info.author),
    date: file.lastModified,
  }
}

export function createLibrary({ message, warn, release, fit, render, linePresets }) {
  const panel = $("#bank")
  const browse = $("#browse")
  const list = $("#choices")
  const search = $("#search")
  const menu = $("#library-menu")
  const styles = new Set()
  const entries = new Map()
  const back = [],
    forward = []
  let favorites = readFavorites()
  let selected, patch, pending, capturing, queued, loadingRow
  let folder = "all",
    sort = "date",
    ascending = false,
    visible = []
  for (const data of bank) {
    const id = "starter/" + data.preset_name
    entries.set(id, {
      id,
      folder: "starter",
      folderName: starter,
      name: data.preset_name,
      title: data.preset_name,
      author: data.author,
      style: data.preset_style,
      date: new Date(2026, 11, 18).getTime(),
      data,
    })
  }

  function toggleStar(entry) {
    if (favorites.has(entry.id)) favorites.delete(entry.id)
    else favorites.add(entry.id)
    try {
      localStorage.setItem(favoritesKey, JSON.stringify([...favorites]))
    } catch {
      warn("Favorites will last only until this editor closes. Browser storage is unavailable.")
    }
    refresh(false)
  }
  window.addEventListener("storage", (e) => {
    if (e.key === favoritesKey) {
      favorites = readFavorites()
      refresh(false)
    }
  })

  for (const key of ["star", "name", "style", "author", "date"]) {
    const heading = action(key === "star" ? "" : key[0].toUpperCase() + key.slice(1), () => {
      ascending = key === sort ? !ascending : key !== "date"
      sort = key
      refresh()
    })
    heading.dataset.key = key
    if (key === "star") {
      heading.setAttribute("aria-label", "Sort by favorites")
      heading.append(star())
    }
    $("#columns").append(heading)
  }
  for (const style of [
    "Bass",
    "Lead",
    "Keys",
    "Pad",
    "Percussion",
    "Sequence",
    "Experiment",
    "SFX",
    "Template",
  ]) {
    const button = action(style, () => {
      if (styles.has(style)) styles.delete(style)
      else styles.add(style)
      refresh()
    })
    $("#styles").append(button)
  }

  const cloud = createCatalog(banks => {
    const scroll = $("#folders").scrollTop
    for (const [id, entry] of entries) if (entry.pack) entries.delete(id)
    for (const items of banks.values()) for (const item of items) entries.set(item.id, item)
    if (folder.startsWith("cloud/") && !banks.has(folder)) folder = "all"
    if (selected?.pack) selected = entries.get(selected.id)
    folders()
    $("#folders").scrollTop = scroll
    refresh(false)
  }, warn)

  function folders() {
    const names = new Map()
    for (const entry of entries.values()) names.set(entry.folder, entry.folderName)
    const choices = [
      ["all", "All"],
      ["favorites", "Favorites"],
      ...[...names].sort((a, b) => byText.compare(a[1], b[1])),
    ]
    const nodes = choices.map(([id, label]) => {
      const item = action("", () => {
        folder = id
        refresh()
        cloud.select(id)
      })
      item.dataset.folder = id
      if (id === "favorites") item.append(star())
      else item.append(element("span", "", id === "all" ? "spacer" : "folder-icon"))
      item.append(element("span", label, "folder-name"))
      item.title = label
      cloud.badge(item, cloud.group(id))
      return item
    })
    nodes.push(action("Open folder…", () => $("#directory").click(), "open-folder"))
    $("#folders").replaceChildren(...nodes)
  }

  function refresh(resetScroll = true) {
    for (const btn of $("#folders").children) {
      if (btn.dataset.folder) btn.setAttribute("aria-pressed", String(btn.dataset.folder === folder))
    }
    for (const btn of $("#styles").children)
      btn.setAttribute("aria-pressed", String(styles.has(btn.textContent)))
    for (const btn of $("#columns").children) {
      const active = btn.dataset.key === sort
      btn.dataset.order = active ? (ascending ? "ascending" : "descending") : ""
      btn.title = "Sort by " + (btn.textContent || "favorites") + (active ? " · " + btn.dataset.order : "")
    }
    const words = search.value.toLowerCase().trim().split(/\s+/)
    visible = [...entries.values()].filter((item) => {
      if (folder === "favorites" ? !favorites.has(item.id) : folder !== "all" && folder !== item.folder)
        return false
      if (styles.size && !styles.has(item.style)) return false
      const terms = [item.name, item.title, item.author, item.style, item.folderName].join(" ").toLowerCase()
      return words.every((word) => terms.includes(word))
    })
    visible.sort((a, b) => {
      const diff =
        sort === "star"
          ? Number(favorites.has(b.id)) - Number(favorites.has(a.id))
          : sort === "date"
            ? a.date - b.date
            : byText.compare(a[sort], b[sort])
      return ascending ? diff : -diff
    })
    const scroll = resetScroll ? 0 : list.scrollTop
    drawRows(scroll, true)
    $("#empty").hidden = visible.length > 0
    $("#previous").disabled = $("#next").disabled = !visible.length
  }

  // Keep sorting, export and arrow navigation over the complete result set,
  // but attach only a window of rows around the viewport for large banks.
  let firstRow = -1
  const rowHeight = parseFloat(getComputedStyle(list).getPropertyValue("--row"))
  const windowSize = 120
  function drawRows(scroll, force = false) {
    const first = Math.min(Math.max(0, visible.length - windowSize),
      Math.max(0, Math.floor(scroll / rowHeight / 30) * 30 - 30))
    if (!force && first === firstRow) return
    firstRow = first
    const rows = visible.slice(first, first + windowSize).map((item) => {
      if (item.row) {
        if (item.pack) cloud.badge(item.row.lastChild, [item])
        item.row.firstChild.setAttribute("aria-pressed", String(favorites.has(item.id)))
        item.row.lastChild.setAttribute("aria-current", String(selected === item))
        return item.row
      }
      const row = element("div", "", "preset-row")
      const favorite = action("", () => toggleStar(item), "favorite")
      favorite.setAttribute("aria-label", "Favorite " + item.name)
      favorite.setAttribute("aria-pressed", String(favorites.has(item.id)))
      favorite.append(star())
      const load = action("", () => choose(item), "patch")
      load.setAttribute("aria-current", String(selected === item))
      load.title = item.name + (item.author ? " · " + item.author : "")
      load.append(
        element("b", item.name),
        element("span", item.style),
        element("span", item.author),
        element("span", date.format(item.date)),
      )
      if (item.pack) {
        cloud.badge(load, [item])
      }
      row.append(favorite, load)
      item.row = row
      return row
    })
    const spacer = count => {
      const node = element("div", "")
      node.style.height = count * rowHeight + "px"
      return node
    }
    const remaining = visible.length - first - rows.length
    if (first) rows.unshift(spacer(first))
    if (remaining) rows.push(spacer(remaining))
    list.replaceChildren(...rows)
    list.scrollTop = scroll
    markPending()
  }
  list.addEventListener("scroll", () => drawRows(list.scrollTop))
  function reveal() {
    if (panel.hidden) return
    const index = visible.indexOf(selected)
    if (index < 0) return
    if (!list.contains(selected.row)) drawRows(index * rowHeight)
    selected.row.scrollIntoView({ block: "nearest" })
  }
  function clear() {
    folder = "all"
    styles.clear()
    search.value = ""
    refresh()
  }
  $("#reset-filters").onclick = clear
  search.oninput = () => refresh()
  folders()
  refresh()

  // Wait for the engine to validate a patch before changing selection or
  // recording history. Capture the current edits, not the original bank entry.
  function markPending() {
    loadingRow?.classList.remove("loading-preset")
    const item = queued || pending?.item
    loadingRow = entries.get(item?.id)?.row
    loadingRow?.classList.add("loading-preset")
  }
  function finishChoice() {
    pending = null
    const next = queued
    queued = null
    markPending()
    if (next) queueMicrotask(() => choose(next))
  }
  async function choose(item, direction = 0) {
    if (!item || !patch || capturing || cloud.open()) return
    if (pending) {
      if (!direction && item.id) {
        queued = item === pending.item ? null : item
        markPending()
      }
      return
    }
    release()
    pending = { item, direction }
    markPending()
    try {
      const file = item.pack ? await cloud.file(item) : item.file
      if (item.pack && !file) {
        finishChoice()
        return
      }
      if (file) {
        const bytes = await file.arrayBuffer()
        const doc = JSON.parse(new TextDecoder().decode(bytes).replace(/\0$/, ""))
        if (!doc?.settings || !doc.synth_version) throw Error()
        const title = fileTitle(doc.preset_name, file)
        pending.bytes =
          title === doc.preset_name
            ? bytes
            : new TextEncoder().encode(JSON.stringify({ ...doc, preset_name: title })).buffer
      }
      // History records already carry the 0x1e recall tag. Keep them
      // opaque so a switch never parses the previous preset's PCM in JS.
      if (item.record) parent.postMessage(item.record, "*")
      else if (pending.bytes) {
        const record = new Uint8Array(pending.bytes.byteLength + 1)
        record[0] = 0x1e
        record.set(new Uint8Array(pending.bytes), 1)
        parent.postMessage(record.buffer, "*")
      } else parent.postMessage(new TextEncoder().encode("\x1e" + JSON.stringify(item.data)), "*")
    } catch {
      finishChoice()
      warn("Could not read this preset. Try selecting the file again.")
    }
  }
  function step(delta) {
    if (!visible.length) return
    const index = visible.indexOf(queued || pending?.item || selected)
    const from = index < 0 && delta < 0 ? 0 : index
    choose(visible[(from + delta + visible.length) % visible.length])
  }
  $("#previous").onclick = () => step(-1)
  $("#next").onclick = () => step(1)
  $("#undo").onclick = () => choose(back.at(-1), -1)
  $("#redo").onclick = () => choose(forward.at(-1), 1)
  $("#initialize").onclick = () => choose({ data: { init: true } })
  $("#download").onclick = () => message({ export: true })
  $("#sync").onclick = () => message({ read: true })

  function update(next) {
    const switched = pending?.saved
    if (switched) {
      const { item, direction, saved } = pending
      const destination = direction < 0 ? forward : back
      if (direction < 0) back.pop()
      else if (direction > 0) forward.pop()
      else forward.length = 0
      destination.push({ id: selected?.id, record: saved })
      if (destination.length > 12) destination.shift()
      selected = entries.get(item.id)
      finishChoice()
      $("#undo").disabled = !back.length
      $("#redo").disabled = !forward.length
    } else if (!patch || patch.name !== next.name) {
      selected = [...entries.values()].find((e) => e.title === next.name && e.author === next.author)
    }
    patch = next
    $("#name").dataset.init = String(patch.name === "Init")
    $("#preset-name").textContent = patch.name === "Init" ? "" : patch.name
    $("#author").textContent = patch.author
    $("#comments").textContent = patch.comments
    for (const el of [$("#preset-name"), $("#author")]) el.title = el.textContent
    list.querySelector('[aria-current="true"]')?.setAttribute("aria-current", "false")
    selected?.row?.lastChild.setAttribute("aria-current", "true")
    // Arrow navigation should move keyboard focus along with selection.
    // Leave the search field and other controls alone while browsing.
    const follow = switched && document.activeElement.matches("#choices .patch")
    reveal()
    if (follow && selected?.row?.isConnected) selected.row.lastChild.focus({ preventScroll: true })
  }

  function showMenu(open) {
    menu.hidden = !open
    $("#options").setAttribute("aria-expanded", String(open))
  }
  function show(open) {
    panel.hidden = !open
    showMenu(false)
    document.body.classList.toggle("browsing", open)
    browse.setAttribute("aria-expanded", String(open))
    release()
    fit()
    if (open) {
      cloud.refresh()
      reveal()
      panel.tabIndex = -1
      panel.focus({ preventScroll: true })
    } else browse.focus({ preventScroll: true })
  }
  browse.onclick = () => show(panel.hidden)
  $("#dismiss").onclick = () => show(false)
  $("#menu-browse").onclick = () => show(true)
  $("#menu-export").onclick = () => message({ export: true })
  function capture() {
    return new Promise((resolve, reject) => {
      if (pending || capturing || !patch) return reject(Error("Wait for the preset to finish loading."))
      capturing = { resolve, reject }
      message({ capture: true })
    })
  }
  createBanks({
    entries,
    describe,
    render,
    linePresets,
    warn,
    view: () => ({ folder, visible, selected, name: patch?.name || "Init" }),
    refresh(id) {
      folders()
      if (id) {
        folder = id
        styles.clear()
        search.value = ""
        show(true)
      }
      refresh()
    },
    capture,
    cloud,
    save: (entry) => choose(entry),
  })
  $("#options").onclick = () => showMenu(menu.hidden)
  $("#add-files").onclick = () => $("#file").click()
  $("#add-folder").onclick = () => $("#directory").click()
  document.addEventListener("click", (e) => {
    if (!$("#options").contains(e.target)) showMenu(false)
  })

  let indexing = 0
  $("#file").onchange = $("#directory").onchange = async (e) => {
    const token = ++indexing
    const files = Array.from(e.target.files)
    const single = e.target.id === "file" && files.length === 1
    e.target.value = ""
    if (!files.length) return
    if (!single && panel.hidden) show(true)
    const valid = files.filter((f) => single || /\.vital$/i.test(f.name))
    const imported = []
    for (let i = 0; i < valid.length; i += 8) {
      if (token !== indexing) return
      if (!single) search.placeholder = "Reading presets " + i + " / " + valid.length
      const batch = await Promise.allSettled(
        valid.slice(i, i + 8).map(async (f) => {
          if (f.size > fileLimit) throw Error()
          return describe(f)
        }),
      )
      for (const result of batch) if (result.status === "fulfilled") imported.push(result.value)
    }
    if (token !== indexing) return
    search.placeholder = "Search"
    if (!imported.length) return warn("Choose readable .vital presets up to 16 MiB each.")
    for (const item of imported) {
      entries.set(item.id, item)
      if (selected?.id === item.id) selected = item
    }
    folders()
    if (single) {
      clear()
      choose(imported[0])
    } else {
      folder = "all"
      styles.clear()
      search.value = ""
      if (imported.every((v) => v.folder === imported[0].folder)) folder = imported[0].folder
      refresh()
      const skipped = valid.length - imported.length
      if (skipped) warn(skipped + " oversized or unreadable files skipped.")
    }
  }
  document.addEventListener("keydown", (e) => {
    if ($("#bank-dialog").open || cloud.open()) return
    if (e.key === "Escape" && !menu.hidden) {
      showMenu(false)
      return
    }
    if (panel.hidden || e.target.matches(".macro-label") || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === "Escape") {
      if (!menu.hidden) showMenu(false)
      else if (e.target === search && search.value) {
        search.value = ""
        refresh()
      } else show(false)
    } else if (
      e.target.closest(".knob, input[type=range]") ||
      (e.target === search && ["ArrowLeft", "ArrowRight"].includes(e.key))
    )
      return
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") step(-1)
    else if (e.key === "ArrowDown" || e.key === "ArrowRight") step(1)
    else if (e.key === "Enter" && e.target === search && visible.length) choose(visible[0])
    else return
    e.preventDefault()
    e.stopPropagation()
  })

  const canvas = $("#scope")
  const ctx = canvas.getContext("2d")
  function draw(trace, peak = Math.max(...trace.map(Math.abs))) {
    $(".master").style.setProperty("--level", Math.min(100, 100 * Math.sqrt(peak)) + "%")
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.beginPath()
    trace.forEach((value, i) =>
      ctx.lineTo((i * canvas.width) / (trace.length - 1), canvas.height * (0.5 - value * 0.8)),
    )
    ctx.lineWidth = 2.5
    ctx.strokeStyle = themePaint(ctx, "Header", "LineColor", "#a781ff")
    ctx.stroke()
  }
  draw([0, 0])
  function receive(obj) {
    if (obj.settings) return false
    if (obj.trace) {
      draw(obj.trace)
      return true
    }
    if (capturing && (obj.error || obj.captured)) {
      const { resolve, reject } = capturing
      capturing = null
      if (obj.error) reject(Error(obj.error))
      else resolve(obj.captured)
      return true
    }
    // A host-initiated capture is a document reply, never a UI snapshot.
    if (obj.captured) return true
    if (obj.error) finishChoice()
    return false
  }
  function remember(record) {
    if (pending) pending.saved = record
  }
  return { update, receive, remember, draw, capture }
}
