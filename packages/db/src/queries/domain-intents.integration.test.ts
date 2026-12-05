import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"

import {
  bindClaimedDomainIntentForNewStore,
  claimDomainIntent,
  closeDomainIntent,
  createDomainIntent,
  getDomainIntentForTenant,
  hashDomainIntentToken,
  linkDomainIntentOrder,
  reserveDomainIntentCheckoutAttempt,
} from "./domain-intents"
import {
  completeDomainRegistration,
  createDomainOrder,
  createDomainQuote,
  markDomainOrderPaid,
  startDomainRegistrationAttempt,
  upsertDomainRegistrantProfile,
} from "./domains"

// Domain-first signup on the dev database: a visitor's saved name is claimed at
// signup, moves onto the new store, is paid for last, and the paid order
// registers onto that same store. Self-cleaning QA tenant; no provider or
// payment call is made.
const enabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" &&
  process.env.DATABASE_PROFILE_VERIFIED === "1" &&
  process.env.DEV_PROFILE === "local"
if (enabled) setDefaultTimeout(180_000)
const describeWithDatabase = enabled ? describe : describe.skip

describeWithDatabase("domain-first signup on the dev database", () => {
  test("claims, binds, pays last and registers onto the intent's store", async () => {
    const { prisma } = await import("../client")
    const marker = randomUUID().slice(0, 8)
    const tenantId = randomUUID()
    const otherTenantId = randomUUID()
    const ownerId = randomUUID()
    const strangerId = randomUUID()
    const domain = `ewa-intent-${marker}.com.ng`
    const token = randomUUID()
    const laterToken = randomUUID()
    const tokenHashes = [
      hashDomainIntentToken(token),
      hashDomainIntentToken(laterToken),
    ]

    try {
      await prisma.user.createMany({
        data: [
          {
            email: `domain-intent-owner-${marker}@example.test`,
            emailVerified: true,
            id: ownerId,
            name: "Domain Intent QA Owner",
          },
          {
            email: `domain-intent-stranger-${marker}@example.test`,
            emailVerified: true,
            id: strangerId,
            name: "Domain Intent QA Stranger",
          },
        ],
      })
      for (const [id, slug] of [
        [tenantId, `domain-intent-${marker}`],
        [otherTenantId, `domain-intent-x-${marker}`],
      ] as const) {
        await prisma.tenant.create({
          data: {
            dataClassification: "QA",
            enabledModes: ["STORE", "MERCHANT"],
            id,
            name: "Domain Intent QA",
            qaMarkedAt: new Date(),
            qaSourceDomain: "domain-intent.test",
            slug,
            type: "MERCHANT",
          },
        })
      }

      // Marketing: the visitor saves the name before any account exists.
      const created = await createDomainIntent(prisma, {
        checkedAt: new Date(),
        isPremium: false,
        normalizedDomain: domain,
        source: "NEW_BUSINESS",
        status: "AVAILABLE",
        tld: "com.ng",
        tokenHash: hashDomainIntentToken(token),
      })
      expect(created.status).toBe("AVAILABLE")

      // Signup: the owner claims it; a retry is harmless; nobody else can.
      const claimed = await claimDomainIntent(prisma, {
        tokenHash: hashDomainIntentToken(token),
        userId: ownerId,
      })
      expect(claimed.id).toBe(created.id)
      await claimDomainIntent(prisma, {
        tokenHash: hashDomainIntentToken(token),
        userId: ownerId,
      })
      await expect(
        claimDomainIntent(prisma, {
          tokenHash: hashDomainIntentToken(token),
          userId: strangerId,
        }),
      ).rejects.toThrow("already used by another account")

      // Setup: the first store is created and the claimed intent moves onto it.
      const store = await prisma.store.create({
        data: { name: "Intent QA Store", slug: `store-${marker}`, tenantId },
      })
      const bound = await bindClaimedDomainIntentForNewStore(prisma, {
        storeId: store.id,
        tenantId,
        userId: ownerId,
      })
      expect(bound?.id).toBe(created.id)
      expect(bound?.storeId).toBe(store.id)
      expect(
        await getDomainIntentForTenant(prisma, {
          intentId: created.id,
          tenantId: otherTenantId,
        }),
      ).toBeNull()

      // Last onboarding step: owner details, then one checkout attempt.
      const profile = await upsertDomainRegistrantProfile(prisma, {
        consentVersion: "2026-07-24",
        consentedAt: new Date(),
        countryCode: "NG",
        displayName: "Ada QA",
        encryptedPayload: "fixture-not-encrypted",
        maskedEmail: "a***@example.test",
        tenantId,
      })
      expect(
        await reserveDomainIntentCheckoutAttempt(prisma, {
          expectedAttempt: 0,
          intentId: created.id,
          tenantId,
        }),
      ).toBe(true)
      expect(
        await reserveDomainIntentCheckoutAttempt(prisma, {
          expectedAttempt: 0,
          intentId: created.id,
          tenantId,
        }),
      ).toBe(false)
      const quote = await createDomainQuote(prisma, {
        exchangeRate: null,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        isPremium: false,
        normalizedDomain: domain,
        provider: "GO54",
        providerCostMinor: 700_000,
        providerCurrencyCode: "NGN",
        renewalPriceMinor: 940_000,
        retailCurrencyCode: "NGN",
        retailPriceMinor: 940_000,
        storeId: store.id,
        tenantId,
        tld: "com.ng",
      })
      const order = await createDomainOrder(prisma, {
        idempotencyKey: `intent-${created.id}-1`,
        paymentReference: `domain_${randomUUID().replaceAll("-", "")}`,
        quoteId: quote.id,
        registrantProfileId: profile.id,
        tenantId,
        termsAcceptedAt: new Date(),
        termsVersion: "2026-07-24",
      })
      const awaiting = await linkDomainIntentOrder(prisma, {
        domainOrderId: order.id,
        intentId: created.id,
        tenantId,
      })
      expect(awaiting?.status).toBe("AWAITING_PAYMENT")

      // Paystack webhook: the order and the intent settle together, once.
      const paid = await markDomainOrderPaid(prisma, {
        amountMinor: 940_000,
        currencyCode: "NGN",
        paymentReference: order.paymentReference,
        providerEventId: `charge.success:${order.paymentReference}`,
        rawEvent: {},
      })
      expect(paid.newlyPaid).toBe(true)
      const settled = await prisma.domainIntent.findUniqueOrThrow({
        where: { id: created.id },
      })
      expect(settled.status).toBe("PAID")
      expect(settled.domainOrderId).toBe(order.id)
      expect(settled.paidAt).not.toBeNull()
      const replay = await markDomainOrderPaid(prisma, {
        amountMinor: 940_000,
        currencyCode: "NGN",
        paymentReference: order.paymentReference,
        providerEventId: `charge.success:${order.paymentReference}`,
        rawEvent: {},
      })
      expect(replay.newlyPaid).toBe(false)

      // A paid intent can no longer be cancelled or put off.
      await closeDomainIntent(prisma, {
        action: "cancel",
        intentId: created.id,
        tenantId,
      })
      expect(
        (
          await prisma.domainIntent.findUniqueOrThrow({
            where: { id: created.id },
          })
        ).status,
      ).toBe("PAID")

      // Registration job: the name lands on the store the intent was bound to.
      const claim = await startDomainRegistrationAttempt(prisma, {
        orderId: order.id,
      })
      expect(claim.attempt?.status).toBe("RUNNING")
      const completed = await completeDomainRegistration(prisma, {
        attemptId: claim.attempt?.id ?? "",
        expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60_000),
        orderId: order.id,
        providerCustomerHandle: "go54-client-intent",
        providerDomainId: "go54-domain-intent",
        registeredAt: new Date(),
        vercelProjectId: "prj_fixture",
      })
      expect(completed.managedDomain.status).toBe("ACTIVE")
      expect(completed.connection.storeId).toBe(store.id)

      // A name saved while search was offline waits for a re-check and can be
      // put off without paying.
      const offline = await createDomainIntent(prisma, {
        checkedAt: null,
        isPremium: false,
        normalizedDomain: `ewa-intent-${marker}-later.com`,
        source: "EXISTING_BUSINESS",
        status: "UNCHECKED",
        tld: "com",
        tokenHash: hashDomainIntentToken(laterToken),
      })
      expect(
        (
          await prisma.domainIntent.findUniqueOrThrow({
            where: { id: offline.id },
          })
        ).nextCheckAt,
      ).not.toBeNull()
      await claimDomainIntent(prisma, {
        tokenHash: hashDomainIntentToken(laterToken),
        userId: ownerId,
      })
      await prisma.domainIntent.update({
        data: { boundAt: new Date(), storeId: store.id, tenantId },
        where: { id: offline.id },
      })
      const putOff = await closeDomainIntent(prisma, {
        action: "pay_later",
        intentId: offline.id,
        tenantId,
      })
      expect(putOff.status).toBe("UNCHECKED")
      expect(putOff.payLaterAt).not.toBeNull()
    } finally {
      await prisma.domainIntent.deleteMany({
        where: { tokenHash: { in: tokenHashes } },
      })
      await prisma.domainEvent.deleteMany({ where: { tenantId } })
      await prisma.domainOperationAttempt.deleteMany({ where: { tenantId } })
      await prisma.domainConnection.deleteMany({ where: { tenantId } })
      await prisma.domainOrder.deleteMany({ where: { tenantId } })
      await prisma.managedDomain.deleteMany({ where: { tenantId } })
      await prisma.domainQuote.deleteMany({ where: { tenantId } })
      await prisma.domainRegistrantProfile.deleteMany({ where: { tenantId } })
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantId, otherTenantId] } },
      })
      await prisma.user.deleteMany({
        where: { id: { in: [ownerId, strangerId] } },
      })
      await prisma.$disconnect()
    }
  })
})
