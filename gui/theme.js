// Vital themes are data. Only known color slots and bounded measurements reach CSS.
const sections = {
  Global: "", Header: "header", Keyboard: "#keys", Macro: "aside",
  Oscillator: ".oscillator:not(.sampler)", Sample: ".sampler", Filter: ".filter-unit",
  Advanced: "article.advanced", ModulationMatrix: "article.matrix",
  Envelope: "#mod > .modulation:first-child", Lfo: "#mod > .modulation:nth-child(2)",
  RandomLfo: "#mod .split .modulation", AllEffects: "article.effects",
  PresetBrowser: "#bank", PopupBrowser: ".table-picker", WavetableEditor: ".wave-editor",
}
const effects = {
  chorus: "Chorus", compressor: "Compressor", delay: "Delay", distortion: "Distortion",
  eq: "Equalizer", filter_fx: "EffectsFilter", flanger: "Flanger", phaser: "Phaser", reverb: "Reverb",
}
for (const [id, name] of Object.entries(effects)) sections[name] = '[data-theme-effect="' + id + '"]'
const slots = `Background PanelBody PanelHeading PanelBorder TextColor HeadingTextColor LabelBackground
  TextComponentBackground WidgetBackgroundColor IconSelected IconUnselected PowerButtonOn PowerButtonOff
  RotaryBodyColor RotaryColor RotaryDefaultColor RotaryThumbColor RotaryEdgeColor
  LinearSliderBackgroundColor LinearSliderFillColor LinearSliderThumbColor LineColor LineFillColor
  LineDisabledColor GridColor SlopeSlider TabSelectorPrimary TabSelectorSecondary TextButtonBackgroundOff
  TextButtonTextOn TextButtonTextOff ToggleButtonOn ToggleButtonOff ModulationMeterLeft ModulationMeterRight
  UnisonBars ModulationButtonColor ModulationTabSelected ModulationAmount AdvancedBarColor BarColor
  WhiteKeyColor BlackKeyColor WhiteNoteOnColor BlackNoteOnColor WheelMarker HeaderPresetBackground
  PresetSelectorText PeakMeter PeakMeterBackground LogoColor1 LogoColor2 MatrixBackground MatrixTitleBackground
  MatrixSelectedRow MatrixDivider PresetBrowserBackground PresetBrowserTitleBackground PresetBrowserHighlight
  PresetBrowserSelect FavoriteSelected FavoriteUnselected PopupMenuBackground PopupMenuBorder PopupMenuText
  PopupMenuSelection PopupMenuSelectionText PopupBrowserBackground PopupBrowserBorder PopupBrowserSearchBackground
  TextEditorBackground TextEditorText UiActionButtonBackground UiActionButtonText Wavetable3dColor
  WavetableOrganizerKeyframeSelected WavetablePlayheadColor ChorusBarColor`.split(/\s+/)
const metrics = {
  BodyRounding: 12, LabelRounding: 16, WidgetRoundedCorner: 16, TextButtonRounding: 16,
  TextEditorRounding: 12, PanelBorderThickness: 3, RotaryThickness: 5, LineWidth: 6,
}
function rgba(c) {
  const hdr = c?.h ?? 1
  if (!Number.isFinite(hdr) || hdr < 0 || ![c?.r, c?.g, c?.b, c?.a].every(Number.isFinite))
    throw Error("Invalid palette color")
  // Limit all three components by the same factor so bright HDR accents keep their hue.
  const gain = Math.min(hdr, 1 / Math.max(c.r, c.g, c.b, 1e-6))
  return "#" + [c.r * gain, c.g * gain, c.b * gain, c.a].map(n =>
    Math.round(255 * Math.max(0, Math.min(1, n))).toString(16).padStart(2, "0")).join("")
}
function parse(p) {
  const map = p?.color_map
  if (!Array.isArray(p?.colors) || p.colors.length > 4096 || !map?.Global)
    throw Error("Missing Vital palette")
  const colors = p.colors.map(entry => {
    const base = rgba(entry?.[0])
    const axis = entry.style === 1 ? "x" : entry.style === 2 ? "y" : null
    return { base, axis, end: axis ? rgba(entry[axis === "x" ? 1 : 2] ?? entry[1] ?? entry[0]) : base }
  })
  const palette = {}, values = {}
  let css = ""
  for (const [part, selector] of Object.entries(sections)) {
    const parent = Object.values(effects).includes(part) ? "AllEffects" : "Global"
    const brushes = palette[part] = { ...palette[parent] }
    const sizes = values[part] = { ...values[parent] }
    const declarations = []
    for (const key of slots) {
      const i = map[part]?.[key]
      if (i == null || i === -1) continue
      if (!Number.isInteger(i) || !colors[i]) throw Error("Invalid palette reference")
      brushes[key] = colors[i]
      declarations.push("--" + key + ":" + colors[i].base)
    }
    for (const [key, max] of Object.entries(metrics)) {
      const value = p.value_map?.[part]?.[key]
      if (!Number.isFinite(value) || value < 0) continue
      sizes[key] = Math.min(max, value)
      declarations.push("--" + key + ":" + sizes[key] + "px")
    }
    css += "body.studio.themed " + selector + "{" + declarations.join(";") + "}\n"
  }
  if (!palette.Global.Background || !palette.Global.PanelBody || !palette.Global.LineColor)
    throw Error("Incomplete Vital palette")
  const accent = section => palette[section].RotaryColor?.base ?? palette[section].LineColor.base
  css += "body.studio.themed {--osc-color:" + accent("Oscillator") + ";--filter-color:" + accent("Filter") + "}"
  return { palette, values, css }
}

