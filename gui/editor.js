import bank from "./bank.js"

// Hosts may size the iframe to 75% of the requested logical bounds.
function fit() {
  const zoom = Math.min(1, innerWidth / 1060, innerHeight / 660)
  if (!zoom) return
  Object.assign(document.body.style, { zoom, width: innerWidth / zoom + "px", height: innerHeight / zoom + "px" })
}
window.addEventListener("resize", fit)
fit()

const $ = (sel) => document.querySelector(sel)
const article = $("article")
const message = (obj) => parent.postMessage(new TextEncoder().encode(JSON.stringify(obj)), "*")
const prettify = (s) => s.replaceAll("_", " ").replace(/\b\w/g, (a) => a.toUpperCase())
const range = (n) => Array.from({ length: n }, (_, i) => i)
const fx = ["chorus", "compressor", "delay", "distortion", "eq", "filter_fx", "flanger", "phaser", "reverb"]
const colors = ["#b297ff", "#35e6bb", "#ff99e9", "#ff7979", "#fff6e1", "#ffb65d", "#ffd740", "#40c4ff", "#98a1ff"]
const tempo = ["Freeze", "32/1", "16/1", "8/1", "4/1", "2/1", "1/1", "1/2", "1/4", "1/8", "1/16", "1/32", "1/64"]
let patch,
  params = {},
  page = "Voice",
  env = 1,
  lfo = 1,
  query = "",
  held
