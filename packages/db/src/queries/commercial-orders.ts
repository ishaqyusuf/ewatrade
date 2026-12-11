import { createHash } from "node:crypto"
import { tracePhase } from "../performance-tracing"
import { assertCommercialProductBatchReview } from "./commercial-product-batch-review"
import { getCommercialProductLineReview } from "./commercial-product-line-review"
import { assertCommercialProductReturnReview } from "./commercial-product-return-review-guard"
import {
  productReturnQuantityImpact,
  productReturnStockImpact,
} from "./product-return-impact"

import {
  addExactDecimals,
  compareExactDecimals,
  multiplyExactDecimals,
  parseExactDecimal,
  subtractExactDecimals,
} from "@ewatrade/utils/exact-decimal"

import { Prisma, type PrismaClient } from "../../generated/prisma/client"
import {
  CatalogAvailabilityAttestationType,
  CatalogRecordStatus,
  type InventoryUnitStockBehavior,
  OfferingPricingPolicy,
  OrderStatus,
  type PaymentStatus,
  ProductReturnDisposition,
  SellableOfferingKind,
  ServiceJobLineStatus,
  ServicePriority,
  ServiceWorkEventType,
  ServiceWorkPolicy,
  StockBalanceKind,
  StockOperationType,
  StockReservationStatus,
  WorkAuthorizationPolicy,
  WorkAuthorizationStatus,
} from "../../generated/prisma/enums"
import { businessAlertPushScope } from "./business-alerts"
import { CatalogError } from "./catalog"
import {
  type CommercialOrderCustomLineInput,
  catalogFreeLineKindForRole,
  catalogFreeOfferingWhere,
  catalogFreeSnapshotNames,
  catalogFreeSystemRole,
  isCustomOrderLineInput,
  normalizeCatalogFreeLine,
  provisionCatalogFreeOfferingInTransaction,
} from "./catalog-free-lines"
import {
  commitCatalogStockReservationInTransaction,
  reserveCatalogOfferingStockInTransaction,
} from "./catalog-inventory"
import { resolveCommercialLinePrice } from "./commercial-line-pricing"
import {
  isCommercialOrderFulfillmentAllowed,
  readCommercialOrderLinesComplete,
} from "./commercial-order-completion"
import {
  type CommercialOrderListFilter,
  commercialOrderListWhere,
  commercialOrderOwingWhere,
} from "./commercial-order-list-where"
import { allocateCommercialOrderNumber } from "./commercial-order-number"
import { commercialOrderOfferingResolver } from "./commercial-order-offering-resolution"
import {
  type CommercialPaymentMethodValue,
  effectiveCommercialAmountPaid,
  recordCommercialOrderPaymentInTransaction,
} from "./commercial-payments"
import { fulfillCatalogFreeLinesInTransaction } from "./commercial-service-fulfillment"
import {
  assertHeldCommerceFinancialOrder,
  lockCommerceFinancialContext,
  lockCommerceFinancialOrder,
} from "./customer-ledger/commerce-locks"
import { ensureOrderCustomerInTransaction } from "./customers"
import { postProductReturnFinanceJournalInTransaction } from "./finance/posting"
import { recordProductFulfillmentValuationInTransaction } from "./finance/valuation-issues"
import { recordProductReturnValuationInTransaction } from "./finance/valuation-returns"
import { reportOrderLimitUsage } from "./lifecycle-limit-hooks"
import {
  type ListSortKey,
  buildScopedListCursorWhere,
  buildScopedListPageWhere,
} from "./list-sort"
import { assertOfflineOrderIdentityNotRetired } from "./offline-quick-sale-correction-record"
import {
  type RecoveryFulfillmentAuthorization,
  assertRecoveryCreation,
} from "./offline-recovery-fulfillment-authorization"
import {
  type OrderScope,
  customerHistoryWhere,
  openOrderWhere,
} from "./order-visibility"
import { runInOwnTransaction } from "./own-transaction"
import { assertPreorderOrderDispatchable } from "./preorders/dispatch-guard"
import { assertSaleProductUsage } from "./product-usage"
import { assertRetailOpsOrderAllowance } from "./retail-ops-subscriptions"
import {
  RETURNABLE_MOVEMENT_MAX_QUANTITY,
  recordReturnableMovement,
} from "./returnables"
import { loadTenantActors } from "./tenant-actors"

export type CommercialOrderCatalogLineInput = {
  enteredTotalMinor?: number
  note?: string
  approvedQuotePriceMinor?: number
  expectedBalanceRevision?: number
  expectedConfigurationVersionId?: string
  expectedFixedPriceMinor?: number
  offeringId: string
  progressiveAvailabilityAttestationId?: string
  quantity: string
  /**
   * Storefront item with no stock balance at all ("stocked on demand"): the
   * Order is confirmed without a stock reservation. Items with a balance must
   * never set this; they reserve as usual.
   */
  stockedOnDemand?: boolean
  trustedUnitPriceMinor?: number
}

export type CreateCommercialOrderInput = {
  actorUserId: string
  clientOrderId: string
  customerId?: string
  customerMode?: "contact_only" | "create"
  customerEmail?: string
  customerName?: string
  customerPhone?: string
  createTrackedServiceWork?: boolean
  deliveryDueAt?: Date | string
  discountMinor?: number
  fulfillNow?: boolean
  initialPayment?: {
    amountMinor: number
    moneyAccountId?: string
    clientPaymentId: string
    method: CommercialPaymentMethodValue
    note?: string
    reference?: string
  }
  lines: Array<CommercialOrderCatalogLineInput | CommercialOrderCustomLineInput>
  notes?: string
  /** Returnable items (crates, cylinders) going out with this order; needs a saved customer. */
  returnables?: Array<{ catalogItemId: string; quantity: number }>
  returnablesSource?: "staff" | "assistant"
  schemaVersion: number
  serviceChargeMinor?: number
  storeId: string
  taxMinor?: number
  tenantId: string
}

export const ORDER_RETURNABLES_MAX = 10

function assertOrderReturnables(input: CreateCommercialOrderInput) {
  const items = input.returnables ?? []
  if (!items.length) return
  if (!input.customerId && input.customerMode !== "create")
    throw new CatalogError(
      "INVALID_ORDER",
      "Choose a saved customer to send returnables with this order.",
    )
  if (
    items.length > ORDER_RETURNABLES_MAX ||
    new Set(items.map((item) => item.catalogItemId)).size !== items.length ||
    items.some(
      (item) =>
        !Number.isSafeInteger(item.quantity) ||
        item.quantity < 1 ||
        item.quantity > RETURNABLE_MOVEMENT_MAX_QUANTITY,
    )
  )
    throw new CatalogError(
      "INVALID_ORDER",
      "List each returnable once with a whole number of at least 1.",
    )
}

const orderGraph = {
  lines: {
    include: {
      productFulfillments: true,
      productReturns: true,
      serviceFulfillment: true,
      serviceAuthorization: true,
      snapshot: true,
      stockReservation: true,
    },
    orderBy: { createdAt: "asc" },
  },
  payments: { orderBy: { recordedAt: "asc" } },
} satisfies Prisma.CommercialOrderInclude

type OrderGraph = Prisma.CommercialOrderGetPayload<{
  include: typeof orderGraph
}>

function stableJson(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString())
  if (value === undefined || value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null"
  }
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`
  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(",")}}`
}

function payloadHash(value: unknown) {
  return createHash("sha256").update(stableJson(value)).digest("hex")
}

function assertSchemaVersion(schemaVersion: number) {
  if (schemaVersion !== 1) {
    throw new CatalogError(
      "INVALID_ORDER",
      "CLIENT_SCHEMA_UNSUPPORTED: Commercial Orders require schema version 1.",
    )
  }
}

function assertOrderCanBeFulfilled(deliveryDueAt: Date | null) {
  if (deliveryDueAt && deliveryDueAt.getTime() > Date.now()) {
    throw new CatalogError(
      "INVALID_ORDER",
      "This Order cannot be fulfilled before its scheduled delivery time.",
    )
  }
}

function normalizeDeliveryDueAt(value: Date | string | undefined, now: Date) {
  const parsed =
    value === undefined ? now : value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Delivery due date must be a valid date and time.",
    )
  }
  return parsed.getTime() < now.getTime() ? now : parsed
}

function assertMoney(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 100_000_000) {
    throw new CatalogError(
      "INVALID_ORDER",
      `${label} must be a non-negative minor-unit amount.`,
    )
  }
}

