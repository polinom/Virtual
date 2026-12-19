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
export const samples = ["White Noise", "Rose Dust", "Shaker", "Wood Tap", "Low Drum", "Metal Tick"].map(
  (name, i) => ({
    name,
    folder: i < 2 ? "Noise" : "Percussion",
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
          ][i]
        )
      })
      return { name, length: pcm.length, sample_rate: 44100, samples: encode(pcm) }
    },
  }),
)
