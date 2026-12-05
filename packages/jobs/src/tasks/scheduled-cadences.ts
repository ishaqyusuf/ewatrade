import { SETUP_ATTACHMENT_MAX_ATTEMPTS } from "@ewatrade/assistant/setup/attachment-processing"
import { isCatalogPhotoReviewConfigured } from "@ewatrade/catalog/photo-review-openai"
import { listAssistantAttachmentsToProcess } from "@ewatrade/db/assistant-attachments"
import { listCatalogPhotoReviewCandidates } from "@ewatrade/db/catalog-photo-review"
import { prisma } from "@ewatrade/db/client"
import { pendingProductAnalyticsEvents } from "@ewatrade/db/product-analytics"
import {
  dispatchStorefrontMerchantAlerts,
  hasDomainIntentsDueForRecheck,
  isWebsiteDomainsLaunchApproved,
  purgeExpiredAccountPrivacyVerification,
  purgeExpiredPhoneOtpChallenges,
  pushUnsentBusinessAlerts,
  sweepStorefrontRequestReminders,
} from "@ewatrade/db/queries"
import { listActiveTenantPhotoErasureRuns } from "@ewatrade/db/tenant-photo-erasure"
import { idempotencyKeys, logger, schedules } from "@trigger.dev/sdk/v3"
import { recoverAssistantTelegramWork } from "../assistant-telegram"
import {
  recoverAssistantWhatsAppDeliveries,
  recoverAssistantWhatsAppTurns,
} from "../assistant-whatsapp"
import { recoverCatalogAiImages } from "../catalog-ai-images"
import { runBusinessActivityFanout } from "../handlers/business-activity-fanout"
import { isCommercialOrderDigestWindow } from "../handlers/commercial-order-reminder-digest"
import { runConnectedPayoutObservationRecovery } from "../handlers/connected-payout-recovery"
import { runGrowthLifecycleSweep } from "../lifecycle"
import { runManualPaymentAlertSweep } from "../manual-payment-alerts"
import { runManualPaymentOutcomeSweep } from "../manual-payment-outcomes"
import { automaticJobCron } from "../schedule-policy"
import { accountPrivacyNoticeAlert } from "./account-privacy-notice-alert"
import { accountPrivacyRetention } from "./account-privacy-retention"
import { assistantAttachmentProcessRecovery } from "./assistant-attachment-process"
import { assistantMaintenance } from "./assistant-maintenance"
import { catalogPhotoCleanup } from "./catalog-photo-cleanup"
import { catalogPhotoReviewRecovery } from "./catalog-photo-review"
import { commercialOrderReminders } from "./commercial-order-reminders"
import { domainIntentRecheck, domainReconciliation } from "./domains"
import { playRefundReviewAlert } from "./play-refund-review-alert"
import { prescriptionRetention } from "./prescription-retention"
import { productAnalyticsRecovery } from "./product-analytics"
import { runServiceCommerceBookingReminderPageChain } from "./service-commerce-booking-reminder-schedule"
import { runServiceCommerceCustomerNotificationSchedule } from "./service-commerce-customer-notification-schedule"
import { runServiceNotificationSchedule } from "./service-notification-dispatch"
import { runStaffInvitationNotificationSweep } from "./staff-invitation-notification-schedule"
import { runStoreConversationCredentialExpiry } from "./store-conversation-credential-expiry"
import { runStoreConversationEscalations } from "./store-conversation-escalations"
import { runStoreConversationMediaSafetySweep } from "./store-conversation-media-safety-recovery"
import { runStoreConversationNotificationSchedule } from "./store-conversation-notification-schedule"
import { runStoreConversationWhatsAppBridgeSchedule } from "./store-conversation-whatsapp-bridge-schedule"
import { runStoreConversationWhatsAppRecoverySchedule } from "./store-conversation-whatsapp-recovery-schedule"
import { recoverStorefrontDesignRuns } from "./storefront-design"
import { runStorefrontReleaseChecks } from "./storefront-release-check"
import { runStorefrontTemplateUpdateEmails } from "./storefront-template-update-email"
import { tenantPhotoErasure } from "./tenant-photo-erasure"