let current
export const themeColor = (section, key, fallback) => current?.palette[section]?.[key]?.base ?? fallback
export const themeSize = (section, key, fallback) => current?.values[section]?.[key] ?? fallback
export function themePaint(ctx, section, key, fallback) {
  const brush = current?.palette[section]?.[key]
  if (!brush?.axis || brush.base === brush.end) return brush?.base ?? fallback
  const gradient = ctx.createLinearGradient(0, 0, brush.axis === "x" ? ctx.canvas.width : 0,
    brush.axis === "y" ? ctx.canvas.height : 0)
  gradient.addColorStop(0, brush.base)
  gradient.addColorStop(1, brush.end)
  return gradient
}
export const effectSection = key => effects[key]

const prefix = "com.polinom.virtual.theme."
const activeKey = "com.polinom.virtual.activeTheme"
export function createThemes({ select, render, warn }) {
  const style = document.createElement("style")
  document.head.append(style)
  const input = document.createElement("input")
  input.type = "file"
  input.accept = ".vitaltheme"
  input.hidden = true
  document.body.append(input)
  const saved = new Map()
  let active = "Default"
  function apply(name) {
    active = name
    current = saved.get(name)
    style.textContent = current?.css ?? ""
    document.body.classList.toggle("midnight", name === "Midnight")
    document.body.classList.toggle("themed", !!current)
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue
      try {
        saved.set(key.slice(prefix.length), parse(JSON.parse(localStorage.getItem(key))))
      } catch { /* Ignore individual corrupt entries. */ }
    }
    const name = localStorage.getItem(activeKey)
    if (name === "Midnight" || saved.has(name)) apply(name)
  } catch { /* Storage may be unavailable in an embedded editor. */ }

  function activate(name, palette, remove) {
    if (remove) saved.delete(remove)
    apply(name)
    render()
    try {
      if (remove) localStorage.removeItem(prefix + remove)
      if (palette) localStorage.setItem(prefix + name, JSON.stringify(palette))
      localStorage.setItem(activeKey, name)
    } catch {
      warn("Theme changed for this session only. Browser storage is unavailable or full.")
    }
  }
  input.onchange = async () => {
    const file = input.files[0]
    input.value = ""
    if (!file) return
    let palette, theme
    try {
      if (file.size > 2 * 1024 * 1024) throw Error("File exceeds 2 MiB")
      palette = JSON.parse((await file.text()).replace(/^\uFEFF/, ""))?.palette
      theme = parse(palette)
    } catch (err) {
      return warn("Theme unchanged. " + (err instanceof SyntaxError ? "Invalid .vitaltheme JSON" : err.message))
    }
    let name = file.name.replace(/\.vitaltheme$/i, "").trim() || "Imported"
    if (["Default", "Midnight"].includes(name)) name += " (imported)"
    saved.set(name, theme)
    activate(name, palette)
  }
  return () => {
    const names = ["Default", "Midnight", ...Array.from(saved.keys()).sort()]
    const options = [...names, "Load theme…"]
    if (current) options.push("Remove current theme")
    const picker = select("Theme", options, names.indexOf(active), i => {
      picker.value = String(names.indexOf(active))
      if (i === names.length) input.click()
      else if (i > names.length) activate("Default", null, active)
      else activate(names[i])
    })
    picker.title = active
    return picker
  }
}
