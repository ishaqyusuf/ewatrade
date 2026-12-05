import type {
  BusinessOperatingModel,
  OperatingCurrencyCode,
} from "@ewatrade/utils"
import { getStorefrontDomain, withQaWorkspaceSuffix } from "@ewatrade/utils"
import { isQaForbiddenRuntime } from "@ewatrade/utils/qa-policy-server"
import {
  qaTenantClassificationData,
  resolveNewTenantQaSourceDomain,
} from "@ewatrade/utils/qa-tenant-classification"
import { isClaimableStoreLink } from "@ewatrade/utils/store-link"
import { Prisma } from "../../generated/prisma/client"
import { AccountAgeBand } from "../../generated/prisma/enums"
import { canonicalBusinessCountryCode } from "./business-country"
import { bindClaimedDomainIntentForNewStore } from "./domain-intents"
import { OWNER_BILLING_POLICY_VERSION } from "./owner-billing/cohort"
import { OWNER_BILLING_OFFERS } from "./owner-billing/offers"
import { currentOwnerSubscription } from "./owner-billing/policy"
import {
  findOwnerBillingAccount,
  lockOwnerBillingAccount,
  ownerBillingRuntime,
  readOwnerCoverageSnapshot,
} from "./owner-billing/prisma-repository"
import {
  RetailOpsSubscriptionError,
  resolveRetailOpsPlanId,
  retailOpsPlanFeaturesSelect,
} from "./retail-ops-subscriptions"
import {
  StoreLinkConflictError,
  storeLinkHostnames,
} from "./store-link-availability"
import { createTenantStore } from "./stores"
import type { DbClient } from "./types"

export type OwnerBusinessSummary = {
  countryCode: string | null
  currencyCode: string
  id: string
  name: string
  role: string
  slug: string
  status: string
  storeId: string | null
  storeName: string | null
}

export type CreateOwnerBusinessInput = {
  addressLine1?: string | null
  businessProfileKey?: string | null
  businessProfileVersion?: 1 | null
  businessName: string
  requestedSlug?: string
  setupStatus?: "pending" | "complete"
  city?: string | null
  countryCode?: string | null
  region?: string | null
  currencyCode: OperatingCurrencyCode
  operatingModel?: BusinessOperatingModel | null
  orderChannels?: string[] | null
  otherBusinessDescription?: string | null
  contactEmail?: string | null
  phone?: string | null
  teamSize?: string | null
  userId: string
}

export class OwnerBusinessAgeError extends Error {
  constructor() {
    super("Choose an eligible age range before creating a business.")
    this.name = "OwnerBusinessAgeError"
  }
}

export async function requireEligibleOwnerAge(db: DbClient, userId: string) {
  const owner = await db.user.findUnique({
    where: { id: userId },
    select: { ageBand: true, email: true, phone: true, phoneVerifiedAt: true },
  })
  if (!owner) throw new Error("Owner account not found.")
  if (
    owner.ageBand !== AccountAgeBand.AGE_13_TO_15 &&
    owner.ageBand !== AccountAgeBand.AGE_16_TO_17 &&
    owner.ageBand !== AccountAgeBand.ADULT
  ) {
    throw new OwnerBusinessAgeError()
  }
  return owner
}

