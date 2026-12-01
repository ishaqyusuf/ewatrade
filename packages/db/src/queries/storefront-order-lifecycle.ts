import { normalizeWhatsAppPhone } from "@ewatrade/customer-messages"
import {
  type StorefrontCustomerEmailKind,
  type StorefrontLifecycle,
  storefrontLifecycle,
  storefrontLifecycleDraftText,
  storefrontLifecycleEmailKind,
  storefrontWhatsAppUrl,
} from "@ewatrade/storefront-contracts/lifecycle"
import { ManualPaymentError } from "@ewatrade/utils/manual-payments"
import type { PrismaClient } from "../../generated/prisma/client"
import { createBusinessPaymentLink } from "./business-payment-links"
import { CatalogError } from "./catalog-errors"
import { resolveStoreSiteHost } from "./catalog-product-share"
import {
  cancelCommercialOrder,
  previewCommercialOrderCancellation,
} from "./commercial-order-cancellation"
import { fulfillCommercialOrderProducts } from "./commercial-orders"
import { fulfillCommercialOrderChargeOnlyServiceLine } from "./commercial-service-fulfillment"
import { updateServiceRequestDisposition } from "./service-public"
import {
  StorefrontOrderError,
  type StorefrontStaffScope,
  storefrontReceiptToken,
  updateStorefrontOrderRequestDisposition,
} from "./storefront-orders"
import type { DbClient } from "./types"

/**
 * Business-side lifecycle of a storefront request after review: the automatic
 * bank-transfer payment link, ready, completed and cancelled, the recoverable
 * receipt link, the WhatsApp draft and the "Notify by email" send record.
 *
 * Payment claims stay in the existing manual-payment report flow (customer
 * "I've paid" → businessBanking.reviewReport); this module only reads them.
 */

export type StorefrontRequestKind = "order" | "service"

/** Bank-transfer links may live at most three days (manual-payment rule). */
const LINK_LIFETIME_MS = 72 * 3600_000

type OrderFacts = {
  id: string
  storeId: string
  orderNumber: string
  status: string
  paymentStatus: string
  totalMinor: number
  amountPaidMinor: number
  serviceChargeMinor: number
  currencyCode: string
  manualPaymentLinks: {
    id: string
    expiresAt: Date
    closedAt: Date | null
    amountMinor: number
    bankName: string
    bankAccountNumber: string
    bankAccountHolder: string
    reports: {
      id: string
      status: string
      claimedAmountMinor: number
      receiptUploadedAt: Date | null
      submittedAt: Date | null
    }[]
  }[]
  _count: { manualPaymentLinks: number }
  serviceJobs: { id: string; lines: { status: string }[] }[]
}

const orderSelect = {
  id: true,
  storeId: true,
  orderNumber: true,
  status: true,
  paymentStatus: true,
  totalMinor: true,
  amountPaidMinor: true,
  serviceChargeMinor: true,
  currencyCode: true,
  manualPaymentLinks: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: {
      id: true,
      expiresAt: true,
      closedAt: true,
      amountMinor: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountHolder: true,
      reports: {
        where: { status: { not: "DRAFT" as const } },
        orderBy: { createdAt: "desc" as const },
        take: 1,
        select: {
          id: true,
          status: true,
          claimedAmountMinor: true,
          receiptUploadedAt: true,
          submittedAt: true,
        },
      },
    },
  },
  _count: { select: { manualPaymentLinks: true } },
  // Booked services run through their service job, which completes the Order.
  serviceJobs: {
    select: { id: true, lines: { select: { status: true } } },
    take: 1,
  },
}

export type StorefrontRequestRecord = {
  kind: StorefrontRequestKind
  /** StorefrontOrderRequest.id, or ServiceRequest.id for services. */
  requestId: string
  contextId: string | null
  tenantId: string
  storeId: string
  reference: string
  businessName: string
  customerName: string
  customerPhoneE164: string | null
  customerEmail: string | null
  fulfilment: "pickup" | "delivery" | null
  requestStatus: string
  revision: number
  quoteStatus: string | null
  quoteTotalMinor: number | null
  readyAt: Date | null
  cancelledAt: Date | null
  cancelReason: string | null
  staffResponse: string | null
  lines: { name: string; quantity: string; unitLabel: string | null }[]
  order: OrderFacts | null
}

function trimQuantity(value: string) {
  return value.includes(".") ? value.replace(/\.?0+$/, "") || "0" : value
}

