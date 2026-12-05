import { prisma } from "@ewatrade/db/client"
import {
  claimDomainIntentOwnerNotice,
  deferDomainIntentRecheck,
  listDomainIntentsDueForRecheck,
  recordDomainIntentCheck,
} from "@ewatrade/db/queries"
import {
  type DomainSearchClient,
  createDomainSearchClient,
  isDomainSearchResultError,
} from "@ewatrade/domain-search/client"
import {
  createEmailMessage,
  createManagedQaEmailMessages,
  dispatchEmailMessages,
} from "@ewatrade/email"

export type DomainIntentRecheckPayload = { limit?: number }

/** Intents per run; the service accepts six names per request. */
export const DOMAIN_INTENT_RECHECK_BATCH = 24
const SERVICE_CHUNK = 6

export type DueDomainIntent = {
  checkAttempts: number
  claimedBy: { email: string | null; firstName: string | null } | null
  id: string
  normalizedDomain: string
  tenant: { name: string } | null
}

export type DomainIntentRecheckDeps = {
  search: Pick<DomainSearchClient, "check" | "health">
  listDue(limit: number): Promise<DueDomainIntent[]>
  record(input: {
    intentId: string
    isPremium: boolean
    status: "AVAILABLE" | "TAKEN"
  }): Promise<boolean>
  defer(intent: DueDomainIntent): Promise<unknown>
  claimNotice(intentId: string): Promise<boolean>
  notify(
    intent: DueDomainIntent,
    status: "AVAILABLE" | "TAKEN",
  ): Promise<unknown>
}

export type DomainIntentRecheckSummary =
  | { skipped: "offline" | "nothing due" }
  | { available: number; deferred: number; notified: number; taken: number }

/**
 * Re-checks intents saved while the search service was offline. Runs only
 * when the service reports healthy; a bounded batch per run, each intent
 * backs off on failure and gives up after a fixed number of attempts (the
 * checkout re-check still protects payment). Each owner gets one notice.
 */
export async function runDomainIntentRecheck(
  deps: DomainIntentRecheckDeps,
  input: DomainIntentRecheckPayload = {},
): Promise<DomainIntentRecheckSummary> {
  const health = await deps.search.health().catch(() => null)
  if (!health || health.status !== "ok") return { skipped: "offline" }

  const limit = Math.min(
    Math.max(input.limit ?? DOMAIN_INTENT_RECHECK_BATCH, 1),
    100,
  )
  const due = await deps.listDue(limit)
  if (!due.length) return { skipped: "nothing due" }

  const summary = { available: 0, deferred: 0, notified: 0, taken: 0 }

  for (let index = 0; index < due.length; index += SERVICE_CHUNK) {
    const chunk = due.slice(index, index + SERVICE_CHUNK)
    const outcome = await deps.search
      .check(chunk.map((intent) => intent.normalizedDomain))
      .catch(() => null)

    if (!outcome || outcome.status !== "ok") {
      // Service went away mid-run: back off everything not yet checked.
      for (const intent of due.slice(index)) {
        await deps.defer(intent)
        summary.deferred += 1
      }
      break
    }

    for (const intent of chunk) {
      const result = outcome.results.find(
        (item) => item.domain === intent.normalizedDomain,
      )
      if (!result || isDomainSearchResultError(result)) {
        await deps.defer(intent)
        summary.deferred += 1
        continue
      }
      const status = result.available ? "AVAILABLE" : "TAKEN"
      const recorded = await deps.record({
        intentId: intent.id,
        isPremium: result.isPremium,
        status,
      })
      if (!recorded) continue
      summary[status === "AVAILABLE" ? "available" : "taken"] += 1
      if (await deps.claimNotice(intent.id)) {
        await deps
          .notify(intent, status)
          .then(() => {
            summary.notified += 1
          })
          .catch((error: unknown) => {
            console.error("[domains.intent.recheck] owner notice failed", {
              error: error instanceof Error ? error.message : "unknown",
              intentId: intent.id,
            })
          })
      }
    }
  }

  return summary
}

export function domainIntentPaymentUrl(
  intentId: string,
  env: Record<string, string | undefined> = process.env,
) {
  const dashboard =
    env.NEXT_PUBLIC_DASHBOARD_URL?.trim() ||
    `https://dash.${env.NEXT_PUBLIC_PLATFORM_DOMAIN?.trim() || "ewatrade.com"}`
  const url = new URL("/setup/domain", dashboard)
  url.searchParams.set("intent", intentId)
  return url.toString()
}

export function renderDomainIntentNotice(input: {
  businessName: string | null
  domain: string
  firstName: string | null
  paymentUrl: string
  status: "AVAILABLE" | "TAKEN"
}) {
  const greeting = input.firstName ? `Hi ${input.firstName},` : "Hi,"
  const subject =
    input.status === "AVAILABLE"
      ? `${input.domain} is available`
      : `${input.domain} is already taken`
  const body =
    input.status === "AVAILABLE"
      ? `We checked ${input.domain} for ${input.businessName ?? "your business"} and it is available. You can pay for it when you're ready and we'll connect it to your store.`
      : `We checked ${input.domain} and someone else has already registered it. We have a few close alternatives ready for you.`
  const action =
    input.status === "AVAILABLE" ? "Pay for your domain" : "See alternatives"
  const text = `${greeting}\n\n${body}\n\n${action}: ${input.paymentUrl}\n`
  const escapeHtml = (value: string) =>
    value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
  const html = `<p>${escapeHtml(greeting)}</p><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(input.paymentUrl)}">${escapeHtml(action)}</a></p>`
  return { html, subject, text }
}

function emailFrom() {
  return process.env.EMAIL_FROM?.trim() || "Ewatrade <noreply@ewatrade.com>"
}

/** Production wiring: Prisma, the env-configured client and email. */
export function domainIntentRecheckDeps(
  env: Record<string, string | undefined> = process.env,
): DomainIntentRecheckDeps {
  return {
    claimNotice: (intentId) =>
      claimDomainIntentOwnerNotice(prisma, { intentId }),
    defer: (intent) =>
      deferDomainIntentRecheck(prisma, {
        attempts: intent.checkAttempts + 1,
        intentId: intent.id,
      }),
    listDue: (limit) => listDomainIntentsDueForRecheck(prisma, { limit }),
    notify: async (intent, status) => {
      const to = intent.claimedBy?.email
      if (!to) return
      const notice = renderDomainIntentNotice({
        businessName: intent.tenant?.name ?? null,
        domain: intent.normalizedDomain,
        firstName: intent.claimedBy?.firstName ?? null,
        paymentUrl: domainIntentPaymentUrl(intent.id, env),
        status,
      })
      const deliveries = await dispatchEmailMessages(
        await createManagedQaEmailMessages(
          createEmailMessage({ from: emailFrom(), ...notice, to }),
        ),
      )
      const failed = deliveries.find((item) => item.status === "failed")
      if (failed) throw new Error("Domain notice email was not delivered.")
    },
    record: (input) =>
      recordDomainIntentCheck(prisma, { ...input, checkedAt: new Date() }),
    search: createDomainSearchClient({
      baseUrl: env.DOMAIN_SEARCH_SERVICE_URL,
      secret: env.DOMAIN_SEARCH_SERVICE_SECRET,
    }),
  }
}

export async function domainIntentRecheckHandler(
  input: DomainIntentRecheckPayload,
  _attempt: number,
) {
  return runDomainIntentRecheck(domainIntentRecheckDeps(), input)
}
