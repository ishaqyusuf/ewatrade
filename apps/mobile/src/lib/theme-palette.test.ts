import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import { LAGOON } from "./brand-theme"
import { LAGOON_MOTION, lagoonTextStyle } from "./design-foundation"
import { GREEN_TILL_THEME } from "./green-till-theme"
import { THEME, themeColorVars } from "./theme-palette"

const tokens = JSON.parse(
  readFileSync(
    join(import.meta.dir, "../../../../docs/plans/lagoon/tokens.json"),
    "utf8",
  ),
)
// global.css repeats the palette as fallbacks; the TS palette is the source.
const css = readFileSync(join(import.meta.dir, "../styles/global.css"), "utf8")
const darkStart = css.indexOf("@media (prefers-color-scheme: dark)")
const sections = {
  light: css.slice(css.indexOf("@layer base {"), darkStart),
  dark: css.slice(darkStart),
}

function cssVars(section: string) {
  const vars: Record<string, string> = {}
  for (const [, name, value] of section.matchAll(
    /(--[a-z0-9-]+):\s*([^;]+);/g,
  )) {
    vars[name] = value.trim()
  }
  return vars
}

describe("theme palette", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`Lagoon ${scheme} native and legacy roles`, () => {
      const p = tokens[scheme]
      const onBlue = p.onBlue === "#fff" ? "#ffffff" : p.onBlue
      expect(LAGOON[scheme]).toEqual({ ...p, onBlue })
      expect(THEME[scheme]).toMatchObject({
        background: p.paper,
        card: p.paper,
        foreground: p.ink,
        primary: p.blue,
        primaryForeground: onBlue,
        ring: p.blue,
        muted: p.wash,
        mutedForeground: p.muted,
        border: p.line,
        accent: p.mist,
        success: p.ok,
        warn: p.partial,
        destructive: p.due,
        overlay: tokens.fixed.scrim,
        radius: `${tokens.radius.button}px`,
      })
      expect(GREEN_TILL_THEME[scheme]).toMatchObject({
        stageEdge: p.sky,
        stageInk: p.blue,
        gold: p.blue,
        goldForeground: onBlue,
        mintForeground: p.ok,
        amberForeground: p.partial,
        roseForeground: p.due,
        paper: tokens.light.paper,
        paperAccent: tokens.light.blue,
      })
    })
    test(`global.css ${scheme} tokens match the TS palette`, () => {
      expect(cssVars(sections[scheme])).toEqual(themeColorVars(scheme))
    })
  }
})

test("Lagoon named faces, tracking and motion match the approved scale", () => {
  for (const [size, , weight, tracking] of Object.values(
    tokens.type,
  ) as number[][]) {
    expect(lagoonTextStyle(size, weight)).toEqual({
      fontFamily: `DMSans${weight}`,
      letterSpacing: size * tracking,
    })
  }
  expect(tokens.motion).toMatchObject(LAGOON_MOTION)
})
