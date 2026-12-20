// Original periodic functions. Generate only the requested bank entry and store
// it in the same Wave Source format used by imported presets.
const tau = 2 * Math.PI
const sin = (t) => Math.sin(t * tau)
const tri = (t) => 1 - 4 * Math.abs((t % 1) - 0.5)
const families = {
  "Basic shapes": ["Sine", "Saw", "Triangle", "Square", "Pulse Width", "Rounded Saw"],
  Harmonics: ["Reed Bloom", "Bowed Glass", "Even Choir", "Tine Stack", "Sub Crown", "Open Fifth"],
  "Phase modulation": ["Prism Fold", "Chrome Ripple", "Sidebands", "Bell Cluster", "Soft Sync", "Bent Wire"],
  "Moving formants": ["Vowel Arc", "Hollow Mouth", "Wooden Pipe", "Cathedral", "Nasal Sweep", "Air Column"],
  "Resonant strings": ["Wire Choir", "Silver Reed", "Mute String", "Long Bow", "Silk Bell", "Bronze Harp"],
  "Sync sweeps": ["Pulse Train", "Open Coil", "Cross Tide", "Plasma", "Orbit Sync", "Hard Edge"],
  Digital: ["Bit Steps", "Binary Stars", "Wave Crush", "Torn Ribbon", "Inverted Teeth", "Split Current"],
}
function sampleAt(f, i, t, m) {
  const a = sin(t)
  if (f === 0)
    return [
      a,
      2 * t - 1,
      tri(t),
      t < 0.5 ? 1 : -1,
      t < 0.05 + 0.9 * m ? 1 : -1,
      Math.tanh((2 * t - 1) * (1 + 8 * m)),
    ][i]
  if (f === 1)
    return a + 0.6 * sin((i + 2) * t + m * 0.3) + m * 0.43 * sin((i * 2 + 5) * t) + 0.3 * (1 - m) * sin(3 * t)
  if (f === 2) return sin(t + (m + 0.04) * (0.18 + 0.13 * i) * sin((2 + i) * t) + 0.08 * sin(t * 7))
  if (f === 3) {
    let y = a * 0.35
    for (let h = 1; h < 28; h++)
      y += (sin(t * h) * Math.exp(-(((h - 2 - i - m * (5 + i)) / 1.8) ** 2))) / Math.sqrt(h)
    return y
  }
  if (f === 4) {
    let sum = a
    for (let h = 2; h < 35; h++) {
      const center = 2 + i + m * (20 - i)
      sum += 0.45 * Math.exp(-Math.abs(h - center) * 0.63) * sin(h * t + i * h * 0.18)
    }
    return sum
  }
  if (f === 5) return sin(t * (1 + (i + 2) * m)) * (0.5 - 0.5 * Math.cos(t * tau)) + 0.23 * a
  return [
    Math.round(a * (2 + m * 18)) / (2 + m * 18),
    a * Math.sign(sin(3 * t + m)),
    sin(Math.floor(t * (8 + Math.round(32 * m))) / (8 + Math.round(32 * m))),
    tri((3 * t + m * a + 1) % 1) * a,
    tri(t) * sin(t * 7 + 0.72 * m),
    sin(t + Math.max(0, a) * m),
  ][i]
}
function encode(data) {
  const a = new Uint8Array(data.buffer)
  let binary = ""
  for (let i = 0; i < a.length; i += 16384) binary += String.fromCharCode(...a.subarray(i, i + 16384))
  return btoa(binary)
}
export function makeTable(name, frames) {
  const keyframes = frames.map((samples, i) => ({
    position: Math.round((256 * i) / Math.max(1, frames.length - 1)),
    wave_data: encode(samples),
  }))
  return {
    name,
    author: "Virtual",
    version: "1.0.7",
    full_normalize: true,
    remove_all_dc: true,
    groups: [{ components: [{ type: "Wave Source", interpolation: 1, interpolation_style: 1, keyframes }] }],
  }
}
export const tables = Object.entries(families).flatMap(([folder, names], f) =>
  names.map((name, i) => ({
    name,
    folder,
    make() {
      const n = f === 0 && i < 4 ? 1 : 9
      return makeTable(
        name,
        Array.from({ length: n }, (_, j) =>
          Float32Array.from({ length: 2048 }, (_, k) => sampleAt(f, i, k / 2048, j / 8)),
        ),
      )
    },
  })),
)
export const samples = [
  "White Noise",
  "Rose Dust",
  "Shaker",
  "Wood Tap",
  "Low Drum",
  "Metal Tick",
  "Ocean Air",
  "Blue Noise",
  "Reed",
  "Amber Bell",
  "Steel String",
  "Organ",
  "Felt Key",
  "Glass Key",
  "Kick",
  "Snare",
  "Clap",
  "Closed Hat",
].map((name, i) => ({
  name,
  folder: i < 2 || i === 6 || i === 7 ? "Noise" : i >= 8 && i < 14 ? "Instruments" : "Percussion",
  make() {
    let state = 1201,
      low = 0
    const pcm = Int16Array.from({ length: 22050 }, (_, j) => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      const t = j / 44100,
        rand = state / 2147483648 - 1
      low = 0.91 * low + 0.09 * rand
      return (
        28000 *
        [
          rand,
          low,
          rand * Math.exp(-34 * t),
          sin(450 * t) * Math.exp(-58 * t),
          sin(45 * t + 2 * (1 - Math.exp(-45 * t))) * Math.exp(-10 * t),
          sin(t * 1750) * sin(t * 2470) * Math.exp(-27 * t),
          low * (0.55 + 0.4 * sin(2 * t)),
          (rand - low) * 0.75,
          Math.tanh(1.6 * sin(261.6256 * t) + 0.38 * sin(3 * 261.6256 * t)) *
            Math.min(1, 40 * t) *
            Math.exp(-6 * t),
          sin(261.63 * t + 0.45 * sin(700 * t)) * Math.exp(-8 * t),
          (0.64 * sin(261.63 * t) + 0.32 * sin(523.6 * t) + 0.19 * sin(785.8 * t)) * Math.exp(-8 * t),
          (0.52 * sin(261.63 * t) + 0.25 * sin(523.26 * t) + 0.17 * sin(784.89 * t)) *
            Math.min(1, 70 * t) *
            Math.exp(-5 * t),
          (0.68 * sin(261.63 * t) + 0.22 * sin(524 * t) + 0.1 * low) * Math.exp(-11 * t),
          sin(523.25 * t + 0.67 * sin(2435 * t) * Math.exp(-18 * t)) * Math.exp(-13 * t),
          Math.tanh(2 * sin(52 * t + 3 * (1 - Math.exp(-28 * t)))) * Math.exp(-13 * t),
          0.44 * sin(183 * t) * Math.exp(-34 * t) + 0.56 * rand * Math.exp(-19 * t),
          rand * Math.exp(-23 * t) * (0.6 + 0.4 * sin(78 * t)),
          (rand - low) * 0.86 * Math.exp(-63 * t),
        ][i]
      )
    })
    return { name, length: pcm.length, sample_rate: 44100, samples: encode(pcm) }
  },
}))

