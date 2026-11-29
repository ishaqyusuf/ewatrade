import { expect, test } from "bun:test"
import { contrastRatio, onAccentColor, readableCanvasColors } from "./theme"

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

test("text on the accent is white or near-black, whichever reads better", () => {
  expect(onAccentColor("#171717")).toBe("#ffffff")
  expect(onAccentColor("#1a1033")).toBe("#ffffff")
  expect(onAccentColor("#1d4ed8")).toBe("#ffffff")
  expect(onAccentColor("#f5e663")).toBe("#171717")
  expect(onAccentColor("#ffffff")).toBe("#171717")
  for (const accent of ["#171717", "#1a1033", "#f5e663", "#2f855a", "#e11d48"])
    expect(contrastRatio(onAccentColor(accent), accent)).toBeGreaterThanOrEqual(
      4.5,
    )
})
