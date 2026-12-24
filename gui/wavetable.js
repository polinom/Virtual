import { themePaint, themeColor } from "./theme.js"
import { makeTable, importTable, tables } from "./tones.js"
const N = 2048,
  bins = 128,
  prefix = "virtual.wave."
function register(map, data) {
  const name = data.name
  map.set(prefix + name, {
    name,
    folder: "User",
    standalone: true,
    file: new File([JSON.stringify(data)], name + ".vitaltable"),
    make: () => structuredClone(data),
  })
}
export function restoreTables(map) {
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix)) register(map, JSON.parse(localStorage.getItem(key)))
  } catch {}
}
// In-place radix-2 transform. Keep every bin outside the visible strip intact.
function transform(re, im, inverse = false) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let width = 2; width <= N; width *= 2)
    for (let k = 0; k < width / 2; k++) {
      const angle = ((inverse ? 2 : -2) * Math.PI * k) / width,
        c = Math.cos(angle),
        s = Math.sin(angle)
      for (let i = k; i < N; i += width) {
        const j = i + width / 2,
          x = re[j] * c - im[j] * s,
          y = re[j] * s + im[j] * c
        re[j] = re[i] - x
        im[j] = im[i] - y
        re[i] += x
        im[i] += y
      }
    }
  if (inverse) for (let i = 0; i < N; i++) re[i] /= N
}
function wav(samples) {
  const data = new ArrayBuffer(44 + 2 * samples.length),
    v = new DataView(data)
  for (const [i, str] of [
    [0, "RIFF"],
    [8, "WAVEfmt "],
    [36, "data"],
  ])
    Array.from(str, (s, j) => v.setUint8(i + j, s.charCodeAt(0)))
  for (const [i, x] of [
    [4, data.byteLength - 8],
    [16, 16],
    [24, 44100],
    [28, 88200],
    [40, data.byteLength - 44],
  ])
    v.setUint32(i, x, true)
  for (const [i, x] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    v.setUint16(i, x, true)
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true))
  return data
}
const modifiers = {
  "Wave Warp": [
    { horizontal_asymmetric: false, vertical_asymmetric: false },
    { horizontal_power: [1, -32, 32], vertical_power: [0, -32, 32] },
  ],
  "Phase Shift": [{ style: 0 }, { phase: [0, -6.28, 6.28], mix: [1, 0, 1] }],
  "Wave Window": [{ window_shape: 0 }, { left_position: [0.1, 0, 1], right_position: [0.9, 0, 1] }],
  "Frequency Filter": [
    { style: 0, normalize: true },
    { cutoff: [5, -16, 16], shape: [0, -1, 1] },
  ],
  "Slew Limiter": [{}, { up_run_rise: [2, 0, 128], down_run_rise: [2, 0, 128] }],
  "Wave Folder": [{}, { fold_boost: [2, 0, 128] }],
}
export async function openWavetable(ui, index, user) {
  const { button, group, el, drag, select, message, clamp } = ui
  let table = (await ui.capture()).settings.wavetables[index],
    g = 0,
    c = 0,
    f = 0,
    gridX = 6,
    gridY = 4,
    snap = true,
    busy = false
  const dialog = el("dialog", "wave-editor"),
    title = el("input"),
    menu = el("div", "we-menu"),
    notice = el("div", "we-notice"),
    toolbar = el("div", "we-toolbar"),
    tracks = el("div", "we-tracks")
  const part = () => table.groups[g].components[c],
    frame = () => part().keyframes[f]
  const history = [],
    future = []
  const state = () => ({ table: structuredClone(table), g, c, f })
  let saved = state()
  function restore(s) {
    ;({ table, g, c, f } = structuredClone(s))
  }
  function report(text) {
    notice.textContent = text
    clearTimeout(report.timeout)
    report.timeout = setTimeout(() => (notice.textContent = ""), 4500)
  }
  function commit(mode = "edit") {
    if (busy) return
    busy = true
    dialog.classList.add("waiting")
    dialog.inert = true
    function done(e) {
      const data = e.detail
      if (!data.error && !data.tables) return
      window.removeEventListener("tableState", done)
      busy = false
      dialog.classList.remove("waiting")
      dialog.inert = false
      if (data.error) {
        restore(saved)
        report(data.error)
      } else {
        if (mode === "undo") {
          history.pop()
          future.push(saved)
        } else {
          history.push(saved)
          if (mode === "redo") future.pop()
          else future.length = 0
        }
        while (history.length > 12) history.shift()
        saved = state()
      }
      refresh()
    }
    window.addEventListener("tableState", done)
    message({ asset: "table", index, data: table })
  }
  function undoEdit(back) {
    const next = (back ? history : future).at(-1)
    if (next && !busy) {
      restore(next)
      commit(back ? "undo" : "redo")
    }
  }
  function replace(data) {
    table = data
    g = c = f = 0
    commit()
  }
  async function cycle(step) {
    const list = [...tables, ...user.values()],
      i = list.findIndex((item) => item.name === table.name)
    try {
      const data = await list[(Math.max(0, i) + step + list.length) % list.length].make()
      if (dialog.open && !busy) replace(data)
    } catch (e) {
      report(e.message)
    }
  }
  const undo = button("↶", () => undoEdit(true)),
    redo = button("↷", () => undoEdit(false))
  title.setAttribute("aria-label", "Table name")
  title.onchange = () => {
    if (!title.value.trim()) return (title.value = table.name)
    table.name = title.value.trim()
    commit()
  }
  title.onkeydown = (e) => {
    if (e.key === "Enter") title.blur()
  }
  function download(data, ext) {
    const link = el("a")
    link.href = URL.createObjectURL(new Blob([data]))
    link.download = table.name + ext
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
  }
  const file = el("input")
  file.type = "file"
  file.accept = ".vitaltable"
  file.onchange = async () => {
    try {
      const input = file.files[0]
      if (!input) return
      if (input.size > 4194304) throw Error("Table exceeds 4 MiB")
      const data = importTable(
        JSON.parse((await input.text()).replace(/\0+$/, "")),
        input.name.replace(/\.vitaltable$/i, ""),
      )
      replace(data)
    } catch (e) {
      report(e.message)
    } finally {
      file.value = ""
    }
  }
  const toggle = button("☰", () => (menu.hidden = !menu.hidden))
  menu.hidden = true
  function saveAs() {
    const form = el("dialog", "we-save")
    const name = el("input")
    name.value = table.name
    name.setAttribute("aria-label", "Save table as")
    const submit = button("Save", () => {
      const key = name.value.trim()
      if (!key) return
      const data = { ...table, name: key }
      try {
        localStorage.setItem(prefix + key, JSON.stringify(data))
        register(user, data)
        form.close()
        if (table.name !== key) {
          table = data
          commit()
        } else ui.render()
        report("Saved to User · " + key)
      } catch {
        form.close()
        report("Local storage unavailable or full. Export the table to keep a copy.")
      }
    })
    name.oninput = () => {
      submit.disabled = !name.value.trim()
      submit.textContent = user.has(prefix + name.value.trim()) ? "Replace" : "Save"
    }
    name.onkeydown = (e) => {
      if (e.key === "Enter") submit.click()
    }
    name.oninput()
    form.append(
      el("div", "", "Save As Wavetable"),
      name,
      group(
        "",
        button("Cancel", () => form.close()),
        submit,
      ),
    )
    form.onclose = () => form.remove()
    dialog.append(form)
    form.showModal()
    name.select()
  }
  menu.append(
    button("Save As Wavetable", saveAs),
    button("Import Wavetable", () => file.click()),
    button("Export Wavetable", () => download(JSON.stringify(table), ".vitaltable")),
    button("Export to .wav File", () => request(-1)),
    button("Synthesize Preset to Table", () => request(-2)),
  )
  dialog.onclick = (e) => {
    if (e.target !== toggle) menu.hidden = true
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === "Escape" && !menu.hidden) {
      e.preventDefault()
      menu.hidden = true
    }
    if (e.target.tagName !== "INPUT" && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault()
      undoEdit(!e.shiftKey)
    }
  }
  undo.setAttribute("aria-label", "Undo table edit")
  redo.setAttribute("aria-label", "Redo table edit")
  toggle.setAttribute("aria-label", "Wavetable menu")
  const head = group(
    "we-head",
    group(
      "we-name",
      button("‹", () => cycle(-1)),
      title,
      button("›", () => cycle(1)),
    ),
    undo,
    redo,
    toggle,
    menu,
    button("×", () => dialog.close(), "we-close"),
  )
  const wave = ui.graph("we-wave", 2560, 560),
    mag = ui.graph("we-mag", 2560, 248),
    phase = ui.graph("we-phase", 2560, 112)
  const gear = button(
    "⚙",
    () => {
      snap = !snap
      gear.classList.toggle("off", !snap)
    },
    "we-gear",
  )
  gear.title = "Toggle grid snapping · Hold Shift for freehand"
  dialog.append(head, group("we-body", wave, mag, phase, toolbar, gear), tracks, notice)
  let samples,
    re,
    im,
    position,
    editing = false
  function request(frame) {
    message({ tableRender: index, frame })
  }
  function onRender({ detail: values }) {
    if (values[1] !== index) return
    const data = values.slice(3),
      at = values[2]
    if (at === -1) return download(wav(data), ".wav")
    if (at === -2) {
      const cycles = Array.from({ length: data.length / N }, (_, i) => data.slice(i * N, (i + 1) * N))
      return replace(makeTable(table.name + " Render", cycles))
    }
    if (at === position && !editing) load(data)
  }
  window.addEventListener("tableRender", onRender)
  dialog.onclose = () => {
    window.removeEventListener("tableRender", onRender)
    dialog.remove()
  }
  function load(data) {
    samples = data
    re = Float64Array.from(data)
    im = new Float64Array(N)
    transform(re, im)
    paint()
  }
  function paint() {
    const ctx = wave.getContext("2d"),
      w = wave.width,
      h = wave.height
    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = "#ffffff10"
    for (let i = 0; i <= gridX; i++) {
      const x = (i * w) / gridX
      ctx.fillRect(x, 0, 1, h)
      for (let j = 0; j <= gridY; j++) {
        const y = (j * h) / gridY
        if (!i) ctx.fillRect(0, y, w, 1)
        ctx.beginPath()
        ctx.arc(x, y, Math.min(27, w / gridX / 3, h / gridY / 3), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.beginPath()
    samples.forEach((v, i) => ctx.lineTo((i * w) / (N - 1), h * (0.5 - 0.495 * v)))
    ctx.strokeStyle = themePaint(ctx, "WavetableEditor", "LineColor", "#af89ff")
    ctx.lineWidth = 2.5
    ctx.stroke()
    ctx.lineTo(w, h / 2)
    ctx.lineTo(0, h / 2)
    ctx.fillStyle = themePaint(ctx, "WavetableEditor", "LineFillColor", "#ae8aff70")
    ctx.fill()
    for (const canvas of [mag, phase]) {
      const a = canvas.getContext("2d"),
        height = canvas.height
      a.clearRect(0, 0, w, height)
      a.fillStyle = themeColor("WavetableEditor", "BarColor", "#af89ff")
      for (let i = 1; i <= bins; i++) {
        const level =
          canvas === mag
            ? Math.min(1, (Math.hypot(re[i], im[i]) * i) / N)
            : 0.5 + Math.atan2(im[i], re[i]) / (2 * Math.PI)
        a.fillRect((i - 1) * 20 + 1, height, 18, -level * height)
      }
    }
  }
  for (const canvas of [wave, mag, phase])
    drag(canvas, (e, r) => {
      if (!frame().wave_data || busy) return
      editing = true
      showFrame()
      let previous
      function move(m) {
        let x = clamp((m.clientX - r.left) / r.width),
          y = clamp(1 - (m.clientY - r.top) / r.height)
        if (canvas === wave && snap && !m.shiftKey) {
          const sx = Math.round(x * gridX) / gridX,
            sy = Math.round(y * gridY) / gridY
          if (Math.hypot((x - sx) * r.width, (y - sy) * r.height) < r.width * 0.011) {
            x = sx
            y = sy
          }
        }
        const k = canvas === wave ? Math.round(x * (N - 1)) : Math.min(bins, 1 + Math.floor(x * bins))
        const start = previous?.k ?? k
        for (let i = Math.min(start, k); i <= Math.max(start, k); i++) {
          const v = start === k ? y : previous.y + ((y - previous.y) * (i - start)) / (k - start)
          if (canvas === wave) samples[i] = 2 * v - 1
          else {
            const amp = canvas === mag ? (v * N) / i : Math.hypot(re[i], im[i])
            const angle = canvas === phase ? (v - 0.5) * 2 * Math.PI : Math.atan2(im[i], re[i])
            re[N - i] = re[i] = amp * Math.cos(angle)
            im[i] = amp * Math.sin(angle)
            im[N - i] = -im[i]
          }
        }
        previous = { k, y }
        if (canvas === wave) load(samples)
        else {
          const real = re.slice()
          transform(real, im.slice(), true)
          samples = Float32Array.from(real)
          paint()
        }
      }
      move(e)
      return {
        move,
        end() {
          editing = false
          frame().wave_data = makeTable("", [samples]).groups[0].components[0].keyframes[0].wave_data
          commit()
        },
      }
    })
  function field(name, value, min, max, step, apply) {
    const input = el("input")
    Object.assign(input, { type: "number", min, max, step, value })
    input.setAttribute("aria-label", name)
    input.onchange = () => apply(clamp(+input.value, min, max))
    return group("we-field", el("span", "", name), input)
  }
  function controls() {
    const source = part(),
      key = frame()
    for (const canvas of [wave, mag, phase]) canvas.style.cursor = key.wave_data ? "crosshair" : "default"
    toolbar.replaceChildren()
    if (key.wave_data) {
      toolbar.append(
        select(
          "Blend",
          ["No Blend", "Time Blend", "Spectral Blend", "Time Cubic", "Spectral Cubic"],
          source.interpolation_style === 0
            ? 0
            : source.interpolation + (source.interpolation_style === 2 ? 3 : 1),
          (i) => {
            source.interpolation_style = Math.ceil(i / 2)
            source.interpolation = i % 2 === 0 ? 1 : 0
            commit()
          },
        ),
        field("Grid X", gridX, 1, 64, 1, (x) => {
          gridX = Math.round(x)
          paint()
        }),
        field("Grid Y", gridY, 1, 32, 1, (y) => {
          gridY = Math.round(y)
          paint()
        }),
      )
    } else if (Object.hasOwn(modifiers, source.type)) {
      const [options, params] = modifiers[source.type]
      for (const name of Object.keys(options)) {
        if (typeof options[name] === "boolean")
          toolbar.append(
            button(
              name.replaceAll("_", " "),
              () => {
                source[name] = !source[name]
                commit()
              },
              source[name] ? "active" : "",
            ),
          )
        else
          toolbar.append(
            field(name, source[name], 0, source.type === "Frequency Filter" ? 3 : 4, 1, (v) => {
              source[name] = Math.round(v)
              commit()
            }),
          )
      }
      for (const [name, [, min, max]] of Object.entries(params))
        toolbar.append(
          field(name.replaceAll("_", " "), key[name], min, max, 0.01, (v) => {
            key[name] = v
            commit()
          }),
        )
    } else toolbar.append(el("span", "", source.type + " · Rendered preview"))
  }
  function showFrame() {
    const key = frame()
    position = key.position
    if (key.wave_data)
      load(new Float32Array(Uint8Array.from(atob(key.wave_data), (s) => s.charCodeAt(0)).buffer))
    else request(position)
  }
  function choose(label, names, action) {
    const node = select(label, ["✚  " + label, ...names], 0, (i) => {
      if (i) action(i - 1)
    })
    node.options[0].disabled = true
    return node
  }
  function mark(at) {
    tracks.style.setProperty("--cursor", (at / 256) * 100 + "%")
    tracks.querySelector(".we-index").textContent = at
  }
  function timeline() {
    const scroll = tracks.scrollTop
    tracks.replaceChildren()
    const ruler = el("div", "we-ruler")
    const at = (e, r) => Math.round(256 * clamp((e.clientX - r.left) / r.width))
    drag(ruler, (e, r) => {
      const move = (m) => {
        position = at(m, r)
        mark(position)
        request(position)
        ui.change("osc_" + (index + 1) + "_wave_frame", position)
      }
      move(e)
      return { move }
    })
    ruler.title = "Drag to audition rendered frames"
    tracks.append(el("div", "we-index"), ruler)
    for (const [gi, layer] of table.groups.entries()) {
      for (const [ci, component] of layer.components.entries()) {
        const active = gi === g && ci === c
        const label = button(
          component.type,
          () => {
            g = gi
            c = ci
            f = 0
            refresh()
          },
          active ? "active" : "",
        )
        const row = el("div", "we-row")
        row.title = "Double-click to add a keyframe · Drag to move · Right-click to remove"
        row.ondblclick = (e) => {
          if (e.target !== row) return
          const pos = at(e, row.getBoundingClientRect()),
            frames = component.keyframes
          if (frames.some((x) => x.position === pos)) return
          const clone = structuredClone(
            frames.reduce((a, b) => (Math.abs(a.position - pos) < Math.abs(b.position - pos) ? a : b)),
          )
          clone.position = pos
          frames.push(clone)
          frames.sort((a, b) => a.position - b.position)
          g = gi
          c = ci
          f = frames.indexOf(clone)
          commit()
        }
        const remove = button("×", () => {
          if (ci) layer.components.splice(ci, 1)
          else table.groups.splice(gi, 1)
          g = c = f = 0
          commit()
        })
        remove.disabled = !ci && table.groups.length === 1
        remove.title = "Remove " + component.type
        tracks.append(group("we-label", label, remove), row)
        const keys = component.keyframes
        keys.forEach((key, i) => {
          const diamond = button("", null, active && i === f ? "active" : "")
          diamond.style.left = (key.position / 256) * 100 + "%"
          diamond.setAttribute("aria-label", component.type + " frame " + key.position)
          diamond.oncontextmenu = (e) => {
            e.preventDefault()
            if (keys.length === 1) return
            keys.splice(i, 1)
            g = gi
            c = ci
            f = Math.min(i, keys.length - 1)
            commit()
          }
          drag(diamond, (e) => {
            const r = row.getBoundingClientRect(),
              initial = key.position
            g = gi
            c = ci
            f = i
            mark(initial)
            return {
              move(m) {
                key.position = clamp(
                  initial + Math.round(((m.clientX - e.clientX) * 256) / r.width),
                  (keys[i - 1]?.position ?? -1) + 1,
                  (keys[i + 1]?.position ?? 257) - 1,
                )
                diamond.style.left = (key.position / 256) * 100 + "%"
                mark(key.position)
              },
              end() {
                if (initial !== key.position) commit()
                else refresh()
              },
            }
          })
          row.append(diamond)
        })
      }
      const names = Object.keys(modifiers)
      const add = choose("Add Modifier", names, (i) => {
        const type = names[i],
          [options, params] = modifiers[type]
        const key = { position: 0 }
        for (const name in params) key[name] = params[name][0]
        layer.components.push({ type, ...options, interpolation_style: 1, keyframes: [key] })
        g = gi
        c = layer.components.length - 1
        f = 0
        commit()
      })
      add.disabled = layer.components.length >= 16
      tracks.append(add, el("div", "we-row"))
    }
    const add = choose(
      "Add Source",
      tables.map((t) => t.name),
      (i) => {
        table.groups.push(tables[i].make().groups[0])
        g = table.groups.length - 1
        c = f = 0
        commit()
      },
    )
    add.disabled = table.groups.length >= 16
    tracks.append(add, el("div", "we-row"))
    const option = (label, key) =>
      button(
        label,
        () => {
          table[key] = !table[key]
          commit()
        },
        table[key] ? "on" : "",
      )
    tracks.append(
      group("we-options", option("Normalize Table", "full_normalize"), option("Remove DC", "remove_all_dc")),
      el("div", "we-row"),
    )
    const tail = el("div", "we-tail")
    tracks.append(tail)
    mark(position)
    tracks.scrollTop = scroll
  }
  function refresh() {
    title.value = table.name || "Init"
    undo.disabled = !history.length
    redo.disabled = !future.length
    showFrame()
    controls()
    timeline()
  }
  document.body.append(dialog)
  dialog.showModal()
  refresh()
}
