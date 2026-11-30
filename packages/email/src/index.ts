import { getQaPolicyEnvironment } from "@ewatrade/utils/qa-policy-server"
import {
  type CommercialOrderFulfillmentReminderEmailInput,
  renderCommercialOrderFulfillmentReminderTemplate,
} from "../templates/commercial-order-fulfillment-reminder"
import {
  type CommercialOrderReminderDigestEmailInput,
  renderCommercialOrderReminderDigestTemplate,
} from "../templates/commercial-order-reminder-digest"
import {
  type MarketingLeadEmailInput,
  renderMarketingEarlyAccessAdminTemplate,
} from "../templates/marketing-early-access-admin"
import { renderMarketingEarlyAccessConfirmationTemplate } from "../templates/marketing-early-access-confirmation"
import { renderMarketingWaitlistAdminTemplate } from "../templates/marketing-waitlist-admin"
import { renderMarketingWaitlistConfirmationTemplate } from "../templates/marketing-waitlist-confirmation"
import {
  type RetailOpsStaffInviteEmailInput,
  renderRetailOpsStaffInviteTemplate,
} from "../templates/retail-ops-staff-invite"
import { getEmailDomain, parseQaDomainRoutes } from "./qa-email-routing"
export { isValidEmailSender } from "./email-sender"

export type EmailMessage = {
  from: string
  html: string
  idempotencyKey?: string
  replyTo?: string
  subject: string
  text: string
  to: string
  tags?: Array<{ name: string; value: string }>
  /** Extra MIME headers, e.g. RFC 8058 `List-Unsubscribe` for lifecycle mail. */
  headers?: Record<string, string>
  qaOriginalRecipient?: string
  qaRouted?: boolean
}

export type EmailDeliveryReceipt = {
  provider?: string
  providerMessageId?: string
}

export type EmailDispatchResult = {
  error?: string
  failedAt?: string
  message: EmailMessage
  provider?: string
  providerMessageId?: string
  sentAt?: string
  status: "failed" | "sent"
}

export type LeadCaptureEmailInput = {
  companyName?: string | null
  email: string
  fullName: string
  id: string
  message?: string | null
  phone?: string | null
  roleTitle?: string | null
  type: "EARLY_ACCESS" | "WAITLIST"
}

export type MarketingEmailInput = MarketingLeadEmailInput & {
  type: "EARLY_ACCESS" | "WAITLIST"
}

export type EmailTransport = {
  send: (message: EmailMessage) => Promise<EmailDeliveryReceipt | undefined>
}

export type EmailRoutingEnv = {
  EMAIL_CAPTURE_FILE?: string
  EMAIL_DELIVERY_MODE?: string
  EMAIL_QA_DOMAIN_ROUTES?: string
  NODE_ENV?: string
  TEST_EMAIL?: string
  TEST_EMAILS?: string
}

export type TestEmailRouting = {
  originalRecipient: string
  recipients: string[]
  routed: boolean
}

type ResendEmailResponse = {
  error?: unknown
  id?: string
}

export * from "../templates/manual-payment-report"
export * from "../templates/password-reset"
export * from "../defaults"
export * from "../templates/marketing-early-access-admin"
export * from "../templates/early-access-verification"
export * from "../templates/marketing-early-access-confirmation"
export * from "../templates/marketing-waitlist-admin"
export * from "../templates/marketing-waitlist-confirmation"
export * from "../templates/retail-ops-staff-invite"
export * from "../templates/commercial-order-fulfillment-reminder"
export * from "../templates/commercial-order-reminder-digest"
export * from "../templates/mobile-owner-otp"
export * from "../templates/store-conversation-notification"
export * from "../templates/store-notification-verification"
export * from "../templates/workspace-welcome"
export * from "../templates/storefront-template-update"
export * from "../templates/account-deletion-verification"
export * from "../templates/account-privacy-outcome"
export * from "../templates/account-privacy-notice-alert"
export * from "../templates/play-refund-review-alert"
export * from "./qa-email-routing"
export * from "../components/lifecycle-layout"
export * from "./lifecycle"
export * from "../templates/lifecycle-adoption"
export * from "../templates/lifecycle-revenue"
export * from "../templates/storefront-customer"
export * from "./storefront-customer"
export * from "./qa-customer-email"

export function createEmailMessage(message: EmailMessage) {
  return message
}

function splitEmailList(value: string | null | undefined) {
  const seen = new Set<string>()

  return (
    value
      ?.split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item) => {
        const key = item.toLowerCase()

        if (seen.has(key)) return false

        seen.add(key)
        return true
      }) ?? []
  )
}

export function getConfiguredTestEmailRecipients(
  env: EmailRoutingEnv = process.env,
) {
  const testEmails = splitEmailList(env.TEST_EMAILS)

  return testEmails.length > 0 ? testEmails : splitEmailList(env.TEST_EMAIL)
}

function hasExactTestComDomain(email: string) {
  const atIndex = email.lastIndexOf("@")

  if (atIndex === -1) return false

  return (
    email
      .slice(atIndex + 1)
      .trim()
      .toLowerCase() === "test.com"
  )
}