type CadenceTask = {
  id: string
  trigger: (
    payload: undefined,
    options: {
      idempotencyKey: Awaited<ReturnType<typeof idempotencyKeys.create>>
    },
  ) => Promise<unknown>
}

/**
 * A sweep runs inside the cadence run: it only queries and enqueues, so it
 * costs no run of its own when idle. A started task gets its own run (queue,
 * retries, longer duration) and is started only when `hasWork` allows it.
 */
export type CadenceStep =
  | { id: string; kind: "sweep"; run: () => Promise<unknown> }
  | {
      hasWork?: () => boolean | Promise<boolean>
      id: string
      kind: "task"
      task: CadenceTask
    }

function sweep(id: string, run: () => Promise<unknown>): CadenceStep {
  return { id, kind: "sweep", run }
}

function start(
  task: CadenceTask,
  hasWork?: () => boolean | Promise<boolean>,
): CadenceStep {
  return { hasWork, id: task.id, kind: "task", task }
}

const env = (key: string) => process.env[key] === "true"

async function anyTenantInOrderDigestWindow() {
  const zones = await prisma.tenant.findMany({
    distinct: ["timezone"],
    select: { timezone: true },
  })
  const now = new Date()
  return zones.some(({ timezone }) =>
    isCommercialOrderDigestWindow(now, timezone),
  )
}

/**
 * Trigger.dev bills every run, so idle ticks must stay at one run per
 * cadence. Sweeps are safety nets behind API-time dispatch: first sends are
 * immediate, retries and lost dispatches are picked up within the cadence.
 */
