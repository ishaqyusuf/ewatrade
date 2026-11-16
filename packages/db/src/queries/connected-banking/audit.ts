import type { Prisma } from "../../../generated/prisma/client"
import { recordBusinessActivityInTransaction } from "../business-activity/record"

export type BankConnectionAuditAction =
  | "started"
  | "replaced"
  | "connected"
  | "verification_failed"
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
    actorUserId: string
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
    actor: { kind: "staff", userId: input.actorUserId },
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