function serializeOrder(order: OrderGraph) {
  const amountPaidMinor = effectiveCommercialAmountPaid({
    amountPaidMinor: order.amountPaidMinor,
    paymentCount: order.payments.length,
    paymentStatus: order.paymentStatus,
    totalMinor: order.totalMinor,
  })
  return {
    amountPaidMinor,
    balanceDueMinor: Math.max(0, order.totalMinor - amountPaidMinor),
    clientOrderId: order.clientOrderId,
    /** Post-sale credits already taken off totalMinor. */
    creditMinor: order.creditMinor,
    createdAt: order.createdAt,
    createdByUserId: order.createdByUserId,
    currencyCode: order.currencyCode,
    customerEmail: order.customerEmail,
    customerName: order.customerName,
    customerId: order.customerId,
    customerPhone: order.customerPhone,
    discountMinor: order.discountMinor,
    deliveryDueAt: order.deliveryDueAt,
    id: order.id,
    lines: order.lines.map((line) => ({
      discountMinor: line.discountMinor,
      id: line.id,
      kind:
        line.kind === SellableOfferingKind.PRODUCT_UNIT
          ? ("product" as const)
          : ("service" as const),
      offeringId: line.offeringId,
      productFulfillments: line.productFulfillments.map((fulfillment) => ({
        ...(fulfillment.createdAt ? { createdAt: fulfillment.createdAt } : {}),
        id: fulfillment.id,
        quantity: fulfillment.quantity.toString(),
        stockOperationId: fulfillment.stockOperationId,
      })),
      productReturns: line.productReturns.map((productReturn) => ({
        ...(productReturn.createdAt
          ? { createdAt: productReturn.createdAt }
          : {}),
        disposition: productReturn.disposition,
        id: productReturn.id,
        quantity: productReturn.quantity.toString(),
        stockOperationId: productReturn.stockOperationId,
      })),
      quantity: line.quantity.toString(),
      serviceFulfillment: line.serviceFulfillment
        ? {
            id: line.serviceFulfillment.id,
            actorUserId: line.serviceFulfillment.actorUserId,
            performedAt: line.serviceFulfillment.performedAt,
            quantity: line.serviceFulfillment.quantity.toString(),
            reason: line.serviceFulfillment.reason,
          }
        : null,
      serviceAuthorization: line.serviceAuthorization
        ? {
            id: line.serviceAuthorization.id,
            actorUserId: line.serviceAuthorization.actorUserId,
            authorizedAt: line.serviceAuthorization.authorizedAt,
            quantity: line.serviceAuthorization.quantity.toString(),
            reason: line.serviceAuthorization.reason,
          }
        : null,
      reservation: line.stockReservation
        ? {
            balanceSourceId: line.stockReservation.balanceSourceId,
            id: line.stockReservation.id,
            status: line.stockReservation.status,
          }
        : null,
      snapshot: line.snapshot
        ? {
            balanceSourceId: line.snapshot.balanceSourceId,
            catalogItemName: line.snapshot.catalogItemName,
            configurationVersionId: line.snapshot.configurationVersionId,
            currencyCode: line.snapshot.currencyCode,
            inventoryUnitId: line.snapshot.inventoryUnitId,
            inventoryUnitName: line.snapshot.inventoryUnitName,
            transactionScale: line.snapshot.transactionScale,
            sku: line.snapshot.sku,
            barcode: line.snapshot.barcode,
            offeringKind:
              line.snapshot.offeringKind === SellableOfferingKind.PRODUCT_UNIT
                ? ("product" as const)
                : ("service" as const),
            offeringName: line.snapshot.offeringName,
            optionSelections: line.snapshot.optionSelections,
            pricingPolicy:
              line.snapshot.pricingPolicy === OfferingPricingPolicy.ORDER_TOTAL
                ? ("order_total" as const)
                : line.snapshot.pricingPolicy === OfferingPricingPolicy.FIXED
                  ? ("fixed" as const)
                  : ("quote_required" as const),
            stockBehavior: line.snapshot.stockBehavior,
            serviceWorkPolicy: line.snapshot.serviceWorkPolicy,
            serviceAuthorizationPolicy:
              line.snapshot.serviceAuthorizationPolicy,
            unitFactor: line.snapshot.unitFactor?.toString() ?? null,
            variantName: line.snapshot.variantName,
          }
        : null,
      taxMinor: line.taxMinor,
      note: line.snapshot?.note ?? null,
      customLine: serializeCustomLine(line.snapshot),
      totalMinor: line.totalMinor,
      unitPriceMinor: line.unitPriceMinor,
    })),
    notes: order.notes,
    orderNumber: order.orderNumber,
    paymentStatus: order.paymentStatus,
    payments: order.payments.map((payment) => ({
      amountMinor: payment.amountMinor,
      id: payment.id,
      method: payment.method,
      moneyAccountId: payment.moneyAccountId,
      note: payment.note,
      recordedAt: payment.recordedAt,
      recordedByUserId: payment.recordedByUserId,
      reference: payment.reference,
      type: payment.type,
    })),
    serviceChargeMinor: order.serviceChargeMinor,
    status: order.status,
    storeId: order.storeId,
    subtotalMinor: order.subtotalMinor,
    taxMinor: order.taxMinor,
    totalMinor: order.totalMinor,
  }
}

async function updateOrderStatusAfterProductFulfillment(
  tx: Prisma.TransactionClient,
  heldOrder: NonNullable<
    Awaited<ReturnType<typeof lockCommerceFinancialOrder>>
  >,
) {
  const { order } = heldOrder
  assertHeldCommerceFinancialOrder(tx, heldOrder, {
    tenantId: order.tenantId,
    orderId: order.id,
  })
  // These fields are unchanged by Product stock/cost and catalog-free
  // performance writes. Obligations must still be read AFTER those writes.
  const complete = await readCommercialOrderLinesComplete(tx, {
    orderId: order.id,
    storeId: order.storeId,
    tenantId: order.tenantId,
  })
  const status = complete ? OrderStatus.COMPLETED : OrderStatus.FULFILLING
  await tx.commercialOrder.update({
    data: {
      completedAt:
        status === OrderStatus.COMPLETED
          ? (order.completedAt ?? new Date())
          : undefined,
      status,
    },
    where: { id: order.id },
  })
  return status
}

async function applyCommercialOrderProductLineInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    actorUserId: string
    clientOperationId: string
    line: {
      id: string
      orderId: string
      quantity: Prisma.Decimal
      stockReservation: { id: string } | null
    }
    reason?: string
    schemaVersion: number
    tenantId: string
    storeId: string
    expectedReviewRevision?: string
    heldOrder: NonNullable<
      Awaited<ReturnType<typeof lockCommerceFinancialOrder>>
    >
    /**
     * The caller read this line with no Product fulfillment under the held
     * Order lock, which serializes every fulfillment of the line.
     */
    knownUnfulfilled?: boolean
  },
) {
  assertHeldCommerceFinancialOrder(tx, input.heldOrder, {
    tenantId: input.tenantId,
    orderId: input.line.orderId,
  })
  if (!input.line.stockReservation) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Reserved Product Order line not found.",
    )
  }
  const previousFulfillment = input.knownUnfulfilled
    ? null
    : await tx.productFulfillment.findUnique({
        where: {
          orderLineId_reservationId: {
            orderLineId: input.line.id,
            reservationId: input.line.stockReservation.id,
          },
        },
      })
  const operation = await commitCatalogStockReservationInTransaction(
    tx,
    {
      actorUserId: input.actorUserId,
      clientOperationId: input.clientOperationId,
      operationType: "sale_fulfillment",
      reason: input.reason,
      reservationId: input.line.stockReservation.id,
      schemaVersion: input.schemaVersion,
      source: "commercial_order",
      tenantId: input.tenantId,
    },
    {
      expectedStoreId: input.storeId,
      expectedCommercialOrderLineId: input.line.id,
      // The held Order lock already serializes this line's identity.
      serializedByCaller: input.knownUnfulfilled,
      beforeCommit:
        input.expectedReviewRevision === undefined
          ? undefined
          : async () => {
              const review = await getCommercialProductLineReview(tx, {
                tenantId: input.tenantId,
                storeId: input.storeId,
                orderLineId: input.line.id,
              })
              if (review.revision !== input.expectedReviewRevision)
                throw new CatalogError(
                  "REVISION_CONFLICT",
                  "Product stock or cost evidence changed. Review fulfilment again.",
                )
            },
    },
  )
  // The parent Order and reservation locks serialize this source identity.
  // A prior source is immutable; fresh work needs one insert, not another upsert read.
  const fulfillment =
    previousFulfillment ??
    (await tx.productFulfillment.create({
      data: {
        orderLineId: input.line.id,
        quantity: input.line.quantity,
        reservationId: input.line.stockReservation.id,
        stockOperationId: operation.id,
      },
    }))
  // Replayed legacy fulfillment is not a reviewed historical cost import.
  if (!previousFulfillment && input.heldOrder.context !== null) {
    await recordProductFulfillmentValuationInTransaction(
      tx,
      {
        tenantId: input.tenantId,
        fulfillmentId: fulfillment.id,
      },
      input.heldOrder,
    )
  }
  return fulfillment
}

async function applyCommercialOrderProductsInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    actorUserId: string
    clientOperationIdPrefix: string
    orderId: string
    reason?: string
    schemaVersion: number
    tenantId: string
  },
  existingLock?: NonNullable<
    Awaited<ReturnType<typeof lockCommerceFinancialOrder>>
  >,
  recoveryAuthorization?: RecoveryFulfillmentAuthorization,
  /** Product and catalog-free lines the caller read under existingLock. */
  knownLines?: Awaited<ReturnType<typeof readFulfillmentCandidateLines>>,
) {
  // Private composition only: reviewed batches and paid immediate creation
  // already hold these locks in this transaction.
  if (existingLock) assertHeldCommerceFinancialOrder(tx, existingLock, input)
  const lockedOrder =
    existingLock ?? (await lockCommerceFinancialOrder(tx, input))
  if (!lockedOrder) {
    throw new CatalogError("ORDER_NOT_FOUND", "Commercial Order not found.")
  }
  if (!isCommercialOrderFulfillmentAllowed(lockedOrder.order.status))
    throw new CatalogError(
      "INVALID_ORDER",
      "This Order cannot be fulfilled in its current state.",
    )
  const known = existingLock && knownLines ? knownLines : null
  const productLines = known
    ? known.filter((line) => line.kind === SellableOfferingKind.PRODUCT_UNIT)
    : await tx.commercialOrderLine.findMany({
        include: { productFulfillments: true, stockReservation: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        where: {
          kind: SellableOfferingKind.PRODUCT_UNIT,
          orderId: input.orderId,
        },
      })
  const unfulfilledProductLines = productLines.filter(
    (line) =>
      line.productFulfillments.length === 0 &&
      line.stockReservation?.status === StockReservationStatus.ACTIVE,
  )
  // Catalog-free lines are charge-only Services with nothing to pick, so
  // "fulfil" records their performance. They go first because performance
  // is refused once the Order is COMPLETED.
  // Its candidates are a subset of the known catalog-free SERVICE lines.
  const catalogFreeLineCount =
    known &&
    !known.some(
      (line) =>
        line.kind === SellableOfferingKind.SERVICE &&
        line.snapshot?.customLineRole != null,
    )
      ? 0
      : await fulfillCatalogFreeLinesInTransaction(
          tx,
          {
            actorUserId: input.actorUserId,
            clientOperationIdPrefix: input.clientOperationIdPrefix,
            orderId: input.orderId,
            reason: input.reason,
            schemaVersion: input.schemaVersion,
            tenantId: input.tenantId,
          },
          recoveryAuthorization,
        )

  for (const line of unfulfilledProductLines) {
    await applyCommercialOrderProductLineInTransaction(tx, {
      actorUserId: input.actorUserId,
      clientOperationId: `${input.clientOperationIdPrefix}:${line.id}`,
      line,
      reason: input.reason,
      schemaVersion: input.schemaVersion,
      tenantId: input.tenantId,
      storeId: lockedOrder.order.storeId,
      heldOrder: lockedOrder,
      knownUnfulfilled: Boolean(known),
    })
  }

  let status: OrderStatus | null = null
  if (unfulfilledProductLines.length + catalogFreeLineCount > 0) {
    status = await updateOrderStatusAfterProductFulfillment(tx, lockedOrder)
  }

  return {
    fulfilledLineCount: unfulfilledProductLines.length + catalogFreeLineCount,
    status,
  }
}

function serializeCustomLine(
  snapshot: { customLineRole: string | null; note: string | null } | null,
) {
  const kind = catalogFreeLineKindForRole(snapshot?.customLineRole)
  return kind ? { description: snapshot?.note ?? null, kind } : null
}

function serializeIdempotentOrder(order: OrderGraph, hash: string) {
  if (order.payloadHash !== hash) {
    throw new CatalogError(
      "IDEMPOTENCY_MISMATCH",
      "This Commercial Order identity was already used with different input.",
    )
  }

  return serializeOrder(order)
}

function findCommercialOrderByClientIdentity(
  db: Pick<Prisma.TransactionClient, "commercialOrder">,
  input: Pick<CreateCommercialOrderInput, "clientOrderId" | "tenantId">,
) {
  return db.commercialOrder.findUnique({
    include: orderGraph,
    where: {
      tenantId_clientOrderId: {
        clientOrderId: input.clientOrderId,
        tenantId: input.tenantId,
      },
    },
  })
}

type SerializedOrder = ReturnType<typeof serializeOrder>

async function attachOrderActors(
  db: PrismaClient,
  tenantId: string,
  orders: SerializedOrder[],
) {
  const actors = await loadTenantActors(db, {
    tenantId,
    userIds: orders.flatMap((order) => [
      order.createdByUserId,
      ...order.payments.map((payment) => payment.recordedByUserId),
    ]),
  })

  return orders.map((order) => ({
    ...order,
    createdBy: actors.get(order.createdByUserId) ?? null,
    payments: order.payments.map((payment) => ({
      ...payment,
      recordedBy: actors.get(payment.recordedByUserId) ?? null,
    })),
  }))
}

/** Pin a new Order's Book context before any Tenant-dependent write. */
async function lockNewOrderFinancialContext(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; currencyCode: string; customerId?: string },
) {
  const context = await lockCommerceFinancialContext(tx, input)
  if (context) return context
  // Book creation takes Tenant FOR UPDATE. If it committed while we waited,
  // restart with that Book first; never acquire a late Book below Tenant.
  await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id"=${input.tenantId} FOR UPDATE`
  const appeared = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "FinanceBook" WHERE "tenantId"=${input.tenantId}
    AND "currencyCode"=${input.currencyCode}
  `
  if (appeared.length)
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Finance setup changed. Review and retry this sale.",
    )
  return null
}

/** Internal composition returns the graph already read by canonical creation. */
export async function createCommercialOrderGraphInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateCommercialOrderInput,
  recoveryAuthorization?: RecoveryFulfillmentAuthorization,
) {
  if (recoveryAuthorization)
    assertRecoveryCreation(tx, recoveryAuthorization, input)
  assertSchemaVersion(input.schemaVersion)
  if (input.lines.length === 0) {
    throw new CatalogError(
      "INVALID_ORDER",
      "A Commercial Order requires at least one line.",
    )
  }
  assertOrderReturnables(input)
  const now = new Date()
  const deliveryDueAt = normalizeDeliveryDueAt(input.deliveryDueAt, now)
  if (input.fulfillNow && deliveryDueAt.getTime() > now.getTime()) {
    throw new CatalogError(
      "INVALID_ORDER",
      "A future delivery cannot be fulfilled before its scheduled time.",
    )
  }
  const hash = payloadHash(input)

  const previous = await findCommercialOrderByClientIdentity(tx, input)
  if (previous) {
    if (previous.payloadHash !== hash)
      throw new CatalogError(
        "IDEMPOTENCY_MISMATCH",
        "This Commercial Order identity was already used with different input.",
      )
    return previous
  }

  const store = await tx.store.findFirst({
    where: { id: input.storeId, tenantId: input.tenantId },
    select: { currencyCode: true, id: true },
  })
  if (!store) {
    throw new CatalogError(
      "STORE_NOT_FOUND",
      "Store not found for this business.",
    )
  }

  let customerId = input.customerId
  let customerBookAbsent = false
  if (input.customerMode === "create") {
    if (input.customerId || !input.customerName?.trim())
      throw new CatalogError(
        "INVALID_ORDER",
        "New customer creation needs a name and cannot also select a Customer ID.",
      )
    // Customer insertion takes a Tenant FK key-share and may wait on a contact
    // uniqueness conflict. Take the Book first, as replay/payment do, so neither
    // of those locks can precede a later wait on another writer's Book.
    const context = await lockNewOrderFinancialContext(tx, {
      tenantId: input.tenantId,
      currencyCode: store.currencyCode,
    })
    customerBookAbsent = context === null
    const customer = await ensureOrderCustomerInTransaction(tx, {
      email: input.customerEmail,
      name: input.customerName,
      phone: input.customerPhone,
      tenantId: input.tenantId,
    })
    if (!customer)
      throw new CatalogError(
        "INVALID_ORDER",
        "The new customer could not be captured.",
      )
    customerId = customer.id
  }
  // Existing Book is already held for intentional creation; now lock the
  // resolved Customer's ledger account too. Confirmed absence stays protected
  // by Tenant, so no Book/account can appear before this transaction ends.
  if (!customerBookAbsent)
    await lockNewOrderFinancialContext(tx, {
      tenantId: input.tenantId,
      currencyCode: store.currencyCode,
      customerId,
    })

  // Contact snapshots and directory name matching do not establish financial
  // ownership. Only explicit selection or intentional new-customer creation does.
  if (customerId !== undefined) {
    if (
      !customerId.trim() ||
      !(await tx.customer.findFirst({
        where: { id: customerId, tenantId: input.tenantId },
        select: { id: true },
      }))
    ) {
      throw new CatalogError(
        "INVALID_ORDER",
        "Selected Customer not found in this business.",
      )
    }
  }

  const resolvedLines: Array<{
    custom: ReturnType<typeof normalizeCatalogFreeLine> | null
    input: CommercialOrderCatalogLineInput
    offering: Awaited<ReturnType<typeof tx.sellableOffering.findFirst>> & {
      catalogItem: { id: string; name: string }
      productUnitOffering: null | {
        inventoryUnit: {
          configurationVersionId: string
          factor: Prisma.Decimal
          id: string
          name: string
          stockBehavior: InventoryUnitStockBehavior
          transactionScale: number
        }
        barcode: string | null
        sku: string | null
      }
      serviceOffering: null | {
        quantityScale: number
        workPolicy: ServiceWorkPolicy
        authorizationPolicy: WorkAuthorizationPolicy
      }
      storeAvailability: Array<{ isAvailable: boolean }>
      variant: {
        id: string
        name: string
        selections: Array<{
          group: { key: string; name: string }
          value: { key: string; label: string }
        }>
      }
    }
    quantity: string
    totalMinor: number
    unitPriceMinor: number | null
  }> = []

  await assertSaleProductUsage(tx, {
    tenantId: input.tenantId,
    offeringIds: input.lines.flatMap((line) =>
      isCustomOrderLineInput(line) ? [] : [line.offeringId],
    ),
  })
  const catalogFreeOfferings = new Map<
    string,
    (typeof resolvedLines)[number]["offering"]
  >()
  // Resolve each eligibility mode only when its first line is processed.
  // Custom line handling and every per-line validation retain their order.
  const resolveOffering = commercialOrderOfferingResolver(tx, {
    tenantId: input.tenantId,
    storeId: store.id,
    lines: input.lines.flatMap((line) =>
      isCustomOrderLineInput(line) ? [] : [line],
    ),
  })
  for (const lineInput of input.lines) {
    if (isCustomOrderLineInput(lineInput)) {
      const custom = normalizeCatalogFreeLine(lineInput)
      // Built-in items have no stock unit, options or availability gate,
      // so skip those relation reads (each is a round trip).
      let offering = catalogFreeOfferings.get(custom.kind)
      if (!offering) {
        const scope = {
          currencyCode: store.currencyCode,
          kind: custom.kind,
          storeId: store.id,
          tenantId: input.tenantId,
        }
        const include = {
          catalogItem: { select: { id: true, name: true } },
          serviceOffering: true,
          variant: true,
        } as const
        // Read the provisioned Offering directly; first use provisions it in
        // one statement and reads it back (three round trips in all).
        const found =
          (await tx.sellableOffering.findFirst({
            include,
            where: catalogFreeOfferingWhere(scope),
          })) ??
          (await tx.sellableOffering.findFirstOrThrow({
            include,
            where: {
              id: await provisionCatalogFreeOfferingInTransaction(tx, scope),
              tenantId: input.tenantId,
            },
          }))
        offering = {
          ...found,
          productUnitOffering: null,
          storeAvailability: [{ isAvailable: true }],
          variant: { ...found.variant, selections: [] },
        }
        catalogFreeOfferings.set(custom.kind, offering)
      }
      resolvedLines.push({
        custom,
        input: {
          note: custom.description ?? undefined,
          offeringId: offering.id,
          quantity: "1",
        },
        offering,
        quantity: "1",
        totalMinor: custom.amountMinor,
        unitPriceMinor: null,
      })
      continue
    }
    const progressiveManual = Boolean(
      lineInput.progressiveAvailabilityAttestationId,
    )
    const offering = await resolveOffering(lineInput)
    if (!offering) {
      throw new CatalogError(
        "OFFERING_UNAVAILABLE",
        "An Order line selected an unavailable Offering.",
      )
    }
    if (
      offering.kind === SellableOfferingKind.SERVICE &&
      !offering.serviceOffering
    ) {
      throw new CatalogError(
        "OFFERING_UNAVAILABLE",
        "Service Offering is missing its work policy.",
      )
    }

    if (progressiveManual) {
      const commitment = await tx.catalogAvailabilityAttestation.findFirst({
        where: {
          expiresAt: { gt: now },
          id: lineInput.progressiveAvailabilityAttestationId,
          offeringId: offering.id,
          quantity: { gte: parseExactDecimal(lineInput.quantity) },
          storeId: store.id,
          supersededAt: null,
          tenantId: input.tenantId,
          type: CatalogAvailabilityAttestationType.MANUAL_PROCURE_TO_ORDER,
        },
      })
      if (!commitment) {
        throw new CatalogError(
          "OFFERING_UNAVAILABLE",
          "The progressive availability commitment is stale or unavailable.",
        )
      }
    } else if (!offering.storeAvailability[0]?.isAvailable) {
      throw new CatalogError(
        "OFFERING_UNAVAILABLE",
        "An Order line selected an unavailable Offering.",
      )
    }

    let price: ReturnType<typeof resolveCommercialLinePrice>
    try {
      price = resolveCommercialLinePrice({
        ...lineInput,
        kind:
          offering.kind === SellableOfferingKind.PRODUCT_UNIT
            ? "product_unit"
            : "service",
        policy:
          offering.pricingPolicy === OfferingPricingPolicy.ORDER_TOTAL
            ? "order_total"
            : offering.pricingPolicy === OfferingPricingPolicy.FIXED
              ? "fixed"
              : "quote_required",
        fixedPriceMinor: offering.fixedPriceMinor,
      })
      if (
        lineInput.note !== undefined &&
        (typeof lineInput.note !== "string" ||
          lineInput.note.trim().length > 2_000)
      )
        throw new Error("Item note must contain at most 2,000 characters.")
    } catch (error) {
      throw new CatalogError(
        "INVALID_ORDER",
        error instanceof Error ? error.message : "Invalid item price.",
      )
    }

    const quantity = parseExactDecimal(lineInput.quantity, {
      allowZero: false,
      maxScale:
        offering.kind === SellableOfferingKind.SERVICE
          ? (offering.serviceOffering?.quantityScale ?? 0)
          : 6,
    })
    resolvedLines.push({
      custom: null,
      input: lineInput,
      offering,
      quantity,
      totalMinor: price.totalMinor,
      unitPriceMinor: price.unitPriceMinor,
    })
  }

  const subtotalMinor = resolvedLines.reduce(
    (total, line) => total + line.totalMinor,
    0,
  )
  if (
    input.fulfillNow &&
    !resolvedLines.some(
      (line) =>
        line.custom !== null ||
        line.offering.kind === SellableOfferingKind.PRODUCT_UNIT,
    )
  ) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Immediate fulfillment requires a Product or catalog-free line.",
    )
  }
  const discountMinor = input.discountMinor ?? 0
  const serviceChargeMinor = input.serviceChargeMinor ?? 0
  const taxMinor = input.taxMinor ?? 0
  assertMoney(subtotalMinor, "Subtotal")
  assertMoney(discountMinor, "Discount")
  assertMoney(serviceChargeMinor, "Service charge")
  assertMoney(taxMinor, "Tax")
  const totalMinor =
    subtotalMinor + serviceChargeMinor - discountMinor + taxMinor
  if (totalMinor < 0) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Order discount cannot exceed subtotal plus tax.",
    )
  }

  const orderNumber = await allocateCommercialOrderNumber(tx, input.tenantId)
  // Correction updates this same Tenant tuple before proving absence/retiring
  // an identity. Read after allocation, without taking a Command/key lock.
  await assertOfflineOrderIdentityNotRetired(tx, input)
  // The order-number update locks the tenant row, so the monthly cap counts
  // concurrent orders one at a time. Idempotent replays returned above.
  await assertRetailOpsOrderAllowance(tx, { now, tenantId: input.tenantId })
  const order = await tx.commercialOrder.create({
    data: {
      clientOrderId: input.clientOrderId,
      createdByUserId: input.actorUserId,
      currencyCode: store.currencyCode,
      customerId,
      customerEmail: input.customerEmail?.trim() || null,
      customerName: input.customerName?.trim() || null,
      customerPhone: input.customerPhone?.trim() || null,
      discountMinor,
      deliveryDueAt,
      notes: input.notes?.trim() || null,
      orderNumber,
      payloadHash: hash,
      schemaVersion: input.schemaVersion,
      serviceChargeMinor,
      status: OrderStatus.CONFIRMED,
      storeId: store.id,
      subtotalMinor,
      taxMinor,
      tenantId: input.tenantId,
      totalMinor,
    },
  })
  await reportOrderLimitUsage(tx, { now, tenantId: input.tenantId })

  const offeringIdsWithValidatedBalanceRevision = new Set<string>()

  for (const [index, resolved] of resolvedLines.entries()) {
    const line = await tx.commercialOrderLine.create({
      data: {
        kind: resolved.offering.kind,
        offeringId: resolved.offering.id,
        orderId: order.id,
        quantity: resolved.quantity,
        totalMinor: resolved.totalMinor,
        unitPriceMinor: resolved.unitPriceMinor,
      },
    })

    let reservation:
      | Awaited<ReturnType<typeof reserveCatalogOfferingStockInTransaction>>
      | undefined
    if (
      resolved.offering.kind === SellableOfferingKind.PRODUCT_UNIT &&
      !resolved.input.progressiveAvailabilityAttestationId &&
      !resolved.input.stockedOnDemand
    ) {
      if (
        !resolved.input.expectedConfigurationVersionId ||
        !resolved.offering.productUnitOffering
      ) {
        throw new CatalogError(
          "STALE_CONFIGURATION",
          "Product Order lines require the expected Current unit configuration.",
        )
      }
      reservation = await reserveCatalogOfferingStockInTransaction(tx, {
        clientReservationId: `${input.clientOrderId}:line:${index + 1}`,
        commercialOrderLineId: line.id,
        enteredQuantity: resolved.quantity,
        expectedBalanceRevision: offeringIdsWithValidatedBalanceRevision.has(
          resolved.offering.id,
        )
          ? undefined
          : resolved.input.expectedBalanceRevision,
        expectedConfigurationVersionId:
          resolved.input.expectedConfigurationVersionId,
        offeringId: resolved.offering.id,
        schemaVersion: input.schemaVersion,
        storeId: store.id,
        tenantId: input.tenantId,
      })
      offeringIdsWithValidatedBalanceRevision.add(resolved.offering.id)
    }

    const productUnit = resolved.offering.productUnitOffering?.inventoryUnit
    const customNames = resolved.custom
      ? catalogFreeSnapshotNames(
          resolved.custom.kind,
          resolved.custom.description,
        )
      : null
    await tx.offeringSnapshot.create({
      data: {
        customLineRole: resolved.custom
          ? catalogFreeSystemRole(resolved.custom.kind)
          : null,
        balanceSourceId: reservation?.balanceSourceId,
        catalogItemId: resolved.offering.catalogItem.id,
        catalogItemName:
          customNames?.catalogItemName ?? resolved.offering.catalogItem.name,
        configurationVersionId: reservation?.configurationVersionId,
        currencyCode: resolved.offering.currencyCode,
        inventoryUnitId: productUnit?.id,
        inventoryUnitName: productUnit?.name,
        transactionScale: productUnit?.transactionScale,
        sku: resolved.offering.productUnitOffering?.sku,
        barcode: resolved.offering.productUnitOffering?.barcode,
        offeringId: resolved.offering.id,
        offeringKind: resolved.offering.kind,
        offeringName: customNames?.offeringName ?? resolved.offering.name,
        optionSelections: resolved.offering.variant.selections.map(
          (selection) => ({
            groupKey: selection.group.key,
            groupName: selection.group.name,
            valueKey: selection.value.key,
            valueLabel: selection.value.label,
          }),
        ),
        orderLineId: line.id,
        pricingPolicy: resolved.offering.pricingPolicy,
        note: resolved.input.note?.trim() || null,
        quantity: resolved.quantity,
        stockBehavior: productUnit?.stockBehavior,
        serviceWorkPolicy: resolved.offering.serviceOffering?.workPolicy,
        serviceAuthorizationPolicy:
          resolved.offering.serviceOffering?.authorizationPolicy,
        totalMinor: resolved.totalMinor,
        unitFactor: productUnit?.factor,
        unitPriceMinor: resolved.unitPriceMinor,
        variantId: resolved.offering.variant.id,
        variantName: customNames?.variantName ?? resolved.offering.variant.name,
      },
    })
  }

  // Snapshots were written above from these resolved Offerings, and the Order
  // is new in this transaction: no TRACKED line means the read finds nothing.
  if (
    input.createTrackedServiceWork !== false &&
    resolvedLines.some(
      (resolved) =>
        resolved.offering.serviceOffering?.workPolicy ===
        ServiceWorkPolicy.TRACKED,
    )
  ) {
    const trackedLines = await tx.commercialOrderLine.findMany({
      include: {
        offering: { include: { serviceOffering: true } },
        snapshot: true,
      },
      where: {
        orderId: order.id,
        snapshot: { serviceWorkPolicy: ServiceWorkPolicy.TRACKED },
      },
    })
    if (trackedLines.length > 0) {
      const job = await tx.serviceJob.create({
        data: {
          clientJobId: `${input.clientOrderId}:job:1`,
          commercialOrderId: order.id,
          createdByUserId: input.actorUserId,
          priority: ServicePriority.NORMAL,
          storeId: input.storeId,
          tenantId: input.tenantId,
        },
      })
      for (const orderLine of trackedLines) {
        const policy = orderLine.snapshot?.serviceAuthorizationPolicy
        if (!policy) {
          throw new CatalogError(
            "INVALID_ORDER",
            "Tracked Service line is missing its Service Offering.",
          )
        }
        const authorizationStatus =
          policy === WorkAuthorizationPolicy.ON_ORDER_CONFIRMATION
            ? WorkAuthorizationStatus.AUTHORIZED
            : policy === WorkAuthorizationPolicy.AFTER_REQUIRED_PAYMENT
              ? WorkAuthorizationStatus.PENDING_PAYMENT
              : WorkAuthorizationStatus.PENDING_RELEASE
        const workLine = await tx.serviceJobLine.create({
          data: {
            allocatedQuantity: orderLine.quantity,
            allocationSnapshot: JSON.parse(
              JSON.stringify(orderLine.snapshot),
            ) as Prisma.InputJsonValue,
            authorizationPolicy: policy,
            authorizationSource:
              authorizationStatus === WorkAuthorizationStatus.AUTHORIZED
                ? "order_confirmation"
                : null,
            authorizationStatus,
            authorizedAt:
              authorizationStatus === WorkAuthorizationStatus.AUTHORIZED
                ? new Date()
                : null,
            commercialOrderLineId: orderLine.id,
            serviceJobId: job.id,
            status: ServiceJobLineStatus.QUEUED,
          },
        })
        await tx.serviceWorkEvent.create({
          data: {
            actorUserId: input.actorUserId,
            serviceJobId: job.id,
            serviceJobLineId: workLine.id,
            source: "commercial_order",
            tenantId: input.tenantId,
            type: ServiceWorkEventType.CREATED,
          },
        })
      }
    }
  }

  if (!customerId) {
    await ensureOrderCustomerInTransaction(
      tx,
      {
        email: input.customerEmail,
        name: input.customerName,
        phone: input.customerPhone,
        tenantId: input.tenantId,
      },
      { returnRow: false },
    )
  }

  // Payment only changes paid amounts/status, not fulfillment eligibility or
  // financial ownership. Both commands can reuse this authentic same-TX lock.
  const compositionLock =
    input.initialPayment && input.fulfillNow
      ? await lockCommerceFinancialOrder(tx, {
          tenantId: input.tenantId,
          orderId: order.id,
        })
      : undefined
  if (compositionLock === null)
    throw new CatalogError("ORDER_NOT_FOUND", "Commercial Order not found.")
  if (input.initialPayment) {
    await recordCommercialOrderPaymentInTransaction(
      tx,
      {
        actorUserId: input.actorUserId,
        ...input.initialPayment,
        orderId: order.id,
        tenantId: input.tenantId,
      },
      compositionLock,
    )
  }

  if (input.fulfillNow) {
    await applyCommercialOrderProductsInTransaction(
      tx,
      {
        actorUserId: input.actorUserId,
        clientOperationIdPrefix: `${input.clientOrderId}:fulfillment`,
        orderId: order.id,
        schemaVersion: input.schemaVersion,
        tenantId: input.tenantId,
      },
      compositionLock,
      recoveryAuthorization,
    )
  }

  if (input.returnables?.length) {
    if (!customerId)
      throw new CatalogError(
        "INVALID_ORDER",
        "Choose a saved customer to send returnables with this order.",
      )
    for (const [index, item] of input.returnables.entries())
      await recordReturnableMovement(tx, {
        actorUserId: input.actorUserId,
        catalogItemId: item.catalogItemId,
        clientMovementId: `order:${order.id}:returnable:${index + 1}`,
        customerId,
        kind: "ISSUED",
        orderId: order.id,
        quantity: item.quantity,
        scope: { tenantId: input.tenantId },
        source: input.returnablesSource ?? "staff",
        storeId: input.storeId,
        tenantId: input.tenantId,
      })
  }

  const created = await tx.commercialOrder.findUniqueOrThrow({
    include: orderGraph,
    where: { id: order.id },
  })
  return created
}

export async function createCommercialOrderInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateCommercialOrderInput,
  recoveryAuthorization?: RecoveryFulfillmentAuthorization,
) {
  return serializeOrder(
    await createCommercialOrderGraphInTransaction(
      tx,
      input,
      recoveryAuthorization,
    ),
  )
}

export async function createCommercialOrder(
  db: PrismaClient,
  input: CreateCommercialOrderInput,
) {
  const alerts = businessAlertPushScope(db)
  try {
    const order = await db.$transaction(
      (tx) => createCommercialOrderInTransaction(alerts.track(tx), input),
      { maxWait: 10_000, timeout: 30_000 },
    )
    // Stock alerts from this sale go out now that it has committed.
    await alerts.flush()
    return order
  } catch (error) {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    ) {
      throw error
    }

    const previous = await findCommercialOrderByClientIdentity(db, input)
    if (!previous) throw error

    return serializeIdempotentOrder(previous, payloadHash(input))
  }
}

export async function getCommercialOrder(
  db: PrismaClient,
  input: {
    orderId?: string
    orderNumber?: string
    storeId?: string
    tenantId: string
  },
) {
  if (!input.orderId && !input.orderNumber) return null
  const order = await db.commercialOrder.findFirst({
    include: orderGraph,
    where: {
      id: input.orderId,
      orderNumber: input.orderNumber,
      storeId: input.storeId,
      tenantId: input.tenantId,
    },
  })
  if (!order) return null
  const [result] = await attachOrderActors(db, input.tenantId, [
    serializeOrder(order),
  ])
  return result ?? null
}

export async function listCommercialOrders(
  db: PrismaClient,
  input: OrderScope & { limit?: number },
) {
  const orders = await db.commercialOrder.findMany({
    include: orderGraph,
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(input.limit ?? 50, 1), 100),
    where: {
      storeId: input.storeId,
      tenantId: input.tenantId,
      createdByUserId: input.createdByUserId,
    },
  })
  return attachOrderActors(db, input.tenantId, orders.map(serializeOrder))
}

function commercialOrderLookupIdentity(input: {
  customerId?: string
  phone?: string
  orderNumber?: string
}): Prisma.CommercialOrderWhereInput {
  return input.orderNumber
    ? { orderNumber: { equals: input.orderNumber, mode: "insensitive" } }
    : input.customerId
      ? { customerId: input.customerId }
      : {
          OR: [
            { customerPhone: input.phone },
            {
              customer: {
                is: { normalizedPhone: input.phone?.replace(/[^\d+]/g, "") },
              },
            },
          ],
        }
}

/** Paginated lookup follows normal list visibility, without the fulfilment lookup exception. */
export async function lookupCommercialOrdersPage(
  db: PrismaClient,
  input: OrderScope & {
    customerId?: string
    phone?: string
    orderNumber?: string
    cursor?: string
    limit?: number
  },
) {
  const limit = input.limit ?? 10
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new CatalogError("INVALID_ORDER", "Choose a page size from 1 to 50.")
  if (
    [input.customerId, input.phone, input.orderNumber].filter(Boolean)
      .length !== 1
  )
    throw new CatalogError(
      "INVALID_ORDER",
      "Choose exactly one order identity.",
    )
  const where: Prisma.CommercialOrderWhereInput = {
    tenantId: input.tenantId,
    storeId: input.storeId,
    createdByUserId: input.createdByUserId,
    AND: [
      commercialOrderLookupIdentity(input),
      ...(input.orderNumber ? [] : [openOrderWhere]),
    ],
  }
  const cursor = input.cursor
    ? await db.commercialOrder.findFirst({
        where: { AND: [where, { id: input.cursor }] },
        select: { id: true, createdAt: true },
      })
    : null
  if (input.cursor && !cursor)
    throw new CatalogError(
      "INVALID_ORDER",
      "The order lookup changed. Refresh to continue.",
    )
  const records = await db.commercialOrder.findMany({
    include: orderGraph,
    where: cursor
      ? {
          AND: [
            where,
            {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            },
          ],
        }
      : where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
  })
  const hasMore = records.length > limit
  const page = records.slice(0, limit)
  return {
    items: await attachOrderActors(
      db,
      input.tenantId,
      page.map(serializeOrder),
    ),
    nextCursor: hasMore ? page.at(-1)?.id : undefined,
  }
}

/** Bounded lookup results have per-order amounts, never counts or aggregate totals. */
export async function lookupCommercialOrders(
  db: PrismaClient,
  input: OrderScope & {
    customerId?: string
    phone?: string
    orderNumber?: string
    history?: boolean
  },
) {
  const { createdByUserId: _, ...storeScope } = input
  const identity = commercialOrderLookupIdentity(input)
  if (!input.orderNumber && !input.customerId && !input.phone) return []
  const records = await db.commercialOrder.findMany({
    include: orderGraph,
    where: {
      tenantId: storeScope.tenantId,
      storeId: storeScope.storeId,
      AND: [
        identity,
        ...(input.orderNumber
          ? []
          : [input.history ? customerHistoryWhere(input) : openOrderWhere]),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  })
  return attachOrderActors(db, input.tenantId, records.map(serializeOrder))
}

/** The most orders a dated summary reads; more than this marks it partial. */
export const REPORT_SUMMARY_WINDOW_LIMIT = 2000

type ReportWindowOrder = {
  _count: { payments: number }
  amountPaidMinor: number
  payments?: Array<{ amountMinor: number; method: string; type: string }>
  lines: Array<{ quantity: Prisma.Decimal | number | string }>
  paymentStatus: PaymentStatus
  totalMinor: number
}

/** Totals for a dated window, using the same paid rule as serialized orders. */
export function summarizeOrderWindow(orders: ReportWindowOrder[]) {
  let orderValueMinor = 0
  let paidMinor = 0
  let outstandingMinor = 0
  let outstandingCount = 0
  let itemsSold = 0
  // Paid by method from payment rows (refunds subtract). Older orders marked
  // paid without payment rows count as OTHER.
  const paidByMethod: Record<string, number> = {}
  for (const order of orders) {
    for (const payment of order.payments ?? []) {
      const signed =
        payment.type === "REFUND" ? -payment.amountMinor : payment.amountMinor
      paidByMethod[payment.method] =
        (paidByMethod[payment.method] ?? 0) + signed
    }
    const paid = effectiveCommercialAmountPaid({
      amountPaidMinor: order.amountPaidMinor,
      paymentCount: order._count.payments,
      paymentStatus: order.paymentStatus,
      totalMinor: order.totalMinor,
    })
    if (order._count.payments === 0 && paid > 0)
      paidByMethod.OTHER = (paidByMethod.OTHER ?? 0) + paid
    const outstanding = Math.max(0, order.totalMinor - paid)
    orderValueMinor += order.totalMinor
    paidMinor += Math.min(paid, order.totalMinor)
    outstandingMinor += outstanding
    if (outstanding > 0) outstandingCount += 1
    for (const line of order.lines)
      itemsSold += Number(line.quantity.toString())
  }
  return {
    itemsSold: Math.round(itemsSold * 100) / 100,
    orderCount: orders.length,
    orderValueMinor,
    outstandingCount,
    outstandingMinor,
    paidByMethod,
    paidMinor,
  }
}

export async function getCommercialOrderReportSummary(
  db: PrismaClient,
  input: OrderScope & {
    createdAfter?: Date
    createdBefore?: Date
    statuses?: OrderStatus[]
  },
) {
  if (input.createdAfter || input.createdBefore) {
    const orders = await db.commercialOrder.findMany({
      select: {
        _count: { select: { payments: true } },
        amountPaidMinor: true,
        lines: { select: { quantity: true } },
        paymentStatus: true,
        payments: { select: { amountMinor: true, method: true, type: true } },
        totalMinor: true,
      },
      take: REPORT_SUMMARY_WINDOW_LIMIT + 1,
      where: {
        tenantId: input.tenantId,
        createdByUserId: input.createdByUserId,
        ...(input.storeId ? { storeId: input.storeId } : {}),
        ...(input.statuses?.length ? { status: { in: input.statuses } } : {}),
        createdAt: {
          ...(input.createdAfter ? { gte: input.createdAfter } : {}),
          ...(input.createdBefore ? { lt: input.createdBefore } : {}),
        },
      },
    })
    const partial = orders.length > REPORT_SUMMARY_WINDOW_LIMIT
    return {
      ...summarizeOrderWindow(
        partial ? orders.slice(0, REPORT_SUMMARY_WINDOW_LIMIT) : orders,
      ),
      partial,
    }
  }
  const summary = await db.commercialOrder.aggregate({
    _count: { _all: true },
    _sum: { totalMinor: true },
    where: {
      tenantId: input.tenantId,
      createdByUserId: input.createdByUserId,
      ...(input.storeId ? { storeId: input.storeId } : {}),
    },
  })

  return {
    orderCount: summary._count._all,
    orderValueMinor: summary._sum.totalMinor ?? 0,
  }
}

export async function countCommercialOrderCustomers(
  db: PrismaClient,
  input: OrderScope,
) {
  const storeFilter = input.storeId
    ? Prisma.sql`AND "storeId" = ${input.storeId}`
    : Prisma.empty
  const rows = await db.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
    SELECT COUNT(DISTINCT COALESCE(
      CASE WHEN BTRIM("customerEmail") <> ''
        THEN 'email:' || LOWER(BTRIM("customerEmail")) END,
      CASE WHEN REGEXP_REPLACE(COALESCE("customerPhone", ''), '[^0-9+]', '', 'g') <> ''
        THEN 'phone:' || REGEXP_REPLACE("customerPhone", '[^0-9+]', '', 'g') END,
      CASE WHEN BTRIM("customerName") <> ''
        THEN 'name:' || LOWER(BTRIM("customerName")) END
    ))::bigint AS count
    FROM "CommercialOrder"
    WHERE "tenantId" = ${input.tenantId}
    ${storeFilter}
    ${input.createdByUserId ? Prisma.sql`AND "createdByUserId" = ${input.createdByUserId}` : Prisma.empty}
  `)

  const count = rows[0]?.count ?? 0n
  if (count < 0n || count > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Exact order contact count unavailable")
  return Number(count)
}

