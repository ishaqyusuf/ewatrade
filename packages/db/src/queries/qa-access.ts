import { createHmac, randomBytes, randomUUID } from "node:crypto"
import {
  configuredQaDomains,
  getQaAcceleratorAvailability,
  isConfiguredQaDomain,
  normalizeQaDomain,
} from "@ewatrade/utils/qa-accelerator"
import {
  getQaPolicy,
  getQaPolicyEnvironment,
  managedQaDomainEnabled,
  managedQaIdentity,
} from "@ewatrade/utils/qa-policy-server"
import { tracePhase } from "../performance-tracing"
import { loadQaProfileCounts } from "./qa-profile-counts"
import {
  hasActiveQaSessionBinding,
  readQaSessionValidationFacts,
} from "./qa-session-validation-facts"
import type { DbClient } from "./types"

const AUTHORIZATION_TTL_HOURS = 12
const PROFILE_SELECTION_TTL_MINUTES = 10
const QA_SESSION_TTL_HOURS = 8
const ATTEMPT_WINDOW_MINUTES = 15
const ATTEMPT_LOCK_MINUTES = 30
const MAX_FAILED_ATTEMPTS = 5

export type QaAccessFailureCategory =
  | "authorization_required"
  | "locked"
  | "unavailable"

export class QaAccessError extends Error {
  category: QaAccessFailureCategory

  constructor(category: QaAccessFailureCategory) {
    super("QA access could not be authorized.")
    this.name = "QaAccessError"
    this.category = category
  }
}

function addMinutes(value: Date, minutes: number) {
  return new Date(value.getTime() + minutes * 60_000)
}

function addHours(value: Date, hours: number) {
  return addMinutes(value, hours * 60)
}

function earliestDate(...values: Date[]) {
  return new Date(Math.min(...values.map((value) => value.getTime())))
}

function digest(secret: string, purpose: string, value: string) {
  return createHmac("sha256", secret)
    .update(`${purpose}:${value}`)
    .digest("hex")
}

function createCredential() {
  return `ewa_qa_${randomBytes(32).toString("base64url")}`
}

function createAuthorizationToken() {
  return `qaa_${randomBytes(32).toString("base64url")}`
}

function createProfileReference() {
  return `qap_${randomBytes(32).toString("base64url")}`
}

function createSessionToken() {
  return `qas_${randomBytes(32).toString("hex")}`
}

function redactedDigest(
  secret: string,
  purpose: string,
  value: string | null | undefined,
) {
  return value ? digest(secret, purpose, value).slice(0, 24) : null
}

async function recordAudit(
  db: DbClient,
  input: {
    authorizationId?: string | null
    clientIdentityDigest?: string | null
    domain?: string | null
    eventType: string
    grantId?: string | null
    metadata?: Record<string, string | number | boolean | null>
    networkSource?: string | null
    outcome: string
    secret: string
  },
) {
  await db.qaAccessAuditEvent.create({
    data: {
      authorizationId: input.authorizationId,
      clientDigest: redactedDigest(
        input.secret,
        "audit-client",
        input.clientIdentityDigest,
      ),
      domainDigest: redactedDigest(input.secret, "audit-domain", input.domain),
      eventType: input.eventType,
      grantId: input.grantId,
      metadata: input.metadata,
      networkDigest: redactedDigest(
        input.secret,
        "audit-network",
        input.networkSource,
      ),
      outcome: input.outcome,
    },
  })
}

