import { createHash } from "node:crypto"
import {
  type PhoneAlertPolicy,
  type PhoneAlertPolicyWrite,
  businessAlertTypes,
  defaultPhoneAlertPolicy,
  parseStoredPhoneAlertPolicy,
  phoneAlertPolicyKey,
  phoneAlertPolicyWriteSchema,
} from "@ewatrade/notifications/business-events"
import type { PrismaClient } from "../../../generated/prisma/client"
import { runInOwnTransaction } from "../own-transaction"
import type { DbClient } from "../types"

export class PhoneAlertPolicyError extends Error {
  constructor(
    readonly code: "BAD_REQUEST" | "CONFLICT" | "UNAVAILABLE",
    message: string,
  ) {
    super(message)
  }
}

async function lockPhoneAlertPolicy(tx: DbClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(28410411)`
}

/** Strict read for Oversight: a damaged stored policy cannot be edited blind. */
export async function loadPhoneAlertPolicy(db: DbClient) {
  const row = await db.systemConfiguration.findUnique({
    where: { key: phoneAlertPolicyKey },
  })
  if (!row) return { policy: defaultPhoneAlertPolicy(), configured: false }
  const policy = parseStoredPhoneAlertPolicy(row.value)
  if (!policy || policy.revision !== row.revision)
    throw new PhoneAlertPolicyError(
      "UNAVAILABLE",
      "Phone alert settings are unavailable.",
    )
  return { policy, configured: true }
}

/**
 * Enforcement read: a missing, damaged or unreadable policy falls back to the
 * default (everything on), so alerts never stop silently.
 */
export async function phoneAlertPolicyForEnforcement(
  db: DbClient,
): Promise<PhoneAlertPolicy> {
  try {
    return (await loadPhoneAlertPolicy(db)).policy
  } catch {
    return defaultPhoneAlertPolicy()
  }
}

const auditSelect = {
  id: true,
  actorId: true,
  reason: true,
  revision: true,
  createdAt: true,
} as const

export async function readPhoneAlertPolicy(db: DbClient) {
  const state = await loadPhoneAlertPolicy(db)
  const [audit, paused] = await Promise.all([
    db.phoneAlertPolicyCommand.findMany({
      take: 20,
      orderBy: { revision: "desc" },
      select: auditSelect,
    }),
    state.policy.pausedTenantIds.length
      ? db.tenant.findMany({
          where: { id: { in: state.policy.pausedTenantIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
  ])
  const names = new Map<string, string>(
    paused.map((tenant): [string, string] => [tenant.id, tenant.name]),
  )
  return {
    policy: state.policy,
    configured: state.configured,
    audit,
    pausedBusinesses: state.policy.pausedTenantIds.map((tenantId) => ({
      tenantId,
      name: names.get(tenantId) ?? tenantId,
    })),
    knownTypes: [...businessAlertTypes],
  }
}

export async function savePhoneAlertPolicy(
  db: PrismaClient,
  input: PhoneAlertPolicyWrite & { actorId: string },
) {
  const { actorId, ...body } = input
  if (!actorId.trim() || actorId.length > 128)
    throw new PhoneAlertPolicyError("BAD_REQUEST", "Invalid actor.")
  const parsed = phoneAlertPolicyWriteSchema.safeParse(body)
  if (!parsed.success)
    throw new PhoneAlertPolicyError("BAD_REQUEST", "Invalid settings.")
  const write = parsed.data
  const digest = createHash("sha256")
    .update(JSON.stringify({ actorId, ...write }))
    .digest("hex")
  return runInOwnTransaction(db, async (tx) => {
    await lockPhoneAlertPolicy(tx)
    const replay = await tx.phoneAlertPolicyCommand.findUnique({
      where: { id: write.commandId },
    })
    if (replay) {
      if (replay.digest !== digest || replay.actorId !== actorId)
        throw new PhoneAlertPolicyError(
          "CONFLICT",
          "This command already has different settings.",
        )
      return readPhoneAlertPolicy(tx)
    }
    const prior = await loadPhoneAlertPolicy(tx)
    if (prior.policy.revision !== write.expectedRevision)
      throw new PhoneAlertPolicyError(
        "CONFLICT",
        "Settings changed. Review the latest settings before saving.",
      )
    const policy: PhoneAlertPolicy = {
      revision: write.expectedRevision + 1,
      enabled: write.enabled,
      pushEnabled: write.pushEnabled,
      types: write.types,
      pausedTenantIds: write.pausedTenantIds,
      pushUnitCostUsd: write.pushUnitCostUsd,
    }
    await tx.systemConfiguration.upsert({
      where: { key: phoneAlertPolicyKey },
      create: {
        key: phoneAlertPolicyKey,
        value: policy,
        revision: policy.revision,
      },
      update: { value: policy, revision: policy.revision },
    })
    await tx.phoneAlertPolicyCommand.create({
      data: {
        id: write.commandId,
        actorId,
        digest,
        reason: write.reason,
        revision: policy.revision,
        result: policy,
      },
    })
    return readPhoneAlertPolicy(tx)
  })
}
