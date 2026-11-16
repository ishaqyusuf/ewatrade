import type { PrismaClient } from "../../../generated/prisma/client"
import { runInOwnTransaction } from "../own-transaction"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  CONNECTED_BANKING_OWNER_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
  lockConnectedBankingActor,
} from "./access"
import { ConnectedBankingDomainError } from "./errors"

/** Guided setup step keys. The dashboard uses these exact strings. */
export const CONNECTED_BANKING_SETUP_STEPS = {
  KUDA: [
    "registered",
    "tier3",
    "web_login",
    "api_access_requested",
    "api_key_generated",
  ],
  MONNIFY: [
    "registered",
    "compliance_approved",
    "disbursement_enabled",
    "api_keys_copied",
    "ip_allowlisted",
  ],
} as const satisfies Record<"KUDA" | "MONNIFY", readonly string[]>

export type ConnectedBankingSetupProvider =
  keyof typeof CONNECTED_BANKING_SETUP_STEPS
export const NOT_ELIGIBLE_REASON_MAX = 500

export type BankConnectionSetupView = {
  provider: ConnectedBankingSetupProvider
  steps: readonly string[]
  completedSteps: string[]
  notEligibleReason: string | null
  notEligibleAt: Date | null
  updatedAt: Date | null
}

type SetupRow = {
  provider: ConnectedBankingSetupProvider
  completedSteps: string[]
  notEligibleReason: string | null
  notEligibleAt: Date | null
  updatedAt: Date
}

function view(
  provider: ConnectedBankingSetupProvider,
  row: SetupRow | null | undefined,
): BankConnectionSetupView {
  const steps = CONNECTED_BANKING_SETUP_STEPS[provider]
  const done = new Set(row?.completedSteps ?? [])
  return {
    provider,
    steps,
    // Canonical order; unknown legacy keys are dropped from the view.
    completedSteps: steps.filter((step) => done.has(step)),
    notEligibleReason: row?.notEligibleReason ?? null,
    notEligibleAt: row?.notEligibleAt ?? null,
    updatedAt: row?.updatedAt ?? null,
  }
}

const setupSelect = {
  provider: true,
  completedSteps: true,
  notEligibleReason: true,
  notEligibleAt: true,
  updatedAt: true,
} as const

export function assertSetupStep(
  provider: ConnectedBankingSetupProvider,
  step: string,
) {
  if (
    !(CONNECTED_BANKING_SETUP_STEPS[provider] as readonly string[]).includes(
      step,
    )
  )
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "This setup step is not part of the provider checklist.",
    )
}

/** Replaces C0 control characters and DEL with spaces. */
export const withoutControlCharacters = (value: string) =>
  Array.from(value, (character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127 ? " " : character
  }).join("")

export function normalizeNotEligibleReason(reason: string) {
  const value = withoutControlCharacters(reason).replace(/\s+/g, " ").trim()
  if (!value || value.length > NOT_ELIGIBLE_REASON_MAX)
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      `Describe why in 1 to ${NOT_ELIGIBLE_REASON_MAX} characters.`,
    )
  return value
}

export async function getSetupProgress(
  db: PrismaClient,
  actor: ConnectedBankingActor,
) {
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  const rows = await db.bankConnectionSetup.findMany({
    where: { tenantId: actor.tenantId },
    select: setupSelect,
  })
  return (["KUDA", "MONNIFY"] as const).map((provider) =>
    view(
      provider,
      rows.find((row) => row.provider === provider),
    ),
  )
}

async function changeSetup(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  provider: ConnectedBankingSetupProvider,
  allowed: readonly string[],
  change: (current: SetupRow | null) => {
    completedSteps?: string[]
    notEligibleReason?: string | null
    notEligibleAt?: Date | null
  } | null,
) {
  return runInOwnTransaction(db, async (tx) => {
    await lockConnectedBankingActor(tx, actor, allowed)
    // Serialize first writes even when the checklist row does not exist yet.
    const lockKey = JSON.stringify([
      "connected-banking-setup",
      actor.tenantId,
      provider,
    ])
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`
    const current = await tx.bankConnectionSetup.findUnique({
      where: { tenantId_provider: { tenantId: actor.tenantId, provider } },
      select: setupSelect,
    })
    const next = change(current)
    // Idempotent: an unchanged request writes nothing.
    if (!next) return view(provider, current)
    const saved = await tx.bankConnectionSetup.upsert({
      where: { tenantId_provider: { tenantId: actor.tenantId, provider } },
      create: {
        tenantId: actor.tenantId,
        provider,
        completedSteps: next.completedSteps ?? [],
        notEligibleReason: next.notEligibleReason ?? null,
        notEligibleAt: next.notEligibleAt ?? null,
        updatedByUserId: actor.actorUserId,
      },
      update: { ...next, updatedByUserId: actor.actorUserId },
      select: setupSelect,
    })
    return view(provider, saved)
  })
}

/** Marks or clears one checklist step. Saving the same state again is a no-op. */
export function saveSetupStep(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    provider: ConnectedBankingSetupProvider
    step: string
    completed: boolean
  },
) {
  assertSetupStep(input.provider, input.step)
  return changeSetup(
    db,
    input,
    input.provider,
    CONNECTED_BANKING_FINANCE_ROLES,
    (current) => {
      const done = new Set(current?.completedSteps ?? [])
      if (done.has(input.step) === input.completed) return null
      if (input.completed) done.add(input.step)
      else done.delete(input.step)
      return {
        completedSteps: CONNECTED_BANKING_SETUP_STEPS[input.provider].filter(
          (step) => done.has(step),
        ),
      }
    },
  )
}

export function markNotEligible(
  db: PrismaClient,
  input: ConnectedBankingActor & {
    provider: ConnectedBankingSetupProvider
    reason: string
    now?: Date
  },
) {
  const reason = normalizeNotEligibleReason(input.reason)
  return changeSetup(
    db,
    input,
    input.provider,
    CONNECTED_BANKING_OWNER_ROLES,
    (current) =>
      current?.notEligibleReason === reason && current.notEligibleAt
        ? null
        : { notEligibleReason: reason, notEligibleAt: input.now ?? new Date() },
  )
}

export function clearNotEligible(
  db: PrismaClient,
  input: ConnectedBankingActor & { provider: ConnectedBankingSetupProvider },
) {
  return changeSetup(
    db,
    input,
    input.provider,
    CONNECTED_BANKING_OWNER_ROLES,
    (current) =>
      !current?.notEligibleAt && !current?.notEligibleReason
        ? null
        : { notEligibleReason: null, notEligibleAt: null },
  )
}