/** Caller owns the creation transaction. Serializes every owner signup/create path. */
export async function getOwnerBusinessCreationAllowance(
  db: DbClient,
  userId: string,
) {
  const runtime = ownerBillingRuntime()
  if (!runtime) return null
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`owner-business-create:${userId}`}, 0))`
  const account = await findOwnerBillingAccount(db, userId)
  if (account) await lockOwnerBillingAccount(db, account.id)
  const snapshot = account
    ? await readOwnerCoverageSnapshot(db, {
        accountId: account.id,
        environment: runtime.environment,
      })
    : null
  const subscription = snapshot ? currentOwnerSubscription(snapshot) : null
  const memberships = await db.membership.findMany({
    where: {
      userId,
      role: "OWNER",
      status: "ACTIVE",
      tenant: { isActive: true },
    },
    select: { tenantId: true, tenant: { select: retailOpsPlanFeaturesSelect } },
  })
  // Preserve explicit pre-cutover grants. Store counts/limitsSnapshot are not
  // repurposed as counts of separate businesses.
  const legacyLimit = memberships.reduce(
    (limit, membership) =>
      Math.max(
        limit,
        OWNER_BILLING_OFFERS[resolveRetailOpsPlanId(membership.tenant)]
          .businesses,
      ),
    1,
  )
  return {
    used: new Set(memberships.map((membership) => membership.tenantId)).size,
    limit: Math.max(
      legacyLimit,
      OWNER_BILLING_OFFERS[subscription?.planId ?? "free"].businesses,
    ),
  }
}

function toSlug(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48)
}

async function createUniqueTenant(
  db: DbClient,
  input: {
    businessName: string
    currencyCode: OperatingCurrencyCode
    requestedSlug?: string
    qaSourceDomain?: string | null
  },
) {
  if (input.qaSourceDomain && isQaForbiddenRuntime())
    throw new Error("QA businesses cannot be created in production.")
  if (input.requestedSlug !== undefined) {
    const requestedSlug = withQaWorkspaceSuffix(
      input.requestedSlug,
      Boolean(input.qaSourceDomain),
      40,
    )
    if (!isClaimableStoreLink(requestedSlug, Boolean(input.qaSourceDomain)))
      throw new StoreLinkConflictError(
        "That store link is reserved or invalid. Choose another link.",
      )
    if (
      await db.tenant.findUnique({
        where: { slug: requestedSlug },
        select: { id: true },
      })
    )
      throw new StoreLinkConflictError()
    if (
      await db.tenantHostname.findFirst({
        where: { hostname: { in: storeLinkHostnames([requestedSlug]) } },
        select: { id: true },
      })
    )
      throw new StoreLinkConflictError()
    try {
      const tenant = await db.tenant.create({
        data: {
          name: input.businessName,
          slug: requestedSlug,
          currencyCode: input.currencyCode,
          ...(ownerBillingRuntime()
            ? {
                metadata: {
                  retailOps: { billingPolicy: OWNER_BILLING_POLICY_VERSION },
                },
              }
            : {}),
          enabledModes: ["STORE", "MERCHANT"],
          type: "MERCHANT",
          ...qaTenantClassificationData(input.qaSourceDomain ?? null),
        },
        select: { currencyCode: true, id: true, name: true, slug: true },
      })
      await db.tenantHostname.create({
        data: {
          tenantId: tenant.id,
          hostname: `${requestedSlug}.${getStorefrontDomain(process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com")}`,
          surface: "STOREFRONT",
          isPrimary: true,
          isCustom: false,
        },
      })
      return tenant
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new StoreLinkConflictError()
      throw error
    }
  }
  const baseSlug = withQaWorkspaceSuffix(
    toSlug(input.businessName) || "business",
    Boolean(input.qaSourceDomain),
    48,
  )

  for (let attempt = 0; attempt < 50; attempt++) {
    const slug = attempt === 0 ? baseSlug : `${baseSlug}-${attempt}`
    if (!input.qaSourceDomain && slug.endsWith("-qa")) continue
    const existing = await db.tenant.findUnique({
      where: { slug },
      select: { id: true },
    })

    if (existing) continue

    try {
      return await db.tenant.create({
        data: {
          currencyCode: input.currencyCode,
          ...(ownerBillingRuntime()
            ? {
                metadata: {
                  retailOps: { billingPolicy: OWNER_BILLING_POLICY_VERSION },
                },
              }
            : {}),
          ...qaTenantClassificationData(input.qaSourceDomain ?? null),
          enabledModes: ["STORE", "MERCHANT"],
          name: input.businessName,
          slug,
          type: "MERCHANT",
        },
        select: {
          currencyCode: true,
          id: true,
          name: true,
          slug: true,
        },
      })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        continue
      }

      throw error
    }
  }

  throw new Error("Unable to generate a unique business slug.")
}

