import { spawn } from "node:child_process"
import { statSync } from "node:fs"
import { cpus } from "node:os"
import { Glob } from "bun"

// Usage: `bun run test [paths...]` (default: src).
// Many dashboard tests call `mock.module`, which is process-wide in Bun and
// cannot be undone, so one file's stubs leak into the next. Each test file
// runs in its own `bun test` process instead.
const roots = process.argv.slice(2)
const pattern = "**/*.test.{ts,tsx}"
const files: string[] = []
for (const root of roots.length ? roots : ["src"]) {
  if (statSync(root).isFile()) {
    files.push(root)
    continue
  }
  for await (const file of new Glob(pattern).scan({ cwd: root }))
    files.push(`${root.replace(/\/$/, "")}/${file}`)
}
files.sort()

const run = (file: string) =>
  new Promise<{ file: string; ok: boolean; output: string }>((resolve) => {
    const child = spawn("bun", ["test", file], { env: process.env })
    let output = ""
    child.stdout.on("data", (chunk) => {
      output += chunk
    })
    child.stderr.on("data", (chunk) => {
      output += chunk
    })
    child.on("close", (code) => resolve({ file, ok: code === 0, output }))
  })

const failed: { file: string; output: string }[] = []
let next = 0
const workers = Array.from(
  { length: Math.min(files.length, Math.max(1, cpus().length - 2)) },
  async () => {
    while (next < files.length) {
      const file = files[next++] as string
      const result = await run(file)
      console.log(`${result.ok ? "pass" : "FAIL"} ${file}`)
      if (!result.ok) failed.push(result)
    }
  },
)
await Promise.all(workers)

for (const { file, output } of failed) console.error(`\n### ${file}\n${output}`)
console.log(
  `\n${files.length - failed.length}/${files.length} test files passed.`,
)
process.exit(failed.length ? 1 : 0)
