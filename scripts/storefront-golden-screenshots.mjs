#!/usr/bin/env node
/**
 * Golden storefront screenshot matrix.
 *
 * Renders every golden business × page × viewport through the storefront's
 * `/qa-fixture-preview` page, saves full-page screenshots and runs automatic
 * checks in the browser: horizontal overflow, broken images, images without
 * alt text, controls without names, small tap targets on phones, low text
 * contrast and console/page errors. For the flagship template it also compares
 * each page against a committed pixel baseline. Writes `report.json` and an
 * `index.html` contact sheet (screenshots, baselines and diff images).
 *
 *   bun run storefront:golden                    # needs the storefront dev server
 *   bun run storefront:golden --strict           # exit 1 on any error finding or pixel diff
 *   bun run storefront:golden --update-baselines # rewrite this platform's baselines
 *   STOREFRONT_ORIGIN=http://localhost:3091 node scripts/storefront-golden-screenshots.mjs \
 *     --fixture mixed-catalog --viewport 390 --strict
 *
 * Pixel baselines
 * ---------------
 * Only the flagship (catalog-v4@2.0.0) at 390 and 1280 px is pinned, home and
 * about for all 12 golden businesses. Each baseline is the full-page capture,
 * cropped to the top 3000 CSS px, downscaled to half size and posterized to
 * 16-level colour steps, so the set stays
 * small (the report prints its size). A page fails when more than 0.1% of its
 * pixels differ by more than 16 in any channel, or when its size changes. Diff
 * images (changed pixels red over a faded copy) go to the run's `diff/` folder
 * under the git-ignored `output/`.
 *
 * Rendering is pinned: Playwright's `animations: "disabled"` plus CSS that
 * stops animations, transitions and the caret, reduced motion, a fixed UTC
 * timezone and locale, all lazy images forced to load, web fonts awaited and
 * the Next dev indicator hidden. Fixture photos are local SVGs.
 *
 * Fonts and anti-aliasing differ between operating systems, so baselines are
 * kept per browser platform: `scripts/storefront-golden-baselines/<platform>/`.
 * CI (`.github/workflows/storefront-golden.yml`) runs inside the official
 * Playwright image `mcr.microsoft.com/playwright:v1.61.1-noble` (the version
 * in bun.lock) and compares against `linux/`. Regenerate `linux/` on a Mac
 * with the same image, browser in Docker, page served by your dev server:
 *
 *   docker run --rm --init --platform linux/amd64 -p 3555:3555 \
 *     mcr.microsoft.com/playwright:v1.61.1-noble \
 *     npx -y playwright@1.61.1 run-server --port 3555 --host 0.0.0.0
 *   PLAYWRIGHT_WS_ENDPOINT=ws://127.0.0.1:3555/ bun run storefront:golden --update-baselines
 *
 * (The remote browser reaches your `localhost` through Playwright's
 * `exposeNetwork`.) Without Docker, run the workflow by hand with
 * `update_baselines` ticked and commit its `storefront-golden-linux-baselines`
 * artifact. While a platform has no baselines folder at all, missing
 * baselines are warnings, so CI checks findings but cannot diff pixels yet. `darwin/` is a convenience for local Macs; it depends on
 * the local Chromium build, so refresh it with `--update-baselines` when a
 * Playwright upgrade changes rendering. Locally the script never downloads a
 * browser.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { homedir } from "node:os"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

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
  "tiny-shop",
]
const PAGES = ["home", "about"]
const VIEWPORTS = [
  { name: "320", width: 320, height: 640, phone: true },
  { name: "390", width: 390, height: 844, phone: true },
  { name: "768", width: 768, height: 1024, phone: false },
  { name: "1280", width: 1280, height: 900, phone: false },
]
/** Pixel baselines: which template and viewports, and how they are stored. */
const BASELINE = {
  template: "catalog-v4",
  version: "2.0.0",
  viewports: ["390", "1280"],
  scale: 0.5,
  maxHeight: 3000,
  /** Colour levels are rounded to this step before storing. */
  step: 16,
  /** A channel difference at or below this is noise, not a change. */
  tolerance: 16,
  /** Share of differing pixels above which a page fails. */
  maxRatio: 0.001,
}

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}
const origin = process.env.STOREFRONT_ORIGIN ?? "http://localhost:3091"
const wsEndpoint = process.env.PLAYWRIGHT_WS_ENDPOINT
const template = option("template") ?? "catalog-v4"
const version = option("version") ?? "2.0.0"
const strict = args.includes("--strict")
const updateBaselines = args.includes("--update-baselines")
const fixtures = option("fixture") ? [option("fixture")] : FIXTURES
const viewports = option("viewport")
  ? VIEWPORTS.filter((entry) => entry.name === option("viewport"))
  : VIEWPORTS
