import { createHash, randomBytes, randomUUID } from "node:crypto"
import { resolveTxt } from "node:dns/promises"
import { domainPricing, quoteExpiry } from "../../domains/exchange-rate"
import {
  domainOrderForSurface,
  requireWebsiteDomainPurchase,
} from "./domain-purchase-surface"

import {
  type EwaTradeRole,
  canManageTenant,
  normalizeRole,
} from "@ewatrade/auth/roles"
import {
  createDomainOrder,
  createDomainQuote,
  createExternalDomainConnection,
  disconnectDomainConnection,
  getDomainOrder,
  getDomainRegistrantProfile,
  isWebsiteDomainsLaunchApproved,
  listDomainConnections,
  updateDomainConnectionStatus,
} from "@ewatrade/db/queries"
import { normalizeDomainName, providerNameForDomain } from "@ewatrade/domains"
import { enqueueDomainConnectionVerification } from "@ewatrade/jobs"
import { TRPCError } from "@trpc/server"

import { buildDomainCheckoutCallbackUrl } from "../../domains/callback-url"
import { initializeDomainOrderCheckout } from "../../domains/checkout"
import {
  checkSingleDomain,
  domainSearchClientFromEnv,
  retailPriceForAvailability,
} from "../../domains/domain-search"
import { parseExternalDomain } from "../../domains/external-domain"
import { saveDomainRegistrant } from "../../domains/registrant"
import {
  connectExternalDomainSchema,
  createDomainCheckoutSchema,
  disconnectDomainConnectionSchema,
  domainAvailabilitySchema,
  domainListSchema,
  domainOrderSchema,
  domainRegistrantSchema,
  verifyDomainConnectionSchema,
} from "../../schemas/domains"
import { createTRPCRouter, protectedProcedure } from "../init"

const QUOTE_TTL_MINUTES = 15

function assertCanManageDomains(role: string) {
  const normalizedRole = normalizeRole(role) as EwaTradeRole | null

  if (!normalizedRole || !canManageTenant(normalizedRole)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You do not have permission to manage domains.",
    })
  }
}

function requireEnv(name: string) {
  const value = process.env[name]?.trim()

  if (!value) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `${name} is not configured.`,
    })
  }

  return value
}

function storefrontProjectId() {
  return requireEnv("VERCEL_STOREFRONT_PROJECT_ID")
}

// Website & domain is held back until launch approval (owner, 11 Oct 2026);
// see isWebsiteDomainsLaunchApproved for which environments keep it on.
const domainsProcedure = protectedProcedure.use(({ next }) => {
  if (!isWebsiteDomainsLaunchApproved()) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Website & domain isn’t available yet.",
    })
  }
  return next()
})

const purchaseProcedure = domainsProcedure.use(({ ctx, next }) => {
  requireWebsiteDomainPurchase(ctx.requestHeaders)
  return next()
})