export type CommercialOrderPageInput = CommercialOrderListFilter & {
  cursor?: string
  limit?: number
  /** Only orders with money still due (Home's unpaid rule). */
  owing?: boolean
  sort?: {
    direction: "asc" | "desc"
    field: "orderNumber" | "status" | "createdAt" | "total"
  }
}

/** Filter, keyset continuation and count shared by the full and row pages. */
async function commercialOrderPageQuery(
  db: PrismaClient,
  input: CommercialOrderPageInput,
) {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50)
  const listed = commercialOrderListWhere(input)
  const owing = input.owing ? commercialOrderOwingWhere(db) : undefined
  const baseWhere = owing
    ? { AND: [listed.baseWhere, owing] }
    : listed.baseWhere
  const where = owing ? { AND: [listed.where, owing] } : listed.where
  const sortFields: Array<{
    direction: "asc" | "desc"
    field: "orderNumber" | "status" | "createdAt" | "totalMinor"
    queryField: "orderNumber" | "status" | "createdAt" | "totalMinor"
  }> = input.sort
    ? [
        {
          field: input.sort.field === "total" ? "totalMinor" : input.sort.field,
          direction: input.sort.direction,
          queryField:
            input.sort.field === "total" ? "totalMinor" : input.sort.field,
        },
      ]
    : [{ field: "createdAt", direction: "desc", queryField: "createdAt" }]
  const cursor = input.cursor
    ? await db.commercialOrder.findFirst({
        select: {
          createdAt: true,
          id: true,
          orderNumber: true,
          status: true,
          totalMinor: true,
        },
        where: buildScopedListCursorWhere(
          where,
          input.cursor,
        ) as Prisma.CommercialOrderWhereInput,
      })
    : null
  if (input.cursor && !cursor) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "The Order list changed. Refresh to continue.",
    )
  }
  const tieDirection = input.sort ? "asc" : "desc"
  const orderBy = [
    ...sortFields.map(({ queryField, direction }) => ({
      [queryField]: direction,
    })),
    { id: tieDirection },
  ] as Prisma.CommercialOrderOrderByWithRelationInput[]
  const continuationKeys: ListSortKey[] = cursor
    ? [
        ...sortFields.map(({ field, direction }) => ({
          field,
          direction,
          value: cursor[field],
          enumValues:
            field === "status" ? Object.values(OrderStatus) : undefined,
        })),
        { field: "id", direction: tieDirection, value: cursor.id },
      ]
    : []
  return {
    count: () => db.commercialOrder.count({ where: baseWhere }),
    limit,
    findArgs: {
      orderBy,
      take: limit + 1,
      where: cursor
        ? (buildScopedListPageWhere(
            where,
            continuationKeys,
          ) as Prisma.CommercialOrderWhereInput)
        : where,
    },
  }
}