function el(tag, cls = "", text = "") {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
function group(cls, ...children) {
  const box = el("div", cls)
  box.append(...children)
  return box
}
function button(text, click, cls = "") {
  const node = el("button", cls, text)
  node.onclick = click
  return node
}
function select(label, values, active, change) {
  const input = el("select")
  input.setAttribute("aria-label", label)
  values.forEach((s, i) => input.add(new Option(s, i, false, i === active)))
  input.onchange = () => change(+input.value)
  return input
}
function change(key, value) {
  const p = params[key]
  if (!Number.isFinite(value)) return
  p.v = Math.min(p.max, Math.max(p.min, p.step ? Math.round(value) : value))
  message({ id: p.id, value: p.v })
  if (key === "volume") $("#volume").value = p.v
  if (key.startsWith("env_") && $("#envGraph")) $("#envGraph").replaceWith(envelope())
}
function labelFor(key, v) {
  if (/^env_\d+_(attack|decay|release|hold|delay)$/.test(key))
    return v ** 4 < 1 ? (v ** 4 * 1000).toFixed(1) + " ms" : (v ** 4).toFixed(2) + " s"
  if (key.endsWith("_tempo")) return tempo[v]
  if (key === "oversampling") return 2 ** v + "×"
  return String(+v.toFixed(3))
}
function knob(key, label) {
  const p = params[key]
  const text = el("span", "", label)
  const node = group("knob", el("div", "face"), text)
  node.title = p.name + " · Drag vertically, Shift for fine adjustment, double-click to reset"
  node.tabIndex = 0
  node.setAttribute("role", "slider")
  node.setAttribute("aria-label", p.name)
  node.setAttribute("aria-valuemin", p.min)
  node.setAttribute("aria-valuemax", p.max)
  const update = () => {
    node.style.setProperty("--fill", (270 * (p.v - p.min)) / (p.max - p.min) + "deg")
    node.setAttribute("aria-valuenow", p.v)
    text.textContent = node.matches(":hover,:focus,.drag") ? labelFor(key, p.v) : label
  }
  update()
  node.onpointerenter = node.onpointerleave = node.onblur = node.onfocus = update
  node.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    let prev = e.clientY,
      value = p.v
    node.setPointerCapture(e.pointerId)
    node.classList.add("drag")
    node.onpointermove = (e) => {
      const delta = ((prev - e.clientY) * (p.max - p.min)) / (e.shiftKey ? 1200 : 145)
      value = Math.min(p.max, Math.max(p.min, value + delta))
      prev = e.clientY
      change(key, value)
      update()
    }
  }
  node.onlostpointercapture = () => {
    node.classList.remove("drag")
    node.onpointermove = null
    update()
  }
  node.ondblclick = () => {
    change(key, p.def)
    update()
  }
  node.onkeydown = (e) => {
    const dir = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
    if (!dir) return
    e.preventDefault()
    e.stopPropagation()
    change(key, p.v + dir * (p.step ? 1 : (p.max - p.min) / (e.shiftKey ? 1000 : 100)))
    update()
  }
  return node
}
function knobs(prefix, fields) {
  return fields.map((s) => {
    const [field, label] = s.split("|")
    return knob(prefix + field, label ?? prettify(field))
  })
}
function toggle(key) {
  const node = button(
    "",
    () => {
      change(key, +!params[key].v)
      node.setAttribute("aria-pressed", !!params[key].v)
      node.closest(".panel").classList.toggle("off", !params[key].v)
    },
    "power",
  )
  node.setAttribute("aria-label", params[key].name)
  node.setAttribute("aria-pressed", !!params[key].v)
  return node
}
function panel(key, cls, ...children) {
  return group("panel " + cls + (!params[key].v ? " off" : ""), ...children)
}
function plot(points, center = 100) {
  const make = (tag) => document.createElementNS("http://www.w3.org/2000/svg", tag)
  const svg = make("svg")
  svg.setAttribute("viewBox", "0 -6 300 112")
  svg.setAttribute("preserveAspectRatio", "none")
  svg.setAttribute("class", "plot")
  const path = points.map(([x, y]) => [300 * x, 100 * y].join(",")).join(" ")
  const fill = make("polygon"),
    line = make("polyline")
  fill.setAttribute("points", "0," + center + " " + path + " 300," + center)
  line.setAttribute("points", path)
  svg.append(fill, line)
  return svg
}
function oscillator(i) {
  const prefix = "osc_" + i + "_"
  const wave = patch.tables[i - 1]
  const options = select(
    "Oscillator " + i + " waveform",
    [wave.name || "Custom", "Saw", "Sine", "Triangle", "Square"],
    0,
    (n) => {
      if (n) message({ wave: i - 1, shape: n - 1 })
    },
  )
  const view = plot(
    wave.samples.map((s, j) => [j / 255, 0.5 - 0.45 * s]),
    50,
  )
  return panel(
    prefix + "on",
    "strip",
    group("rail", toggle(prefix + "on"), el("b", "", "OSC " + i)),
    ...knobs(prefix, ["transpose|Pitch", "tune", "level", "pan"]),
    group("wave", options, view),
    ...knobs(prefix, ["wave_frame|Frame", "unison_voices|Voices", "unison_detune|Detune", "phase"]),
  )
}
function filter(i) {
  const prefix = "filter_" + i + "_"
  const models = ["Analog", "Dirty", "Ladder", "Digital", "Diode", "Formant", "Comb", "Phaser"]
  return panel(
    prefix + "on",
    "filter",
    group(
      "heading",
      toggle(prefix + "on"),
      el("b", "", "Filter " + i),
      select("Filter " + i + " model", models, params[prefix + "model"].v, (n) => change(prefix + "model", n)),
    ),
    group("row", ...knobs(prefix, ["cutoff", "resonance|Res", "blend", "drive", "mix"])),
  )
}
function voice() {
  return [
    oscillator(1),
    oscillator(2),
    oscillator(3),
    panel(
      "sample_on",
      "strip sample",
      group("rail", toggle("sample_on"), el("b", "", "SMP")),
      el("div", "sample-name", patch.sample),
      ...knobs("sample_", ["transpose|Pitch", "tune", "level", "pan", "loop", "bounce", "keytrack|Track"]),
    ),
    group("filters", filter(1), filter(2)),
  ]
}
function envelope() {
  const get = (name) => params["env_" + env + "_" + name].v
  const d = get("delay"),
    a = get("attack"),
    h = get("hold"),
    c = get("decay"),
    r = get("release")
  const total = d + a + h + c + 0.55 + r
  const y = 1 - get("sustain")
  const graph = plot([
    [0, 1],
    [d / total, 1],
    [(d + a) / total, 0],
    [(d + a + h) / total, 0],
    [(d + a + h + c) / total, y],
    [(total - r) / total, y],
    [1, 1],
  ])
  graph.id = "envGraph"
  return graph
}
function mod() {
  const tabs = (n, selected, fn) =>
    range(n).map((i) =>
      button(
        i + 1,
        () => {
          fn(i + 1)
          mod()
        },
        selected === i + 1 ? "active" : "",
      ),
    )
  const line = patch.lines[lfo - 1]
  const points = range(line.num_points).map((i) => line.points.slice(2 * i, 2 * i + 2))
  const curve = line.smooth
    ? points.slice(1).flatMap(([x, y], i) =>
        range(60).map((j) => {
          const t = j / 59,
            [a, b] = points[i]
          return [a + (x - a) * t, b + ((y - b) * (1 - Math.cos(t * Math.PI))) / 2]
        }),
      )
    : points
  $("#mod").replaceChildren(
    group(
      "panel",
      group("tabs", el("b", "", "Env"), ...tabs(6, env, (i) => (env = i))),
      envelope(),
      group("row", ...knobs("env_" + env + "_", ["delay", "attack", "hold", "decay", "sustain", "release"])),
    ),
    group(
      "panel",
      group(
        "tabs",
        el("b", "", "LFO"),
        ...tabs(8, lfo, (i) => (lfo = i)),
        select(
          "LFO shape",
          [line.name || "Custom", "Triangle", "Sine", "Saw up", "Saw down", "Square"],
          0,
          (n) => {
            if (n) message({ line: lfo - 1, shape: n - 1 })
          },
        ),
      ),
      plot(curve),
      group(
        "row",
        ...knobs("lfo_" + lfo + "_", ["sync", "tempo", "frequency|Rate", "phase", "fade_time|Fade", "stereo"]),
      ),
    ),
    group(
      "panel voice",
      el("div", "heading", "Voice"),
      group(
        "row",
        ...knobs("", [
          "polyphony|Voices",
          "velocity_track|Velocity",
          "stereo_routing|Spread",
          "legato",
          "portamento_time|Glide",
          "oversampling|Quality",
        ]),
      ),
    ),
  )
}
function effects() {
  return fx.map((name, i) => {
    const prefix = name + "_",
      on = prefix + "on"
    const fields = Object.keys(params)
      .filter((k) => k.startsWith(prefix) && k !== on)
      .map((k) => k.slice(prefix.length))
    const box = panel(
      on,
      "fx",
      group("heading", toggle(on), el("b", "", prettify(name))),
      group("row", ...knobs(prefix, fields)),
    )
    box.style.setProperty("--accent", colors[i])
    return box
  })
}
function matrix() {
  const rows = [
    group(
      "tools",
      el("b", "", "Modulation routing"),
      el("span", "", "Select a source and destination, then apply"),
    ),
  ]
  const sources = ["", ...patch.sources],
    targets = ["", ...patch.targets]
  let empty = false
  for (const i of range(64)) {
    const { source, destination } = patch.routes[i] ?? { source: "", destination: "" }
    if (!source && empty) continue
    if (!source) empty = true
    const from = select(
      "Source " + (i + 1),
      sources.map((k) => prettify(k) || "Source"),
      sources.indexOf(source),
      () => {},
    )
    const to = select(
      "Destination " + (i + 1),
      targets.map((k) => params[k]?.name || prettify(k) || "Destination"),
      targets.indexOf(destination),
      () => {},
    )
    const apply = button("Apply", () => {
      if (!+from.value || !+to.value) return warn("Choose both a source and a destination.")
      message({ route: i, source: sources[from.value], destination: targets[to.value] })
    })
    const row = group(
      "route",
      el("b", "", i + 1),
      from,
      el("span", "", "→"),
      to,
      knob("modulation_" + (i + 1) + "_amount", "Amount"),
      apply,
    )
    if (source) row.append(button("Clear", () => message({ route: i, source: "", destination: "" })))
    rows.push(row)
  }
  return rows
}
function advanced() {
  const search = el("input")
  search.type = "search"
  search.placeholder = "Find a parameter"
  search.value = query
  const list = el("div", "list")
  search.oninput = () => {
    query = search.value
    const keys = Object.keys(params).filter((k) =>
      (k + " " + params[k].name).toLowerCase().includes(query.toLowerCase()),
    )
    list.replaceChildren(
      ...keys.map((key) => {
        const p = params[key],
          slider = el("input"),
          number = el("input")
        slider.type = "range"
        number.type = "number"
        for (const node of [slider, number]) {
          node.setAttribute("aria-label", p.name)
          node.min = p.min
          node.max = p.max
          node.step = p.step ? 1 : "any"
          node.value = p.v
        }
        slider.oninput = () => {
          change(key, +slider.value)
          number.value = +p.v.toFixed(5)
        }
        number.onchange = () => {
          change(key, number.valueAsNumber)
          slider.value = number.value = p.v
        }
        const label = el("span", "", p.name)
        label.title = key
        return group("param", label, slider, number)
      }),
    )
  }
  search.oninput()
  return [group("tools", el("b", "", Object.keys(params).length + " parameters"), search), list]
}
function render() {
  if (!patch) return
  const y = article.scrollTop
  article.replaceChildren(...{ Voice: voice, Effects: effects, Matrix: matrix, Advanced: advanced }[page]())
  article.scrollTop = y
  $("aside").replaceChildren(...range(4).map((i) => knob("macro_control_" + (i + 1), patch.macros[i] || "Macro " + (i + 1))))
  $("#wheels").replaceChildren(knob("pitch_wheel", "Pitch"), knob("mod_wheel", "Mod"))
  $("#volume").value = params.volume.v
  $("#name").textContent = patch.name || "Untitled"
  $("#browse").title = $("#name").textContent + " · Browse presets"
  mod()
}

