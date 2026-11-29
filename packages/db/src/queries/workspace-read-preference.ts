import { AccountAgeBand } from "../../generated/prisma/enums"
import { getRetailOpsOwnerPlanId } from "./retail-ops-subscriptions"
import { isEligibleAccountAgeBand } from "./store-conversation-age-authority"
import { StoreConversationError } from "./store-conversations-core"
import {
  projectTenantContext,
  tenantContextMembershipSelect,
} from "./tenant-context-membership"
import type { DbClient } from "./types"

const eligibleBands = Object.values(AccountAgeBand).filter(
  isEligibleAccountAgeBand,
)

/** One current GET preference/scope projection; no protected profile for undeclared age. */
export async function getWorkspaceReadPreference(
  db: DbClient,
  input: {
    userId: string
    tenantSlug: string
    storeId: string | null
    qaScope?: { tenantId: string; membershipId: string } | null
  },
) {
  const row = await db.membership.findFirst({
    where: {
      userId: input.userId,
      status: "ACTIVE",
      tenant: { slug: input.tenantSlug, isActive: true },
    },
    select: {
      id: true,
      user: {
        select: {
          ageBand: true,
          memberships: {
            where: {
              userId: input.userId,
              status: "ACTIVE",
              tenant: { slug: input.tenantSlug, isActive: true },
              user: { ageBand: { in: eligibleBands } },
              ...(input.qaScope
                ? {
                    id: input.qaScope.membershipId,
                    tenantId: input.qaScope.tenantId,
                  }
                : {}),
            },
            select: tenantContextMembershipSelect,
            take: 1,
          },
        },
      },
    },
  })
  if (!row) return null
  const membership = row.user.memberships[0]
  return {
    id: row.id,
    user: { ageBand: row.user.ageBand },
    scope:
      membership?.id === row.id
        ? {
            input: {
              userId: input.userId,
              tenantSlug: input.tenantSlug,
              storeId: input.storeId,
            },
            tenantContext: projectTenantContext(
              membership,
              input.storeId,
              await getRetailOpsOwnerPlanId(db, membership.tenantId),
            ),
          }
        : null,
  }
}

/**
 * Age admission and the protected Tenant context in one statement. Membership
 * rows are filtered by an eligible age in SQL, so an undeclared or ineligible
 * account never receives a Tenant profile; the caller still rejects on age first.
 */
export async function getEligibleTenantForUser(
  db: DbClient,
  input: {
    userId: string
    tenantSlug?: string | null
    storeId?: string | null
  },
) {
  const tenantSlug = input.tenantSlug?.trim() || undefined
  const user = await db.user.findUnique({
    where: { id: input.userId },
    select: {
      ageBand: true,
      memberships: {
        where: {
          status: "ACTIVE",
          tenant: {
            isActive: true,
            ...(tenantSlug ? { slug: tenantSlug } : {}),
          },
          user: { ageBand: { in: eligibleBands } },
        },
        orderBy: { createdAt: "asc" },
        take: 1,
        select: tenantContextMembershipSelect,
      },
    },
  })
  if (!user)
    throw new StoreConversationError(
      "NOT_FOUND",
      "This account is unavailable.",
    )
  const eligible = isEligibleAccountAgeBand(user.ageBand)
  const membership = eligible ? (user.memberships[0] ?? null) : null
  return {
    eligible,
    tenantContext: projectTenantContext(
      membership,
      input.storeId,
      membership
        ? await getRetailOpsOwnerPlanId(db, membership.tenantId)
        : null,
    ),
  }
}
