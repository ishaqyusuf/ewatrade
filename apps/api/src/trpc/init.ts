import { type Session, auth, parseCookieHeader } from "@ewatrade/auth"
import { prisma } from "@ewatrade/db"
import { isBearerSessionPrivacyBlocked } from "@ewatrade/db/account-privacy-access"
import { isLegalSignupSessionBlocked } from "@ewatrade/db/legal-session-access"
import {
  tracePhase,
  traceSynchronousPhase,
} from "@ewatrade/db/performance-tracing"
import type { TenantContext } from "@ewatrade/db/queries"
import {
  OwnerSignupSetupError,
  RetailOpsSubscriptionError,
  getActiveTenantForUser,
  getCustomerAccountAgeStatus,
  getEligibleTenantForUser,
  getWorkspaceReadPreference,
  isEligibleAccountAgeBand,
  validateQaDerivedSession,
} from "@ewatrade/db/queries"
import { ruleRejectedError, toPublicError } from "@ewatrade/errors"
import { dashboardProcedure } from "@ewatrade/events/dashboard-workflows"
import { dashboardCommandId } from "@ewatrade/events/server-dashboard"
import { recordDashboardOutcome } from "@ewatrade/jobs/product-analytics"
import {
  getTrustedInternalClientIp,
  getTrustedPrivacyNetworkSource,
  getTrustedQaNetworkSource,
} from "@ewatrade/utils/qa-network-source"
import { isQaForbiddenRuntime } from "@ewatrade/utils/qa-policy"
import { evaluateQaProviderPolicy } from "@ewatrade/utils/qa-provider-policy"
import { TRPCError, initTRPC } from "@trpc/server"
import type { Context } from "hono"
import superjson from "superjson"
import {
  captureAssistantProcedureEvents,
  isAssistantEventProcedure,
} from "../assistant/analytics"
import {
  type RequestIdentity,
  isLinkedAssistantIdentity,
  refreshLinkedAssistantIdentity,
  requireBrowserIdentity,
} from "../assistant/channel-principal"
import { assertLinkedAssistantRead } from "../assistant/channel-read-policy"
import { findShoppingErrorCode } from "../shopping/errors"
import {
  qaLiveEffectForProcedure,
  qaProviderAdapterForProcedure,
} from "../utils/qa-provider-operation"
import {
  type QaSessionScope,
  isQaDerivedSessionAllowed,
} from "../utils/qa-session-access"
import { getRequestTrace } from "../utils/request-trace"
import { safeCompare } from "../utils/safe-compare"
import { scopeStaffRequest } from "../utils/staff-request-access"
import { withStaffWriteTransaction } from "../utils/staff-write-transaction"
import { stripForwardPageDirection } from "./infinite-query-input"
import { createRequestReadContext } from "./request-read-context"
import {
  readSessionUserHint,
  rememberSessionUser,
  sessionCookieToken,
} from "./session-user-hint"

type AuthenticatedSession = Session

export type TRPCContext = {
  readContext?: ReturnType<typeof createRequestReadContext>
  requestHeaders: Headers
  db: typeof prisma
  session: RequestIdentity | null
  /** Server-only capability context; never read from headers or request input. */
  assistantReadCapabilityId?: string
  assistantConversationId?: string
  tenantSlug: string | null
  tenantContext: TenantContext | null
  tenantId: string | null
  requestId: string
  cfRay: string | null
  isInternalRequest: boolean
  forcePrimary: boolean
  customerConversationCredential?: string | null
  customerConversationInstallation?: string | null
  origin: string | null
  clientIp: string | null
  privacyClientIp: string | null
  userAgent: string | null
  activeStoreId: string | null
  qaSessionScope: QaSessionScope | null
  /** This request's own admission read, started beside the session read. */
  earlyAdmission?: EarlyAdmission
}

type TenantScopeInput = {
  userId: string
  tenantSlug: string | null
  storeId: string | null
}
type EarlyAdmission = {
  input: TenantScopeInput
  read: ReturnType<typeof getEligibleTenantForUser>
}

/** Keeps an unused early read from surfacing as an unhandled rejection. */
function early<T>(read: Promise<T>) {
  read.catch(() => undefined)
  return read
}

/**
 * The legal and scope reads a hinted user's request would make once its
 * session validates, started now. Inputs mirror createTRPCContext and
 * readCurrentTenantContext exactly; any mismatch there drops the result.
 */
