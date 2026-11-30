#!/usr/bin/env node
/**
 * Performance budget for public storefront pages (local only).
 *
 * Builds `apps/storefront` for production into `output/storefront-perf/next`
 * (STOREFRONT_PERF_BUILD=1: beside the dev server's `.next`, no type check), starts it with APP_ENV=local and
 * STOREFRONT_QA_FIXTURES=1 so `/qa-fixture-preview` renders the golden
 * businesses from real production bundles, then loads every fixture × page
 * on a throttled phone and records:
 *
 *   - JS transferred (gzip) for the whole load, and first-load JS (scripts the
 *     server-rendered HTML references);
 *   - CSS transferred and image bytes;
 *   - LCP, CLS and TBT with Lighthouse's mobile throttling (4× CPU, 150 ms RTT,
 *     1.6 Mbps down) through Playwright + CDP. Lighthouse is not installed.
 *
 * Budgets live in `scripts/storefront-perf-budget.json` (worst fixture per
 * page). Writes `report.json` and `report.md` to output/storefront-perf/<stamp>.
 *
 *   bun run storefront:perf                 # build, start, measure
 *   bun run storefront:perf --no-build      # reuse the last perf build
 *   STOREFRONT_ORIGIN=http://localhost:3099 bun run storefront:perf  # running server
 *   bun run storefront:perf --strict        # exit 1 when a budget is exceeded
 *   bun run storefront:perf --fixture mixed-catalog
 */
import { spawn, spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const appDir = resolve(root, "apps/storefront")

const FIXTURES = [
  "empty-catalog",
  "single-item",
  "free-plan-limit",
  "mixed-catalog",
  "large-catalog",
  "no-photos",
  "long-names",
  "services-only",
  "stock-and-variants",
  "light-brand",
  "dark-brand",
]
const PAGES = ["home", "about"]
/** Lighthouse mobile defaults (moto g power class device). */
const MOBILE = {
  viewport: { width: 412, height: 823 },
  deviceScaleFactor: 1.75,
  cpuSlowdown: 4,
  latencyMs: 150,
  downloadBytesPerSecond: (1.6 * 1024 * 1024 * 0.9) / 8,
  uploadBytesPerSecond: (750 * 1024 * 0.9) / 8,
}
const METRICS = [
  { key: "jsKb", label: "JS transferred (gzip)", unit: "KB" },
  { key: "firstLoadJsKb", label: "First-load JS (gzip)", unit: "KB" },
  { key: "jsParsedKb", label: "JS uncompressed", unit: "KB" },
  { key: "cssKb", label: "CSS transferred", unit: "KB" },
  { key: "imageKb", label: "Image bytes", unit: "KB" },
  { key: "requests", label: "Requests", unit: "" },
  { key: "lcpMs", label: "LCP", unit: "ms" },
  { key: "cls", label: "CLS", unit: "" },
  { key: "tbtMs", label: "TBT", unit: "ms" },
]

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}
const strict = args.includes("--strict")
const template = option("template") ?? "catalog-v4"
const version = option("version") ?? "2.0.0"
const fixtures = option("fixture") ? [option("fixture")] : FIXTURES
const port = Number(option("port") ?? process.env.STOREFRONT_PERF_PORT ?? 3099)
const budgetPath = resolve(root, "scripts/storefront-perf-budget.json")
const stamp = new Date().toISOString().replace(/[:.]/g, "-")
const outDir = resolve(root, option("out") ?? `output/storefront-perf/${stamp}`)
mkdirSync(outDir, { recursive: true })

const serverEnv = {
  ...process.env,
  APP_ENV: "local",
  NODE_ENV: "production",
  STOREFRONT_QA_FIXTURES: "1",
  STOREFRONT_PERF_BUILD: "1",
  // Module-level clients need a URL and secret to construct; the fixture page never
  // queries. Placeholders keep the build off real databases and keys.
  EWATRADE_DATABASE_URL: "postgresql://perf:perf@127.0.0.1:1/perf_budget",
  BETTER_AUTH_SECRET: "storefront-perf-budget-placeholder-secret-0000",
  NEXT_TELEMETRY_DISABLED: "1",
}

