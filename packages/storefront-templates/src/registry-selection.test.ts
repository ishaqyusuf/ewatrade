import { expect, test } from "bun:test"
import {
  listNewestSelectableTemplates,
  listSelectableTemplates,
} from "./registry"

test("new choices start from the newest version of each template only", () => {
  const newest = listNewestSelectableTemplates()
  const keys = newest.map((entry) => entry.manifest.key)
  expect(new Set(keys).size).toBe(keys.length)
  for (const entry of newest) {
    const versions = listSelectableTemplates()
      .filter((other) => other.manifest.key === entry.manifest.key)
      .map((other) => other.manifest.version)
    // The selectable list orders each key newest first.
    expect(entry.manifest.version).toBe(versions[0] as string)
  }
  expect(
    newest.find((entry) => entry.manifest.key === "catalog-v4")?.manifest
      .version,
  ).toBe("2.0.0")
  // Older pins stay selectable so existing drafts keep publishing.
  expect(listSelectableTemplates().length).toBeGreaterThan(newest.length)
})
