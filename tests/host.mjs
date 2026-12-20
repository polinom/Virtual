// Exercise the unmodified openDAW bridge in Node or Chromium.
import { WclapBridges } from "../build/bridge.mjs"

export async function load(files, sampleRate = 48000, state, onGui = () => {}) {
  const memory = new WebAssembly.Memory({ initial: 100 })
  const bytes = new Uint8Array(memory.buffer)
  bytes.set(Array.from({ length: 16 }, (_, i) => i + 1))
  const host = { loads: [], statuses: [], changes: [], messages: [], sampleRate }
  const bridges = new WclapBridges(memory, sampleRate, {
    loadBundle: async () => ({ files }),
    sendGui(uuid, data) {
      if (new Uint8Array(data)[0] === 123) host.messages.push(JSON.parse(new TextDecoder().decode(data)))
      onGui(data)
    },
    sendState(uuid, data) {
      host.state = new Uint8Array(data)
    },
    sendParams(uuid, list) {
      host.params = list
    },
    sendParam(uuid, id, value, gesture) {
      host.changes.push({ id, value, gesture })
    },
    sendStatus(uuid, status) {
      host.uuid = uuid
      host.statuses.push(status)
    },
    requestSave(uuid) {
      host.saveRequested = true
    },
    track(promise) {
      host.loads.push(promise)
    },
    sendHovered() {},
    requestGuiResize() {},
  })
  const api = bridges.imports()
  const handle = api.host_wclap_create(0)
  const url = "virtual",
    id = "com.polinom.virtual"
  const put = (text, start) => bytes.set(new TextEncoder().encode(text), start)
  put(url, 32)
  put(id, 256)
  host.plugins = await bridges.describe(url)
  api.host_wclap_load(handle, 32, url.length, 256, id.length)
  if (state) {
    put(state, 16384)
    api.host_wclap_state(handle, 16384, state.length)
  }
  await Promise.all(host.loads)
  if (host.statuses.at(-1)?.state !== "ready") throw Error(JSON.stringify(host.statuses))
  let time = 0
  return Object.assign(host, {
    open: () => bridges.openGui(host.uuid),
    resize: (w, h) => bridges.resizeGui(host.uuid, w, h),
    close: () => bridges.closeGui(host.uuid),
    receive: (data) => bridges.receive(host.uuid, data),
    send: (obj) => bridges.receive(host.uuid, new TextEncoder().encode(JSON.stringify(obj)).buffer),
    save: () => bridges.saveState(host.uuid),
    note: (key, velocity = 0) => api.host_wclap_note(handle, +(velocity > 0), key, velocity),
    set: (id, value, mod = NaN) => api.host_wclap_param(handle, id | 0, 2, value, mod),
    reset: () => api.host_wclap_reset(handle),
    release: () => api.host_wclap_release(handle),
    left: new Float32Array(memory.buffer, 5120, 128),
    right: new Float32Array(memory.buffer, 5632, 128),
    process(frames = 128) {
      if (!api.host_wclap_process(handle, 4096, 4608, 5120, 5632, frames, 120, (time * 1920) / sampleRate, 4))
        throw Error(JSON.stringify(host.statuses))
      time += frames
    },
    render(n) {
      const audio = new Float32Array(n)
      for (let i = 0; i < n; i += 128) {
        const frames = Math.min(128, n - i)
        this.process(frames)
        audio.set(this.left.subarray(0, frames), i)
        if (!this.right.subarray(0, frames).every(Number.isFinite)) throw Error("Invalid right output")
      }
      if (!audio.every(Number.isFinite)) throw Error("Invalid left output")
      return audio
    },
  })
}
