import { expect, test } from "bun:test"
import { createCallerFactory, createTRPCRouter } from "../init"
import { shoppingRouter } from "./shopping"

const router = createTRPCRouter({ shopping: shoppingRouter })

function caller(membership: {
  role: string
  status?: string
  shoppingTrips: boolean
  enabled: boolean | null
}) {
  const tripReads: unknown[] = []
  const db = {
    membership: {
      findFirst: async () => ({
        id: "membership",
        userId: "actor",
        role: membership.role,
        status: membership.status ?? "ACTIVE",
        shoppingTrips: membership.shoppingTrips,
        tenant: {
          isActive: true,
          shoppingSetting:
            membership.enabled === null
              ? null
              : { enabled: membership.enabled },
        },
      }),
    },
    shoppingTrip: {
      findMany: async (input: unknown) => {
        tripReads.push(input)
        return []
      },
    },
    user: { findMany: async () => [] },
  }
  return {
    tripReads,
    caller: createCallerFactory(router)({
      db,
      session: {
        session: { id: "session", token: "inert" },
        user: { id: "actor" },
      },
      tenantContext: {
        tenant: {
          id: "tenant",
          name: "Ada Stores",
          slug: "ada",
          currencyCode: "NGN",
          dataClassification: "LIVE",
          qaPurgeStartedAt: null,
        },
        membership: { id: "membership", role: membership.role },
        activeStore: null,
        stores: [],
      },
      qaSessionScope: null,
    } as never),
  }
}

async function refusal(run: () => Promise<unknown>) {
  try {
    await run()
  } catch (error) {
    const shape = error as {
      code: string
      cause?: { cause?: { code?: string } }
    }
    return { code: shape.code, shoppingCode: shape.cause?.cause?.code }
  }
  throw new Error("Expected a refusal")
}

test("business switch off refuses every Shopping call, even for the owner", async () => {
  for (const enabled of [null, false]) {
    const { caller: api, tripReads } = caller({
      role: "OWNER",
      shoppingTrips: false,
      enabled,
    })
    expect(await refusal(() => api.shopping.trips.list())).toEqual({
      code: "PRECONDITION_FAILED",
      shoppingCode: "SHOPPING_NOT_ENABLED",
    })
    expect(tripReads).toHaveLength(0)
  }
})

test("a member without shopping.trips is refused; the permission alone is enough", async () => {
  const cashier = caller({
    role: "CASHIER",
    shoppingTrips: false,
    enabled: true,
  })
  expect(await refusal(() => cashier.caller.shopping.trips.list())).toEqual({
    code: "FORBIDDEN",
    shoppingCode: "SHOPPING_FORBIDDEN",
  })
  const runner = caller({ role: "MEMBER", shoppingTrips: true, enabled: true })
  expect(await runner.caller.shopping.trips.list()).toEqual({
    trips: [],
    nextCursor: null,
  })
  // A runner only ever sees their own trips.
  expect(runner.tripReads[0]).toMatchObject({
    where: { tenantId: "tenant", shopperUserId: "actor" },
  })
})

test("a suspended membership is refused", async () => {
  const { caller: api } = caller({
    role: "MEMBER",
    status: "SUSPENDED",
    shoppingTrips: true,
    enabled: true,
  })
  expect((await refusal(() => api.shopping.trips.list())).code).toBe(
    "FORBIDDEN",
  )
})

test("access never refuses and reports the switch and permission", async () => {
  const off = caller({ role: "MEMBER", shoppingTrips: true, enabled: false })
  expect(await off.caller.shopping.access()).toMatchObject({
    enabled: false,
    canRecord: false,
    canManage: false,
    permission: "shopping.trips",
  })
  const owner = caller({ role: "OWNER", shoppingTrips: false, enabled: true })
  expect(await owner.caller.shopping.access()).toMatchObject({
    enabled: true,
    canRecord: true,
    canManage: true,
  })
})

test("only owners and admins can switch Shopping on", async () => {
  const runner = caller({ role: "MEMBER", shoppingTrips: true, enabled: false })
  expect(
    await refusal(() =>
      runner.caller.shopping.settings.setEnabled({ enabled: true }),
    ),
  ).toEqual({ code: "FORBIDDEN", shoppingCode: "SHOPPING_OWNER_ONLY" })
})

test("a runner with shopping.trips cannot see or reissue the access code, or list people", async () => {
  const runner = caller({ role: "MEMBER", shoppingTrips: true, enabled: true })
  for (const run of [
    () => runner.caller.shopping.codes.current(),
    () => runner.caller.shopping.codes.reissue(),
    () => runner.caller.shopping.people.list(),
  ])
    expect(await refusal(run)).toEqual({
      code: "FORBIDDEN",
      shoppingCode: "SHOPPING_OWNER_ONLY",
    })
})