// Import local assets lazily. The file handles stay in this editor session.
// Older Vital banks used numbered components, bipolar lines and float PCM.
function convertPCM(encoded, toFloat) {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  if (toFloat) return encode(Float32Array.from(new Int16Array(bytes.buffer), (x) => x / 32768))
  return encode(
    Int16Array.from(new Float32Array(bytes.buffer), (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767)),
  )
}
export function importTable(data, name) {
  const [major, minor, patch] = (data.version || "0.0.0").split(".").map(Number)
  const version = 1000000 * major + 1000 * minor + patch
  data.name = name
  if (version >= 7007) return data
  const types = [
    "Wave Source",
    "Line Source",
    "Audio File Source",
    "Phase Shift",
    "Wave Window",
    "Frequency Filter",
    "Slew Limiter",
    "Wave Folder",
    "Wave Warp",
  ]
  for (const group of data.groups)
    for (const part of group.components) {
      if (version < 3003) part.type = types[part.type]
      if (part.type === "Audio File Source" && version < 3007)
        part.audio_file = convertPCM(part.audio_file, false)
      if (part.type === "Line Source") part.num_points += 2
      for (const f of part.keyframes) {
        if (part.type === "Line Source") {
          const points = f.points.map((x, i) => (i % 2 ? 0.5 + 0.5 * x : x))
          const [x, y] = points,
            last = points.at(-1),
            width = x + 1 - points.at(-2)
          const seam = last + (y - last) * (width < 0.001 ? 0.5 : (1 - points.at(-2)) / width)
          f.line = {
            name: "",
            num_points: part.num_points,
            smooth: false,
            points: [0, seam, ...points, 1, seam],
            powers: [0, ...f.powers, 0],
          }
          delete f.points
          delete f.powers
        }
        if (f.wave_data && version >= 3007 && version < 3009) f.wave_data = convertPCM(f.wave_data, true)
      }
    }
  if (version < 3008) data.remove_all_dc = false
  if (version < 4007) data.full_normalize = false
  data.version = "1.0.7"
  return data
}

// Preserve the WAV sample rate, channel count and duration without resampling.
export function importWav(buffer, name) {
  const v = new DataView(buffer),
    u16 = (i) => v.getUint16(i, true),
    u32 = (i) => v.getUint32(i, true)
  const tag = (i) => String.fromCharCode(...new Uint8Array(buffer, i, 4))
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw Error("Expected a WAV file")
  let fmt, start, size
  for (let i = 12; i + 8 <= v.byteLength;) {
    const n = u32(i + 4)
    if (i + 8 + n > v.byteLength) throw Error("Incomplete WAV chunk")
    if (tag(i) === "fmt " && n >= 16) fmt = i + 8
    if (tag(i) === "data") {
      start = i + 8
      size = n
    }
    i += 8 + n + (n % 2)
  }
  if (!start || !fmt) throw Error("Missing WAV audio")
  const type = u16(fmt),
    count = u16(fmt + 2),
    sample_rate = u32(fmt + 4),
    bytes = u16(fmt + 14) / 8
  if (
    ![1, 2].includes(count) ||
    !((type === 1 && [1, 2, 3, 4].includes(bytes)) || (type === 3 && bytes === 4))
  )
    throw Error("Use mono or stereo PCM or float32 WAV")
  const length = size / bytes / count
  if (!Number.isInteger(length) || length < 16 || length * count > 1572864)
    throw Error("WAV length outside preset limits")
  function channel(c) {
    const pcm = new Int16Array(length)
    for (let i = 0, j = start + c * bytes; i < length; i++, j += count * bytes) {
      const x =
        type === 3
          ? Math.round(v.getFloat32(j, true) * 32768)
          : bytes === 1
            ? (v.getUint8(j) - 128) * 256
            : v.getInt16(j + bytes - 2, true)
      pcm[i] = Math.max(-32768, Math.min(32767, x))
    }
    return encode(pcm)
  }
  const data = { name, length, sample_rate, samples: channel(0) }
  if (count === 2) data.samples_stereo = channel(1)
  return data
}