function startScopeReads(
  method: string,
  input: {
    userId: string
    explicitTenantSlug: string | undefined
    cookieTenantSlug: string | undefined
    activeStoreId: string | null
  },
) {
  const { userId, explicitTenantSlug, cookieTenantSlug, activeStoreId } = input
  const remembered =
    explicitTenantSlug === undefined && cookieTenantSlug
      ? cookieTenantSlug
      : null
  const admissionInput = {
    userId,
    tenantSlug: explicitTenantSlug ?? remembered ?? null,
    storeId: activeStoreId,
  }
  return {
    legalBlocked: early(
      tracePhase("legal", () => isLegalSignupSessionBlocked(prisma, userId)),
    ),
    preference:
      remembered && method === "GET"
        ? early(
            tracePhase("scope", () =>
              getWorkspaceReadPreference(prisma, {
                userId,
                tenantSlug: remembered,
                storeId: activeStoreId,
                qaScope: null,
              }),
            ),
          )
        : null,
    membership:
      remembered && method !== "GET"
        ? early(
            tracePhase("scope", () =>
              prisma.membership.findFirst({
                where: {
                  userId,
                  status: "ACTIVE",
                  tenant: { slug: remembered, isActive: true },
                },
                select: { id: true },
              }),
            ),
          )
        : null,
    // A GET with a remembered business takes its scope from the preference.
    admission:
      remembered && method === "GET"
        ? undefined
        : {
            input: admissionInput,
            read: early(
              tracePhase("scope", () =>
                getEligibleTenantForUser(prisma, admissionInput),
              ),
            ),
          },
  }
}

function getBearerToken(authorization: string | null | undefined) {
  const [scheme, token] = authorization?.split(/\s+/, 2) ?? []

  if (scheme?.toLowerCase() !== "bearer" || !token) {
    return null
  }

  return token
}

