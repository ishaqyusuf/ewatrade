import { nativeOrderChoiceIssues } from "@ewatrade/assistant/channels/order-review"
import {
  generalActionSummary,
  generalMoney,
  generalOrderActionSchema,
  generalOrderDescriptionError,
  orderCustomLine,
} from "@ewatrade/assistant/general/contracts"
import type {
  GeneralAction,
  GeneralActionName,
  GeneralReceipt,
  GeneralReviewPresentation,
} from "@ewatrade/assistant/general/contracts"
import { orderPreparationIssues } from "@ewatrade/assistant/general/order-preparation"
import {
  isSimpleProductCreate,
  productCreateDraft,
  productCreateInventoryCodes,
  productCreateIssues,
  productCreatePayload,
} from "@ewatrade/assistant/general/product-create"
import {
  orderReturnableIssues,
  percentOfTotalMinor,
} from "@ewatrade/assistant/general/returnables"
import { majorAmountToMinor } from "@ewatrade/assistant/setup/contracts"
import {
  lockGeneralPaymentOrder,
  readGeneralOrderReview,
} from "@ewatrade/db/assistant-general"
import {
  CustomerDirectoryError,
  createCatalogItemInTransaction,
  createCommercialOrderInTransaction,
  createCustomerInTransaction,
  createSimpleCatalogItemInTransaction,
  customerRevision,
  listOrderPaymentAccounts,
  recordCommercialOrderPaymentInTransaction,
  resolveOrderScope,
  updateCustomerInTransaction,
} from "@ewatrade/db/queries"
import type { Prisma } from "@ewatrade/db/types"
import {
  ORDER_PAYMENT_METHOD_LABELS,
  type OrderPaymentMethod,
} from "@ewatrade/utils/finance-payment-methods"
import { TRPCError } from "@trpc/server"
import { z } from "zod"
import { catalogCreateSimpleItemSchema } from "../schemas/catalog"
import { customerCreateSchema } from "../schemas/customers"
import {
  commercialOrderCreateSchema,
  commercialOrderPaymentSchema,
} from "../schemas/orders"
import {
  customerCreatePresentation,
  customerUpdatePresentation,
  productCreatePresentation,
} from "./catalog-review-presentations"
import { billCorrection } from "./general-bill-correction"
import { billPayment } from "./general-bill-payment"
import { cashCountRecord } from "./general-cash-count"
import { catalogArchive } from "./general-catalog-archive"
import { closeoutCreate, closeoutFinalize } from "./general-closeout"
import {
  type GeneralContext,
  assertGeneralAction,
  assertGeneralCompositeDependency,
  assertGeneralOrderInitialPayment,
  requireGeneralScope,
} from "./general-context"
import { customerAllocationRelease } from "./general-customer-allocation-release"
import { customerCreditApply } from "./general-customer-credit-apply"
import { customerReceipt } from "./general-customer-receipt"
import { expenseRecord } from "./general-expense"
import { heldCreditRefund } from "./general-held-credit-refund"
import { moneyAccountCreateRecord } from "./general-money-account-create"
import { moneyMovement } from "./general-money-movement"
import {
  isNativeCatalogOrder,
  nativeCatalogOrderReview,
} from "./general-native-order"
import {
  orderCancel,
  orderMetadataUpdate,
  orderReplace,
} from "./general-order-amendment"
import { orderAttachmentAdd } from "./general-order-attachment"
import { prepareGeneralOrder } from "./general-order-preparation"
import { paymentLinksCreate } from "./general-payment-links"
import { paymentOutRecord } from "./general-payment-out"
import { productAvailabilityUpdate } from "./general-product-availability"
import { productBatchFulfill } from "./general-product-batch-fulfillment"
import {
  productDetailsUpdate,
  productIdentifiersUpdate,
} from "./general-product-details"
import { productLineFulfill } from "./general-product-fulfillment"
import { productPriceUpdate } from "./general-product-price"
import { productLineReturn } from "./general-product-return"
import {
  productUnitConfigurationDraft,
  productUnitConfigurationPublish,
} from "./general-product-units"
import { purchasePaymentReverse } from "./general-purchase-payment-reversal"
import { purchaseRecognize } from "./general-purchase-recognition"
import { purchaseRecognitionReverse } from "./general-purchase-recognition-reversal"
import { purchaseRecord } from "./general-purchase-recording"
import { purchaseRegister } from "./general-purchase-registration"
import { quoteApprovalDecision } from "./general-quote-decision"
import {
  bindOrderReturnables,
  orderReturnablesReview,
  orderReturnablesSection,
  returnableCount,
  returnableMovementRecord,
} from "./general-returnables"
import { serviceLineAction } from "./general-service-fulfillment"
import { serviceIntake } from "./general-service-intake"
import { serviceMessageShare } from "./general-service-message"
import { serviceWorkLifecycle } from "./general-service-work"
import { serviceWorkCompletion } from "./general-service-work-completion"
import { serviceWorkRecords } from "./general-service-work-records"
import {
  shipmentCostAdjust,
  shipmentCreate,
  shipmentReceive,
} from "./general-shipments"
import { simpleExpenseRecord } from "./general-simple-expense"
import { simpleMoneyInRecord } from "./general-simple-money-in"
import { simpleSaleRecord } from "./general-simple-sale"
import { simpleTransferRecord } from "./general-simple-transfer"
import { staffInvitation } from "./general-staff-invitation"
import { staffRemoval } from "./general-staff-removal"
import { staffStatus } from "./general-staff-status"
import { staffAccess } from "./general-staff-store-access"
import { stockAdjust, stockCorrect } from "./general-stock-adjustment"
import { stockCountCreate, stockCountFinalize } from "./general-stock-count"
import { stockCustodyMove } from "./general-stock-custody"
import { stockReceive } from "./general-stock-receipt"
import {
  stockTransferCancel,
  stockTransferDispatch,
  stockTransferReceive,
} from "./general-stock-transfer"
import { stockPackageTransform } from "./general-stock-transform"
import { storeSettingsUpdate } from "./general-store-settings-change"
import { storefrontDesignAdapters } from "./general-storefront-design"
import { supplierAllocationRelease } from "./general-supplier-allocation-release"
import { supplierCreate } from "./general-supplier-create"
import { supplierEntryReverse } from "./general-supplier-entry-reversal"
import { supplierOpening } from "./general-supplier-opening"
import {
  purchasePayment,
  supplierAdvance,
  supplierAdvanceAllocate,
} from "./general-supplier-settlement"
import {
  commercePreparationEnabled,
  recordPreparation,
} from "./preparation-observability"
import {
  prepareProductCategory,
  trustedProductCategoryLabel,
} from "./product-category"
import { proposalDigest } from "./proposal-security"
import { saleReviewPresentation } from "./review-presentations"
import { catalogCommandForSetupEntity } from "./setup-commit"

