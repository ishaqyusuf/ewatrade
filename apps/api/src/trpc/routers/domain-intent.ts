import { randomBytes } from "node:crypto"
import { quoteExpiry } from "../../domains/exchange-rate"

import {
  type EwaTradeRole,
  canManageTenant,
  normalizeRole,
} from "@ewatrade/auth/roles"
import {
  DomainIntentError,
  type DomainIntentRecord,
  bindDomainIntent,
  claimDomainIntent,
  closeDomainIntent,
  consumeDomainPublicBudget,
  createDomainIntent,
  createDomainOrder,
  createDomainQuote,
  getDomainIntentForTenant,
  getDomainRegistrantProfile,
  getPendingOwnerSignup,
  getUnboundDomainIntentForUser,
  hashDomainIntentToken,
  isWebsiteDomainsLaunchApproved,
  linkDomainIntentOrder,
  recordDomainIntentCheck,
  reserveDomainIntentCheckoutAttempt,
} from "@ewatrade/db/queries"
import { providerNameForDomain } from "@ewatrade/domains"
import { TRPCError } from "@trpc/server"

import { initializeDomainOrderCheckout } from "../../domains/checkout"
import { startDomainIntentCheckout } from "../../domains/domain-intent-checkout"
import {
  checkSingleDomain,
  domainSearchClientFromEnv,
  parseDomainQuery,
} from "../../domains/domain-search"
import { saveDomainRegistrant } from "../../domains/registrant"
import {
  claimDomainIntentSchema,
  closeDomainIntentSchema,
  createDomainIntentSchema,
  currentDomainIntentSchema,
  startDomainIntentCheckoutSchema,
} from "../../schemas/domain-intent"
import {
  DOMAIN_REGISTRANT_CONSENT_VERSION,
  DOMAIN_TERMS_VERSION,
  domainRegistrantSchema,
} from "../../schemas/domains"
import {
  authenticatedProcedure,
  createTRPCRouter,
  protectedProcedure,
  publicProcedure,
} from "../init"

const QUOTE_TTL_MINUTES = 15
/** Per trusted network per minute; an unknown network shares one bucket. */
const INTENT_CREATE_LIMIT = 10
const UNKNOWN_NETWORK_LIMIT = 300

export function assertCanManageDomainIntent(role: string) {
  const normalizedRole = normalizeRole(role) as EwaTradeRole | null
  if (!normalizedRole || !canManageTenant(normalizedRole)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to manage domains.",
    })
  }
}

function toTrpcError(error: unknown): never {
  if (error instanceof DomainIntentError) {
    throw new TRPCError({
      code:
        error.code === "NOT_FOUND"
          ? "NOT_FOUND"
          : error.code === "ALREADY_CLAIMED" || error.code === "ALREADY_BOUND"
            ? "CONFLICT"
            : "PRECONDITION_FAILED",
      message: error.message,
    })
  }
  throw error
}

/** What clients see; never the token hash or the claimer's id. */
export function domainIntentView(intent: DomainIntentRecord) {
  return {
    attachedToStore: Boolean(intent.storeId),
    createdAt: intent.createdAt.toISOString(),
    domain: intent.normalizedDomain,
    id: intent.id,
    isPremium: intent.isPremium,
    lastCheckedAt: intent.lastCheckedAt?.toISOString() ?? null,
    order: intent.domainOrder
      ? {
          amount: {
            amountMinor: intent.domainOrder.amountMinor,
            currencyCode: intent.domainOrder.currencyCode,
          },
          checkoutUrl: intent.domainOrder.checkoutUrl,
          id: intent.domainOrder.id,
          paymentStatus: intent.domainOrder.paymentStatus,
          registrationStatus: intent.domainOrder.registrationStatus,
        }
      : null,
    paidAt: intent.paidAt?.toISOString() ?? null,
    payLaterAt: intent.payLaterAt?.toISOString() ?? null,
    source:
      intent.source === "NEW_BUSINESS" ? "new_business" : "existing_business",
    status: intent.status,
    storeId: intent.storeId,
    tld: intent.tld as "com" | "com.ng",
  } as const
}

export type DomainIntentView = ReturnType<typeof domainIntentView>

function intentCallbackUrl(
  surface: "dashboard" | "mobile",
  intentId: string,
  domainOrderId: string,
) {
  let base: string
  if (surface === "mobile") {
    base =
      process.env.DOMAIN_MOBILE_CALLBACK_URL?.trim() ||
      "ewatrade://domain-management-modal"
  } else {
    const configured = process.env.DOMAIN_INTENT_CALLBACK_URL?.trim()
    const dashboard = process.env.DOMAIN_DASHBOARD_CALLBACK_URL?.trim()
    if (configured) base = configured
    else if (dashboard) base = new URL("/setup/domain", dashboard).href
    else
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "DOMAIN_INTENT_CALLBACK_URL is not configured.",
      })
  }
  const url = new URL(base)
  url.searchParams.set("intent", intentId)
  url.searchParams.set("domainOrderId", domainOrderId)
  return url.toString()
}

