// Store release gate for the approved initial scope: free-form Store chat only
// for signed-in accounts declaring 18+. Account/catalog access and
// reporting/support keep their existing eligibility rules.
//
// Evidence lives in docs/releases/store-release-gate.json. An item passes only
// when it is marked "pass" with written evidence. Shared items apply to every
// platform; platform items are checked for the platform being released.

export const SHARED_ITEMS = [
  "chatScopeRollout",
  "legalNotices",
  "mediaSafeguards",
]
export const PLATFORM_ITEMS = ["platformClassification", "signedPathAcceptance"]
export const PLATFORMS = ["ios", "android"]

function itemFailure(name, item) {
  if (!item || typeof item !== "object") return `${name}: no evidence recorded.`
  if (item.status !== "pass")
    return `${name}: ${item.status ?? "open"}${item.open ? ` — ${item.open}` : ""}`
  if (typeof item.evidence !== "string" || item.evidence.trim().length < 20)
    return `${name}: marked pass without written evidence.`
  return null
}

export function evaluateReleaseGate(gate, platform = "all") {
  const platforms = platform === "all" ? PLATFORMS : [platform]
  if (!platforms.every((p) => PLATFORMS.includes(p)))
    return [`Unknown platform "${platform}".`]
  const failures = []
  for (const name of SHARED_ITEMS) {
    const failure = itemFailure(name, gate?.shared?.[name])
    if (failure) failures.push(failure)
  }
  for (const p of platforms) {
    for (const name of PLATFORM_ITEMS) {
      const failure = itemFailure(`${p}.${name}`, gate?.[p]?.[name])
      if (failure) failures.push(failure)
    }
  }
  return failures
}

export function parsePlatformArg(argv) {
  const index = argv.indexOf("--platform")
  return index >= 0 ? (argv[index + 1] ?? "all") : "all"
}
