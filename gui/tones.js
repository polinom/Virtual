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

// Generate PCM only on selection or export. A seeded source makes an entry
// repeatable without shipping recordings or retaining a decoded sample bank.
const rate = 32000
function noise(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
}
function lowPass(hz) {
  const k = 1 - Math.exp(-tau * hz / rate)
  let y = 0
  return x => (y += k * (x - y))
}
// Constant-peak bandpass for wind, droplets and vocal formants.
function band(hz, width) {
  const r = Math.exp(-Math.PI * width / rate)
  const a = 2 * r * Math.cos(tau * hz / rate)
  const b = r * r
  let y1 = 0, y2 = 0, x1 = 0, x2 = 0
  return x => {
    const y = (1 - b) * 0.5 * (x - x2) + a * y1 - b * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y
  }
}
function pink() {
  // Weight octave-spaced low passes to give each octave equal energy.
  const octaves = Array.from({ length: 11 }, (_, i) => {
    const filter = lowPass(16 * 2 ** i)
    const gain = 2 ** (-i / 2)
    return x => gain * filter(x)
  })
  return x => {
    let sum = 0
    for (const filter of octaves) sum += filter(x)
    return sum
  }
}
function wind(whistle) {
  const rumble = lowPass(105), air = band(580, 410), pipe = band(920, 34)
  return (t, x) => {
    const gust = 0.54 + 0.31 * sin(t / 4) + 0.14 * sin(0.75 * t + 0.4) + 0.06 * sin(2.5 * t)
    return gust * (rumble(x) + 0.32 * air(x) + (whistle ? 3 * gust * pipe(x) : 0))
  }
}
function rain(drops, bright) {
  const mist = band(bright ? 5300 : 2400, 3400), wash = lowPass(750)
  const splash = band(1200, 470)
  let phase = 0, pitch = 0, level = 0
  return (t, x, rand) => {
    if (rand() < 2 * drops / rate - 1) {
      pitch = (bright ? 3200 : 1550) * (1 + 0.55 * rand()) / rate
      level = 0.3 + 0.25 * rand()
      phase = 0
    }
    phase += pitch
    pitch = Math.min(0.42, pitch * 1.0008)
    level *= 0.995
    return (drops > 100 ? 0.42 : 0.13) * (mist(x) + wash(x)) +
      level * (sin(phase) + 3 * splash(x))
  }
}
function engine(idle, rev, diesel = false) {
  const exhaust = lowPass(330), body = band(diesel ? 105 : 160, 80)
  let phase = 0
  return (t, x) => {
    // Four-stroke, four-cylinder firing pulses and a shared crank harmonic.
    const throttle = (0.5 - 0.5 * Math.cos(tau * t / 4)) ** 2
    const rpm = idle + rev * throttle + 13 * sin(1.75 * t) + 6 * sin(3 * t)
    phase += rpm / (30 * rate)
    const pulse = Math.max(0, sin(phase)) ** (diesel ? 18 : 6)
    const motor = pulse * (1 + 0.26 * sin(phase / 4) + (diesel ? 0.65 : 0.2) * x)
    return (0.6 + rpm / 5000) * (0.3 * sin(phase) + sin(phase * 2) * 0.16 +
      body(motor) + exhaust(motor + 0.45 * x) + 0.05 * sin(phase * 5))
  }
}
function voices(mode, rand) {
  const whisper = mode === "whisper", crowd = mode === "crowd"
  const singers = Array.from({ length: crowd ? 7 : whisper ? 1 : 4 }, (_, i) => {
    const freq = crowd ? 172 + 65 * rand() : 261.6256 * (1 + 0.009 * rand())
    const shape = mode === "oo" ? [345, 850, 2350] : [780, 1190, 2750]
    const scale = 1 + rand() * (crowd ? 0.24 : 0.06)
    const [a, b, c] = shape.map((hz, j) => band(hz * scale, [105, 135, 230][j]))
    const offset = rand(), speed = 4.8 + 0.6 * rand()
    let phase = offset
    return (t, x) => {
      const syllable = 0.5 + 0.5 * sin(t * (2 + 0.33 * i) + offset)
      phase += freq / rate * (1 + 0.005 * sin(speed * t + offset) + (crowd ? 0.16 * syllable : 0))
      const source = whisper ? x : (phase - Math.floor(phase) - 0.5) + 0.055 * x
      const gain = whisper || crowd ? syllable ** 2 : 0.8 + 0.2 * sin(t * 0.5 + offset)
      return gain * (a(source) + 0.68 * b(source) + (whisper ? 1 : 0.32) * c(source))
    }
  })
  return (t, x) => {
    let sum = 0
    for (const singer of singers) sum += singer(t, x)
    return sum
  }
}
function texture(folder, name, create, stereo = true) {
  return { folder, name, make() {
    const length = rate * 4, fade = rate / 8
    function channel(seed) {
      const rand = noise(seed)
      const next = create(rand)
      const audio = new Float32Array(length + fade)
      let mean = 0
      for (let i = 0; i < audio.length; i++) {
        const x = next((i - fade) / rate, rand(), rand)
        audio[i] = x
        mean += x
      }
      mean /= audio.length
      // Blend into the pre-roll so that the wrap continues at the next sample.
      const loop = audio.subarray(fade)
      for (let i = 0; i < fade; i++) {
        const angle = i * Math.PI / (2 * fade)
        const j = length - fade + i
        loop[j] = mean + (loop[j] - mean) * Math.cos(angle) + (audio[i] - mean) * Math.sin(angle)
      }
      for (let i = 0; i < length; i++) loop[i] -= mean
      return loop
    }
    const seed = [...name].reduce((s, c) => Math.imul(s, 31) + c.charCodeAt(0), 123)
    const left = channel(seed), right = stereo ? channel(seed ^ 0x523ab9) : null
    let peak = 0, power = 0
    for (const buffer of right ? [left, right] : [left]) {
      for (const v of buffer) {
        peak = Math.max(peak, Math.abs(v))
        power += v * v
      }
    }
    const gain = 32767 * Math.min(0.85 / peak, 0.16 / Math.sqrt(power / (length * (stereo ? 2 : 1))))
    const pcm = buffer => encode(Int16Array.from(buffer, v => Math.round(v * gain)))
    const data = { name, length, sample_rate: rate, samples: pcm(left) }
    if (right) data.samples_stereo = pcm(right)
    return data
  } }
}