export async function listCommercialOrdersPage(
  db: PrismaClient,
  input: CommercialOrderPageInput,
) {
  const page = await commercialOrderPageQuery(db, input)
  const limit = page.limit
  const [records, totalCount] = await Promise.all([
    db.commercialOrder.findMany({ include: orderGraph, ...page.findArgs }),
    page.count(),
  ])
  const hasNextPage = records.length > limit
  const pageRecords = hasNextPage ? records.slice(0, limit) : records

  return {
    items: await attachOrderActors(
      db,
      input.tenantId,
      pageRecords.map(serializeOrder),
    ),
    nextCursor: hasNextPage ? pageRecords.at(-1)?.id : undefined,
    totalCount,
  }
}

const orderRowSelect = {
  _count: { select: { payments: true } },
  amountPaidMinor: true,
  createdAt: true,
  currencyCode: true,
  customerId: true,
  customerName: true,
  customerPhone: true,
  id: true,
  lines: {
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      kind: true,
      quantity: true,
      snapshot: {
        select: {
          catalogItemName: true,
          customLineRole: true,
          inventoryUnitName: true,
          note: true,
          variantName: true,
        },
      },
    },
  },
  orderNumber: true,
  paymentStatus: true,
  status: true,
  storeId: true,
  totalMinor: true,
} satisfies Prisma.CommercialOrderSelect