/** One storefront request in the caller's Store scope, normalized across kinds. */
export async function loadStorefrontRequestRecord(
  db: DbClient,
  scope: Pick<StorefrontStaffScope, "tenantId" | "storeIds">,
  input: { kind: StorefrontRequestKind; requestId: string },
): Promise<StorefrontRequestRecord> {
  const notFound = () =>
    new StorefrontOrderError("NOT_FOUND", "Request not found.")
  if (input.kind === "order") {
    const row = await db.storefrontOrderRequest.findFirst({
      where: {
        id: input.requestId,
        tenantId: scope.tenantId,
        storeId: { in: [...scope.storeIds] },
      },
      select: {
        id: true,
        tenantId: true,
        storeId: true,
        reference: true,
        status: true,
        revision: true,
        customerName: true,
        customerPhone: true,
        customerEmail: true,
        fulfilment: true,
        staffResponse: true,
        readyAt: true,
        cancelledAt: true,
        cancelReason: true,
        lines: {
          orderBy: { position: "asc" },
          select: { itemName: true, quantity: true, unitLabel: true },
        },
        tenant: { select: { name: true } },
        confirmedOrder: { select: orderSelect },
      },
    })
    if (!row) throw notFound()
    return {
      kind: "order",
      requestId: row.id,
      contextId: null,
      tenantId: row.tenantId,
      storeId: row.storeId,
      reference: row.reference,
      businessName: row.tenant.name,
      customerName: row.customerName,
      customerPhoneE164: row.customerPhone,
      customerEmail: row.customerEmail,
      fulfilment: row.fulfilment === "DELIVERY" ? "delivery" : "pickup",
      requestStatus: row.status,
      revision: row.revision,
      quoteStatus: null,
      quoteTotalMinor: null,
      readyAt: row.readyAt,
      cancelledAt: row.cancelledAt,
      cancelReason: row.cancelReason,
      staffResponse: row.staffResponse,
      lines: row.lines.map((line) => ({
        name: line.itemName,
        quantity: trimQuantity(line.quantity.toString()),
        unitLabel: line.unitLabel,
      })),
      order: row.confirmedOrder,
    }
  }
  const contextRead = db.storefrontServiceRequestContext.findFirst({
    where: {
      tenantId: scope.tenantId,
      serviceRequestId: input.requestId,
      serviceRequest: { storeId: { in: [...scope.storeIds] } },
    },
    select: {
      id: true,
      reference: true,
      readyAt: true,
      cancelledAt: true,
      cancelReason: true,
      serviceRequest: {
        select: {
          id: true,
          tenantId: true,
          storeId: true,
          status: true,
          revision: true,
          customerName: true,
          customerPhone: true,
          customerEmail: true,
          staffResponse: true,
          store: { select: { countryCode: true } },
          tenant: { select: { name: true } },
          lines: {
            select: {
              offeringName: true,
              variantName: true,
              requestedQuantity: true,
              offering: { select: { catalogItem: { select: { name: true } } } },
            },
          },
        },
      },
    },
  })
  // The quote is keyed by the request id, so both reads run together.
  const [row, quote] = await Promise.all([
    contextRead,
    db.commerceQuote.findFirst({
      where: {
        tenantId: scope.tenantId,
        sourceType: "SERVICE_REQUEST",
        sourceId: input.requestId,
      },
      select: {
        versions: {
          where: { status: { not: "DRAFT" } },
          orderBy: { version: "desc" },
          take: 1,
          select: {
            status: true,
            totalMinor: true,
            fulfilmentType: true,
            acceptedOrderId: true,
          },
        },
      },
    }),
  ])
  if (!row) throw notFound()
  const request = row.serviceRequest
  const version = quote?.versions[0] ?? null
  const order = version?.acceptedOrderId
    ? await db.commercialOrder.findFirst({
        where: { id: version.acceptedOrderId, tenantId: request.tenantId },
        select: orderSelect,
      })
    : null
  return {
    kind: "service",
    requestId: request.id,
    contextId: row.id,
    tenantId: request.tenantId,
    storeId: request.storeId,
    reference: row.reference,
    businessName: request.tenant.name,
    customerName: request.customerName,
    customerPhoneE164: request.customerPhone
      ? (normalizeWhatsAppPhone(
          request.customerPhone,
          request.store.countryCode ?? "NG",
        )?.phoneE164 ?? null)
      : null,
    customerEmail: request.customerEmail,
    fulfilment:
      version?.fulfilmentType === "DELIVERY"
        ? "delivery"
        : version?.fulfilmentType === "PICKUP"
          ? "pickup"
          : null,
    requestStatus: request.status,
    revision: request.revision,
    quoteStatus: version?.status ?? null,
    quoteTotalMinor: version?.totalMinor ?? null,
    readyAt: row.readyAt,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    staffResponse: request.staffResponse,
    lines: request.lines.map((line) => ({
      name: line.offering.catalogItem.name,
      quantity: trimQuantity(line.requestedQuantity.toString()),
      unitLabel: null,
    })),
    order,
  }
}

function latestLink(order: OrderFacts | null) {
  return order?.manualPaymentLinks[0] ?? null
}