async function createOwnerBusinessWithSource(
  db: DbClient,
  input: CreateOwnerBusinessInput,
  source: "mobile_owner_business_create" | "mobile_owner_signup",
): Promise<OwnerBusinessSummary> {
  const owner = await requireEligibleOwnerAge(db, input.userId)
  const allowance = await getOwnerBusinessCreationAllowance(db, input.userId)
  if (allowance && allowance.used >= allowance.limit)
    throw new RetailOpsSubscriptionError(
      "ENTITLEMENT_LIMIT_REACHED",
      `Your plan allows ${allowance.limit} separate businesses. Existing businesses remain available; upgrade to add another.`,
      null,
    )
  const qaSourceDomain = await resolveNewTenantQaSourceDomain({
    email: owner.email,
    phone: owner.phone,
    phoneVerified: Boolean(owner.phoneVerifiedAt),
    userId: input.userId,
  })
  if (
    !qaSourceDomain &&
    (await db.membership.findFirst({
      where: { userId: input.userId, tenant: { dataClassification: "QA" } },
      select: { id: true },
    }))
  )
    throw new Error(
      "The existing QA identity needs an active matching QA entry before creating another business.",
    )
  if (
    qaSourceDomain &&
    (await db.membership.findFirst({
      where: { userId: input.userId, tenant: { dataClassification: "LIVE" } },
      select: { id: true },
    }))
  )
    throw new Error(
      "An existing live account cannot be automatically adopted as QA.",
    )
  const tenant = await createUniqueTenant(db, {
    businessName: input.businessName,
    currencyCode: input.currencyCode,
    qaSourceDomain,
    requestedSlug: input.requestedSlug,
  })

  await db.membership.create({
    data: {
      acceptedAt: new Date(),
      role: "OWNER",
      status: "ACTIVE",
      tenantId: tenant.id,
      userId: input.userId,
    },
  })

  const store = await createTenantStore(db, {
    addressLine1: input.addressLine1,
    city: input.city,
    countryCode: input.countryCode,
    region: input.region,
    createdByUserId: input.userId,
    currencyCode: tenant.currencyCode,
    name: "Main store",
    onboarding: {
      businessProfileKey: input.businessProfileKey,
      businessProfileVersion: input.businessProfileVersion,
      countryCode: input.countryCode,
      operatingModel: input.operatingModel,
      orderChannels: input.orderChannels,
      otherBusinessDescription: input.otherBusinessDescription,
      source,
      setupStatus:
        input.setupStatus ?? (input.requestedSlug ? "pending" : undefined),
      teamSize: input.teamSize,
    },
    supportEmail: input.contactEmail,
    supportPhone: input.phone,
    tenantId: tenant.id,
  })
  // Domain-first signup: a name the owner picked before signing up follows
  // the first store of the business they create next.
  await bindClaimedDomainIntentForNewStore(db, {
    storeId: store.id,
    tenantId: tenant.id,
    userId: input.userId,
  })

  return {
    countryCode: canonicalBusinessCountryCode(null, [
      { countryCode: input.countryCode ?? null },
    ]),
    currencyCode: store.currencyCode,
    id: tenant.id,
    name: tenant.name,
    role: "OWNER",
    slug: tenant.slug,
    status: "ACTIVE",
    storeId: store.id,
    storeName: store.name,
  }
}

export async function createOwnerBusiness(
  db: DbClient,
  input: CreateOwnerBusinessInput,
) {
  return createOwnerBusinessWithSource(
    db,
    input,
    "mobile_owner_business_create",
  )
}

export async function createOwnerSignupBusiness(
  db: DbClient,
  input: CreateOwnerBusinessInput,
) {
  return createOwnerBusinessWithSource(db, input, "mobile_owner_signup")
}
