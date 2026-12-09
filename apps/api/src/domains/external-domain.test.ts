import { describe, expect, test } from "bun:test"
import { toPublicError } from "@ewatrade/errors"
import { parseExternalDomain } from "./external-domain"

function publicMessage(value: string) {
  try {
    parseExternalDomain(value)
    return null
  } catch (error) {
    return toPublicError(error).message
  }
}

describe("connect your own domain", () => {
  test("accepts supported endings", () => {
    expect(parseExternalDomain(" MyBrand.com.ng ").normalizedDomain).toBe(
      "mybrand.com.ng",
    )
    expect(parseExternalDomain("mybrand.ng").normalizedDomain).toBe(
      "mybrand.ng",
    )
    expect(
      parseExternalDomain("https://WWW.MyBrandShop.ng/").normalizedDomain,
    ).toBe("www.mybrandshop.ng")
    expect(parseExternalDomain("www.mybrand.com").normalizedDomain).toBe(
      "www.mybrand.com",
    )
  })

  test("tells the owner why an address was refused", () => {
    expect(publicMessage("mybrand.org")).toBe(
      "Only .com.ng, .com and .ng domains can be connected.",
    )
    expect(publicMessage("")).toBe("Enter a domain name.")
  })
})