async function getSessionFromBearer(
  bearerToken: string | null,
): Promise<AuthenticatedSession | null> {
  if (!bearerToken) {
    return null
  }

  const now = new Date()
  // The privacy gate is keyed through the same session row, so both reads run
  // together instead of waiting for the user id first.
  const [session, closing] = await Promise.all([
    prisma.session.findFirst({
      where: {
        expiresAt: { gt: now },
        OR: [{ id: bearerToken }, { token: bearerToken }],
      },
      select: {
        id: true,
        token: true,
        userId: true,
        expiresAt: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            image: true,
            firstName: true,
            lastName: true,
            displayName: true,
            avatarUrl: true,
            isPlatformAdmin: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    }),
    isBearerSessionPrivacyBlocked(prisma, { bearerToken, now }),
  ])

  if (!session?.user || closing) {
    return null
  }

  return {
    session: {
      id: session.id,
      token: session.token,
      userId: session.userId,
      expiresAt: session.expiresAt,
      ipAddress: session.ipAddress,
      userAgent: session.userAgent,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    },
    user: session.user,
  } as AuthenticatedSession
}

export const createTRPCContext = async (
  _: unknown,
  c: Context,
): Promise<TRPCContext> =>
  tracePhase("context", async () => {
    const { requestId, cfRay } = getRequestTrace(c.req)
    const bearerToken = getBearerToken(
      c.req.header("authorization") ?? c.req.header("x-app-authorization"),
    )
    const internalKey = c.req.header("x-internal-key")
    const expectedInternalKey = process.env.INTERNAL_API_KEY
    const isInternalRequest = safeCompare(internalKey, expectedInternalKey)
    const requestCookies = parseCookieHeader(c.req.header("cookie"))
    const explicitTenantSlug = c.req.header("x-tenant-slug")
    const cookieTenantSlug = requestCookies.get("ewatrade.active_tenant_slug")
    const activeStoreId =
      c.req.header("x-store-id") ??
      requestCookies.get("ewatrade.active_store_id") ??
      null
    const cookieToken = sessionCookieToken(requestCookies)
    // A known token's user lets the legal and scope reads start beside the
    // session read. They are used only if that session validates for the same
    // user below (see session-user-hint.ts); nothing is skipped or cached.
    const hintedUserId =
      readSessionUserHint(cookieToken) ?? readSessionUserHint(bearerToken)
    const earlyReads = hintedUserId
      ? startScopeReads(c.req.method, {
          userId: hintedUserId,
          explicitTenantSlug,
          cookieTenantSlug,
          activeStoreId,
        })
      : null
    const cookieSession = await tracePhase("auth", () =>
      auth.api.getSession({
        headers: c.req.raw.headers,
      }),
    )
    const candidateSession =
      cookieSession ??
      (await tracePhase("auth", () => getSessionFromBearer(bearerToken)))
    // QA-derived sessions prove their scope first: the preference depends on it.
    const qaSessionValidation = candidateSession
      ? candidateSession.session.token.startsWith("qas_")
        ? await tracePhase("sessionProof", () =>
            validateQaDerivedSession(prisma, candidateSession.session.id),
          )
        : { active: true, scope: null }
      : { active: false, scope: null }
    // A remembered business is only a suggestion. Explicit tenant headers stay strict.
    const rememberedBusiness =
      explicitTenantSlug === undefined &&
      cookieTenantSlug &&
      candidateSession &&
      qaSessionValidation.active
        ? { userId: candidateSession.user.id, tenantSlug: cookieTenantSlug }
        : null
    // Early reads count only for the same, non-QA user; otherwise they are
    // dropped and the reads below start now, exactly as without a hint.
    const reuse =
      earlyReads &&
      candidateSession?.user.id === hintedUserId &&
      qaSessionValidation.active &&
      qaSessionValidation.scope === null
        ? earlyReads
        : null
    // Independent reads for one actor run together; a refused session drops
    // the preference result below, so nothing it read reaches the request.
    const preferenceRead =
      rememberedBusiness && c.req.method === "GET"
        ? (reuse?.preference ??
          tracePhase("scope", () =>
            getWorkspaceReadPreference(prisma, {
              ...rememberedBusiness,
              storeId: qaSessionValidation.scope?.storeId ?? activeStoreId,
              qaScope: qaSessionValidation.scope,
            }),
          ))
        : null
    const membershipRead =
      rememberedBusiness && c.req.method !== "GET"
        ? (reuse?.membership ??
          tracePhase("scope", () =>
            prisma.membership.findFirst({
              where: {
                userId: rememberedBusiness.userId,
                status: "ACTIVE",
                tenant: { slug: rememberedBusiness.tenantSlug, isActive: true },
              },
              select: { id: true },
            }),
          ))
        : null
    const [legalSessionAllowed, preference, membership] = await Promise.all([
      candidateSession && qaSessionValidation.active
        ? (
            reuse?.legalBlocked ??
            tracePhase("legal", () =>
              isLegalSignupSessionBlocked(prisma, candidateSession.user.id),
            )
          ).then((blocked) => !blocked)
        : false,
      preferenceRead,
      membershipRead,
    ])
    const session =
      qaSessionValidation.active && legalSessionAllowed
        ? candidateSession
        : null
    const cookiePreference = session ? preference : null
    const cookieMembership = session ? (preference ?? membership) : null
    const preferenceScope = cookiePreference?.scope
    const tenantSlug =
      explicitTenantSlug ?? (cookieMembership ? cookieTenantSlug : null) ?? null
    if (session && !session.session.token.startsWith("qas_"))
      rememberSessionUser(
        [cookieSession ? cookieToken : bearerToken, session.session.token],
        session.user.id,
      )

    return {
      earlyAdmission: session && reuse ? reuse.admission : undefined,
      readContext: session
        ? createRequestReadContext(
            c.req.method,
            cookiePreference
              ? {
                  db: prisma,
                  userId: session.user.id,
                  read: async () =>
                    assertEligibleAccountAge(
                      isEligibleAccountAgeBand(cookiePreference.user.ageBand),
                    ),
                }
              : undefined,
            preferenceScope
              ? {
                  db: prisma,
                  input: preferenceScope.input,
                  read: async () => preferenceScope.tenantContext,
                }
              : undefined,
          )
        : undefined,
      requestHeaders: c.req.raw.headers,
      db: prisma,
      session,
      tenantSlug,
      tenantContext: null,
      tenantId: null,
      requestId,
      cfRay,
      isInternalRequest,
      forcePrimary: c.req.header("x-force-primary") === "true",
      customerConversationCredential:
        c.req.header("x-store-conversation-credential") ?? null,
      customerConversationInstallation:
        c.req.header("x-store-conversation-installation") ?? null,
      origin: c.req.header("origin") ?? null,
      clientIp: getTrustedQaNetworkSource({
        env: process.env,
        getHeader: (name) => c.req.header(name),
      }),
      privacyClientIp:
        getTrustedInternalClientIp({
          isInternalRequest,
          getHeader: (name) => c.req.header(name),
        }) ??
        getTrustedPrivacyNetworkSource({
          env: process.env,
          getHeader: (name) => c.req.header(name),
        }),
      userAgent: c.req.header("user-agent") ?? null,
      activeStoreId,
      qaSessionScope: qaSessionValidation.scope,
    }
  })

const t = initTRPC.context<TRPCContext>().create({
  transformer: {
    serialize: (value) =>
      traceSynchronousPhase("serialization", () => superjson.serialize(value)),
    deserialize: (value) => superjson.deserialize(value),
  },
  errorFormatter({ shape, error, ctx }) {
    const setupError =
      error.cause instanceof OwnerSignupSetupError
        ? error.cause
        : error.cause?.cause instanceof OwnerSignupSetupError
          ? error.cause.cause
          : null
    const appError = {
      ...toPublicError(error),
      requestId: ctx?.requestId,
    }
    return {
      ...shape,
      message: appError.message,
      data: {
        ...shape.data,
        appError,
        ownerSignupBusinessId: setupError?.businessId,
        shoppingErrorCode: findShoppingErrorCode(error),
        stack: undefined,
      },
    }
  },
})

export const createTRPCRouter = t.router
export const createCallerFactory = t.createCallerFactory
export const mergeRouters = t.mergeRouters

const withTimingMiddleware = t.middleware(async (opts) => {
  const startedAt = performance.now()
  const result = await opts.next()

  if (process.env.DEBUG_PERF === "true") {
    console.info("[perf:trpc]", {
      path: opts.path,
      durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
    })
  }

  return result
})

const withPrimaryDbMiddleware = t.middleware(async (opts) => opts.next())

// Infinite queries send `direction: "forward"`; strict paged inputs would
// reject it, so it is dropped before any input parser runs.
const stripForwardPageDirectionMiddleware = t.middleware(async (opts) => {
  if (opts.type !== "query") return opts.next()
  const { getRawInput } = opts
  return opts.next({
    getRawInput: async () => stripForwardPageDirection(await getRawInput()),
  })
})

const requireAuthMiddleware = t.middleware(async (opts) => {
  const session = requireBrowserIdentity(opts.ctx.session)

  if (!session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "You must be signed in to continue.",
    })
  }

  return opts.next({
    ctx: {
      ...opts.ctx,
      session,
    },
  })
})

