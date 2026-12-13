import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { canSkip } from "./vercel-build-scope.mjs"

const cases = [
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
]

for (const [app, siblings] of cases) {
  test(`${app} skips only reviewed independent inputs`, () => {
    const config = JSON.parse(
      readFileSync(
        new URL(`../apps/${app}/vercel.json`, import.meta.url),
        "utf8",
      ),
    )
    expect(config.ignoreCommand).toBe(
      `node ../../scripts/vercel-build-scope.mjs ${app}`,
    )
    const unrelated = siblings.map((name) => `apps/${name}/src/view.tsx`)
    expect(canSkip(app, [...unrelated, "README.md"])).toBe(true)
    expect(canSkip(app, [])).toBe(false)
    expect(canSkip("unknown", unrelated)).toBe(false)
    for (const path of [
      `apps/${app}/src/index.ts`,
      "apps/api/src/index.ts",
      `apps/${siblings[0]}/package.json`,
      "packages/db/src/index.ts",
      "bun.lock",
      "scripts/build.mjs",
      "apps/new/src/view.tsx",
      "apps/mobile/src/components/mobile/assistant/assistant-route-conversation.ts",
    ]) {
      expect(canSkip(app, [...unrelated, path])).toBe(false)
    }
  })
}
