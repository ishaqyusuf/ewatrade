import { expect, test } from "bun:test"
import { createCallerFactory } from "../init"
import { tenantRouter } from "./tenant"

test("business list carries each business's canonical country", async () => {
  const reads: unknown[] = []
  const caller = createCallerFactory(tenantRouter)({
    db: {
      user: { findUnique: async () => ({ ageBand: "ADULT" }) },
      membership: {
        findMany: async (args: { select: unknown }) => {
          reads.push(args.select)
          return [
            {
              role: "OWNER",
              tenant: {
                activeLogo: { id: "clogo123456789", state: "ACTIVE" },
                countryCode: null,
                currencyCode: "NGN",
                id: "store-country",
                name: "Ada Foods",
                slug: "ada-foods",
                stores: [{ countryCode: null }, { countryCode: "gh" }],
              },
            },
            {
              role: "MANAGER",
              tenant: {
                activeLogo: null,
                countryCode: null,
                currencyCode: "NGN",
                id: "no-country",
                name: "Bisi Wares",
                slug: "bisi-wares",
                stores: [],
              },
            },
          ]
        },
      },
    },
    requestHeaders: new Headers(),
    session: {
      session: { id: "session", token: "inert" },
      user: { id: "owner" },
    },
  } as never)

  expect(
    (await caller.businesses()).map((business) => [
      business.id,
      business.countryCode,
      business.logoMarkPath,
    ]),
  ).toEqual([
    ["store-country", "GH", "/api/brand/logos/clogo123456789/mark-192.png"],
    ["no-country", null, null],
  ])
  // Archived Stores never decide the country.
  expect(reads[0]).toMatchObject({
    tenant: {
      select: {
        activeLogo: { select: { id: true, state: true } },
        countryCode: true,
        stores: { where: { status: { not: "ARCHIVED" } } },
      },
    },
  })
})
