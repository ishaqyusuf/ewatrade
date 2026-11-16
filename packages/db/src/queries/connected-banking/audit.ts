import type { Prisma } from "../../../generated/prisma/client"
import { recordBusinessActivityInTransaction } from "../business-activity/record"

export type BankConnectionAuditAction =
  | "started"
  | "replaced"
  | "connected"
  | "verification_failed"
  | "paused"
  | "disconnected"

export type ConnectedBankingOrigin =
  | "dashboard"
  | "native"
  | "assistant"
  | "system"
  | "unknown"

/** Lifecycle audit committed with the change. Never pass credentials or raw source ids. */
export function recordBankConnectionActivity(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    actorUserId: string | null
    origin: ConnectedBankingOrigin
    connectionId: string
    provider: "KUDA" | "MONNIFY"
    environment: "TEST" | "LIVE"
    action: BankConnectionAuditAction
    connectionVersion: number
    accountNumberSuffix: string | null
    errorCode: string | null
    occurredAt: Date
  },
) {
  return recordBusinessActivityInTransaction(tx, {
    tenantId: input.tenantId,
    type: "settings.bank_connection_changed",
    source: {
      kind: "bank_connection",
      id: input.connectionId,
      action: input.action,
      version: String(input.connectionVersion),
    },
    actor: input.actorUserId
      ? { kind: "staff", userId: input.actorUserId }
      : { kind: "system" },
    origin: { channel: input.origin },
    occurredAt: input.occurredAt.toISOString(),
    payload: {
      connectionId: input.connectionId,
      provider: input.provider,
      environment: input.environment,
      action: input.action,
      connectionVersion: input.connectionVersion,
      accountNumberSuffix: input.accountNumberSuffix,
      errorCode: input.errorCode,
    },
  })
}

export function recordConnectedStatementActivity(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    connectionId: string
    leaseId: string
    provider: "KUDA" | "MONNIFY"
    count: number
    occurredAt: Date
  },
) {
  return recordBusinessActivityInTransaction(tx, {
    tenantId: input.tenantId,
    type: "settings.bank_statement_imported",
    source: {
      kind: "bank_connection",
      id: input.connectionId,
      action: "statement_imported",
      version: input.leaseId,
    },
    actor: { kind: "system" },
    origin: { channel: "system" },
    occurredAt: input.occurredAt.toISOString(),
    payload: { provider: input.provider, count: input.count },
  })
}

export function recordConnectedPayoutResultActivity(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string
    payoutId: string
    provider: "KUDA" | "MONNIFY"
    result: "PAID" | "FAILED" | "RETURNED"
    occurredAt: Date
  },
) {
  return recordBusinessActivityInTransaction(tx, {
    tenantId: input.tenantId,
    type: "settings.bank_payout_result",
    source: {
      kind: "bank_payout",
      id: input.payoutId,
      action: input.result.toLowerCase(),
    },
    actor: { kind: "system" },
    origin: { channel: "system" },
    occurredAt: input.occurredAt.toISOString(),
    payload: { provider: input.provider, result: input.result },
  })
}