/** A booked service counts as ready once its job's work is ready for handoff. */
function jobReady(order: OrderFacts | null) {
  const lines = order?.serviceJobs[0]?.lines ?? []
  return (
    lines.length > 0 &&
    lines.every(
      (line) =>
        line.status === "READY_FOR_HANDOFF" ||
        line.status === "COMPLETED" ||
        line.status === "CANCELLED",
    )
  )
}

export function storefrontRecordLifecycle(
  record: StorefrontRequestRecord,
): StorefrontLifecycle {
  const link = latestLink(record.order)
  return storefrontLifecycle({
    requestStatus: record.requestStatus,
    quoteStatus: record.quoteStatus,
    order: record.order,
    link: link ? { closedAt: link.closedAt } : null,
    reportStatus: link?.reports[0]?.status ?? null,
    readyAt: record.readyAt ?? (jobReady(record.order) ? new Date() : null),
    cancelledAt: record.cancelledAt,
  })
}

/** First bank account customers can transfer to (same rule as link candidates). */
export async function storefrontPaymentBankAccount(
  db: DbClient,
  tenantId: string,
) {
  // One round trip: the NGN book is matched through the relation.
  return db.financeAccount.findFirst({
    where: {
      book: { tenantId, currencyCode: "NGN" },
      kind: "ASSET",
      purpose: "BANK",
      archivedAt: null,
      paymentsPausedAt: null,
      bankName: { not: null },
      bankAccountNumber: { not: null },
      bankAccountHolder: { not: null },
      OR: [
        { paymentMethods: { isEmpty: true } },
        { paymentMethods: { has: "BANK_TRANSFER" } },
      ],
    },
    orderBy: { code: "asc" },
    select: {
      id: true,
      bankName: true,
      bankAccountNumber: true,
      bankAccountHolder: true,
    },
  })
}

export type StorefrontPaymentLinkOutcome =
  | {
      status: "created" | "existing"
      link: { id: string; expiresAt: Date; amountMinor: number }
    }
  | {
      status: "blocked"
      reason:
        | "no_bank_details"
        | "nothing_due"
        | "not_ngn"
        | "order_closed"
        | "unavailable"
      message: string
    }

/**
 * Bank-transfer payment link for a storefront request's Order, reusing the
 * manual payment-link writer. Idempotent: an open, unexpired link is returned
 * as is; otherwise the next link identity for this Order is created.
 */
export async function ensureStorefrontPaymentLink(
  db: PrismaClient,
  scope: StorefrontStaffScope,
  input: {
    orderId: string
    now?: Date
    /**
     * `storefrontPaymentBankAccount` for this Tenant, started by a caller that
     * could read it earlier. The link writer re-checks the account in its own
     * transaction, as it always has.
     */
    account?: ReturnType<typeof storefrontPaymentBankAccount>
  },
): Promise<StorefrontPaymentLinkOutcome> {
  const now = input.now ?? new Date()
  const [order, account] = await Promise.all([
    db.commercialOrder.findFirst({
      where: {
        id: input.orderId,
        tenantId: scope.tenantId,
        storeId: { in: [...scope.storeIds] },
      },
      select: orderSelect,
    }),
    input.account ?? storefrontPaymentBankAccount(db, scope.tenantId),
  ])
  if (!order) throw new StorefrontOrderError("NOT_FOUND", "Order not found.")
  if (["DRAFT", "CANCELLED", "REFUNDED", "COMPLETED"].includes(order.status))
    return {
      status: "blocked",
      reason: "order_closed",
      message: "This order is closed, so it can't take a payment link.",
    }
  if (order.currencyCode !== "NGN")
    return {
      status: "blocked",
      reason: "not_ngn",
      message: "Bank-transfer links support naira orders only.",
    }
  if (
    order.paymentStatus === "PAID" ||
    order.totalMinor - order.amountPaidMinor <= 0
  )
    return {
      status: "blocked",
      reason: "nothing_due",
      message: "Nothing is left to pay on this order.",
    }
  const open = order.manualPaymentLinks[0]
  if (open && !open.closedAt && open.expiresAt > now)
    return {
      status: "existing",
      link: {
        id: open.id,
        expiresAt: open.expiresAt,
        amountMinor: open.amountMinor,
      },
    }
  if (!account)
    return {
      status: "blocked",
      reason: "no_bank_details",
      message: "Add bank details to send a payment link.",
    }
  try {
    const result = await createBusinessPaymentLink(db, {
      tenantId: scope.tenantId,
      actorUserId: scope.actorUserId,
      orderId: order.id,
      storeId: order.storeId,
      bankAccountId: account.id,
      clientLinkId: `storefront:${order.id}:${order._count.manualPaymentLinks + 1}`,
      allowPartial: false,
      now,
      expiresAt: new Date(now.getTime() + LINK_LIFETIME_MS),
    })
    return {
      status: result.replay ? "existing" : "created",
      link: {
        id: result.link.id,
        expiresAt: result.link.expiresAt,
        amountMinor: result.link.amountMinor,
      },
    }
  } catch (error) {
    if (error instanceof ManualPaymentError)
      return {
        status: "blocked",
        reason: "unavailable",
        message: error.message,
      }
    throw error
  }
}

