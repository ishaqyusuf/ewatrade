import type { GreenTillTint } from "@/lib/green-till-theme"

export type WelcomeStepKey = "run" | "store" | "assist" | "shop"

export type WelcomeStep = {
  key: WelcomeStepKey
  tint: Exclude<GreenTillTint, "rose">
  title: string
  body: string
}

/** Workshop `mobile/welcome-onboarding` 04 Flat, revision 71f27d48. */
export const WELCOME_STEPS: readonly WelcomeStep[] = [
  {
    key: "run",
    tint: "mint",
    title: "Run your business from your phone",
    body: "Record sales, track stock and see who still owes you, even when you’re offline.",
  },
  {
    key: "store",
    tint: "sky",
    title: "Get your own online store",
    body: "Share your free store link. Customers order, and the order lands on your phone.",
  },
  {
    key: "assist",
    tint: "lilac",
    title: "Ask your assistant on WhatsApp",
    body: "Ask how much you sold today, or record a sale in a chat message.",
  },
  {
    key: "shop",
    tint: "amber",
    title: "Shop at your favourite shop",
    body: "Scan a shop’s ẸwáTrade code to see its prices, build your list and keep the receipt.",
  },
]

/** Next step for a swipe/press, or "done" past the last one. */
export function nextWelcomeStep(index: number, delta: 1 | -1) {
  const next = index + delta
  if (next >= WELCOME_STEPS.length) return "done" as const
  return Math.max(0, next)
}

export function formatNaira(value: number) {
  return `₦${Math.round(value).toLocaleString("en-NG")}`
}

/**
 * A QR-looking pattern (25 × 25 modules), stable per seed. Illustration only,
 * not a scannable code. Returns one SVG path in module units.
 */
export function sampleQrPath(seed: string, size = 25) {
  let a = 0
  for (const ch of seed) a = (a * 31 + ch.charCodeAt(0)) >>> 0
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > size - 9 && y < 8) || (x < 8 && y > size - 9)
  let d = ""
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      if (!inFinder(x, y) && rnd() > 0.5) d += `M${x} ${y}h1v1h-1z`
  const finder = (x: number, y: number) =>
    `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`
  return `${finder(0, 0)}${finder(size - 7, 0)}${finder(0, size - 7)}${d}`
}
