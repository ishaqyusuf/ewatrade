import type { Prisma } from "../../../generated/prisma/client"
import { connectedBankingRefusal } from "./errors"

export type ConnectedBankingActor = {
  tenantId: string
  actorUserId: string
  /** Membership role from the server-derived tenant context. */
  role: string
}

export const CONNECTED_BANKING_OWNER_ROLES = ["OWNER"] as const
export const CONNECTED_BANKING_FINANCE_ROLES = ["OWNER", "ADMIN"] as const

const normalized = (role: string) => role.trim().toUpperCase()

/** Fast check against the request's tenant context. */
export function assertConnectedBankingRole(
  actor: Pick<ConnectedBankingActor, "role">,
  allowed: readonly string[],
) {
  if (!allowed.includes(normalized(actor.role)))
    throw allowed.length === 1 && allowed[0] === "OWNER"
      ? connectedBankingRefusal.ownerOnly()
      : connectedBankingRefusal.financeOnly()
}

export async function lockConnectedBankingMembership(
  tx: Prisma.TransactionClient,
  actor: Pick<ConnectedBankingActor, "tenantId" | "actorUserId">,
) {
  // Lock the tenant before membership, as tenant deletion does.
  const rows = await tx.$queryRaw<Array<{ role: string }>>`
    SELECT m."role"::text AS "role" FROM "Membership" m
    JOIN LATERAL (
      SELECT 1 FROM "Tenant" t
      WHERE t."id"=m."tenantId" AND t."isActive"=true
        AND t."qaPurgeStartedAt" IS NULL
      FOR SHARE
    ) active_tenant ON true
    WHERE m."tenantId"=${actor.tenantId} AND m."userId"=${actor.actorUserId}
      AND m."status"='ACTIVE'
    FOR SHARE OF m`
  return rows[0]?.role
}

/** Fresh, locked authority read for every connection write. */
export async function lockConnectedBankingActor(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  allowed: readonly string[],
) {
  assertConnectedBankingRole(actor, allowed)
  const role = await lockConnectedBankingMembership(tx, actor)
  if (!role) throw connectedBankingRefusal.financeOnly()
  assertConnectedBankingRole({ role }, allowed)
}