export async function issueQaTesterCredential(
  db: DbClient,
  input: {
    expiresAt: Date
    qaDomain: string
    secret: string
    testerIdentity: string
  },
) {
  const qaDomain = normalizeQaDomain(input.qaDomain)
  const testerIdentity = input.testerIdentity.trim().toLowerCase()
  if (!testerIdentity || input.expiresAt <= new Date()) {
    throw new Error("Tester identity and a future expiry are required.")
  }

  const credential = createCredential()
  const grant = await db.qaTesterGrant.create({
    data: {
      credentialDigest: digest(input.secret, "tester-credential", credential),
      expiresAt: input.expiresAt,
      qaDomain,
      testerIdentity,
    },
    select: {
      expiresAt: true,
      id: true,
      qaDomain: true,
      testerIdentity: true,
    },
  })
  await recordAudit(db, {
    domain: qaDomain,
    eventType: "credential_issued",
    grantId: grant.id,
    outcome: "success",
    secret: input.secret,
  })

  return { credential, grant }
}

export async function revokeQaTesterGrant(
  db: DbClient,
  input: { grantId: string; secret: string },
) {
  const grant = await db.qaTesterGrant.findUnique({
    where: { id: input.grantId },
  })
  if (!grant) return { revoked: false }

  const authorizations = await db.qaClientAuthorization.findMany({
    select: { id: true },
    where: { grantId: grant.id },
  })
  const authorizationIds = authorizations.map((entry) => entry.id)
  const revokedAt = new Date()
  await db.$transaction([
    db.qaTesterGrant.update({
      data: { revokedAt, status: "REVOKED" },
      where: { id: grant.id },
    }),
    db.qaClientAuthorization.updateMany({
      data: { revokedAt, status: "REVOKED" },
      where: { grantId: grant.id },
    }),
    db.session.deleteMany({
      where: { qaAuthorizationId: { in: authorizationIds } },
    }),
  ])
  await recordAudit(db, {
    domain: grant.qaDomain,
    eventType: "credential_revoked",
    grantId: grant.id,
    outcome: "success",
    secret: input.secret,
  })
  return { revoked: true }
}

function attemptBucketDigests(
  secret: string,
  input: { clientId: string; domain: string; networkSource?: string | null },
) {
  const buckets = [
    digest(
      secret,
      "exchange-attempt-client",
      `${input.domain}|${input.clientId}`,
    ),
  ]
  if (input.networkSource) {
    buckets.push(
      digest(
        secret,
        "exchange-attempt-network",
        `${input.domain}|${input.networkSource}`,
      ),
    )
  }
  return buckets
}

async function assertExchangeNotLocked(
  db: DbClient,
  bucketDigest: string,
  now: Date,
) {
  const bucket = await db.qaAccessAttemptBucket.findUnique({
    where: { bucketDigest },
  })
  if (bucket?.lockedUntil && bucket.lockedUntil > now) {
    throw new QaAccessError("locked")
  }
}

async function recordFailedExchange(
  db: DbClient,
  input: { bucketDigest: string; now: Date },
) {
  const windowCutoff = addMinutes(input.now, -ATTEMPT_WINDOW_MINUTES)
  const nextLockedUntil = addMinutes(input.now, ATTEMPT_LOCK_MINUTES)

  // The counter and lock transition must be one database operation. A
  // read-then-upsert lets parallel invalid exchanges overwrite each other's
  // increments and bypass the lock threshold.
  await db.$executeRaw`
    INSERT INTO "QaAccessAttemptBucket" (
      "id",
      "bucketDigest",
      "failedCount",
      "windowStartedAt",
      "lockedUntil",
      "createdAt",
      "updatedAt"
    ) VALUES (
      ${randomUUID()},
      ${input.bucketDigest},
      1,
      ${input.now},
      NULL,
      ${input.now},
      ${input.now}
    )
    ON CONFLICT ("bucketDigest") DO UPDATE SET
      "failedCount" = CASE
        WHEN "QaAccessAttemptBucket"."windowStartedAt" <= ${windowCutoff}
          THEN 1
        ELSE "QaAccessAttemptBucket"."failedCount" + 1
      END,
      "windowStartedAt" = CASE
        WHEN "QaAccessAttemptBucket"."windowStartedAt" <= ${windowCutoff}
          THEN ${input.now}
        ELSE "QaAccessAttemptBucket"."windowStartedAt"
      END,
      "lockedUntil" = CASE
        WHEN "QaAccessAttemptBucket"."windowStartedAt" <= ${windowCutoff}
          THEN NULL
        WHEN "QaAccessAttemptBucket"."failedCount" + 1 >= ${MAX_FAILED_ATTEMPTS}
          THEN ${nextLockedUntil}
        ELSE "QaAccessAttemptBucket"."lockedUntil"
      END,
      "updatedAt" = ${input.now}
  `
}