export type GeneralTransactionContext = Omit<GeneralContext, "db"> & {
  db: Prisma.TransactionClient
}
/** The existing record a proposal acts on, bound at draft and rechecked on Confirm. */
export type ProposalTarget = { id: string; revision: string }
type Action<Name extends GeneralActionName> = Extract<
  GeneralAction,
  { action: Name }
>
/**
 * One canonical command per proposal action. Authorization happens before
 * every call (see `assertCapability`); adapters only validate, describe and
 * execute through the same transaction commands as the forms.
 */
export type GeneralActionAdapter<A extends GeneralAction> = {
  /** Server-owned completion of a draft before it is bound and signed. */
  prepare?(ctx: GeneralTransactionContext, payload: A): Promise<A>
  /** Fresh record-specific authority for a saved result, without rerunning its command or review. */
  authorizeRecovery?(
    ctx: GeneralTransactionContext,
    payload: A,
    receipt: GeneralReceipt,
  ): Promise<void>
  /** Check targets and references. `lock` is set while confirming. */
  validate(
    ctx: GeneralTransactionContext,
    payload: A,
    lock: boolean,
  ): Promise<ProposalTarget | null>
  /** Current review lines and target; throwing marks the draft unavailable. */
  review?(
    ctx: GeneralTransactionContext,
    payload: A,
  ): Promise<{
    lines: string[]
    target: ProposalTarget | null
    /** Structured card review; drafts without one show `lines`. */
    presentation?: GeneralReviewPresentation
    question?: string
    choices?: Array<{ label: string; text: string }>
  }>
  /** A locked review and its transaction-local command; never retained across confirmations. */
  prepareExecution?(
    ctx: GeneralTransactionContext,
    payload: A,
    command: { clientOperationId: string; expectedReviewDigest: string },
  ): Promise<{
    target: ProposalTarget | null
    execute(key: string): Promise<GeneralReceipt>
  }>
  /** Shown when the bound target changed after drafting. */
  stale: string
  /** Shown when the review cannot be read. */
  unavailable: string
  execute(
    ctx: GeneralTransactionContext,
    payload: A,
    key: string,
  ): Promise<GeneralReceipt>
}

export const conflict = (message: string) =>
  new TRPCError({ code: "CONFLICT", message })
const currency = (ctx: GeneralTransactionContext) =>
  ctx.tenantContext.activeStore?.currencyCode ??
  ctx.tenantContext.tenant.currencyCode

/**
 * With Finance set up, every drafted payment names an available account that
 * takes its method, so the money shows up in that account's balance.
 */
export async function paymentAccountName(
  ctx: GeneralTransactionContext,
  payment: { moneyAccountId?: string; method: OrderPaymentMethod },
) {
  const { book, accounts } = await listOrderPaymentAccounts(ctx.db, {
    tenantId: requireGeneralScope(ctx).tenantId,
    currencyCode: currency(ctx),
  })
  if (!book) {
    if (payment.moneyAccountId)
      throw conflict("Set up Finance before choosing a receiving account.")
    return null
  }
  const method = ORDER_PAYMENT_METHOD_LABELS[payment.method]
  if (!payment.moneyAccountId) {
    const eligible = accounts.filter(
      (account) =>
        !account.paused && account.paymentMethods.includes(payment.method),
    )
    const [only] = eligible
    if (eligible.length === 1 && only)
      throw conflict(
        `Include moneyAccountId ${only.id}: ${only.name} is the only available account that takes ${method} payments. Tell the user it goes into ${only.name}.`,
      )
    if (eligible.length)
      throw conflict(
        `Ask which account received this ${method} payment (${eligible.map((account) => account.name).join(", ")}), then include it.`,
      )
    throw conflict(
      `No available account takes ${method} payments. An owner or admin can set one up in Finance.`,
    )
  }
  const account = accounts.find((row) => row.id === payment.moneyAccountId)
  if (!account)
    throw conflict("Choose an active receiving account from this business.")
  if (!account.paymentMethods.includes(payment.method))
    throw conflict(
      `${account.name} doesn't take ${method} payments. Choose another account.`,
    )
  if (account.paused)
    throw conflict(
      `${account.name} is paused for new payments. Choose another account.`,
    )
  return account.name
}

