import { expect, test } from "bun:test"
import {
  defaultPhoneAlertPolicy,
  phoneAlertPolicyKey,
} from "@ewatrade/notifications/business-events"
import type { PrismaClient } from "../../generated/prisma/client"
import { businessPushTokenHash, pushBusinessAlerts } from "./business-alerts"

const tokens = [
  "ExponentPushToken[aaaaaaaaaa]",
  "ExponentPushToken[bbbbbbbbbb]",
]

function fakeDb(input: { policy?: object; alreadyClaimed?: string[] }) {
  const deliveries: Array<Record<string, unknown>> = []
  const updates: Array<{ ids: string[]; data: unknown }> = []
  const disabled: string[] = []
  const db = {
    systemConfiguration: {
      findUnique: async () =>
        input.policy
          ? { key: phoneAlertPolicyKey, value: input.policy, revision: 1 }
          : null,
    },
    businessActivityEvent: {
      findMany: async () => [
        {
          id: "evt1",
          tenantId: "t1",
          type: "inventory.out_of_stock",
          payload: {
            catalogItemId: "item",
            itemName: "Rice",
            quantity: 0,
            lowStockLevel: 5,
          },
          receipts: [{ id: "rcpt1", membership: { userId: "u1" } }],
        },
      ],
    },
    businessPushDevice: {
      findMany: async () =>
        tokens.map((token) => ({ token, userId: "u1", platform: "android" })),
      updateMany: async (args: { where: { token: { in: string[] } } }) => {
        disabled.push(...args.where.token.in)
        return { count: args.where.token.in.length }
      },
    },
    businessPushDelivery: {
      createManyAndReturn: async (args: {
        data: Array<Record<string, unknown>>
      }) =>
        args.data
          .filter(
            (row) =>
              !(input.alreadyClaimed ?? []).includes(row.tokenHash as string),
          )
          .map((row, index) => {
            const saved = { ...row, id: `d${index}` }
            deliveries.push(saved)
            return { id: saved.id, tokenHash: row.tokenHash }
          }),
      updateMany: async (args: {
        where: { id: { in: string[] } }
        data: unknown
      }) => {
        updates.push({ ids: args.where.id.in, data: args.data })
        return { count: args.where.id.in.length }
      },
    },
  }
  return {
    db: db as unknown as PrismaClient,
    deliveries,
    updates,
    disabled,
  }
}

test("push off logs SKIPPED rows and sends nothing", async () => {
  const { pushEnabled: _, ...policy } = defaultPhoneAlertPolicy()
  const fake = fakeDb({
    policy: { ...policy, revision: 1, pushEnabled: false },
  })
  let sends = 0
  const result = await pushBusinessAlerts(fake.db, ["evt1"], {
    send: async () => {
      sends++
      return { sent: 0, failed: 0, unregisteredTokens: [], outcomes: [] }
    },
  })
  expect(sends).toBe(0)
  expect(result).toEqual({ sent: 0, failed: 0, skipped: 2 })
  expect(fake.deliveries.map((row) => [row.status, row.skipReason])).toEqual([
    ["SKIPPED", "policy_push_off"],
    ["SKIPPED", "policy_push_off"],
  ])
})

test("push claims each device once, carries the business and records outcomes", async () => {
  const fake = fakeDb({
    alreadyClaimed: [businessPushTokenHash(tokens[0] as string)],
  })
  const sent: unknown[] = []
  const result = await pushBusinessAlerts(fake.db, ["evt1", "evt1"], {
    send: async (messages) => {
      sent.push(...messages)
      return {
        sent: 0,
        failed: 1,
        unregisteredTokens: [tokens[1] as string],
        outcomes: ["unregistered"],
      }
    },
  })
  // The first device was already claimed by an earlier attempt.
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({
    to: tokens[1],
    data: {
      url: "/catalog-item/item",
      type: "inventory.out_of_stock",
      eventId: "evt1",
      receiptId: "rcpt1",
      tenantId: "t1",
    },
  })
  expect(fake.deliveries[0]).toMatchObject({
    status: "FAILED",
    tenantId: "t1",
    userId: "u1",
    platform: "android",
  })
  expect(fake.deliveries[0]?.tokenHash).not.toBe(tokens[1])
  expect(fake.updates).toEqual([
    { ids: ["d0"], data: { status: "UNREGISTERED" } },
  ])
  expect(fake.disabled).toEqual([tokens[1] as string])
  expect(result).toEqual({ sent: 0, failed: 1, skipped: 0 })
})
