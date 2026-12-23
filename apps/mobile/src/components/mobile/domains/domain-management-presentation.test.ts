import { describe, expect, test } from "bun:test"
import {
  DOMAIN_CONNECTION_LABEL,
  DOMAIN_MANAGEMENT_COPY,
  DOMAIN_PAYMENT_LABEL,
  DOMAIN_REGISTRATION_LABEL,
  domainDisconnectMessage,
  resolveDomainBusinessId,
  shouldLoadDomainList,
  shouldLoadDomainOrder,
} from "./domain-management-presentation"

describe("domain management presentation", () => {
  test("uses the authenticated production business when no local business is active", () => {
    expect(resolveDomainBusinessId(null, "production-business")).toBe(
      "production-business",
    )
  })

  test("keeps the explicitly active local business when available", () => {
    expect(
      resolveDomainBusinessId("local-business", "production-business"),
    ).toBe("local-business")
  })

  test("returns null only when neither session provides a business", () => {
    expect(resolveDomainBusinessId(null, undefined)).toBeNull()
  })

  test("keeps the zero-domain choice hierarchy explicit", () => {
    expect(DOMAIN_MANAGEMENT_COPY.includedAddressTitle).toBe(
      "Free ẸwáTrade address",
    )
    expect(DOMAIN_MANAGEMENT_COPY.emptyTitle).toBe("No custom domain yet")
    expect(DOMAIN_MANAGEMENT_COPY.connectAction).toBe(
      "Connect a domain you own",
    )
  })

  test("does not read domain data without a resolved business", () => {
    expect(shouldLoadDomainList(null)).toBe(false)
    expect(shouldLoadDomainList("production-business")).toBe(true)
  })

  test("keeps existing domain controls and old order links read-only for payments", async () => {
    const source = await Bun.file(
      new URL("./domain-management-content.tsx", import.meta.url),
    ).text()
    expect(source).not.toMatch(
      /createCheckout|checkoutUrl|openURL|checkAvailability|registrantProfile|Go to payment/i,
    )
    for (const action of [
      "list",
      "connectExternal",
      "verifyConnection",
      "disconnect",
      "order",
    ]) {
      expect(source).toContain(`trpc.domains.${action}.`)
    }
  })

  test("loads order progress only with business scope and an order id", () => {
    expect(shouldLoadDomainOrder(null, "progress", "order-1")).toBe(false)
    expect(
      shouldLoadDomainOrder("production-business", "list", "order-1"),
    ).toBe(false)
    expect(shouldLoadDomainOrder("production-business", "progress", null)).toBe(
      false,
    )
    expect(
      shouldLoadDomainOrder("production-business", "progress", "order-1"),
    ).toBe(true)
  })

  test("labels every status in plain words", () => {
    for (const status of [
      "OWNERSHIP_PENDING",
      "DNS_CONFIGURING",
      "VERIFYING",
      "ACTIVE",
      "FAILED",
      "DISCONNECTED",
    ]) {
      expect(DOMAIN_CONNECTION_LABEL[status]).toBeString()
    }
    for (const status of [
      "CREATED",
      "PENDING",
      "PAID",
      "FAILED",
      "REFUND_PENDING",
      "REFUNDED",
    ]) {
      expect(DOMAIN_PAYMENT_LABEL[status]).toBeString()
    }
    for (const status of [
      "PENDING",
      "REGISTERING",
      "REGISTERED",
      "UNCERTAIN",
      "FAILED",
    ]) {
      expect(DOMAIN_REGISTRATION_LABEL[status]).toBeString()
    }
  })

  test("names what disconnecting keeps for bought and outside domains", () => {
    expect(
      domainDisconnectMessage({ hostname: "acme.com.ng", type: "MANAGED" }),
    ).toContain("You still own acme.com.ng")
    expect(
      domainDisconnectMessage({ hostname: "acme.com", type: "EXTERNAL" }),
    ).toContain("stays with the company you bought it from")
  })
})