/** Customer receipt path; the token is a deterministic capability, never stored. */
export function storefrontReceiptPath(
  kind: StorefrontRequestKind,
  requestId: string,
  receiptSecret: string,
) {
  return `/receipt/${storefrontReceiptToken(kind, requestId, receiptSecret)}`
}

/** Verified host currently serving the Store's published site, if any. */
export async function storefrontRequestHost(
  db: DbClient,
  input: { tenantId: string; storeId: string; allowQaPreview?: boolean },
) {
  const tenant = await db.tenant.findFirst({
    where: { id: input.tenantId },
    select: { slug: true },
  })
  if (!tenant) return null
  return resolveStoreSiteHost(
    db,
    { tenantId: input.tenantId, storeId: input.storeId },
    tenant.slug,
    undefined,
    input.allowQaPreview ?? false,
  )
}

export type StorefrontEmailSendRow = {
  id: string
  emailKind: string
  status: string
  at: string
  byUserId: string
  error: string | null
}

export async function listStorefrontCustomerEmailSends(
  db: DbClient,
  record: StorefrontRequestRecord,
) {
  const rows = await db.storefrontCustomerEmailSend.findMany({
    where: {
      tenantId: record.tenantId,
      ...(record.kind === "order"
        ? { orderRequestId: record.requestId }
        : { serviceContextId: record.contextId ?? "" }),
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      emailKind: true,
      status: true,
      createdAt: true,
      sentByUserId: true,
      error: true,
    },
  })
  return rows.map(
    (row): StorefrontEmailSendRow => ({
      id: row.id,
      emailKind: row.emailKind,
      status: row.status,
      at: row.createdAt.toISOString(),
      byUserId: row.sentByUserId,
      error: row.error,
    }),
  )
}

/**
 * Everything a business surface needs to act on a request at its current
 * status. `receiptUrl` is built by the caller from `storefrontRequestHost` and
 * `storefrontReceiptPath` so this stays free of deployment configuration.
 */
export async function storefrontRequestLifecycleView(
  db: DbClient,
  record: StorefrontRequestRecord,
  input: {
    receiptUrl: string | null
    bankDetailsAvailable: boolean
    /** Already read by the caller (in parallel); read here otherwise. */
    emails?: StorefrontEmailSendRow[]
  },
) {
  const lifecycle = storefrontRecordLifecycle(record)
  const order = record.order
  const link = latestLink(order)
  const report = link?.reports[0] ?? null
  const claimRejected = report?.status === "NOT_RECEIVED"
  const balanceMinor = order
    ? Math.max(0, order.totalMinor - order.amountPaidMinor)
    : 0
  const reason =
    lifecycle === "cancelled"
      ? record.cancelReason
      : lifecycle === "declined" || lifecycle === "needs_information"
        ? record.staffResponse
        : null
  const copyText = storefrontLifecycleDraftText({
    status: lifecycle,
    kind: record.kind,
    businessName: record.businessName,
    customerName: record.customerName,
    reference: record.reference,
    fulfilment: record.fulfilment,
    reason,
    lines: record.lines,
    order: order
      ? {
          orderNumber: order.orderNumber,
          totalMinor: order.totalMinor,
          balanceMinor,
          deliveryFeeMinor:
            record.kind === "order" ? order.serviceChargeMinor : null,
          currencyCode: order.currencyCode,
        }
      : null,
    quote:
      record.quoteTotalMinor !== null
        ? { totalMinor: record.quoteTotalMinor, currencyCode: "NGN" }
        : null,
    receiptUrl: input.receiptUrl,
    claimRejected,
    paymentExpired: Boolean(
      link && !link.closedAt && link.expiresAt.getTime() <= Date.now(),
    ),
  })
  const linkOpen = Boolean(link && !link.closedAt)
  return {
    kind: record.kind,
    requestId: record.requestId,
    reference: record.reference,
    lifecycle,
    readyAt: record.readyAt?.toISOString() ?? null,
    cancelledAt: record.cancelledAt?.toISOString() ?? null,
    cancelReason: record.cancelReason,
    receiptUrl: input.receiptUrl,
    share: {
      receiptUrl: input.receiptUrl,
      whatsappUrl: storefrontWhatsAppUrl(record.customerPhoneE164, copyText),
      copyText,
    },
    order: order
      ? {
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          paymentStatus: order.paymentStatus,
          totalMinor: order.totalMinor,
          paidMinor: order.amountPaidMinor,
          balanceMinor,
          currencyCode: order.currencyCode,
        }
      : null,
    payment:
      link && linkOpen
        ? {
            linkId: link.id,
            expiresAt: link.expiresAt.toISOString(),
            expired: link.expiresAt.getTime() <= Date.now(),
            amountMinor: link.amountMinor,
            bankName: link.bankName,
            accountName: link.bankAccountHolder,
            accountNumber: link.bankAccountNumber,
            reportId: report?.id ?? null,
            reportStatus: report?.status ?? null,
            claimedAmountMinor: report?.claimedAmountMinor ?? null,
            receiptAvailable: Boolean(report?.receiptUploadedAt),
          }
        : null,
    claimRejected,
    /** Complete this one from its service job (work record and sign-off). */
    serviceJobId: order?.serviceJobs[0]?.id ?? null,
    bankDetailsMissing:
      Boolean(order) &&
      !linkOpen &&
      !input.bankDetailsAvailable &&
      !["paid", "ready", "completed", "cancelled"].includes(lifecycle),
    canEmail: Boolean(record.customerEmail),
    customerEmail: record.customerEmail,
    suggestedEmailKind: storefrontLifecycleEmailKind({
      status: lifecycle,
      fulfilment: record.fulfilment,
      claimRejected,
    }),
    emails:
      input.emails ?? (await listStorefrontCustomerEmailSends(db, record)),
  }
}
export type StorefrontRequestLifecycleView = Awaited<
  ReturnType<typeof storefrontRequestLifecycleView>