const gatedProtected = protectedProcedure.use(({ next }) => {
  if (!isWebsiteDomainsLaunchApproved()) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Website & domain isn’t available yet.",
    })
  }
  return next()
})

const gatedAuthenticated = authenticatedProcedure.use(({ next }) => {
  if (!isWebsiteDomainsLaunchApproved()) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Website & domain isn’t available yet.",
    })
  }
  return next()
})

export const domainIntentRouter = createTRPCRouter({
  /**
   * Public: remember "this visitor wants this name". The server checks the
   * name itself (the client's `checked` is only a hint); offline saves it as
   * UNCHECKED for the re-check job. The token is shown once and only its
   * hash is stored.
   */
  create: publicProcedure
    .input(createDomainIntentSchema)
    .mutation(async ({ ctx, input }) => {
      if (!isWebsiteDomainsLaunchApproved()) {
        return { status: "disabled" as const }
      }
      const allowed = await consumeDomainPublicBudget(ctx.db, {
        limitPerMinute: ctx.privacyClientIp
          ? INTENT_CREATE_LIMIT
          : UNKNOWN_NETWORK_LIMIT,
        network: ctx.privacyClientIp,
        scope: "domain-intent",
      })
      if (!allowed) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "Too many requests. Try again in a minute.",
        })
      }
      const parsed = parseDomainQuery(input.domain, "com.ng")
      if (parsed.status === "invalid") return parsed
      const domain = parsed.domains[0] as string
      const check = await checkSingleDomain(domainSearchClientFromEnv(), domain)
      const token = randomBytes(32).toString("base64url")
      const intent = await createDomainIntent(ctx.db, {
        checkedAt: check.status === "offline" ? null : new Date(),
        isPremium:
          check.status === "offline" ? false : check.availability.isPremium,
        normalizedDomain: domain,
        source:
          input.source === "new_business"
            ? "NEW_BUSINESS"
            : "EXISTING_BUSINESS",
        status:
          check.status === "offline"
            ? "UNCHECKED"
            : check.status === "taken"
              ? "TAKEN"
              : "AVAILABLE",
        tld: parsed.tld,
        tokenHash: hashDomainIntentToken(token),
      })
      return {
        domain: intent.normalizedDomain,
        isPremium: intent.isPremium,
        status: "ok" as const,
        intentStatus: intent.status,
        token,
      }
    }),

  /**
   * New-business path, right after account creation: claims the token for
   * this user (once, ever). If the user already has a pending setup store,
   * the intent is bound to it now; otherwise the store-creation hook binds
   * it when /setup creates the business.
   */
  claim: gatedAuthenticated
    .input(claimDomainIntentSchema)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.session.user.id
      try {
        let intent = await claimDomainIntent(ctx.db, {
          tokenHash: hashDomainIntentToken(input.token),
          userId,
        })
        if (!intent.tenantId) {
          const pending = await getPendingOwnerSignup(ctx.db, userId).catch(
            () => null,
          )
          const store = pending?.tenant.stores[0]
          if (pending && store) {
            intent = await bindDomainIntent(ctx.db, {
              intentId: intent.id,
              storeId: store.id,
              tenantId: pending.tenantId,
              userId,
            })
          }
        }
        return domainIntentView(intent)
      } catch (error) {
        toTrpcError(error)
      }
    }),

  /** Existing-business path: claim and bind to the signed-in business. */
  claimForCurrentBusiness: gatedProtected
    .input(claimDomainIntentSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomainIntent(ctx.tenantContext.membership.role)
      const store =
        ctx.tenantContext.activeStore ?? ctx.tenantContext.stores[0] ?? null
      if (!store) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Create a store before adding a domain.",
        })
      }
      try {
        const intent = await claimDomainIntent(ctx.db, {
          tokenHash: hashDomainIntentToken(input.token),
          userId: ctx.session.user.id,
        })
        return domainIntentView(
          await bindDomainIntent(ctx.db, {
            intentId: intent.id,
            storeId: store.id,
            tenantId: ctx.tenantContext.tenant.id,
            userId: ctx.session.user.id,
          }),
        )
      } catch (error) {
        toTrpcError(error)
      }
    }),

  /**
   * The business's current (or a given) intent, tenant-scoped. Safety net:
   * an owner with a claimed but unbound intent gets it bound to the active
   * store here, in case the store was created by a path without the hook.
   */
  current: gatedProtected
    .input(currentDomainIntentSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageDomainIntent(ctx.tenantContext.membership.role)
      const tenantId = ctx.tenantContext.tenant.id
      const found = await getDomainIntentForTenant(ctx.db, {
        intentId: input?.intentId,
        tenantId,
      })
      if (found) return domainIntentView(found)
      if (input?.intentId) return null
      const store =
        ctx.tenantContext.activeStore ?? ctx.tenantContext.stores[0] ?? null
      const unbound =
        normalizeRole(ctx.tenantContext.membership.role) === "OWNER" && store
          ? await getUnboundDomainIntentForUser(ctx.db, {
              userId: ctx.session.user.id,
            })
          : null
      if (!unbound || !store) return null
      const bound = await bindDomainIntent(ctx.db, {
        intentId: unbound.id,
        storeId: store.id,
        tenantId,
        userId: ctx.session.user.id,
      }).catch(() => null)
      return bound ? domainIntentView(bound) : null
    }),

  /** Registrant (domain owner) details; same profile as `domains`. */
  saveRegistrant: gatedProtected
    .input(domainRegistrantSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomainIntent(ctx.tenantContext.membership.role)
      return saveDomainRegistrant(ctx.db, ctx.tenantContext.tenant.id, input)
    }),

  /** Versions the payment page must send with consent and checkout. */
  versions: gatedProtected.query(() => ({
    consentVersion: DOMAIN_REGISTRANT_CONSENT_VERSION,
    termsVersion: DOMAIN_TERMS_VERSION,
  })),

  startCheckout: gatedProtected
    .input(startDomainIntentCheckoutSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomainIntent(ctx.tenantContext.membership.role)
      const tenantId = ctx.tenantContext.tenant.id
      const load = () =>
        getDomainIntentForTenant(ctx.db, {
          intentId: input.intentId,
          tenantId,
        })

      return startDomainIntentCheckout({
        createOrder: async (order) => {
          try {
            return await createDomainOrder(ctx.db, {
              ...order,
              tenantId,
              termsAcceptedAt: new Date(),
              termsVersion: input.termsVersion,
            })
          } catch (error) {
            throw new TRPCError({
              code: "CONFLICT",
              message:
                error instanceof Error
                  ? error.message
                  : "Checkout could not be started.",
            })
          }
        },
        createQuote: async (quote) => {
          const expiresAt = quoteExpiry(QUOTE_TTL_MINUTES, quote.rateExpiresAt)
          return createDomainQuote(ctx.db, {
            exchangeRate: quote.exchangeRate,
            expiresAt,
            isPremium: quote.availability.isPremium,
            normalizedDomain: quote.availability.domain,
            provider: providerNameForDomain(quote.availability.domain),
            providerCostMinor: quote.providerCost.amountMinor,
            providerCurrencyCode: quote.providerCost.currencyCode,
            renewalPriceMinor: quote.renewal?.amountMinor ?? null,
            retailCurrencyCode: quote.registration.currencyCode,
            retailPriceMinor: quote.registration.amountMinor,
            storeId: quote.storeId,
            tenantId,
            tld: quote.tld,
          })
        },
        initializeCheckout: (order) =>
          initializeDomainOrderCheckout(ctx.db, {
            callbackUrl: (orderId) =>
              intentCallbackUrl(input.surface, input.intentId, orderId),
            metadata: { domainIntentId: input.intentId },
            order,
            tenantId,
          }),
        linkOrder: (domainOrderId) =>
          linkDomainIntentOrder(ctx.db, {
            domainOrderId,
            intentId: input.intentId,
            tenantId,
          }),
        loadIntent: load,
        recordCheck: (check) =>
          recordDomainIntentCheck(ctx.db, {
            checkedAt: new Date(),
            intentId: input.intentId,
            isPremium: check.isPremium,
            status: check.status,
          }),
        registrantProfileId: async () =>
          (await getDomainRegistrantProfile(ctx.db, { tenantId }))?.id ?? null,
        reserveAttempt: (expected) =>
          reserveDomainIntentCheckoutAttempt(ctx.db, {
            expectedAttempt: expected,
            intentId: input.intentId,
            tenantId,
          }),
        search: domainSearchClientFromEnv(),
      })
    }),

  /** "Pay later" keeps the intent open; "cancel" closes it for good. */
  close: gatedProtected
    .input(closeDomainIntentSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomainIntent(ctx.tenantContext.membership.role)
      try {
        return domainIntentView(
          await closeDomainIntent(ctx.db, {
            action: input.action,
            intentId: input.intentId,
            tenantId: ctx.tenantContext.tenant.id,
          }),
        )
      } catch (error) {
        toTrpcError(error)
      }
    }),
})