const bankPanel = $("#bank")
const browse = $("#browse")
const currentPreset = () => bank.findIndex((item) => item.preset_name === patch?.name)
function closeBank() {
  bankPanel.hidden = true
  browse.setAttribute("aria-expanded", "false")
}
function choose(index) {
  closeBank()
  if (!patch) return
  release()
  message(bank[(index + bank.length) % bank.length])
}
const cards = bank.map((item, index) => {
  const card = button("", () => choose(index), "patch")
  card.append(el("b", "", item.preset_name), el("span", "", item.comments))
  return card
})
for (const style of new Set(bank.map((item) => item.preset_style))) {
  const matching = cards.filter((_, i) => bank[i].preset_style === style)
  $("#choices").append(group("sounds", el("h3", "", style), ...matching))
}
browse.onclick = () => {
  if (!bankPanel.hidden) return closeBank()
  const index = currentPreset()
  cards.forEach((card, i) => card.setAttribute("aria-current", String(index === i)))
  bankPanel.hidden = false
  browse.setAttribute("aria-expanded", "true")
  cards[Math.max(0, index)].focus({ preventScroll: true })
}
$("#previous").onclick = () => choose(Math.max(0, currentPreset()) - 1)
$("#next").onclick = () => choose(currentPreset() + 1)
$("#dismiss").onclick = closeBank
document.addEventListener("pointerdown", (e) => {
  if (!bankPanel.contains(e.target) && !browse.contains(e.target)) closeBank()
})
document.addEventListener("keydown", (e) => {
  if (!bankPanel.hidden && e.key === "Escape") {
    e.stopPropagation()
    closeBank()
    browse.focus()
  }
})
for (const tab of document.querySelectorAll("nav button"))
  tab.onclick = () => {
    $("nav .active").classList.remove("active")
    tab.classList.add("active")
    page = tab.textContent
    article.scrollTop = 0
    render()
  }
