import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  evaluateReleaseGate,
  parsePlatformArg,
} from "./teen-release-readiness.mjs"

const evidence = "Checked on the exact signed build and live Production."
const pass = { status: "pass", evidence }
const open = { status: "open", evidence: "", open: "owner run pending" }

function gate(overrides = {}) {
  return {
    shared: {
      chatScopeRollout: pass,
      legalNotices: pass,
      mediaSafeguards: pass,
      ...overrides.shared,
    },
    ios: {
      platformClassification: pass,
      signedPathAcceptance: pass,
      ...overrides.ios,
    },
    android: {
      platformClassification: pass,
      signedPathAcceptance: pass,
      ...overrides.android,
    },
  }
}

describe("store release gate", () => {
  test("passes only when every item has evidence", () => {
    expect(evaluateReleaseGate(gate())).toEqual([])
    expect(evaluateReleaseGate(gate(), "ios")).toEqual([])
  })

  test("an open shared item blocks every platform", () => {
    const g = gate({ shared: { mediaSafeguards: open } })
    expect(evaluateReleaseGate(g, "ios")).toEqual([
      "mediaSafeguards: open — owner run pending",
    ])
    expect(evaluateReleaseGate(g, "android")).toHaveLength(1)
  })

  test("platform items only block their own platform", () => {
    const g = gate({ android: { signedPathAcceptance: open } })
    expect(evaluateReleaseGate(g, "ios")).toEqual([])
    expect(evaluateReleaseGate(g, "android")).toEqual([
      "android.signedPathAcceptance: open — owner run pending",
    ])
    expect(evaluateReleaseGate(g)).toHaveLength(1)
  })

  test("pass without written evidence or missing items fail", () => {
    const g = gate({ ios: { platformClassification: { status: "pass" } } })
    expect(evaluateReleaseGate(g, "ios")).toEqual([
      "ios.platformClassification: marked pass without written evidence.",
    ])
    expect(evaluateReleaseGate({}, "ios")).toHaveLength(5)
    expect(evaluateReleaseGate(gate(), "web")).toEqual([
      'Unknown platform "web".',
    ])
  })

  test("reads --platform", () => {
    expect(parsePlatformArg(["--platform", "ios"])).toBe("ios")
    expect(parsePlatformArg([])).toBe("all")
  })

  test("the recorded evidence file is well formed", () => {
    const recorded = JSON.parse(
      readFileSync(
        resolve(import.meta.dir, "../docs/releases/store-release-gate.json"),
        "utf8",
      ),
    )
    const failures = evaluateReleaseGate(recorded)
    expect(failures.every((f) => !f.includes("no evidence recorded"))).toBe(
      true,
    )
  })
})