async function paymentTarget(
  ctx: GeneralTransactionContext,
  action: Action<"payment_record">,
  lock: boolean,
) {
  await paymentAccountName(ctx, action)
  const scope = requireGeneralScope(ctx)
  if (lock)
    await lockGeneralPaymentOrder(ctx.db, {
      tenantId: scope.tenantId,
      storeId: scope.storeId,
      orderId: action.orderId,
    })
  const visibility = await resolveOrderScope(ctx.db, {
    tenantId: scope.tenantId,
    storeId: scope.storeId,
    activeStoreId: scope.storeId,
    userId: scope.userId,
    role: ctx.tenantContext.membership.role,
    allowedStoreIds: ctx.tenantContext.stores.map((store) => store.id),
  })
  const target = await ctx.db.commercialOrder.findFirst({
    where: { ...visibility, id: action.orderId },
    select: {
      id: true,
      orderNumber: true,
      customerName: true,
      updatedAt: true,
      amountPaidMinor: true,
      totalMinor: true,
      status: true,
      paymentStatus: true,
      _count: { select: { payments: true } },
    },
  })
  if (!target)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This order is unavailable in your current Store.",
    })
  if (target.paymentStatus === "PAID" && target._count.payments === 0)
    throw conflict("This order is already paid.")
  if (["CANCELLED", "REFUNDED"].includes(target.status))
    throw conflict("This order no longer accepts payments.")
  if (action.amountMinor > target.totalMinor - target.amountPaidMinor)
    throw conflict("Payment exceeds the remaining balance. Check the order.")
  return {
    id: target.id,
    review: {
      orderNumber: target.orderNumber,
      customerName: target.customerName,
      balanceDueMinor: target.totalMinor - target.amountPaidMinor,
    },
    revision: proposalDigest({
      ...target,
      updatedAt: target.updatedAt.toISOString(),
    }),
  }
}

/** Directory rule violations are the user's to resolve, not server faults. */
async function customerCommand<T>(operation: () => Promise<T>) {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof CustomerDirectoryError)
      throw new TRPCError({
        code: error.code === "CUSTOMER_NOT_FOUND" ? "NOT_FOUND" : "CONFLICT",
        message: error.message,
      })
    throw error
  }
}
const customerFields = ["name", "phone", "email"] as const
const fieldLabel = { name: "Name", phone: "Phone", email: "Email" }
async function customerUpdateTarget(
  ctx: GeneralTransactionContext,
  payload: Action<"customer_update">,
) {
  const scope = requireGeneralScope(ctx)
  const customer = await ctx.db.customer.findFirst({
    where: { id: payload.customerId, tenantId: scope.tenantId },
    select: { id: true, name: true, phone: true, email: true, updatedAt: true },
  })
  if (!customer)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "This customer is unavailable. Search for them first.",
    })
  const changes = customerFields.flatMap((field) => {
    const requested = payload[field]
    if (requested === undefined) return []
    const after = requested?.trim() || null
    const before = customer[field] ?? null
    return after === before ? [] : [{ field, before, after }]
  })
  if (!changes.length)
    throw conflict("These details already match the customer.")
  return {
    customer,
    changes,
    target: { id: customer.id, revision: customerRevision(customer) },
  }
}

const customerUpdate: GeneralActionAdapter<Action<"customer_update">> = {
  async validate(ctx, payload) {
    return (await customerUpdateTarget(ctx, payload)).target
  },
  async review(ctx, payload) {
    const { customer, changes, target } = await customerUpdateTarget(
      ctx,
      payload,
    )
    return {
      target,
      presentation: customerUpdatePresentation(
        customer.name,
        changes.map((change) => ({
          label: fieldLabel[change.field],
          before: change.before,
          after: change.after,
        })),
      ),
      lines: [
        customer.name,
        ...changes.map(
          (change) =>
            `${fieldLabel[change.field]}: ${change.before ?? "none"} → ${change.after ?? "removed"}`,
        ),
        "Past orders keep the customer name they were saved with.",
      ],
    }
  },
  stale: "This customer changed. Edit and review the update again.",
  unavailable:
    "This customer is unavailable or already matches. Check it before trying again.",
  async execute(ctx, payload) {
    const scope = requireGeneralScope(ctx)
    const { customer } = await customerUpdateTarget(ctx, payload)
    const { action: _, customerId, ...fields } = payload
    const result = await customerCommand(() =>
      updateCustomerInTransaction(ctx.db, {
        ...fields,
        customerId,
        tenantId: scope.tenantId,
        expectedRevision: customerRevision(customer),
      }),
    )
    return {
      kind: "customer",
      recordId: result.customer.id,
      title: "Customer updated",
      detail: `${result.customer.name} · ${result.changes.map((change) => fieldLabel[change.field].toLowerCase()).join(", ")} changed`,
    }
  },
}

const customerCreate: GeneralActionAdapter<Action<"customer_create">> = {
  validate: async () => null,
  async review(ctx, payload) {
    return {
      target: null,
      lines: generalActionSummary(payload, currency(ctx)).split("\n"),
      presentation: customerCreatePresentation(payload),
    }
  },
  stale: "This draft changed. Review it again.",
  unavailable: "This customer draft is unavailable.",
  async execute(ctx, payload) {
    const scope = requireGeneralScope(ctx)
    const { action: _, ...input } = payload
    const result = await customerCommand(() =>
      createCustomerInTransaction(ctx.db, {
        ...customerCreateSchema.parse(input),
        tenantId: scope.tenantId,
      }),
    )
    return {
      kind: "customer",
      recordId: result.id,
      title: "Customer added",
      detail: result.name,
    }
  },
}