>

function catalogToStorefront(error: unknown): never {
  if (error instanceof CatalogError)
    throw new StorefrontOrderError("INVALID_STATE", error.message)
  throw error
}

async function bumpRecord(
  db: PrismaClient,
  record: StorefrontRequestRecord,
  data: {
    readyAt?: Date
    readyByUserId?: string
    cancelledAt?: Date
    cancelReason?: string
  },
) {
  if (record.kind === "order")
    await db.storefrontOrderRequest.update({
      where: { id: record.requestId },
      data: { ...data, revision: { increment: 1 } },
    })
  else if (record.contextId)
    await db.storefrontServiceRequestContext.update({
      where: { id: record.contextId },
      data,
    })
}

/** The business has the order ready (pickup) or on its way (delivery). */
export async function markStorefrontRequestReady(
  db: PrismaClient,
  scope: StorefrontStaffScope,
  input: { kind: StorefrontRequestKind; requestId: string },
) {
  const record = await loadStorefrontRequestRecord(db, scope, input)
  const before = storefrontRecordLifecycle(record)
  if (record.readyAt) return { lifecycle: before, replayed: true }
  if (
    !record.order ||
    ["cancelled", "completed", "declined", "withdrawn"].includes(before)
  )
    throw new StorefrontOrderError(
      "INVALID_STATE",
      record.order
        ? "This order is closed."
        : "Approve the request before marking it ready.",
    )
  await bumpRecord(db, record, {
    readyAt: new Date(),
    readyByUserId: scope.actorUserId,
  })
  return {
    lifecycle: storefrontRecordLifecycle({ ...record, readyAt: new Date() }),
    replayed: false,
  }
}

/**
 * Completion commits stock through the canonical fulfillment writers: reserved
 * product lines and catalog-free lines in one batch, then charge-only service
 * lines. Lines stocked on demand (no reservation) have no stock to commit.
 */