export function shouldRouteEmailToTestRecipients(
  recipient: string,
  env: EmailRoutingEnv = process.env,
) {
  return (
    getEmailDomain(recipient).endsWith(".test") ||
    hasExactTestComDomain(recipient)
  )
}

export function getTestEmailRouting(input: {
  env?: EmailRoutingEnv
  to: string
}): TestEmailRouting {
  const env = input.env ?? process.env
  const originalRecipient = input.to.trim()
  const qaDomainRoutes = parseQaDomainRoutes(env.EMAIL_QA_DOMAIN_ROUTES)
  const originalDomain = getEmailDomain(originalRecipient)
  const qaRecipient = qaDomainRoutes.get(originalDomain)
  const routed =
    Boolean(qaRecipient) || hasExactTestComDomain(originalRecipient)

  if (!routed) {
    if (qaDomainRoutes.size > 0 && originalDomain.endsWith(".test")) {
      throw new Error(
        `QA email delivery blocked unmatched recipient domain "${originalDomain}".`,
      )
    }

    return {
      originalRecipient,
      recipients: [originalRecipient],
      routed: false,
    }
  }

  const recipients = qaRecipient
    ? [qaRecipient]
    : getConfiguredTestEmailRecipients(env)

  if (recipients.length === 0) {
    throw new Error(
      "EMAIL_QA_DOMAIN_ROUTES, TEST_EMAILS, or TEST_EMAIL must be configured for test email delivery.",
    )
  }

  return {
    originalRecipient,
    recipients,
    routed: true,
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function appendOriginalRecipientHtml(html: string, originalRecipient: string) {
  return `${html}
<p style="margin-top:24px;border-top:1px solid #e5e7eb;padding-top:16px;color:#6b7280;font-size:12px"><strong>Original recipient:</strong> ${escapeHtml(
    originalRecipient,
  )}</p>`
}

function appendOriginalRecipientText(text: string, originalRecipient: string) {
  return `${text}\n\nOriginal recipient: ${originalRecipient}`
}

export function createTestRoutedEmailMessages(
  message: EmailMessage,
  options: { env?: EmailRoutingEnv } = {},
) {
  const routing = getTestEmailRouting({
    env: options.env,
    to: message.to,
  })

  if (!routing.routed) {
    return [message]
  }

  return routing.recipients.map((recipient) =>
    createEmailMessage({
      ...message,
      html: appendOriginalRecipientHtml(
        message.html,
        routing.originalRecipient,
      ),
      qaOriginalRecipient: routing.originalRecipient,
      qaRouted: true,
      subject: `[QA: ${routing.originalRecipient}] ${message.subject}`,
      text: appendOriginalRecipientText(
        message.text,
        routing.originalRecipient,
      ),
      to: recipient,
    }),
  )
}

export function createMarketingEarlyAccessAdminEmail(params: {
  from: string
  input: MarketingEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderMarketingEarlyAccessAdminTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createMarketingEarlyAccessConfirmationEmail(params: {
  from: string
  input: MarketingEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderMarketingEarlyAccessConfirmationTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createMarketingWaitlistAdminEmail(params: {
  from: string
  input: MarketingEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderMarketingWaitlistAdminTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createMarketingWaitlistConfirmationEmail(params: {
  from: string
  input: MarketingEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderMarketingWaitlistConfirmationTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createRetailOpsStaffInviteEmail(params: {
  from: string
  input: RetailOpsStaffInviteEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderRetailOpsStaffInviteTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createCommercialOrderFulfillmentReminderEmail(params: {
  from: string
  idempotencyKey: string
  input: CommercialOrderFulfillmentReminderEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderCommercialOrderFulfillmentReminderTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    idempotencyKey: params.idempotencyKey,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export function createCommercialOrderReminderDigestEmail(params: {
  from: string
  idempotencyKey: string
  input: CommercialOrderReminderDigestEmailInput
  replyTo?: string
  subject: string
  to: string
}) {
  const content = renderCommercialOrderReminderDigestTemplate(params.input)

  return createEmailMessage({
    from: params.from,
    html: content.html,
    idempotencyKey: params.idempotencyKey,
    replyTo: params.replyTo,
    subject: params.subject,
    text: content.text,
    to: params.to,
  })
}

export const consoleEmailTransport: EmailTransport = {
  async send(message) {
    console.info("[email:console]", {
      from: message.from,
      subject: message.subject,
      to: message.to,
    })

    return {
      provider: "console",
      providerMessageId: `console:${Date.now()}:${message.to}`,
    }
  },
}

function getEmailCaptureFile() {
  const value = process.env.EMAIL_CAPTURE_FILE?.trim()

  return value ? value : undefined
}

async function appendCapturedEmail(captureFile: string, message: EmailMessage) {
  const { appendFile } = await import("node:fs/promises")
  const capturedAt = new Date().toISOString()

  await appendFile(
    captureFile,
    `${JSON.stringify({
      capturedAt,
      from: message.from,
      headers: message.headers ?? null,
      html: message.html,
      replyTo: message.replyTo ?? null,
      subject: message.subject,
      text: message.text,
      to: message.to,
    })}\n`,
  )

  return capturedAt
}

export const captureEmailTransport: EmailTransport = {
  async send(message) {
    const captureFile = getEmailCaptureFile()

    if (!captureFile) {
      throw new Error("EMAIL_CAPTURE_FILE is not configured.")
    }

    const capturedAt = await appendCapturedEmail(captureFile, message)

    return {
      provider: "capture",
      providerMessageId: `capture:${capturedAt}:${message.to}`,
    }
  },
}

function getResendApiKey() {
  const value = process.env.RESEND_API_KEY?.trim()

  return value ? value : undefined
}

function formatResendError(error: unknown) {
  if (typeof error === "string") return error

  if (error && typeof error === "object") {
    return JSON.stringify(error)
  }

  return "Unknown Resend error."
}

export const resendEmailTransport: EmailTransport = {
  async send(message) {
    const apiKey = getResendApiKey()

    if (!apiKey) {
      throw new Error("RESEND_API_KEY is not configured.")
    }

    const response = await fetch("https://api.resend.com/emails", {
      body: JSON.stringify({
        from: message.from,
        html: message.html,
        reply_to: message.replyTo,
        subject: message.subject,
        text: message.text,
        to: [message.to],
        tags: message.tags,
        ...(message.headers ? { headers: message.headers } : {}),
      }),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(message.idempotencyKey
          ? { "Idempotency-Key": message.idempotencyKey }
          : {}),
      },
      method: "POST",
    })
    const payload = (await response
      .json()
      .catch(() => null)) as ResendEmailResponse | null

    if (!response.ok || payload?.error) {
      throw new Error(
        `Resend request failed with ${response.status}: ${
          payload?.error
            ? formatResendError(payload.error)
            : response.statusText
        }`,
      )
    }

    return {
      provider: "resend",
      providerMessageId: payload?.id,
    }
  },
}

function isProductionEmailRuntime() {
  const profiles = [process.env.APP_ENV, process.env.DEV_PROFILE]
    .map((value) => value?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value))
  if (profiles.some((value) => value === "production" || value === "prod"))
    return true
  if (
    profiles.length > 0 &&
    profiles.every((value) =>
      ["local", "dev", "development", "preview"].includes(value),
    )
  )
    return false
  return process.env.NODE_ENV === "production"
}

export function getDefaultEmailTransport() {
  const production = isProductionEmailRuntime()
  const mode = process.env.EMAIL_DELIVERY_MODE?.trim().toLowerCase()
  const providerKey = getResendApiKey()
  if (
    production &&
    (getEmailCaptureFile() || !providerKey || (mode && mode !== "live"))
  ) {
    return {
      async send() {
        throw new Error(
          "Production email delivery is not configured for live Resend.",
        )
      },
    } satisfies EmailTransport
  }
  if (getEmailCaptureFile()) {
    return captureEmailTransport
  }

  const live = mode === "live" || (mode !== "console" && production)
  const ordinaryTransport =
    live && providerKey ? resendEmailTransport : consoleEmailTransport

  return {
    async send(sourceMessage: EmailMessage) {
      let message = sourceMessage
      const original = message.qaOriginalRecipient ?? message.to
      if (getEmailDomain(original).endsWith(".test")) {
        const env = await getQaPolicyEnvironment()
        const destination = parseQaDomainRoutes(env.EMAIL_QA_DOMAIN_ROUTES).get(
          getEmailDomain(original),
        )
        if (!destination)
          throw new Error("QA email delivery is disabled or unavailable.")
        message = {
          ...message,
          to: destination,
          qaRouted: true,
          qaOriginalRecipient: original,
        }
      }
      if (message.qaRouted) {
        return resendEmailTransport.send(message)
      }

      return ordinaryTransport.send(message)
    },
  } satisfies EmailTransport
}

export async function dispatchEmailMessages(
  messages: EmailMessage[],
  transport: EmailTransport = getDefaultEmailTransport(),
) {
  return Promise.all(
    messages.map(async (message): Promise<EmailDispatchResult> => {
      try {
        const receipt = await transport.send(message)

        return {
          message,
          provider: receipt?.provider,
          providerMessageId: receipt?.providerMessageId,
          sentAt: new Date().toISOString(),
          status: "sent",
        }
      } catch (error) {
        return {
          error:
            error instanceof Error
              ? error.message
              : "Unknown email delivery failure.",
          failedAt: new Date().toISOString(),
          message,
          status: "failed",
        }
      }
    }),
  )
}

export async function createManagedQaEmailMessages(
  message: EmailMessage,
  options: { env?: EmailRoutingEnv } = {},
) {
  const env = await getQaPolicyEnvironment({ ...process.env, ...options.env })
  const domain = getEmailDomain(message.qaOriginalRecipient ?? message.to)
  if (
    domain.endsWith(".test") &&
    !parseQaDomainRoutes(env.EMAIL_QA_DOMAIN_ROUTES).has(domain)
  )
    throw new Error("QA email delivery is disabled or not configured.")
  return createTestRoutedEmailMessages(message, { env })
}
