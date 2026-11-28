import { expect, test } from "bun:test"
import { contrastRatio, readableCanvasColors } from "./theme"

test("default and readable brand colours pass through unchanged", () => {
  expect(
    readableCanvasColors({ accent: "#171717", background: "#ffffff" }),
  ).toEqual({ accentText: "#171717", background: "#ffffff" })
  expect(
    readableCanvasColors({ accent: "#1d4ed8", background: "#ffffff" })
      .accentText,
  ).toBe("#1d4ed8")
})

test("a dark background is lightened until page text is readable", () => {
  const { background } = readableCanvasColors({
    accent: "#1a1033",
    background: "#101010",
  })
  expect(contrastRatio("#737373", background)).toBeGreaterThanOrEqual(4.5)
  expect(contrastRatio("#171717", background)).toBeGreaterThanOrEqual(4.5)
})

test("a pale accent is darkened until it reads as text", () => {
  const { accentText, background } = readableCanvasColors({
    accent: "#f5e663",
    background: "#ffffff",
  })
  expect(accentText).not.toBe("#f5e663")
  expect(contrastRatio(accentText, background)).toBeGreaterThanOrEqual(4.5)
})