export async function completeStorefrontRequest(
  db: PrismaClient,
  scope: StorefrontStaffScope,
  input: { kind: StorefrontRequestKind; requestId: string },
) {
  const lineSelect = {
    id: true,
    orderId: true,
    kind: true,
    stockReservation: { select: { status: true } },
    productFulfillments: { select: { id: true }, take: 1 },
    serviceFulfillment: { select: { id: true } },
    snapshot: { select: { customLineRole: true } },
  } as const
  // An order request's lines are reachable through the request itself, so they
  // load beside the record; they are used only for the record's own Order.
  const earlyLines =
    input.kind === "order"
      ? db.commercialOrderLine.findMany({
          where: {
            order: {
              tenantId: scope.tenantId,
              storefrontOrderRequest: { id: input.requestId },
            },
          },
          select: lineSelect,
        })
      : null
  earlyLines?.catch(() => undefined)
  const record = await loadStorefrontRequestRecord(db, scope, input)
  const before = storefrontRecordLifecycle(record)
  if (before === "completed") return { lifecycle: before, replayed: true }
  const order = record.order
  if (!order || before === "cancelled")
    throw new StorefrontOrderError(
      "INVALID_STATE",
      order
        ? "This order was cancelled."
        : "Approve the request before completing it.",
    )
  const early = earlyLines ? await earlyLines : null
  const lines =
    early?.every((line) => line.orderId === order.id) && early.length
      ? early
      : await db.commercialOrderLine.findMany({
          where: { orderId: order.id },
          select: lineSelect,
        })
  const batchable = lines.some(
    (line) =>
      (line.kind === "PRODUCT_UNIT" &&
        !line.productFulfillments.length &&
        line.stockReservation?.status === "ACTIVE") ||
      (line.kind === "SERVICE" &&
        !line.serviceFulfillment &&
        line.snapshot?.customLineRole),
  )
  let fulfilledStatus: string | null = null
  if (batchable)
    fulfilledStatus = (
      await fulfillCommercialOrderProducts(db, {
        actorUserId: scope.actorUserId,
        clientOperationId: `storefront-complete:${order.id}`,
        orderId: order.id,
        reason: `Storefront ${record.reference} completed`,
        schemaVersion: 1,
        tenantId: scope.tenantId,
        storeId: order.storeId,
      }).catch(catalogToStorefront)
    ).status
  const serviceLines = lines.filter(
    (line) =>
      line.kind === "SERVICE" &&
      !line.serviceFulfillment &&
      !line.snapshot?.customLineRole,
  )
  // The batch already completed the Order: no follow-up read is needed.
  if (fulfilledStatus === "COMPLETED" && !serviceLines.length)
    return { lifecycle: "completed" as const, replayed: false }
  if (serviceLines.length && order.serviceJobs.length)
    throw new StorefrontOrderError(
      "INVALID_STATE",
      "Finish this booking on its service job. The job records the work and completes the order.",
    )
  for (const line of lines) {
    if (
      line.kind !== "SERVICE" ||
      line.serviceFulfillment ||
      line.snapshot?.customLineRole
    )
      continue
    await fulfillCommercialOrderChargeOnlyServiceLine(db, {
      actorUserId: scope.actorUserId,
      clientOperationId: `storefront-complete:${line.id}`,
      orderLineId: line.id,
      reason: `Storefront ${record.reference} completed`,
      schemaVersion: 1,
      tenantId: scope.tenantId,
      storeId: order.storeId,
    }).catch(catalogToStorefront)
  }
  const after = await db.commercialOrder.findUniqueOrThrow({
    where: { id: order.id },
    select: {
      status: true,
      lines: {
        select: {
          kind: true,
          stockReservation: { select: { id: true } },
          productFulfillments: { select: { id: true }, take: 1 },
          serviceFulfillment: { select: { id: true } },
        },
      },
    },
  })
  if (after.status !== "COMPLETED") {
    // Only lines stocked on demand (never reserved) may be left unfulfilled.
    const settled = after.lines.every((line) =>
      line.kind === "PRODUCT_UNIT"
        ? line.productFulfillments.length > 0 || !line.stockReservation
        : Boolean(line.serviceFulfillment),
    )
    if (!settled)
      throw new StorefrontOrderError(
        "INVALID_STATE",
        "Some lines still need fulfilling. Open the order to finish them.",
      )
    await db.commercialOrder.updateMany({
      where: {
        id: order.id,
        tenantId: scope.tenantId,
        status: { in: ["CONFIRMED", "FULFILLING"] },
      },
      data: { status: "COMPLETED", completedAt: new Date() },
    })
  }
  return { lifecycle: "completed" as const, replayed: false }
}

/**
 * Decline (before approval) or cancel (after approval) with a reason the
 * customer sees. Cancelling releases the stock reservation through the
 * canonical cancellation writer and closes the open payment link.
 */
