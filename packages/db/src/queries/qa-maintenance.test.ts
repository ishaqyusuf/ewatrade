import { afterEach, describe, expect, test } from "bun:test"
import type { PrismaClient } from "../../generated/prisma/client"
import {
  QaPurgeBankConnectionError,
  configuredQaDomainForEmail,
  deleteQaTenant,
} from "./qa-maintenance"

const original = process.env.EMAIL_QA_DOMAIN_ROUTES

afterEach(() => {
  if (original === undefined) process.env.EMAIL_QA_DOMAIN_ROUTES = undefined
  else process.env.EMAIL_QA_DOMAIN_ROUTES = original
})

describe("EwaTrade QA tenant classification", () => {
  test("classifies only configured owner domains", () => {
    process.env.EMAIL_QA_DOMAIN_ROUTES = '{"ewa.test":"tester@example.com"}'
    expect(configuredQaDomainForEmail("owner@ewa.test")).toBe("ewa.test")
    expect(configuredQaDomainForEmail("owner@example.com")).toBeNull()
  })
})

test("QA purge removes its checklist and preserves provider connection history", async () => {
  const deleted: Array<{ table: string; where: unknown }> = []
  let hasBankConnection = true
  let keepsShopping = false
  const tx = {
    $queryRaw: async () => [{ id: "qa-business" }],
    bankConnection: {
      findFirst: async () => (hasBankConnection ? { id: "bank" } : null),
    },
    catalogPhotoAsset: {
      count: async () => 0,
      deleteMany: async () => {},
    },
    catalogPhotoDerivative: { count: async () => 0 },
    bankConnectionSetup: {
      deleteMany: async ({ where }: { where: unknown }) =>
        deleted.push({ table: "bankConnectionSetup", where }),
    },
    tenant: {
      findFirst: async () => (keepsShopping ? { id: "qa-business" } : null),
      delete: async ({ where }: { where: unknown }) =>
        deleted.push({ table: "tenant", where }),
    },
  }
  const db = {
    membership: { findMany: async () => [] },
    $transaction: async (action: (client: typeof tx) => unknown) => action(tx),
    user: { deleteMany: async () => {} },
  } as unknown as PrismaClient

  await expect(deleteQaTenant(db, "qa-business")).rejects.toBeInstanceOf(
    QaPurgeBankConnectionError,
  )
  expect(deleted).toEqual([])

  hasBankConnection = false
  // Shopping errand data (Preview field test) is never purged.
  keepsShopping = true
  await expect(deleteQaTenant(db, "qa-business")).rejects.toThrow(
    "Shopping data keeps this QA business out of purges.",
  )
  expect(deleted).toEqual([])

  keepsShopping = false
  await deleteQaTenant(db, "qa-business")
  expect(deleted).toEqual([
    { table: "bankConnectionSetup", where: { tenantId: "qa-business" } },
    {
      table: "tenant",
      where: {
        id: "qa-business",
        dataClassification: "QA",
        qaPurgeStartedAt: { not: null },
      },
    },
  ])
})
