import type { MembershipRole } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { ShoppingError } from "./errors"

export const SHOPPING_TRIPS_PERMISSION = "shopping.trips" as const

export type ShoppingActor = {
  tenantId: string
  userId: string
  membershipId: string
  role: MembershipRole
  /** OWNER / ADMIN: codes, reopen, all trips, export, business switch. */
  canManage: boolean
}

function managesShopping(role: MembershipRole) {
  return role === "OWNER" || role === "ADMIN"
}

/**
 * One fresh read of the membership and the business switch. Every Shopping
 * call goes through this; the permission is never taken from a cached context.
 */
export async function readShoppingAccess(
  db: DbClient,
  input: { tenantId: string; membershipId: string },
) {
  const membership = await db.membership.findFirst({
    where: { id: input.membershipId, tenantId: input.tenantId },
    select: {
      id: true,
      userId: true,
      role: true,
      status: true,
      shoppingTrips: true,
      tenant: {
        select: {
          isActive: true,
          shoppingSetting: { select: { enabled: true } },
        },
      },
    },
  })
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    !membership.tenant.isActive
  )
    return null
  return {
    membershipId: membership.id,
    userId: membership.userId,
    role: membership.role,
    enabled: membership.tenant.shoppingSetting?.enabled === true,
    canRecord: managesShopping(membership.role) || membership.shoppingTrips,
    canManage: managesShopping(membership.role),
  }
}

/** Refuses when the business switch is off or the permission is missing. */
export async function requireShoppingActor(
  db: DbClient,
  input: { tenantId: string; membershipId: string; userId: string },
  options: { manage?: boolean } = {},
): Promise<ShoppingActor> {
  const access = await readShoppingAccess(db, input)
  if (!access || access.userId !== input.userId)
    throw new ShoppingError(
      "SHOPPING_FORBIDDEN",
      "You don't have Shopping access in this business.",
    )
  if (!access.enabled)
    throw new ShoppingError(
      "SHOPPING_NOT_ENABLED",
      "Shopping isn't switched on for this business.",
    )
  if (!access.canRecord)
    throw new ShoppingError(
      "SHOPPING_FORBIDDEN",
      "You don't have Shopping access in this business.",
    )
  if (options.manage && !access.canManage)
    throw new ShoppingError(
      "SHOPPING_OWNER_ONLY",
      "Only the business owner or an admin can do this.",
    )
  return {
    tenantId: input.tenantId,
    userId: input.userId,
    membershipId: access.membershipId,
    role: access.role,
    canManage: access.canManage,
  }
}

export async function isShoppingEnabled(db: DbClient, tenantId: string) {
  const row = await db.shoppingBusinessSetting.findUnique({
    where: { tenantId },
    select: { enabled: true },
  })
  return row?.enabled === true
}

export async function setShoppingEnabled(
  db: DbClient,
  input: { tenantId: string; enabled: boolean; actorUserId: string },
  now = new Date(),
) {
  const row = await db.shoppingBusinessSetting.upsert({
    where: { tenantId: input.tenantId },
    create: {
      tenantId: input.tenantId,
      enabled: input.enabled,
      enabledAt: input.enabled ? now : null,
      changedByUserId: input.actorUserId,
    },
    update: {
      enabled: input.enabled,
      ...(input.enabled ? { enabledAt: now } : {}),
      changedByUserId: input.actorUserId,
    },
    select: { enabled: true, enabledAt: true },
  })
  return row
}