export async function cancelStorefrontRequest(
  db: PrismaClient,
  scope: StorefrontStaffScope,
  input: {
    kind: StorefrontRequestKind
    requestId: string
    reason: string
    clientMessageId: string
  },
) {
  const reason = input.reason.trim()
  if (reason.length < 3 || reason.length > 500)
    throw new StorefrontOrderError(
      "INVALID",
      "Tell the customer why (3–500 characters).",
    )
  const record = await loadStorefrontRequestRecord(db, scope, input)
  const before = storefrontRecordLifecycle(record)
  if (before === "cancelled" || before === "declined")
    return { lifecycle: before, replayed: true }
  if (before === "completed" || before === "withdrawn")
    throw new StorefrontOrderError(
      "INVALID_STATE",
      "This request is already closed.",
    )
  const order = record.order
  if (!order) {
    if (record.kind === "order")
      await updateStorefrontOrderRequestDisposition(db, scope, {
        requestId: record.requestId,
        expectedRevision: record.revision,
        action: "decline",
        message: reason,
        clientMessageId: input.clientMessageId,
      })
    else {
      await updateServiceRequestDisposition(db, {
        tenantId: scope.tenantId,
        storeId: record.storeId,
        requestId: record.requestId,
        status: "declined",
        response: reason,
        expectedRevision: record.revision,
      }).catch(catalogToStorefront)
      if (record.contextId)
        await db.storefrontRequestMessage.createMany({
          data: [
            {
              tenantId: scope.tenantId,
              kind: "SERVICE",
              serviceContextId: record.contextId,
              author: "STAFF",
              authorUserId: scope.actorUserId,
              body: reason,
              clientMessageId: input.clientMessageId,
            },
          ],
          skipDuplicates: true,
        })
    }
    return { lifecycle: "declined" as const, replayed: false }
  }
  if (order.status !== "CANCELLED" && order.status !== "REFUNDED") {
    const target = {
      tenantId: scope.tenantId,
      storeId: order.storeId,
      orderId: order.id,
    }
    const preview = await previewCommercialOrderCancellation(db, target).catch(
      catalogToStorefront,
    )
    if (!preview.eligible)
      throw new StorefrontOrderError(
        "INVALID_STATE",
        preview.blockers[0]?.reason ??
          "This order can't be cancelled here. Open the order to review it.",
      )
    await cancelCommercialOrder(db, {
      ...target,
      actorUserId: scope.actorUserId,
      clientOperationId: `storefront-cancel:${order.id}`,
      expectedReviewDigest: preview.reviewDigest,
      reason,
    }).catch(catalogToStorefront)
  }
  // Independent single-statement writes after the cancellation committed.
  const now = new Date()
  await Promise.all([
    db.$executeRaw`UPDATE "ManualPaymentLink" SET "closedAt" = ${now}
      WHERE "tenantId" = ${scope.tenantId} AND "orderId" = ${order.id}
        AND "closedAt" IS NULL`,
    bumpRecord(db, record, { cancelledAt: now, cancelReason: reason }),
  ])
  return { lifecycle: "cancelled" as const, replayed: false }
}

export async function recordStorefrontCustomerEmailSend(
  db: DbClient,
  scope: StorefrontStaffScope,
  record: StorefrontRequestRecord,
  input: {
    emailKind: StorefrontCustomerEmailKind
    recipient: string
    status: string
    provider?: string | null
    providerMessageId?: string | null
    error?: string | null
  },
) {
  const row = await db.storefrontCustomerEmailSend.create({
    data: {
      tenantId: scope.tenantId,
      kind: record.kind === "order" ? "ORDER" : "SERVICE",
      orderRequestId: record.kind === "order" ? record.requestId : null,
      serviceContextId: record.kind === "service" ? record.contextId : null,
      emailKind: input.emailKind,
      recipient: input.recipient,
      status: input.status,
      provider: input.provider ?? null,
      providerMessageId: input.providerMessageId ?? null,
      error: input.error?.slice(0, 500) ?? null,
      sentByUserId: scope.actorUserId,
    },
    select: {
      id: true,
      emailKind: true,
      status: true,
      createdAt: true,
      sentByUserId: true,
      error: true,
    },
  })
  return {
    id: row.id,
    emailKind: row.emailKind,
    status: row.status,
    at: row.createdAt.toISOString(),
    byUserId: row.sentByUserId,
    error: row.error,
  } satisfies StorefrontEmailSendRow
}

/** Attempts so far for one email kind (retries get a fresh idempotency key). */
export function countStorefrontCustomerEmailSends(
  db: DbClient,
  record: StorefrontRequestRecord,
  emailKind: string,
) {
  return db.storefrontCustomerEmailSend.count({
    where: {
      tenantId: record.tenantId,
      emailKind,
      ...(record.kind === "order"
        ? { orderRequestId: record.requestId }
        : { serviceContextId: record.contextId ?? "" }),
    },
  })
}

/** Unhandled requests get one business reminder after a day... */
export const STOREFRONT_REQUEST_REMINDER_AFTER_MS = 24 * 3600_000
/** ...and close as declined (with a customer-facing reason) after a week. */
export const STOREFRONT_REQUEST_EXPIRY_AFTER_MS = 7 * 24 * 3600_000
const SWEEP_BATCH = 100

export const storefrontExpiryReasons = {
  business:
    "This request expired because the business didn't reply in time. You can send a new request.",
  customer:
    "This request expired because we didn't hear back. You can send a new request.",
} as const

/**
 * Hourly safety net (a sweep step in the existing cadence, so it costs no
 * extra Trigger.dev run): remind the business once about requests still
 * waiting after a day, through the existing merchant-alert/in-app path, and
 * expire requests nobody handled within a week.
 */
