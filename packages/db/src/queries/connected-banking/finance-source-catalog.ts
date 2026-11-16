import type { PrismaClient } from "../../../generated/prisma/client"
import {
  type ConnectedBankingActor,
  CONNECTED_BANKING_FINANCE_ROLES,
  assertConnectedBankingRole,
} from "./access"
import { connectedBankingRefusal } from "./errors"
import {
  connectedFinanceEnvironmentMatches,
  connectedFinanceTenantScope,
} from "./finance-source-link"

export async function listConnectedBankFinanceSources(
  db: PrismaClient,
  actor: ConnectedBankingActor,
  bookId: string,
) {
  assertConnectedBankingRole(actor, CONNECTED_BANKING_FINANCE_ROLES)
  const book = await db.financeBook.findFirst({
    where: {
      id: bookId,
      tenantId: actor.tenantId,
      tenant: connectedFinanceTenantScope(actor.actorUserId),
    },
    select: { id: true },
  })
  if (!book) throw connectedBankingRefusal.notFound()
  const connectionSelect = {
    id: true,
    connectionVersion: true,
    provider: true,
    environment: true,
    status: true,
  } as const
  const links = await db.connectedBankFinanceLink.findMany({
    where: {
      tenantId: actor.tenantId,
      bookId,
      activeAccountKey: { not: null },
    },
    select: {
      bankAccountId: true,
      revision: true,
      sourceFingerprint: true,
      connection: { select: connectionSelect },
    },
  })
  if (!links.length) return []
  const connections = await db.bankConnection.findMany({
    where: {
      tenantId: actor.tenantId,
      activeSourceSlot: { in: links.map((link) => link.sourceFingerprint) },
    },
    select: { ...connectionSelect, activeSourceSlot: true },
  })
  const bySource = new Map(
    connections.map((row) => [row.activeSourceSlot, row]),
  )
  return links.flatMap((link) => {
    if (!link.bankAccountId) return []
    const current = bySource.get(link.sourceFingerprint) ?? link.connection
    return [
      {
        bookId,
        accountId: link.bankAccountId,
        mappingRevision: link.revision,
        connectionId: current.id,
        connectionVersion: current.connectionVersion,
        provider: current.provider,
        environment: current.environment,
        status: current.status,
        available:
          current.status === "CONNECTED" &&
          connectedFinanceEnvironmentMatches(current.environment),
      },
    ]
  })
}