export async function exchangeQaTesterCredential(
  db: DbClient,
  input: {
    clientId: string
    clientPlatform: "mobile" | "web"
    credential: string
    networkSource?: string | null
    qaDomain: string
    secret: string
  },
) {
  const now = new Date()
  const qaDomain = normalizeQaDomain(input.qaDomain)
  if (!(await managedQaDomainEnabled(qaDomain)))
    throw new QaAccessError("authorization_required")
  const clientId = input.clientId.trim()
  if (!clientId) throw new QaAccessError("authorization_required")
  const clientIdentityDigest = digest(input.secret, "client-identity", clientId)

  const bucketDigests = attemptBucketDigests(input.secret, {
    clientId,
    domain: qaDomain,
    networkSource: input.networkSource,
  })
  for (const bucketDigest of bucketDigests) {
    await assertExchangeNotLocked(db, bucketDigest, now)
  }

  const grant = await db.qaTesterGrant.findFirst({
    where: {
      credentialDigest: digest(
        input.secret,
        "tester-credential",
        input.credential,
      ),
      expiresAt: { gt: now },
      qaDomain,
      revokedAt: null,
      status: "ACTIVE",
    },
  })

  if (!grant) {
    for (const bucketDigest of bucketDigests) {
      await recordFailedExchange(db, { bucketDigest, now })
    }
    await recordAudit(db, {
      clientIdentityDigest,
      domain: qaDomain,
      eventType: "credential_exchange",
      networkSource: input.networkSource,
      outcome: "denied",
      secret: input.secret,
    })
    throw new QaAccessError("authorization_required")
  }

  await db.qaAccessAttemptBucket.deleteMany({
    where: { bucketDigest: { in: bucketDigests } },
  })
  return createQaAuthorizationForGrant(db, {
    ...input,
    clientIdentityDigest,
    eventType: "credential_exchange",
    grant,
    now,
    qaDomain,
  })
}

export async function authorizeQaDomain(
  db: DbClient,
  input: {
    clientId: string
    clientPlatform: "mobile" | "web"
    networkSource?: string | null
    qaDomain: string
  },
  env = process.env,
) {
  const managedEnv = await getQaPolicyEnvironment(env)
  const availability = getQaAcceleratorAvailability({
    env: managedEnv,
    platform: "mobile",
  })
  if (!availability.available) throw new QaAccessError("unavailable")
  const qaDomain = normalizeQaDomain(input.qaDomain)
  if (
    !isConfiguredQaDomain(qaDomain, {
      EMAIL_QA_DOMAIN_ROUTES: managedEnv.EMAIL_QA_DOMAIN_ROUTES,
    }) ||
    input.clientId.trim().length < 8
  )
    throw new QaAccessError("authorization_required")
  const secret = env.QA_ACCELERATOR_SECRET?.trim()
  if (!secret) throw new QaAccessError("unavailable")
  const now = new Date()
  const clientIdentityDigest = digest(
    secret,
    "client-identity",
    input.clientId.trim(),
  )
  const window = Math.floor(
    now.getTime() / (AUTHORIZATION_TTL_HOURS * 3_600_000),
  )
  // A domain-entry receipt identifies this client's expiring grant. It is not
  // a tester credential and cannot satisfy the legacy credential exchange.
  const receiptDigest = digest(
    secret,
    "domain-entry-receipt",
    `${qaDomain}:${input.clientPlatform}:${clientIdentityDigest}:${window}`,
  )
  const grant = await db.qaTesterGrant.upsert({
    where: { credentialDigest: receiptDigest },
    create: {
      credentialDigest: receiptDigest,
      expiresAt: addHours(now, AUTHORIZATION_TTL_HOURS),
      qaDomain,
      testerIdentity: `domain-entry:${clientIdentityDigest.slice(0, 24)}`,
    },
    update: {},
  })
  if (grant.status !== "ACTIVE" || grant.revokedAt || grant.expiresAt <= now)
    throw new QaAccessError("authorization_required")
  return createQaAuthorizationForGrant(db, {
    ...input,
    clientIdentityDigest,
    eventType: "domain_entry",
    grant,
    now,
    qaDomain,
    secret,
  })
}