export async function sweepStorefrontRequestReminders(
  db: PrismaClient,
  now = new Date(),
  /** Tests only: limit the sweep to these businesses. */
  scope: { tenantIds?: string[] } = {},
) {
  const tenantFilter = scope.tenantIds
    ? { tenantId: { in: scope.tenantIds } }
    : {}
  const remindBefore = new Date(
    now.getTime() - STOREFRONT_REQUEST_REMINDER_AFTER_MS,
  )
  const expireBefore = new Date(
    now.getTime() - STOREFRONT_REQUEST_EXPIRY_AFTER_MS,
  )
  let reminded = 0
  let expired = 0

  const staleOrders = await db.storefrontOrderRequest.findMany({
    where: {
      ...tenantFilter,
      status: { in: ["SUBMITTED", "NEEDS_INFORMATION"] },
      createdAt: { lt: expireBefore },
    },
    take: SWEEP_BATCH,
    select: { id: true, status: true },
  })
  for (const row of staleOrders) {
    const changed = await db.storefrontOrderRequest.updateMany({
      where: { id: row.id, status: row.status },
      data: {
        status: "DECLINED",
        staffResponse:
          row.status === "NEEDS_INFORMATION"
            ? storefrontExpiryReasons.customer
            : storefrontExpiryReasons.business,
        decidedAt: now,
        revision: { increment: 1 },
      },
    })
    expired += changed.count
  }

  const dueOrders = await db.storefrontOrderRequest.findMany({
    where: {
      ...tenantFilter,
      status: "SUBMITTED",
      reminderSentAt: null,
      createdAt: { lt: remindBefore, gte: expireBefore },
    },
    take: SWEEP_BATCH,
    select: { id: true, tenantId: true, storeId: true },
  })
  for (const row of dueOrders) {
    await db.storefrontMerchantAlert.createMany({
      data: [
        {
          tenantId: row.tenantId,
          storeId: row.storeId,
          kind: "ORDER",
          orderRequestId: row.id,
          dedupeKey: `order-request:${row.id}:reminder`,
        },
      ],
      skipDuplicates: true,
    })
    await db.storefrontOrderRequest.updateMany({
      where: { id: row.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    })
    reminded++
  }

  const staleServices = await db.storefrontServiceRequestContext.findMany({
    where: {
      ...tenantFilter,
      createdAt: { lt: expireBefore },
      serviceRequest: { status: { in: ["SUBMITTED", "NEEDS_INFORMATION"] } },
    },
    take: SWEEP_BATCH,
    select: {
      serviceRequest: { select: { id: true, status: true } },
    },
  })
  for (const row of staleServices) {
    const request = row.serviceRequest
    const changed = await db.serviceRequest.updateMany({
      where: { id: request.id, status: request.status },
      data: {
        status: "DECLINED",
        staffResponse:
          request.status === "NEEDS_INFORMATION"
            ? storefrontExpiryReasons.customer
            : storefrontExpiryReasons.business,
        revision: { increment: 1 },
      },
    })
    expired += changed.count
  }

  const dueServices = await db.storefrontServiceRequestContext.findMany({
    where: {
      ...tenantFilter,
      reminderSentAt: null,
      createdAt: { lt: remindBefore, gte: expireBefore },
      serviceRequest: { status: "SUBMITTED" },
    },
    take: SWEEP_BATCH,
    select: {
      id: true,
      tenantId: true,
      serviceRequest: { select: { id: true, storeId: true } },
    },
  })
  for (const row of dueServices) {
    await db.storefrontMerchantAlert.createMany({
      data: [
        {
          tenantId: row.tenantId,
          storeId: row.serviceRequest.storeId,
          kind: "SERVICE",
          serviceContextId: row.id,
          dedupeKey: `service-request:${row.serviceRequest.id}:reminder`,
        },
      ],
      skipDuplicates: true,
    })
    await db.storefrontServiceRequestContext.updateMany({
      where: { id: row.id, reminderSentAt: null },
      data: { reminderSentAt: now },
    })
    reminded++
  }
  return { reminded, expired }
}

/**
 * A customer accepted a storefront service quote on their own: give the new
 * Order its bank-transfer link straight away, recorded as created by the staff
 * member who issued the quote. Non-storefront quotes are left alone.
 */
export async function ensureStorefrontQuoteAcceptanceLink(
  db: PrismaClient,
  input: { orderId: string },
) {
  const version = await db.commerceQuoteVersion.findFirst({
    where: { acceptedOrderId: input.orderId },
    select: {
      createdByUserId: true,
      acceptedOrder: { select: { tenantId: true, storeId: true } },
      quote: { select: { sourceType: true, sourceId: true } },
    },
  })
  const order = version?.acceptedOrder
  if (!version || !order || version.quote.sourceType !== "SERVICE_REQUEST")
    return null
  const storefront = await db.storefrontServiceRequestContext.findFirst({
    where: {
      tenantId: order.tenantId,
      serviceRequestId: version.quote.sourceId,
    },
    select: { id: true },
  })
  if (!storefront) return null
  return ensureStorefrontPaymentLink(
    db,
    {
      tenantId: order.tenantId,
      storeIds: [order.storeId],
      actorUserId: version.createdByUserId,
    },
    { orderId: input.orderId },
  )
}
