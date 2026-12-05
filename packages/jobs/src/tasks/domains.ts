import { isWebsiteDomainsLaunchApproved } from "@ewatrade/db/queries"
import { task } from "@trigger.dev/sdk/v3"

import {
  type DomainConnectionVerificationPayload,
  domainConnectionVerificationHandler,
} from "../handlers/domain-connection-verification"
import { domainIntentRecheckHandler } from "../handlers/domain-intent-recheck"
import { domainReconciliationHandler } from "../handlers/domain-reconciliation"
import {
  type DomainRegistrationPayload,
  domainRegistrationHandler,
} from "../handlers/domain-registration"

export const domainRegistration = task({
  id: "domains.registration",
  maxDuration: 180,
  queue: { concurrencyLimit: 5 },
  retry: { maxAttempts: 3 },
  run: async (input: DomainRegistrationPayload) => {
    // Website & domain is held back until launch approval (owner, 11 Oct).
    if (!isWebsiteDomainsLaunchApproved()) return
    await domainRegistrationHandler(input, 1)
  },
})

export const domainConnectionVerification = task({
  id: "domains.connection.verify",
  maxDuration: 120,
  queue: { concurrencyLimit: 10 },
  retry: {
    factor: 2,
    maxAttempts: 8,
    maxTimeoutInMs: 300_000,
    minTimeoutInMs: 30_000,
  },
  run: async (input: DomainConnectionVerificationPayload) => {
    if (!isWebsiteDomainsLaunchApproved()) return
    await domainConnectionVerificationHandler(input, 1)
  },
})

export const domainReconciliation = task({
  id: "domains.reconcile",
  maxDuration: 300,
  run: async () => {
    if (!isWebsiteDomainsLaunchApproved()) return { skipped: "not launched" }
    return domainReconciliationHandler({ limit: 100 }, 1)
  },
})

/**
 * Re-checks domain intents saved while the search service was offline.
 * Started by the every-15-minutes cadence only when one is due (one schedule
 * owner; prelaunch folds it into the 30-minute tick). Bounded batch of 24,
 * per-intent backoff 15 min → 1 h → 6 h → 24 h, at most 8 attempts.
 */
export const domainIntentRecheck = task({
  id: "domains.intent.recheck",
  maxDuration: 120,
  queue: { concurrencyLimit: 1 },
  retry: { maxAttempts: 3, minTimeoutInMs: 30_000, maxTimeoutInMs: 120_000 },
  run: async () => {
    if (!isWebsiteDomainsLaunchApproved()) return { skipped: "not launched" }
    return domainIntentRecheckHandler({}, 1)
  },
})