const requireGlobalAuthMiddleware = t.middleware(async (opts) => {
  const session = requireBrowserIdentity(opts.ctx.session)
  if (!session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "You must be signed in to continue.",
    })
  }
  if (
    !isQaDerivedSessionAllowed(
      "authenticated_global",
      Boolean(opts.ctx.qaSessionScope),
    )
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This QA session is limited to its selected business and Store.",
    })
  }
  return opts.next({ ctx: { ...opts.ctx, session } })
})

async function requireEligibleAccountAge(
  db: TRPCContext["db"],
  userId: string,
) {
  const age = await tracePhase("legal", () =>
    getCustomerAccountAgeStatus(db, userId),
  )
  assertEligibleAccountAge(age.eligible)
}

function assertEligibleAccountAge(eligible: boolean) {
  if (!eligible) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Choose an eligible age range before opening your workspace.",
    })
  }
}

/** QA businesses never open in production, whatever session reached them. */
function assertTenantAllowedInRuntime(tenantContext: TenantContext) {
  if (
    tenantContext.tenant.dataClassification === "QA" &&
    isQaForbiddenRuntime()
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "QA businesses are not available in production.",
    })
}

/** Shared by protected tRPC and authenticated byte transports. */
export async function resolveProtectedTenantContext(
  ctx: TRPCContext,
  recoverStoreSelection = false,
  reuseQueryReads = false,
) {
  const { session } = ctx

  if (isLinkedAssistantIdentity(session)) {
    const resolved = await refreshLinkedAssistantIdentity(ctx.db, session)
    if (
      ctx.qaSessionScope ||
      ctx.isInternalRequest ||
      (ctx.tenantSlug &&
        ctx.tenantSlug !== resolved.tenantContext.tenant.slug) ||
      (ctx.activeStoreId && ctx.activeStoreId !== resolved.scope.storeId)
    )
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Assistant channel scope changed.",
      })
    assertTenantAllowedInRuntime(resolved.tenantContext)
    return {
      ...ctx,
      session: resolved.identity,
      tenantContext: resolved.tenantContext,
      tenantId: resolved.scope.tenantId,
      tenantSlug: resolved.tenantContext.tenant.slug,
      activeStoreId: resolved.scope.storeId,
      assistantConversationId: resolved.conversation.id,
    }
  }

  if (!session) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "You must be signed in to continue.",
    })
  }

  const tenantContext = await readCurrentTenantContext(
    ctx,
    session,
    recoverStoreSelection,
    reuseQueryReads,
  )

  if (!tenantContext) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Tenant not found",
    })
  }

  if (
    ctx.qaSessionScope &&
    (tenantContext.tenant.id !== ctx.qaSessionScope.tenantId ||
      tenantContext.membership.id !== ctx.qaSessionScope.membershipId ||
      tenantContext.activeStore?.id !== ctx.qaSessionScope.storeId)
  ) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This QA session is scoped to another business or Store.",
    })
  }

  if (tenantContext.tenant.qaPurgeStartedAt) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This QA tenant is being permanently purged.",
    })
  }
  assertTenantAllowedInRuntime(tenantContext)

  return { ...ctx, session, tenantContext, tenantId: tenantContext.tenant.id }
}

