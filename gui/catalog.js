// One immutable pack per bank. Each member is an independent gzip stream,
// so a preset can also be requested by byte range without fetching its peers.
const base = "https://d2nc3t8oyw41ej.cloudfront.net/catalog/public/"
const mib = 1024 * 1024
const size = (n) => (n < mib ? Math.ceil(n / 1024) + " KB" : (n / mib).toFixed(1) + " MB")
const invalid = () => {
  throw Error("Invalid catalog data.")
}
function parse(doc) {
  if (doc.version !== 1 || !Array.isArray(doc.banks)) invalid()
  const banks = new Map(),
    seen = new Set()
  for (const bank of doc.banks) {
    const folder = "cloud/" + bank.name
    if (typeof bank.name !== "string" || banks.has(folder) || !/^[a-f0-9]{64}\.pack$/.test(bank.path))
      invalid()
    let pos = 0
    const items = bank.presets.map((p) => {
      if (
        ![p.name, p.title, p.author, p.style].every((v) => typeof v === "string") ||
        !Number.isFinite(new Date(p.date).getTime()) ||
        !/^[a-f0-9]{64}$/.test(p.hash) ||
        seen.has(p.hash) ||
        p.offset !== pos ||
        !Number.isInteger(p.size) ||
        p.size < 1 ||
        !Number.isInteger(p.bytes) ||
        p.bytes < 1 ||
        p.bytes > 16 * mib ||
        p.size > 17 * mib
      )
        invalid()
      seen.add(p.hash)
      pos += p.size
      return { ...p, id: "cloud/" + p.hash, folder, folderName: bank.name, pack: bank.path }
    })
    if (!items.length || pos > 512 * mib || seen.size > 20000) invalid()
    banks.set(folder, items)
  }
  return banks
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("com.polinom.virtual.catalog", 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore("index")
      req.result.createObjectStore("files")
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => resolve(req.result)
  })
}
async function store(name, write, work) {
  const db = await openDB()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(name, write ? "readwrite" : "readonly")
      tx.onabort = () => reject(tx.error || Error("Storage unavailable"))
      const result = work(tx.objectStore(name))
      tx.oncomplete = () => resolve(result?.result)
    })
  } finally {
    db.close()
  }
}

async function decode(item, bytes) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader()
  const data = new Uint8Array(item.bytes)
  let offset = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (offset + value.length > item.bytes) {
      await reader.cancel()
      invalid()
    }
    data.set(value, offset)
    offset += value.length
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data))
  if (
    offset !== item.bytes ||
    Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("") !== item.hash
  )
    throw Error("Preset verification failed. Please retry.")
  return new File([data], item.name + ".vital", { lastModified: item.date })
}