const productCreate: GeneralActionAdapter<Action<"product_create">> = {
  // Pack prices, pack-counted stock and the picture are written out, so the
  // card is exact.
  prepare: async (ctx, payload) => {
    if (!commercePreparationEnabled())
      return {
        ...payload,
        categoryLabel: trustedProductCategoryLabel(payload.categoryKey),
      }
    const startedAt = Date.now()
    const draft = productCreateDraft(payload, currency(ctx))
    const category = prepareProductCategory(productCreatePayload(draft))
    recordPreparation({
      kind: "product",
      durationMs: Date.now() - startedAt,
      lineCount: draft.variants?.length ?? 1,
      unresolvedCount: productCreateIssues({
        ...draft,
        categoryKey: category.categoryKey,
        categoryLabel: category.categoryLabel,
      }).length,
      defaultCount: category.sellingUnits?.filter(
        (unit) => unit.quantityDefault,
      ).length,
      derivedPriceCount: category.variants?.reduce(
        (sum, row) =>
          sum +
          (row.sellingUnitPrices?.filter((price) => price.derivedFromUnit)
            .length ?? 0),
        0,
      ),
    })
    return {
      ...draft,
      categoryKey: category.categoryKey,
      categoryLabel: category.categoryLabel,
      categorySuggested: category.categorySuggested,
      categorySuggestionName: category.categorySuggestionName,
    }
  },
  // Incomplete preparation can be edited, but cannot pass the execution boundary.
  // An uploaded photo must still be this business's, finished and unattached.
  async validate(ctx, payload, lock) {
    const issue = lock ? productCreateIssues(payload)[0] : undefined
    if (issue) throw new TRPCError({ code: "BAD_REQUEST", message: issue })
    // SKUs and barcodes are unique per business. Checked on every save so the
    // editor shows the clash before Confirm, not as a failed create.
    const codes = productCreateInventoryCodes(payload)
    if (codes.sku.length || codes.barcode.length) {
      const scope = requireGeneralScope(ctx)
      const taken = await ctx.db.productUnitOffering.findFirst({
        where: {
          tenantId: scope.tenantId,
          OR: [
            ...(codes.sku.length ? [{ sku: { in: codes.sku } }] : []),
            ...(codes.barcode.length
              ? [{ barcode: { in: codes.barcode } }]
              : []),
          ],
        },
        select: { sku: true },
      })
      if (taken)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            taken.sku && codes.sku.includes(taken.sku)
              ? `SKU ${taken.sku} is already used by another item.`
              : "That barcode is already used by another item.",
        })
    }
    if (!payload.photoAssetId) return null
    const scope = requireGeneralScope(ctx)
    const photo = await ctx.db.catalogPhotoAsset.findFirst({
      where: {
        id: payload.photoAssetId,
        tenantId: scope.tenantId,
        catalogItemId: null,
        uploadedAt: { not: null },
        storagePath: { not: null },
        state: { in: ["PENDING_REVIEW", "APPROVED"] },
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    })
    if (!photo)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "This photo is no longer available. Add it again.",
      })
    return null
  },
  async review(ctx, payload) {
    return {
      target: null,
      lines: generalActionSummary(payload, currency(ctx)).split("\n"),
      presentation: productCreatePresentation(payload, currency(ctx)),
    }
  },
  stale: "This draft changed. Review it again.",
  unavailable: "This product draft is unavailable.",
  async execute(ctx, payload, key) {
    const scope = requireGeneralScope(ctx)
    const plain =
      isSimpleProductCreate(payload) &&
      !payload.illustrationId &&
      !payload.photoAssetId &&
      !payload.categoryKey
    const result = plain
      ? await createSimpleCatalogItemInTransaction(ctx.db, {
          ...catalogCreateSimpleItemSchema.parse({
            name: payload.name,
            description: payload.description,
            canonicalUnitName: payload.canonicalUnitName,
            priceMinor: payload.priceMinor,
            openingStockQuantity: payload.openingStock,
            kind: "product",
            ...(payload.usage ? { usage: payload.usage } : {}),
            storeId: scope.storeId,
            clientOperationId: key,
          }),
          storeId: scope.storeId,
          tenantId: scope.tenantId,
          actorUserId: scope.userId,
        })
      : // Packs, options and pictures use the same Catalog mapping as Setup.
        await createCatalogItemInTransaction(ctx.db, {
          ...catalogCommandForSetupEntity(key, productCreatePayload(payload), {
            actorUserId: scope.userId,
            storeId: scope.storeId,
            tenantId: scope.tenantId,
          }),
          clientOperationId: key,
          ...(payload.photoAssetId
            ? { photoAssetIds: [payload.photoAssetId] }
            : {}),
        })
    return {
      kind: "product",
      recordId: result.id,
      title: "Product added",
      detail: result.name,
    }
  },
}