async function readCurrentTenantContext(
  ctx: TRPCContext,
  session: NonNullable<TRPCContext["session"]>,
  recoverStoreSelection: boolean,
  reuseQueryReads: boolean,
) {
  if (ctx.tenantContext) return ctx.tenantContext
  const memo =
    reuseQueryReads && !isLinkedAssistantIdentity(session)
      ? ctx.readContext
      : undefined
  const input = {
    storeId:
      ctx.qaSessionScope?.storeId ??
      (recoverStoreSelection ? null : ctx.activeStoreId),
    userId: session.user.id,
    tenantSlug: ctx.tenantSlug,
  }
  // One round trip for age and Tenant: membership rows come back only for an
  // eligible age (filtered in SQL), and age is still rejected before scope.
  let admission: ReturnType<typeof getEligibleTenantForUser> | undefined
  const earlyAdmission = ctx.earlyAdmission
  const admit = () => {
    admission ??=
      earlyAdmission &&
      ctx.db === prisma &&
      earlyAdmission.input.userId === input.userId &&
      earlyAdmission.input.tenantSlug === (input.tenantSlug ?? null) &&
      earlyAdmission.input.storeId === (input.storeId ?? null)
        ? earlyAdmission.read
        : tracePhase("scope", () => getEligibleTenantForUser(ctx.db, input))
    return admission
  }
  if (!memo) {
    const { eligible, tenantContext } = await admit()
    assertEligibleAccountAge(eligible)
    return tenantContext
  }
  // An age miss reads age and Tenant together; the Tenant read below reuses it.
  await memo.eligibility(ctx.db, session.user.id, async () =>
    assertEligibleAccountAge((await admit()).eligible),
  )
  return memo.tenant(ctx.db, input, async () =>
    admission
      ? (await admission).tenantContext
      : tracePhase("scope", () => getActiveTenantForUser(ctx.db, input)),
  )
}

const withTenantPermissionMiddleware = t.middleware(async (opts) => {
  // Directory/context reads repair a revoked Store preference. Operational
  // requests keep the explicit Store and fail instead of switching silently.
  const recover =
    opts.type === "query" &&
    ["tenant.current", "tenant.stores", "tenant.storeContext"].includes(
      opts.path,
    )
  return opts.next({
    ctx: await resolveProtectedTenantContext(
      opts.ctx,
      recover,
      opts.type === "query",
    ),
  })
})

const requireTenantPrincipal = t.middleware(async (opts) => {
  const identity = opts.ctx.session
  if (!isLinkedAssistantIdentity(identity)) {
    const session = requireBrowserIdentity(identity)
    return opts.next({ ctx: { ...opts.ctx, session } })
  }
  if (opts.type !== "query")
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Use an exact assistant proposal to make changes.",
    })
  return opts.next({ ctx: { ...opts.ctx, session: identity } })
})