/**
 * One list row per Order: number, customer, date, money and the item names
 * the Sales list groups. Same filters, order and cursor as the full page,
 * without fulfilments, returns, reservations, payments or actors.
 */
export async function listCommercialOrderRowsPage(
  db: PrismaClient,
  input: CommercialOrderPageInput,
) {
  const page = await commercialOrderPageQuery(db, input)
  const [records, totalCount] = await Promise.all([
    db.commercialOrder.findMany({ select: orderRowSelect, ...page.findArgs }),
    page.count(),
  ])
  const hasNextPage = records.length > page.limit
  const pageRecords = hasNextPage ? records.slice(0, page.limit) : records

  return {
    items: pageRecords.map((order) => {
      const amountPaidMinor = effectiveCommercialAmountPaid({
        amountPaidMinor: order.amountPaidMinor,
        paymentCount: order._count.payments,
        paymentStatus: order.paymentStatus,
        totalMinor: order.totalMinor,
      })
      return {
        amountPaidMinor,
        balanceDueMinor: Math.max(0, order.totalMinor - amountPaidMinor),
        createdAt: order.createdAt,
        currencyCode: order.currencyCode,
        customerId: order.customerId,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        id: order.id,
        lines: order.lines.map((line) => ({
          customLine: serializeCustomLine(line.snapshot),
          id: line.id,
          kind:
            line.kind === SellableOfferingKind.PRODUCT_UNIT
              ? ("product" as const)
              : ("service" as const),
          quantity: line.quantity.toString(),
          snapshot: line.snapshot
            ? {
                catalogItemName: line.snapshot.catalogItemName,
                inventoryUnitName: line.snapshot.inventoryUnitName,
                variantName: line.snapshot.variantName,
              }
            : null,
        })),
        orderNumber: order.orderNumber,
        paymentStatus: order.paymentStatus,
        status: order.status,
        storeId: order.storeId,
        totalMinor: order.totalMinor,
      }
    }),
    nextCursor: hasNextPage ? pageRecords.at(-1)?.id : undefined,
    totalCount,
  }
}

