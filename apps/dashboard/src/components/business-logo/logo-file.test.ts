import { expect, test } from "bun:test"
import { checkLogoFile, logoCanvasSize } from "./logo-file"

test("large photos shrink to 2048px; small ones keep their size", () => {
  expect(logoCanvasSize(4000, 3000, false)).toEqual({
    width: 2048,
    height: 1536,
  })
  expect(logoCanvasSize(800, 600, false)).toEqual({ width: 800, height: 600 })
})

test("vector logos are drawn at least 1024px and at most 2048px", () => {
  expect(logoCanvasSize(120, 40, true)).toEqual({ width: 1024, height: 341 })
  expect(logoCanvasSize(5000, 5000, true)).toEqual({
    width: 2048,
    height: 2048,
  })
})

test("only images up to 8 MB are picked", () => {
  const file = (type: string, size: number, name = "logo") =>
    new File([new Uint8Array(size)], name, { type })
  expect(checkLogoFile(file("image/png", 10))).toBeNull()
  expect(checkLogoFile(file("", 10, "logo.svg"))).toBeNull()
  expect(checkLogoFile(file("image/gif", 10))).toBe(
    "Use a PNG, JPG, WebP or SVG image.",
  )
  expect(checkLogoFile(file("image/png", 9 * 1024 * 1024))).toBe(
    "That image is larger than 8 MB.",
  )
})
