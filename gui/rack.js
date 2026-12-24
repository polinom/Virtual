import { effectSection, themeColor, themePaint } from "./theme.js"

// Same inversion counts as vital::utils::{encodeOrderToFloat,decodeFloatToOrder}.
const effects = [
  [
    "chorus",
    "Chorus",
    "#ac86ff",
    "M19 7a10 10 0 1 0 0 18 M26 7a10 10 0 1 0 0 18 M33 7a10 10 0 1 0 0 18 M42 16a10 10 0 1 0 0 .01",
  ],
  ["compressor", "Compressor", "#00edc3", "M4 16H38 M9 5Q21 15 33 5 M9 27Q21 17 33 27 M19 3h4 M19 29h4"],
  ["delay", "Delay", "#ff94db", "M4 1v30 M11 5v22 M18 8v16 M25 11v10 M32 13v6 M39 15v2"],
  [
    "distortion",
    "Distortion",
    "#ff4050",
    "M7 4L30 3 7 12Z M13 15L35 6 25 16Z M8 19L29 29 8 27Z M32 17L39 10V24Z",
  ],
  ["eq", "Equalizer", "#fff6df", "M0 16C14 16 14 5 21 5S28 16 42 16C28 16 28 27 21 27S14 16 0 16Z M16 16h10"],
  ["filter_fx", "Filter", "#ffaf2c", "M0 20Q23 22 26 11T32 11L42 31"],
  [
    "flanger",
    "Flanger",
    "#ffd800",
    "M5 23V14Q5 9 10 9H32Q37 9 37 14V23 M5 13H37 M10 13V23 M16 13V23 M21 13V23 M26 13V23 M32 13V23",
  ],
  ["phaser", "Phaser", "#00caff", "M0 16H5Q9 32 13 16T21 16T29 16T37 16H42"],
  [
    "reverb",
    "Reverb",
    "#8da2ff",
    "M6 11H26V31H6Z M16 1H36V21H16Z M6 11L16 1 M26 11L36 1 M6 31L16 21 M26 31L36 21",
  ],
]
export function effectColor(destination) {
  const effect = effects.find(([key]) => destination.startsWith(key + "_"))
  if (effect) return themeColor(effectSection(effect[0]), "RotaryColor", effect[2])
}

function order(code) {
  const ids = effects.map((_, i) => i)
  for (let n = ids.length; n > 0; n--) {
    ids.splice(n - 1, 0, ...ids.splice(n - 1 - (code % n), 1))
    code = Math.floor(code / n)
  }
  return ids
}
function encode(ids) {
  return ids.reduce((n, id, i) => n * (i + 1) + ids.slice(0, i).filter((a) => a > id).length, 0)
}
// Plot the same 8..137 MIDI frequency axis and -30..20 dB scale as the
// desktop response graphs. The engine supplies each channel's moving center.
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12)
const spectrum = Float64Array.from({ length: 601 }, (_, i) => hz(8 + (129 * i) / 600))
function responseHeight(real, imag) {
  return 0.4 - 0.2 * Math.log10(Math.max(1e-4, real * real + imag * imag))
}
// Leave room for handles at the engine limits (MIDI 8..136, +/-15 dB).
const eqWidth = 144,
  eqHeight = 42
const eqFrequencies = Float64Array.from({ length: 901 }, (_, i) => hz((eqWidth * i) / 900))

