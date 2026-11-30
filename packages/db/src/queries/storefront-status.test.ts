import { describe, expect, test } from "bun:test"

import {
  type StorefrontStatusRows,
  deriveStorefrontStatus,
  readStorefrontStatus,
} from "./storefront-status"

const release = {
  draftRevision: 4,
  createdAt: new Date("2026-11-12T10:00:00Z"),
  templateKey: "catalog-v4",
  templateVersion: "2.0.0",
}
const site = (
  overrides: Partial<NonNullable<StorefrontStatusRows["site"]>> = {},
): StorefrontStatusRows["site"] => ({
  id: "site1",
  activeReleaseId: "rel1",
  status: "PUBLISHED",
  draftRevision: 4,
  store: { name: "Ade Stores", status: "ACTIVE" },
  activeRelease: release,
  ...overrides,
})
const rows = (
  overrides: Partial<StorefrontStatusRows> = {},
): StorefrontStatusRows => ({
  site: site(),
  domains: [],
  orders: 0,
  requests: 0,
  ...overrides,
})

describe("deriveStorefrontStatus", () => {
  test("no Site: set up", () => {
    const status = deriveStorefrontStatus(rows({ site: null }))
    expect(status.state).toBe("none")
    expect(status.nextAction).toBe("set_up")
    expect(status.publishedAt).toBeNull()
    expect(status.template).toBeNull()
  })

  test("never published draft: publish, not set up", () => {
    const status = deriveStorefrontStatus(
      rows({ site: site({ status: "DRAFT", activeRelease: null }) }),
    )
    expect(status.state).toBe("draft")
    expect(status.nextAction).toBe("publish")
    expect(status.unpublishedChanges).toBe(false)
  })

  test("published release in an inactive Store: paused", () => {
    const status = deriveStorefrontStatus(
      rows({ site: site({ store: { name: "Ade", status: "PAUSED" } }) }),
    )
    expect(status.state).toBe("paused")
    expect(status.nextAction).toBe("unpause")
  })

  test("live with a saved draft ahead of the release: publish changes", () => {
    const status = deriveStorefrontStatus(
      rows({ site: site({ draftRevision: 6 }) }),
    )
    expect(status.state).toBe("live")
    expect(status.unpublishedChanges).toBe(true)
    expect(status.nextAction).toBe("publish_changes")
  })

  test("live and current: share, with release facts", () => {
    const status = deriveStorefrontStatus(rows({ orders: 2, requests: 1 }))
    expect(status.state).toBe("live")
    expect(status.nextAction).toBe("share")
    expect(status.publishedAt).toEqual(release.createdAt)
    expect(status.template).toEqual({ key: "catalog-v4", version: "2.0.0" })
    expect(status.waiting).toEqual({ orders: 2, requests: 1 })
    expect(status.site).toEqual({
      id: "site1",
      draftRevision: 4,
      activeReleaseId: "rel1",
    })
  })

  test("active custom domain wins and hides pending ones", () => {
    const status = deriveStorefrontStatus(
      rows({
        domains: [
          { id: "d1", hostname: "ade.ng", status: "ACTIVE", isPrimary: true },
          { id: "d2", hostname: "ade.com", status: "FAILED", isPrimary: false },
        ],
      }),
    )
    expect(status.customDomain).toBe("ade.ng")
    expect(status.pendingDomain).toBeNull()
    expect(status.nextAction).toBe("share")
  })

  test("failed domain without an active one: fix domain while live", () => {
    const status = deriveStorefrontStatus(
      rows({
        domains: [
          { id: "d2", hostname: "ade.com", status: "FAILED", isPrimary: true },
        ],
      }),
    )
    expect(status.customDomain).toBeNull()
    expect(status.pendingDomain).toEqual({
      hostname: "ade.com",
      status: "FAILED",
    })
    expect(status.nextAction).toBe("fix_domain")
  })

  test("publishing outranks a failed domain", () => {
    const status = deriveStorefrontStatus(
      rows({
        site: site({ status: "DRAFT", activeRelease: null }),
        domains: [
          { id: "d2", hostname: "ade.com", status: "FAILED", isPrimary: true },
        ],
      }),
    )
    expect(status.nextAction).toBe("publish")
  })
})

describe("readStorefrontStatus", () => {
  test("skips domain and request reads when they cannot apply", async () => {
    const calls: string[] = []
    const db = {
      site: {
        findFirst: async () => {
          calls.push("site")
          return site()
        },
      },
      domainConnection: {
        findMany: async () => {
          calls.push("domains")
          return []
        },
      },
      storefrontOrderRequest: {
        count: async () => {
          calls.push("orders")
          return 0
        },
      },
      storefrontServiceRequestContext: {
        count: async () => {
          calls.push("requests")
          return 0
        },
      },
    } as unknown as Parameters<typeof readStorefrontStatus>[0]
    const status = await readStorefrontStatus(db, {
      tenantId: "t1",
      storeIds: [],
      domainsEnabled: false,
    })
    expect(calls).toEqual(["site"])
    expect(status.state).toBe("live")
  })
})
