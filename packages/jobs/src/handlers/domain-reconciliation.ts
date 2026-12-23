import { prisma } from "@ewatrade/db/client"
import {
  completeDomainRegistration,
  disconnectLapsedManagedDomain,
  listDomainConnectionsForReconciliation,
  listDueManagedDomains,
  listStalledDomainRefunds,
  listUncertainDomainOrders,
  reconcileManagedDomain,
  touchDomainRefundRetry,
} from "@ewatrade/db/queries"
import { PaystackClient, createDomainProvider } from "@ewatrade/domains"
import { refundWorkerKey } from "./domain-refund-access"

import { domainConnectionVerificationHandler } from "./domain-connection-verification"

export type DomainReconciliationPayload = { limit?: number }

/** A refund request waits this long for Paystack's webhook before a retry. */
export const STALLED_REFUND_AFTER_MS = 30 * 60_000
/** The first request plus four retries; after that an operator takes over. */
export const MAX_REFUND_REQUESTS = 5

type RefundClient = Pick<PaystackClient, "refundTransaction">
type DbClient = Parameters<typeof touchDomainRefundRetry>[0]

/**
 * Re-sends refunds that never reached Paystack (the registration job's
 * request failed). A refund Paystack already holds sends a webhook, which
 * takes the order out of this list; a duplicate request is refused by
 * Paystack, so retrying never pays out twice.
 */
export async function retryStalledDomainRefunds(
  db: DbClient,
  paystack: RefundClient,
  input: { limit: number; now?: Date },
) {
  const olderThan = new Date(
    (input.now ?? new Date()).getTime() - STALLED_REFUND_AFTER_MS,
  )
  const orders = await listStalledDomainRefunds(db, {
    limit: input.limit,
    olderThan,
  })
  let retried = 0

  for (const order of orders) {
    if (order._count.events >= MAX_REFUND_REQUESTS) continue
    retried += 1
    await paystack
      .refundTransaction({
        amountMinor: order.amountMinor,
        currencyCode: order.currencyCode,
        reference: order.paymentReference,
      })
      .then(() =>
        touchDomainRefundRetry(db, { orderId: order.id, outcome: "requested" }),
      )
      .catch((error: unknown) =>
        touchDomainRefundRetry(db, {
          error: error instanceof Error ? error.message : "Refund failed",
          orderId: order.id,
          outcome: "failed",
        }),
      )
      .catch(() => null)
  }

  return retried
}

export async function domainReconciliationHandler(
  input: DomainReconciliationPayload,
  _attempt: number,
) {
  const limit = Math.min(input.limit ?? 100, 200)
  const connections = await listDomainConnectionsForReconciliation(prisma, {
    limit,
  })

  for (const connection of connections) {
    await domainConnectionVerificationHandler(
      { connectionId: connection.id },
      1,
    ).catch(() => null)
  }

  const uncertainOrders = await listUncertainDomainOrders(prisma, { limit })

  for (const order of uncertainOrders) {
    if (order.provider === "EXTERNAL") continue
    const attempt = order.operationAttempts[0]
    if (!attempt) continue
    const vercelProjectId = process.env.VERCEL_STOREFRONT_PROJECT_ID?.trim()
    if (!vercelProjectId) continue

    await createDomainProvider(order.provider)
      .getDomain(order.normalizedDomain)
      .then(async (providerState) => {
        if (providerState.status !== "active") return
        const responseMetadata =
          attempt.responseMetadata &&
          typeof attempt.responseMetadata === "object" &&
          !Array.isArray(attempt.responseMetadata)
            ? attempt.responseMetadata
            : {}

        await completeDomainRegistration(prisma, {
          attemptId: attempt.id,
          expiresAt: providerState.expiresAt,
          orderId: order.id,
          providerCustomerHandle:
            typeof responseMetadata.providerCustomerHandle === "string"
              ? responseMetadata.providerCustomerHandle
              : null,
          providerDomainId: providerState.providerDomainId,
          registeredAt: order.paidAt ?? new Date(),
          vercelProjectId,
        })
      })
      .catch(() => null)
  }

  const paystackSecretKey = refundWorkerKey()
  const retriedRefunds = paystackSecretKey
    ? await retryStalledDomainRefunds(
        prisma,
        new PaystackClient({ secretKey: paystackSecretKey }),
        { limit },
      )
    : 0

  const renewalWindow = new Date()
  renewalWindow.setDate(renewalWindow.getDate() + 45)
  const managedDomains = await listDueManagedDomains(prisma, {
    before: renewalWindow,
    limit,
  })

  for (const domain of managedDomains) {
    if (domain.provider === "EXTERNAL") continue

    await createDomainProvider(domain.provider)
      .getDomain(domain.hostname)
      .then(async (providerState) => {
        await reconcileManagedDomain(prisma, {
          expiresAt: providerState.expiresAt,
          managedDomainId: domain.id,
          providerDomainId: providerState.providerDomainId,
          providerStatus: providerState.status,
        })
        // Expired or transferred out: the free address takes over.
        await disconnectLapsedManagedDomain(prisma, {
          managedDomainId: domain.id,
        })
      })
      .catch(() => null)
  }

  return {
    checkedConnections: connections.length,
    checkedManagedDomains: managedDomains.length,
    checkedUncertainOrders: uncertainOrders.length,
    retriedRefunds,
  }
}