const stamp = new Date().toISOString().replace(/[:.]/g, "-")
const outDir = resolve(
  option("out") ?? `output/storefront-golden/${template}-${version}/${stamp}`,
)
mkdirSync(outDir, { recursive: true })

const pinned = template === BASELINE.template && version === BASELINE.version
/** A remote browser runs in the Linux Playwright image. */
const platform = wsEndpoint ? "linux" : process.platform
const baselineDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "storefront-golden-baselines",
  platform,
  `${BASELINE.template}-${BASELINE.version}`,
)
/**
 * No baselines at all for this platform yet (first CI run before the Linux set
 * is committed): report the gap as a warning instead of failing every page.
 * Once the folder exists, a missing file is an error.
 */
const bootstrapping = pinned && !updateBaselines && !existsSync(baselineDir)
if (pinned) {
  for (const folder of ["baseline", "actual", "diff"])
    mkdirSync(resolve(outDir, folder), { recursive: true })
  if (updateBaselines) mkdirSync(baselineDir, { recursive: true })
}

/** Stops everything that moves or blinks, and hides the Next dev indicator. */
const FREEZE_CSS = `*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}
nextjs-portal{display:none!important}`

/** Runs in the page: returns findings for the rendered storefront. */
function inspectPage(phone) {
  const findings = []
  const add = (level, rule, detail) => findings.push({ level, rule, detail })
  const describe = (element) => {
    const text = (element.innerText || element.getAttribute("aria-label") || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 60)
    return `${element.tagName.toLowerCase()}${element.className && typeof element.className === "string" ? `.${element.className.split(/\s+/).slice(0, 2).join(".")}` : ""}${text ? ` "${text}"` : ""}`
  }
  const visible = (element) => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none"
    )
  }

  // 1. Horizontal overflow: the page must never scroll sideways.
  const overflow =
    document.documentElement.scrollWidth - document.documentElement.clientWidth
  if (overflow > 1) {
    const wide = [...document.body.querySelectorAll("*")]
      .filter(
        (element) =>
          element.getBoundingClientRect().right >
          document.documentElement.clientWidth + 1,
      )
      .slice(0, 3)
      .map(describe)
    // Text can spill out of a box that itself fits (long unbroken words).
    const spilling = []
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (texts.nextNode() && spilling.length < 3) {
      const node = texts.currentNode
      if (!node.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      if (
        range.getBoundingClientRect().right >
        document.documentElement.clientWidth + 1
      )
        spilling.push(`text "${node.textContent.trim().slice(0, 40)}"`)
    }
    add(
      "error",
      "horizontal-overflow",
      `${overflow}px wider: ${[...spilling, ...wide].join("; ")}`,
    )
  }

  // 2. Images: alt present, and loaded.
  for (const image of document.images) {
    if (!visible(image)) continue
    if (!image.hasAttribute("alt"))
      add("error", "image-alt", image.currentSrc || image.src)
    if (image.complete && image.naturalWidth === 0)
      add("error", "image-broken", image.currentSrc || image.src)
  }

  // 3. Controls need an accessible name.
  for (const control of document.querySelectorAll(
    "a[href], button, select, input:not([type=hidden]), textarea",
  )) {
    if (!visible(control)) continue
    const labelled =
      control.getAttribute("aria-label") ||
      control.getAttribute("aria-labelledby") ||
      control.getAttribute("title") ||
      (control.id && document.querySelector(`label[for="${control.id}"]`)) ||
      control.closest("label") ||
      (control.innerText || "").trim() ||
      control.querySelector("img[alt]:not([alt=''])") ||
      control.getAttribute("placeholder")
    if (!labelled) add("error", "control-name", describe(control))
  }

  // 4. Phones: tap targets at least 44×44 (links inside running text excepted).
  if (phone) {
    const small = []
    for (const control of document.querySelectorAll(
      "a[href], button, select, input:not([type=hidden]), summary",
    )) {
      if (!visible(control)) continue
      if (control.tagName === "A" && control.closest("p")) continue
      const rect = control.getBoundingClientRect()
      if (rect.height < 43.5 || rect.width < 43.5)
        small.push(
          `${describe(control)} ${Math.round(rect.width)}×${Math.round(rect.height)}`,
        )
    }
    if (small.length)
      add(
        "warn",
        "tap-target",
        `${small.length} under 44px: ${small.slice(0, 5).join("; ")}`,
      )
  }

  // 5. Text contrast (WCAG AA: 4.5, or 3 for large text).
  const parse = (value) => {
    const match = value.match(/rgba?\(([^)]+)\)/)
    if (!match) return null
    const [r, g, b, a = 1] = match[1]
      .split(/[,\s/]+/)
      .filter(Boolean)
      .map(Number)
    return { r, g, b, a }
  }
  const luminance = ({ r, g, b }) => {
    const channel = (value) => {
      const s = value / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  }
  const background = (element) => {
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node)
      if (style.backgroundImage !== "none") return null // photo or gradient: skip
      const color = parse(style.backgroundColor)
      if (color && color.a > 0.9) return color
    }
    return { r: 255, g: 255, b: 255, a: 1 }
  }
  const low = []
  const seen = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.textContent.trim()) continue
    const element = node.parentElement
    if (!element || seen.has(element) || !visible(element)) continue
    // Decorative text (initials on a placeholder tile) is hidden from assistive tech.
    if (element.closest("[aria-hidden='true']")) continue
    seen.add(element)
    const style = getComputedStyle(element)
    const fg = parse(style.color)
    const bg = background(element)
    if (!fg || !bg || Number(style.opacity) < 0.5) continue
    const [light, dark] = [luminance(fg), luminance(bg)].sort((a, b) => b - a)
    const ratio = (light + 0.05) / (dark + 0.05)
    const size = Number.parseFloat(style.fontSize)
    const large =
      size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
    if (ratio < (large ? 3 : 4.5))
      low.push(`${describe(element)} ${ratio.toFixed(2)}:1`)
  }
  if (low.length)
    add(
      "error",
      "contrast",
      `${low.length} text below AA: ${low.slice(0, 5).join("; ")}`,
    )
  return findings
}

