import { createThemes, themePaint, themeColor, themeSize } from "./theme.js"
import { wavePanel, samplePanel, closePicker, local } from "./tables.js"
import { createAssignments } from "./assignments.js"
import { rack, matrix } from "./rack.js"
import { createLibrary } from "./library.js"

// Hosts may size the iframe to 75% of the requested logical bounds.
function fit() {
  const zoom = Math.min(innerWidth / 1090, innerHeight / 635)
  if (!zoom) return
  Object.assign(document.body.style, {
    zoom,
    width: innerWidth / zoom + "px",
    height: innerHeight / zoom + "px",
  })
}
window.addEventListener("resize", fit)
fit()

const $ = (sel) => document.querySelector(sel)
const article = $("article")
const message = (obj) => parent.postMessage(new TextEncoder().encode(JSON.stringify(obj)), "*")
const prettify = (s) => s.replaceAll("_", " ").replace(/\b\w/g, (a) => a.toUpperCase())
const range = (n) => Array.from({ length: n }, (_, i) => i)
const tempo = [
  "Freeze",
  "32/1",
  "16/1",
  "8/1",
  "4/1",
  "2/1",
  "1/1",
  "1/2",
  "1/4",
  "1/8",
  "1/16",
  "1/32",
  "1/64",
]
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
  delete patch.inactiveMorphs[key]
  p.v = Math.min(p.max, Math.max(p.min, p.step ? Math.round(value) : value))
  message({ id: p.id, value: p.v })
  if (key === "volume") $("#volume").value = p.v
  for (const fn of watchers.get(key) ?? []) fn()
}
const watchers = new Map()
function watch(keys, fn) {
  for (const key of keys) {
    if (!watchers.has(key)) watchers.set(key, [])
    watchers.get(key).push(fn)
  }
  fn()
}
let live = {},
  rightLive = {},
  painting = false,
  hertz = false,
  showParams = false