samples.push(
  texture("Noise", "Pink Noise", () => {
    const color = pink()
    return (_, x) => color(x)
  }, false),
  texture("Noise", "Brown Noise", () => {
    const brown = lowPass(15)
    return (_, x) => brown(x)
  }, false),
  texture("Noise", "Violet Noise", () => {
    let last = 0
    return (_, x) => {
      const diff = x - last
      last = x
      return diff
    }
  }, false),
  texture("Weather", "Wind Gusts", () => wind(false)),
  texture("Weather", "Whistling Wind", () => wind(true)),
  texture("Weather", "Light Rain", () => rain(28, true)),
  texture("Weather", "Heavy Rain", () => rain(175, false)),
  texture("Weather", "Rain on Glass", () => rain(68, true)),
  texture("Weather", "Distant Thunder", () => {
    const bass = lowPass(95), boom = band(49, 28)
    return (t, x) => (0.12 + Math.exp(-Math.abs(t - 1) * (t < 1 ? 14 : 1.6))) *
      (bass(x) + 2 * boom(x)) * (1 + 0.25 * sin(t * 6))
  }),
  texture("Air", "Blowing Air", () => {
    const breath = band(1150, 950), hiss = band(4400, 2200)
    return (t, x) => (0.6 + 0.36 * sin(t / 4)) * (breath(x) + 0.27 * hiss(x))
  }),
  texture("Air", "Bottle Blow", () => {
    const tone = band(261.63, 12), breath = band(700, 620)
    return (t, x) => (tone(x) + 0.06 * breath(x)) * (0.56 + 0.42 * sin(t / 2))
  }, false),
  texture("Engines", "Car Engine Idle", () => engine(850, 60), false),
  texture("Engines", "Car Engine Rev", () => engine(920, 3800), false),
  texture("Engines", "Diesel Rumble", () => engine(670, 90, true), false),
  texture("Voices", "Choir Ah", rand => voices("ah", rand)),
  texture("Voices", "Choir Ooh", rand => voices("oo", rand)),
  texture("Voices", "Whisper", rand => voices("whisper", rand)),
  texture("Voices", "Crowd Murmur", rand => voices("crowd", rand)),
)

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
