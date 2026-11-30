import { expect, setDefaultTimeout, test } from "bun:test"
import {
  defaultPhoneAlertPolicy,
  phoneAlertPolicyKey,
} from "@ewatrade/notifications/business-events"
import { recordBusinessAlertInTransaction } from "../business-alerts"
import { phoneAlertAnalytics } from "./analytics"
import { readPhoneAlertPolicy } from "./policy"

setDefaultTimeout(120_000)
/**
 * Guarded: runs against the local QA database only
 * (`RUN_DATABASE_INTEGRATION_TESTS=1`). Policy changes happen inside a
 * transaction that is always rolled back, so the shared policy never changes.
 */
const check =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" ? test : test.skip

class Rollback extends Error {}

check("policy skips paused businesses and switched-off types", async () => {
  const { prisma } = await import("../../client")
  const store = await prisma.store.findFirst({
    where: { tenant: { dataClassification: "QA" } },
    select: { id: true, tenantId: true },
  })
  if (!store) throw new Error("No QA store in this database.")
  const alert = (action: string) => ({
    tenantId: store.tenantId,
    storeId: store.id,
    type: "inventory.low_stock" as const,
    source: { kind: "phone_alert_policy_test", id: store.id, action },
    payload: {
      catalogItemId: "item",
      itemName: "Policy test",
      quantity: 1,
      lowStockLevel: 2,
    },
  })
  const results: unknown[] = []
  await prisma
    .$transaction(async (tx) => {
      const policy = defaultPhoneAlertPolicy()
      const save = (value: object) =>
        tx.systemConfiguration.upsert({
          where: { key: phoneAlertPolicyKey },
          create: { key: phoneAlertPolicyKey, value, revision: 1 },
          update: { value, revision: 1 },
        })
      await save({ ...policy, revision: 1, pausedTenantIds: [store.tenantId] })
      results.push(await recordBusinessAlertInTransaction(tx, alert("paused")))
      await save({
        ...policy,
        revision: 1,
        types: { ...policy.types, "inventory.low_stock": false },
      })
      results.push(await recordBusinessAlertInTransaction(tx, alert("off")))
      await save({ ...policy, revision: 1, enabled: false })
      results.push(await recordBusinessAlertInTransaction(tx, alert("all")))
      await save({ ...policy, revision: 1 })
      results.push(await recordBusinessAlertInTransaction(tx, alert("on")))
      throw new Rollback()
    })
    .catch((error) => {
      if (!(error instanceof Rollback)) throw error
    })
  expect(results.slice(0, 3)).toEqual([
    { eventId: null, replay: false, recipients: 0, skipped: "tenant_paused" },
    { eventId: null, replay: false, recipients: 0, skipped: "type_off" },
    { eventId: null, replay: false, recipients: 0, skipped: "policy_disabled" },
  ])
  expect(results[3]).toMatchObject({ replay: false, skipped: null })
})

check("Oversight reads return exactly the contract fields", async () => {
  const { prisma } = await import("../../client")
  const read = await readPhoneAlertPolicy(prisma)
  expect(Object.keys(read).sort()).toEqual(
    ["audit", "configured", "knownTypes", "pausedBusinesses", "policy"].sort(),
  )
  expect(Object.keys(read.policy).sort()).toEqual(
    [
      "enabled",
      "pausedTenantIds",
      "pushEnabled",
      "pushUnitCostUsd",
      "revision",
      "types",
    ].sort(),
  )
  const analytics = await phoneAlertAnalytics(prisma, 30)
  expect(analytics.daily).toHaveLength(30)
  expect(Object.keys(analytics.totals)).toHaveLength(8)
})