const value = (k) => (painting ? live[k] : undefined) ?? params[k].v
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x))
const norm = (k) => (value(k) - params[k].min) / (params[k].max - params[k].min)
const channelValue = (k, right) => (painting && right ? rightLive[k] : undefined) ?? value(k)
const splitValue = k => painting && Math.abs(rightLive[k] - live[k]) > 0.0001
// Draw the editable side once. Overlay a second response only for distinct totals.
function watchStereo(keys, draw) {
  watch(keys, () => {
    draw(value, norm, false)
    if (keys.some(splitValue)) {
      const read = k => channelValue(k, true)
      draw(read, k => (read(k) - params[k].min) / (params[k].max - params[k].min), true)
    }
  })
}
const setNorm = (k, n) => change(k, params[k].min + n * (params[k].max - params[k].min))
// Keep typed values in the same units as the effect knob readout.
const scaled = (factor, unit) => ({ unit, display: (v) => v * factor, raw: (v) => v / factor })
const exponential = (factor, unit) => ({
  unit,
  display: (v) => factor * 2 ** v,
  raw: (v) => Math.log2(v / factor),
})
const rampTime = {
  unit: " s",
  display: v => v <= -10 ? 0 : 2 ** v,
  raw: seconds => seconds <= 0 ? -10 : Math.log2(seconds),
}
const milliseconds = exponential(1000, " ms")
const angle = scaled(360, "°")
const percent = scaled(100, "%")
const effectUnits = {
  reverb_decay_time: exponential(1, " s"),
  reverb_chorus_frequency: exponential(1, " Hz"),
  reverb_chorus_amount: { unit: "%", display: (v) => 100 * v * v, raw: (v) => Math.sqrt(v / 100) },
  reverb_size: percent,
  reverb_delay: scaled(1000, " ms"),
  reverb_dry_wet: percent,
  flanger_phase_offset: angle,
  phaser_phase_offset: angle,
  flanger_dry_wet: scaled(200, "%"),
  flanger_feedback: percent,
  flanger_mod_depth: percent,
  phaser_dry_wet: percent,
  phaser_feedback: percent,
  chorus_feedback: percent,
  chorus_dry_wet: percent,
  chorus_mod_depth: percent,
  chorus_delay_1: milliseconds,
  chorus_delay_2: milliseconds,
}
// One reversible mapping for keyboard entry, hover text and accessibility.
const frequencyUnits = {
  unit: " Hz",
  display: (v) => 440 * 2 ** ((v - 69) / 12),
  raw: (hz) => 69 + 12 * Math.log2(hz / 440),
}
function unitsFor(k) {
  if (effectUnits[k]) return effectUnits[k]
  if (/^modulation_\d+_ramp_(up|down)$/.test(k)) return rampTime
  if (k.endsWith("_cutoff")) return hertz ? frequencyUnits : scaled(1, " st")
  if (/^filter_(1|2|fx)_(keytrack|formant_spread)$/.test(k)) return percent
  if (k.endsWith("_frequency")) return exponential(1, " Hz")
  if (k.endsWith("_voices")) return scaled(k === "chorus_voices" ? 4 : 1, "v")
  if (k.endsWith("_tune")) return scaled(100, " c")
  if (k.endsWith("_transpose")) return scaled(1, " st")
  if (/^osc_\d+_phase$/.test(k)) return angle
  if (/^env_\d+_(delay|attack|hold|decay|release)$/.test(k))
    return { unit: " ms", display: v => 1000 * v ** 4, raw: ms => (ms / 1000) ** 0.25 }
  if (/^(osc_\d+|sample)_level$/.test(k))
    return { unit: "%", display: v => 100 * v * v, raw: n => Math.sqrt(n / 100) }
  if (k === "volume") return { unit: " dB", display: v => Math.sqrt(v) - 80, raw: db => Math.max(0, db + 80) ** 2 }
  if (k.startsWith("macro_control_")) return percent
  const { unit, factor, offset, scale } = params[k]
  if (scale === 6) return exponential(factor, " s")
  if (scale === 2) return {unit, display: v => factor * v * v, raw: v => Math.sqrt(v / factor)}
  if (scale === 1) return {unit, display: v => (v + offset) * factor, raw: v => v / factor - offset}
  return scaled(1, "")
}
function format(k, v, compact = false) {
  if (k.endsWith("_tempo")) return tempo[v]
  const units = unitsFor(k)
  if (units === rampTime && v <= -10) return "Off"
  if (k.endsWith("_detune_range")) return v.toFixed(3)
  const value = units.display(v)
  if (compact && /^osc_\d+_(phase|transpose|tune)$/.test(k)) return String(Math.round(value))
  const digits = k.endsWith("_unison_detune") ? 1 : 3
  return +value.toFixed(digits) + units.unit
}
function parseValue(k, text) {
  const input = text.trim().toLowerCase()
  if (k.endsWith("_tempo")) {
    const i = tempo.findIndex(t => t.toLowerCase() === input)
    if (i >= 0) return i
  }
  const units = unitsFor(k)
  if (units === rampTime && input === "off") return -10
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/.exec(input)
  if (!match) return NaN
  let n = Number(match[1])
  const suffix = match[2], unit = units.unit.trim().toLowerCase()
  if (suffix && suffix !== unit) {
    if (suffix === "s" && unit === "ms") n *= 1000
    else if (suffix === "ms" && unit === "s") n /= 1000
    else if (suffix === "khz" && unit === "hz") n *= 1000
    else if (k.endsWith("_cutoff") && ["khz","hz"].includes(suffix))
      return frequencyUnits.raw(n * (suffix === "khz" ? 1000 : 1))
    else return NaN
  }
  return units.raw(n)
}
function drag(node, start) {
  node.style.touchAction = "none"
  node.onpointerdown = (e) => {
    if (e.button !== 0) return
    const active = start(e, node.getBoundingClientRect())
    if (!active) return
    e.preventDefault()
    node.setPointerCapture(e.pointerId)
    node.classList.add("drag")
    node.onpointermove = active.move
    node.onlostpointercapture = () => {
      node.onpointermove = node.onlostpointercapture = null
      node.classList.remove("drag")
      active.end?.()
    }
  }
}
const popup = el("output", "readout")
document.body.append(popup)
let hide, hover, owner
function dismiss() {
  clearTimeout(hide)
  clearTimeout(hover)
  popup.hidden = true
  owner = null
}
function positionReadout(field, node) {
  const r = node.getBoundingClientRect(), z = Number(document.body.style.zoom) || 1
  const half = field.offsetWidth / 2 + 4
  field.style.left = clamp((r.x + r.width / 2) / z, half, innerWidth / z - half) + "px"
  const above = r.top / z - field.offsetHeight - 5
  field.style.top = (above < 0 ? r.bottom / z + 5 : above) + "px"
}
function tip(node, label, sticky = false) {
  dismiss()
  if (!node.isConnected || $("input.readout")) return
  owner = node
  popup.textContent = label
  popup.hidden = false
  positionReadout(popup, node)
  if (!sticky) hide = setTimeout(dismiss, 900)
}
popup.hidden = true
function enter(node, k) {
  dismiss()
  $("input.readout")?.blur()
  const p = params[k], field = el("input", "readout")
  field.type = "text"
  field.value = format(k, p.v)
  const original = field.value
  field.setAttribute("aria-label", "Enter " + p.name)
  document.body.append(field)
  positionReadout(field, node)
  field.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === "Escape") {
      field.onblur = null
      field.remove()
      node.focus()
    } else if (e.key === "Enter") {
      if (!Number.isFinite(parseValue(k, field.value))) {
        field.setAttribute("aria-invalid", "true")
        field.select()
      } else {
        field.blur()
        node.focus()
      }
    }
  }
  field.oninput = () => field.removeAttribute("aria-invalid")
  field.onblur = () => {
    if (field.value !== original && p === params[k]) change(k, parseValue(k, field.value))
    field.remove()
  }
  field.focus()
  field.select()
}
function valueGestures(node, k) {
  node.onpointerenter = () => {
    if (!params[k] || node.closest(".is-off, .dim")) return
    clearTimeout(hover)
    hover = setTimeout(() => tip(node, format(k, params[k].v), true), 240)
  }
  node.onpointerleave = () => {
    clearTimeout(hover)
    if (owner === node && !node.classList.contains("drag")) dismiss()
  }
  node.ondblclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    if (!params[k]) return
    if (e.shiftKey) {
      change(k, params[k].def)
      tip(node, format(k, params[k].v))
    } else enter(node, k)
  }
}
// Leave the base pointer in place. Separate radii keep both excursions
// visible even when they move in the same direction from the base.
function knobMeter(node, k, base) {
  const { min, max } = params[k]
  const split = splitValue(k)
  node.classList.toggle("stereo-meter", split)
  const draw = (property, total, color) => {
    if (total === undefined) return node.style.removeProperty(property)
    const end = clamp((total - min) / (max - min))
    const from = 270 * Math.min(base, end), to = 270 * Math.max(base, end)
    node.style.setProperty(property,
      `conic-gradient(from 225deg, transparent 0 ${from}deg, ${color} ${from}deg ${to}deg, transparent ${to}deg)`)
  }
  draw("--meter", live[k], "var(--ModulationMeterLeft, #1de9b6)")
  draw("--right-meter", split ? rightLive[k] : undefined, "var(--ModulationMeterRight, #40c4ff)")
}
function control(node, k, axis = "dial", draw = () => {}) {
  const p = params[k]
  node.dataset.param = k
  node.tabIndex = 0
  node.setAttribute("role", "slider")
  node.setAttribute("aria-label", p.name)
  node.setAttribute("aria-valuemin", p.min)
  node.setAttribute("aria-valuemax", p.max)
  node.setAttribute("aria-orientation", axis === "x" ? "horizontal" : "vertical")
  const rotary = node.classList.contains("knob")
  const track = node.classList.contains("track")
  watch([k], () => {
    const f = rotary || track ? (p.v - p.min) / (p.max - p.min) : norm(k)
    if (track) {
      node.classList.toggle("metering", painting && live[k] !== undefined)
      node.classList.toggle("stereo-meter", splitValue(k))
      node.style.setProperty("--left", norm(k))
      node.style.setProperty("--right", (channelValue(k, true) - p.min) / (p.max - p.min))
    }
    if (rotary) {
      knobMeter(node, k, f)
      if (painting) return
    }
    node.setAttribute("aria-valuenow", p.v)
    node.setAttribute("aria-valuetext", format(k, p.v))
    node.style.setProperty("--wheel", f)
    node.style.setProperty("--fill", 270 * f + "deg")
    node.style.setProperty("--base", p.min < 0 && p.max === -p.min ? "135deg" : "0deg")
    draw(value(k))
  })
  const transpose = k.endsWith("_transpose")
  const show = () => tip(node, format(k, p.v))
  drag(node, (e, r) => {
    if (e.altKey) {
      enter(node, k)
      return
    }
    let x = e.clientX,
      y = e.clientY,
      n = norm(k),
      initial = p.v
    const length = axis === "dial" ? 200 : axis === "x" ? r.width : r.height
    const speed = axis === "dial" && (transpose || k === "polyphony" || k === "pitch_bend_range") ? 0.2 : 1
    show()
    return {
      move: (event) => {
        const delta = (axis === "y" ? 0 : event.clientX - x) + (axis === "x" ? 0 : y - event.clientY)
        x = event.clientX
        y = event.clientY
        const octave = event.shiftKey && transpose
        n = clamp(
          n + (delta / length) * speed * (octave ? 6 : 1) * (event.metaKey || event.ctrlKey ? 0.1 : 1),
        )
        if (octave) change(k, initial + 12 * Math.round((p.min + n * (p.max - p.min) - initial) / 12))
        else setNorm(k, n)
        show()
      },
      end: () => {
        if (k === "pitch_wheel") change(k, 0)
      },
    }
  })
  const step = (e, d) => {
    change(
      k,
      p.v +
        d *
          (p.step
            ? transpose && e.shiftKey
              ? 12
              : 1
            : (p.max - p.min) / (e.ctrlKey || e.metaKey ? 1000 : 100)),
    )
    show()
  }
  node.onwheel = (e) => {
    if (!e.deltaY) return
    e.preventDefault()
    step(e, -Math.sign(e.deltaY))
  }
  node.onkeydown = (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: -1, ArrowUp: 1 }[e.key]
    if (d) step(e, d)
    else if (e.key === "Enter") enter(node, k)
    else if (e.key === "Home") change(k, p.min)
    else if (e.key === "End") change(k, p.max)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  valueGestures(node, k)
  node.oncontextmenu = (e) => {
    e.preventDefault()
    // macOS sends contextmenu during Ctrl-drag for fine adjustment.
    if (!node.classList.contains("drag")) enter(node, k)
  }
  return node
}
function knob(k, label = "") {
  const node = group("knob", group("face", el("i", "mod-arc"), el("i", "right-arc")))
  if (label) node.append(el("span", "", label))
  return control(node, k)
}
function number(k, label) {
  const text = el("div", "digits")
  const node = group("number", text)
  if (label) node.append(el("span", "caption", label))
  return control(node, k, "dial", (v) => (text.textContent = format(k, v, true)))
}
function slider(k, vertical = false) {
  return control(group("track" + (vertical ? " vertical" : ""), el("i"), el("b", "left-position"), el("b", "right-position")), k, vertical ? "y" : "x")
}
function toggle(k, label = "", cls = "power", after) {
  const node = button(
    label,
    () => {
      change(k, +!value(k))
      after?.()
    },
    cls,
  )
  node.setAttribute("aria-label", params[k].name)
  watch([k], () => node.setAttribute("aria-pressed", !!value(k)))
  return node
}
function choice(k, values, after) {
  const unsupported = patch.inactiveMorphs[k]
  const node = select(params[k].name, values, value(k), (i) => {
    change(k, i)
    after?.()
  })
  if (unsupported) {
    const option = new Option("Inactive " + unsupported, "inactive")
    option.disabled = true
    node.add(option)
    node.title = "Newer spectral mode " + unsupported + " preserved. Select another mode to replace it."
  }
  watch([k], () => {
    if (patch.inactiveMorphs[k]) node.value = "inactive"
    else node.selectedIndex = value(k)
  })
  return node
}
function arrows(center, step) {
  const arrow = (d, label) => {
    const b = button("", () => step(d), "chevron")
    b.setAttribute("aria-label", label)
    return b
  }
  return group("chooser", arrow(-1, "Previous option"), center, arrow(1, "Next option"))
}
function cycle(k, options, after) {
  return arrows(choice(k, options, after), (d) => {
    let next = (value(k) + d + options.length) % options.length
    change(k, next)
    after?.()
  })
}
function field(label, ...children) {
  return group("field", group("inline", ...children), el("span", "caption", label))
}
function rate(prefix) {
  const sync = prefix + "sync",
    mode = value(sync)
  const icon = choice(sync, ["◕", "♩", "♩.", "₃", "♯"].slice(0, params[sync].max + 1), render)
  icon.title = "Seconds / tempo / dotted / triplets / keytrack"
  return field(
    mode === 4 ? "Keytrack" : mode ? "Tempo" : "Frequency",
    number(prefix + (mode === 4 ? "keytrack_transpose" : mode ? "tempo" : "frequency")),
    icon,
  )
}
function graph(cls = "", w = 600, h = 220) {
  const c = el("canvas", "graph " + cls)
  c.width = w
  c.height = h
  return c
}
function trace(c, points, color = "#00f9dc", baseline = 1, alpha = 0.38, clear = true, section) {
  const ctx = c.getContext("2d"),
    w = c.width,
    h = c.height
  if (clear) ctx.clearRect(0, 0, w, h)
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x * w, y * h)
  ctx.strokeStyle = themePaint(ctx, section, "LineColor", color)
  ctx.lineWidth = c.classList.contains("shelf-response") ? 5 : Math.max(2.5, w / 255)
  if (color === "#00f9dc") ctx.lineWidth = 4
  const width = themeSize(section, "LineWidth")
  if (width) ctx.lineWidth = width * Math.max(1, w / 360)
  ctx.stroke()
  if (alpha) {
    ctx.lineTo(points.at(-1)[0] * w, baseline * h)
    ctx.lineTo(points[0][0] * w, baseline * h)
    ctx.globalAlpha = alpha
    const fill = themePaint(ctx, section, "LineFillColor")
    ctx.fillStyle = fill ?? color
    if (fill) ctx.globalAlpha = 1
    else if (color === "#00f9dc") {
      const gradient = ctx.createLinearGradient(0, 0, 0, h)
      gradient.addColorStop(0, "#006b69")
      gradient.addColorStop(1, "#005456")
      ctx.fillStyle = gradient
      ctx.globalAlpha = 0.9
    }
    ctx.fill()
    ctx.globalAlpha = 1
  }
}
function xy(c, kx, ky) {
  c.dataset.dropParam = kx
  drag(c, (e, r) => {
    let x = e.clientX,
      y = e.clientY
    return {
      move: (m) => {
        setNorm(kx, norm(kx) + (m.clientX - x) / r.width)
        setNorm(ky, norm(ky) + (y - m.clientY) / r.height)
        x = m.clientX
        y = m.clientY
      },
    }
  })
  c.onwheel = (e) => {
    e.preventDefault()
    setNorm(kx, norm(kx) + e.deltaX / 1600)
    setNorm(ky, norm(ky) - e.deltaY / 1600)
  }
}
const destinations = [
  "Filter 1",
  "Filter 2",
  "Filter 1+2",
  "Effects",
  "Direct out",
  "Chorus",
  "Compressor",
  "Delay",
  "Distortion",
  "EQ",
  "FX Filter",
  "Flanger",
  "Phaser",
  "Reverb",
]
const models = ["Analog", "Dirty", "Ladder", "Digital", "Diode", "Formant", "Comb", "Phaser"]
const styles = models.map(
  (name, i) =>
    [
      ["12dB", "24dB", "Notch Blend", "Notch Spread", "B/P/N"],
      ["Low Shelf", "Low Cut"],
      ["AOIE", "AIUO"],
      [
        "Low High Comb",
        "Low High Flange+",
        "Low High Flange-",
        "Spread Comb",
        "Spread Flange+",
        "Spread Flange-",
      ],
      ["Positive", "Negative"],
    ][Math.max(0, i - 3)],
)
function filterModel(p) {
  const opts = models.flatMap((m, i) => styles[i].map((s, j) => [m + "  :  " + s, i, j]))
  const index = opts.findIndex(([, i, j]) => value(p + "model") === i && value(p + "style") === j)
  function pick(n) {
    const [, model, style] = opts[(n + opts.length) % opts.length]
    change(p + "model", model)
    change(p + "style", style)
    render()
  }
  const title = button(
    opts[index]?.[0] ?? "Choose filter",
    () => {
      const left = group(""),
        right = group(""),
        menu = group("filter-picker", left, right)
      const show = (i) => {
        for (const [j, b] of Array.from(left.children).entries()) b.setAttribute("aria-pressed", j === i)
        right.replaceChildren(
          ...styles[i].map((label, j) => {
            const b = button(label, () => pick(opts.findIndex(([, m, t]) => m === i && t === j)))
            b.setAttribute("aria-pressed", value(p + "model") === i && value(p + "style") === j)
            return b
          }),
        )
      }
      models.forEach((label, i) => {
        const b = button(label, () => show(i))
        b.onpointerenter = b.onfocus = () => show(i)
        left.append(b)
      })
      show(value(p + "model"))
      showPopup(title, menu, true)
    },
    "filter-name",
  )
  if (title.textContent.length > 20) title.style.fontSize = "9px"
  title.setAttribute("aria-label", "Filter " + p.split("_")[1] + " model")
  return arrows(title, (d) => pick(index + d))
}
// A bipolar Stereo source produces +0.5 on the left and -0.5 on the right.
// Use an ordinary Matrix row so the split survives export to desktop Vital.
function stereoSplit(p, formant) {
  const destination = p + (formant ? "formant_transpose" : "cutoff")
  const row = patch.routes.findIndex((r) => r.source === "stereo" && r.destination === destination)
  const prefix = "modulation_" + (row + 1) + "_"
  const depth = 24 / (params[destination].max - params[destination].min)
  const amount = prefix + "amount"
  const compatible =
    row < 0 ||
    (value(prefix + "bipolar") &&
      !value(prefix + "stereo") &&
      !value(prefix + "bypass") &&
      !value(prefix + "power") &&
      !patch.routes[row].line_mapping &&
      Math.abs(value(amount)) <= depth)
  return { destination, row, amount, depth, compatible }
}
function spreadMenu(anchor, p, formant) {
  const { destination, row, amount, depth, compatible } = stereoSplit(p, formant)
  if (!compatible) return warn("This Stereo route is customized. Edit Matrix row " + (row + 1) + ".")
  const route = row >= 0 ? row : range(64).find((i) => !patch.routes[i]?.source)
  if (route === undefined) return warn("No free Matrix rows for stereo spread.")
  const slider = el("input"),
    out = el("output")
  slider.type = "range"
  slider.min = -100
  slider.max = 100
  slider.value = row < 0 ? 0 : Math.round((100 * value(amount)) / depth)
  slider.setAttribute("aria-label", "Stereo spread")
  const read = () => (out.textContent = slider.value + "%")
  read()
  slider.oninput = () => {
    read()
    if (row >= 0) change(amount, (slider.valueAsNumber * depth) / 100)
  }
  slider.onchange = () => {
    if (row < 0 && slider.valueAsNumber !== 0)
      message({
        route,
        source: "stereo",
        destination,
        amount: (slider.valueAsNumber * depth) / 100,
        stereoSplit: true,
      })
  }
  const reset = button("Center", () => {
    slider.value = 0
    slider.oninput()
  })
  const hint = el("small", "", row < 0 ? "Uses one free Matrix row" : "Matrix row " + (row + 1))
  const box = group(
    "split-panel",
    group("split-title", el("span", "", "Stereo spread"), out),
    slider,
    group("split-title", hint, reset),
  )
  showPopup(anchor, box)
  slider.focus()
}
function trackingKnob(p, formant) {
  const k = p + (formant ? "formant_spread" : "keytrack")
  const control = knob(k, formant ? "Spread" : "Key Trk")
  control.title = formant
    ? "Formant spacing around MIDI 80"
    : "Cutoff follows pitch relative to middle C (MIDI 60)"
  const buttonNode = button("▾", () => spreadMenu(buttonNode, p, formant), "split-menu")
  buttonNode.title = "Stereo spread"
  buttonNode.setAttribute("aria-label", params[k].name + " stereo spread")
  return group("tracking", control, buttonNode)
}
function filterKnobs(p) {
  const model = value(p + "model")
  return [
    model === 5
      ? knob(p + "formant_resonance", "Peak")
      : model === 6
        ? knob(p + "blend_transpose", "Cut")
        : knob(p + "drive", "Drive"),
    knob(p + "mix", "Mix"),
    trackingKnob(p, model === 5),
  ]
}
// The four parallel band-pass filters in formant_filter.cpp. Each vowel
// holds the bands' MIDI centers, relative resonances and levels in dB.
const vowels = {
  A: [
    [75.755, 84.545, 100.085, 101.646],
    [0.66, 0.75, 1, 1],
    [-2, -8, -9, -10],
  ],
  E: [
    [67.35, 92.4, 99.755, 103.35],
    [0.66, 0.75, 1, 1],
    [0, -14, -4, -14],
  ],
  I: [
    [61.783, 94.05, 101.038, 103.618],
    [0.8, 0.75, 1, 1],
    [0, -15, -17, -20],
  ],
  O: [
    [67.35, 79.35, 99.755, 101.038],
    [0.7, 0.75, 1, 1],
    [-2, -6, -14, -14],
  ],
  U: [
    [65.038, 74.37, 100.409, 101.646],
    [0.7, 0.75, 1, 1],
    [0, -20, -17, -14],
  ],
}
function formantBands(get) {
  // The engine's style table lists AIUO first, despite the selector labels.
  const corners = get("style") === 0 ? "AIUO" : "AOIE"
  const x = get("formant_x"),
    y = get("formant_y")
  const weights = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y]
  return range(4).map((i) => {
    const param = (field) => weights.reduce((v, w, j) => v + w * vowels[corners[j]][field][i], 0)
    const note = 80 + (param(0) - 80) * (1 - get("formant_spread")) + get("formant_transpose")
    const resonance = (param(1) * get("formant_resonance")) ** 3
    return {
      frequency: 2 ** (note / 12),
      damping: 1 / (4 + 26 * resonance),
      gain: 10 ** (param(2) / 20) / (1 + 2 * resonance),
    }
  })
}
function formantResponse(bands, note) {
  // Sum complex responses before taking the magnitude to preserve the
  // cancellation notches between neighboring bands.
  const hz = 2 ** (note / 12)
  let real = 0,
    imag = 0
  for (const { frequency, damping, gain } of bands) {
    const d = hz / frequency - frequency / hz
    const scale = gain / (d * d + damping * damping)
    real += damping * scale
    imag -= d * scale
  }
  return 0.5 - 0.36 * Math.log10(Math.max(0.001, Math.hypot(real, imag)))
}
// Log-frequency previews. The signal itself runs through the engine's filters.
function response(p) {
  const c = graph("response", 900, 255),
    model = value(p + "model")
  const x = p + (model === 5 ? "formant_x" : "cutoff"),
    y = p + (model === 5 ? "formant_y" : "resonance")
  xy(c, x, y)
  const split = stereoSplit(p, model === 5)
  const keys = [x, y, ...["keytrack", "blend", "mix", "style", "drive", "blend_transpose",
    "formant_transpose", "formant_spread", "formant_resonance"].map(k => p + k)]
  watch([...keys, ...(split.row >= 0 ? [split.amount] : [])], () => {
    // Only synthesize an idle preview for the dedicated spread shortcut.
    // During playback both totals already include every Matrix contribution.
    const metered = painting && rightLive[split.destination] !== undefined
    const half = !metered && split.row >= 0 && split.compatible ? (12 * value(split.amount)) / split.depth : 0
    const stereo = painting && keys.some(k => Math.abs(rightLive[k] - live[k]) > 0.0001)
    function plot(offset, overlay) {
      const read = k => (overlay && painting ? rightLive[k] : undefined) ?? value(k)
      const get = k => read(p + k)
      const normalized = k => (read(k) - params[k].min) / (params[k].max - params[k].min)
      const cut = normalized(x), q = normalized(y), blend = get("blend"), style = get("style")
      const bell = (v, width) => Math.exp(-((v / width) ** 2))
      const tilt = normalized(p + "blend_transpose") - 0.5
      const bands = model === 5 ? formantBands(get) : null
      const drive = normalized(p + "drive"), mix = get("mix")
      const points = range(901).map((i) => {
        const t = i / 900,
          d = t - cut - offset / 128,
          r = 2 ** (d * 10.67)
        let y
        if (model === 6) {
          const cycle = Math.min(52, r * (style >= 3 ? 2 ** (tilt * 3) : 1))
          const phase = Math.PI * cycle
          const comb =
            style % 3 === 0
              ? 1 / (1 + 35 * Math.sin(phase) ** 2)
              : Math.log10(0.03 + Math.abs(style % 3 === 1 ? Math.cos(phase) : Math.sin(phase)))
          const fade = 1 / (1 + 0.07 * cycle)
          y =
            0.51 -
            (style % 3 === 0 ? comb * 0.42 : comb * 0.59) * (0.55 + q) * fade +
            (style >= 3
              ? 0.08 * Math.sin(phase * 0.2 + blend * 3)
              : 0.35 * Math.max(0, (t - 0.6 - tilt) * (1 - blend))) -
            0.17 * bell(d + 0.33, 0.13)
        } else if (model === 5) {
          y = formantResponse(bands, 8 + t * 128 - offset)
        } else if (model === 7) {
          const phase = 12 * Math.atan(r) + (style * Math.PI) / 2
          y =
            0.51 -
            (0.3 + 0.4 * q) * Math.log10(0.035 + Math.abs(Math.cos(phase))) +
            0.16 * (blend - 1) * Math.sin(phase)
        } else {
          const slope = [2.1, 2.65, 3.3, 2.35, 2.9][model] * (style === 1 ? 1.8 : 1)
          const low = Math.max(0, d) * slope,
            high = Math.max(0, -d) * slope
          const peak = bell(d, 0.055 - 0.027 * q) * (0.1 + 0.22 * q) * (1 + model * 0.09)
          const band = (low + high) * 0.9
          y =
            0.52 +
            (blend < 1 ? low * (1 - blend) + band * blend : high * (blend - 1) + band * (2 - blend)) -
            peak
          if (model === 4) y = style === 0 ? 0.45 + 0.38 / (1 + r * r) - peak : 0.51 + high - peak
          else if (style === 2)
            y =
              0.5 +
              0.52 * bell(d, 0.045) -
              peak * 0.4 +
              (blend < 1 ? low * (1 - blend) : high * (blend - 1))
          else if (style === 3) y = 0.5 + 0.56 * bell(Math.abs(d) - 0.035 - 0.09 * blend, 0.026) - peak
          else if (style === 4)
            y =
              0.52 +
              band * Math.max(0, 1 - blend) +
              0.52 * Math.max(0, blend - 1) * bell(d, 0.05) -
              peak * (2 - blend)
          y -= 0.06 * drive
        }
        return [t, clamp(0.52 + (y - 0.52) * mix, 0.02, 1.1)]
      })
      const section = p === "filter_fx_" ? "EffectsFilter" : "Filter"
      trace(c, points, overlay ? themeColor(section, "ModulationMeterRight", "#ffd28c") : "#ffac35",
        1, overlay ? 0.18 : 0.48, !overlay, overlay ? undefined : section)
    }
    plot(half, false)
    if (half || stereo) plot(-half, true)
  })
  return group(
    "filter-response",
    group(
      "blend",
      el("span", "", model === 5 ? "←" : "⌁"),
      slider(p + (model === 5 ? "formant_transpose" : "blend")),
      el("span", "", model === 5 ? "→" : "⌁"),
    ),
    c,
    slider(y, true),
    slider(x),
  )
}
function filter(i) {
  const p = "filter_" + i + "_",
    other = "filter_" + (3 - i) + "_filter_input"
  const head = group("filter-head", toggle(p + "on"), el("span", "", "Filter " + i), filterModel(p))
  const routes = ["osc_1", "osc_2", "osc_3", "sample"].map((s, j) => {
    const k = s + "_destination"
    const enabled = () => [i - 1, 2].includes(value(k))
    const b = button(
      j === 3 ? "SMP" : "OSC" + (j + 1),
      () => {
        const both = value(k) === 2,
          second = value(k) === 2 - i
        change(k, enabled() ? (both ? 2 - i : 3) : second ? 2 : i - 1)
      },
      "switch",
    )
    watch([k], () => b.setAttribute("aria-pressed", enabled()))
    return b
  })
  const bottom = group(
    "inline",
    group(
      "routing",
      ...routes,
      toggle(p + "filter_input", "FIL" + (3 - i), "switch", () => {
        if (value(p + "filter_input")) change(other, 0)
      }),
    ),
    ...filterKnobs(p),
  )
  const unit = group("unit filter-unit", head, response(p), bottom)
  watch([p + "on"], () => unit.classList.toggle("is-off", !value(p + "on")))
  return unit
}
function showPopup(anchor, node, beside = false, event) {
  document.querySelector(".popup")?.remove()
  node.classList.add("popup")
  document.body.append(node)
  const z = Number(document.body.style.zoom),
    r = anchor.getBoundingClientRect()
  const point = event && (event.clientX || event.clientY)
  const x = point ? event.clientX / z + 4 : (beside ? r.right + 6 : r.left) / z
  const y = point ? event.clientY / z + 1 : (beside ? r.top : r.bottom) / z
  node.style.top = clamp(y, 3, innerHeight / z - node.offsetHeight - 5) + "px"
  node.style.left = clamp(x, 3, innerWidth / z - node.offsetWidth - 5) + "px"
}
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest(".popup")) $(".popup")?.remove()
})
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") $(".popup")?.remove()
})
function pitch(p) {
  const q = p + "transpose_quantize"
  const dots = button(
    "",
    () => {
      const keyboard = group("quantize")
      for (const [i, label] of [
        "C",
        "C♯",
        "D",
        "D♯",
        "E",
        "F",
        "F♯",
        "G",
        "G♯",
        "A",
        "A♯",
        "B",
        "Global Snap",
      ].entries()) {
        const key = button(label, () => {
          change(q, value(q) ^ (1 << i))
          key.setAttribute("aria-pressed", !!(value(q) & (1 << i)))
        })
        key.setAttribute("aria-pressed", !!(value(q) & (1 << i)))
        keyboard.append(key)
      }
      showPopup(dots, keyboard)
    },
    "dots",
  )
  dots.title = "Transpose quantization"
  dots.setAttribute("aria-label", p.replaceAll("_", " ") + "pitch snap")
  for (const i of range(12)) {
    const dot = el("i")
    dot.style.left = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12][i] * 7.6 + "%"
    dot.style.top = [1, 3, 6, 8, 10].includes(i) ? "5%" : "54%"
    dots.append(dot)
  }
  watch([q], () =>
    Array.from(dots.children).forEach((dot, i) => dot.classList.toggle("lit", !!(value(q) & (1 << i)))),
  )
  return group("duo", number(p + "transpose"), el("span", "", "Pitch"), number(p + "tune"), dots)
}
function unison(p, mini = false) {
  const c = graph(mini ? "mini-voices" : "voices", mini ? 140 : 520, mini ? 42 : 110)
  if (!mini) {
    // Vital distributes pairs over three separate parameter ranges.
    const rows = [
      ["wave_frame", "frame_spread", 256],
      ["spectral_morph_amount", "spectral_morph_spread", 1],
      ["distortion_amount", "distortion_spread", 1],
    ]
    const keys = ["unison_voices", ...rows.flatMap(([base, spread]) => [base, spread])]
    watch(
      keys.map((k) => p + k),
      () => {
        const ctx = c.getContext("2d"),
          voices = Math.round(value(p + "unison_voices"))
        ctx.clearRect(0, 0, c.width, c.height)
        if (voices <= 2) return
        const pairs = Math.ceil(voices / 2)
        rows.forEach(([base, spread, scale], row) => {
          const split = splitValue(p + base) || splitValue(p + spread)
          for (let channel = 0; channel < (split ? 2 : 1); channel++) {
            ctx.fillStyle = split
              ? channel ? themeColor("Advanced", "ModulationMeterRight", "#40c4ff")
                        : themeColor("Advanced", "ModulationMeterLeft", "#1de9b6")
              : themeColor("Advanced", "AdvancedBarColor", "#b18bff")
            const read = k => channelValue(p + k, channel)
            for (let i = 0; i < pairs; i++) {
              const t = (2 * i) / (pairs - 1)
              const x = clamp((read(base) + read(spread) * t) / scale)
              ctx.fillRect(8 + x * (c.width - 18), 10 + row * 34, 2.5, 22)
            }
          }
        })
      },
    )
    control(c, p + "detune_power")
    c.title = "Table · Spectral · Distortion spreads (3 or more voices)"
    return c
  }
  watch(
    ["unison_voices", "unison_detune", "detune_power", "detune_range", "unison_blend"].map((k) => p + k),
    () => {
      const n = Math.round(value(p + "unison_voices")),
        ctx = c.getContext("2d")
      c.dataset.voices = n
      ctx.clearRect(0, 0, c.width, c.height)
      ctx.fillStyle = themeColor("Oscillator", "UnisonBars", "#b18bff")
      const power = value(p + "detune_power"),
        depth = norm(p + "unison_detune") ** 2
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : (2 * i) / (n - 1) - 1
        const spread =
          Math.abs(power) < 0.01 ? t : (Math.sign(t) * Math.expm1(Math.abs(t) * power)) / Math.expm1(power)
        const x = (0.5 + 0.48 * spread * Math.max(depth, n / 18)) * c.width
        ctx.globalAlpha = Math.abs(t) < 0.01 ? 1 : 0.36 + 0.64 * value(p + "unison_blend")
        ctx.fillRect(x - 1, 2, 3, 36)
      }
    },
  )

  return c
}
function rail(key, label, after) {
  return group("rail", toggle(key, "", "power", after), el("b", "", label))
}
function oscillator(i) {
  const p = "osc_" + i + "_",
    sam = i === 0,
    k = sam ? "sample_" : p
  const left = group(
    "osc-left",
    pitch(k),
    ...(sam ? [] : [group("inline", knob(p + "level", "Level"), knob(p + "pan", "Pan"))]),
    cycle(k + "destination", destinations),
  )
  const node = group(
    "unit oscillator" + (sam ? " sampler" : ""),
    rail(k + "on", sam ? "SMP" : "OSC " + i),
    left,
  )
  watch([k + "on"], () => node.classList.toggle("is-off", !value(k + "on")))
  if (sam)
    node.append(
      samplePanel(ui()),
      group("inline", knob(k + "level", "Level"), knob(k + "pan", "Pan")),
      group(
        "sample-switches",
        ...["keytrack", "random_phase", "loop", "bounce"].map((s, j) =>
          toggle(k + s, ["▥", "⤨", "↪", "↔"][j], "switch"),
        ),
      ),
    )
  else {
    const pair = (title, a, b) => {
      const pair = group("duo", number(p + a), el("span", "", title), number(p + b))
      if (title === "Unison") pair.append(unison(p, true))
      return pair
    }
    const morph = [
      "---",
      "Vocode",
      "Formant Scale",
      "Harmonic Stretch",
      "Inharmonic Stretch",
      "Smear",
      "Random Amplitudes",
      "Low Pass",
      "High Pass",
      "Phase Disperse",
      "Shepard Tone",
      "Spectral Time Skew",
      "Data Compress",
      "Spectral Filter",
      "Spectral Flanger",
      "Spectral Phaser",
      "Spectral Contrast",
    ]
    const others = [1, 2, 3].filter((n) => n !== i)
    const warp = [
      "---",
      "Sync",
      "Formant",
      "Quantize",
      "Bend",
      "Squeeze",
      "Pulse",
      ...["FM", "RM"].flatMap((t) => [...others.map((n) => t + " ← Osc " + n), t + " ← Sample"]),
    ]
    node.append(
      wavePanel(ui(), i - 1),
      slider(p + "wave_frame", true),
      group(
        "osc-right",
        pair("Unison", "unison_voices", "unison_detune"),
        knob(p + "spectral_morph_amount"),
        cycle(p + "spectral_morph_type", morph),
      ),
      group(
        "osc-right",
        pair("Phase", "phase", "random_phase"),
        knob(p + "distortion_amount"),
        cycle(p + "distortion_type", warp),
      ),
    )
  }
  return node
}
function voice() {
  return [oscillator(1), oscillator(2), oscillator(3), oscillator(0), group("inline", filter(1), filter(2))]
}
function ui() {
  return {
    capture: library.capture,
    showPopup,
    el,
    group,
    button,
    select,
    knob,
    number,
    slider,
    toggle,
    field,
    choice,
    cycle,
    arrows,
    rate,
    filterModel,
    filterKnobs,
    response,
    rail,
    control,
    graph,
    trace,
    xy,
    watch,
    watchStereo,
    channelValue,
    splitValue,
    render,
    change,
    value,
    norm,
    setNorm,
    clamp,
    params,
    range,
    patch,
    message,
    warn,
    curve,
    drag,
    source,
    prettify,
  }
}
// Envelope times in the DSP are the fourth power of the stored parameter.
let random = 1
const windows = Array(7).fill(4)
function envelope() {
  const p = "env_" + env + "_",
    keys = ["delay", "attack", "hold", "decay", "release"]
  const box = group("chart envelope"),
    c = graph("", 1120, 310)
  const dots = keys.map((k, i) => {
    const node = el("i", "point")
    node.title = k === "decay" ? "Decay / sustain" : prettify(k)
    node.dataset.handle = k
    drag(node, () => {
      const r = box.getBoundingClientRect(),
        offset = keys.slice(0, i).reduce((sum, key) => sum + value(p + key) ** 4, 0)
      return {
        move: (e) => {
          change(p + k, Math.max(0, ((e.clientX - r.x) / r.width) * windows[env] - offset) ** 0.25)
          if (i === 3) change(p + "sustain", 1 - ((e.clientY - r.y) / r.height - 0.03) / 0.94)
        },
      }
    })
    return node
  })
  const powers = keys.map((key, i) => {
    if (![1, 3, 4].includes(i)) return null
    const k = p + key + "_power",
      dot = el("i", "point bend")
    dot.title = prettify(key) + " curve"
    drag(dot, (e) => {
      const init = value(k)
      return { move: (m) => change(k, init + (e.clientY - m.clientY) * 0.06) }
    })
    dot.ondblclick = () => change(k, 0)
    return dot
  })
  const zoom = button(
    "",
    () => {
      windows[env] = clamp(keys.reduce((a, k) => a + value(p + k) ** 4, 0) * 1.15, 0.01, 110)
      paint()
    },
    "zoom",
  )
  zoom.title = "Fit envelope"
  box.append(c, ...dots, ...powers.filter(Boolean), zoom)
  function paint() {
    const points = [[0, 0.97]],
      ys = [0.97, 0.03, 0.03, 0.97 - 0.94 * value(p + "sustain"), 0.97]
    let x = 0,
      y = 0.97
    keys.forEach((k, i) => {
      const dx = value(p + k) ** 4 / windows[env],
        power = powers[i] ? value(p + k + "_power") : 0
      for (let j = 1; j <= 40; j++) {
        const t = j / 40,
          v = y + (ys[i] - y) * scale(t, i === 1 ? -power : power)
        points.push([x + dx * t, v])
        if (j === 20 && powers[i]) place(powers[i], x + dx * t, v)
      }
      x += dx
      y = ys[i]
      place(dots[i], x, y)
      if (powers[i]) powers[i].hidden = dx < 0.028
      if (i === 0 || i === 2) dots[i].hidden = dx === 0
      dots[i].style.zIndex = i === 1 || i === 3 ? "2" : "1"
    })
    trace(c, points, undefined, 1, 0.38, true, "Envelope")
    const ctx = c.getContext("2d")
    ctx.font = "15px sans-serif"
    ctx.fillStyle = "#ffffff29"
    for (let j = 1; j < 8; j++) {
      const t = (windows[env] * j) / 8
      ctx.fillText(
        t < 1 ? Math.round(1000 * t) + "ms" : +t.toFixed(2) + "s",
        (j * c.width) / 8 + 3,
        c.height - 6,
      )
    }
  }
  box.onwheel = (e) => {
    e.preventDefault()
    windows[env] = clamp(windows[env] * Math.exp(0.0015 * e.deltaY), 0.01, 110)
    paint()
  }
  watch(
    [...keys, "sustain", "attack_power", "decay_power", "release_power"].map((k) => p + k),
    paint,
  )
  return group(
    "env-content",
    box,
    group("inline", ...["delay", "attack", "hold", "decay", "sustain", "release"].map((k) => knob(p + k, k))),
  )
}
function place(dot, x, y) {
  dot.style.left = 100 * x + "%"
  dot.style.top = 100 * y + "%"
}
function scale(t, p) {
  return Math.abs(p) < 0.01 ? t : Math.expm1(t * p) / Math.expm1(p)
}
const linePresets = {
  Linear: [0, 1, 1, 0],
  Triangle: [0, 1, 0.5, 0, 1, 1],
  Sine: [0, 1, 0.5, 0, 1, 1],
  "Saw up": [0, 1, 1, 0],
  "Saw down": [0, 0, 1, 1],
  Square: [0, 0, 0.5, 0, 0.5, 1, 1, 1],
}
const grids = new Map()
function curve(asset, index, original) {
  const line = structuredClone(
    original ?? { points: [0, 1, 1, 0], powers: [0, 0], name: "Linear", num_points: 2, smooth: false },
  )
  const pts = range(line.num_points).map((i) => [line.points[i * 2], line.points[i * 2 + 1], line.powers[i]])
  const save = (name = "Custom", dragging = false) =>
    message({
      asset,
      index,
      dragging,
      data: {
        ...line,
        name,
        num_points: pts.length,
        points: pts.flatMap(([x, y]) => [x, y]),
        powers: pts.map((p) => p[2]),
      },
    })
  let last = 0
  const preview = () => {
    const now = performance.now()
    if (now - last > 30) {
      save("Custom", true)
      last = now
    }
  }
  const key = asset + index,
    grid = grids.get(key) ?? [8, 1]
  grids.set(key, grid)
  const box = group("chart curve"),
    c = graph("", 1200, 400)
  const dots = [],
    bends = []
  function paint() {
    const path = []
    pts.forEach(([x, y, p], i) => {
      place(dots[i], x, 0.035 + 0.93 * y)
      if (i === pts.length - 1) return
      const [x2, y2] = pts[i + 1]
      for (let j = 0; j <= 48; j++) {
        const t = j / 48,
          h = 0.035 + 0.93 * (y + (y2 - y) * scale(line.smooth ? (1 - Math.cos(t * Math.PI)) / 2 : t, p))
        path.push([x + t * (x2 - x), h])
        if (j === 24) place(bends[i], x + t * (x2 - x), h)
      }
    })
    trace(c, path, undefined, 1, 0.38, true, asset === "remap" ? "ModulationMatrix" : "Lfo")
    box.style.backgroundSize = 100 / grid[0] + "% " + 100 / grid[1] + "%"
  }
  function point(e) {
    const r = box.getBoundingClientRect()
    return [clamp((e.clientX - r.x) / r.width), clamp(((e.clientY - r.y) / r.height - 0.035) / 0.93)].map(
      (v, i) => {
        const snap = Math.round(v * grid[i]) / grid[i]
        return !e.altKey && Math.abs(snap - v) < 0.015 ? snap : v
      },
    )
  }
  let brush = false
  const brushBtn = button(
    "◢  ╲",
    () => {
      brush = !brush
      brushBtn.setAttribute("aria-pressed", brush)
    },
    "switch brush",
  )
  brushBtn.title = "Paint ramp cells"
  function drawCell(e) {
    const i = Math.min(grid[0] - 1, Math.floor(point(e)[0] * grid[0])),
      x = i / grid[0],
      end = (i + 1) / grid[0]
    const before = pts.filter((a) => a[0] < x),
      after = pts.filter((a) => a[0] > end)
    if (before.length + after.length <= 98)
      pts.splice(0, pts.length, ...before, [x, 0, 0], [end, 1, 0], ...after)
    c.style.background =
      "linear-gradient(90deg,transparent " +
      100 * x +
      "%,#00e7cc44 " +
      100 * x +
      "% " +
      100 * end +
      "%,transparent " +
      100 * end +
      "%)"
  }
  drag(c, (e) => {
    if (!brush && !e.metaKey && !e.ctrlKey) return
    drawCell(e)
    return { move: drawCell, end: () => save() }
  })
  c.ondblclick = (e) => {
    if (brush || pts.length >= 100) return
    const [x, y] = point(e)
    pts.splice(clamp(pts.findLastIndex((p) => p[0] <= x) + 1, 1, pts.length - 1), 0, [x, y, 0])
    save()
  }
  box.append(c)
  pts.forEach((pt, i) => {
    const dot = el("i", "point")
    dots.push(dot)
    dot.title = "Move point " + (i + 1)
    dot.dataset.index = i
    drag(dot, () => {
      let dirty = false
      return {
        move: (e) => {
          const [x, y] = point(e)
          if (i > 0 && i < pts.length - 1) pt[0] = clamp(x, pts[i - 1][0], pts[i + 1][0])
          pt[1] = y
          paint()
          preview()
          dirty = true
        },
        end: () => {
          if (dirty) save()
        },
      }
    })
    dot.ondblclick = () => {
      if (i && i < pts.length - 1) {
        pts.splice(i, 1)
        save()
      }
    }
    box.append(dot)
    if (i === pts.length - 1) return
    const bend = el("i", "point bend")
    bend.title = "Curve " + (i + 1)
    bends.push(bend)
    box.append(bend)
    drag(bend, (e) => {
      const start = pts.map((p) => p[2]),
        h = box.getBoundingClientRect().height
      let dirty = false
      return {
        move: (m) => {
          const delta = (9 * (e.clientY - m.clientY)) / h
          for (let j = 0; j < pts.length - 1; j++) {
            if (!m.shiftKey && j !== i) continue
            const at = m.altKey ? j : i
            pts[j][2] = clamp(start[j] + delta * Math.sign(pts[at + 1][1] - pts[at][1]), -20, 20)
          }
          dirty = true
          paint()
          preview()
        },
        end: () => {
          if (dirty) save()
        },
      }
    })
    bend.ondblclick = (e) => {
      if (e.shiftKey) pts.forEach((p) => (p[2] = 0))
      else pt[2] = 0
      save()
    }
  })
  const shapes = Object.keys(linePresets).filter((n) => asset !== "lfo" || n !== "Linear")
  if (asset === "lfo") shapes.push(...local.lfos.keys())
  if (!shapes.includes(line.name)) shapes.unshift(line.name)
  function pick(i) {
    const name = shapes[(i + shapes.length) % shapes.length],
      a = linePresets[name]
    if (asset === "lfo" && local.lfos.has(name)) return message({ asset, index, data: local.lfos.get(name) })
    if (!Object.hasOwn(linePresets, name)) return
    pts.splice(0, pts.length, ...range(a.length / 2).map((j) => [a[2 * j], a[2 * j + 1], 0]))
    line.smooth = name === "Sine"
    save(name)
  }
  const current = shapes.indexOf(line.name)
  const gridControls = grid.map((n, i) => {
    const node = el("span", "grid-n", n)
    node.title = i ? "Vertical grid" : "Horizontal grid"
    drag(node, (e) => {
      const init = grid[i]
      return {
        move: (m) => {
          grid[i] = clamp(init + Math.round((e.clientY - m.clientY) / 5), 1, 32)
          node.textContent = grid[i]
          paint()
        },
      }
    })
    return node
  })
  const smooth = button(
    "∿",
    () => {
      line.smooth = !line.smooth
      save()
    },
    "switch smooth",
  )
  smooth.title = "Smooth"
  smooth.setAttribute("aria-pressed", line.smooth)
  const tools = group(
    "curve-tools",
    brushBtn,
    group("inline grid-size", gridControls[0], "–", gridControls[1]),
    smooth,
    arrows(select(asset === "lfo" ? "LFO shape" : "Remap shape", shapes, current, pick), (d) =>
      pick(current + d),
    ),
  )
  if (asset === "remap") {
    tools.prepend(el("b", "", "Mod Remap " + (index + 1)))
    for (const direction of ["up", "down"]) {
      const k = "modulation_" + (index + 1) + "_ramp_" + direction
      const text = el("span")
      const node = group("ramp-time", el("span", "", "Ramp " + direction), text)
      node.title = "Full-range travel time in seconds · Enter to type · Shift-double-click to switch off"
      tools.append(control(node, k, "dial", v => text.textContent = format(k, v, true)))
    }
  }
  paint()
  return [tools, box]
}
const assignments = createAssignments({
  el,
  button,
  control,
  watch,
  value,
  change,
  enter,
  message,
  showPopup,
  prettify,
  warn,
})
const destinationOf = node => node.dataset.param ?? node.dataset.dropParam
function markTargets(source) {
  const available = new Set(patch.targets)
  for (const row of patch.routes)
    if (row.source === source) available.delete(row.destination)
  if (patch.routes.filter(row => row.source).length >= 64) available.clear()
  for (const node of document.querySelectorAll("[data-param], [data-drop-param]"))
    if (available.has(destinationOf(node))) node.classList.add("assignable")
}
function clearTargets() {
  for (const node of document.querySelectorAll(".assignable")) node.classList.remove("assignable", "drop")
  $(".link-marker")?.remove()
}
function source(k, label, extra = "", click = () => {}) {
  const b = button(label, click, "source " + extra)
  b.dataset.source = k
  b.title = "Drag " + prettify(k) + " onto a control"
  drag(b, (e) => {
    let target, marker
    b.onpointercancel = () => {
      target = null
      clearTargets()
    }
    return {
      move: (m) => {
        if (!marker && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return
        if (!marker) {
          markTargets(k)
          marker = el("div", "link-marker", label || prettify(k))
          document.body.append(marker)
        }
        const z = Number(document.body.style.zoom)
        marker.style.left = m.clientX / z + 6 + "px"
        marker.style.top = m.clientY / z + 6 + "px"
        target?.classList.remove("drop")
        target = document.elementFromPoint(m.clientX, m.clientY)?.closest(".assignable")
        target?.classList.add("drop")
      },
      end: () => {
        if (marker) {
          const stop = (e) => e.stopImmediatePropagation()
          b.addEventListener("click", stop, { capture: true, once: true })
          setTimeout(() => b.removeEventListener("click", stop, true), 0)
        }
        b.onpointercancel = null
        if (marker) clearTargets()
        if (!target?.isConnected) return
        const dest = destinationOf(target)
        if (patch.routes.some((r) => r.source === k && r.destination === dest)) return
        const route = range(64).find((i) => !patch.routes[i]?.source)
        if (route == null) return warn("All modulation slots are in use.")
        const amount = norm(dest) > 0.75 ? -0.25 : 0.25
        message({ route, source: k, destination: dest, amount, stereoSplit: k === "stereo" })
      },
    }
  })
  const markers = el("span", "depths")
  patch.routes.forEach((r, i) => {
    if (r.source === k) markers.append(assignments.marker(i, patch))
  })
  if (markers.childElementCount) b.append(markers)
  return b
}
function mod() {
  function tabs(prefix, n, selected, fn) {
    const items = range(n).map((i) =>
      source(
        prefix + "_" + (i + 1),
        (prefix === "random" ? "Rand" : prefix) + " " + (i + 1),
        selected === i + 1 ? "selected" : "",
        () => {
          fn(i + 1)
          render()
        },
      ),
    )
    const list = group("sources", ...items)
    requestAnimationFrame(() => {
      if (list.isConnected)
        list.scrollTop = Math.max(
          0,
          items[selected - 1].offsetTop - list.offsetTop + items[0].offsetHeight - list.clientHeight,
        )
    })
    return list
  }
  const l = "lfo_" + lfo + "_",
    r = "random_" + random + "_"
  const shape = group(
    "shape",
    ...curve("lfo", lfo - 1, patch.lines[lfo - 1]),
    slider(l + "phase"),
    group(
      "inline",
      field(
        "Mode",
        choice(l + "sync_type", ["Trigger", "Sync", "Envelope", "Sustain Env", "Loop Point", "Loop Hold"]),
      ),
      rate(l),
      knob(
        l + (value(l + "smooth_mode") ? "smooth_time" : "fade_time"),
        value(l + "smooth_mode") ? "Smooth" : "Fade",
      ),
      knob(l + "delay_time", "Delay"),
      knob(l + "stereo", "Stereo"),
    ),
  )
  const randomView = graph("random-view", 600, 112)
  watch([r + "stereo"], () => drawRandom(randomView))
  const rand = group(
    "random-content",
    group("inline", toggle(r + "sync_type", "Sync", "switch"), toggle(r + "stereo", "Stereo", "switch")),
    randomView,
    group(
      "inline",
      field("Mode", choice(r + "style", ["Perlin", "Sample & Hold", "Sine Interpolate", "Lorenz"])),
      rate(r),
    ),
  )
  const performance = group(
    "performance",
    ...["note", "velocity", "lift", "note_in_octave", "aftertouch", "slide", "stereo", "random"].map((k, i) =>
      source(k, ["Note", "Velocity", "Lift", "Oct Note", "Pressure", "Slide", "Stereo", "Rand"][i]),
    ),
  )
  const slope = control(group("field slope", graph(), el("span", "caption", "Slope")), "portamento_slope")
  watch(["portamento_slope"], () =>
    trace(
      slope.firstChild,
      range(41).map((i) => [0.25 + i / 80, 0.86 - 0.72 * scale(i / 40, value("portamento_slope"))]),
      themeColor("Global", "SlopeSlider", "#999"),
      1,
      0,
    ),
  )
  $("#mod").replaceChildren(
    group(
      "unit modulation",
      tabs("env", 6, env, (i) => (env = i)),
      envelope(),
    ),
    group(
      "unit modulation",
      tabs("lfo", 8, lfo, (i) => (lfo = i)),
      shape,
    ),
    group(
      "split",
      group(
        "unit modulation",
        tabs("random", 4, random, (i) => (random = i)),
        rand,
      ),
      performance,
    ),
    group(
      "split",
      group(
        "unit inline global",
        number("polyphony", "Voices"),
        number("pitch_bend_range", "Bend"),
        knob("velocity_track", "Vel Trk"),
        knob("stereo_routing", "Spread"),
      ),
      group(
        "unit inline global",
        knob("portamento_time", "Glide"),
        slope,
        group(
          "glide",
          toggle("portamento_force", "Always Glide", "switch"),
          toggle("portamento_scale", "Octave Scale", "switch"),
          toggle("legato", "Legato", "switch"),
        ),
      ),
    ),
  )
}
function loadScale() {
  const input = el("input")
  input.type = "file"
  input.accept = ".scl"
  input.onchange = async () => {
    try {
      const file = input.files[0]
      if (file.size > 65536) throw Error("Scale exceeds 64 KB")
      const lines = (await file.text())
        .split(/\r?\n/)
        .map((l) => l.split("!")[0].trim())
        .filter(Boolean)
      const n = Number(lines[1])
      if (!Number.isInteger(n) || n < 1 || n > 256 || lines.length !== n + 2)
        throw Error("Invalid Scala scale")
      const steps = lines.slice(2).map((s) => {
        const token = s.split(/\s/)[0],
          [a, b = 1] = token.split("/").map(Number)
        const semitones = token.includes(".") ? Number(token) / 100 : 12 * Math.log2(a / b)
        if (!Number.isFinite(semitones)) throw Error("Invalid scale interval")
        return semitones
      })
      message({ tuning: { name: file.name, steps: [0, ...steps] } })
    } catch (err) {
      warn(err.message)
    }
  }
  input.click()
}
function advanced() {
  const search = button(
    showParams ? "Back" : "⌕",
    () => {
      showParams = !showParams
      render()
    },
    "find-param",
  )
  search.title = "All parameters"
  if (showParams) {
    const [tools, list] = parameterList()
    tools.prepend(search)
    return [tools, list]
  }
  const rows = [1, 2, 3].map((i) => {
    const p = "osc_" + i + "_",
      column = (name, ...nodes) =>
        group(
          "unit inline adv-box",
          group("rail", el("b", "", "OSC " + i + " " + name)),
          group("stack", ...nodes),
        )
    const stack = choice(p + "stack_style", [
      "Unison",
      "Center Drop 12",
      "Center Drop 24",
      "Octave",
      "Octave + 7",
      "2x Octave",
      "Power Chord",
      "2x Power Chord",
      "Major Chord",
      "Minor Chord",
      "Harmonics",
      "Odd Harmonics",
      "Sub Harmonics",
    ])
    const controls = column(
      "Unison",
      group("inline", field("Stack", stack), knob(p + "unison_blend", "Unison Blend"), unison(p)),
      group(
        "inline",
        number(p + "detune_range", "Detune Range"),
        knob(p + "stereo_spread", "Stereo Unison"),
        knob(p + "frame_spread", "Table Spread"),
        knob(p + "spectral_morph_spread", "Spect Spread"),
        knob(p + "distortion_spread", "Dist Spread"),
      ),
    )
    const options = column(
      "Options",
      toggle(p + "midi_track", "Note Track", "switch"),
      toggle(p + "smooth_interpolation", "Hi-Res Wavetable", "switch"),
    )
    watch([p + "on", p + "unison_voices"], () => {
      const off = !value(p + "on")
      options.classList.toggle("dim", off)
      controls.classList.toggle("dim", off || value(p + "unison_voices") <= 1)
    })
    return group("adv-row", options, controls)
  })
  const box = (label, ...nodes) => group("unit stack adv-section", el("b", "adv-title", label), ...nodes)
  const tuning = select(
    "Tuning",
    [patch.tuning || "Default", "Load Scala…", ...(patch.tuning ? ["Default"] : [])],
    0,
    (i) => {
      tuning.value = "0"
      if (i === 1) loadScale()
      if (i === 2) message({ tuning: null })
    },
  )
  const voice = box(
    "Voice",
    field(
      "Note Priority",
      choice("voice_priority", ["Newest", "Oldest", "Highest", "Lowest", "Round Robin"]),
    ),
    field("Voice Override", choice("voice_override", ["Kill", "Steal"])),
    field("Tuning", tuning),
    toggle("mpe_enabled", "MPE Enabled", "switch"),
    group("inline", number("voice_tune", "Tune"), number("voice_transpose", "Transpose")),
  )
  const quality = box(
    "Oversampling",
    ...["1× (Draft)", "2× (Recommended)", "4× (High CPU)", "8× (Ultra CPU)"].map((label, i) => {
      const b = button(label, () => change("oversampling", i), "switch")
      watch(["oversampling"], () => b.setAttribute("aria-pressed", value("oversampling") === i))
      return b
    }),
  )
  const display = box(
    "Display",
    field(
      "Frequency Units",
      select("Frequency units", ["Semitones", "Hertz"], +hertz, (i) => {
        hertz = !!i
      }),
    ),
    field("Theme", themePicker()),
  )
  const scope = graph("analysis-wave", 1024, 300),
    spectrum = graph("analysis-spectrum", 1024, 300)
  drawAnalysis(scope, [0.5, 0.5], 0.5, true)
  spectrum.style.backgroundImage = spectrumGrid(maxFrequency)
  const analysis = box("Analysis", scope, spectrum)
  analysis.firstChild.append(search)
  return [...rows, group("adv-lower", voice, group("stack", quality, display), analysis)]
}
function parameterList() {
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
function macro(index) {
  const name = patch.macros[index - 1] || "Macro " + index
  const dial = knob("macro_control_" + index, name)
  const edit = button(
    "",
    () => {
      const input = el("input", "macro-label")
      input.value = name
      input.maxLength = 24
      input.setAttribute("aria-label", "Macro " + index + " name")
      edit.after(input)
      let cancelled = false
      input.onkeydown = (e) => {
        if (e.key === "Escape" || e.key === "Enter") {
          e.preventDefault()
          e.stopPropagation()
          cancelled = e.key === "Escape"
          input.blur()
        }
      }
      input.onblur = () => {
        const label = input.value.trim()
        input.remove()
        if (!cancelled && label !== name) message({ macroLabel: index, label })
      }
      input.focus()
      input.select()
    },
    "rename library-only",
  )
  edit.title = "Rename macro " + index
  edit.setAttribute("aria-label", edit.title)
  return group("macro", dial, edit, source("macro_control_" + index, "", "macro-source"))
}
let analysisEnabled = false
let effectMeters
function render() {
  if (!patch) return
  $(".popup")?.remove()
  dismiss()
  clearTargets()
  watchers.clear()
  const y = article.scrollTop
  article.className = page.toLowerCase() + (page === "Advanced" && showParams ? " searching" : "")
  article.replaceChildren(
    ...{ Voice: voice, Effects: () => rack(ui()), Matrix: () => matrix(ui()), Advanced: advanced }[page](),
  )
  if (page !== "Matrix") message({ remapSlot: -1 })
  const analyzing = !!article.querySelector(".analysis-wave")
  if (analyzing !== analysisEnabled) {
    analysisEnabled = analyzing
    message({ analysis: analyzing })
  }
  const meterRack = !!article.querySelector(".effect-meter")
  if (meterRack !== effectMeters) {
    effectMeters = meterRack
    message({ effectMeters })
  }
  article.scrollTop = y
  $("aside").replaceChildren(...range(4).map((i) => macro(i + 1)))
  $("#wheels").replaceChildren(knob("pitch_wheel", "Pitch"), knob("mod_wheel", "Mod"))
  $("#volume").value = params.volume.v
  $("#name").textContent = patch.name || "Untitled"
  library.update(patch)
  $("#browse").title = $("#name").textContent + " · Browse presets"
  mod()
  $("aside").append(source("pitch_wheel", "Pitch Whl"), source("mod_wheel", "Mod Whl"))
}

const themePicker = createThemes({
  select, warn,
  render() {
    render()
    library.draw([0, 0])
  },
})
const library = createLibrary({ message, warn, release, fit, render, linePresets })
for (const tab of document.querySelectorAll("nav button"))
  tab.onclick = () => {
    $("nav .active").classList.remove("active")
    tab.classList.add("active")
    closePicker()
    page = tab.textContent
    article.scrollTop = 0
    render()
  }
function warn(error) {
  $("#notice").classList.remove("compatibility")
  $("#notice").textContent = error
  $("#notice").hidden = false
}
$("#notice").onclick = () => ($("#notice").hidden = true)
valueGestures($("#volume"), "volume")
$("#volume").removeAttribute("title")
$("#volume").oninput = (e) => {
  if (patch) {
    change("volume", +e.target.value)
    tip(e.target, format("volume", params.volume.v))
  }
}
function release() {
  if (!held) return
  held.classList.remove("held")
  held = null
  message({ note: -1 })
}
window.addEventListener("blur", release)
function keyboard() {
  release()
  $("#keys").replaceChildren()
  const whites = 75
  for (const i of range(128)) {
    const pitch = i
    const black = [1, 3, 6, 8, 10].includes(i % 12)
    const key = button("", () => {}, black ? "key black" : "key")
    const index = 7 * Math.floor(i / 12) + [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6][i % 12]
    key.style.left = ((index - (black ? 0.32 : 0)) * 100) / whites + "%"
    key.style.width = "calc(" + ((black ? 0.64 : 1) * 100) / whites + "% - 1px)"
    key.setAttribute("aria-label", "Preview note " + pitch)
    key.onpointerdown = (e) => {
      release()
      key.setPointerCapture(e.pointerId)
      key.classList.add("held")
      held = key
      message({ note: pitch })
    }
    key.dataset.pitch = pitch
    key.onpointermove = (e) => {
      if (!held || !key.hasPointerCapture(e.pointerId)) return
      const next = document.elementFromPoint(e.clientX, e.clientY)?.closest(".key")
      if (!next || next === held) return
      held.classList.remove("held")
      held = next
      held.classList.add("held")
      message({ note: Number(held.dataset.pitch) })
    }
    key.onlostpointercapture =
      key.onpointercancel =
      key.onpointerup =
        () => {
          release()
        }
    $("#keys").append(key)
  }
}
keyboard()
window.addEventListener("message", (e) => {
  if (e.source !== parent || !(e.data instanceof ArrayBuffer)) return
  if (e.data.byteLength >= 12 && new DataView(e.data).getFloat32(0, true) === 12347) {
    window.dispatchEvent(new CustomEvent("tableRender", { detail: new Float32Array(e.data) }))
    return
  }
  if (e.data.byteLength === 21 * 4 && new DataView(e.data).getFloat32(0, true) === 12346) {
    if (patch && !document.hidden) paintEffects(new Float32Array(e.data, 4))
    return
  }
  if (
    (e.data.byteLength === rightPcm * 4 || e.data.byteLength === (rightPcm + 1) * 4 || e.data.byteLength === analysisSize * 4) &&
    new DataView(e.data).getFloat32(0, true) === 12345
  ) {
    if (patch && !document.hidden) paintFrame(new Float32Array(e.data))
    return
  }
  if (new Uint8Array(e.data)[0] === 0x1e) return library.remember(e.data)
  const obj = JSON.parse(new TextDecoder().decode(e.data))
  if (library.receive(obj)) return
  window.dispatchEvent(new CustomEvent("tableState", { detail: obj }))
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
  const inactive = [...new Set(Object.values(obj.inactiveMorphs))]
  if (inactive.length || obj.inactiveRoutes.length) {
    const warnings = []
    if (inactive.length) warnings.push("spectral mode " + inactive.join(", "))
    if (obj.inactiveRoutes.length)
      warnings.push("phase modulation in Matrix rows " + obj.inactiveRoutes.map((i) => i + 1).join(", "))
    const notice = $("#notice")
    notice.textContent = "Loaded with " + warnings.join(" and ") + " inactive. Original settings retained.  ×"
    notice.classList.add("compatibility")
    notice.hidden = false
  }
  live = {}
  rightLive = {}
  for (const history of randomHistory) history.length = 0
  patch = obj
  assignments.sync(patch.routes)
  params = Object.fromEntries(
    obj.params.map(([key, id, v, min, max, def, step, name, label, factor, offset, scale]) => {
      const suffix = label.trim().replace("semitones", "st").replace("secs", "s")
      const unit = suffix && suffix !== "%" ? " " + suffix : suffix
      return [key, { id, v, min, max, def, step, name, unit, factor, offset, scale }]
    }),
  )
  render()
})
message({ read: true })
// The engine sends one display frame at most every 1/30 second while sounding.
// Never write these derived values to the preset or host automation.
// Keep the stereo histories separate even when a different RAND tab is open.
// Vital puts the newest sample on the left and moves older values rightward.
const randomHistory = range(4).map(() => ({
  length: 0,
  channels: [new Float32Array(64), new Float32Array(64)],
}))
function drawRandom(canvas) {
  const { channels, length } = randomHistory[random - 1]
  const ctx = canvas.getContext("2d")
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = themeColor("RandomLfo", "GridColor", "#626669")
  ctx.fillRect(0, height / 2 - 1, width, 2)
  if (!length) return
  for (let side = value("random_" + random + "_stereo") ? 1 : 0; side >= 0; side--) {
    const data = channels[side]
    ctx.beginPath()
    for (let j = 0; j < length; j++)
      ctx.lineTo((width * j) / (data.length - 1), 3 + (1 - data[j]) * (height - 6))
    ctx.lineWidth = 4
    ctx.lineJoin = "round"
    ctx.strokeStyle = side
      ? themeColor("RandomLfo", "ModulationMeterRight", "#40c4ff")
      : themePaint(ctx, "RandomLfo", "LineColor", "#1de9b6")
    ctx.stroke()
    ctx.lineTo((width * (length - 1)) / (data.length - 1), height)
    ctx.lineTo(0, height)
    ctx.fillStyle = side
      ? themeColor("RandomLfo", "ModulationMeterRight", "#40c4ff36")
      : themePaint(ctx, "RandomLfo", "LineFillColor", "#1de9b636")
    ctx.fill()
  }
}
const rightRoutes = 640 + 2048
const rightRandom = rightRoutes + 64
const rightLfoPhase = rightRandom + 4
const rightWaves = rightLfoPhase + 8
const rightPcm = rightWaves + 384
function updateRandom(frame, voices) {
  for (const [i, history] of randomHistory.entries()) {
    const source = "random_" + (i + 1)
    if (
      !voices ||
      !patch.routes.some((r, j) => r.source === source && !value("modulation_" + (j + 1) + "_bypass"))
    ) {
      history.length = 0
      continue
    }
    const [left, right] = history.channels
    left.copyWithin(1, 0)
    right.copyWithin(1, 0)
    left[0] = clamp(frame[100 + i])
    right[0] = clamp(frame[rightRandom + i])
    history.length = Math.min(left.length, history.length + 1)
  }
  const canvas = $(".random-view")
  if (canvas) drawRandom(canvas)
}
function paintEffects(meters) {
  if (!effectMeters || document.body.classList.contains("browsing")) return
  for (const canvas of article.querySelectorAll(".effect-meter")) canvas.paintEffect(meters)
}
function paintFrame(frame) {
  const voices = frame[2],
    active = frame[3],
    pcm = frame.subarray(640, rightRoutes)
  const changed = new Set(Object.keys(live))
  live = {}
  rightLive = {}
  if (active)
    patch.routes.forEach(({ destination: k }, i) => {
      const p = params[k],
        total = frame[8 + i]
      if (!p || !Number.isFinite(total)) return
      live[k] = clamp(p.step ? Math.round(total) : total, p.min, p.max)
      const right = frame[rightRoutes + i]
      if (Number.isFinite(right)) rightLive[k] = clamp(p.step ? Math.round(right) : right, p.min, p.max)
      changed.add(k)
    })
  if (voices) {
    for (const [i, p] of ["filter_1_", "filter_2_", "filter_fx_"].entries()) {
      const total = frame[5 + i],
        key = p + "cutoff"
      if (!value(p + "on") || value(p + "model") === 5 || !Number.isFinite(total)) continue
      live[key] = clamp(total, params[key].min, params[key].max)
      changed.add(key)
    }
  }
  const callbacks = new Set()
  for (const k of changed) for (const fn of watchers.get(k) ?? []) callbacks.add(fn)
  painting = true
  try {
    for (const fn of callbacks) fn()
    document.querySelectorAll(".wavetable").forEach((c, i) => {
      const start = rightWaves + i * 128
      c.preview(voices ? frame.subarray(256 + i * 128, 384 + i * 128) : null,
        voices ? frame.subarray(start, start + 128) : null)
    })
    const phase = (v) => clamp((v % 1) / 0.9)
    const play = (node, position) => {
      if (!node) return
      node.classList.toggle("playing", !!voices && position > 0)
      node.style.setProperty("--position", 100 * clamp(position) + "%")
    }
    if (frame.length === rightPcm + 1) play($(".remap .curve"), frame[rightPcm])
    const curve = $(".shape .curve")
    if (curve) {
      const left = phase(frame[85 + 2 * (lfo - 1)])
      const right = phase(frame[rightLfoPhase + lfo - 1])
      const split = !!voices && Math.abs(left - right) > 0.0001
      play(curve, left)
      if (split) curve.classList.add("playing")
      curve.classList.toggle("split-phase", split)
      curve.style.setProperty("--right-position", 100 * right + "%")
    }
    play($(".sampler .wave-panel"), phase(frame[104]))
    const state = frame[73 + 2 * (env - 1)]
    const t = ["delay", "attack", "hold", "decay", "release"].reduce(
      (sum, k, i) => sum + value("env_" + env + "_" + k) ** 4 * clamp(state - i - 1),
      0,
    )
    play($(".envelope"), t / windows[env])
    for (const node of document.querySelectorAll(".source[data-source]")) {
      const [src, i] = node.dataset.source.split("_")
      const pos = { env: 72 + 2 * (i - 1), lfo: 84 + 2 * (i - 1), random: 100 + (i - 1) }[src]
      if (!Number.isFinite(pos)) continue
      node.classList.toggle("playing", !!voices && frame[pos] !== 0)
      node.style.setProperty("--height", 100 * clamp(frame[pos]) + "%")
    }
    updateRandom(frame, voices)
    document.querySelectorAll(".thresholds").forEach((node, i) => {
      const level = 10 * Math.log10(Math.max(1e-8, frame[105 + i]))
      node.style.setProperty("--db", 100 * clamp(-level / 80) + "%")
    })
    paintEffects(frame.subarray(108, 128))
  } finally {
    painting = false
  }
  document.querySelectorAll(".key").forEach((key, i) => {
    const on = !!frame[128 + i]
    if (key.classList.contains("sounding") !== on) key.classList.toggle("sounding", on)
  })
  library.draw(pcm.subarray(-256), frame[4])
  const scope = $(".analysis-wave")
  if (scope && frame.length === analysisSize)
    queueAnalysis(scope, pcm, frame.subarray(rightPcm, -2), frame[1], active, frame.at(-2), frame.at(-1))
}

const analysisSize = rightPcm + 2048 + 2 // right PCM, age of the stereo trigger, new samples
const minFrequency = 9.2, maxFrequency = 21000
function spectrumGrid(max) {
  const stops = []
  let hz = 0
  for (let step = 1; hz < max; step *= 10) {
    for (let i = 0; i < 10; i++) {
      hz += step
      if (hz < minFrequency || hz >= max) continue
      const x = 100 * Math.log(hz / minFrequency) / Math.log(max / minFrequency) + "%"
      const end = "calc(" + x + " + 1px)"
      stops.push("transparent " + x, (i === 9 ? "#ffffff21 " : "#ffffff11 ") + x + " " + end, "transparent " + end)
    }
  }
  return "linear-gradient(90deg, " + stops.join(",") + ")"
}

// Both channels use the same stroke. Translucent fills show where they overlap.
function drawAnalysis(canvas, y, baseline, clear) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height
  if (clear) ctx.clearRect(0, 0, w, h)
  const dx = w / (y.length - 1)
  ctx.beginPath()
  for (let i = 0; i < y.length; i++) ctx.lineTo(i * dx, y[i] * h)
  ctx.lineJoin = "round"
  ctx.lineWidth = baseline === 1 ? 6 : 4
  ctx.strokeStyle = themePaint(ctx, "Advanced", "LineColor", "#aa88ff")
  ctx.stroke()
  ctx.lineTo(w, baseline * h)
  ctx.lineTo(0, baseline * h)
  ctx.fillStyle = themePaint(ctx, "Advanced", "LineFillColor", "#aa88ff58")
  ctx.fill()
}

// Append every packet before coalescing redraws. Each window overlaps its predecessor.
function queueAnalysis(scope, left, right, rate, active, age, hop) {
  const fft = scope.nextElementSibling
  if (!scope.audio || scope.sampleRate !== rate) {
    scope.audio = [new Float32Array(fftSize), new Float32Array(fftSize)]
    scope.sampleRate = rate
    scope.levels = [new Float32Array(300), new Float32Array(300)]
    scope.wave = new Float32Array(512)
    scope.valid = 0
    scope.tail = 0
    fft.style.backgroundImage = spectrumGrid(Math.min(maxFrequency, rate / 2))
    hop = left.length
  }
  for (const [ch, block] of [left, right].entries()) {
    const history = scope.audio[ch]
    if (hop > 0) {
      history.copyWithin(0, hop)
      history.set(block.subarray(-hop), history.length - hop)
    }
  }
  scope.valid = Math.min(fftSize, scope.valid + hop)
  scope.tail = active ? fftSize : Math.max(0, scope.tail - hop)
  scope.pending = { active, age }
  if (scope.queued) return
  scope.queued = true
  const draw = (now) => {
    if (!scope.isConnected) return
    scope.queued = false
    const { active, age } = scope.pending
    const rate = scope.sampleRate
    const stride = Math.max(1, Math.floor(rate / 22000))
    const dt = clamp(now - (scope.last ?? now - 17), 1, 100)
    scope.last = now
    // Once the host stops sending idle frames, advance the FFT window through silence.
    if (!active && scope.tail) {
      const shift = Math.min(scope.tail, Math.round(dt * rate / 1000))
      for (const history of scope.audio) history.copyWithin(0, shift).fill(0, fftSize - shift)
      scope.tail -= shift
    }
    const start = fftSize - Math.min(age, scope.valid)
    let remaining = false
    scope.audio.forEach((history, ch) => {
      for (let i = 0; i < scope.wave.length; i++) {
        const sample = active ? history[start + i * stride] ?? 0 : 0
        scope.wave[i] = 0.5 - 0.5 * sample
      }
      drawAnalysis(scope, scope.wave, 0.5, !ch)
      const bins = spectrum(history, rate, scope.levels[ch], dt, active || scope.tail)
      if (bins.some((y) => y < 1.02)) remaining = true
      drawAnalysis(fft, bins, 1, !ch)
    })
    if (!active && (scope.tail || remaining)) {
      scope.queued = true
      requestAnimationFrame(draw)
    }
  }
  requestAnimationFrame(draw)
}

// Vital Spectrogram (oscilloscope.cpp): half-cosine window rising toward
// the newest samples. Reuse FFT scratch storage across channels and frames.
const fftSize = 16384
const fftReal = new Float32Array(fftSize),
  fftImag = new Float32Array(fftSize)
const taper = Float32Array.from(
  { length: fftSize },
  (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / (fftSize - 1)),
)
const cosines = Float32Array.from({ length: fftSize / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / fftSize))
const sines = Float32Array.from({ length: fftSize / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / fftSize))
function spectrum(pcm, rate, levels, dt, active) {
  const n = fftSize,
    re = fftReal,
    im = fftImag
  im.fill(0)
  if (active) {
    for (let i = 0, j = 0; i < n; i++) {
      re[j] = pcm[i] * taper[i]
      let bit = n >> 1
      while (j & bit) {
        j ^= bit
        bit >>= 1
      }
      j ^= bit
    }
    for (let step = 1; step < n; step *= 2) {
      for (let j = 0; j < step; j++) {
        const angle = j * (n / (2 * step)),
          a = cosines[angle],
          b = sines[angle]
        for (let i = j; i < n; i += 2 * step) {
          const k = i + step,
            x = a * re[k] - b * im[k],
            y = a * im[k] + b * re[k]
          re[k] = re[i] - x
          im[k] = im[i] - y
          re[i] += x
          im[i] += y
        }
      }
    }
  } else re.fill(0)
  // Interpolate between bass bins, then retain narrow peaks at higher
  // frequencies where several bins map to a single display interval.
  const points = new Float32Array(levels.length),
    min = minFrequency,
    octaves = Math.log2(Math.min(maxFrequency, rate / 2) / min)
  let last = (min * n) / rate
  const magnitude = (k) => Math.hypot(re[k], im[k])
  for (let i = 0; i < levels.length; i++) {
    const x = i / (levels.length - 1),
      bin = ((min * n) / rate) * 2 ** (x * octaves)
    const k = Math.floor(last),
      frac = last - k
    let peak = magnitude(k) * (1 - frac) + magnitude(k + 1) * frac
    if (bin - last > 1) for (let j = k + 1; j < bin; j++) peak = Math.max(peak, magnitude(j))
    last = bin
    const amplitude = Math.max(1e-6, (2 * peak) / n),
      previous = levels[i] || 1e-6
    const db = 20 * Math.log10(Math.max(amplitude, previous) / 0.001) + 3 * Math.log2(bin)
    const decay = clamp(0.008 * db, 0.06, 1)
    levels[i] = amplitude + (previous - amplitude) * (1 - decay) ** ((dt * 60) / 1000)
    const displayDb = 20 * Math.log10(levels[i]) + 3 * octaves * x
    // Let the canvas clip out-of-range segments. Clamping draws a false floor at silence.
    points[i] = -displayDb / 50
  }
  return points
}
document.addEventListener("visibilitychange", () => message({ visuals: !document.hidden }))
message({ visuals: true })