export const orderCreate: GeneralActionAdapter<Action<"order_create">> = {
  // Bind each product unit's current configuration version, so a conversion
  // change after review still rejects Confirm. Catalog reads do not expose it.
  async prepare(ctx, payload) {
    if (payload.preparation) {
      const prepared = await prepareGeneralOrder(ctx, payload.preparation)
      const lines: Action<"order_create">["lines"] = prepared.lines.flatMap<
        Action<"order_create">["lines"][number]
      >((line) => {
        if (
          line.status === "resolved" &&
          line.offeringId &&
          line.unitPriceMinor !== undefined
        )
          return [
            {
              offeringId: line.offeringId,
              quantity: line.quantity,
              expectedConfigurationVersionId: line.configurationVersionId,
              ...(line.pricingPolicy === "order_total"
                ? { enteredTotalMinor: line.totalMinor }
                : { expectedFixedPriceMinor: line.unitPriceMinor }),
            },
          ]
        if (
          line.status === "order_only" &&
          line.totalMinor !== undefined &&
          line.totalMinor > 0
        )
          return [
            {
              custom: "quick_sale" as const,
              amountMinor: line.totalMinor,
              description:
                `${line.quantity} ${line.unitName ?? ""} ${line.name}`
                  .trim()
                  .slice(0, 200),
            },
          ]
        return []
      })
      for (const charge of payload.preparation.extraCharges ?? []) {
        const amountMinor = majorAmountToMinor(charge.amount)
        if (amountMinor !== null && amountMinor > 0)
          lines.push({
            custom: "additional_cost",
            amountMinor,
            description: charge.name,
          })
      }
      const native = isNativeCatalogOrder(ctx)
      const previousPayment =
        native && payload.preparation.paymentChoice !== "unpaid"
          ? payload.initialPayment
          : undefined
      const payment =
        payload.preparation.payment || previousPayment
          ? {
              ...payload.preparation.payment,
              method:
                payload.preparation.payment?.method ?? previousPayment?.method,
              moneyAccountId:
                payload.preparation.payment?.moneyAccountId ??
                previousPayment?.moneyAccountId,
            }
          : undefined
      const amountMinor = payment?.amount
        ? majorAmountToMinor(payment.amount)
        : payment?.percent !== undefined
          ? prepared.totalMinor === null
            ? null
            : percentOfTotalMinor(prepared.totalMinor, payment.percent)
          : isNativeCatalogOrder(ctx)
            ? (previousPayment?.amountMinor ??
              (payload.preparation.paymentChoice === "full"
                ? prepared.totalMinor
                : null))
            : prepared.totalMinor
      let moneyAccountId = payment?.moneyAccountId
      if (
        payment?.method &&
        amountMinor !== null &&
        amountMinor !== undefined &&
        amountMinor > 0
      ) {
        try {
          assertGeneralOrderInitialPayment(ctx)
          const { book, accounts } = await listOrderPaymentAccounts(ctx.db, {
            tenantId: requireGeneralScope(ctx).tenantId,
            currencyCode: currency(ctx),
          })
          if (book) {
            const eligible = accounts.filter(
              (account) =>
                !account.paused &&
                account.paymentMethods.includes(payment.method ?? "cash"),
            )
            if (!moneyAccountId && eligible.length === 1) {
              moneyAccountId = eligible[0]?.id
              prepared.paymentAccountSuggested = true
            }
            if (
              !moneyAccountId ||
              !eligible.some((account) => account.id === moneyAccountId)
            )
              prepared.issues.push(
                "Choose the active account that received this payment.",
              )
          } else if (moneyAccountId)
            prepared.issues.push(
              "Set up Finance before choosing a receiving account.",
            )
        } catch {
          prepared.issues.push(
            "Payment recording is unavailable for the current access or setup. Complete it through the authorized payment workflow.",
          )
        }
      }
      const returnables = prepared.returnables?.map((entry) =>
        entry.status === "resolved" && entry.catalogItemId
          ? {
              name: entry.itemName ?? entry.name,
              quantity: entry.quantity,
              catalogItemId: entry.catalogItemId,
            }
          : { name: entry.name, quantity: entry.quantity },
      )
      return {
        ...payload,
        prepared,
        lines,
        returnables,
        customerChoice:
          payload.preparation.customerChoice ?? payload.customerChoice,
        paymentChoice:
          isNativeCatalogOrder(ctx) &&
          previousPayment &&
          amountMinor === previousPayment.amountMinor &&
          prepared.totalMinor !== null
            ? amountMinor < prepared.totalMinor
              ? "partial"
              : "full"
            : (payload.preparation.paymentChoice ?? payload.paymentChoice),
        customerId:
          prepared.customer?.id ??
          (native &&
          !payload.preparation.customerName &&
          payload.preparation.customerChoice !== "walk_in"
            ? payload.customerId
            : undefined),
        customerName:
          prepared.customer?.name ??
          (native &&
          !payload.preparation.customerName &&
          payload.preparation.customerChoice !== "walk_in"
            ? payload.customerName
            : undefined),
        notes:
          payload.preparation.notes ?? (native ? payload.notes : undefined),
        fulfillNow:
          native && payload.preparation.delivered === undefined
            ? payload.fulfillNow
            : (payload.preparation.delivered &&
                !payload.preparation.stockAlreadyRecorded &&
                !payload.preparation.partialDelivery &&
                !payload.preparation.lines.some(
                  (line) => line.deliveredQuantity !== undefined,
                ) &&
                !payload.preparation.occurredAt) ||
              (payload.preparation.delivered === false ? false : undefined),
        initialPayment:
          payment?.method &&
          amountMinor !== null &&
          amountMinor !== undefined &&
          Number.isSafeInteger(amountMinor) &&
          amountMinor > 0
            ? {
                amountMinor,
                method: payment.method,
                moneyAccountId,
              }
            : undefined,
      }
    }
    const scope = requireGeneralScope(ctx)
    const lines = await Promise.all(
      payload.lines.map(async (line) => {
        if ("custom" in line || line.expectedConfigurationVersionId) return line
        const offering = await ctx.db.sellableOffering.findFirst({
          where: { id: line.offeringId, tenantId: scope.tenantId },
          select: {
            productUnitOffering: {
              select: {
                inventoryUnit: { select: { configurationVersionId: true } },
              },
            },
          },
        })
        const version =
          offering?.productUnitOffering?.inventoryUnit.configurationVersionId
        return version
          ? { ...line, expectedConfigurationVersionId: version }
          : line
      }),
    )
    return {
      ...payload,
      prepared: undefined,
      lines,
      returnables: await bindOrderReturnables(ctx, payload.returnables),
    }
  },
  async validate(ctx, payload, lock) {
    const scope = requireGeneralScope(ctx)
    const preparationIssue = [
      ...orderPreparationIssues(payload),
      ...orderReturnableIssues(payload),
    ][0]
    if (preparationIssue) {
      if (lock)
        throw new TRPCError({ code: "BAD_REQUEST", message: preparationIssue })
      return null
    }
    if (lock) {
      const error = generalOrderDescriptionError(payload)
      if (error) throw new TRPCError({ code: "BAD_REQUEST", message: error })
    }
    if (isNativeCatalogOrder(ctx)) {
      if (!lock && nativeOrderChoiceIssues(payload).length) return null
      return (await nativeCatalogOrderReview(ctx, payload, lock)).target
    }
    if (
      payload.customerId &&
      !(await ctx.db.customer.findFirst({
        where: { id: payload.customerId, tenantId: scope.tenantId },
        select: { id: true },
      }))
    )
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "Customer unavailable.",
      })
    const review = await readGeneralOrderReview(
      ctx.db,
      scope,
      payload.lines,
      currency(ctx),
    )
    if (payload.initialPayment) {
      assertGeneralOrderInitialPayment(ctx)
      await paymentAccountName(ctx, payload.initialPayment)
      if (payload.initialPayment.amountMinor > review.totalMinor)
        throw conflict("Initial payment exceeds the order total.")
    }
    for (const line of payload.lines) {
      if ("custom" in line) continue
      const offering = await ctx.db.sellableOffering.findFirst({
        where: {
          id: line.offeringId,
          tenantId: scope.tenantId,
          catalogItem: { systemRole: null },
        },
        select: { id: true },
      })
      if (!offering)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: "An offering could not be found. Search the Catalog first.",
        })
    }
    // Domain commands still validate current prices, precision, availability,
    // Terms, Finance prerequisites and plan limits on Confirm.
    return null
  },
  async review(ctx, payload) {
    const issues = [
      ...new Set([
        ...orderPreparationIssues(payload),
        ...orderReturnableIssues(payload),
        ...(isNativeCatalogOrder(ctx) ? nativeOrderChoiceIssues(payload) : []),
      ]),
    ]
    if (issues.length) {
      const rows = payload.prepared?.lines ?? []
      return {
        target: null,
        lines: [
          "Order draft",
          ...rows.map(
            (line) =>
              `${line.quantity} ${line.unitName ?? ""} ${line.name}: ${line.status.replaceAll("_", " ")}`,
          ),
          ...issues,
        ],
        presentation: {
          summary: {
            party: "Order draft",
            context: "Complete the editable fields before saving.",
          },
          sections: [
            {
              title: "Items",
              rows: rows.map((line) => ({
                label:
                  `${line.quantity} ${line.unitName ?? ""} ${line.name}`.slice(
                    0,
                    160,
                  ),
                value: line.issue ?? line.status.replaceAll("_", " "),
              })),
            },
            {
              title: "Needs review",
              rows: issues.map((value) => ({
                label: "",
                value: value.slice(0, 240),
              })),
            },
          ],
        },
      }
    }
    const scope = requireGeneralScope(ctx)
    const review = await readGeneralOrderReview(
      ctx.db,
      scope,
      payload.lines,
      currency(ctx),
    )
    if (payload.initialPayment) {
      assertGeneralOrderInitialPayment(ctx)
      await paymentAccountName(ctx, payload.initialPayment)
      if (payload.initialPayment.amountMinor > review.totalMinor)
        throw conflict("Initial payment exceeds the order total.")
    }
    if (isNativeCatalogOrder(ctx)) return nativeCatalogOrderReview(ctx, payload)
    const customer = payload.customerId
      ? await ctx.db.customer.findFirst({
          where: { id: payload.customerId, tenantId: scope.tenantId },
          select: { name: true },
        })
      : null
    const accountName = payload.initialPayment?.moneyAccountId
      ? await paymentAccountName(ctx, payload.initialPayment)
      : undefined
    const descriptionError = generalOrderDescriptionError(payload)
    const customerName = customer?.name ?? payload.customerName ?? "Walk-in"
    const returnables = await orderReturnablesReview(ctx, payload, customerName)
    return {
      target: null,
      ...(descriptionError ? { question: descriptionError } : {}),
      presentation: saleReviewPresentation({
        returnables: orderReturnablesSection(returnables, customerName),
        rows: review.rows,
        totalMinor: review.totalMinor,
        currencyCode: currency(ctx),
        customerName: customer?.name ?? payload.customerName ?? "Walk-in",
        notes:
          [
            payload.notes,
            payload.fulfillNow
              ? "Records delivery and deducts product stock from this Store."
              : undefined,
            payload.prepared?.paymentAccountSuggested
              ? "Receiving account suggested from the only available account for this payment method; editable before saving."
              : undefined,
          ]
            .filter(Boolean)
            .join("\n") || undefined,
        payment: payload.initialPayment
          ? {
              amountMinor: payload.initialPayment.amountMinor,
              method: payload.initialPayment.method,
              accountName,
              note: payload.initialPayment.note,
            }
          : undefined,
      }),
      lines: [
        ...review.lines,
        `Total: ${generalMoney(review.totalMinor, currency(ctx))}`,
        `Customer: ${customer?.name ?? payload.customerName ?? "Walk-in"}`,
        ...(payload.initialPayment
          ? [
              `Record received: ${generalMoney(payload.initialPayment.amountMinor, currency(ctx))} · ${payload.initialPayment.method.replaceAll("_", " ")}`,
              ...(payload.initialPayment.moneyAccountId
                ? [
                    `Received into: ${await paymentAccountName(ctx, payload.initialPayment)}`,
                  ]
                : []),
              `Remaining balance: ${generalMoney(review.totalMinor - payload.initialPayment.amountMinor, currency(ctx))}`,
              ...(payload.initialPayment.note
                ? [`Payment note: ${payload.initialPayment.note}`]
                : []),
              "Creates the order and records this payment together. No bank transfer or card charge is initiated.",
            ]
          : [
              `Remaining balance: ${generalMoney(review.totalMinor, currency(ctx))} · no payment recorded`,
            ]),
        ...returnables.map((row) => row.line),
        ...(payload.notes ? [payload.notes] : []),
      ],
    }
  },
  stale: "This draft changed. Review it again.",
  unavailable:
    "Sale details changed or are unavailable. Edit quantities and save again, or use the sale form.",
  async execute(ctx, payload, key) {
    if (payload.initialPayment) assertGeneralOrderInitialPayment(ctx)
    return executeCanonicalOrder(ctx, payload, key)
  },
}

