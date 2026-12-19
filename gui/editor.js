import { wavePanel, samplePanel, closePicker } from "./tables.js"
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
const value = (k) => params[k].v
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x))
const norm = (k) => (value(k) - params[k].min) / (params[k].max - params[k].min)
const setNorm = (k, n) => change(k, params[k].min + n * (params[k].max - params[k].min))
function format(k, v) {
  if (k.endsWith("_tempo")) return tempo[v]
  if (k.endsWith("_frequency")) return +(2 ** v).toFixed(3) + " Hz"
  if (k.endsWith("_voices")) return k === "chorus_voices" ? 2 ** v : v + "v"
  if (k.endsWith("_unison_detune")) return +(v * v).toFixed(1) + "%"
  if (k.endsWith("_random_phase")) return Math.round(v * 100) + "%"
  if (k.endsWith("_phase") && k.startsWith("osc")) return Math.round(v * 360)
  if (k.endsWith("_tune")) return Math.round(v * 100)
  if (/^env_\d+_(delay|attack|hold|decay|release)$/.test(k)) return +(v ** 4 * 1000).toFixed(2) + " ms"
  return String(+v.toFixed(3))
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
let hide
function tip(node, label) {
  clearTimeout(hide)
  const r = node.getBoundingClientRect(),
    z = Number(document.body.style.zoom)
  popup.textContent = label
  popup.style.left = clamp((r.x + r.width / 2) / z, 50, innerWidth / z - 50) + "px"
  popup.style.top = Math.max(0, r.top / z - 23) + "px"
  popup.hidden = false
  hide = setTimeout(() => (popup.hidden = true), 750)
}
popup.hidden = true
function enter(node, k) {
  const p = params[k],
    field = el("input", "readout")
  const r = node.getBoundingClientRect(),
    z = Number(document.body.style.zoom)
  field.type = "number"
  field.step = "any"
  field.value = +p.v.toFixed(6)
  field.style.left = clamp((r.x + r.width / 2) / z, 50, innerWidth / z - 50) + "px"
  field.style.top = r.top / z + "px"
  field.setAttribute("aria-label", "Enter " + p.name)
  document.body.append(field)
  field.onkeydown = (e) => {
    if (e.key === "Escape") field.remove()
    if (e.key === "Enter") field.blur()
  }
  field.onblur = () => {
    if (field.isConnected) change(k, field.valueAsNumber)
    field.remove()
  }
  field.select()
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
  watch([k], () => {
    const f = norm(k)
    node.setAttribute("aria-valuenow", p.v)
    node.setAttribute("aria-valuetext", format(k, p.v))
    node.style.setProperty("--wheel", f)
    node.style.setProperty("--fill", 270 * f + "deg")
    node.style.setProperty("--base", p.min < 0 && p.max === -p.min ? "135deg" : "0deg")
    draw(p.v)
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
  node.ondblclick = () => {
    change(k, p.def)
    show()
  }
  node.oncontextmenu = (e) => {
    e.preventDefault()
    enter(node, k)
  }
  return node
}
function knob(k, label = "") {
  const node = group("knob", el("div", "face"))
  if (label) node.append(el("span", "", label))
  return control(node, k)
}
function number(k, label) {
  const text = el("div", "digits")
  const node = group("number", text)
  if (label) node.append(el("span", "caption", label))
  return control(node, k, "dial", (v) => (text.textContent = format(k, v)))
}
function slider(k, vertical = false) {
  return control(group("track" + (vertical ? " vertical" : ""), el("i")), k, vertical ? "y" : "x")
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
    change(k, (value(k) + d + options.length) % options.length)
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
function trace(c, points, color = "#00f9dc", baseline = 1, alpha = 0.38, clear = true) {
  const ctx = c.getContext("2d"),
    w = c.width,
    h = c.height
  if (clear) ctx.clearRect(0, 0, w, h)
  ctx.beginPath()
  for (const [x, y] of points) ctx.lineTo(x * w, y * h)
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(2.5, w / 255)
  if (color === "#00f9dc") ctx.lineWidth = 4
  ctx.stroke()
  if (alpha) {
    ctx.lineTo(points.at(-1)[0] * w, baseline * h)
    ctx.lineTo(points[0][0] * w, baseline * h)
    ctx.globalAlpha = alpha
    ctx.fillStyle = color
    if (color === "#00f9dc") {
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
        "Band Spread Comb",
        "Band Spread Flange+",
        "Band Spread Flange-",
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
  return arrows(
    select(
      "Filter " + p.split("_")[1] + " model",
      opts.map((o) => o[0]),
      index,
      pick,
    ),
    (d) => pick(index + d),
  )
}
function response(p) {
  const c = graph("response")
  const formant = params[p + "model"] && value(p + "model") === 5
  const x = p + (formant ? "formant_x" : "cutoff"),
    y = p + (formant ? "formant_y" : "resonance")
  xy(c, x, y)
  watch([x, y, p + "blend", p + "style", p + "model", p + "mix"], () => {
    const a = norm(x),
      b = norm(y),
      blend = value(p + "blend"),
      slope = params[p + "style"]?.v === 1 ? 5 : 3
    trace(
      c,
      range(201).map((i) => {
        const t = i / 200,
          d = t - a
        const high = clamp(0.52 - slope * Math.min(0, d)),
          low = clamp(0.52 + slope * Math.max(0, d)),
          band = clamp(0.52 + Math.abs(d) * slope)
        const mix = blend < 1 ? low * (1 - blend) + band * blend : high * (blend - 1) + band * (2 - blend)
        return [t, clamp(mix - b * 0.3 * Math.exp(-((d / 0.06) ** 2)), 0.02, 1.15)]
      }),
      p === "distortion_filter_" ? "#ff4652" : "#ffac35",
      1,
      0.48,
    )
  })
  return group(
    "filter-response",
    group("blend", el("span", "", "⌁"), slider(p + "blend"), el("span", "", "⌁")),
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
    knob(p + "drive", "Drive"),
    knob(p + "mix", "Mix"),
    knob(p + "keytrack", "Key Trk"),
  )
  return group("unit filter-unit", head, response(p), bottom)
}
function pitch(p) {
  const q = p + "transpose_quantize"
  const dots = button(
    "",
    () => {
      const keyboard = group("quantize")
      for (let i = 0; i < 12; i++) {
        const key = button(["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"][i], () =>
          change(q, value(q) ^ (1 << i)),
        )
        watch([q], () => key.setAttribute("aria-pressed", !!(value(q) & (1 << i))))
        keyboard.append(key)
      }
      dots.parentNode.append(keyboard)
      keyboard.onmouseleave = () => keyboard.remove()
    },
    "dots",
  )
  dots.title = "Transpose quantization"
  return group("duo", number(p + "transpose"), el("span", "", "Pitch"), number(p + "tune"), dots)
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
    const pair = (title, a, b) => group("duo", number(p + a), el("span", "", title), number(p + b))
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
    response,
    rail,
    control,
    graph,
    trace,
    xy,
    watch,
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
    trace(c, points)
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
    trace(c, path)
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
  if (!shapes.includes(line.name)) shapes.unshift(line.name)
  function pick(i) {
    const name = shapes[(i + shapes.length) % shapes.length],
      a = linePresets[name]
    if (!a) return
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
  if (asset === "remap") tools.prepend(el("b", "", "Mod Remap " + (index + 1)))
  paint()
  return [tools, box]
}
function source(k, label, extra = "", click = () => {}) {
  const b = button(label, click, "source " + extra)
  b.dataset.source = k
  b.title = "Drag " + prettify(k) + " onto a control"
  drag(b, (e) => {
    let target, marker
    return {
      move: (m) => {
        if (!marker && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return
        if (!marker) {
          marker = el("div", "link-marker", label || prettify(k))
          document.body.append(marker)
        }
        const z = Number(document.body.style.zoom)
        marker.style.left = m.clientX / z + 6 + "px"
        marker.style.top = m.clientY / z + 6 + "px"
        target?.classList.remove("drop")
        target = document.elementFromPoint(m.clientX, m.clientY)?.closest("[data-param]")
        if (!patch.targets.includes(target?.dataset.param)) target = null
        target?.classList.add("drop")
      },
      end: () => {
        if (marker) {
          const stop = (e) => e.stopImmediatePropagation()
          b.addEventListener("click", stop, { capture: true, once: true })
          setTimeout(() => b.removeEventListener("click", stop, true), 0)
        }
        marker?.remove()
        if (!target) return
        target.classList.remove("drop")
        const dest = target.dataset.param
        if (patch.routes.some((r) => r.source === k && r.destination === dest)) return
        const route = range(64).find((i) => !patch.routes[i]?.source)
        if (route == null) return warn("All modulation slots are in use.")
        message({ route, source: k, destination: dest, amount: norm(dest) > 0.75 ? -0.25 : 0.25 })
      },
    }
  })
  patch.routes.forEach((r, i) => {
    if (r.source !== k) return
    const depth = control(el("i", "depth"), "modulation_" + (i + 1) + "_amount")
    depth.title = prettify(r.destination)
    depth.onpointerdown = ((fn) => (e) => {
      e.stopPropagation()
      fn(e)
    })(depth.onpointerdown)
    depth.onclick = (e) => e.stopPropagation()
    b.append(depth)
  })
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
  const randomView = graph("random-view")
  trace(
    randomView,
    [
      [0, 0.5],
      [1, 0.5],
    ],
    "#777",
    0,
    0,
  )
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
      "#999",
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
function render() {
  if (!patch) return
  watchers.clear()
  const y = article.scrollTop
  article.className = page.toLowerCase()
  article.replaceChildren(
    ...{ Voice: voice, Effects: () => rack(ui()), Matrix: () => matrix(ui()), Advanced: advanced }[page](),
  )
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

const library = createLibrary({ message, warn, release, fit })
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
$("#volume").oninput = (e) => {
  if (patch) change("volume", +e.target.value)
}
function release() {
  if (!held) return
  held.classList.remove("held")
  held = null
  library.audition(false)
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
      library.audition(true)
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
  const obj = JSON.parse(new TextDecoder().decode(e.data))
  if (library.receive(obj)) return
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
  patch = obj
  params = Object.fromEntries(
    obj.params.map(([key, id, v, min, max, def, step, name]) => [key, { id, v, min, max, def, step, name }]),
  )
  render()
})
message({ read: true })