function build() {
  console.log("Building apps/storefront for production…")
  const result = spawnSync("bun", ["next", "build", "--turbopack"], {
    cwd: appDir,
    env: serverEnv,
    stdio: "inherit",
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

async function startServer() {
  const server = spawn("bun", ["next", "start", "-p", String(port)], {
    cwd: appDir,
    env: serverEnv,
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  })
  // `bun next start` forks node: stop the whole process group.
  server.stop = () => {
    try {
      process.kill(-server.pid, "SIGTERM")
    } catch {}
  }
  let log = ""
  server.stdout.on("data", (chunk) => {
    log += chunk
  })
  server.stderr.on("data", (chunk) => {
    log += chunk
  })
  const origin = `http://localhost:${port}`
  const probe = `${origin}/qa-fixture-preview?fixture=single-item&template=${template}&version=${version}`
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null) break
    try {
      const response = await fetch(probe)
      if (response.ok) return { origin, server }
      if (response.status === 404)
        throw new Error(
          `${probe} answered 404: is STOREFRONT_QA_FIXTURES honoured by this build?`,
        )
    } catch (error) {
      if (String(error).includes("404")) {
        server.stop()
        throw error
      }
    }
    await new Promise((done) => setTimeout(done, 500))
  }
  server.stop()
  throw new Error(`next start did not come up on ${origin}\n${log}`)
}

/**
 * Playwright's pinned browser build, else another cached headless shell, else
 * the installed Chrome. Never downloads a browser. (Same order as
 * scripts/storefront-golden-screenshots.mjs.)
 */
async function launch() {
  try {
    return await chromium.launch({ headless: true })
  } catch (error) {
    const cache = resolve(homedir(), "Library/Caches/ms-playwright")
    const shell = existsSync(cache)
      ? readdirSync(cache)
          .filter((entry) => entry.startsWith("chromium_headless_shell-"))
          .sort()
          .reverse()
          .map((entry) =>
            resolve(
              cache,
              entry,
              "chrome-headless-shell-mac-arm64/chrome-headless-shell",
            ),
          )
          .find((path) => existsSync(path))
      : undefined
    if (shell) return chromium.launch({ headless: true, executablePath: shell })
    try {
      return await chromium.launch({ headless: true, channel: "chrome" })
    } catch {
      throw error
    }
  }
}

/** Runs before any page script: collects LCP, layout shifts and long tasks. */
function observeVitals() {
  const vitals = { lcp: 0, cls: 0, longTasks: [], fcp: 0 }
  window.__vitals = vitals
  const observe = (type, onEntry) => {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) onEntry(entry)
      }).observe({ type, buffered: true })
    } catch {}
  }
  observe("largest-contentful-paint", (entry) => {
    vitals.lcp = entry.renderTime || entry.loadTime || entry.startTime
  })
  observe("layout-shift", (entry) => {
    if (!entry.hadRecentInput) vitals.cls += entry.value
  })
  observe("longtask", (entry) => {
    vitals.longTasks.push([entry.startTime, entry.duration])
  })
  observe("paint", (entry) => {
    if (entry.name === "first-contentful-paint") vitals.fcp = entry.startTime
  })
}

