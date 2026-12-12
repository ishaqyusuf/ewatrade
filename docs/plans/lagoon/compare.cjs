// Compare a capture batch without changing either directory.
const fs = require("node:fs")
const path = require("node:path")
const { PNG } = require("pngjs")
const [reference, candidate] = process.argv.slice(2)
if (!reference || !candidate) {
  console.error(
    "Usage: node compare.cjs reference-directory candidate-directory",
  )
  process.exit(2)
}
function screenshots(directory) {
  const files = []
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      for (const child of screenshots(path.join(directory, entry.name))) {
        files.push(path.join(entry.name, child))
      }
    } else if (entry.isFile() && entry.name.endsWith(".png"))
      files.push(entry.name)
  }
  return files.sort()
}
function compare(name) {
  const second = path.join(candidate, name)
  if (!fs.existsSync(second)) return "missing"
  const a = PNG.sync.read(fs.readFileSync(path.join(reference, name)))
  const b = PNG.sync.read(fs.readFileSync(second))
  const { width, height } = a
  if (width !== b.width || height !== b.height) {
    return `expected ${width}×${height}, got ${b.width}×${b.height}`
  }
  let count = 0
  let left = width
  let top = height
  let right = 0
  let bottom = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data.readUInt32BE(i) === b.data.readUInt32BE(i)) continue
    const x = (i / 4) % width
    const y = Math.floor(i / 4 / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
    count++
  }
  if (count)
    return `${count} pixels differ within (${left}, ${top})–(${right}, ${bottom})`
}
const files = screenshots(reference)
if (!files.length) {
  console.error("No reference PNGs")
  process.exit(2)
}
let review = 0
for (const name of files) {
  const problem = compare(name)
  if (problem) {
    console.error(name, problem)
    review++
  }
}
console.log(`${files.length} checked, ${review} need review`)
if (review) process.exitCode = 1
