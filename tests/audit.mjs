// Read-only comparison with the parameter metadata of this build. Usage after
// make test: node tests/audit.mjs path/to/bank path/to/file.vital > report.json
import { readFileSync, readdirSync, lstatSync } from "node:fs"
import { join } from "node:path"
import { load } from "./host.mjs"

if (process.argv.length < 3) throw Error("Supply a preset or directory")
const host = await load([{ path: "module.wasm", bytes: readFileSync("build/Virtual.wclap/module.wasm") }])
host.open()
host.send({ read: true })
const parameters = new Map(host.messages.at(-1).params.map(([key, , , min, max, , stepped]) =>
  [key, { min, max, stepped }]))
host.close()
host.release()

const report = { parameters: parameters.size, scanned: 0, legacy: 0, stackMigrations: 0, findings: [] }
function visit(path) {
  const stat = lstatSync(path)
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path).sort()) visit(join(path, entry))
    return
  }
  if (!stat.isFile() || !/\.vital$/i.test(path)) return
  report.scanned++
  try {
    const { synth_version: version, settings } = JSON.parse(readFileSync(path, "utf8").replace(/\0+$/, ""))
    if (!version?.startsWith("1.")) {
      report.legacy++
      return
    }
    const issues = []
    let migrate = false
    for (const [key, value] of Object.entries(settings)) {
      if (typeof value !== "number") continue
      const spec = parameters.get(key)
      if (!spec) issues.push({ key, value, issue: "unknown" })
      else if (value < spec.min - 1e-5 || value > spec.max + 1e-5 || (spec.stepped && !Number.isInteger(value)))
        issues.push({ key, value, ...spec })
      if (version.startsWith("1.0.") && key.endsWith("_stack_style") && value >= 4 && value <= 10) migrate = true
    }
    if (migrate) report.stackMigrations++
    if (issues.length) report.findings.push({ path, version, issues })
  } catch (error) {
    report.findings.push({ path, error: error.message })
  }
}
for (const path of process.argv.slice(2)) visit(path)
console.log(JSON.stringify(report, null, 2))