async function measure(browser, origin, fixture, pageKey) {
  const context = await browser.newContext({
    viewport: MOBILE.viewport,
    deviceScaleFactor: MOBILE.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
  })
  await context.addInitScript(observeVitals)
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await cdp.send("Network.enable")
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: MOBILE.latencyMs,
    downloadThroughput: MOBILE.downloadBytesPerSecond,
    uploadThroughput: MOBILE.uploadBytesPerSecond,
  })
  await cdp.send("Emulation.setCPUThrottlingRate", {
    rate: MOBILE.cpuSlowdown,
  })

  const requests = new Map()
  cdp.on("Network.responseReceived", ({ requestId, type, response }) => {
    requests.set(requestId, {
      type,
      url: response.url,
      encoding:
        Object.entries(response.headers).find(
          ([name]) => name.toLowerCase() === "content-encoding",
        )?.[1] ?? "",
      bytes: 0,
      decoded: 0,
    })
  })
  cdp.on("Network.dataReceived", ({ requestId, dataLength }) => {
    const request = requests.get(requestId)
    if (request) request.decoded += dataLength
  })
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    const request = requests.get(requestId)
    if (request) request.bytes = encodedDataLength
  })
  const errors = []
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)))

  const url = `${origin}/qa-fixture-preview?fixture=${fixture}&page=${pageKey}&template=${template}&version=${version}`
  const response = await page.goto(url, { waitUntil: "networkidle" })
  if (!response?.ok()) throw new Error(`${url} answered ${response?.status()}`)
  const html = await response.text()
  // Let late long tasks and the final LCP candidate land, then stop LCP by input.
  await page.waitForTimeout(2000)
  const vitals = await page.evaluate(() => window.__vitals)
  await context.close()

  const firstLoadScripts = new Set(
    [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((match) =>
      new URL(match[1].replace(/&amp;/g, "&"), origin).toString(),
    ),
  )
  const list = [...requests.values()]
  const sum = (filter, field = "bytes") =>
    list.filter(filter).reduce((total, entry) => total + entry[field], 0)
  const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10
  // TBT: blocking time of long tasks after first contentful paint.
  const tbt = vitals.longTasks
    .filter(([start]) => start >= vitals.fcp)
    .reduce((total, [, duration]) => total + Math.max(0, duration - 50), 0)
  const scripts = list
    .filter((entry) => entry.type === "Script")
    .sort((a, b) => b.bytes - a.bytes)
  return {
    fixture,
    page: pageKey,
    jsKb: kb(sum((entry) => entry.type === "Script")),
    firstLoadJsKb: kb(
      sum(
        (entry) => entry.type === "Script" && firstLoadScripts.has(entry.url),
      ),
    ),
    jsParsedKb: kb(sum((entry) => entry.type === "Script", "decoded")),
    cssKb: kb(sum((entry) => entry.type === "Stylesheet")),
    imageKb: kb(sum((entry) => entry.type === "Image")),
    htmlKb: kb(sum((entry) => entry.type === "Document")),
    requests: list.length,
    lcpMs: Math.round(vitals.lcp),
    cls: Math.round(vitals.cls * 1000) / 1000,
    tbtMs: Math.round(tbt),
    uncompressed: list
      .filter(
        (entry) =>
          ["Script", "Stylesheet", "Document"].includes(entry.type) &&
          !entry.encoding,
      )
      .map((entry) => entry.url),
    scripts: scripts.map((entry) => ({
      url: new URL(entry.url).pathname,
      kb: kb(entry.bytes),
      parsedKb: kb(entry.decoded),
    })),
    errors,
  }
}

const usingRunningServer = Boolean(process.env.STOREFRONT_ORIGIN)
if (!usingRunningServer && !args.includes("--no-build")) build()
const { origin, server } = usingRunningServer
  ? { origin: process.env.STOREFRONT_ORIGIN, server: undefined }
  : await startServer()

const results = []
let browser
try {
  browser = await launch()
  // Warm the server so the first fixture is not charged for cold caches.
  await fetch(
    `${origin}/qa-fixture-preview?fixture=${fixtures[0]}&template=${template}&version=${version}`,
  )
  for (const fixture of fixtures) {
    for (const pageKey of PAGES) {
      const result = await measure(browser, origin, fixture, pageKey)
      results.push(result)
      console.log(
        `${fixture.padEnd(20)} ${pageKey.padEnd(6)} JS ${result.jsKb}KB (first ${result.firstLoadJsKb}KB) CSS ${result.cssKb}KB img ${result.imageKb}KB  LCP ${result.lcpMs}ms CLS ${result.cls} TBT ${result.tbtMs}ms`,
      )
    }
  }
} finally {
  await browser?.close()
  server?.stop()
}

