// Send path for customer-facing storefront order and service-request emails.
// Builds the message (business display name, reply-to, idempotency key) and
// sends it through the default transport, which respects
// EMAIL_DELIVERY_MODE, EMAIL_CAPTURE_FILE and QA routing. In console mode the
// rendered HTML is also written to a local preview file.

import {
  type StorefrontCustomerEmailInput,
  type StorefrontCustomerEmailKind,
  renderStorefrontCustomerEmail,
  stripControlCharacters,
} from "../templates/storefront-customer"
import { isValidEmailSender } from "./email-sender"
import {
  type EmailMessage,
  type EmailTransport,
  dispatchEmailMessages,
  getDefaultEmailTransport,
} from "./index"

export type SendStorefrontCustomerEmailInput = StorefrontCustomerEmailInput & {
  /** Customer email address. */
  to: string
  /** Defaults to EMAIL_FROM. Only its address is kept; the business name becomes the display name. */
  from?: string
  /** Defaults to `storefront-customer:{order.id}:{kind}:{to}`. */
  idempotencyKey?: string
  /** Defaults to getDefaultEmailTransport(). */
  transport?: EmailTransport
}

export type StorefrontCustomerEmailResult = {
  kind: StorefrontCustomerEmailKind
  status: "sent" | "failed" | "skipped"
  to: string
  subject: string
  idempotencyKey: string
  provider?: string
  providerMessageId?: string
  sentAt?: string
  failedAt?: string
  error?: string
  /** Local HTML preview file, written only when the console transport handled it. */
  previewPath?: string
}

const SIMPLE_ADDRESS = /^[^\s@<>,"]+@[^\s@<>,"]+\.[^\s@<>,"]+$/

function senderAddress(from: string) {
  const trimmed = from.trim()
  const named = trimmed.match(/<([^<>]+)>$/)
  return (named?.[1] ?? trimmed).trim()
}

/** "Amina Home via EwaTrade <noreply@…>", falling back to the bare address. */
export function storefrontCustomerSender(businessName: string, from?: string) {
  const address = senderAddress(
    from ?? process.env.EMAIL_FROM ?? "noreply@ewatrade.local",
  )
  const name = stripControlCharacters(businessName)
    .replace(/[<>",]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
  const named = name ? `${name} via EwaTrade <${address}>` : address
  return isValidEmailSender(named) ? named : address
}

function replyToFor(contactEmail: string | null | undefined) {
  const value = contactEmail?.trim() ?? ""
  return SIMPLE_ADDRESS.test(value) ? value : undefined
}

export function storefrontCustomerIdempotencyKey(
  input: Pick<SendStorefrontCustomerEmailInput, "kind" | "order" | "to">,
) {
  return [
    "storefront-customer",
    input.order.id,
    input.kind,
    input.to.trim().toLowerCase(),
  ]
    .join(":")
    .slice(0, 256)
}

export function createStorefrontCustomerEmail(
  input: SendStorefrontCustomerEmailInput,
): EmailMessage {
  const content = renderStorefrontCustomerEmail(input)
  return {
    from: storefrontCustomerSender(input.business.name, input.from),
    html: content.html,
    idempotencyKey:
      input.idempotencyKey ?? storefrontCustomerIdempotencyKey(input),
    replyTo: replyToFor(input.business.contactEmail),
    subject: content.subject,
    tags: [
      { name: "category", value: "storefront_customer" },
      { name: "kind", value: input.kind },
    ],
    text: content.text,
    to: input.to.trim(),
  }
}

async function writeLocalPreview(message: EmailMessage) {
  try {
    const { mkdir, writeFile } = await import("node:fs/promises")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const directory =
      process.env.EMAIL_PREVIEW_DIR?.trim() ||
      join(tmpdir(), "ewatrade-email-previews")
    await mkdir(directory, { recursive: true })
    const name = (message.idempotencyKey ?? `email-${Date.now()}`)
      .replace(/[^a-z0-9._-]+/gi, "_")
      .slice(0, 180)
    const path = join(directory, `${name}.html`)
    await writeFile(path, message.html)
    await writeFile(path.replace(/\.html$/, ".txt"), message.text)
    console.info("[email:preview]", { path, subject: message.subject })
    return path
  } catch {
    return undefined
  }
}

/**
 * Render and send one customer email. Never throws for delivery problems:
 * the result says "sent", "failed" (with `error`) or "skipped" (no valid
 * recipient), ready for the caller to record.
 */
export async function sendStorefrontCustomerEmail(
  input: SendStorefrontCustomerEmailInput,
): Promise<StorefrontCustomerEmailResult> {
  const to = input.to?.trim() ?? ""
  const subjectFallback = () => {
    try {
      return renderStorefrontCustomerEmail(input).subject
    } catch {
      return ""
    }
  }

  if (!SIMPLE_ADDRESS.test(to)) {
    return {
      error: "Customer email address is missing or invalid.",
      idempotencyKey: storefrontCustomerIdempotencyKey({ ...input, to }),
      kind: input.kind,
      status: "skipped",
      subject: subjectFallback(),
      to,
    }
  }

  let message: EmailMessage
  try {
    message = createStorefrontCustomerEmail({ ...input, to })
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Email render failed.",
      failedAt: new Date().toISOString(),
      idempotencyKey:
        input.idempotencyKey ??
        storefrontCustomerIdempotencyKey({ ...input, to }),
      kind: input.kind,
      status: "failed",
      subject: "",
      to,
    }
  }

  let transport: EmailTransport
  try {
    transport = input.transport ?? getDefaultEmailTransport()
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "Email transport unavailable.",
      failedAt: new Date().toISOString(),
      idempotencyKey: message.idempotencyKey ?? "",
      kind: input.kind,
      status: "failed",
      subject: message.subject,
      to,
    }
  }

  const [result] = await dispatchEmailMessages([message], transport)
  const previewPath =
    result?.status === "sent" && result.provider === "console"
      ? await writeLocalPreview(message)
      : undefined

  return {
    error: result?.error,
    failedAt: result?.failedAt,
    idempotencyKey: message.idempotencyKey ?? "",
    kind: input.kind,
    previewPath,
    provider: result?.provider,
    providerMessageId: result?.providerMessageId,
    sentAt: result?.sentAt,
    status: result?.status ?? "failed",
    subject: message.subject,
    to,
  }
}
