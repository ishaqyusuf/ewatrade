import { describe, expect, test } from "bun:test"
import {
  BUSINESS_LOGO_ASSETS,
  businessInitials,
  businessLogoAssetPath,
  businessLogoGroupFor,
  businessLogoLayoutFor,
  isBusinessLogoAssetName,
  normalizeLogoHex,
  publicBusinessLogo,
  readableOnLogoColor,
  recommendedLogoPalettes,
} from "./business-logo"

describe("business logo vocabulary", () => {
  test("asset names are unique and recognised", () => {
    const names = BUSINESS_LOGO_ASSETS.map((asset) => asset.name)
    expect(new Set(names).size).toBe(names.length)
    expect(isBusinessLogoAssetName("favicon.ico")).toBe(true)
    expect(isBusinessLogoAssetName("../secret.png")).toBe(false)
  })

  test("asset paths reject unsafe ids", () => {
    expect(businessLogoAssetPath("cmabc12345xyz", "logo.png")).toBe(
      "/api/brand/logos/cmabc12345xyz/logo.png",
    )
    expect(() => businessLogoAssetPath("../x", "logo.png")).toThrow()
    expect(() => businessLogoAssetPath("ABC12345678", "logo.png")).toThrow()
  })

  test("public logo uses the square mark and both favicon forms", () => {
    const logo = publicBusinessLogo({
      id: "cmabc12345xyz",
      layout: "wordmark",
      width: 900,
      height: 300,
    })
    expect(logo.layout).toBe("wordmark")
    expect(logo.markSrc.endsWith("/mark-192.png")).toBe(true)
    expect(logo.faviconIcoSrc.endsWith("/favicon.ico")).toBe(true)
  })

  test("layout switches to wordmark for wide artwork", () => {
    expect(businessLogoLayoutFor(1000, 1000)).toBe("mark")
    expect(businessLogoLayoutFor(1000, 600)).toBe("wordmark")
  })

  test("initials and colours", () => {
    expect(businessInitials("Jawdah Farms")).toBe("JF")
    expect(businessInitials("Ẹwá")).toBe("ẸW")
    expect(businessInitials("!!!")).toBe("?")
    expect(normalizeLogoHex("#ABC")).toBe("#aabbcc")
    expect(normalizeLogoHex("2f6b3a")).toBe("#2f6b3a")
    expect(normalizeLogoHex("red")).toBeNull()
    expect(readableOnLogoColor("#151b28")).toBe("#ffffff")
    expect(readableOnLogoColor("#f2c14e")).toBe("#151b28")
  })

  test("palettes follow the business type group", () => {
    expect(businessLogoGroupFor(["poultry"])?.key).toBe("farm")
    expect(businessLogoGroupFor(["unknown"])).toBeNull()
    expect(recommendedLogoPalettes("farm")[0]?.name).toBe("Field green")
    expect(recommendedLogoPalettes(null)).toHaveLength(3)
    expect(recommendedLogoPalettes("nope")[0]?.key).toBe("midnight")
  })
})
