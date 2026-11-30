import type { PrismaClient } from "@ewatrade/db"
import {
  type StorefrontRequestKind,
  type StorefrontRequestRecord,
  type StorefrontStaffScope,
  ensureStorefrontPaymentLink,
  listStorefrontCustomerEmailSends,
  loadStorefrontRequestRecord,
  storefrontPaymentBankAccount,
  storefrontReceiptPath,
  storefrontRequestHost,
  storefrontRequestLifecycleView,
} from "@ewatrade/db/queries"
import type { SendStorefrontCustomerEmailInput } from "@ewatrade/email"
import { createPaymentLinkToken, paymentLinkUrl } from "@ewatrade/payments"
import type { StorefrontCustomerEmailKind } from "@ewatrade/storefront-contracts/lifecycle"
import { manualPaymentShortCode } from "@ewatrade/utils/manual-payments"
import { paymentLinkOrigin, paymentLinkSigningKey } from "../banking/config"

/** Same key the storefront signs guest receipt links with. */
export function storefrontReceiptSecret(env = process.env) {
  const value =
    env.STOREFRONT_RECEIPT_SECRET ?? env.BETTER_AUTH_SECRET ?? env.AUTH_SECRET
  return value && value.length >= 32 ? value : null
}

/**
 * Public origin for a store host. Local `*.localhost` stores are opened at the
 * storefront dev server's own port over http (what phones reach through
 * `adb reverse`), not the Mac-only portless https proxy. Production: https.
 */
export function storefrontHostOrigin(host: string, env = process.env) {
  const bare = host.split(":")[0] ?? host
  if (bare === "localhost" || bare.endsWith(".localhost")) {
    const port = env.STOREFRONT_PORT?.trim() || "3091"
    return `http://${bare}:${port}`
  }
  return `https://${host}`
}

/**
 * Recoverable guest receipt link: the token is a deterministic capability of
 * the request id, so the business can always re-share it. Null when the Store
 * has no live site or signing is not configured.
 */
/**
 * The Store's live host changes only when a site or domain is (re)published,
 * so it is cached briefly per process: resolving it costs several reads.
 */
const hostCache = new Map<string, { host: string | null; until: number }>()
async function cachedStoreHost(
  db: PrismaClient,
  record: { tenantId: string; storeId: string },
  env: NodeJS.ProcessEnv,
) {
  const key = `${record.tenantId}:${record.storeId}`
  const cached = hostCache.get(key)
  if (cached && cached.until > Date.now()) return cached.host
  const host = await storefrontRequestHost(db, {
    tenantId: record.tenantId,
    storeId: record.storeId,
    // QA businesses have local/preview sites only; never in production.
    allowQaPreview: env.APP_ENV !== "production",
  }).catch(() => null)
  hostCache.set(key, {
    host,
    until: Date.now() + (host ? 5 * 60_000 : 30_000),
  })
  return host
}

export async function storefrontRequestReceiptUrl(
  db: PrismaClient,
  record: Pick<
    StorefrontRequestRecord,
    "kind" | "requestId" | "tenantId" | "storeId"
  >,
  env = process.env,
) {
  const secret = storefrontReceiptSecret(env)
  if (!secret) return null
  const host = await cachedStoreHost(db, record, env)
  if (!host) return null
  return `${storefrontHostOrigin(host, env)}${storefrontReceiptPath(
    record.kind,
    record.requestId,
    secret,
  )}`
}

/** Public manual payment page for a link (the receipt page is preferred). */
export function storefrontPaymentPageUrl(link: {
  id: string
  expiresAt: Date | string
}) {
  try {
    const token =
      manualPaymentShortCode(link.id) ??
      createPaymentLinkToken(
        { intentId: link.id, expiresAt: new Date(link.expiresAt) },
        paymentLinkSigningKey(),
      )
    return paymentLinkUrl(paymentLinkOrigin(), token)
  } catch {
    return null
  }
}