/**
 * Account QA grant: a verified ordinary login on a QA identity gets the same
 * expiring client authorization as domain entry (Quick Fill, test data and
 * profile switching), without typing a domain or holding a tester credential.
 * One grant per account and domain. Expiry renews on the next verified login;
 * a revoked grant stays revoked and is never recreated by logging in again.
 */
export async function authorizeQaAccount(
  db: DbClient,
  input: {
    clientId: string
    clientPlatform: "mobile" | "web"
    networkSource?: string | null
    sessionId: string
    userId: string
  },
  env = process.env,
  resolveIdentity: typeof managedQaIdentity = managedQaIdentity,
) {
  const managedEnv = await getQaPolicyEnvironment(env)
  const availability = getQaAcceleratorAvailability({
    env: managedEnv,
    platform: "mobile",
  })
  if (!availability.available) throw new QaAccessError("unavailable")
  const secret = env.QA_ACCELERATOR_SECRET?.trim()
  if (!secret) throw new QaAccessError("unavailable")
  if (input.clientId.trim().length < 8)
    throw new QaAccessError("authorization_required")
  const now = new Date()
  const session = await db.session.findFirst({
    where: { id: input.sessionId, userId: input.userId },
    select: {
      expiresAt: true,
      qaAuthorizationId: true,
      token: true,
      user: {
        select: {
          email: true,
          emailVerified: true,
          phone: true,
          phoneVerifiedAt: true,
        },
      },
    },
  })
  // A switched QA profile session cannot mint another account grant.
  if (
    !session ||
    session.expiresAt <= now ||
    session.qaAuthorizationId ||
    session.token.startsWith("qas_")
  )
    throw new QaAccessError("authorization_required")
  const qaDomain = await verifiedAccountQaDomain(
    {
      ...session.user,
      domainRoutes: managedEnv.EMAIL_QA_DOMAIN_ROUTES,
      userId: input.userId,
    },
    resolveIdentity,
  )
  if (!qaDomain) throw new QaAccessError("authorization_required")
  const clientIdentityDigest = digest(
    secret,
    "client-identity",
    input.clientId.trim(),
  )
  const credentialDigest = digest(
    secret,
    "account-grant",
    `${input.userId}:${qaDomain}`,
  )
  const expiresAt = addHours(now, AUTHORIZATION_TTL_HOURS)
  const existing = await db.qaTesterGrant.findUnique({
    where: { credentialDigest },
  })
  if (existing && (existing.status !== "ACTIVE" || existing.revokedAt)) {
    await recordAudit(db, {
      clientIdentityDigest,
      domain: qaDomain,
      eventType: "account_login",
      grantId: existing.id,
      networkSource: input.networkSource,
      outcome: "revoked",
      secret,
    })
    throw new QaAccessError("authorization_required")
  }
  const grant = existing
    ? existing.expiresAt > now
      ? existing
      : await db.qaTesterGrant.update({
          where: { id: existing.id },
          data: { expiresAt },
        })
    : await db.qaTesterGrant.create({
        data: {
          credentialDigest,
          expiresAt,
          qaDomain,
          testerIdentity: `account:${digest(secret, "account-identity", input.userId).slice(0, 24)}`,
        },
      })
  return createQaAuthorizationForGrant(db, {
    ...input,
    clientIdentityDigest,
    eventType: "account_login",
    grant,
    now,
    qaDomain,
    secret,
  })
}

