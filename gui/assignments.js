import { themeColor } from "./theme.js"
import { effectColor } from "./rack.js"

// Modulation sources stay visible while the destination panel is off screen.
// Follow auxiliary routes (e.g. LFO -> modulation amount -> cutoff) as well.
function destinationColor(key, routes, seen = new Set()) {
  const link = /^modulation_(\d+)_/.exec(key)
  if (link && !seen.has(key)) {
    seen.add(key)
    const next = routes[Number(link[1]) - 1]?.destination
    if (next) return destinationColor(next, routes, seen)
  }
  if (/^filter_[12]_/.test(key)) return "var(--filter-color)"
  const part = { env: "Envelope", lfo: "Lfo", random: "RandomLfo", sample: "Sample" }[key.split("_")[0]]
  if (part) return themeColor(part, "RotaryColor", part === "Sample" ? "var(--osc-color)" : "var(--mint)")
  return effectColor(key) ?? "var(--osc-color)"
}

// The WebCLAP bridge delivers notes and parameter changes, but no raw CCs.
// Listen only after an explicit Learn action, for the lifetime of this editor.
function midiLearn({ change, button, warn }) {
  const mappings = new Map()
  let access, pending
  function listen() {
    if (!access) return
    const enabled = pending || mappings.size
    if (pending)
      pending.prompt.textContent = [...access.inputs.values()].some((port) => port.state === "connected")
        ? "Move a MIDI controller to assign it · Cancel"
        : "Connect a MIDI input and move a controller · Cancel"
    access.onstatechange = enabled ? listen : null
    for (const input of access.inputs.values())
      input.onmidimessage = enabled && input.state === "connected" ? receive : null
  }
  function cancel() {
    pending?.prompt.remove()
    pending = null
    listen()
  }
  function receive({ data, currentTarget }) {
    if (data.length !== 3 || (data[0] & 0xf0) !== 0xb0 || data[1] >= 120) return
    const cc = [currentTarget.id, data[0], data[1]].join("/")
    if (pending) {
      mappings.set(pending.key, { ...pending.binding, cc })
      cancel()
    }
    for (const [key, mapping] of mappings) if (mapping.cc === cc) change(key, (2 * data[2]) / 127 - 1)
  }
  async function arm(key, binding) {
    cancel()
    if (!navigator.requestMIDIAccess) return warn("Web MIDI is unavailable in this editor.")
    const prompt = button("Move a MIDI controller to assign it · Cancel", cancel, "learn-cc")
    document.body.append(prompt)
    const request = { key, binding, prompt }
    pending = request
    try {
      const midi = access ?? (await navigator.requestMIDIAccess({ sysex: false }))
      if (pending !== request) return
      access = midi
      listen()
    } catch {
      if (pending !== request) return
      cancel()
      warn("MIDI access blocked. Allow MIDI for the editor or use host automation.")
    }
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cancel()
  })
  return {
    arm,
    has: (key) => mappings.has(key),
    clear(key) {
      mappings.delete(key)
      listen()
    },
    sync(routes) {
      const valid = ({ index, source, destination }) =>
        routes[index]?.source === source && routes[index]?.destination === destination
      if (pending && !valid(pending.binding)) cancel()
      for (const [key, binding] of mappings) if (!valid(binding)) mappings.delete(key)
      listen()
    },
  }
}

export function createAssignments(ui) {
  const { button, el, control, watch, value, change, enter, message, showPopup, prettify } = ui
  const midi = midiLearn(ui)
  function marker(index, patch) {
    const { source, destination } = patch.routes[index]
    const p = "modulation_" + (index + 1) + "_",
      amount = p + "amount"
    const toggle = (name) => change(p + name, +!value(p + name))
    const depth = el("i", "depth")
    control(depth, amount, "dial", (v) => {
      // Positive values run clockwise from twelve o'clock, negative in reverse.
      depth.style.setProperty("--start", Math.min(0, v) * 360 + "deg")
      depth.style.setProperty("--arc", Math.abs(v) * 360 + "deg")
    })
    const color = destinationColor(destination, patch.routes)
    depth.style.setProperty("--route-color", color)
    depth.title = prettify(destination)
    depth.setAttribute("aria-label", prettify(source) + " to " + depth.title)
    depth.setAttribute("aria-haspopup", "menu")
    watch([p + "bypass"], () => depth.classList.toggle("bypassed", !!value(p + "bypass")))
    const begin = depth.onpointerdown
    depth.onpointerdown = (e) => {
      e.stopPropagation()
      if (e.button === 1) {
        e.preventDefault()
        toggle("bypass")
      } else begin(e)
    }
    depth.onclick = (e) => e.stopPropagation()
    const keyboard = depth.onkeydown
    depth.onkeydown = (e) => {
      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) depth.oncontextmenu(e)
      else keyboard(e)
    }
    depth.oncontextmenu = (e) => {
      e.preventDefault()
      e.stopPropagation()
      const menu = el("div", "assignment-menu")
      menu.setAttribute("role", "menu")
      menu.setAttribute("aria-label", depth.title)
      const items = []
      function item(label, action) {
        const b = button(label, () => {
          menu.remove()
          depth.focus({ preventScroll: true })
          action()
        })
        b.setAttribute("role", "menuitem")
        b.tabIndex = -1
        items.push(b)
        menu.append(b)
      }
      item("Remove", () => message({ route: index, source: "", destination: "", amount: 0 }))
      item(value(p + "bypass") ? "Unbypass" : "Bypass", () => toggle("bypass"))
      item(value(p + "bipolar") ? "Make Unipolar" : "Make Bipolar", () => toggle("bipolar"))
      item(value(p + "stereo") ? "Make Mono" : "Make Stereo", () => toggle("stereo"))
      menu.append(el("hr"))
      item("Learn MIDI Assignment", () => midi.arm(amount, { index, source, destination }))
      if (midi.has(amount)) item("Clear MIDI Assignment", () => midi.clear(amount))
      item("Enter Value", () => enter(depth, amount))
      menu.onkeydown = (ev) => {
        const delta = { ArrowUp: -1, ArrowDown: 1 }[ev.key]
        if (ev.key === "Home" || ev.key === "End") {
          items.at(ev.key === "Home" ? 0 : -1).focus()
          ev.preventDefault()
        } else if (delta) {
          const i = items.indexOf(document.activeElement)
          items[
            i < 0 ? (delta > 0 ? 0 : items.length - 1) : (i + delta + items.length) % items.length
          ].focus()
          ev.preventDefault()
        } else if (ev.key === "Escape" || ev.key === "Tab") {
          menu.remove()
          depth.focus({ preventScroll: true })
        }
        ev.stopPropagation()
      }
      showPopup(depth, menu, false, e)
      menu.tabIndex = -1
      menu.focus({ preventScroll: true })
    }
    return depth
  }
  return { marker, sync: midi.sync }
}
