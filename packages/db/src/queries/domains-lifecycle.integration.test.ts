import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"

import {
  completeDomainRegistration,
  createDomainOrder,
  createDomainQuote,
  disconnectDomainConnection,
  disconnectLapsedManagedDomain,
  dispatchPaidDomainRegistration,
  failDomainRegistrationAttempt,
  listDueManagedDomains,
  listStalledDomainRefunds,
  markDomainOrderPaid,
  markDomainOrderRefundPending,
  markDomainOrderRefunded,
  reconcileManagedDomain,
  startDomainRegistrationAttempt,
  touchDomainRefundRetry,
  updateDomainConnectionStatus,
  upsertDomainRegistrantProfile,
} from "./domains"

// Runs the purchase → connect → disconnect → refund lifecycle against the
// local dev database with a self-cleaning QA tenant. No provider is called.
const enabled =
  process.env.RUN_DATABASE_INTEGRATION_TESTS === "1" &&
  process.env.DATABASE_PROFILE_VERIFIED === "1" &&
  process.env.DEV_PROFILE === "local"
if (enabled) setDefaultTimeout(180_000)
const describeWithDatabase = enabled ? describe : describe.skip

describeWithDatabase("managed domain lifecycle on the dev database", () => {
  test("buys, connects, disconnects and refunds without provider calls", async () => {
    const { prisma } = await import("../client")
    const marker = randomUUID().slice(0, 8)
    const tenantId = randomUUID()
    const slug = `domain-life-${marker}`
    const boughtDomain = `ewa-qa-${marker}.com.ng`
    const failedDomain = `ewa-qa-${marker}-x.com`
    const platformHostname = `${slug}.ewatrade.com`

    async function quoteAndOrder(domain: string, key: string) {
      const quote = await createDomainQuote(prisma, {
        exchangeRate: null,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        isPremium: false,
        normalizedDomain: domain,
        provider: domain.endsWith(".com.ng") ? "GO54" : "OPENPROVIDER",
        providerCostMinor: 900_000,
        providerCurrencyCode: "NGN",
        renewalPriceMinor: 1_200_000,
        retailCurrencyCode: "NGN",
        retailPriceMinor: 1_200_000,
        storeId,
        tenantId,
        tld: domain.endsWith(".com.ng") ? "com.ng" : "com",
      })
      const order = await createDomainOrder(prisma, {
        idempotencyKey: key,
        paymentReference: `domain_${randomUUID().replaceAll("-", "")}`,
        quoteId: quote.id,
        registrantProfileId: profileId,
        tenantId,
        termsAcceptedAt: new Date(),
        termsVersion: "2026-07-24",
      })
      return { order, quote }
    }

    let storeId = ""
    let profileId = ""

    try {
      await prisma.tenant.create({
        data: {
          dataClassification: "QA",
          enabledModes: ["STORE", "MERCHANT"],
          id: tenantId,
          name: "Domain Lifecycle QA",
          qaMarkedAt: new Date(),
          qaSourceDomain: "domain-lifecycle.test",
          slug,
          type: "MERCHANT",
        },
      })
      await prisma.tenantHostname.create({
        data: {
          hostname: platformHostname,
          isCustom: false,
          isPrimary: true,
          surface: "STOREFRONT",
          tenantId,
        },
      })
      const store = await prisma.store.create({
        data: { name: "Domain QA Store", slug: `store-${marker}`, tenantId },
      })
      storeId = store.id
      const site = await prisma.site.create({
        data: {
          isPrimary: true,
          name: "Domain QA Site",
          slug: "storefront",
          storeId,
          tenantId,
        },
      })
      const profile = await upsertDomainRegistrantProfile(prisma, {
        consentVersion: "2026-07-24",
        consentedAt: new Date(),
        countryCode: "NG",
        displayName: "Ada QA",
        encryptedPayload: "fixture-not-encrypted",
        maskedEmail: "a***@example.test",
        tenantId,
      })
      profileId = profile.id

      // Search again for the same name: the older quote expires.
      const first = await createDomainQuote(prisma, {
        exchangeRate: null,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        isPremium: false,
        normalizedDomain: boughtDomain,
        provider: "GO54",
        providerCostMinor: 900_000,
        providerCurrencyCode: "NGN",
        renewalPriceMinor: 1_200_000,
        retailCurrencyCode: "NGN",
        retailPriceMinor: 1_200_000,
        storeId,
        tenantId,
        tld: "com.ng",
      })
      const { order, quote } = await quoteAndOrder(
        boughtDomain,
        `key-${marker}`,
      )
      const stale = await prisma.domainQuote.findUniqueOrThrow({
        where: { id: first.id },
      })
      expect(stale.status).toBe("EXPIRED")
      await expect(
        createDomainOrder(prisma, {
          idempotencyKey: `key-other-${marker}`,
          paymentReference: `domain_${randomUUID().replaceAll("-", "")}`,
          quoteId: first.id,
          registrantProfileId: profileId,
          tenantId,
          termsAcceptedAt: new Date(),
          termsVersion: "2026-07-24",
        }),
      ).rejects.toThrow("This domain quote has expired. Search again.")

      // Checkout retry with the same key returns the same order.
      const again = await createDomainOrder(prisma, {
        idempotencyKey: `key-${marker}`,
        paymentReference: "domain_should_not_be_used",
        quoteId: quote.id,
        registrantProfileId: profileId,
        tenantId,
        termsAcceptedAt: new Date(),
        termsVersion: "2026-07-24",
      })
      expect(again.id).toBe(order.id)
      expect(again.paymentReference).toBe(order.paymentReference)

      // The same key for another quote is refused, never silently reused.
      const otherQuote = await createDomainQuote(prisma, {
        exchangeRate: null,
        expiresAt: new Date(Date.now() + 15 * 60_000),
        isPremium: false,
        normalizedDomain: `other-${boughtDomain}`,
        provider: "GO54",
        providerCostMinor: 900_000,
        providerCurrencyCode: "NGN",
        renewalPriceMinor: null,
        retailCurrencyCode: "NGN",
        retailPriceMinor: 1_200_000,
        storeId,
        tenantId,
        tld: "com.ng",
      })
      await expect(
        createDomainOrder(prisma, {
          idempotencyKey: `key-${marker}`,
          paymentReference: `domain_${randomUUID().replaceAll("-", "")}`,
          quoteId: otherQuote.id,
          registrantProfileId: profileId,
          tenantId,
          termsAcceptedAt: new Date(),
          termsVersion: "2026-07-24",
        }),
      ).rejects.toThrow("already used for a different domain order")

      // Registration needs payment first.
      await expect(
        startDomainRegistrationAttempt(prisma, { orderId: order.id }),
      ).rejects.toThrow("A paid domain order is required")

      // A tampered amount never marks the order paid.
      await expect(
        markDomainOrderPaid(prisma, {
          amountMinor: 100,
          currencyCode: "NGN",
          paymentReference: order.paymentReference,
          providerEventId: `charge.success:${order.paymentReference}`,
          rawEvent: {},
        }),
      ).rejects.toThrow("amount or currency does not match")

      const charge = (currencyCode: string) =>
        markDomainOrderPaid(prisma, {
          amountMinor: 1_200_000,
          currencyCode,
          paymentReference: order.paymentReference,
          providerEventId: `charge.success:${order.paymentReference}`,
          rawEvent: {},
        })
      const results = await Promise.all([charge("ngn"), charge("NGN")])
      expect(results.filter((result) => result.newlyPaid)).toHaveLength(1)
      expect((await charge("NGN")).newlyPaid).toBe(false)

      // A queue outage leaves the paid order eligible for signed redelivery.
      const dispatch = (
        enqueue: (input: { orderId: string }) => Promise<void>,
      ) => dispatchPaidDomainRegistration(prisma, results[0].order, enqueue)
      await expect(
        dispatch(async () => {
          throw new Error("queue unavailable")
        }),
      ).rejects.toThrow("queue unavailable")
      const accepted = new Set<string>()
      const enqueue = async ({ orderId }: { orderId: string }) => {
        accepted.add(orderId)
      }
      await Promise.all([dispatch(enqueue), dispatch(enqueue)])
      expect([...accepted]).toEqual([order.id])
      await dispatch(async () => {
        throw new Error("receipt missed")
      })
      expect(
        await prisma.domainEvent.count({
          where: {
            orderId: order.id,
            providerEventId: `registration-dispatch:${order.id}`,
          },
        }),
      ).toBe(1)

      // Only the first worker owns the running attempt.
      const claim = await startDomainRegistrationAttempt(prisma, {
        orderId: order.id,
      })
      expect(claim.attempt?.status).toBe("RUNNING")
      const parallel = await startDomainRegistrationAttempt(prisma, {
        orderId: order.id,
      })
      expect(parallel.attempt).toBeNull()

      // A registrar timeout is held as uncertain, never refunded.
      await failDomainRegistrationAttempt(prisma, {
        attemptId: claim.attempt?.id ?? "",
        errorCode: "PROVIDER_TIMEOUT",
        errorMessage: "timeout",
        isUncertain: true,
        orderId: order.id,
      })
      const held = await prisma.domainOrder.findUniqueOrThrow({
        where: { id: order.id },
      })
      expect(held.registrationStatus).toBe("UNCERTAIN")
      expect(held.paymentStatus).toBe("PAID")
      expect(held.failedAt).toBeNull()

      // Reconciliation finds it registered and completes the same attempt.
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60_000)
      const completed = await completeDomainRegistration(prisma, {
        attemptId: claim.attempt?.id ?? "",
        expiresAt,
        orderId: order.id,
        providerCustomerHandle: "go54-client-1",
        providerDomainId: "go54-domain-1",
        registeredAt: new Date(),
        vercelProjectId: "prj_fixture",
      })
      expect(completed.managedDomain.status).toBe("ACTIVE")
      expect(completed.connection.status).toBe("DNS_CONFIGURING")
      const registered = await startDomainRegistrationAttempt(prisma, {
        orderId: order.id,
      })
      expect(registered.attempt).toBeNull()

      // DNS verified: the domain becomes the store's main address.
      await prisma.domainConnection.update({
        data: { siteId: site.id },
        where: { id: completed.connection.id },
      })
      await updateDomainConnectionStatus(prisma, {
        connectionId: completed.connection.id,
        status: "ACTIVE",
      })
      const hostnames = await prisma.tenantHostname.findMany({
        orderBy: { hostname: "asc" },
        where: { tenantId },
      })
      expect(
        hostnames.map((row) => [row.hostname, row.isPrimary, row.isCustom]),
      ).toEqual(
        [
          [boughtDomain, true, true],
          [platformHostname, false, false],
        ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      )
      expect(
        (await prisma.site.findUniqueOrThrow({ where: { id: site.id } }))
          .domain,
      ).toBe(boughtDomain)

      // Renewal window: it shows up as due and keeps an unknown state.
      const due = await listDueManagedDomains(prisma, {
        before: new Date(Date.now() + 45 * 24 * 60 * 60_000),
        limit: 500,
      })
      expect(due.some((row) => row.id === completed.managedDomain.id)).toBe(
        true,
      )
      await reconcileManagedDomain(prisma, {
        expiresAt: null,
        managedDomainId: completed.managedDomain.id,
        providerDomainId: null,
        providerStatus: "something-new",
      })
      const unchanged = await prisma.managedDomain.findUniqueOrThrow({
        where: { id: completed.managedDomain.id },
      })
      expect(unchanged.status).toBe("ACTIVE")
      expect(unchanged.expiresAt?.toISOString()).toBe(expiresAt.toISOString())
      await reconcileManagedDomain(prisma, {
        expiresAt: new Date(Date.now() + 395 * 24 * 60 * 60_000),
        managedDomainId: completed.managedDomain.id,
        providerDomainId: "go54-domain-1",
        providerStatus: "Active",
      })
      const renewed = await listDueManagedDomains(prisma, {
        before: new Date(Date.now() + 45 * 24 * 60 * 60_000),
        limit: 500,
      })
      expect(renewed.some((row) => row.id === completed.managedDomain.id)).toBe(
        false,
      )

      // Disconnect: the free address is the main one again.
      const disconnected = await disconnectDomainConnection(prisma, {
        connectionId: completed.connection.id,
        tenantId,
      })
      expect(disconnected.status).toBe("DISCONNECTED")
      expect(disconnected.isPrimary).toBe(false)
      const afterDisconnect = await prisma.tenantHostname.findMany({
        where: { tenantId },
      })
      expect(
        afterDisconnect.map((row) => [row.hostname, row.isPrimary]),
      ).toEqual([[platformHostname, true]])
      expect(
        (await prisma.site.findUniqueOrThrow({ where: { id: site.id } }))
          .domain,
      ).toBeNull()
      // The bought domain itself stays registered.
      expect(
        (
          await prisma.managedDomain.findUniqueOrThrow({
            where: { id: completed.managedDomain.id },
          })
        ).status,
      ).toBe("ACTIVE")
      // Disconnecting twice changes nothing; another workspace can't.
      const twice = await disconnectDomainConnection(prisma, {
        connectionId: completed.connection.id,
        tenantId,
      })
      expect(twice.disconnectedAt?.toISOString()).toBe(
        disconnected.disconnectedAt?.toISOString(),
      )
      await expect(
        disconnectDomainConnection(prisma, {
          connectionId: completed.connection.id,
          tenantId: randomUUID(),
        }),
      ).rejects.toThrow("Domain connection not found.")

      // Connect again: verified DNS makes it the main address once more.
      await updateDomainConnectionStatus(prisma, {
        connectionId: completed.connection.id,
        status: "ACTIVE",
      })
      const reconnected = await prisma.tenantHostname.findUniqueOrThrow({
        where: { hostname: boughtDomain },
      })
      expect(reconnected.isPrimary).toBe(true)

      // Still active at the registrar: nothing is disconnected.
      expect(
        await disconnectLapsedManagedDomain(prisma, {
          managedDomainId: completed.managedDomain.id,
        }),
      ).toBe(0)
      // Expired at the registrar: the free address takes over again.
      await reconcileManagedDomain(prisma, {
        expiresAt: null,
        managedDomainId: completed.managedDomain.id,
        providerDomainId: null,
        providerStatus: "expired",
      })
      expect(
        await disconnectLapsedManagedDomain(prisma, {
          managedDomainId: completed.managedDomain.id,
        }),
      ).toBe(1)
      expect(
        (
          await prisma.tenantHostname.findMany({
            where: { isPrimary: true, tenantId },
          })
        ).map((row) => row.hostname),
      ).toEqual([platformHostname])

      // A definite registrar failure: refund pending, then a stalled retry.
      const failed = await quoteAndOrder(failedDomain, `key-failed-${marker}`)
      await markDomainOrderPaid(prisma, {
        amountMinor: 1_200_000,
        currencyCode: "NGN",
        paymentReference: failed.order.paymentReference,
        providerEventId: `charge.success:${failed.order.paymentReference}`,
        rawEvent: {},
      })
      const failedClaim = await startDomainRegistrationAttempt(prisma, {
        orderId: failed.order.id,
      })
      await failDomainRegistrationAttempt(prisma, {
        attemptId: failedClaim.attempt?.id ?? "",
        errorCode: "DOMAIN_UNAVAILABLE",
        errorMessage: "Taken after search",
        isUncertain: false,
        orderId: failed.order.id,
      })
      await markDomainOrderRefundPending(prisma, {
        orderId: failed.order.id,
        reason: "Taken after search",
      })
      // A second refund request for the same order is refused.
      await expect(
        markDomainOrderRefundPending(prisma, {
          orderId: failed.order.id,
          reason: "again",
        }),
      ).rejects.toThrow()

      const later = new Date(Date.now() + 60 * 60_000)
      const stalled = await listStalledDomainRefunds(prisma, {
        limit: 500,
        olderThan: later,
      })
      const mine = stalled.find((row) => row.id === failed.order.id)
      expect(mine?._count.events).toBe(1)
      await touchDomainRefundRetry(prisma, {
        orderId: failed.order.id,
        outcome: "failed",
        error: "Paystack down",
      })
      const retriedOnce = await listStalledDomainRefunds(prisma, {
        limit: 500,
        olderThan: later,
      })
      expect(
        retriedOnce.find((row) => row.id === failed.order.id)?._count.events,
      ).toBe(2)

      // Paystack's refund webhook takes it out of the stalled list.
      const refund = () =>
        markDomainOrderRefunded(prisma, {
          paymentReference: failed.order.paymentReference,
          providerEventId: `refund.processed:${failed.order.id}`,
          rawEvent: {},
        })
      const refunds = await Promise.all([refund(), refund()])
      expect(refunds.map((row) => row.paymentStatus)).toEqual([
        "REFUNDED",
        "REFUNDED",
      ])
      const done = await listStalledDomainRefunds(prisma, {
        limit: 500,
        olderThan: later,
      })
      expect(done.some((row) => row.id === failed.order.id)).toBe(false)
      expect(
        (
          await prisma.domainOrder.findUniqueOrThrow({
            where: { id: failed.order.id },
          })
        ).paymentStatus,
      ).toBe("REFUNDED")
    } finally {
      await prisma.domainEvent.deleteMany({ where: { tenantId } })
      await prisma.domainOperationAttempt.deleteMany({ where: { tenantId } })
      await prisma.domainConnection.deleteMany({ where: { tenantId } })
      await prisma.domainOrder.deleteMany({ where: { tenantId } })
      await prisma.managedDomain.deleteMany({ where: { tenantId } })
      await prisma.domainQuote.deleteMany({ where: { tenantId } })
      await prisma.domainRegistrantProfile.deleteMany({ where: { tenantId } })
      await prisma.tenant.deleteMany({ where: { id: tenantId } })
      await prisma.$disconnect()
    }
  })
})