const simpleSaleOrderSchema = generalOrderActionSchema
  .omit({
    notes: true,
    preparation: true,
    prepared: true,
    fulfillNow: true,
    customerName: true,
  })
  .extend({
    lines: z.tuple([
      orderCustomLine.extend({
        custom: z.literal("quick_sale"),
        description: z.string().trim().min(1).max(200),
      }),
    ]),
    initialPayment: generalOrderActionSchema.shape.initialPayment
      .unwrap()
      .omit({ note: true })
      .extend({
        moneyAccountId: z.string().trim().min(1).max(128),
        method: z.enum(["cash", "bank_transfer"]),
      })
      .strict(),
  })
  .strict()
  .refine(
    (payload) =>
      payload.initialPayment.amountMinor <= payload.lines[0].amountMinor,
  )

/** Internal exact simple-sale composition, not an adapter/tool for standalone order payloads. */
export async function executeSimpleSaleOrder(
  ctx: GeneralTransactionContext,
  input: unknown,
  key: string,
) {
  assertGeneralCompositeDependency(ctx, "sale_record", "order_create")
  assertGeneralCompositeDependency(ctx, "sale_record", "payment_record")
  const parsed = simpleSaleOrderSchema.safeParse(input)
  if (!parsed.success) throw conflict("Review the exact simple sale again.")
  return executeCanonicalOrder(ctx, parsed.data, key)
}