export type FulfillCommercialOrderProductLineInput = {
  actorUserId: string
  clientOperationId: string
  orderLineId: string
  reason?: string
  schemaVersion: number
  tenantId: string
  storeId?: string
  expectedReviewRevision?: string
}

export function fulfillCommercialOrderProductLine(
  db: PrismaClient,
  input: FulfillCommercialOrderProductLineInput,
) {
  return runInOwnTransaction(db, (tx) =>
    fulfillCommercialOrderProductLineInTransaction(tx, input),
  )
}

export async function fulfillCommercialOrderProductLineInTransaction(
  tx: Prisma.TransactionClient,
  input: FulfillCommercialOrderProductLineInput,
) {
  assertSchemaVersion(input.schemaVersion)
  const identity = await tx.commercialOrderLine.findFirst({
    select: { orderId: true },
    where: {
      id: input.orderLineId,
      kind: SellableOfferingKind.PRODUCT_UNIT,
      order: { tenantId: input.tenantId },
    },
  })
  if (!identity)
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Reserved Product Order line not found.",
    )
  const lockedOrder = await lockCommerceFinancialOrder(tx, {
    tenantId: input.tenantId,
    orderId: identity.orderId,
  })
  if (!lockedOrder) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Reserved Product Order line not found.",
    )
  }
  if (
    input.storeId !== undefined &&
    lockedOrder.order.storeId !== input.storeId
  )
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Order is outside the selected Store.",
    )
  if (!isCommercialOrderFulfillmentAllowed(lockedOrder.order.status))
    throw new CatalogError(
      "INVALID_ORDER",
      "This Order cannot be fulfilled in its current state.",
    )
  await assertPreorderOrderDispatchable(tx, lockedOrder.order)
  const line = await tx.commercialOrderLine.findFirst({
    include: { order: true, stockReservation: true },
    where: {
      id: input.orderLineId,
      orderId: identity.orderId,
      kind: SellableOfferingKind.PRODUCT_UNIT,
      order: { tenantId: input.tenantId },
    },
  })
  if (!line?.stockReservation) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Reserved Product Order line not found.",
    )
  }
  assertOrderCanBeFulfilled(line.order.deliveryDueAt)
  const fulfillment = await applyCommercialOrderProductLineInTransaction(tx, {
    actorUserId: input.actorUserId,
    clientOperationId: input.clientOperationId,
    line,
    reason: input.reason,
    schemaVersion: input.schemaVersion,
    tenantId: input.tenantId,
    storeId: lockedOrder.order.storeId,
    expectedReviewRevision: input.expectedReviewRevision,
    heldOrder: lockedOrder,
  })
  await updateOrderStatusAfterProductFulfillment(tx, lockedOrder)
  return {
    id: fulfillment.id,
    quantity: fulfillment.quantity.toString(),
    stockOperationId: fulfillment.stockOperationId,
  }
}

export type FulfillCommercialOrderProductsInput = {
  actorUserId: string
  clientOperationId: string
  orderId: string
  reason?: string
  schemaVersion: number
  tenantId: string
  storeId?: string
  expectedReviewRevision?: string
}

function productBatchHash(input: FulfillCommercialOrderProductsInput) {
  return payloadHash({
    orderId: input.orderId,
    reason: input.reason?.trim() || null,
    schemaVersion: input.schemaVersion,
    tenantId: input.tenantId,
  })
}

function serializeProductBatchReplay(
  previous: {
    fulfilledLineCount: number
    payloadHash: string
    resultStatus: OrderStatus
  },
  input: FulfillCommercialOrderProductsInput,
) {
  if (previous.payloadHash !== productBatchHash(input))
    throw new CatalogError(
      "IDEMPOTENCY_MISMATCH",
      "This fulfillment identity was already used with different input.",
    )
  return {
    fulfilledLineCount: previous.fulfilledLineCount,
    status: previous.resultStatus,
  }
}

export async function fulfillCommercialOrderProducts(
  db: PrismaClient,
  input: FulfillCommercialOrderProductsInput,
) {
  try {
    return await runInOwnTransaction(db, (tx) =>
      fulfillCommercialOrderProductsInTransaction(tx, input),
    )
  } catch (error) {
    if (
      !(error instanceof Prisma.PrismaClientKnownRequestError) ||
      error.code !== "P2002"
    )
      throw error
    // Read replay only after the owned transaction has rolled back.
    const previous = await db.commercialOrderFulfillmentCommand.findUnique({
      where: {
        tenantId_clientOperationId: {
          tenantId: input.tenantId,
          clientOperationId: input.clientOperationId,
        },
        ...(input.storeId === undefined
          ? {}
          : { order: { storeId: input.storeId } }),
      },
    })
    if (!previous) throw error
    return serializeProductBatchReplay(previous, input)
  }
}

/** Product and catalog-free lines, read under the caller's Order lock. */
function readFulfillmentCandidateLines(
  tx: Prisma.TransactionClient,
  orderId: string,
) {
  return tx.commercialOrderLine.findMany({
    include: {
      productFulfillments: true,
      snapshot: { select: { customLineRole: true } },
      stockReservation: true,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    where: {
      orderId,
      OR: [
        { kind: SellableOfferingKind.PRODUCT_UNIT },
        { snapshot: { customLineRole: { not: null } } },
      ],
    },
  })
}

export async function fulfillCommercialOrderProductsInTransaction(
  tx: Prisma.TransactionClient,
  input: FulfillCommercialOrderProductsInput,
) {
  assertSchemaVersion(input.schemaVersion)
  const lockedOrder = await tracePhase("fulfillmentLock", () =>
    lockCommerceFinancialOrder(tx, input),
  )
  if (!lockedOrder) {
    throw new CatalogError("ORDER_NOT_FOUND", "Commercial Order not found.")
  }
  if (
    input.storeId !== undefined &&
    lockedOrder.order.storeId !== input.storeId
  )
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Order is outside the selected Store.",
    )
  const previous = await tx.commercialOrderFulfillmentCommand.findUnique({
    where: {
      tenantId_clientOperationId: {
        clientOperationId: input.clientOperationId,
        tenantId: input.tenantId,
      },
    },
  })
  if (previous) return serializeProductBatchReplay(previous, input)
  await assertPreorderOrderDispatchable(tx, lockedOrder.order)

  // Without a review there is no lock between this read and the effects, so
  // the effects reuse it. The held Order lock already returned the Order row.
  const knownLines =
    input.expectedReviewRevision === undefined
      ? await readFulfillmentCandidateLines(tx, input.orderId)
      : undefined
  const order = knownLines
    ? {
        deliveryDueAt: lockedOrder.order.deliveryDueAt,
        id: lockedOrder.order.id,
        lines: knownLines,
        status: lockedOrder.order.status,
      }
    : await tx.commercialOrder.findFirst({
        select: {
          deliveryDueAt: true,
          id: true,
          lines: {
            select: { id: true },
            where: {
              OR: [
                { kind: SellableOfferingKind.PRODUCT_UNIT },
                { snapshot: { customLineRole: { not: null } } },
              ],
            },
          },
          status: true,
        },
        where: { id: input.orderId, tenantId: input.tenantId },
      })
  if (!order) {
    throw new CatalogError("ORDER_NOT_FOUND", "Commercial Order not found.")
  }
  assertOrderCanBeFulfilled(order.deliveryDueAt)
  if (order.lines.length === 0) {
    throw new CatalogError(
      "INVALID_ORDER",
      "This Order has no Product or catalog-free lines to fulfill.",
    )
  }

  await tracePhase("fulfillmentReview", () =>
    assertCommercialProductBatchReview(tx, input),
  )
  const result = await tracePhase("fulfillmentEffects", () =>
    applyCommercialOrderProductsInTransaction(
      tx,
      {
        actorUserId: input.actorUserId,
        clientOperationIdPrefix: input.clientOperationId,
        orderId: order.id,
        reason: input.reason,
        schemaVersion: input.schemaVersion,
        tenantId: input.tenantId,
      },
      lockedOrder,
      undefined,
      knownLines,
    ),
  )
  const status = result.status ?? order.status
  await tx.commercialOrderFulfillmentCommand.create({
    data: {
      actorUserId: input.actorUserId,
      clientOperationId: input.clientOperationId,
      fulfilledLineCount: result.fulfilledLineCount,
      orderId: order.id,
      payloadHash: productBatchHash(input),
      resultStatus: status,
      tenantId: input.tenantId,
    },
  })
  return { fulfilledLineCount: result.fulfilledLineCount, status }
}