const enforceLinkedAssistantRead = t.middleware(async (opts) => {
  if (
    isLinkedAssistantIdentity(opts.ctx.session) &&
    opts.ctx.session.purpose !== "GENERAL"
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This read belongs to the business assistant.",
    })
  if (isLinkedAssistantIdentity(opts.ctx.session))
    assertLinkedAssistantRead({
      channel: opts.ctx.session.channel,
      capabilityId: opts.ctx.assistantReadCapabilityId,
      path: opts.path,
      type: opts.type,
      role: opts.ctx.tenantContext?.membership.role ?? "",
    })
  return opts.next()
})

// Outside the staff transaction: next() resolves only after commit has succeeded.
const captureDashboardOutcome = t.middleware(async (opts) => {
  const result = await opts.next()
  if (
    opts.type === "mutation" &&
    opts.ctx.session &&
    !opts.ctx.isInternalRequest &&
    isAssistantEventProcedure(opts.path)
  )
    try {
      void captureAssistantProcedureEvents(opts.ctx, {
        path: opts.path,
        rawInput: await opts.getRawInput(),
        result: result.ok
          ? { ok: true, data: result.data }
          : { ok: false, errorCode: result.error.code },
      })
    } catch {
      /* Optional capture cannot fail a committed business operation. */
    }
  if (
    process.env.NEXT_PUBLIC_LOGLY_DASHBOARD_ENABLED !== "true" ||
    opts.ctx.requestHeaders.get("x-ewatrade-analytics") !== "allowed" ||
    opts.type !== "mutation" ||
    !result.ok ||
    !opts.ctx.session ||
    opts.ctx.isInternalRequest ||
    !dashboardProcedure(opts.path)
  )
    return result
  try {
    const tenant = opts.ctx.tenantContext?.tenant
    await recordDashboardOutcome({
      headers: opts.ctx.requestHeaders,
      principal: {
        userId: opts.ctx.session.user.id,
        email: opts.ctx.session.user.email,
        internal: opts.ctx.session.user.isPlatformAdmin === true,
        tenantId: tenant?.id,
        tenantName: tenant?.name,
        dataClassification: tenant?.dataClassification,
        role: opts.ctx.tenantContext?.membership.role,
        qaSession: Boolean(opts.ctx.qaSessionScope),
      },
      path: opts.path,
      output: result.data,
      requestId: opts.ctx.requestId,
      commandId: dashboardCommandId(await opts.getRawInput()),
    })
  } catch {
    /* Optional capture cannot fail a committed business operation. */
  }
  return result
})

const enforceStaffWriteTransaction = t.middleware(async (opts) => {
  if (
    opts.type !== "mutation" ||
    // Proposal services lock and reread membership inside their own transaction.
    opts.path.startsWith("assistant.") ||
    opts.path.startsWith("assistantChannels.") ||
    opts.ctx.tenantContext?.staffAccess?.mode !== "SCOPED" ||
    ["OWNER", "ADMIN"].includes(opts.ctx.tenantContext.staffAccess.businessRole)
  )
    return opts.next()
  return withStaffWriteTransaction(opts.ctx, async (ctx) => {
    if (!ctx.tenantContext)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Staff context unavailable.",
      })
    const result = await opts.next({
      ctx: { db: ctx.db, tenantContext: ctx.tenantContext },
    })
    if (!result.ok) throw result.error
    return result
  })
})

const enforceStaffStoreAccess = t.middleware(async (opts) => {
  const raw = await opts.getRawInput()
  const scoped = await scopeStaffRequest(opts.ctx, opts.path, opts.type, raw)
  return opts.next({ getRawInput: async () => scoped })
})

const enforceQaProviderBoundary = t.middleware(async (opts) => {
  const tenant = opts.ctx.tenantContext?.tenant
  const operation = qaLiveEffectForProcedure(opts.path)
  if (!tenant || tenant.dataClassification !== "QA" || !operation) {
    return opts.next()
  }

  const decision = evaluateQaProviderPolicy({
    adapter: qaProviderAdapterForProcedure(
      opts.path,
      process.env,
      Boolean(opts.ctx.qaSessionScope),
    ),
    operation,
    tenantDataClassification: "QA",
  })
  if (decision.allowed) return opts.next()

  const qaSession = opts.ctx.session?.session
    ? await opts.ctx.db.session.findUnique({
        select: { qaAuthorizationId: true },
        where: { id: opts.ctx.session.session.id },
      })
    : null
  await opts.ctx.db.qaAccessAuditEvent.create({
    data: {
      authorizationId: qaSession?.qaAuthorizationId,
      eventType: "provider_operation_blocked",
      metadata: { operation, procedure: opts.path },
      outcome: decision.code,
    },
  })
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message: decision.message,
    cause: ruleRejectedError(
      new Error(decision.message),
      "qa.providerBoundary",
    ),
  })
})