export const SCHEDULED_CADENCES = {
  "schedules.every-5-minutes": {
    cron: "*/5 * * * *",
    steps: [
      sweep("business-activity.in-app-fanout", runBusinessActivityFanout),
      sweep(
        "banking.connected-payout.recovery",
        runConnectedPayoutObservationRecovery,
      ),
      sweep("catalog.ai-image.recovery", recoverCatalogAiImages),
      sweep("storefront.release-source-check", () =>
        runStorefrontReleaseChecks(),
      ),
      sweep("storefront.design.recovery", recoverStorefrontDesignRuns),
      sweep("assistant.whatsapp.recovery", () =>
        Promise.all([
          recoverAssistantWhatsAppTurns(),
          recoverAssistantWhatsAppDeliveries(),
        ]),
      ),
      sweep("assistant.telegram.recovery", recoverAssistantTelegramWork),
      sweep("auth.phone-otp-expiry", () =>
        purgeExpiredPhoneOtpChallenges(prisma),
      ),
      // Phone alerts: send pending storefront request alerts (new, replies and
      // the day-old reminders) and push any alert a request did not push.
      // The adapter is null exactly as in the storefront app: no business has
      // opted in to automatic WhatsApp alerts, so those rows record SKIPPED
      // while the phone alert (in-app list and push) still goes out.
      sweep("business-alerts.delivery", async () => ({
        storefront: (
          await dispatchStorefrontMerchantAlerts(prisma, { adapter: null })
        ).length,
        push: await pushUnsentBusinessAlerts(prisma),
      })),
      start(
        assistantAttachmentProcessRecovery,
        async () =>
          (
            await listAssistantAttachmentsToProcess(prisma, {
              limit: 1,
              maxAttempts: SETUP_ATTACHMENT_MAX_ATTEMPTS,
            })
          ).length > 0,
      ),
      sweep("service-commerce.booking-reminder-schedule", () =>
        runServiceCommerceBookingReminderPageChain(),
      ),
      sweep("service-commerce.customer-notification-schedule", () =>
        runServiceCommerceCustomerNotificationSchedule(),
      ),
      sweep("services.notification.schedule", runServiceNotificationSchedule),
      sweep("manual-payment.notification-sweep", runManualPaymentAlertSweep),
      sweep("manual-payment.outcome-sweep", runManualPaymentOutcomeSweep),
      sweep("store-conversation.notification-schedule", () =>
        runStoreConversationNotificationSchedule(),
      ),
      sweep("store-conversation.whatsapp-bridge-schedule", () =>
        runStoreConversationWhatsAppBridgeSchedule(),
      ),
      sweep("store-conversation.whatsapp-recovery-schedule", () =>
        runStoreConversationWhatsAppRecoverySchedule(),
      ),
      sweep(
        "store-conversations.media-safety-recovery",
        runStoreConversationMediaSafetySweep,
      ),
    ],
  },
  "schedules.every-15-minutes": {
    cron: "*/15 * * * *",
    steps: [
      start(
        catalogPhotoReviewRecovery,
        async () =>
          isCatalogPhotoReviewConfigured() &&
          (await listCatalogPhotoReviewCandidates(prisma)).length > 0,
      ),
      start(
        productAnalyticsRecovery,
        async () =>
          env("NEXT_PUBLIC_LOGLY_DASHBOARD_ENABLED") &&
          (await pendingProductAnalyticsEvents(prisma)).length > 0,
      ),
      sweep("store-conversations.escalations", () =>
        runStoreConversationEscalations(),
      ),
      // Domain-first signup: intents saved while search was offline.
      start(
        domainIntentRecheck,
        async () =>
          isWebsiteDomainsLaunchApproved() &&
          (await hasDomainIntentsDueForRecheck(prisma)),
      ),
      // Invitations dispatch on save and retries reschedule themselves; this
      // only recovers lost dispatches (prelaunch folds it into the 30-min tick).
      sweep(
        "staff.invitation.notification-schedule",
        runStaffInvitationNotificationSweep,
      ),
    ],
  },
  "schedules.hourly": {
    cron: "0 * * * *",
    steps: [
      sweep(
        "storefront.template-update-emails",
        runStorefrontTemplateUpdateEmails,
      ),
      // One business reminder after a day, expiry after a week (no own run).
      sweep("storefront.request-reminders", () =>
        sweepStorefrontRequestReminders(prisma),
      ),
      start(accountPrivacyNoticeAlert, () =>
        env("ACCOUNT_PRIVACY_NOTICE_ALERTS_ENABLED"),
      ),
      start(assistantMaintenance),
      start(catalogPhotoCleanup, () => env("CATALOG_PHOTO_CLEANUP_ENABLED")),
      start(
        tenantPhotoErasure,
        async () =>
          env("TENANT_PHOTO_ERASURE_ENABLED") &&
          (await listActiveTenantPhotoErasureRuns(prisma)).length > 0,
      ),
      start(commercialOrderReminders, anyTenantInOrderDigestWindow),
      start(domainReconciliation, isWebsiteDomainsLaunchApproved),
      start(playRefundReviewAlert, () =>
        env("PLAY_REFUND_REVIEW_ALERTS_ENABLED"),
      ),
      sweep("store-conversation.credential-expiry", () =>
        runStoreConversationCredentialExpiry(),
      ),
      // Off unless GROWTH_LIFECYCLE_ENABLED=true (no SQL when off). Its daily
      // part runs once per UTC day after 07:00 WAT; each tick inside
      // 08:00–20:00 WAT also sends leftover pending lifecycle email.
      sweep("growth-lifecycle", () => runGrowthLifecycleSweep()),
    ],
  },
  "schedules.daily": {
    cron: "15 2 * * *",
    steps: [
      start(prescriptionRetention),
      start(accountPrivacyRetention),
      sweep("account-privacy.verification-expiry", () =>
        purgeExpiredAccountPrivacyVerification(prisma),
      ),
    ],
  },
} as const satisfies Record<
  string,
  { cron: string; steps: readonly CadenceStep[] }
>

async function shouldStart(step: Extract<CadenceStep, { kind: "task" }>) {
  if (!step.hasWork) return true
  try {
    return await step.hasWork()
  } catch (error) {
    logger.warn("Cadence work check failed; child task not started", {
      task: step.id,
    })
    throw new Error(`Cadence work check unavailable: ${step.id}`, {
      cause: error,
    })
  }
}