export function createCatalog(changed, warn) {
  let banks = new Map(),
    installed = new Set(),
    loading,
    ready = false
  const dialog = document.createElement("dialog")
  dialog.id = "cloud-dialog"
  dialog.setAttribute("aria-labelledby", "cloud-title")
  dialog.innerHTML =
    '<strong id="cloud-title"></strong><p></p><progress hidden></progress><footer><button>Cancel</button><button class="confirm">Download</button></footer>'
  document.body.append(dialog)
  const [title, detail, progress, cancel, confirm] = dialog.querySelectorAll("strong,p,progress,button")
  const badges = new WeakMap()
  const controls = new Set()
  function paint(node) {
    const items = badges.get(node)
    const count = items.filter((i) => installed.has(i.hash)).length
    node.dataset.cloud = !count ? "remote" : count === items.length ? "local" : "partial"
    node.title =
      (node.dataset.label || "") +
      (!count
        ? "Available online"
        : count === items.length
          ? "Downloaded · Right-click to remove"
          : count + " of " + items.length + " downloaded · Right-click to remove")
  }
  function sync() {
    for (const node of controls) {
      if (!node.isConnected) controls.delete(node)
      else paint(node)
    }
  }
  async function refresh() {
    if (loading || dialog.open) return
    loading = true
    try {
      installed = new Set(await store("files", false, (s) => s.getAllKeys()))
      sync()
      if (!ready) {
        const saved = await store("index", false, (s) => s.get(base))
        if (saved) {
          banks = parse(saved)
          ready = true
          changed(banks)
        }
      }
      const response = await fetch(base + "index.json", {
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(15000),
      })
      if (!response.ok) throw Error()
      const doc = await response.json()
      const next = parse(doc)
      if (dialog.open) return
      if (
        !ready ||
        JSON.stringify([...banks.keys()]) !== JSON.stringify([...next.keys()]) ||
        [...next].some(([id, items]) => banks.get(id)[0].pack !== items[0].pack)
      ) {
        await store("index", true, (s) => s.put(doc, base))
        banks = next
        ready = true
        changed(banks)
      }
    } catch {
      warn(
        ready
          ? "Catalog offline. Downloaded presets are still available."
          : "Catalog unavailable. Check your connection and browser storage, then reopen the browser.",
      )
    } finally {
      loading = false
    }
  }
  async function download(items, signal) {
    const first = items[0],
      last = items.at(-1)
    const total = last.offset + last.size - first.offset
    const single = items.length === 1 && banks.get(first.folder).length > 1
    const response = await fetch(base + first.pack, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal,
      headers: single ? { Range: "bytes=" + first.offset + "-" + (first.offset + total - 1) } : {},
    })
    if (response.status !== (single ? 206 : 200)) throw Error("Could not fetch this sound. Please retry.")
    const reader = response.body.getReader()
    let chunk,
      cursor = 0,
      received = 0
    progress.max = total
    progress.value = 0
    progress.hidden = false
    for (const item of items) {
      const buf = new Uint8Array(item.size)
      let offset = 0
      while (offset < buf.length) {
        if (!chunk || cursor === chunk.length) {
          const part = await reader.read()
          if (part.done) throw Error("Download interrupted. Retry to finish.")
          chunk = part.value
          cursor = 0
          received += chunk.length
          progress.value = received
          detail.textContent =
            size(received) + " / " + size(total) + " · " + Math.floor((received * 100) / total) + "%"
        }
        const n = Math.min(chunk.length - cursor, buf.length - offset)
        buf.set(chunk.subarray(cursor, cursor + n), offset)
        offset += n
        cursor += n
      }
      signal.throwIfAborted()
      if (!installed.has(item.hash)) {
        const file = await decode(item, buf)
        signal.throwIfAborted()
        await store("files", true, (s) => s.put(file, item.hash))
        installed.add(item.hash)
      }
    }
    await reader.cancel()
  }
  function ask(items, remove = false, bank = false) {
    if (dialog.open) return Promise.resolve(false)
    const name = bank ? items[0].folderName : items[0].name
    const verb = remove ? "Delete download" : "Download"
    title.textContent = verb + " · " + name
    detail.textContent = remove
      ? "Remove from this browser? The catalog and saved projects will stay intact."
      : (bank ? items.length + " presets" : "One preset") +
        " · " +
        size(items.reduce((sum, i) => sum + i.size, 0)) +
        " to download. Save in this browser?"
    progress.hidden = true
    confirm.textContent = verb
    confirm.disabled = false
    dialog.showModal()
    return new Promise((resolve) => {
      const abort = new AbortController()
      let busy = false
      function finish(ok) {
        cancel.disabled = false
        sync()
        dialog.close()
        resolve(ok)
      }
      cancel.onclick = dialog.oncancel = (e) => {
        e.preventDefault()
        if (remove && busy) return
        abort.abort()
        if (!busy) finish(false)
      }
      confirm.onclick = async () => {
        busy = confirm.disabled = true
        if (remove) cancel.disabled = true
        try {
          if (remove) {
            await store("files", true, (s) => {
              for (const item of items) s.delete(item.hash)
            })
            for (const item of items) installed.delete(item.hash)
          } else {
            detail.textContent = "Connecting…"
            await download(items, abort.signal)
          }
          finish(!abort.signal.aborted)
        } catch (error) {
          const cancelled = abort.signal.aborted
          abort.abort()
          finish(false)
          if (!cancelled)
            warn(
              remove
                ? "Could not delete this download. Check browser storage."
                : error.name === "QuotaExceededError"
                  ? "Browser storage full. Remove some downloads."
                  : "Download failed. Check your connection or storage and retry. Completed presets are kept.",
            )
        }
      }
    })
  }
  function badge(node, items) {
    if (!items) return
    if (controls.has(node)) return
    if (!node.dataset.label) node.dataset.label = node.title + " · "
    badges.set(node, items)
    controls.add(node)
    paint(node)
    node.oncontextmenu = (event) => {
      event.preventDefault()
      if (items.some((i) => installed.has(i.hash))) ask(items, true, !!node.dataset.folder)
    }
  }
  async function file(item) {
    let f = await store("files", false, (s) => s.get(item.hash))
    if (!f) {
      installed.delete(item.hash)
      sync()
      if (!(await ask([item]))) return
      f = await store("files", false, (s) => s.get(item.hash))
      if (!f) throw Error("Missing download")
    }
    return f
  }
  return {
    refresh,
    badge,
    file,
    open: () => dialog.open,
    group: (id) => banks.get(id),
    select(id) {
      const items = banks.get(id)
      if (items && items.some((i) => !installed.has(i.hash))) ask(items, false, true)
    },
    has: (item) => installed.has(item.hash),
    read: (item) => store("files", false, (s) => s.get(item.hash)),
  }
}