/** Full business view of one request, creating its first payment link if due. */
export async function storefrontRequestDetail(
  db: PrismaClient,
  scope: StorefrontStaffScope,
  input: { kind: StorefrontRequestKind; requestId: string },
) {
  // Independent reads run together: each round trip to the database counts.
  const [first, account] = await Promise.all([
    loadStorefrontRequestRecord(db, scope, input),
    storefrontPaymentBankAccount(db, scope.tenantId),
  ])
  let record = first
  let linkBlocked: string | null = null
  // An accepted quote (or an approval made before this flow) gets its first
  // bank-transfer link here; later links are explicit (createPaymentLink).
  if (record.order && record.order._count.manualPaymentLinks === 0) {
    if (!account) linkBlocked = "no_bank_details"
    else {
      const outcome = await ensureStorefrontPaymentLink(db, scope, {
        orderId: record.order.id,
      })
      if (outcome.status === "blocked") linkBlocked = outcome.reason
      else record = await loadStorefrontRequestRecord(db, scope, input)
    }
  }
  const [receiptUrl, emails, book] = await Promise.all([
    storefrontRequestReceiptUrl(db, record),
    listStorefrontCustomerEmailSends(db, record),
    // Without bank details, say where to add them: finance comes first.
    account
      ? null
      : db.financeBook.findFirst({
          where: { tenantId: scope.tenantId, currencyCode: "NGN" },
          select: { id: true },
        }),
  ])
  const view = await storefrontRequestLifecycleView(db, record, {
    receiptUrl,
    bankDetailsAvailable: Boolean(account),
    emails,
  })
  return {
    ...view,
    linkBlocked,
    bankSetupHref: account
      ? null
      : book
        ? "/finance/accounts?financeSheet=bank-details"
        : "/finance",
    payment: view.payment
      ? {
          ...view.payment,
          linkUrl: storefrontPaymentPageUrl({
            id: view.payment.linkId,
            expiresAt: view.payment.expiresAt,
          }),
        }
      : null,
    record,
  }
}

/** Email input for the customer at the current status. */
export function storefrontCustomerEmailInput(input: {
  emailKind: StorefrontCustomerEmailKind
  record: StorefrontRequestRecord
  detail: Awaited<ReturnType<typeof storefrontRequestDetail>>
  attempt: number
}): SendStorefrontCustomerEmailInput | null {
  const { record, detail } = input
  if (!record.customerEmail || !detail.receiptUrl) return null
  const order = detail.order
  const payment = detail.payment
  return {
    kind: input.emailKind,
    to: record.customerEmail,
    business: { name: record.businessName },
    order: {
      id: `${record.kind}:${record.requestId}`,
      reference: record.reference,
      requestType: record.kind,
      customerName: record.customerName,
      lines: record.lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
      })),
      totalMinor: order?.totalMinor ?? record.quoteTotalMinor ?? null,
      currencyCode: order?.currencyCode ?? "NGN",
      fulfilment: record.fulfilment,
      // Storefront orders carry the delivery fee as the order's service charge.
      deliveryFeeMinor:
        record.kind === "order" && record.fulfilment === "delivery"
          ? record.order?.serviceChargeMinor || null
          : null,
    },
    receiptUrl: detail.receiptUrl,
    payment: payment
      ? {
          amountMinor: order?.balanceMinor ?? payment.amountMinor,
          paymentUrl: detail.receiptUrl,
          bankName: payment.bankName,
          accountName: payment.accountName,
          accountNumber: payment.accountNumber,
          instructions:
            'Transfer the amount, then tap "I\'ve paid" on your order page.',
        }
      : null,
    reason:
      input.emailKind === "cancelled"
        ? record.cancelReason
        : input.emailKind === "declined"
          ? record.staffResponse
          : null,
    idempotencyKey: `storefront-customer:${record.kind}:${record.requestId}:${input.emailKind}:${input.attempt}`,
  }
}