async function runStep(step: CadenceStep) {
  if (step.kind === "sweep") {
    await step.run()
    return "swept" as const
  }
  if (!(await shouldStart(step))) return "idle" as const
  // Keys are scoped to the cadence run, so a retried cadence run never starts
  // the same task twice for one tick.
  await step.task.trigger(undefined, {
    idempotencyKey: await idempotencyKeys.create(step.task.id),
  })
  return "started" as const
}

/** Runs every step for this tick; one failing step never blocks the rest. */
export async function runCadenceSteps(steps: readonly CadenceStep[]) {
  const results = await Promise.allSettled(steps.map(runStep))
  const outcome = Object.fromEntries(
    steps.map((step, index) => {
      const result = results[index]
      return [step.id, result?.status === "fulfilled" ? result.value : "failed"]
    }),
  )
  const failed = steps.filter(
    (_, index) => results[index]?.status === "rejected",
  )
  if (failed.length > 0) {
    logger.error("Some scheduled steps failed", {
      errors: failed.map((step) => {
        const result = results[steps.indexOf(step)]
        return {
          error:
            result?.status === "rejected"
              ? String(result.reason?.message ?? result.reason)
              : null,
          step: step.id,
        }
      }),
    })
    throw new Error(
      `${failed.length} scheduled step(s) failed: ${failed
        .map((step) => {
          const result = results[steps.indexOf(step)]
          return `${step.id} (${failureKind(result?.status === "rejected" ? result.reason : undefined)})`
        })
        .join(", ")}`,
    )
  }
  return outcome
}

/**
 * Error class and HTTP status only: the run's own error (and Sentry) then
 * says why a step failed, with no message text that could carry keys or data.
 */
export function failureKind(reason: unknown) {
  const error =
    reason instanceof Error && reason.cause instanceof Error
      ? reason.cause
      : reason
  if (!(error instanceof Error)) return "unknown"
  const status =
    "status" in error && typeof error.status === "number"
      ? ` ${error.status}`
      : ""
  return `${error.name}${status}`
}

/** Keep both recovery groups on one wake window without dropping either group. */
export function resolveScheduledCadence(
  id: keyof typeof SCHEDULED_CADENCES,
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const cadence = SCHEDULED_CADENCES[id]
  let steps: readonly CadenceStep[] = cadence.steps
  if (environment.JOB_SCHEDULE_MODE === "prelaunch") {
    if (id === "schedules.every-5-minutes")
      steps = [
        ...cadence.steps,
        ...SCHEDULED_CADENCES["schedules.every-15-minutes"].steps,
      ]
    // Also refuse SQL if an old provider timer/manual invocation survives cutover.
    if (id === "schedules.every-15-minutes") steps = []
  }
  return {
    cron: automaticJobCron(
      cadence.cron,
      environment.APP_ENV,
      environment.TRIGGER_DEV_SCHEDULES,
      environment.JOB_SCHEDULE_MODE,
    ),
    steps,
  }
}

function cadenceSchedule(id: keyof typeof SCHEDULED_CADENCES) {
  const cadence = resolveScheduledCadence(id)
  return schedules.task({
    id,
    cron: cadence.cron,
    // One run imports nearly every job module (and the full Prisma client)
    // and runs all its sweeps at once; on the default 0.5 GB machine the
    // prelaunch tick, which also folds in the 15-minute steps, was OOM-killed.
    // A few seconds of 1 GB per tick is cheaper than lost recovery ticks.
    machine: id === "schedules.every-5-minutes" ? "small-2x" : undefined,
    maxDuration: 180,
    // The next tick is the retry; retrying would rerun every sweep.
    retry: { maxAttempts: 1 },
    run: () => runCadenceSteps(cadence.steps),
  })
}

export const everyFiveMinutesSchedule = cadenceSchedule(
  "schedules.every-5-minutes",
)
export const everyFifteenMinutesSchedule = cadenceSchedule(
  "schedules.every-15-minutes",
)
export const hourlySchedule = cadenceSchedule("schedules.hourly")
export const dailySchedule = cadenceSchedule("schedules.daily")
