import { describe, expect, test } from "bun:test"

import type { DomainSearchCheckOutcome } from "@ewatrade/domain-search/client"

import {
  type DomainIntentRecheckDeps,
  type DueDomainIntent,
  domainIntentPaymentUrl,
  renderDomainIntentNotice,
  runDomainIntentRecheck,
} from "./domain-intent-recheck"

function due(index: number): DueDomainIntent {
  return {
    checkAttempts: 0,
    claimedBy: { email: `owner${index}@acme.test`, firstName: "Ada" },
    id: `intent_${index}`,
    normalizedDomain: `shop${index}.com.ng`,
    tenant: { name: "Acme" },
  }
}

function setup(options: {
  healthy?: boolean
  intents: DueDomainIntent[]
  taken?: string[]
  failOn?: string[]
  offlineAfterChunks?: number
}) {
  const log = {
    checks: [] as string[][],
    deferred: [] as string[],
    noticeClaims: new Set<string>(),
    notified: [] as Array<[string, string]>,
    recorded: [] as Array<[string, string]>,
  }
  const deps: DomainIntentRecheckDeps = {
    claimNotice: async (id) => {
      if (log.noticeClaims.has(id)) return false
      log.noticeClaims.add(id)
      return true
    },
    defer: async (intent) => {
      log.deferred.push(intent.id)
    },
    listDue: async (limit) => options.intents.slice(0, limit),
    notify: async (intent, status) => {
      log.notified.push([intent.id, status])
    },
    record: async ({ intentId, status }) => {
      log.recorded.push([intentId, status])
      return true
    },
    search: {
      async check(domains): Promise<DomainSearchCheckOutcome> {
        log.checks.push(domains)
        if (
          options.offlineAfterChunks !== undefined &&
          log.checks.length > options.offlineAfterChunks
        )
          return { reason: "timeout", status: "offline" }
        return {
          checkedAt: "2026-12-05T08:00:00.000Z",
          results: domains.map((domain) =>
            options.failOn?.includes(domain)
              ? { domain, error: { code: "provider_timeout", message: "slow" } }
              : {
                  available: !options.taken?.includes(domain),
                  domain,
                  isPremium: false,
                  provider: "GO54" as const,
                  registrationPrice: { amountMinor: 1, currencyCode: "NGN" },
                  renewalPrice: null,
                },
          ),
          status: "ok",
        }
      },
      async health() {
        return options.healthy === false
          ? { reason: "unreachable" as const, status: "offline" as const }
          : {
              ok: true as const,
              providers: {
                GO54: "ready" as const,
                OPENPROVIDER: "ready" as const,
              },
              status: "ok" as const,
              version: "1",
            }
      },
    },
  }
  return { deps, log }
}

describe("runDomainIntentRecheck", () => {
  test("does nothing while the service is unhealthy", async () => {
    const { deps, log } = setup({ healthy: false, intents: [due(1)] })
    expect(await runDomainIntentRecheck(deps)).toEqual({ skipped: "offline" })
    expect(log.checks).toEqual([])
  })

  test("marks available/taken, notifies each owner once, batches by six", async () => {
    const intents = Array.from({ length: 8 }, (_, index) => due(index + 1))
    const { deps, log } = setup({ intents, taken: ["shop2.com.ng"] })
    expect(await runDomainIntentRecheck(deps)).toEqual({
      available: 7,
      deferred: 0,
      notified: 8,
      taken: 1,
    })
    expect(log.checks.map((chunk) => chunk.length)).toEqual([6, 2])
    expect(log.recorded).toContainEqual(["intent_2", "TAKEN"])
    expect(log.notified).toContainEqual(["intent_2", "TAKEN"])
    // A second run (e.g. a retry) never notifies again.
    await runDomainIntentRecheck(deps)
    expect(log.notified).toHaveLength(8)
  })

  test("bounded: never takes more than the batch limit", async () => {
    const intents = Array.from({ length: 40 }, (_, index) => due(index))
    const { deps, log } = setup({ intents })
    await runDomainIntentRecheck(deps, { limit: 5 })
    expect(log.checks.flat()).toHaveLength(5)
  })

  test("per-name errors and a mid-run outage back off instead of guessing", async () => {
    const intents = Array.from({ length: 8 }, (_, index) => due(index + 1))
    const { deps, log } = setup({
      failOn: ["shop1.com.ng"],
      intents,
      offlineAfterChunks: 1,
    })
    const summary = await runDomainIntentRecheck(deps)
    expect(summary).toMatchObject({ available: 5, deferred: 3 })
    expect(log.deferred).toEqual(["intent_1", "intent_7", "intent_8"])
  })

  test("notice links to the dashboard payment page", () => {
    const url = domainIntentPaymentUrl("intent_1", {
      NEXT_PUBLIC_DASHBOARD_URL: "https://dash.ewatrade.test",
    })
    expect(url).toBe("https://dash.ewatrade.test/setup/domain?intent=intent_1")
    const notice = renderDomainIntentNotice({
      businessName: "Acme <Ltd>",
      domain: "acme.com.ng",
      firstName: "Ada",
      paymentUrl: url,
      status: "AVAILABLE",
    })
    expect(notice.subject).toBe("acme.com.ng is available")
    expect(notice.text).toContain(url)
    expect(notice.html).toContain("Acme &lt;Ltd&gt;")
  })
})