/** The QA domain this login has proven: verified email or verified phone/account binding. */
export async function verifiedAccountQaDomain(
  input: {
    domainRoutes: string | undefined
    email: string
    emailVerified: boolean
    phone: string | null
    phoneVerifiedAt: Date | null
    userId: string
  },
  resolveIdentity: typeof managedQaIdentity = managedQaIdentity,
) {
  const configured = configuredQaDomains(input.domainRoutes)
  const email = input.email.trim().toLowerCase()
  const emailDomain = email.slice(email.lastIndexOf("@") + 1)
  if (
    input.emailVerified &&
    emailDomain.endsWith(".test") &&
    configured.has(emailDomain)
  )
    return emailDomain
  if (!input.phoneVerifiedAt && !input.userId) return null
  let entry: Awaited<ReturnType<typeof managedQaIdentity>>
  try {
    entry = await resolveIdentity({
      phone: input.phoneVerifiedAt ? input.phone : null,
      userId: input.userId,
    })
  } catch {
    return null
  }
  if (
    !entry ||
    !configured.has(entry.qa) ||
    !(
      entry.accountId === input.userId ||
      (input.phoneVerifiedAt && entry.phone && entry.phone === input.phone)
    )
  )
    return null
  return entry.qa
}

/** Operator revocation of one account's QA grant; logging in again cannot undo it. */
export async function revokeQaAccountGrant(
  db: DbClient,
  input: { qaDomain: string; secret: string; userId: string },
) {
  const grant = await db.qaTesterGrant.findUnique({
    where: {
      credentialDigest: digest(
        input.secret,
        "account-grant",
        `${input.userId}:${normalizeQaDomain(input.qaDomain)}`,
      ),
    },
    select: { id: true },
  })
  if (!grant) return { revoked: false }
  return revokeQaTesterGrant(db, { grantId: grant.id, secret: input.secret })
}

async function createQaAuthorizationForGrant(
  db: DbClient,
  input: {
    clientIdentityDigest: string
    clientPlatform: "mobile" | "web"
    eventType: string
    grant: { id: string; expiresAt: Date; testerIdentity: string }
    networkSource?: string | null
    now: Date
    qaDomain: string
    secret: string
  },
) {
  const { clientIdentityDigest, grant, now, qaDomain } = input
  const token = createAuthorizationToken()
  const authorizationExpiresAt = earliestDate(
    addHours(now, AUTHORIZATION_TTL_HOURS),
    grant.expiresAt,
  )
  const authorization = await db.qaClientAuthorization.upsert({
    create: {
      clientId: clientIdentityDigest,
      clientPlatform: input.clientPlatform,
      expiresAt: authorizationExpiresAt,
      grantId: grant.id,
      tokenDigest: digest(input.secret, "client-authorization", token),
    },
    update: {
      expiresAt: authorizationExpiresAt,
      lastValidatedAt: now,
      revokedAt: null,
      status: "ACTIVE",
      tokenDigest: digest(input.secret, "client-authorization", token),
    },
    where: {
      grantId_clientId_clientPlatform: {
        clientId: clientIdentityDigest,
        clientPlatform: input.clientPlatform,
        grantId: grant.id,
      },
    },
  })
  await recordAudit(db, {
    authorizationId: authorization.id,
    clientIdentityDigest,
    domain: qaDomain,
    eventType: input.eventType,
    grantId: grant.id,
    networkSource: input.networkSource,
    outcome: "success",
    secret: input.secret,
  })

  return {
    authorization: {
      expiresAt: authorization.expiresAt,
      qaDomain,
      testerIdentity: grant.testerIdentity,
    },
    token,
  }
}

