import { tables, samples, makeTable, importTable, importWav } from "./tones.js"
let menu,
  generation = 0
export const local = { tables: new Map(), samples: new Map(), lfos: new Map() }
export function localAsset(file, folder, sample) {
  const name = file.name.replace(/\.[^.]+$/, "")
  return {
    name,
    folder,
    file,
    async make() {
      if (file.size > (sample ? 8 : 4) * 1024 * 1024) throw Error("File too large")
      if (sample) return importWav(await file.arrayBuffer(), name)
      return importTable(JSON.parse((await file.text()).replace(/\0+$/, "")), name)
    },
  }
}
export function closePicker() {
  menu?.remove()
  menu = null
}
document.addEventListener("pointerdown", (e) => {
  if (!menu?.contains(e.target)) closePicker()
})
document.addEventListener("keydown", (e) => {
  if (menu && e.key === "Escape") {
    closePicker()
    e.preventDefault()
  }
})
function chooser(ui, index, name) {
  const { el, button, group, arrows, message, warn } = ui
  const sample = index < 0,
    files = sample ? local.samples : local.tables,
    entries = [...(sample ? samples : tables), ...files.values()]
  const label = sample ? "Sample" : "Oscillator " + (index + 1) + " waveform"
  // Patch snapshots replace the oscillator rows but leave the picker open.
  // Resolve the live slot on each use, including after asynchronous file reads.
  const anchor = () => document.querySelector('.table-name[data-slot="' + index + '"]')
  async function load(item) {
    const request = ++generation
    try {
      const data = await item.make()
      if (request === generation && anchor())
        message({ asset: sample ? "sample" : "table", index: Math.max(0, index), data })
    } catch (err) {
      if (request === generation && anchor()) warn("Asset unchanged. " + err.message)
    }
  }
  function addFiles(directory) {
    const input = el("input")
    input.type = "file"
    input.multiple = true
    input.accept = sample ? ".wav" : ".vitaltable"
    input.webkitdirectory = directory
    input.onchange = () => {
      if (!anchor()) return
      let first
      for (const file of input.files) {
        const path = file.webkitRelativePath || file.name
        if (!file.name.toLowerCase().endsWith(input.accept)) continue
        const folder = "Local · " + (path.split("/").slice(0, -1).join(" / ") || "Files")
        const item = localAsset(file, folder, sample)
        item.standalone = true
        files.set("file/" + path, item)
        first ??= item
      }
      if (!first) return warn("No " + input.accept + " files in selection")
      entries.splice(0, entries.length, ...(sample ? samples : tables), ...files.values())
      if (input.files.length === 1) {
        closePicker()
        load(first)
      } else open(first.folder)
    }
    input.click()
  }
  function open(initial) {
    closePicker()
    const input = el("input"),
      folders = group("table-folders"),
      list = group("table-list")
    input.type = "search"
    input.placeholder = "Search"
    input.setAttribute("aria-label", "Search " + (sample ? "samples" : "wavetables"))
    const key = "com.polinom.virtual." + (sample ? "samples" : "tables")
    let favorites = new Set(),
      folder =
        typeof initial === "string" ? initial : (entries.find((e) => e.name === name)?.folder ?? "All"),
      current = name,
      matching = []
    try {
      favorites = new Set(JSON.parse(localStorage.getItem(key) || "[]"))
    } catch {}
    function populate() {
      const words = input.value.toLowerCase().trim().split(/\s+/)
      matching = entries.filter(
        (e) =>
          (folder === "All" || (folder === "Favorites" ? favorites.has(e.name) : e.folder === folder)) &&
          words.every((w) => e.name.toLowerCase().includes(w)),
      )
      list.replaceChildren(
        ...matching.map((item) => {
          const star = button(
            favorites.has(item.name) ? "★" : "☆",
            () => {
              if (favorites.has(item.name)) favorites.delete(item.name)
              else favorites.add(item.name)
              try {
                localStorage.setItem(key, JSON.stringify([...favorites]))
              } catch {
                warn("Site storage unavailable")
              }
              populate()
            },
            "wt-star",
          )
          star.setAttribute("aria-label", "Favorite " + item.name)
          const pick = button(
            item.name,
            () => {
              current = item.name
              load(item)
              for (const row of list.children) row.classList.toggle("chosen", row.lastChild === pick)
            },
            "wt-name",
          )
          pick.ondblclick = closePicker
          return group(item.name === current ? "chosen" : "", star, pick)
        }),
      )
      if (!matching.length) list.textContent = "No matches"
    }
    folders.append(
      ...["All", "Favorites", ...new Set(entries.map((e) => e.folder))].map((f, i) => {
        const b = button(f, () => {
          folder = f
          for (const n of folders.children) n.classList.toggle("chosen", n === b)
          populate()
          list.scrollTop = 0
        })
        b.classList.toggle("chosen", f === folder)
        b.classList.add(i === 0 ? "all" : i === 1 ? "starred" : "directory")
        return b
      }),
    )
    input.oninput = populate
    input.onkeydown = (e) => {
      if (e.key === "Enter" && matching.length) {
        load(matching.find((t) => t.name === current) || matching[0])
        closePicker()
      }
      if (!["ArrowUp", "ArrowDown"].includes(e.key) || !matching.length) return
      e.preventDefault()
      const delta = e.key === "ArrowUp" ? -1 : 1
      const j = matching.findIndex((t) => t.name === current)
      const b = list.children[(j + delta + matching.length) % matching.length].lastChild
      b.click()
      list.querySelector(".chosen")?.scrollIntoView({ block: "nearest" })
    }
    const close = button("×", closePicker)
    close.setAttribute("aria-label", "Close selector")
    menu = group(
      "table-picker",
      group(
        "picker-head",
        input,
        button("Add files", () => addFiles(false), "local-file"),
        button("Add folder", () => addFiles(true), "local-file"),
        close,
      ),
      folders,
      list,
    )
    menu.setAttribute("role", "dialog")
    menu.setAttribute("aria-label", label)
    document.body.append(menu)
    const z = Number(document.body.style.zoom),
      r = anchor().getBoundingClientRect()
    menu.style.top = Math.min(r.y / z, innerHeight / z - 344) + "px"
    menu.style.left = Math.min(r.right / z + 31, innerWidth / z - 477) + "px"
    populate()
    list.querySelector(".chosen")?.scrollIntoView({ block: "nearest" })
    input.focus()
  }
  const center = button(name, open, "table-name")
  center.dataset.slot = index
  center.setAttribute("aria-label", label)
  return arrows(center, (d) => {
    const j = entries.findIndex((t) => t.name === name)
    load(entries[((j < 0 && d < 0 ? 0 : j) + d + entries.length) % entries.length])
  })
}
export function wavePanel(ui, index) {
  const {
    graph,
    patch,
    trace,
    group,
    button,
    value,
    change,
    watch,
    control,
    clamp,
    range,
    message,
    drag,
    el,
  } = ui
  const table = patch.tables[index],
    p = "osc_" + (index + 1) + "_",
    k = p + "wave_frame",
    mode = p + "view_2d"
  const c = graph("wavetable", 768, 360)
  control(c, k, "y")
  const frames = table.frames
  function at(t) {
    if (!t || frames.length < 2) return table.samples
    const f = Math.min(frames.length - 1, t / 8),
      i = Math.floor(f)
    return frames[i].map((v, j) => (v + (frames[Math.ceil(f)][j] - v) * (f - i)) / 32767)
  }
  const view = button("", () => change(mode, (value(mode) + 2) % 3), "view-mode")
  view.title = "Change wavetable view"
  let current
  const history = []
  c.preview = (samples) => {
    if ((!samples || !value(p + "on")) && !current) return
    current = samples && value(p + "on") && samples.some((v) => v !== 0) ? Array.from(samples) : null
    if (current) {
      history.unshift(current)
      if (history.length > 6) history.pop()
    } else history.length = 0
    draw()
  }
  watch([k, mode], draw)
  function draw() {
    const a = current ?? at(value(k))
    view.textContent = ["3D", "2D", "SP"][value(mode)]
    if (value(mode) === 1) {
      c.getContext("2d").clearRect(0, 0, c.width, c.height)
      for (const [i, row] of history.slice(1).entries())
        trace(
          c,
          row.map((y, j) => [j / (row.length - 1), 0.5 - 0.25 * y]),
          "rgba(181,148,255," + (0.35 - 0.06 * i) + ")",
          0.5,
          0.18,
          false,
        )
      trace(
        c,
        a.map((y, i) => [i / (a.length - 1), 0.5 - 0.25 * y]),
        "#ac88ff",
        0.5,
        0.63,
        false,
      )
    } else if (value(mode) === 0) {
      const layer = (t, active) => {
        const data = active ? a : at(t),
          z = t / 256
        trace(
          c,
          data.map((y, i) => [
            0.035 + 0.24 * z + (0.68 * i) / (data.length - 1),
            0.78 - 0.455 * z - 0.128 * y,
          ]),
          active ? "#bb99ff" : "#574682",
          0.78 - 0.455 * z,
          active ? 0.15 : 0.2,
          false,
        )
      }
      c.getContext("2d").clearRect(0, 0, c.width, c.height)
      for (let i = 32; i >= 0; i--) layer(i * 8, false)
      layer(value(k), true)
    } else {
      const ctx = c.getContext("2d")
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.fillStyle = "#aa85fa"
      for (let h = 1; h <= 64; h++) {
        let x = 0,
          y = 0
        a.forEach((v, i) => {
          const t = (2 * Math.PI * h * i) / a.length
          x += v * Math.cos(t)
          y += v * Math.sin(t)
        })
        const height = Math.sqrt(Math.hypot(x, y) / a.length) * 280
        ctx.fillRect((h - 1) * 12, 300 - height, 9, height)
      }
    }
  }
  const pencil = button(
    "",
    () => {
      const canvas = graph("draw", 1024, 360)
      const original = at(value(k))
      const data = Float32Array.from(
        { length: 2048 },
        (_, i) => original[Math.floor((i * original.length) / 2048)],
      )
      const paint = () =>
        trace(
          canvas,
          Array.from(data, (y, i) => [i / 2047, 0.5 - 0.48 * y]),
          "#a987ff",
          0.5,
          0.45,
        )
      paint()
      drag(canvas, (e, r) => {
        let prev
        function move(m) {
          const x = Math.round(2047 * clamp((m.clientX - r.x) / r.width)),
            y = clamp((0.5 - (m.clientY - r.y) / r.height) / 0.48, -1, 1)
          if (prev && prev.x !== x)
            for (let i = Math.min(x, prev.x); i <= Math.max(x, prev.x); i++)
              data[i] = prev.y + ((y - prev.y) * (i - prev.x)) / (x - prev.x)
          data[x] = y
          prev = { x, y }
          paint()
        }
        move(e)
        return { move }
      })
      closePicker()
      menu = group(
        "drawing",
        el("div", "", "Draw a single cycle · OSC " + (index + 1)),
        canvas,
        group(
          "inline",
          button("Cancel", closePicker),
          button("Replace table", () => {
            message({ asset: "table", index, data: makeTable("Drawn", [data]) })
            closePicker()
          }),
        ),
      )
      document.body.append(menu)
    },
    "rename",
  )
  pencil.setAttribute("aria-label", "Draw wavetable " + (index + 1))
  return group("wave-panel", c, chooser(ui, index, table.name), view, pencil)
}
export function samplePanel(ui) {
  const { graph, patch, trace, group } = ui
  const c = graph("pcm")
  const points = patch.peaks.map((y, i) => [i / 255, 0.64 - 0.26 * y])
  trace(
    c,
    points.concat(
      points
        .slice()
        .reverse()
        .map(([x, y]) => [x, 1.28 - y]),
    ),
    "#aa89ff",
    0.64,
    0.65,
  )
  return group("wave-panel", c, chooser(ui, -1, patch.sample))
}