// Worst fixture per page is what the budget holds.
const worst = Object.fromEntries(
  PAGES.map((pageKey) => {
    const rows = results.filter((entry) => entry.page === pageKey)
    return [
      pageKey,
      Object.fromEntries(
        METRICS.map(({ key }) => {
          const top = rows.reduce(
            (best, entry) => (entry[key] > best[key] ? entry : best),
            rows[0],
          )
          return [key, { value: top[key], fixture: top.fixture }]
        }),
      ),
    ]
  }),
)

const budget = existsSync(budgetPath)
  ? JSON.parse(readFileSync(budgetPath, "utf8"))
  : { pages: {} }
const checks = []
for (const pageKey of PAGES)
  for (const { key, label, unit } of METRICS) {
    const limit = budget.pages?.[pageKey]?.[key]
    const { value, fixture } = worst[pageKey][key]
    checks.push({
      page: pageKey,
      metric: key,
      label,
      unit,
      value,
      fixture,
      limit: limit ?? null,
      ok: limit === undefined || value <= limit,
    })
  }
const over = checks.filter((check) => !check.ok)

const allScripts = new Map()
for (const result of results)
  for (const script of result.scripts)
    allScripts.set(script.url, {
      ...script,
      pages: (allScripts.get(script.url)?.pages ?? 0) + 1,
    })
const topScripts = [...allScripts.values()]
  .sort((a, b) => b.kb - a.kb)
  .slice(0, 15)
const uncompressed = [
  ...new Set(results.flatMap((entry) => entry.uncompressed)),
]
const pageErrors = results.filter((entry) => entry.errors.length)

writeFileSync(
  resolve(outDir, "report.json"),
  JSON.stringify(
    {
      template,
      version,
      origin,
      throttling: MOBILE,
      worst,
      checks,
      topScripts,
      uncompressed,
      results,
    },
    null,
    2,
  ),
)
const markdown = [
  `# Storefront performance budget · ${template} ${version}`,
  "",
  `Production build, ${fixtures.length} golden fixtures × ${PAGES.length} pages, mobile throttling (${MOBILE.cpuSlowdown}× CPU, ${MOBILE.latencyMs} ms RTT, 1.6 Mbps). Worst fixture per page.`,
  "",
  "| Page | Metric | Measured | Budget | Worst fixture | |",
  "| --- | --- | ---: | ---: | --- | --- |",
  ...checks.map(
    (check) =>
      `| ${check.page} | ${check.label} | ${check.value}${check.unit ? ` ${check.unit}` : ""} | ${check.limit ?? "—"} | ${check.fixture} | ${check.ok ? "✓" : "✗ over"} |`,
  ),
  "",
  "## Largest scripts",
  "",
  "| Script | gzip KB | uncompressed KB |",
  "| --- | ---: | ---: |",
  ...topScripts.map(
    (script) => `| \`${script.url}\` | ${script.kb} | ${script.parsedKb} |`,
  ),
  "",
  uncompressed.length
    ? `## Served without compression\n\n${uncompressed.map((url) => `- ${url}`).join("\n")}\n`
    : "",
  pageErrors.length
    ? `## Page errors\n\n${pageErrors.map((entry) => `- ${entry.fixture} ${entry.page}: ${entry.errors.join("; ")}`).join("\n")}\n`
    : "",
].join("\n")
writeFileSync(resolve(outDir, "report.md"), markdown)

console.log("")
for (const check of checks)
  console.log(
    `${check.ok ? "✓" : "✗"} ${check.page.padEnd(6)} ${check.label.padEnd(22)} ${String(check.value).padStart(8)}${check.unit.padEnd(3)} budget ${check.limit ?? "—"}  (${check.fixture})`,
  )
console.log(
  `\n${over.length ? `${over.length} budget(s) exceeded` : "All budgets met"} → ${outDir}/report.md`,
)
if (strict && over.length) process.exit(1)