// Plan limits and Free-plan feature gates surface as 403s carrying the
// server-authored upgrade text (see @ewatrade/errors PLAN_* codes).
const mapRetailOpsPlanErrors = t.middleware(async (opts) => {
  const result = await opts.next()
  if (!result.ok && result.error.cause instanceof RetailOpsSubscriptionError) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: result.error.cause.message,
      cause: result.error.cause,
    })
  }
  return result
})

const requireInternalMiddleware = t.middleware(async (opts) => {
  if (!opts.ctx.isInternalRequest) {
    throw new TRPCError({
      code: "UNAUTHORIZED",
      message: "Internal API key is required.",
    })
  }

  return opts.next()
})

export const publicProcedure = t.procedure
  .use(withTimingMiddleware)
  .use(stripForwardPageDirectionMiddleware)
  .use(withPrimaryDbMiddleware)

export const authenticatedProcedure = publicProcedure
  .use(requireGlobalAuthMiddleware)
  .use(captureDashboardOutcome)

// Mobile entry may authenticate a derived QA session, but its consumers must
// read the server-validated scope instead of enumerating global access.
export const mobileEntryProcedure = publicProcedure.use(requireAuthMiddleware)

// Startup must read or declare this session's own age before Tenant access.
// QA-derived sessions use this only for the two Account age endpoints;
// global Account and platform procedures retain their separate restriction.
export const accountAgeProcedure = publicProcedure.use(requireAuthMiddleware)

export const eligibleAccountProcedure = authenticatedProcedure.use(
  async (opts) => {
    await requireEligibleAccountAge(opts.ctx.db, opts.ctx.session.user.id)
    return opts.next()
  },
)

export const platformAdminProcedure = authenticatedProcedure.use(
  async (opts) => {
    if (!opts.ctx.session?.user.isPlatformAdmin) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "Platform administrator access is required.",
      })
    }

    return opts.next({ ctx: { ...opts.ctx, session: opts.ctx.session } })
  },
)

export const protectedProcedure = publicProcedure
  .use(requireTenantPrincipal)
  .use(withTenantPermissionMiddleware)
  .use(enforceLinkedAssistantRead)
  .use(captureDashboardOutcome)
  .use(enforceStaffWriteTransaction)
  .use(enforceStaffStoreAccess)
  .use(enforceQaProviderBoundary)
  .use(mapRetailOpsPlanErrors)

export const internalProcedure = publicProcedure.use(requireInternalMiddleware)

export const protectedOrInternalProcedure = publicProcedure
  .use(async (opts) => {
    if (opts.ctx.isInternalRequest) {
      return opts.next()
    }

    const { session } = opts.ctx

    if (!session) {
      throw new TRPCError({
        code: "UNAUTHORIZED",
        message: "You must be signed in to continue.",
      })
    }

    const tenantContext = await readCurrentTenantContext(
      opts.ctx,
      session,
      false,
      opts.type === "query",
    )

    if (!tenantContext) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Tenant not found",
      })
    }

    if (
      opts.ctx.qaSessionScope &&
      (tenantContext.tenant.id !== opts.ctx.qaSessionScope.tenantId ||
        tenantContext.membership.id !== opts.ctx.qaSessionScope.membershipId ||
        tenantContext.activeStore?.id !== opts.ctx.qaSessionScope.storeId)
    ) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "This QA session is scoped to another business or Store.",
      })
    }

    return opts.next({
      ctx: {
        ...opts.ctx,
        session,
        tenantContext,
        tenantId: tenantContext.tenant.id,
      },
    })
  })
  .use(captureDashboardOutcome)
  .use(enforceStaffWriteTransaction)
  .use(enforceStaffStoreAccess)
  .use(enforceQaProviderBoundary)
  .use(mapRetailOpsPlanErrors)
