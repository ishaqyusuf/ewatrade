"use server"

import { createHash } from "node:crypto"
import { resolveStorefrontApiOrigin } from "@/lib/api-origin"
import { quoteAccessSecret, requestHost } from "@/lib/storefront-commerce"
import { trpc } from "@/trpc/server"
import { prisma } from "@ewatrade/db"
import {
  getStorefrontOrderReceipt,
  getStorefrontServiceReceipt,
} from "@ewatrade/db/queries"
import { createPaymentLinkToken } from "@ewatrade/payments"
import {
  MANUAL_RECEIPT_MAX_BYTES,
  manualPaymentShortCode,
  manualReceiptTypes,
} from "@ewatrade/utils/manual-payments"
import { TRPCClientError } from "@trpc/client"

type Result = { ok: true } | { ok: false; message: string; field?: string }

const sha256 = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex")

/** Same signing key as the dashboard/API manual payment links. */
function signingKey() {
  const key =
    process.env.PAYMENT_LINK_SIGNING_KEY ??
    process.env.BETTER_AUTH_SECRET ??
    process.env.AUTH_SECRET
  if (!key || key.length < 32) throw new Error("Payment links are unavailable.")
  return key
}

function paymentLinkToken(link: { id: string; expiresAt: Date }) {
  return (
    manualPaymentShortCode(link.id) ??
    createPaymentLinkToken(
      { intentId: link.id, expiresAt: link.expiresAt },
      signingKey(),
    )
  )
}

/**
 * "I've paid" from the guest receipt. The receipt token proves access to this
 * request; the claim itself goes through the existing manual-payment report
 * flow (report → optional receipt upload → submit), so the business confirms
 * or rejects it in the same place as every other bank-transfer claim.
 */
export async function claimStorefrontPayment(form: FormData): Promise<Result> {
  try {
    const token = String(form.get("token") ?? "")
    const kind = form.get("kind") === "service" ? "service" : "order"
    const host = await requestHost()
    const receipt =
      kind === "order"
        ? await getStorefrontOrderReceipt(prisma, { host, token })
        : await getStorefrontServiceReceipt(prisma, {
            host,
            token,
            quoteSecret: quoteAccessSecret(),
          })
    const order = receipt?.order
    const link = order?.paymentLink
    if (!receipt || !order || !link)
      return {
        ok: false,
        message:
          "Payment details aren't available for this request. Message the business.",
      }
    // Already told the business: pressing again is a no-op.
    if (order.paymentReport?.status === "SUBMITTED") return { ok: true }
    if (order.paymentStatus === "PAID") return { ok: true }

    const file = form.get("receipt")
    const upload = file instanceof File && file.size > 0 ? file : null
    let bytes: Uint8Array | null = null
    if (upload) {
      if (
        !(manualReceiptTypes as readonly string[]).includes(upload.type) ||
        upload.size > MANUAL_RECEIPT_MAX_BYTES
      )
        return {
          ok: false,
          field: "receipt",
          message: "Attach a JPEG, PNG, WebP or PDF receipt up to 4 MB.",
        }
      bytes = new Uint8Array(await upload.arrayBuffer())
    }
    const digest = bytes ? sha256(bytes) : null

    const paymentToken = paymentLinkToken(link)
    // A rejected claim closes its payment attempt; start the next one first.
    const rejected = order.paymentReport
    if (rejected?.status === "NOT_RECEIVED" && "id" in rejected && rejected.id)
      await trpc.businessBanking.nextPaymentAttempt.mutate({
        reportToken: createPaymentLinkToken(
          {
            intentId: rejected.id,
            expiresAt: new Date(Date.now() + 3600_000),
          },
          signingKey(),
          "manual-report",
        ),
        clientAttemptId: `sf-retry-${rejected.id}`.slice(0, 120),
      })
    const page = await trpc.businessBanking.paymentLink.query({
      token: paymentToken,
    })
    if (page.state === "paid") return { ok: true }
    if (page.state !== "active")
      return {
        ok: false,
        message:
          "These payment details have expired. Ask the business for new ones.",
      }
    if (upload && !page.receiptAllowed) {
      bytes = null
    }
    const prepared = await trpc.businessBanking.reportPayment.mutate({
      token: paymentToken,
      clientReportId: `sf-${sha256(
        `${token}:${link.id}:${page.paymentAttemptId ?? "initial"}:${bytes ? digest : "none"}`,
      ).slice(0, 48)}`,
      ...(page.paymentAttemptId
        ? { paymentAttemptId: page.paymentAttemptId }
        : {}),
      payerName: receipt.customerName.slice(0, 160),
      claimedAmountMinor: page.amountPrefilledMinor,
      ...(bytes && upload && digest
        ? {
            receipt: {
              contentType: upload.type as (typeof manualReceiptTypes)[number],
              contentDigest: digest,
              sizeBytes: bytes.byteLength,
            },
          }
        : {}),
    })
    if (bytes && upload && prepared.receiptUploadPath) {
      const origin = resolveStorefrontApiOrigin({
        apiUrl: process.env.API_URL,
        publicApiUrl: process.env.NEXT_PUBLIC_API_URL,
      })
      const response = await fetch(`${origin}${prepared.receiptUploadPath}`, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${prepared.reportToken}`,
          "content-type": upload.type,
          "content-length": String(bytes.byteLength),
        },
        body: bytes as unknown as BodyInit,
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string
        } | null
        return {
          ok: false,
          field: "receipt",
          message:
            body?.error ??
            "The receipt couldn't be uploaded. Try again or send it without a receipt.",
        }
      }
    }
    await trpc.businessBanking.submitReport.mutate({
      reportToken: prepared.reportToken,
    })
    return { ok: true }
  } catch (error) {
    if (error instanceof TRPCClientError)
      return {
        ok: false,
        message: /different details|already being checked/i.test(error.message)
          ? "You've already told the business about this payment. They'll confirm once it arrives."
          : error.message,
      }
    console.error("storefront payment claim failed", error)
    return {
      ok: false,
      message: "We couldn't reach the business. Try again.",
    }
  }
}