export const domainsRouter = createTRPCRouter({
  /** Lets the apps hide Website & domain before calling anything else. */
  availability: protectedProcedure.query(() => ({
    enabled: isWebsiteDomainsLaunchApproved(),
  })),
  list: domainsProcedure
    .input(domainListSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      return listDomainConnections(ctx.db, {
        query: input.query,
        statuses: input.statuses,
        tenantId: ctx.tenantContext.tenant.id,
      })
    }),

  registrantProfile: purchaseProcedure.query(async ({ ctx }) => {
    assertCanManageDomains(ctx.tenantContext.membership.role)
    const profile = await getDomainRegistrantProfile(ctx.db, {
      tenantId: ctx.tenantContext.tenant.id,
    })

    return profile
      ? {
          consentVersion: profile.consentVersion,
          consentedAt: profile.consentedAt.toISOString(),
          countryCode: profile.countryCode,
          displayName: profile.displayName,
          id: profile.id,
          maskedEmail: profile.maskedEmail,
          updatedAt: profile.updatedAt.toISOString(),
        }
      : null
  }),

  saveRegistrantProfile: purchaseProcedure
    .input(domainRegistrantSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      return saveDomainRegistrant(ctx.db, ctx.tenantContext.tenant.id, input)
    }),

  /**
   * Answered by the domain search service. When it is offline this returns
   * `status: "offline"` ("Waiting for check") and never calls providers
   * directly. Quotes are still created here, server-side only.
   */
  checkAvailability: purchaseProcedure
    .input(domainAvailabilitySchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      const parsed = normalizeDomainName(input.domain)
      const providerName = providerNameForDomain(parsed.normalizedDomain)
      const check = await checkSingleDomain(
        domainSearchClientFromEnv(),
        parsed.normalizedDomain,
      )

      if (check.status === "offline") {
        return {
          available: false,
          domain: parsed.normalizedDomain,
          provider: providerName,
          quote: null,
          status: "offline" as const,
        }
      }

      const availability = check.availability

      if (availability.isPremium) {
        return {
          available: false,
          domain: parsed.normalizedDomain,
          provider: providerName,
          quote: null,
          status: "premium" as const,
        }
      }

      if (!availability.available) {
        return {
          available: false,
          domain: parsed.normalizedDomain,
          provider: providerName,
          quote: null,
          status: "taken" as const,
        }
      }

      if (availability.registrationPrice.amountMinor <= 0) {
        throw new TRPCError({
          code: "BAD_GATEWAY",
          message: "The registrar did not return a purchasable price.",
        })
      }

      const pricing = await domainPricing([availability])
      const retail = retailPriceForAvailability(availability, pricing.env)
      if (!retail)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Pricing is temporarily unavailable for this domain. Try again later.",
        })
      const expiresAt = quoteExpiry(QUOTE_TTL_MINUTES, pricing.rateExpiresAt)
      const quote = await createDomainQuote(ctx.db, {
        exchangeRate: retail.exchangeRate,
        expiresAt,
        isPremium: availability.isPremium,
        normalizedDomain: parsed.normalizedDomain,
        provider: providerName,
        providerCostMinor: retail.providerCost.amountMinor,
        providerCurrencyCode: retail.providerCost.currencyCode,
        renewalPriceMinor: retail.renewal?.amountMinor ?? null,
        retailCurrencyCode: retail.registration.currencyCode,
        retailPriceMinor: retail.registration.amountMinor,
        storeId: input.storeId,
        tenantId: ctx.tenantContext.tenant.id,
        tld: parsed.tld,
      })

      return {
        available: true,
        domain: parsed.normalizedDomain,
        provider: providerName,
        quote,
        status: "available" as const,
      }
    }),

  createCheckout: purchaseProcedure
    .input(createDomainCheckoutSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      const tenantId = ctx.tenantContext.tenant.id
      const paymentReference = `domain_${randomUUID().replaceAll("-", "")}`
      const order = await createDomainOrder(ctx.db, {
        idempotencyKey: input.idempotencyKey,
        paymentReference,
        quoteId: input.quoteId,
        registrantProfileId: input.registrantProfileId,
        tenantId,
        termsAcceptedAt: new Date(),
        termsVersion: input.termsVersion,
      })

      // A retry with the same key reuses the checkout already started:
      // Paystack refuses a second initialize with the same reference.
      return initializeDomainOrderCheckout(ctx.db, {
        callbackUrl: (orderId) =>
          buildDomainCheckoutCallbackUrl({
            baseUrl: requireEnv("DOMAIN_DASHBOARD_CALLBACK_URL"),
            domainOrderId: orderId,
            surface: input.surface,
          }),
        order,
        tenantId,
      })
    }),

  order: domainsProcedure
    .input(domainOrderSchema)
    .query(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      const order = await getDomainOrder(ctx.db, {
        orderId: input.orderId,
        tenantId: ctx.tenantContext.tenant.id,
      })
      return domainOrderForSurface(ctx.requestHeaders, order)
    }),

  connectExternal: domainsProcedure
    .input(connectExternalDomainSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      const parsed = parseExternalDomain(input.domain)
      const token = randomBytes(24).toString("base64url")
      const tokenHash = createHash("sha256").update(token).digest("hex")
      const connection = await createExternalDomainConnection(ctx.db, {
        hostname: parsed.normalizedDomain,
        ownershipTokenHash: tokenHash,
        ownershipTokenValue: token,
        storeId: input.storeId,
        tenantId: ctx.tenantContext.tenant.id,
        vercelProjectId: storefrontProjectId(),
      })

      return {
        id: connection.id,
        hostname: connection.hostname,
        status: connection.status,
        verification: {
          name: connection.verificationRecordName,
          type: connection.verificationRecordType,
          value: connection.verificationRecordValue,
        },
      }
    }),

  disconnect: domainsProcedure
    .input(disconnectDomainConnectionSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      try {
        const connection = await disconnectDomainConnection(ctx.db, {
          connectionId: input.connectionId,
          tenantId: ctx.tenantContext.tenant.id,
        })
        return { id: connection.id, status: connection.status }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "Domain connection not found."
        ) {
          throw new TRPCError({ code: "NOT_FOUND", message: error.message })
        }
        throw error
      }
    }),

  verifyConnection: domainsProcedure
    .input(verifyDomainConnectionSchema)
    .mutation(async ({ ctx, input }) => {
      assertCanManageDomains(ctx.tenantContext.membership.role)
      const connection = await ctx.db.domainConnection.findFirst({
        where: {
          id: input.connectionId,
          tenantId: ctx.tenantContext.tenant.id,
        },
      })

      if (!connection) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "Domain connection not found.",
        })
      }

      if (
        connection.type === "EXTERNAL" &&
        connection.verificationRecordName &&
        connection.verificationRecordValue
      ) {
        const records = await resolveTxt(
          connection.verificationRecordName,
        ).catch(() => [])
        const values = records.map((parts) => parts.join(""))

        if (!values.includes(connection.verificationRecordValue)) {
          return updateDomainConnectionStatus(ctx.db, {
            connectionId: connection.id,
            failureCode: "OWNERSHIP_TXT_NOT_FOUND",
            failureMessage: "The ownership TXT record has not propagated yet.",
            status: "OWNERSHIP_PENDING",
          })
        }
      }

      await updateDomainConnectionStatus(ctx.db, {
        connectionId: connection.id,
        failureCode: null,
        failureMessage: null,
        status: "VERIFYING",
      })
      await enqueueDomainConnectionVerification({
        connectionId: connection.id,
      })

      return { id: connection.id, status: "VERIFYING" as const }
    }),
})
