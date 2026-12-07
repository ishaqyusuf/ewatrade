import { describe, expect, test } from "bun:test"

import {
  resolveMobileEntryDestination,
  signInDestinationHref,
} from "./mobile-entry-routing"

describe("mobile entry routing", () => {
  test("routes the common login and explicit guest capability before any shell profile", () => {
    expect(
      resolveMobileEntryDestination({
        accessProfile: null,
        hasGuestCapability: false,
        hasSession: false,
        lastShell: null,
      }),
    ).toEqual({ kind: "login" })

    expect(
      resolveMobileEntryDestination({
        accessProfile: null,
        hasGuestCapability: true,
        hasSession: false,
        lastShell: "business",
      }),
    ).toEqual({ kind: "customer" })
  })

  test("routes refreshed Access Profiles without treating device preference as authority", () => {
    expect(
      resolveMobileEntryDestination({
        accessProfile: { hasBusinessAccess: true, hasCustomerHistory: false },
        hasGuestCapability: false,
        hasSession: true,
        lastShell: "customer",
      }),
    ).toEqual({ kind: "business" })

    expect(
      resolveMobileEntryDestination({
        accessProfile: { hasBusinessAccess: false, hasCustomerHistory: true },
        hasGuestCapability: false,
        hasSession: true,
        lastShell: "business",
      }),
    ).toEqual({ kind: "customer" })

    expect(
      resolveMobileEntryDestination({
        accessProfile: { hasBusinessAccess: true, hasCustomerHistory: true },
        hasGuestCapability: false,
        hasSession: true,
        lastShell: "customer",
      }),
    ).toEqual({ kind: "customer" })

    expect(
      resolveMobileEntryDestination({
        accessProfile: { hasBusinessAccess: true, hasCustomerHistory: true },
        hasGuestCapability: false,
        hasSession: true,
        lastShell: null,
      }),
    ).toEqual({ kind: "business" })

    expect(
      resolveMobileEntryDestination({
        accessProfile: { hasBusinessAccess: false, hasCustomerHistory: false },
        hasGuestCapability: false,
        hasSession: true,
        lastShell: "business",
      }),
    ).toEqual({ kind: "no-access" })
  })

  test("shoppers open their shops; a business opens them when chosen", () => {
    const route = (
      profile: {
        hasBusinessAccess: boolean
        hasCustomerHistory: boolean
        hasShops?: boolean
      },
      lastShell: "business" | "customer" | "shop" | null,
    ) =>
      resolveMobileEntryDestination({
        accessProfile: profile,
        hasGuestCapability: false,
        hasSession: true,
        lastShell,
      })
    const shopper = {
      hasBusinessAccess: false,
      hasCustomerHistory: false,
      hasShops: true,
    }
    expect(route(shopper, "business")).toEqual({ kind: "shop" })
    expect(route(shopper, null)).toEqual({ kind: "shop" })
    const owner = { ...shopper, hasBusinessAccess: true }
    expect(route(owner, "business")).toEqual({ kind: "business" })
    expect(route(owner, "shop")).toEqual({ kind: "shop" })
    const chatting = { ...shopper, hasCustomerHistory: true }
    expect(route(chatting, "customer")).toEqual({ kind: "customer" })
    expect(route(chatting, "shop")).toEqual({ kind: "shop" })
    expect(
      signInDestinationHref({
        accessProfile: owner,
        hasGuestCapability: false,
      }),
    ).toBeNull()
  })

  test("sends a fresh sign-in straight to its screen when the profile decides it", () => {
    const business = { hasBusinessAccess: true, hasCustomerHistory: false }
    expect(
      signInDestinationHref({
        accessProfile: business,
        hasGuestCapability: false,
      }),
    ).toBe("/dashboard")
    expect(
      signInDestinationHref({
        accessProfile: { ...business, setupPending: true },
        hasGuestCapability: false,
      }),
    ).toBe("/owner-setup")
    expect(
      signInDestinationHref({
        accessProfile: { hasBusinessAccess: false, hasCustomerHistory: false },
        hasGuestCapability: false,
      }),
    ).toBe("/no-access")
  })

  test("leaves guest, both-shell and unknown sign-ins to the start route", () => {
    const business = { hasBusinessAccess: true, hasCustomerHistory: false }
    expect(
      signInDestinationHref({
        accessProfile: business,
        hasGuestCapability: true,
      }),
    ).toBeNull()
    expect(
      signInDestinationHref({
        accessProfile: { hasBusinessAccess: true, hasCustomerHistory: true },
        hasGuestCapability: false,
      }),
    ).toBeNull()
    expect(
      signInDestinationHref({
        accessProfile: { hasBusinessAccess: false, hasCustomerHistory: true },
        hasGuestCapability: false,
      }),
    ).toBeNull()
    expect(
      signInDestinationHref({
        accessProfile: undefined,
        hasGuestCapability: false,
      }),
    ).toBeNull()
  })
})