// DigitalSvf's low, band and high outputs share a second-order denominator.
// The alternate modes are high pass, notch and low pass and ignore gain.
function eqResponse(i, cutoff, gain, resonance, pass) {
  const damping = 1 / (0.5 + 15.5 * resonance ** 3)
  const amplitude = 10 ** (gain / 20)
  const center = hz(cutoff) * (pass ? 1 : amplitude ** ((i - 1) / 4))
  const low = pass ? Number(i !== 0) : i === 0 ? amplitude : 1
  const high = pass ? Number(i !== 2) : i === 2 ? amplitude : 1
  const band = pass ? 0 : damping * (i === 1 ? amplitude : Math.sqrt(amplitude))
  return (frequency) => {
    const r2 = (frequency / center) ** 2
    const numerator = (low - high * r2) ** 2 + band ** 2 * r2
    const denominator = (1 - r2) ** 2 + damping ** 2 * r2
    return 10 * Math.log10(Math.max(1e-12, numerator / denominator))
  }
}
function flangerHeight(ratio, feedback, mix, i) {
  // Once the comb teeth are too close to resolve, show both extrema.
  const cosine = ratio < 6 ? Math.cos(2 * Math.PI * ratio) : i % 8 < 4 ? 1 : -1
  const a = 1 - feedback * cosine
  const b = feedback * Math.sqrt(1 - cosine * cosine)
  const gain = (mix * (1 - 0.5 * Math.abs(feedback))) / (a * a + b * b)
  return responseHeight(1 - mix + a * gain, b * gain)
}
function phaserHeight(ratio, feedback, mix, blend) {
  // Interpolate the 4, 8 and 12 pole all-pass chains in the complex plane.
  const angle = -8 * Math.atan(ratio)
  const low = Math.max(0, 1 - blend),
    high = Math.max(0, blend - 1),
    mid = 1 - low - high
  const x = low * Math.cos(angle) + mid * Math.cos(angle * 2) + high * Math.cos(angle * 3)
  const y = low * Math.sin(angle) + mid * Math.sin(angle * 2) + high * Math.sin(angle * 3)
  // One low pass and one high pass in the feedback path.
  const a = ratio * 0.05,
    b = ratio * 20
  const scale = (feedback * b) / ((1 + a * a) * (1 + b * b))
  const u = (a + b) * scale,
    v = (1 - a * b) * scale
  const re = 1 - (x * u - y * v),
    im = -(x * v + y * u)
  const gain = (0.5 * mix) / Math.max(1e-8, re * re + im * im)
  return responseHeight(1 - 0.5 * mix + gain * (x * re + y * im), gain * (y * re - x * im))
}
function stereoResponse(ui, key, color) {
  const { graph, value, watch, xy, clamp } = ui
  const p = key + "_",
    phaser = key === "phaser",
    start = phaser ? 18 : 16
  const c = graph("effect-meter " + key + "-response", 600, 360)
  const ctx = c.getContext("2d")
  const fill = ctx.createLinearGradient(0, 0, 0, c.height)
  fill.addColorStop(0, phaser ? "#48bdec" : "#ffdc5b")
  fill.addColorStop(1, phaser ? "#268dc8" : "#d9af39")
  c.title = "Drag horizontally for Center and vertically for Feedback"
  xy(c, p + "center", p + "feedback")
  c.paintEffect = (meters) => {
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.lineWidth = 4
    ctx.lineJoin = "round"
    for (let channel = 1; channel >= 0; --channel) {
      const read = k => ui.channelValue(k, channel)
      const mix = read(p + "dry_wet"),
        fb = read(p + "feedback")
      const resonance = clamp(Math.sign(fb) * Math.sqrt(Math.abs(fb)), -0.99, 0.99)
      const blend = phaser ? read(p + "blend") : 0
      const live = meters?.[start + channel]
      const center =
        Number.isFinite(live) && live > (phaser ? -128 : 0)
          ? phaser
            ? hz(live)
            : live
          : hz(read(p + "center"))
      ctx.beginPath()
      for (let i = 0; i < spectrum.length; i++) {
        const ratio = spectrum[i] / center
        const h = phaser ? phaserHeight(ratio, fb, mix, blend) : flangerHeight(ratio, resonance, mix, i)
        ctx.lineTo(i, h * c.height)
      }
      ctx.strokeStyle = themePaint(ctx, effectSection(key), "LineColor", phaser ? "#3dc6fb" : "#ffda4c")
      ctx.globalAlpha = channel ? 0.76 : 1
      ctx.stroke()
      ctx.lineTo(c.width, c.height)
      ctx.lineTo(0, c.height)
      const brush = themePaint(ctx, effectSection(key), "LineFillColor")
      ctx.fillStyle = brush ?? fill
      if (!brush) ctx.globalAlpha = channel ? 0.34 : 0.43
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  watch(
    ["center", "feedback", "dry_wet", ...(phaser ? ["blend"] : [])].map((k) => p + k),
    () => c.paintEffect(),
  )
  return c
}

let reverbBand = "low"
let band = "low",
  scroll = 0
export function rack(ui) {
  const {
    el,
    group,
    button,
    range,
    graph,
    trace,
    knob,
    change,
    watch,
    value,
    field,
    rate,
    number,
    choice,
    toggle,
    filterModel,
    response,
    rail,
    render,
    drag,
    clamp,
    norm,
    xy,
  } = ui
  const list = group("fx-list"),
    chain = group("fx-chain")
  const ids = order(value("effect_chain_order"))
  const refresh = () => {
    scroll = chain.scrollTop
    render()
  }
  function build(id) {
    const [key, name, fallback] = effects[id],
      section = effectSection(key),
      color = themeColor(section, "LineColor", fallback),
      p = key + "_"
    const dial = (k, label) => knob(p + k, label)
    const mix = () => dial(["compressor", "distortion", "filter_fx"].includes(key) ? "mix" : "dry_wet", "Mix")
    const row = (...items) => group("inline", ...items)
    const menu = (label, k, names) => field(label, choice(p + k, names))
    const stack = (...items) => group("stack", ...items)
    const card = group("unit effect", rail(p + "on", name, refresh))
    card.dataset.themeEffect = key
    card.style.setProperty("--accent", themeColor(section, "RotaryColor", color))
    function plot(keys, draw, base = 1) {
      const c = graph()
      ui.watchStereo(keys.map(k => p + k), (_, normalized, right) => {
        const args = keys.map(k => normalized(p + k))
        trace(c, range(201).map(i => [i / 200, draw(i / 200, ...args)]),
          right ? themeColor(section, "ModulationMeterRight", "#40c4ff") : color, base, right ? 0.18 : 0.58, !right, right ? undefined : section)
      })
      if (keys.length >= 2) xy(c, p + keys[0], p + keys[1])
      return c
    }
    if (key === "chorus") {
      const bar = graph("chorus-bars effect-meter")
      bar.paintEffect = (meters) => {
        const ctx = bar.getContext("2d")
        const pairs = value(p + "voices")
        ctx.clearRect(0, 0, bar.width, bar.height)
        for (let i = 0; i < 4 * pairs; i++) {
          // Each SIMD group carries two stereo pairs in L R L R order.
          const read = k => ui.channelValue(p + k, i % 2)
          const first = 2 ** read("delay_1"), second = 2 ** read("delay_2")
          const f = meters?.[i],
            pair = i >> 2
          const t = pair / Math.max(1, pairs - 1)
          const phase = (i % 4) / 4 + pair / (4 * pairs)
          const delay =
            f > 0
              ? 1 / f
              : (i % 4 < 2 ? first : second) * (1 - t) +
                ((first + second) * t) / 2 +
                0.03 * read("mod_depth") * (1 + 0.5 * Math.sin(2 * Math.PI * phase))
          ctx.fillStyle = themeColor(section, "ChorusBarColor", i % 2 ? "#9273df" : color)
          ctx.globalAlpha = 0.44
          ctx.beginPath()
          ctx.roundRect((bar.width * delay) / 0.07 - 10, 55, 20, 110, 6)
          ctx.fill()
        }
        ctx.globalAlpha = 1
      }
      watch(
        ["voices", "delay_1", "delay_2", "mod_depth"].map((k) => p + k),
        () => bar.paintEffect(),
      )
      card.append(
        stack(
          row(number(p + "voices", "Voices"), rate(p)),
          row(dial("mod_depth", "Depth"), dial("delay_1", "Delay 1"), dial("delay_2", "Delay 2")),
        ),
        stack(
          bar,
          plot(
            ["cutoff", "spread"],
            (x, a, b) => 0.24 + Math.log1p(Math.exp(24 * (Math.abs(x - a) - b * 0.72))) * 0.17,
          ),
        ),
        stack(
          row(dial("feedback", "Feedback"), mix()),
          row(dial("cutoff", "Cutoff"), dial("spread", "Spread")),
        ),
      )
    } else if (key === "compressor") {
      const bands = group(
        "inline bands",
        ...["low", "band", "high"].map((k) => {
          const box = group("thresholds")
          for (const side of ["upper", "lower"]) {
            const threshold = p + k + "_" + side + "_threshold",
              ratio = p + k + "_" + side + "_ratio"
            const half = el("div", side)
            half.title = k + " " + side + " threshold and ratio"
            const other = el("div", side)
            other.title = half.title
            ui.watchStereo([threshold, ratio], (_, normalized, right) => {
              const bar = right ? other : half
              other.hidden = !right
              half.style.right = right ? "50%" : "0"
              bar.style.setProperty("--edge", 100 * (1 - normalized(threshold)) + "%")
              bar.style.opacity = 0.4 + 0.6 * normalized(ratio)
            })
            other.style.left = "50%"
            other.style.filter = "hue-rotate(38deg)"
            for (const bar of [half, other]) drag(bar, (e) => {
              const r = box.getBoundingClientRect(),
                x = norm(ratio),
                y = norm(threshold)
              return {
                move: (m) => {
                  ui.setNorm(threshold, y + (e.clientY - m.clientY) / r.height)
                  ui.setNorm(ratio, x + (m.clientX - e.clientX) / r.width)
                },
              }
            })
            box.append(half, other)
          }
          return box
        }),
      )
      card.append(
        stack(
          row(menu("Mode", "enabled_bands", ["Multiband", "Low Band", "High Band", "Single Band"]), mix()),
          row(...["low", "band", "high"].map((k) => dial(k + "_gain", k))),
        ),
        bands,
        stack(dial("attack", "Attack"), dial("release", "Release")),
      )
    } else if (key === "distortion") {
      const shaper = plot(
        ["drive", "type"],
        (t, d, type) => {
          const x = (t - 0.5) * 2 * 10 ** ((d - 0.5) * 2)
          return (
            0.5 -
            0.45 *
              [
                Math.tanh(x),
                clamp(x, -1, 1),
                Math.asin(Math.sin(x)),
                Math.sin(x),
                Math.round(x * 5) / 5,
                Math.floor(x * 10) / 10,
              ][Math.round(type * 5)]
          )
        },
        0.5,
      )
      card.append(
        stack(
          menu("Type", "type", [
            "Soft Clip",
            "Hard Clip",
            "Linear Fold",
            "Sine Fold",
            "Bit Crush",
            "Down Sample",
          ]),
          menu("Filter", "filter_order", ["None", "Pre", "Post"]),
        ),
        stack(
          shaper,
          plot(
            ["filter_cutoff", "filter_resonance", "filter_blend"],
            (x, a, b, c) =>
              0.5 + Math.max(0, (x - a) * (1 - 2 * c)) * 3 - b * 0.25 * Math.exp(-(((x - a) / 0.06) ** 2)),
          ),
        ),
        stack(
          row(dial("drive", "Drive"), mix()),
          row(
            dial("filter_cutoff", "Cutoff"),
            dial("filter_resonance", "Resonance"),
            dial("filter_blend", "Blend"),
          ),
        ),
      )
    } else if (key === "eq") {
      const names = ["low", "band", "high"],
        chart = group("chart eq-curve"),
        canvas = graph()
      const dots = names.map((n) => {
        const dot = el("i", "point" + (n === band ? " solid" : ""))
        dot.title = n + " cutoff / gain"
        drag(dot, () => {
          const r = chart.getBoundingClientRect()
          return {
            move: (e) => {
              ui.setNorm(p + n + "_cutoff", clamp((((e.clientX - r.x) / r.width) * eqWidth - 8) / 128))
              ui.setNorm(p + n + "_gain", clamp(0.5 + ((0.5 - (e.clientY - r.y) / r.height) * eqHeight) / 30))
            },
            end: () => {
              band = n
              refresh()
            },
          }
        })
        return dot
      })
      chart.append(canvas, ...dots)
      ui.watchStereo(
        names.flatMap((n) => ["cutoff", "gain", "resonance", "mode"].map((k) => p + n + "_" + k)),
        (value, norm, right) => {
          const curves = names.map((n, i) => {
            const q = p + n + "_",
              cutoff = value(q + "cutoff"),
              gain = value(q + "gain")
            if (!right) dots[i].style.left = (100 * cutoff) / eqWidth + "%"
            if (!right) dots[i].style.top = 100 * (0.5 - gain / eqHeight) + "%"
            return eqResponse(i, cutoff, gain, value(q + "resonance"), value(q + "mode"))
          })
          trace(
            canvas,
            Array.from(eqFrequencies, (frequency, i) => [
              i / (eqFrequencies.length - 1),
              0.5 - curves.reduce((db, response) => db + response(frequency), 0) / eqHeight,
            ]),
            right ? themeColor(section, "ModulationMeterRight", "#40c4ff") : color,
            1,
            0,
            !right,
            right ? undefined : section,
          )
        },
      )
      card.append(
        stack(
          stack(
            row(
              ...names.map((n, i) => {
                const key = p + n + "_mode",
                  control = toggle(key, "", "switch")
                const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg")
                icon.setAttribute("viewBox", "0 0 28 16")
                icon.setAttribute("width", "24")
                const path = document.createElementNS(icon.namespaceURI, "path")
                path.setAttribute("stroke", "currentColor")
                path.setAttribute("stroke-width", "2")
                path.setAttribute("fill", "none")
                icon.append(path)
                control.append(icon)
                watch([key], () => {
                  const pass = value(key)
                  control.title = (
                    pass ? ["High pass", "Notch", "Low pass"] : ["Low shelf", "Bell", "High shelf"]
                  )[i]
                  path.setAttribute(
                    "d",
                    (pass
                      ? ["M2 15L10 5L14 8H26", "M2 5H10L14 15L18 5H26", "M2 8H14L18 5L26 15"]
                      : ["M2 4H10L15 9H26", "M2 10H9L14 3L19 10H26", "M2 9H13L18 4H26"])[i],
                  )
                })
                return control
              }),
            ),
            row(
              ...names.map((n) =>
                button(
                  n,
                  () => {
                    band = n
                    refresh()
                  },
                  n === band ? "band active" : "band",
                ),
              ),
            ),
          ),
          row(...["gain", "cutoff", "resonance"].map((k) => dial(band + "_" + k, k))),
        ),
        chart,
      )
    } else if (key === "filter_fx") {
      card.append(stack(filterModel(p), row(...ui.filterKnobs(p))), response(p))
    } else if (key === "delay") {
      const repeats = graph("repeats")
      const style = menu("Mode", "style", ["Mono", "Stereo", "Ping Pong", "Mid Ping Pong"])
      style.querySelector("select").addEventListener("change", refresh)
      const time = (prefix, side) => {
        const value = k => ui.channelValue(k, side)
        const sync = value(prefix + "sync")
        return sync
          ? 2 ** (8 - value(prefix + "tempo")) * (sync === 2 ? 1.5 : sync === 3 ? 2 / 3 : 1)
          : 2 ** (1 - value(prefix + "frequency"))
      }
      watch(
        [
          "feedback",
          "dry_wet",
          "style",
          "tempo",
          "sync",
          "frequency",
          "aux_tempo",
          "aux_frequency",
          "aux_sync",
        ].map((k) => p + k),
        () => {
          const ctx = repeats.getContext("2d"),
            mode = value(p + "style")
          ctx.clearRect(0, 0, 600, 220)
          ctx.fillStyle = color
          const split = mode || ["feedback", "dry_wet", "frequency"].some(k => ui.splitValue(p + k))
          for (let side = 0; side <= (split ? 1 : 0); side++) {
            const dx = clamp(time(side && mode ? p + "aux_" : p, side) * 40, 7, 600)
            const feedback = Math.abs(ui.channelValue(p + "feedback", side))
            const mix = Math.sqrt(ui.channelValue(p + "dry_wet", side))
            for (let j = 0; j < 90 && j * dx < 600; j++) {
              const h =
                96 * (j === 0 ? 1 : feedback ** j * mix)
              if (h < 0.7) break
              const bottom = mode >= 2 ? (side + j) % 2 : side
              ctx.fillRect(
                j * dx,
                bottom ? 110 : 110 - h,
                Math.min(10, dx * 0.56),
                split ? h : 2 * h,
              )
            }
          }
        },
      )
      card.append(
        stack(value(p + "style") ? row(rate(p), rate(p + "aux_")) : rate(p), style),
        stack(
          repeats,
          plot(
            ["filter_cutoff", "filter_spread"],
            (x, a, b) => 0.24 + Math.log1p(Math.exp(24 * (Math.abs(x - a) - 0.48 * b))) * 0.17,
          ),
        ),
        stack(
          row(dial("feedback", "Feedback"), mix()),
          row(dial("filter_cutoff", "Cutoff"), dial("filter_spread", "Spread")),
        ),
      )
    } else if (key === "reverb") {
      const bands = ["low", "high"]
      const canvas = graph("shelf-response", 400, 400)
      const chart = group("chart eq-curve reverb-eq", canvas)
      const tabs = group("inline shelf-tabs")
      const knobs = group("shelf-controls")
      const selectBand = (name) => {
        reverbBand = name
        for (const node of card.querySelectorAll("[data-shelf]")) {
          const selected = node.dataset.shelf === name
          if (node.matches(".point")) node.classList.toggle("solid", selected)
          else if (node.matches(".band")) {
            node.classList.toggle("active", selected)
            node.setAttribute("aria-pressed", selected)
          } else node.hidden = !selected
        }
      }
      const shelves = bands.map((name) => {
        const cutoff = name + "_shelf_cutoff",
          gain = name + "_shelf_gain"
        const tab = button(name, () => selectBand(name), "band")
        const point = el("i", "point")
        const controls = stack(dial(cutoff, "Cutoff"), dial(gain, "Gain"))
        for (const node of [tab, point, controls]) node.dataset.shelf = name
        tabs.append(tab)
        chart.append(point)
        knobs.append(controls)
        point.title = name + " shelf · drag for cutoff and gain"
        drag(point, (e) => {
          selectBand(name)
          const rect = chart.getBoundingClientRect()
          const initialX = norm(p + cutoff),
            initialY = norm(p + gain)
          return {
            move: (m) => {
              ui.setNorm(p + cutoff, initialX + (m.clientX - e.clientX) / rect.width)
              ui.setNorm(p + gain, initialY + (1.8 * (e.clientY - m.clientY)) / rect.height)
            },
          }
        })
        return { point, cutoff: p + cutoff, gain: p + gain }
      })
      chart.append(tabs)
      ui.watchStereo(
        shelves.flatMap((s) => [s.cutoff, s.gain]),
        (value, norm, right) => {
          const [low, high] = shelves.map(({ point, cutoff, gain }) => {
            if (!right) point.style.left = "clamp(7px, " + 100 * norm(cutoff) + "%, calc(100% - 7px))"
            if (!right) point.style.top = (100 * (1.4 - norm(gain))) / 1.8 + "%"
            return { x: norm(cutoff), power: 10 ** (value(gain) / 10) }
          })
          trace(
            canvas,
            range(201).map((i) => {
              const x = i / 200
              const a = 2 ** (((x - low.x) * 128) / 6),
                b = 2 ** (((high.x - x) * 128) / 6)
              const db = 10 * Math.log10((((a + low.power) / (1 + a)) * (b + high.power)) / (1 + b))
              return [x, (2.4 - db) / 10.8]
            }),
            right ? themeColor(section, "ModulationMeterRight", "#40c4ff") : color,
            0,
            right ? 0.18 : 0.5,
            !right,
            right ? undefined : section,
          )
        },
      )
      card.append(
        stack(dial("pre_low_cutoff", "Low Cut"), dial("pre_high_cutoff", "High Cut")),
        chart,
        knobs,
        stack(dial("chorus_amount", "Chor Amt"), dial("chorus_frequency", "Chor Freq")),
        stack(dial("delay", "Delay"), dial("size", "Size")),
        stack(mix(), dial("decay_time", "Time")),
      )
      selectBand(reverbBand)
    } else {
      const display = stereoResponse(ui, key, color)
      card.append(
        stack(rate(p), dial("phase_offset", "Offset")),
        key === "phaser" ? group("phase-display", ui.slider(p + "blend"), display) : display,
        stack(
          row(dial("feedback", "Feedback"), mix()),
          row(dial("center", "Center"), dial("mod_depth", "Depth")),
        ),
      )
    }
    card.dataset.effect = key
    return card
  }
  ids.forEach((id, i) => {
    const [key, name, color, path] = effects[id],
      k = key + "_on"
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    icon.setAttribute("viewBox", "0 0 44 32")
    const symbol = document.createElementNS(icon.namespaceURI, "path")
    symbol.setAttribute("d", path)
    icon.append(symbol)
    const item = button(
      name,
      () => {
        change(k, +!value(k))
        refresh()
        if (value(k))
          requestAnimationFrame(() =>
            document.querySelector('[data-effect="' + key + '"]')?.scrollIntoView({ block: "nearest" }),
          )
      },
      "effect-choice",
    )
    item.dataset.themeEffect = key
    item.style.setProperty("--accent", themeColor(effectSection(key), "PowerButtonOn", color))
    item.append(icon)
    item.setAttribute("aria-pressed", !!value(k))
    item.title = "Toggle " + name + " · Drag to reorder"
    drag(item, (e) => {
      const rect = list.getBoundingClientRect()
      let to = i,
        moved = false
      return {
        move: (m) => {
          if (Math.abs(m.clientY - e.clientY) < 4 && !moved) return
          moved = true
          to = clamp(Math.floor((9 * (m.clientY - rect.top)) / rect.height), 0, 8)
          Array.from(list.children).forEach((n, j) => n.classList.toggle("dest", j === to))
        },
        end: () => {
          if (!moved) return
          item.onclick = null
          ids.splice(to, 0, ...ids.splice(i, 1))
          change("effect_chain_order", encode(ids))
          refresh()
        },
      }
    })
    list.append(item)
    if (value(k)) chain.append(build(id))
  })
  chain.onscroll = () => (scroll = chain.scrollTop)
  requestAnimationFrame(() => {
    if (chain.isConnected) chain.scrollTop = scroll
  })
  return [list, chain]
}

// Preserve the engine's destination IDs, including any new global controls.
function destinationGroups(targets) {
  const sections = [
    [["", "Global"]],
    [["osc_1", "Oscillator 1"], ["osc_2", "Oscillator 2"], ["osc_3", "Oscillator 3"],
      ["sample", "Sample"], ["filter_1", "Filter 1"], ["filter_2", "Filter 2"], ["filter_fx", "Filter FX"]],
    [["lfo", "LFOs"], ["random", "Randoms"], ["env", "Envelopes"], ["modulation", "Mod Matrix"]],
    effects.filter(([key]) => key !== "filter_fx"),
  ]
  const groups = sections.flatMap(section => section.map(([prefix, label], index) =>
    ({ prefix, label, divider: index === 0 && prefix !== "", keys: [] })))
  for (const key of targets) {
    const group = groups.find(g => key.startsWith(g.prefix + "_")) ?? groups[0]
    group.keys.push(key)
  }
  const order = new Intl.Collator("en", { numeric: true })
  for (const group of groups) group.keys.sort(order.compare)
  return groups.filter(g => g.keys.length)
}

function destinationButton(ui, groups, slot, update) {
  const { button, group, params, prettify, showPopup } = ui
  const label = key => params[key]?.name?.replace("Oscillator ", "Osc ").replace("Filter fx ", "Filter FX ") || prettify(key)
  const inactive = ui.patch.inactiveRoutes.includes(slot.index)
  const trigger = button(inactive ? "Inactive · " + prettify(slot.destination) : label(slot.destination) || "–",
    open, "destination")
  trigger.value = slot.destination
  trigger.setAttribute("aria-label", "Destination " + (slot.index + 1))
  trigger.setAttribute("aria-haspopup", "dialog")
  if (inactive) {
    trigger.title = "Unavailable in this engine · " + slot.destination
    trigger.classList.add("inactive-route")
  }
  function open() {
    const left = group("destination-groups"), right = group("destination-options")
    const menu = group("destination-picker", left, right)
    menu.setAttribute("role", "dialog")
    menu.setAttribute("aria-label", "Choose destination")
    let current
    function pick(key) {
      menu.remove()
      trigger.focus({ preventScroll: true })
      if (trigger.value === key) return
      trigger.value = key
      trigger.textContent = label(key) || "–"
      update()
    }
    function show(category) {
      if (current === category) return
      current = category
      for (const b of left.children) b.setAttribute("aria-pressed", b.textContent === category.label)
      right.replaceChildren(...category.keys.map(key => {
        const b = button(label(key), () => pick(key))
        b.dataset.target = key
        b.title = b.textContent
        b.setAttribute("aria-pressed", key === trigger.value)
        return b
      }))
      right.scrollTop = 0
      right.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" })
    }
    const clear = button("–", () => pick(""))
    clear.setAttribute("aria-label", "Clear destination")
    left.append(clear)
    for (const category of groups) {
      const b = button(category.label, () => show(category))
      b.classList.toggle("divider", category.divider)
      b.onpointerenter = b.onfocus = () => show(category)
      left.append(b)
    }
    const active = pane => pane.querySelector('[aria-pressed="true"]') || pane.firstChild
    menu.onkeydown = e => {
      const pane = e.target.parentElement
      const buttons = [...pane.children]
      const index = buttons.indexOf(e.target)
      const actions = {
        ArrowDown: buttons[(index + 1) % buttons.length],
        ArrowUp: buttons[(index + buttons.length - 1) % buttons.length],
        Home: buttons[0], End: buttons.at(-1),
        ArrowLeft: active(left), ArrowRight: active(right),
      }
      if (e.key === "Escape" || e.key === "Tab") {
        menu.remove()
        trigger.focus({ preventScroll: true })
        return
      }
      if (Object.hasOwn(actions, e.key)) {
        e.preventDefault()
        actions[e.key].focus()
      }
    }
    showPopup(trigger, menu, true)
    show(groups.find(g => g.keys.includes(trigger.value)) || groups[0])
    active(left).focus({ preventScroll: true })
  }
  return trigger
}

function stereoSwitch(toggle, key) {
  const control = toggle(key, "", "switch stereo-switch")
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  icon.setAttribute("viewBox", "0 0 24 24")
  icon.setAttribute("aria-hidden", "true")
  const path = document.createElementNS(icon.namespaceURI, "path")
  path.setAttribute("fill", "currentColor")
  path.setAttribute("d", "M1 13v-1a11 11 0 0 1 22 0v1h-2.5v-1a8.5 8.5 0 0 0-17 0v1Z " +
    "M5 13a4 4 0 0 0 0 9Z M6 13h2v9H6Z M19 13a4 4 0 0 1 0 9Z M16 13h2v9h-2Z")
  icon.append(path)
  control.append(icon)
  return control
}

let selected = 0,
  sort = "index",
  direction = 1
export function matrix(ui) {
  const {
    group,
    button,
    select,
    patch,
    range,
    prettify,
    params,
    slider,
    toggle,
    message,
    graph,
    control,
    watch,
    value,
    trace,
    curve,
    render,
  } = ui
  const sources = ["", ...patch.sources],
    groups = destinationGroups(patch.targets)
  const head = group("matrix-head"),
    body = group("matrix-body")
  const slots = range(64).map((i) => ({ index: i, source: "", destination: "", ...patch.routes[i] }))
  const active = slots.filter((s) => s.source),
    empty = slots.find((s) => !s.source)
  if (!active.some((s) => s.index === selected)) selected = active[0]?.index ?? empty?.index ?? 0
  const prop = (s, k) => (k in s ? s[k] : value("modulation_" + (s.index + 1) + "_" + k))
  for (const [k, label] of Object.entries({
    index: "#",
    source: "Source",
    bipolar: "Bipolar",
    stereo: "Stereo",
    power: "Morph",
    amount: "Amount",
    destination: "Destination",
  })) {
    const b = button(label, () => {
      direction = sort === k ? -direction : 1
      sort = k
      render()
    })
    if (sort === k) b.dataset.sort = direction > 0 ? "up" : "down"
    head.append(b)
  }
  active.sort((a, b) => {
    const x = prop(a, sort),
      y = prop(b, sort)
    return direction * (typeof x === "string" ? x.localeCompare(y) : x - y)
  })
  let remap
  function choose(i) {
    selected = i
    for (const row of body.children) row.classList.toggle("selected", +row.dataset.slot === i)
    message({ remapSlot: slots[i].source ? i : -1 })
    remap.replaceChildren(...curve("remap", i, slots[i].line_mapping))
    remap.classList.toggle("blank", !slots[i].source)
  }
  for (const slot of [...active, ...(empty ? [empty] : [])]) {
    const i = slot.index,
      p = "modulation_" + (i + 1) + "_"
    function update() {
      const source = sources[+from.value],
        destination = to.value
      if (source && destination) {
        selected = i
        message({ route: i, source, destination, ...(!slot.source ? { amount: 0.25 } : {}) })
      } else if (slot.source) message({ route: i, source: "", destination: "", amount: 0 })
    }
    const from = select(
      "Source " + (i + 1),
      sources.map((k) => prettify(k.replace("macro_control", "macro")) || "–"),
      sources.indexOf(slot.source),
      update,
    )
    const to = destinationButton(ui, groups, slot, update)
    const morph = control(graph("morph", 80, 80), p + "power")
    watch([p + "power"], () => {
      const n = value(p + "power")
      trace(
        morph,
        range(41).map((j) => [
          0.1 + (0.8 * j) / 40,
          0.9 - 0.8 * (n ? Math.expm1((n * j) / 40) / Math.expm1(n) : j / 40),
        ]),
        themeColor("ModulationMatrix", "LineColor", "#b08bff"),
        1,
        0,
      )
    })
    const row = group(
      "matrix-row",
      toggle(p + "bypass", i + 1, "slot"),
      from,
      toggle(p + "bipolar", "↔", "switch"),
      stereoSwitch(toggle, p + "stereo"),
      morph,
      slider(p + "amount"),
      to,
    )
    row.dataset.slot = i
    row.classList.toggle("unused", !slot.source)
    row.firstChild.title = "Bypass route " + (i + 1)
    row.onpointerdown = () => {
      if (selected !== i && slot.source) choose(i)
    }
    body.append(row)
  }
  remap = group("unit remap")
  choose(selected)
  return [group("matrix-top", head, body), remap]
}