/**
 * Runs in a blank page: crops and downscales a screenshot, and compares it
 * with the stored baseline. Returns base64 PNGs and the diff counts.
 */
async function comparePixels({
  current,
  baseline,
  scale,
  maxHeight,
  tolerance,
  step,
}) {
  const decode = (base64) =>
    createImageBitmap(
      new Blob([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], {
        type: "image/png",
      }),
    )
  const encode = async (canvas) => {
    const blob = await canvas.convertToBlob({ type: "image/png" })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ""
    for (let index = 0; index < bytes.length; index += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    return btoa(binary)
  }
  const pixels = (bitmap) => {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext("2d")
    context.drawImage(bitmap, 0, 0)
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data
  }

  const source = await decode(current)
  const cropHeight = Math.min(source.height, maxHeight)
  const width = Math.round(source.width * scale)
  const height = Math.round(cropHeight * scale)
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext("2d")
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = "high"
  context.drawImage(source, 0, 0, source.width, cropHeight, 0, 0, width, height)
  // Posterize to fewer colour levels: far smaller PNGs, same layout signal.
  const image = context.getImageData(0, 0, width, height)
  for (let index = 0; index < image.data.length; index++)
    if (index % 4 !== 3)
      image.data[index] = Math.min(
        255,
        Math.floor(image.data[index] / step) * step + (step >> 1),
      )
  context.putImageData(image, 0, 0)
  const result = { actual: await encode(canvas), width, height }
  if (!baseline) return result

  // Round-trip through PNG so both sides were decoded the same way.
  const actual = pixels(await decode(result.actual))
  const base = await decode(baseline)
  const expected = pixels(base)
  const diffWidth = Math.max(width, base.width)
  const diffHeight = Math.max(height, base.height)
  const diffCanvas = new OffscreenCanvas(diffWidth, diffHeight)
  const diffContext = diffCanvas.getContext("2d")
  const diff = diffContext.createImageData(diffWidth, diffHeight)
  let changed = 0
  for (let y = 0; y < diffHeight; y++) {
    for (let x = 0; x < diffWidth; x++) {
      const out = (y * diffWidth + x) * 4
      const inActual = x < width && y < height
      const inExpected = x < base.width && y < base.height
      const a = (y * width + x) * 4
      const e = (y * base.width + x) * 4
      let differs = inActual !== inExpected
      if (inActual && inExpected)
        for (let channel = 0; channel < 4 && !differs; channel++)
          differs =
            Math.abs(actual[a + channel] - expected[e + channel]) > tolerance
      if (differs) {
        changed++
        diff.data.set([220, 38, 38, 255], out)
      } else {
        const luma = inActual
          ? 0.3 * actual[a] + 0.59 * actual[a + 1] + 0.11 * actual[a + 2]
          : 255
        const faded = Math.round(200 + luma * 0.2)
        diff.data.set([faded, faded, faded, 255], out)
      }
    }
  }
  diffContext.putImageData(diff, 0, 0)
  return {
    ...result,
    changed,
    ratio: changed / (diffWidth * diffHeight),
    sizeChanged: width !== base.width || height !== base.height,
    baselineSize: `${base.width}×${base.height}`,
    diff: changed ? await encode(diffCanvas) : undefined,
  }
}

/**
 * The remote browser when PLAYWRIGHT_WS_ENDPOINT is set, else Playwright's
 * pinned browser build, else another cached headless shell, else the
 * installed Chrome. Never downloads a browser.
 */
async function launch() {
  if (wsEndpoint)
    return chromium.connect(wsEndpoint, { exposeNetwork: "<loopback>" })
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

const browser = await launch()
const results = []
try {
  const toolContext = await browser.newContext()
  const tool = await toolContext.newPage()
  await tool.goto("about:blank")
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      isMobile: viewport.phone,
      hasTouch: viewport.phone,
      reducedMotion: "reduce",
      timezoneId: "UTC",
      locale: "en-US",
    })
    const page = await context.newPage()
    page.setDefaultTimeout(120_000)
    let problems = []
    page.on("console", (message) => {
      if (message.type() === "error")
        problems.push(message.text().slice(0, 200))
    })
    page.on("pageerror", (error) => problems.push(String(error).slice(0, 200)))
    for (const fixture of fixtures) {
      for (const pageKey of PAGES) {
        problems = []
        const url = `${origin}/qa-fixture-preview?fixture=${fixture}&page=${pageKey}&template=${template}&version=${version}`
        let response
        // The dev server may still be starting (or restarting): retry for a minute.
        for (let attempt = 1; ; attempt++) {
          try {
            response = await page.goto(url, { waitUntil: "networkidle" })
            // A dev server mid-recompile can answer 500 once; a real error stays.
            if (response && response.status() >= 500 && attempt < 4) {
              await new Promise((done) => setTimeout(done, 3000))
              continue
            }
            break
          } catch (error) {
            if (attempt >= 30 || !/ERR_CONNECTION_REFUSED/.test(String(error)))
              throw error
            await new Promise((done) => setTimeout(done, 2000))
          }
        }
        if (!response?.ok())
          throw new Error(`${url} answered ${response?.status()}`)
        await page.addStyleTag({ content: FREEZE_CSS })
        // Load lazy photos below the fold before checking and capturing.
        await page.evaluate(async () => {
          for (const image of document.images) image.loading = "eager"
          await Promise.all(
            [...document.images].map((image) =>
              image.complete
                ? null
                : new Promise((done) => {
                    image.onload = done
                    image.onerror = done
                  }),
            ),
          )
          await Promise.all(
            [...document.images].map((image) => image.decode().catch(() => {})),
          )
          await document.fonts.ready
        })
        const findings = await page.evaluate(inspectPage, viewport.phone)
        for (const problem of problems)
          if (!/Download the React DevTools|\[Fast Refresh\]|HMR/.test(problem))
            findings.push({ level: "error", rule: "console", detail: problem })
        const file = `${fixture}--${pageKey}--${viewport.name}.png`
        const screenshot = await page.screenshot({
          path: resolve(outDir, file),
          fullPage: true,
          animations: "disabled",
          caret: "hide",
        })
        const entry = {
          fixture,
          page: pageKey,
          viewport: viewport.name,
          file,
          findings,
        }
        if (pinned && BASELINE.viewports.includes(viewport.name)) {
          const stored = resolve(baselineDir, file)
          const hasBaseline = !updateBaselines && existsSync(stored)
          const pixel = await tool.evaluate(comparePixels, {
            current: screenshot.toString("base64"),
            baseline: hasBaseline
              ? readFileSync(stored).toString("base64")
              : undefined,
            scale: BASELINE.scale,
            maxHeight: BASELINE.maxHeight,
            tolerance: BASELINE.tolerance,
            step: BASELINE.step,
          })
          const actual = Buffer.from(pixel.actual, "base64")
          writeFileSync(resolve(outDir, "actual", file), actual)
          entry.pixel = {
            actual: `actual/${file}`,
            size: `${pixel.width}×${pixel.height}`,
          }
          if (updateBaselines) {
            writeFileSync(stored, actual)
            entry.pixel.updated = true
          } else if (!hasBaseline) {
            findings.push({
              level: bootstrapping ? "warn" : "error",
              rule: "pixel-baseline-missing",
              detail: `no ${platform} baseline; run with --update-baselines`,
            })
          } else {
            copyFileSync(stored, resolve(outDir, "baseline", file))
            entry.pixel.baseline = `baseline/${file}`
            entry.pixel.changed = pixel.changed
            entry.pixel.ratio = pixel.ratio
            if (pixel.diff) {
              writeFileSync(
                resolve(outDir, "diff", file),
                Buffer.from(pixel.diff, "base64"),
              )
              entry.pixel.diff = `diff/${file}`
            }
            if (pixel.sizeChanged)
              findings.push({
                level: "error",
                rule: "pixel-size",
                detail: `${pixel.baselineSize} → ${pixel.width}×${pixel.height} (half scale)`,
              })
            else if (pixel.ratio > BASELINE.maxRatio)
              findings.push({
                level: "error",
                rule: "pixel-diff",
                detail: `${(pixel.ratio * 100).toFixed(2)}% of pixels changed (${pixel.changed})`,
              })
          }
        }
        results.push(entry)
        const errors = findings.filter(
          (finding) => finding.level === "error",
        ).length
        const pixelNote = entry.pixel?.updated
          ? "  baseline updated"
          : entry.pixel?.changed
            ? `  ${entry.pixel.changed} px changed`
            : ""
        console.log(
          `${errors ? "✗" : "✓"} ${fixture} ${pageKey} ${viewport.name}${findings.length ? `  ${findings.map((finding) => finding.rule).join(", ")}` : ""}${pixelNote}`,
        )
      }
    }
    await context.close()
  }
  await toolContext.close()
} finally {
  await browser.close()
}