export type ReturnCommercialOrderProductLineInput = {
  actorUserId: string
  clientReturnId: string
  destinationBalanceSourceId?: string
  disposition: "damaged" | "no_restock" | "quarantine" | "restock"
  orderLineId: string
  quantity: string
  reason: string
  schemaVersion: number
  tenantId: string
  storeId?: string
  expectedReviewRevision?: string
}

export function returnCommercialOrderProductLine(
  db: PrismaClient,
  input: ReturnCommercialOrderProductLineInput,
) {
  return runInOwnTransaction(db, (tx) =>
    returnCommercialOrderProductLineInTransaction(tx, input),
  )
}

/**
 * Caller owns the transaction and current authorization; source effects stay atomic.
 * A caller returning several lines passes the Order lock it already holds, so
 * each line skips re-locking (about six round trips a line).
 */
export async function returnCommercialOrderProductLineInTransaction(
  tx: Prisma.TransactionClient,
  input: ReturnCommercialOrderProductLineInput,
  heldOrder?: NonNullable<
    Awaited<ReturnType<typeof lockCommerceFinancialOrder>>
  >,
) {
  assertSchemaVersion(input.schemaVersion)
  // Store is a scope assertion, not a new business payload for existing return identities.
  const {
    storeId: _storeId,
    expectedReviewRevision: _review,
    ...payload
  } = input
  const hash = payloadHash(payload)
  if (heldOrder)
    assertHeldCommerceFinancialOrder(tx, heldOrder, {
      tenantId: input.tenantId,
      orderId: heldOrder.order.id,
    })
  // With a held lock the line read below still checks the line belongs to it.
  const identity = heldOrder
    ? { orderId: heldOrder.order.id }
    : await tx.commercialOrderLine.findFirst({
        select: { orderId: true },
        where: {
          id: input.orderLineId,
          kind: SellableOfferingKind.PRODUCT_UNIT,
          order: { tenantId: input.tenantId },
        },
      })
  if (!identity) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Fulfilled Product Order line not found.",
    )
  }
  const lockedOrder =
    heldOrder ??
    (await lockCommerceFinancialOrder(tx, {
      tenantId: input.tenantId,
      orderId: identity.orderId,
    }))
  if (!lockedOrder) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Fulfilled Product Order line not found.",
    )
  }
  if (
    input.storeId !== undefined &&
    lockedOrder.order.storeId !== input.storeId
  ) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Order is outside the selected Store.",
    )
  }
  const previous = await tx.productReturn.findUnique({
    where: {
      tenantId_clientReturnId: {
        clientReturnId: input.clientReturnId,
        tenantId: input.tenantId,
      },
    },
  })
  if (previous) {
    if (previous.payloadHash !== hash) {
      throw new CatalogError(
        "IDEMPOTENCY_MISMATCH",
        "This Product Return identity was already used with different input.",
      )
    }
    return previous
  }

  const line = await tx.commercialOrderLine.findFirst({
    include: {
      order: true,
      productFulfillments: true,
      productReturns: true,
      snapshot: { include: { inventoryUnit: true } },
    },
    where: {
      id: input.orderLineId,
      orderId: lockedOrder.order.id,
      kind: SellableOfferingKind.PRODUCT_UNIT,
      order: { tenantId: input.tenantId },
    },
  })
  if (!line?.snapshot || line.productFulfillments.length === 0) {
    throw new CatalogError(
      "ORDER_NOT_FOUND",
      "Fulfilled Product Order line not found.",
    )
  }
  let journalReviewToken: object | undefined
  let costSourceToken: object | undefined
  if (input.expectedReviewRevision !== undefined) {
    const reviewed = await assertCommercialProductReturnReview(
      tx,
      {
        clientReturnId: input.clientReturnId,
        tenantId: input.tenantId,
        storeId: lockedOrder.order.storeId,
        orderId: lockedOrder.order.id,
        orderLineId: input.orderLineId,
        quantity: input.quantity,
        disposition: input.disposition,
        destinationBalanceSourceId: input.destinationBalanceSourceId,
        expectedReviewRevision: input.expectedReviewRevision,
      },
      lockedOrder,
    )
    costSourceToken = reviewed.costSourceToken
    journalReviewToken = reviewed.journalReviewToken
  }

  const { quantity } = productReturnQuantityImpact({
    quantity: input.quantity,
    fulfilledQuantities: line.productFulfillments.map((value) =>
      value.quantity.toString(),
    ),
    returnedQuantities: line.productReturns.map((value) =>
      value.quantity.toString(),
    ),
  })

  const disposition =
    input.disposition === "restock"
      ? ProductReturnDisposition.RESTOCK
      : input.disposition === "quarantine"
        ? ProductReturnDisposition.QUARANTINE
        : input.disposition === "damaged"
          ? ProductReturnDisposition.DAMAGED
          : ProductReturnDisposition.NO_RESTOCK
  let destinationBalanceSourceId: string | null = null
  let stockOperationId: string | null = null
  let returnedAt = new Date()

  if (disposition === ProductReturnDisposition.RESTOCK) {
    destinationBalanceSourceId =
      input.destinationBalanceSourceId ?? line.snapshot.balanceSourceId
    if (!destinationBalanceSourceId || !line.snapshot.unitFactor) {
      throw new CatalogError(
        "INVALID_ORDER",
        "Restock disposition requires the original or an explicit compatible Balance Source.",
      )
    }
    await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "StockBalanceSource"
    WHERE "id" = ${destinationBalanceSourceId}
      AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${line.order.storeId}
    FOR UPDATE
  `
    const balance = await tx.stockBalanceSource.findFirst({
      include: { inventoryUnit: true },
      where: {
        id: destinationBalanceSourceId,
        storeId: line.order.storeId,
        tenantId: input.tenantId,
      },
    })
    const isOriginalBalance = balance?.id === line.snapshot.balanceSourceId
    const isCompatiblePackagedDestination =
      balance?.kind === StockBalanceKind.PACKAGED_STOCK &&
      balance.inventoryUnitId === line.snapshot.inventoryUnitId
    if (
      !balance ||
      balance.variantId !== line.snapshot.variantId ||
      (!isOriginalBalance && !isCompatiblePackagedDestination)
    ) {
      throw new CatalogError(
        "INVALID_ORDER",
        "Return destination must preserve the original Inventory Unit meaning.",
      )
    }
    const { canonicalQuantity, onHandAfter: resultingOnHand } =
      productReturnStockImpact({
        quantity,
        unitFactor: line.snapshot.unitFactor.toString(),
        balanceKind: balance.kind,
        onHandQuantity: balance.onHandQuantity.toString(),
      })
    const update = await tx.stockBalanceSource.updateMany({
      data: { onHandQuantity: resultingOnHand, revision: { increment: 1 } },
      where: { id: balance.id, revision: balance.revision },
    })
    if (update.count !== 1) {
      throw new CatalogError(
        "REVISION_CONFLICT",
        "The return Balance Source changed while posting.",
      )
    }
    returnedAt = new Date()
    const operation = await tx.stockOperation.create({
      data: {
        actorUserId: input.actorUserId,
        effectiveAt: returnedAt,
        clientOperationId: `${input.clientReturnId}:stock`,
        payloadHash: hash,
        reason: input.reason.trim(),
        source: "commercial_order_return",
        storeId: line.order.storeId,
        tenantId: input.tenantId,
        type: StockOperationType.RETURN,
      },
    })
    stockOperationId = operation.id
    await tx.stockMovement.create({
      data: {
        balanceSourceId: balance.id,
        configurationVersionId:
          line.snapshot.configurationVersionId ??
          balance.inventoryUnit.configurationVersionId,
        enteredInventoryUnitId:
          line.snapshot.inventoryUnitId ?? balance.inventoryUnitId,
        enteredQuantity: quantity,
        operationId: operation.id,
        previousOnHandQuantity: balance.onHandQuantity,
        resultingOnHandQuantity: resultingOnHand,
        signedCanonicalEffect: canonicalQuantity,
        transactionScaleSnapshot:
          line.snapshot.transactionScale ??
          line.snapshot.inventoryUnit?.transactionScale ??
          balance.inventoryUnit.transactionScale,
        unitFactorSnapshot: line.snapshot.unitFactor,
      },
    })
  }

  const productReturn = await tx.productReturn.create({
    data: {
      actorUserId: input.actorUserId,
      clientReturnId: input.clientReturnId,
      createdAt: returnedAt,
      destinationBalanceSourceId,
      disposition,
      orderId: line.orderId,
      orderLineId: line.id,
      payloadHash: hash,
      quantity,
      reason: input.reason.trim(),
      schemaVersion: input.schemaVersion,
      stockOperationId,
      storeId: line.order.storeId,
      tenantId: input.tenantId,
    },
  })
  if (lockedOrder.context) {
    // Under the held lock, valuation reuses its Book and hands its evidence to the journal.
    const valuation = await recordProductReturnValuationInTransaction(
      tx,
      {
        tenantId: input.tenantId,
        productReturnId: productReturn.id,
        costSourceToken,
      },
      lockedOrder,
    )
    await postProductReturnFinanceJournalInTransaction(tx, {
      tenantId: input.tenantId,
      productReturnId: productReturn.id,
      recordedValuation: valuation ?? undefined,
      journalReviewToken,
    })
  }
  return productReturn
}
