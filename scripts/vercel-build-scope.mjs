import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

// Only reviewed sibling source trees. Shared packages, manifests, scripts,
// new apps and unrecognised inputs always build.
const independent = new Map([
  [
    "api",
    [
      "marketing",
      "dashboard",
      "mobile",
      "pos",
      "storefront",
      "wapi",
      "oversight-api",
    ],
  ],
  [
    "dashboard",
    ["marketing", "mobile", "pos", "storefront", "wapi", "oversight-api"],
  ],
  [
    "marketing",
    ["dashboard", "mobile", "pos", "storefront", "wapi", "oversight-api"],
  ],
])

export function canSkip(app, files) {
  const siblings = independent.get(app)
  if (!siblings || files.length === 0) return false
  return files.every((file) => {
    if (
      /^(README\.md|AGENTS\.md|docs\/verification\/.+\.md|\.brain\/.+\.md)$/.test(
        file,
      )
    )
      return true
    // This native guard is also an input to API verification.
    if (
      file ===
      "apps/mobile/src/components/mobile/assistant/assistant-route-conversation.ts"
    )
      return false
    const match = /^apps\/([^/]+)\/(src|app|public|assets)\//.exec(file)
    return Boolean(match && siblings.includes(match[1]))
  })
}

function ignoredBuild(app) {
  const {
    VERCEL_GIT_PREVIOUS_SHA: base,
    VERCEL_GIT_COMMIT_SHA: head,
    FORCE_VERCEL_BUILD: force,
  } = process.env
  const sha = /^[0-9a-f]{40}$/
  if (force || !sha.test(base) || !sha.test(head) || base === head) return false
  const root = fileURLToPath(new URL("../", import.meta.url))
  if (!independent.has(app) || process.cwd() !== resolve(root, "apps", app))
    return false
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" })
  if (git("rev-parse", "HEAD").trim() !== head) return false
  git("merge-base", "--is-ancestor", base, head)
  // Compare the full push, including both sides of moves.
  const diff = git(
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    base,
    head,
    "--",
  )
  return canSkip(app, diff.split("\0").filter(Boolean))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Vercel skips only on exit 0. Missing history or an error must build.
  process.exitCode = 1
  try {
    if (ignoredBuild(process.argv[2])) process.exitCode = 0
  } catch {
    console.log("Building because the Git comparison could not be verified.")
  }
}