const baselineFiles = existsSync(baselineDir)
  ? readdirSync(baselineDir).filter((name) => name.endsWith(".png"))
  : []
const baselineBytes = baselineFiles.reduce(
  (total, name) => total + statSync(resolve(baselineDir, name)).size,
  0,
)
const pixelEntries = results.filter((entry) => entry.pixel)
const pixelSummary = pinned
  ? {
      platform,
      directory: baselineDir,
      files: baselineFiles.length,
      bytes: baselineBytes,
      compared: pixelEntries.filter((entry) => entry.pixel.baseline).length,
      changedPages: pixelEntries.filter((entry) => entry.pixel.changed).length,
      updated: pixelEntries.filter((entry) => entry.pixel.updated).length,
      ...BASELINE,
    }
  : undefined
const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`

const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
const thumb = (href, label) =>
  `<a href="${href}"><img src="${href}" loading="lazy" alt="${escapeHtml(label)}"></a>`
writeFileSync(
  resolve(outDir, "report.json"),
  JSON.stringify(
    { template, version, origin, pixel: pixelSummary, results },
    null,
    2,
  ),
)
writeFileSync(
  resolve(outDir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Golden storefront · ${escapeHtml(template)} ${escapeHtml(version)}</title>
<style>body{font:14px system-ui;margin:24px;background:#f6f6f4}h2{margin:32px 0 8px}
.row{display:flex;gap:16px;overflow-x:auto;align-items:flex-start}
figure{margin:0;background:#fff;padding:8px;border-radius:8px;flex:none}
figure img{display:block;max-height:640px;border:1px solid #ddd}
.pixel{display:flex;gap:6px;margin-top:8px}.pixel img{max-height:320px}
.pixel span{display:block;font-size:12px;color:#555}
figcaption{margin-top:6px;max-width:320px}.error{color:#b42318}.warn{color:#8a5a00}</style>
<h1>${escapeHtml(template)} ${escapeHtml(version)} · golden businesses</h1>
${
  pixelSummary
    ? `<p>Pixel baselines (${escapeHtml(platform)}): ${pixelSummary.files} files, ${kb(baselineBytes)}. ${pixelSummary.compared} compared, ${pixelSummary.changedPages} with changed pixels${pixelSummary.updated ? `, ${pixelSummary.updated} updated` : ""}.</p>`
    : ""
}
${fixtures
  .flatMap((fixture) =>
    PAGES.map(
      (pageKey) =>
        `<h2>${escapeHtml(fixture)} · ${pageKey}</h2><div class="row">${results
          .filter(
            (entry) => entry.fixture === fixture && entry.page === pageKey,
          )
          .map(
            (entry) =>
              `<figure>${thumb(entry.file, `${fixture} ${pageKey} at ${entry.viewport}px`)}<figcaption><strong>${entry.viewport}px</strong>${entry.findings
                .map(
                  (finding) =>
                    `<div class="${finding.level}">${finding.rule}: ${escapeHtml(finding.detail)}</div>`,
                )
                .join("")}${
                entry.pixel
                  ? `<div>${entry.pixel.updated ? "baseline updated" : entry.pixel.baseline ? `${entry.pixel.changed} px changed (${(entry.pixel.ratio * 100).toFixed(3)}%)` : "no baseline"}</div><div class="pixel">${[
                      ["baseline", entry.pixel.baseline],
                      ["now", entry.pixel.actual],
                      ["diff", entry.pixel.diff],
                    ]
                      .filter(([, href]) => href)
                      .map(
                        ([label, href]) =>
                          `<div><span>${label}</span>${thumb(href, `${label} ${fixture} ${pageKey} ${entry.viewport}px`)}</div>`,
                      )
                      .join("")}</div>`
                  : ""
              }</figcaption></figure>`,
          )
          .join("")}</div>`,
    ),
  )
  .join("\n")}`,
)

const errorCount = results.reduce(
  (total, entry) =>
    total +
    entry.findings.filter((finding) => finding.level === "error").length,
  0,
)
console.log(
  `\n${results.length} pages, ${errorCount} error findings → ${outDir}/index.html`,
)
if (pixelSummary)
  console.log(
    `pixel baselines (${platform}): ${pixelSummary.files} files, ${kb(baselineBytes)}; ${pixelSummary.compared} compared, ${pixelSummary.changedPages} with changed pixels${pixelSummary.updated ? `, ${pixelSummary.updated} updated` : ""}`,
  )
if (bootstrapping)
  console.log(
    `no ${platform} pixel baselines yet: pixel diffs skipped. Generate them (see the script header) and commit ${baselineDir}`,
  )
if (strict && errorCount) process.exit(1)
