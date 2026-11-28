#!/usr/bin/env node
/**
 * Golden storefront screenshot matrix (local development only).
 *
 * Renders every golden business × page × viewport through the storefront's
 * `/qa-fixture-preview` page, saves full-page screenshots and runs automatic
 * checks in the browser: horizontal overflow, broken images, images without
 * alt text, controls without names, small tap targets on phones, low text
 * contrast and console/page errors. Writes `report.json` and an `index.html`
 * contact sheet to review by eye.
 *
 *   bun run storefront:golden                    # needs the storefront dev server
 *   STOREFRONT_ORIGIN=http://localhost:3091 node scripts/storefront-golden-screenshots.mjs \
 *     --fixture mixed-catalog --viewport 390 --strict
 *
 * --strict exits 1 when any error-level finding exists (CI gate).
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { resolve } from "node:path"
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
]
const PAGES = ["home", "about"]
const VIEWPORTS = [
  { name: "320", width: 320, height: 640, phone: true },
  { name: "390", width: 390, height: 844, phone: true },
  { name: "768", width: 768, height: 1024, phone: false },
  { name: "1280", width: 1280, height: 900, phone: false },
]

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}
const origin = process.env.STOREFRONT_ORIGIN ?? "http://localhost:3091"
const template = option("template") ?? "catalog-v4"
const version = option("version") ?? "2.0.0"
const strict = args.includes("--strict")
const fixtures = option("fixture") ? [option("fixture")] : FIXTURES
const viewports = option("viewport")
  ? VIEWPORTS.filter((entry) => entry.name === option("viewport"))
  : VIEWPORTS
const stamp = new Date().toISOString().replace(/[:.]/g, "-")
const outDir = resolve(
  option("out") ?? `output/storefront-golden/${template}-${version}/${stamp}`,
)
mkdirSync(outDir, { recursive: true })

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
 * Playwright's pinned browser build, else another cached headless shell, else
 * the installed Chrome. Never downloads a browser.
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

const browser = await launch()
const results = []
try {
  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      isMobile: viewport.phone,
      hasTouch: viewport.phone,
      reducedMotion: "reduce",
    })
    const page = await context.newPage()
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
        const response = await page.goto(url, { waitUntil: "networkidle" })
        if (!response?.ok())
          throw new Error(`${url} answered ${response?.status()}`)
        await page.evaluate(() => document.fonts.ready)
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
        })
        const findings = await page.evaluate(inspectPage, viewport.phone)
        for (const problem of problems)
          if (!/Download the React DevTools|\[Fast Refresh\]|HMR/.test(problem))
            findings.push({ level: "error", rule: "console", detail: problem })
        const file = `${fixture}--${pageKey}--${viewport.name}.png`
        await page.screenshot({ path: resolve(outDir, file), fullPage: true })
        results.push({
          fixture,
          page: pageKey,
          viewport: viewport.name,
          file,
          findings,
        })
        const errors = findings.filter(
          (entry) => entry.level === "error",
        ).length
        console.log(
          `${errors ? "✗" : "✓"} ${fixture} ${pageKey} ${viewport.name}${findings.length ? `  ${findings.map((entry) => entry.rule).join(", ")}` : ""}`,
        )
      }
    }
    await context.close()
  }
} finally {
  await browser.close()
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`)
writeFileSync(
  resolve(outDir, "report.json"),
  JSON.stringify({ template, version, origin, results }, null, 2),
)
writeFileSync(
  resolve(outDir, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>Golden storefront · ${template} ${version}</title>
<style>body{font:14px system-ui;margin:24px;background:#f6f6f4}h2{margin:32px 0 8px}
.row{display:flex;gap:16px;overflow-x:auto;align-items:flex-start}
figure{margin:0;background:#fff;padding:8px;border-radius:8px;flex:none}
figure img{display:block;max-height:640px;border:1px solid #ddd}
figcaption{margin-top:6px;max-width:320px}.error{color:#b42318}.warn{color:#8a5a00}</style>
<h1>${escape(template)} ${escape(version)} · golden businesses</h1>
${fixtures
  .flatMap((fixture) =>
    PAGES.map(
      (pageKey) =>
        `<h2>${escape(fixture)} · ${pageKey}</h2><div class="row">${results
          .filter(
            (entry) => entry.fixture === fixture && entry.page === pageKey,
          )
          .map(
            (entry) =>
              `<figure><a href="${entry.file}"><img src="${entry.file}" loading="lazy" alt="${escape(`${fixture} ${pageKey} at ${entry.viewport}px`)}"></a><figcaption><strong>${entry.viewport}px</strong>${entry.findings
                .map(
                  (finding) =>
                    `<div class="${finding.level}">${finding.rule}: ${escape(finding.detail)}</div>`,
                )
                .join("")}</figcaption></figure>`,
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
if (strict && errorCount) process.exit(1)