async function getActiveAuthorization(
  db: DbClient,
  input: { secret: string; token: string },
) {
  const now = new Date()
  const authorization = await db.qaClientAuthorization.findUnique({
    where: {
      tokenDigest: digest(input.secret, "client-authorization", input.token),
    },
    include: { grant: true },
  })
  if (
    !authorization ||
    authorization.status !== "ACTIVE" ||
    authorization.revokedAt ||
    authorization.expiresAt <= now ||
    authorization.grant.status !== "ACTIVE" ||
    authorization.grant.revokedAt ||
    authorization.grant.expiresAt <= now ||
    !(await managedQaDomainEnabled(authorization.grant.qaDomain))
  ) {
    throw new QaAccessError("authorization_required")
  }

  await db.qaClientAuthorization.update({
    data: { lastValidatedAt: now },
    where: { id: authorization.id },
  })
  return authorization
}

export async function revalidateQaClientAuthorization(
  db: DbClient,
  input: { secret: string; token: string },
) {
  const authorization = await getActiveAuthorization(db, input)
  return {
    expiresAt: authorization.expiresAt,
    qaDomain: authorization.grant.qaDomain,
    testerIdentity: authorization.grant.testerIdentity,
  }
}

export async function listQaAccessProfiles(
  db: DbClient,
  input: { secret: string; token: string },
) {
  const authorization = await getActiveAuthorization(db, input)
  const memberships = await db.membership.findMany({
    where: {
      status: "ACTIVE",
      tenant: {
        dataClassification: "QA",
        isActive: true,
        qaPurgeStartedAt: null,
        qaSourceDomain: authorization.grant.qaDomain,
      },
    },
    orderBy: [{ tenant: { name: "asc" } }, { createdAt: "asc" }],
    select: {
      id: true,
      role: true,
      tenant: {
        select: {
          currencyCode: true,
          id: true,
          name: true,
          slug: true,
          timezone: true,
          type: true,
          stores: {
            where: { status: "ACTIVE" },
            orderBy: { createdAt: "asc" },
            select: {
              currencyCode: true,
              id: true,
              name: true,
              slug: true,
            },
            take: 1,
          },
        },
      },
      user: {
        select: {
          displayName: true,
          email: true,
          id: true,
          name: true,
        },
      },
    },
  })

  type Membership = (typeof memberships)[number]
  const profiles: Array<{
    business: Pick<
      Membership["tenant"],
      "currencyCode" | "id" | "name" | "slug" | "timezone" | "type"
    >
    identity: { email: string; id: string; name: string }
    membership: Pick<Membership, "role">
    profileReference: string
    store: Membership["tenant"]["stores"][number]
  }> = []
  const profileSelections: Array<{
    authorizationId: string
    expiresAt: Date
    membershipId: string
    referenceDigest: string
    storeId: string
  }> = []
  for (const membership of memberships) {
    const store = membership.tenant.stores[0]
    if (!store) continue

    const profileReference = createProfileReference()
    profileSelections.push({
      authorizationId: authorization.id,
      expiresAt: addMinutes(new Date(), PROFILE_SELECTION_TTL_MINUTES),
      membershipId: membership.id,
      referenceDigest: digest(
        input.secret,
        "profile-selection",
        profileReference,
      ),
      storeId: store.id,
    })
    profiles.push({
      business: {
        currencyCode: membership.tenant.currencyCode,
        id: membership.tenant.id,
        name: membership.tenant.name,
        slug: membership.tenant.slug,
        timezone: membership.tenant.timezone,
        type: membership.tenant.type,
      },
      identity: {
        email: membership.user.email,
        id: membership.user.id,
        name:
          membership.user.displayName ||
          membership.user.name ||
          membership.user.email,
      },
      membership: { role: membership.role },
      profileReference,
      store,
    })
  }

  await db.qaAccessProfileSelection.deleteMany({
    where: {
      authorizationId: authorization.id,
      expiresAt: { lte: new Date() },
    },
  })
  if (profileSelections.length > 0) {
    await db.qaAccessProfileSelection.createMany({ data: profileSelections })
  }
  const counts = await loadQaProfileCounts(
    db,
    profiles,
    authorization.grant.qaDomain,
  )
  return profiles.map((profile) => ({
    ...profile,
    counts: counts.get(profile.profileReference),
  }))
}

