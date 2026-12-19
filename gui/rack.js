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
    const [key, name, color] = effects[id],
      p = key + "_"
    const dial = (k, label) => knob(p + k, label)
    const mix = () => dial(["compressor", "distortion", "filter_fx"].includes(key) ? "mix" : "dry_wet", "Mix")
    const row = (...items) => group("inline", ...items)
    const menu = (label, k, names) => field(label, choice(p + k, names))
    const stack = (...items) => group("stack", ...items)
    const card = group("unit effect", rail(p + "on", name, refresh))
    card.style.setProperty("--accent", color)
    function plot(keys, draw, base = 1) {
      const c = graph()
      watch(
        keys.map((k) => p + k),
        () =>
          trace(
            c,
            range(201).map((i) => [i / 200, draw(i / 200, ...keys.map((k) => norm(p + k)))]),
            color,
            base,
            0.58,
          ),
      )
      if (keys.length >= 2) xy(c, p + keys[0], p + keys[1])
      return c
    }
    if (key === "chorus") {
      const bar = graph()
      watch(
        ["voices", "delay_1", "delay_2", "mod_depth"].map((k) => p + k),
        () => {
          const ctx = bar.getContext("2d")
          ctx.clearRect(0, 0, 600, 220)
          ctx.fillStyle = color
          ctx.globalAlpha = 0.45
          for (let i = 0; i < 2 ** value(p + "voices"); i++)
            ctx.fillRect(
              580 * norm(p + "delay_" + (1 + (i % 2))) + 42 * Math.sin(i) * value(p + "mod_depth"),
              55,
              13,
              110,
            )
        },
      )
      card.append(
        stack(
          row(number(p + "voices", "Voices"), rate(p)),
          row(dial("mod_depth", "Depth"), dial("delay_1", "Delay 1"), dial("delay_2", "Delay 2")),
        ),
        stack(
          bar,
          plot(["cutoff", "spread"], (x, a, b) => 0.24 + Math.max(0, Math.abs(x - a) - b * 0.55) * 3),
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
            watch([threshold, ratio], () => {
              half.style.setProperty("--edge", 100 * (1 - norm(threshold)) + "%")
              half.style.opacity = 0.4 + 0.6 * norm(ratio)
            })
            drag(half, (e) => {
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
            box.append(half)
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
              ui.setNorm(p + n + "_cutoff", (e.clientX - r.x) / r.width)
              ui.setNorm(p + n + "_gain", 1 - (e.clientY - r.y) / r.height)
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
      watch(
        names.flatMap((n) => ["cutoff", "gain", "resonance", "mode"].map((k) => p + n + "_" + k)),
        () => {
          const curves = names.map((n, i) => {
            const q = p + n + "_",
              a = norm(q + "cutoff"),
              b = norm(q + "gain"),
              res = norm(q + "resonance")
            dots[i].style.left = a * 100 + "%"
            dots[i].style.top = (1 - b) * 100 + "%"
            return (x) => {
              const d = (x - a) * (4 + 12 * res)
              return value(q + "mode")
                ? i === 1
                  ? 0.5 * Math.exp(-d * d)
                  : clamp(i === 0 ? -d : d)
                : (0.5 - b) * (i === 1 ? Math.exp(-d * d) : 1 / (1 + Math.exp(i === 0 ? d : -d)))
            }
          })
          trace(
            canvas,
            range(201).map((i) => [i / 200, 0.5 + curves.reduce((y, f) => y + f(i / 200), 0)]),
            color,
            1,
            0,
          )
        },
      )
      card.append(
        stack(
          stack(
            row(...names.map((n, i) => toggle(p + n + "_mode", ["╱─", "⌄", "─╲"][i], "switch"))),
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
      card.append(
        stack(filterModel(p), row(dial("drive", "Drive"), mix(), dial("keytrack", "Key Trk"))),
        response(p),
      )
    } else if (key === "delay") {
      card.append(
        stack(
          row(
            menu("Mode", "style", ["Mono", "Stereo", "Ping Pong", "Mid Ping Pong"]),
            rate(p),
            rate(p + "aux_"),
          ),
          row(dial("feedback", "Feedback"), mix()),
        ),
        stack(
          plot(
            ["feedback", "dry_wet"],
            (x, a, b) => 1 - b * a ** (x * 8) * Math.max(0, 1 - ((x * 9) % 1) * 18),
          ),
          row(dial("filter_cutoff", "Cutoff"), dial("filter_spread", "Spread")),
        ),
      )
    } else if (key === "reverb") {
      card.append(
        stack(
          row(dial("size", "Size"), dial("decay_time", "Time"), dial("delay", "Delay")),
          row(dial("chorus_frequency", "Rate"), dial("chorus_amount", "Depth"), mix()),
        ),
        stack(
          row(dial("pre_low_cutoff", "Low Cut"), dial("pre_high_cutoff", "High Cut")),
          row(
            dial("low_shelf_cutoff", "Low"),
            dial("low_shelf_gain", "Gain"),
            dial("high_shelf_cutoff", "High"),
            dial("high_shelf_gain", "Gain"),
          ),
        ),
      )
    } else {
      card.append(
        stack(
          row(rate(p), dial("feedback", "Feedback"), mix()),
          row(
            dial("center", "Center"),
            dial("mod_depth", "Depth"),
            dial("phase_offset", "Stereo"),
            ...(key === "phaser" ? [dial("blend", "Blend")] : []),
          ),
        ),
        plot(
          ["center", "feedback", "mod_depth"],
          (t, a, b, d) => 0.48 + 0.35 * b * Math.sin((t - a) * (12 + 35 * d)),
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
    item.style.setProperty("--accent", color)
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
    targets = ["", ...patch.targets]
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
    remap.replaceChildren(...curve("remap", i, slots[i].line_mapping))
    remap.classList.toggle("blank", !slots[i].source)
  }
  for (const slot of [...active, ...(empty ? [empty] : [])]) {
    const i = slot.index,
      p = "modulation_" + (i + 1) + "_"
    function update() {
      const source = sources[+from.value],
        destination = to.value === "inactive" ? slot.destination : targets[+to.value]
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
    const to = select(
      "Destination " + (i + 1),
      targets.map((k) => params[k]?.name?.replace("Oscillator ", "Osc ") || "–"),
      targets.indexOf(slot.destination),
      update,
    )
    if (patch.inactiveRoutes.includes(i)) {
      const inactive = new Option("Inactive · " + prettify(slot.destination), "inactive", true, true)
      inactive.disabled = true
      to.add(inactive)
      to.value = "inactive"
      to.title = "Unavailable in this engine · " + slot.destination
      to.classList.add("inactive-route")
    }
    const morph = control(graph("morph", 80, 80), p + "power")
    watch([p + "power"], () => {
      const n = value(p + "power")
      trace(
        morph,
        range(41).map((j) => [
          0.1 + (0.8 * j) / 40,
          0.9 - 0.8 * (n ? Math.expm1((n * j) / 40) / Math.expm1(n) : j / 40),
        ]),
        "#b08bff",
        1,
        0,
      )
    })
    const row = group(
      "matrix-row",
      toggle(p + "bypass", i + 1, "slot"),
      from,
      toggle(p + "bipolar", "↔", "switch"),
      toggle(p + "stereo", "Ω", "switch"),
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