function warn(error) {
  $("#notice").textContent = error
  $("#notice").hidden = false
}
$("#notice").onclick = () => ($("#notice").hidden = true)
$("#volume").oninput = (e) => {
  if (patch) change("volume", +e.target.value)
}
$("#init").onclick = () => message({ init: true })
$("#refresh").onclick = () => message({ read: true })
$("#save").onclick = () => message({ export: true })
$("#load").onclick = () => $("#file").click()
$("#file").onchange = async (e) => {
  const file = e.target.files[0]
  e.target.value = ""
  if (!file) return
  if (file.size > 4194304) return warn("The preset exceeds the 4 MiB limit.")
  try {
    const doc = JSON.parse((await file.text()).replace(/\0$/, ""))
    if (!doc?.settings || !doc.synth_version) return warn("Choose a .vital preset.")
    parent.postMessage(await file.arrayBuffer(), "*")
  } catch {
    warn("This file could not be read as a .vital preset.")
  }
}
function release() {
  if (!held) return
  held.classList.remove("held")
  held = null
  message({ note: -1 })
}
window.addEventListener("blur", release)
for (const i of range(61)) {
  const black = [1, 3, 6, 8, 10].includes(i % 12)
  const key = button(i % 12 === 0 ? "C" + (i / 12 + 2) : "", () => {}, black ? "key black" : "key")
  const index = 7 * Math.floor(i / 12) + [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6][i % 12]
  key.style.left = ((index - (black ? 0.32 : 0)) * 100) / 36 + "%"
  key.style.width = "calc(" + ((black ? 0.64 : 1) * 100) / 36 + "% - 1px)"
  key.setAttribute("aria-label", "Preview note " + (36 + i))
  key.onpointerdown = (e) => {
    release()
    key.setPointerCapture(e.pointerId)
    key.classList.add("held")
    held = key
    message({ note: 36 + i })
  }
  key.onlostpointercapture =
    key.onpointercancel =
    key.onpointerup =
      () => {
        if (held === key) release()
      }
  $("#keys").append(key)
}
window.addEventListener("message", (e) => {
  if (e.source !== parent || !(e.data instanceof ArrayBuffer)) return
  const obj = JSON.parse(new TextDecoder().decode(e.data))
  if (obj.error) return warn("Preset unchanged. " + obj.error)
  $("#notice").hidden = true
  if (obj.settings) {
    const link = el("a")
    link.download = (obj.preset_name || "Virtual").replace(/[^a-zA-Z0-9 _-]/g, "_") + ".vital"
    link.href = URL.createObjectURL(new Blob([e.data], { type: "application/json" }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    return
  }
  patch = obj
  params = Object.fromEntries(
    obj.params.map(([key, id, v, min, max, def, step, name]) => [key, { id, v, min, max, def, step, name }]),
  )
  render()
})
message({ read: true })
