import type { PrismaClient } from "@ewatrade/db"
import { createConnectedBankingProvider } from "@ewatrade/payments/connected-banking"
import { z } from "zod"
import { createConnectedPayoutService } from "./connected-payout-service"

const minorString = z.string().regex(/^(0|[1-9]\d{0,17})$/)
const approvedTariff = z
  .object({
    tenantId: z.string().min(1).max(128),
    connectionId: z.string().min(1).max(128),
    connectionVersion: z.number().int().positive(),
    provider: z.enum(["KUDA", "MONNIFY"]),
    environment: z.enum(["TEST", "LIVE"]),
    bankCode: z.string().min(1).max(16),
    minimumAmountMinor: minorString,
    maximumAmountMinor: minorString,
    maximumFeeMinor: minorString,
    expiresAt: z.string().datetime({ offset: true }),
    evidenceId: z.string().min(1).max(128),
  })
  .strict()

function approvedTariffs() {
  const raw = process.env.CONNECTED_BANKING_PAYOUT_APPROVED_TARIFFS
  if (!raw || raw.length > 32_768) return []
  try {
    const rules = z.array(approvedTariff).max(128).safeParse(JSON.parse(raw))
    return rules.success ? rules.data : []
  } catch {
    return []
  }
}

export function canUseRuntimeConnectedPayout(scope: {
  tenantId: string
  connectionId: string
  connectionVersion: number
  provider: "KUDA" | "MONNIFY"
  environment: "TEST" | "LIVE"
}) {
  return approvedTariffs().some(
    (rule) =>
      rule.tenantId === scope.tenantId &&
      rule.connectionId === scope.connectionId &&
      rule.connectionVersion === scope.connectionVersion &&
      rule.provider === scope.provider &&
      rule.environment === scope.environment &&
      new Date(rule.expiresAt).getTime() > Date.now(),
  )
}

export function createRuntimeConnectedPayoutService(
  db: PrismaClient,
  options?: { providerTimeoutMs: number; retryUnauthorizedRead: boolean },
) {
  return createConnectedPayoutService({
    db,
    ...options,
    createProvider: createConnectedBankingProvider,
    executionPolicy: {
      isApprovedForExecution: canUseRuntimeConnectedPayout,
      async quoteFeeLimit(scope) {
        const matching = approvedTariffs().filter(
          (rule) =>
            rule.tenantId === scope.tenantId &&
            rule.connectionId === scope.connectionId &&
            rule.connectionVersion === scope.connectionVersion &&
            rule.provider === scope.provider &&
            rule.environment === scope.environment &&
            rule.bankCode === scope.bankCode &&
            new Date(rule.expiresAt).getTime() > Date.now() &&
            BigInt(rule.minimumAmountMinor) <= scope.amountMinor &&
            scope.amountMinor <= BigInt(rule.maximumAmountMinor),
        )
        if (matching.length !== 1) return null
        const [rule] = matching
        if (!rule) return null
        return {
          maximumMinor: BigInt(rule.maximumFeeMinor),
          expiresAt: new Date(rule.expiresAt),
        }
      },
    },
  })
}