export async function selectQaAccessProfile(
  db: DbClient,
  input: {
    profileReference: string
    secret: string
    token: string
    userAgent?: string | null
  },
) {
  const authorization = await getActiveAuthorization(db, input)
  const now = new Date()

  const result = await db.$transaction(async (tx) => {
    const selection = await tx.qaAccessProfileSelection.findUnique({
      where: {
        referenceDigest: digest(
          input.secret,
          "profile-selection",
          input.profileReference,
        ),
      },
    })
    if (
      !selection ||
      selection.authorizationId !== authorization.id ||
      selection.consumedAt ||
      selection.expiresAt <= now
    ) {
      throw new QaAccessError("authorization_required")
    }

    const membership = await tx.membership.findFirst({
      where: {
        id: selection.membershipId,
        status: "ACTIVE",
        tenant: {
          dataClassification: "QA",
          isActive: true,
          qaPurgeStartedAt: null,
          qaSourceDomain: authorization.grant.qaDomain,
          stores: {
            some: {
              id: selection.storeId ?? "",
              status: "ACTIVE",
            },
          },
        },
      },
      select: {
        id: true,
        role: true,
        tenant: {
          select: {
            currencyCode: true,
            id: true,
            name: true,
            slug: true,
            stores: {
              where: { id: selection.storeId ?? "", status: "ACTIVE" },
              select: {
                currencyCode: true,
                id: true,
                name: true,
                slug: true,
              },
              take: 1,
            },
          },
        },
        user: {
          select: { email: true, id: true, name: true },
        },
        userId: true,
      },
    })
    const store = membership?.tenant.stores[0]
    if (!membership || !store) {
      throw new QaAccessError("authorization_required")
    }

    const consumed = await tx.qaAccessProfileSelection.updateMany({
      data: { consumedAt: now },
      where: { consumedAt: null, id: selection.id },
    })
    if (consumed.count !== 1) {
      throw new QaAccessError("authorization_required")
    }

    const session = await tx.session.create({
      data: {
        expiresAt: earliestDate(
          addHours(now, QA_SESSION_TTL_HOURS),
          authorization.expiresAt,
          authorization.grant.expiresAt,
        ),
        qaAuthorizationId: authorization.id,
        qaMembershipId: membership.id,
        qaStoreId: store.id,
        qaTenantId: membership.tenant.id,
        token: createSessionToken(),
        userAgent: input.userAgent,
        userId: membership.userId,
      },
    })

    await recordAudit(tx, {
      authorizationId: authorization.id,
      clientIdentityDigest: authorization.clientId,
      domain: authorization.grant.qaDomain,
      eventType: "profile_selected",
      grantId: authorization.grantId,
      outcome: "success",
      secret: input.secret,
    })

    return {
      expiresAt: session.expiresAt,
      profile: {
        businessId: membership.tenant.id,
        businessName: membership.tenant.name,
        businessSlug: membership.tenant.slug,
        currencyCode:
          store.currencyCode || membership.tenant.currencyCode || "NGN",
        email: membership.user.email,
        id: membership.user.id,
        name: membership.user.name || membership.user.email,
        role: membership.role,
        status: "ACTIVE",
        storeId: store.id,
        storeName: store.name,
      },
      token: session.token,
    }
  })
  return result
}

