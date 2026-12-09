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
  })

  test("tells the owner why an address was refused", () => {
    expect(publicMessage("www.mybrandshop.ng")).toBe(
      "Only .com.ng and .com domains are currently supported.",
    )
    expect(publicMessage("")).toBe("Enter a domain name.")
  })
})
