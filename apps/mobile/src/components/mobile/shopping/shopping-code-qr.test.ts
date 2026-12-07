import { describe, expect, test } from "bun:test"
import {
  businessInitials,
  shoppingPosterFileName,
  shoppingQrPath,
} from "./shopping-code-qr"

describe("shopping code poster", () => {
  test("draws a QR code as one path of module runs", () => {
    const { path, size } = shoppingQrPath(
      `https://chat.ewatrade.com/s/${"a".repeat(43)}`,
    )
    expect(size).toBeGreaterThanOrEqual(29)
    // The top-left finder pattern starts with a 7-module dark run.
    expect(path.startsWith("M0 0h7v1h-7z")).toBe(true)
    expect(path).not.toContain("NaN")
  })

  test("initials and file names", () => {
    expect(businessInitials("Tolu’s Kitchen")).toBe("TK")
    expect(businessInitials("  ")).toBe("?")
    expect(shoppingPosterFileName("Tolu’s Kitchen", "image")).toBe(
      "tolu-s-kitchen-shopping-code.png",
    )
    expect(shoppingPosterFileName("Ẹ", "print")).toBe(
      "e-shopping-code-card.png",
    )
  })
})