export async function revokeQaClientAuthorization(
  db: DbClient,
  input: { secret: string; token: string },
) {
  const tokenDigest = digest(input.secret, "client-authorization", input.token)
  const authorization = await db.qaClientAuthorization.findUnique({
    where: { tokenDigest },
    include: { grant: true },
  })
  if (!authorization) return { revoked: false }

  const revokedAt = new Date()
  await db.$transaction([
    db.qaClientAuthorization.update({
      data: { revokedAt, status: "REVOKED" },
      where: { id: authorization.id },
    }),
    db.session.deleteMany({
      where: { qaAuthorizationId: authorization.id },
    }),
  ])
  await recordAudit(db, {
    authorizationId: authorization.id,
    clientIdentityDigest: authorization.clientId,
    domain: authorization.grant.qaDomain,
    eventType: "authorization_revoked",
    grantId: authorization.grantId,
    outcome: "success",
    secret: input.secret,
  })
  return { revoked: true }
}

export type QaDerivedSessionValidation = {
  active: boolean
  scope: {
    membershipId: string
    storeId: string
    tenantId: string
  } | null
}

export async function validateQaDerivedSession(
  db: DbClient,
  sessionId: string,
): Promise<QaDerivedSessionValidation> {
  const session = await readQaSessionValidationFacts(db, sessionId)
  if (!session) return { active: false, scope: null }
  if (!session.qaAuthorizationId) return { active: true, scope: null }

  const active = Boolean(
    hasActiveQaSessionBinding(session, new Date()) &&
      (await tracePhase("qaDomain", () =>
        managedQaDomainEnabled(session.qaDomain),
      )),
  )
  if (!active) {
    await db.session.deleteMany({ where: { id: sessionId } })
  }
  return {
    active,
    scope:
      active &&
      session.qaMembershipId &&
      session.qaStoreId &&
      session.qaTenantId
        ? {
            membershipId: session.qaMembershipId,
            storeId: session.qaStoreId,
            tenantId: session.qaTenantId,
          }
        : null,
  }
}

export async function assertQaDerivedSessionActive(
  db: DbClient,
  sessionId: string,
) {
  return (await validateQaDerivedSession(db, sessionId)).active
}

/** Returns only this existing grant's contacts; never the central directory. */
export async function listQaPhoneEntries(
  db: DbClient,
  input: { secret: string; token: string },
) {
  const authorization = await getActiveAuthorization(db, input)
  const policy = await getQaPolicy()
  return policy.entries
    .filter((e) => e.active && e.qa === authorization.grant.qaDomain && e.phone)
    .flatMap((e) =>
      e.phone
        ? [{ id: e.id, name: e.name ?? null, qa: e.qa, phone: e.phone }]
        : [],
    )
}
export async function authorizeQaPhoneEntry(
  db: DbClient,
  input: { entryId: string; phone: string; token: string },
) {
  const secret = process.env.QA_ACCELERATOR_SECRET?.trim()
  if (!secret) throw new QaAccessError("authorization_required")
  const authorization = await getActiveAuthorization(db, {
    secret,
    token: input.token,
  })
  const entries = await listQaPhoneEntries(db, { secret, token: input.token })
  if (!entries.some((e) => e.id === input.entryId && e.phone === input.phone))
    throw new QaAccessError("authorization_required")
  return authorization.id
}
export async function validateQaPhoneAuthorization(
  db: DbClient,
  id: string,
  domain: string,
  now: Date,
) {
  const a = await db.qaClientAuthorization.findUnique({
    where: { id },
    include: { grant: true },
  })
  if (
    !a ||
    a.status !== "ACTIVE" ||
    a.revokedAt ||
    a.expiresAt <= now ||
    a.grant.status !== "ACTIVE" ||
    a.grant.revokedAt ||
    a.grant.expiresAt <= now ||
    a.grant.qaDomain !== domain ||
    !(await managedQaDomainEnabled(domain))
  )
    throw new QaAccessError("authorization_required")
}