async function executeCanonicalOrder(
  ctx: GeneralTransactionContext,
  payload: Action<"order_create">,
  key: string,
): Promise<GeneralReceipt> {
  const scope = requireGeneralScope(ctx)
  const descriptionError = generalOrderDescriptionError(payload)
  if (descriptionError)
    throw new TRPCError({ code: "BAD_REQUEST", message: descriptionError })
  const {
    action: _,
    preparation: _preparation,
    prepared: _prepared,
    customerChoice: _customerChoice,
    paymentChoice: _paymentChoice,
    returnables,
    ...input
  } = payload
  const issued = (returnables ?? []).map((entry) => {
    if (!entry.catalogItemId)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `${entry.quantity} ${entry.name}: choose a Returnable item, or add one first.`,
      })
    return { catalogItemId: entry.catalogItemId, quantity: entry.quantity }
  })
  const customer = payload.customerId
    ? await ctx.db.customer.findFirst({
        where: { id: payload.customerId, tenantId: scope.tenantId },
        select: { name: true, phone: true, email: true },
      })
    : null
  if (payload.customerId && !customer) throw conflict("Customer unavailable.")
  const result = await createCommercialOrderInTransaction(ctx.db, {
    ...commercialOrderCreateSchema.parse({
      ...input,
      ...(customer
        ? {
            customerName: customer.name,
            customerPhone: customer.phone ?? undefined,
            customerEmail: customer.email ?? undefined,
          }
        : {}),
      ...(payload.initialPayment
        ? {
            initialPayment: {
              ...payload.initialPayment,
              clientPaymentId: `${key}:initial`,
            },
          }
        : {}),
      storeId: scope.storeId,
      clientOrderId: key,
      schemaVersion: 1,
      ...(issued.length ? { returnables: issued } : {}),
    }),
    ...(issued.length ? { returnablesSource: "assistant" as const } : {}),
    storeId: scope.storeId,
    tenantId: scope.tenantId,
    actorUserId: scope.userId,
  })
  return {
    kind: "order",
    recordId: result.id,
    orderId: result.id,
    title: "Order created",
    detail: `${result.orderNumber} · total ${generalMoney(result.totalMinor, currency(ctx))} · received ${generalMoney(result.amountPaidMinor, currency(ctx))} · remaining ${generalMoney(result.balanceDueMinor, currency(ctx))}${(returnables ?? []).map((entry) => ` · ${returnableCount(entry.quantity, entry.name)} to come back`).join("")}`,
  }
}

