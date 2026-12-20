// Vital uses ordinary ZIP32 files with stored or raw DEFLATE members.
// Never extract to disk. Bound both declared sizes and actual streamed output.
const maxBytes = 256 * 1024 * 1024
const maxEntries = 4096
const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})
function checksum(bytes) {
  let crc = -1
  for (const b of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255]
  return ~crc >>> 0
}
function check(ok, message = "Invalid or unsupported ZIP bank.") {
  if (!ok) throw Error(message)
}
function checkSize(n, count) {
  check(n <= maxBytes && count <= maxEntries, "A bank can contain up to 4,096 files and 256 MiB of data.")
}
function checkPath(path) {
  check(
    path.length <= 1024 &&
      !/[\\:\x00-\x1f]/.test(path) &&
      path
        .replace(/\/$/, "")
        .split("/")
        .every((part) => part && part !== "." && part !== ".."),
    "Unsafe bank path.",
  )
}
async function inflate(blob, size) {
  const reader = blob.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader()
  const data = new Uint8Array(size)
  let offset = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      check(offset + value.length <= size)
      data.set(value, offset)
      offset += value.length
    }
    check(offset === size)
    return data
  } finally {
    await reader.cancel().catch(() => {})
  }
}
async function view(blob) {
  return new DataView(await blob.arrayBuffer())
}

export async function readZip(file) {
  checkSize(file.size, 0)
  const tail = await view(file.slice(-65557))
  let end = tail.byteLength - 22
  while (
    end >= 0 &&
    (tail.getUint32(end, true) !== 0x06054b50 ||
      end + 22 + tail.getUint16(end + 20, true) !== tail.byteLength)
  )
    end--
  check(end >= 0 && tail.getUint32(end + 4, true) === 0)
  const count = tail.getUint16(end + 10, true),
    start = tail.getUint32(end + 16, true),
    length = tail.getUint32(end + 12, true)
  checkSize(0, count)
  check(
    count === tail.getUint16(end + 8, true) &&
      start + length === file.size - tail.byteLength + end &&
      length <= 16 * 1024 * 1024,
  )
  const dir = await view(file.slice(start, start + length))
  let at = 0,
    total = 0,
    packedTotal = 0
  const files = []
  for (let i = 0; i < count; i++) {
    check(at + 46 <= length && dir.getUint32(at, true) === 0x02014b50)
    const u16 = (n) => dir.getUint16(at + n, true),
      u32 = (n) => dir.getUint32(at + n, true)
    const method = u16(10),
      crc = u32(16),
      packed = u32(20),
      size = u32(24),
      local = u32(42)
    check(!(u16(8) & 1) && [0, 8].includes(method) && !u16(34) && local + 30 + packed <= start)
    checkSize((total += size), count)
    check((packedTotal += packed) <= start)
    const next = at + 46 + u16(28) + u16(30) + u16(32)
    check(next <= length)
    const path = decoder.decode(new Uint8Array(dir.buffer, at + 46, u16(28)))
    checkPath(path)
    at = next
    if (path.endsWith("/") || path.startsWith("__MACOSX/") || path.split("/").at(-1).startsWith(".")) continue
    files.push({
      path,
      size,
      async read() {
        const header = await view(file.slice(local, local + 30))
        check(header.getUint32(0, true) === 0x04034b50 && header.getUint16(8, true) === method)
        const offset = local + 30 + header.getUint16(26, true) + header.getUint16(28, true)
        check(offset + packed <= start && (method === 8 || packed === size))
        const chunk = file.slice(offset, offset + packed)
        const bytes = method === 8 ? await inflate(chunk, size) : new Uint8Array(await chunk.arrayBuffer())
        check(checksum(bytes) === crc, "Damaged bank entry: " + path)
        return new File([bytes], path.split("/").at(-1), { lastModified: file.lastModified })
      },
    })
  }
  check(at === length)
  return files
}

export async function writeZip(entries, progress) {
  checkSize(0, entries.length)
  check(entries.length, "Select at least one item.")
  const contents = [],
    directory = []
  let offset = 0,
    total = 0
  const now = new Date()
  for (const { path, read } of entries) {
    checkPath(path)
    progress?.(directory.length, entries.length)
    const blob = await read()
    checkSize((total += blob.size), entries.length)
    const raw = new Uint8Array(await blob.arrayBuffer())
    const name = encoder.encode(path)
    let packed = blob
    if (typeof CompressionStream !== "undefined") {
      let stream
      try {
        stream = new CompressionStream("deflate-raw")
      } catch {}
      if (stream) {
        const compressed = await new Response(blob.stream().pipeThrough(stream)).blob()
        if (compressed.size < blob.size) packed = compressed
      }
    }
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x800, true)
    header.setUint16(8, packed === blob ? 0 : 8, true)
    header.setUint16(10, (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), true)
    header.setUint16(
      12,
      ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
      true,
    )
    header.setUint32(14, checksum(raw), true)
    header.setUint32(18, packed.size, true)
    header.setUint32(22, raw.length, true)
    header.setUint16(26, name.length, true)
    const record = new DataView(new ArrayBuffer(46 + name.length))
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    new Uint8Array(record.buffer, 6).set(new Uint8Array(header.buffer, 4))
    record.setUint32(42, offset, true)
    new Uint8Array(record.buffer, 46).set(name)
    directory.push(record)
    contents.push(header, name, packed)
    offset += 30 + name.length + packed.size
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, entries.length, true)
  end.setUint16(10, entries.length, true)
  end.setUint32(
    12,
    directory.reduce((n, d) => n + d.byteLength, 0),
    true,
  )
  end.setUint32(16, offset, true)
  const archive = new Blob([...contents, ...directory, end], { type: "application/zip" })
  checkSize(archive.size, entries.length)
  return archive
}
