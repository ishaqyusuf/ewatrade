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

/** Fresh, locked authority read for every connection write. */
export async function lockConnectedBankingActor(
  tx: Prisma.TransactionClient,
  actor: ConnectedBankingActor,
  allowed: readonly string[],
) {
  assertConnectedBankingRole(actor, allowed)
  const rows = await tx.$queryRaw<Array<{ role: string }>>`
    SELECT m."role"::text AS "role" FROM "Membership" m
    JOIN "Tenant" t ON t."id"=m."tenantId"
    WHERE m."tenantId"=${actor.tenantId} AND m."userId"=${actor.actorUserId}
      AND m."status"='ACTIVE' AND t."isActive"=true
    FOR SHARE OF m`
  const role = rows[0]?.role
  if (!role) throw connectedBankingRefusal.financeOnly()
  assertConnectedBankingRole({ role }, allowed)
}