const paymentRecord: GeneralActionAdapter<Action<"payment_record">> = {
  async validate(ctx, payload, lock) {
    const { id, revision } = await paymentTarget(ctx, payload, lock)
    if (payload.receiptAttachmentId)
      // Only a file this person sent in this chat, still stored.
      await orderAttachmentAdd.validate(ctx, {
        action: "order_attachment_add",
        orderId: payload.orderId,
        attachmentId: payload.receiptAttachmentId,
      })
    return { id, revision }
  },
  async review(ctx, payload) {
    const target = await paymentTarget(ctx, payload, false)
    return {
      target: { id: target.id, revision: target.revision },
      lines: [
        `${target.review.customerName || "Walk-in customer"} · ${target.review.orderNumber}`,
        `${generalMoney(payload.amountMinor, currency(ctx))} · ${payload.method.replaceAll("_", " ")}`,
        ...(payload.moneyAccountId
          ? [`Received into: ${await paymentAccountName(ctx, payload)}`]
          : []),
        `Balance after: ${generalMoney(target.review.balanceDueMinor - payload.amountMinor, currency(ctx))}`,
        ...(payload.note ? [payload.note] : []),
      ],
    }
  },
  stale: "This order changed. Edit and review the payment again.",
  unavailable:
    "This order is unavailable or no longer accepts this payment. Check it before trying again.",
  async execute(ctx, payload, key) {
    const scope = requireGeneralScope(ctx)
    const { action: _, receiptAttachmentId, ...input } = payload
    const result = await recordCommercialOrderPaymentInTransaction(ctx.db, {
      ...commercialOrderPaymentSchema.parse({
        ...input,
        clientPaymentId: key,
      }),
      tenantId: scope.tenantId,
      actorUserId: scope.userId,
    })
    if (receiptAttachmentId)
      // The receipt the payment was read from joins the order's Notes & photos.
      await orderAttachmentAdd.execute(
        ctx,
        {
          action: "order_attachment_add",
          orderId: payload.orderId,
          attachmentId: receiptAttachmentId,
          note: "Payment receipt",
        },
        `${key}:receipt`,
      )
    return {
      kind: "payment",
      recordId: result.id,
      orderId: payload.orderId,
      title: "Payment recorded",
      detail: `${generalMoney(payload.amountMinor, currency(ctx))} · ${payload.method.replaceAll("_", " ")} · remaining ${generalMoney(result.balanceDueMinor, currency(ctx))}`,
    }
  },
}

const adapters: {
  [Name in GeneralActionName]: GeneralActionAdapter<Action<Name>>
} = {
  payment_links_create: paymentLinksCreate,
  customer_receipt: customerReceipt,
  money_movement: moneyMovement,
  money_transfer_simple: simpleTransferRecord,
  expense_record_simple: simpleExpenseRecord,
  money_in_record: simpleMoneyInRecord,
  money_account_create: moneyAccountCreateRecord,
  money_payment_out: paymentOutRecord,
  cash_count_record: cashCountRecord,
  expense_record: expenseRecord,
  bill_payment: billPayment,
  purchase_record: purchaseRecord,
  shipment_create: shipmentCreate,
  shipment_receive: shipmentReceive,
  shipment_cost_adjust: shipmentCostAdjust,
  purchase_register: purchaseRegister,
  purchase_recognize: purchaseRecognize,
  supplier_create: supplierCreate,
  purchase_recognition_reverse: purchaseRecognitionReverse,
  staff_invitation: staffInvitation,
  staff_status: staffStatus,
  staff_removal: staffRemoval,
  staff_access: staffAccess,
  service_intake: serviceIntake,
  service_job_assign: serviceWorkLifecycle,
  service_job_reschedule: serviceWorkLifecycle,
  service_job_line_transition: serviceWorkLifecycle,
  commerce_quote_approve: quoteApprovalDecision,
  commerce_quote_reject: quoteApprovalDecision,
  service_work_rework: serviceWorkCompletion,
  service_work_handoff: serviceWorkCompletion,
  service_work_note: serviceWorkRecords,
  service_work_exception: serviceWorkRecords,
  service_message_share: serviceMessageShare,
  supplier_entry_reverse: supplierEntryReverse,
  supplier_opening: supplierOpening,
  purchase_payment_reverse: purchasePaymentReverse,
  supplier_allocation_release: supplierAllocationRelease,
  supplier_advance: supplierAdvance,
  supplier_advance_allocate: supplierAdvanceAllocate,
  purchase_payment: purchasePayment,
  expense_void: billCorrection,
  bill_payment_reverse: billCorrection,
  customer_credit_apply: customerCreditApply,
  customer_allocation_release: customerAllocationRelease,
  held_credit_refund: heldCreditRefund,
  product_line_return: productLineReturn,
  product_line_fulfill: productLineFulfill,
  product_batch_fulfill: productBatchFulfill,
  service_line_authorize: serviceLineAction,
  service_line_fulfill: serviceLineAction,
  stock_receive: stockReceive,
  order_cancel: orderCancel,
  order_metadata_update: orderMetadataUpdate,
  order_replace: orderReplace,
  order_attachment_add: orderAttachmentAdd,
  returnable_movement_record: returnableMovementRecord,
  sale_record: simpleSaleRecord,
  inventory_closeout_create: closeoutCreate,
  inventory_closeout_finalize: closeoutFinalize,
  stock_transfer_dispatch: stockTransferDispatch,
  stock_transfer_receive: stockTransferReceive,
  stock_transfer_cancel: stockTransferCancel,
  stock_custody_move: stockCustodyMove,
  stock_package_transform: stockPackageTransform,
  stock_adjust: stockAdjust,
  stock_correct: stockCorrect,
  stock_count_create: stockCountCreate,
  stock_count_finalize: stockCountFinalize,
  customer_create: customerCreate,
  product_create: productCreate,
  order_create: orderCreate,
  payment_record: paymentRecord,
  customer_update: customerUpdate,
  product_unit_configuration_draft: productUnitConfigurationDraft,
  product_unit_configuration_publish: productUnitConfigurationPublish,
  product_availability_update: productAvailabilityUpdate,
  store_settings_update: storeSettingsUpdate,
  storefront_design_generate: storefrontDesignAdapters.generate,
  storefront_design_accept: storefrontDesignAdapters.accept,
  catalog_archive: catalogArchive,
  product_price_update: productPriceUpdate,
  product_details_update: productDetailsUpdate,
  product_identifiers_update: productIdentifiersUpdate,
}
export function generalActionAdapter<A extends GeneralAction>(payload: A) {
  return adapters[payload.action] as unknown as GeneralActionAdapter<A>
}
export function sameTarget(
  target: ProposalTarget | null,
  row: { targetRecordId: string | null; targetRevision: string | null },
) {
  return (
    (target?.id ?? null) === row.targetRecordId &&
    (target?.revision ?? null) === row.targetRevision
  )
}
