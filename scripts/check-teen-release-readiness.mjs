import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  evaluateReleaseGate,
  parsePlatformArg,
} from "./teen-release-readiness.mjs"

const root = resolve(new URL("..", import.meta.url).pathname)
const platform = parsePlatformArg(process.argv.slice(2))
const gate = JSON.parse(
  readFileSync(resolve(root, "docs/releases/store-release-gate.json"), "utf8"),
)
const failures = evaluateReleaseGate(gate, platform)

if (failures.length) {
  console.error(
    `EwaTrade Production store release is blocked (${platform}): free-form Store chat is limited to signed-in accounts declaring age 18+, and these release items are not yet verified:`,
  )
  for (const failure of failures) console.error(`- ${failure}`)
  process.exitCode = 1
} else {
  console.log(`EwaTrade store release gate passed (${platform}).`)
}
