import { createHash, randomUUID } from "node:crypto"

import {
  addExactDecimals,
  compareExactDecimals,
  multiplyExactDecimals,
  parseExactDecimal,
  subtractExactDecimals,
} from "@ewatrade/utils/exact-decimal"

import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import {
  CatalogRecordStatus,
  CommercialPaymentMethod,
  MembershipStatus,
  OfferingPricingPolicy,
  OrderStatus,
  PaymentStatus,
  SellableOfferingKind,
  ServiceEvidenceAuditAction,
  ServiceEvidenceMediaType,
  ServiceEvidencePurpose,
  ServiceEvidenceUploadStatus,
  ServiceEvidenceVisibility,
  ServiceExceptionOutcome,
  ServiceExceptionType,
  ServiceIntakeStatus,
  ServiceJobLineStatus,
  ServiceLevel,
  ServiceNotificationChannel,
  ServiceNotificationIntentStatus,
  ServicePriority,
  ServiceSurchargeType,
  ServiceWorkEventType,
  ServiceWorkPolicy,
  WorkAuthorizationPolicy,
  WorkAuthorizationStatus,
} from "../../generated/prisma/enums"
import { assertAttachmentEntitlement } from "./attachment-entitlement"
import { CatalogError } from "./catalog"
import {
  isCommercialOrderFulfillmentAllowed,
  readCommercialOrderLinesComplete,
} from "./commercial-order-completion"
import { creditCancelledServiceWorkInTransaction } from "./commercial-order-credits"
import { createCommercialOrderInTransaction } from "./commercial-orders"
import {
  type CommercialPaymentMethodValue,
  effectiveCommercialAmountPaid,
  recordCommercialOrderPaymentInTransaction,
} from "./commercial-payments"
import {
  lockCommerceFinancialContext,
  lockCommerceFinancialOrder,
} from "./customer-ledger/commerce-locks"
import {
  type ListSortKey,
  buildScopedListCursorWhere,
  buildScopedListPageWhere,
} from "./list-sort"
import { runInOwnTransaction } from "./own-transaction"
import {
  cancelOutstandingDueReminders,
  replaceDueReminder,
} from "./service-due-reminders"
import { resolveServiceIntakeCustomer } from "./service-intake-customer"
import { calculateServiceChargeMinor } from "./service-settings"
import {
  DEFAULT_SERVICE_WORK_QUEUE_ID_DIRECTION,
  DEFAULT_SERVICE_WORK_QUEUE_SORT,
} from "./service-work-sort"

export type ServiceIntakeLineInput = {
  approvedQuotePriceMinor?: number
  expectedFixedPriceMinor?: number
  offeringId: string
  quantity: string
}

export type CreateServiceIntakeInput = {
  actorUserId: string
  clientIntakeId: string
  conditionNote?: string
  customerId?: string
  saveNewCustomer?: boolean
  customerEmail?: string
  customerName?: string
  customerPhone?: string
  dueCommitmentAt?: Date
  instructions?: string
  lines: ServiceIntakeLineInput[]
  initialPaymentMethod?: CommercialPaymentMethodValue
  initialPaymentMinor?: number
  /** Where the initial payment lands; part of the replay payload, not stored on the Intake. */
  initialPaymentMoneyAccountId?: string
  initialPaymentReference?: string
  notificationChannel?: "sms" | "whatsapp"
  priority?: "normal" | "urgent"
  requestedAssigneeId?: string
  requestedAt?: Date
  schemaVersion: number
  serviceLevel?: "express" | "standard"
  storeId: string
  tenantId: string
}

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

function hash(value: unknown) {
  return createHash("sha256").update(stableJson(value)).digest("hex")
}

/** Stable review freshness uses the same canonical serialization as Intake replay. */
export function serviceIntakeReviewRevision(value: unknown) {
  return hash(value)
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue
}

function assertSchemaVersion(version: number) {
  if (version !== 1) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "CLIENT_SCHEMA_UNSUPPORTED: Service Operations require schema version 1.",
    )
  }
}

const jobGraph = {
  assignments: { orderBy: { assignedAt: "asc" } },
  commercialOrder: {
    include: {
      payments: { orderBy: { recordedAt: "asc" } },
      storefrontOrderRequest: { select: { fulfilment: true } },
    },
  },
  dueCommitments: { orderBy: { effectiveAt: "asc" } },
  evidence: { orderBy: { createdAt: "asc" } },
  events: { orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }] },
  exceptions: { orderBy: { occurredAt: "asc" } },
  lines: {
    include: { commercialOrderLine: { include: { snapshot: true } } },
    orderBy: { createdAt: "asc" },
  },
  intake: {
    select: { notificationChannel: true },
  },
  notes: { orderBy: { createdAt: "asc" } },
  notificationIntents: {
    include: {
      deliveryAttempts: { orderBy: { attemptedAt: "asc" } },
      manualShares: { orderBy: { sharedAt: "asc" } },
    },
    orderBy: { createdAt: "asc" },
  },
} satisfies Prisma.ServiceJobInclude

type JobGraph = Prisma.ServiceJobGetPayload<{ include: typeof jobGraph }>

/**
 * List rows skip the activity history and customer message log (the job sheet
 * reads those with getServiceJob). The hand-over event stays so `handoff` still
 * says how the job reached the customer. Notes, photos and problems stay: the
 * mobile app shows a cached row while the job loads and when offline.
 */
const jobListGraph = {
  ...jobGraph,
  events: {
    orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }],
    where: { type: ServiceWorkEventType.REMOTE_HANDOFF },
  },
  notificationIntents: {
    include: {
      deliveryAttempts: { orderBy: { attemptedAt: "asc" } },
      manualShares: { orderBy: { sharedAt: "asc" } },
    },
    orderBy: { createdAt: "asc" },
    take: 0,
  },
} satisfies Prisma.ServiceJobInclude

function derivedJobSummary(lines: Array<{ status: ServiceJobLineStatus }>) {
  if (lines.length === 0) return "cancelled" as const
  const statuses = lines.map((line) => line.status)
  if (statuses.every((status) => status === ServiceJobLineStatus.CANCELLED)) {
    return "cancelled" as const
  }
  if (
    statuses.every(
      (status) =>
        status === ServiceJobLineStatus.COMPLETED ||
        status === ServiceJobLineStatus.CANCELLED,
    )
  ) {
    return "completed" as const
  }
  const readyOrCompleted = statuses.filter(
    (status) =>
      status === ServiceJobLineStatus.READY_FOR_HANDOFF ||
      status === ServiceJobLineStatus.COMPLETED,
  ).length
  const unfinished = statuses.filter(
    (status) =>
      status !== ServiceJobLineStatus.CANCELLED &&
      status !== ServiceJobLineStatus.COMPLETED &&
      status !== ServiceJobLineStatus.READY_FOR_HANDOFF,
  ).length
  if (readyOrCompleted > 0 && unfinished > 0) return "partially_ready" as const
  if (readyOrCompleted > 0 && unfinished === 0) {
    return "ready_for_handoff" as const
  }
  if (statuses.some((status) => status === ServiceJobLineStatus.BLOCKED)) {
    return "blocked" as const
  }
  if (statuses.some((status) => status === ServiceJobLineStatus.IN_PROGRESS)) {
    return "in_progress" as const
  }
  return "queued" as const
}

function customerMilestone(summary: ReturnType<typeof derivedJobSummary>) {
  if (summary === "queued") return "received" as const
  if (summary === "in_progress") return "work_started" as const
  if (summary === "blocked") return "update_available" as const
  if (summary === "partially_ready") return "partially_ready" as const
  if (summary === "ready_for_handoff") return "ready" as const
  if (summary === "completed") return "completed" as const
  return "cancelled" as const
}

/** The recorded hand-over; older sign-off completions carry no method. */
function serializeHandoff(job: JobGraph) {
  if (!job.handedOffAt) return null
  const event = job.events.find(
    (entry) => entry.type === ServiceWorkEventType.REMOTE_HANDOFF,
  )
  const payload =
    event?.payload && typeof event.payload === "object"
      ? (event.payload as Record<string, unknown>)
      : {}
  return {
    at: job.handedOffAt,
    balanceOwedMinor:
      typeof payload.balanceOwedMinor === "number"
        ? payload.balanceOwedMinor
        : 0,
    byUserId: job.handedOffByUserId,
    /** Filled by getServiceJob; list reads skip the name lookup. */
    byName: null as string | null,
    method:
      payload.method === "delivered" || payload.method === "collected"
        ? payload.method
        : null,
  }
}

function serializeJob(job: JobGraph) {
  const summary = derivedJobSummary(job.lines)
  const currentDue = [...job.dueCommitments]
    .reverse()
    .find((commitment) => !commitment.supersededAt)
  const amountPaidMinor = effectiveCommercialAmountPaid({
    amountPaidMinor: job.commercialOrder.amountPaidMinor,
    paymentCount: job.commercialOrder.payments.length,
    paymentStatus: job.commercialOrder.paymentStatus,
    totalMinor: job.commercialOrder.totalMinor,
  })
  return {
    assignments: job.assignments.map((assignment) => ({
      assignedAt: assignment.assignedAt,
      assignedUserId: assignment.assignedUserId,
      endedAt: assignment.endedAt,
      id: assignment.id,
      previousUserId: assignment.previousUserId,
      reason: assignment.reason,
    })),
    commercialOrderId: job.commercialOrderId,
    completedAt: job.completedAt,
    currencyCode: job.commercialOrder.currencyCode,
    amountPaidMinor,
    balanceDueMinor: Math.max(
      0,
      job.commercialOrder.totalMinor - amountPaidMinor,
    ),
    /** Paid above what the order now charges (cancelled work), to give back. */
    refundableMinor: Math.max(
      0,
      amountPaidMinor - job.commercialOrder.totalMinor,
    ),
    createdAt: job.createdAt,
    currentAssigneeUserId: job.currentAssigneeUserId,
    customerName: job.commercialOrder.customerName,
    customerMilestone: customerMilestone(summary),
    /** The customer asked for delivery when ordering online. */
    deliveryApplies:
      job.commercialOrder.storefrontOrderRequest?.fulfilment === "DELIVERY",
    dueCommitmentAt: currentDue?.promisedAt ?? null,
    dueHistory: job.dueCommitments.map((commitment) => ({
      effectiveAt: commitment.effectiveAt,
      id: commitment.id,
      previousPromisedAt: commitment.previousPromisedAt,
      promisedAt: commitment.promisedAt,
      reason: commitment.reason,
      supersededAt: commitment.supersededAt,
    })),
    events: job.events.map((event) => ({
      id: event.id,
      type: event.type,
      lineId: event.serviceJobLineId,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      reason: event.reason,
      effectiveAt: event.effectiveAt,
      createdAt: event.createdAt,
    })),
    evidence: job.evidence.map((evidence) => ({
      capturedAt: evidence.capturedAt,
      contentType: evidence.contentType,
      /** Passed the trusted safety check, so tracking rules allow sharing it. */
      customerSafe: Boolean(
        evidence.safePublicAssetId && evidence.safetyMetadata,
      ),
      failureReason: evidence.failureReason,
      /** Uploaded private bytes the team can open. */
      hasFile:
        evidence.uploadStatus === ServiceEvidenceUploadStatus.AVAILABLE &&
        Boolean(evidence.storagePath),
      id: evidence.id,
      label: evidence.label,
      mediaType: evidence.mediaType,
      purpose: evidence.purpose,
      publishedAt: evidence.publishedAt,
      uploadStatus: evidence.uploadStatus,
      visibility: evidence.visibility,
    })),
    exceptions: job.exceptions.map((exception) => ({
      description: exception.description,
      id: exception.id,
      lineId: exception.serviceJobLineId,
      occurredAt: exception.occurredAt,
      outcome: exception.outcome,
      type: exception.type,
    })),
    id: job.id,
    handedOffAt: job.handedOffAt,
    handoff: serializeHandoff(job),
    handoffNote: job.handoffNote,
    lines: job.lines.map((line) => ({
      allocatedQuantity: line.allocatedQuantity.toString(),
      authorizationPolicy: line.authorizationPolicy,
      authorizationStatus: line.authorizationStatus,
      catalogItemName:
        line.commercialOrderLine.snapshot?.catalogItemName ?? "Service",
      commercialOrderLineId: line.commercialOrderLineId,
      completedAt: line.completedAt,
      id: line.id,
      offeringName:
        line.commercialOrderLine.snapshot?.offeringName ?? "Service",
      optionSelections:
        line.commercialOrderLine.snapshot?.optionSelections ?? [],
      revision: line.revision,
      status: line.status,
      variantName: line.commercialOrderLine.snapshot?.variantName ?? "Service",
    })),
    orderNumber: job.commercialOrder.orderNumber,
    orderTotalMinor: job.commercialOrder.totalMinor,
    paymentStatus: job.commercialOrder.paymentStatus,
    payments: job.commercialOrder.payments.map((payment) => ({
      amountMinor: payment.amountMinor,
      id: payment.id,
      method: payment.method,
      recordedAt: payment.recordedAt,
      reference: payment.reference,
      type: payment.type,
    })),
    priority:
      job.priority === ServicePriority.URGENT
        ? ("urgent" as const)
        : ("normal" as const),
    revision: job.revision,
    serviceChargeMinor: job.commercialOrder.serviceChargeMinor,
    notificationIntents: job.notificationIntents.map((intent) => ({
      channel: intent.channel,
      createdAt: intent.createdAt,
      deliveryAttempts: intent.deliveryAttempts.map((attempt) => ({
        attemptedAt: attempt.attemptedAt,
        failureMessage: attempt.failureMessage,
        id: attempt.id,
        providerKey: attempt.providerKey,
        status: attempt.status,
      })),
      id: intent.id,
      manualShares: intent.manualShares.map((share) => ({
        channel: share.channel,
        id: share.id,
        sharedAt: share.sharedAt,
      })),
      renderedMessage: intent.renderedMessage,
      scheduledFor: intent.scheduledFor,
      status: intent.status,
      templatePurpose: intent.templatePurpose,
    })),
    notes: job.notes.map((note) => ({
      body: note.body,
      createdAt: note.createdAt,
      id: note.id,
      lineId: note.serviceJobLineId,
    })),
    storeId: job.storeId,
    summary,
  }
}

async function loadJob(
  db: Prisma.TransactionClient | PrismaClient,
  input: { jobId: string; tenantId: string },
) {
  const job = await db.serviceJob.findFirst({
    include: jobGraph,
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job) {
    throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Service Job not found.")
  }
  return job
}

async function assertActiveAssignee(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; userId: string },
) {
  const membership = await tx.membership.findFirst({
    where: {
      status: MembershipStatus.ACTIVE,
      tenantId: input.tenantId,
      userId: input.userId,
    },
  })
  if (!membership) {
    throw new CatalogError(
      "INVALID_ASSIGNEE",
      "Assignee must be an active member of this business.",
    )
  }
}

function commercialPaymentMethod(value?: CommercialPaymentMethodValue) {
  if (value === "bank_transfer") return CommercialPaymentMethod.BANK_TRANSFER
  if (value === "card") return CommercialPaymentMethod.CARD
  if (value === "pos") return CommercialPaymentMethod.POS
  if (value === "other") return CommercialPaymentMethod.OTHER
  if (value === "cash") return CommercialPaymentMethod.CASH
  return null
}

function serviceNotificationChannel(value?: "sms" | "whatsapp") {
  if (value === "whatsapp") return ServiceNotificationChannel.WHATSAPP
  if (value === "sms") return ServiceNotificationChannel.SMS
  return null
}

/** Canonical read-only preparation shared by Intake review and persistence. */
export async function prepareServiceIntakeInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateServiceIntakeInput,
) {
  assertSchemaVersion(input.schemaVersion)
  if (!input.lines.length || input.lines.length > 100)
    throw new CatalogError(
      "INVALID_ORDER",
      "Choose between 1 and 100 Service lines.",
    )
  const store = await tx.store.findFirst({
    where: { id: input.storeId, tenantId: input.tenantId },
  })
  if (!store) throw new CatalogError("STORE_NOT_FOUND", "Store not found.")
  const offerings = await tx.sellableOffering.findMany({
    include: {
      serviceOffering: true,
      catalogItem: true,
      variant: true,
      storeAvailability: { where: { storeId: input.storeId } },
    },
    where: {
      id: { in: input.lines.map((line) => line.offeringId) },
      kind: SellableOfferingKind.SERVICE,
      catalogItem: { systemRole: null, status: CatalogRecordStatus.ACTIVE },
      variant: { status: CatalogRecordStatus.ACTIVE },
      status: CatalogRecordStatus.ACTIVE,
      tenantId: input.tenantId,
    },
  })
  if (
    offerings.length !==
      new Set(input.lines.map((line) => line.offeringId)).size ||
    offerings.some(
      (offering) =>
        !offering.serviceOffering ||
        !offering.storeAvailability[0]?.isAvailable,
    )
  ) {
    throw new CatalogError(
      "OFFERING_UNAVAILABLE",
      "Service Intake contains an unavailable Offering.",
    )
  }
  const scaleByOffering = new Map(
    offerings.map((offering) => [
      offering.id,
      offering.serviceOffering?.quantityScale ?? 0,
    ]),
  )
  const offeringById = new Map(
    offerings.map((offering) => [offering.id, offering]),
  )
  let subtotalMinor = 0
  const resolvedLines: Array<{
    offeringId: string
    offeringName: string
    itemName: string
    variantName: string
    quantity: ReturnType<typeof parseExactDecimal>
    unitPriceMinor: number
    totalMinor: number
    workPolicy: ServiceWorkPolicy
    authorizationPolicy: WorkAuthorizationPolicy
  }> = []
  for (const line of input.lines) {
    const quantity = parseExactDecimal(line.quantity, {
      allowZero: false,
      maxScale: scaleByOffering.get(line.offeringId) ?? 0,
    })
    const offering = offeringById.get(line.offeringId)
    if (!offering?.serviceOffering) {
      throw new CatalogError(
        "OFFERING_UNAVAILABLE",
        "Service Intake contains an unavailable Offering.",
      )
    }
    const unitPriceMinor =
      offering.pricingPolicy === OfferingPricingPolicy.FIXED
        ? offering.fixedPriceMinor
        : line.approvedQuotePriceMinor
    if (unitPriceMinor === null || unitPriceMinor === undefined) {
      throw new CatalogError(
        "INVALID_ORDER",
        "Every Service Intake line needs a fixed or approved quote price.",
      )
    }
    if (
      line.expectedFixedPriceMinor !== undefined &&
      line.expectedFixedPriceMinor !== offering.fixedPriceMinor
    ) {
      throw new CatalogError(
        "OFFERING_UNAVAILABLE",
        "A Service price changed before Intake confirmation.",
      )
    }
    const lineTotal = multiplyExactDecimals(String(unitPriceMinor), quantity)
    if (!/^\d+$/.test(lineTotal)) {
      throw new CatalogError(
        "INVALID_ORDER",
        "Service line total must be a whole minor currency amount.",
      )
    }
    subtotalMinor += Number(lineTotal)
    if (!Number.isSafeInteger(subtotalMinor))
      throw new CatalogError("INVALID_ORDER", "Service total is too large.")
    resolvedLines.push({
      offeringId: offering.id,
      offeringName: offering.name,
      itemName: offering.catalogItem.name,
      variantName: offering.variant.name,
      quantity,
      unitPriceMinor,
      totalMinor: Number(lineTotal),
      workPolicy: offering.serviceOffering.workPolicy,
      authorizationPolicy: offering.serviceOffering.authorizationPolicy,
    })
  }
  const settings = await tx.serviceStoreSettings.findUnique({
    where: { storeId: store.id },
  })
  const isExpress = input.serviceLevel === "express"
  if (isExpress && !settings?.expressEnabled) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "Express service is not enabled for this Store.",
    )
  }
  let serviceChargeMinor = 0
  let serviceLevelSnapshot: Prisma.InputJsonValue | undefined
  if (isExpress) {
    if (!settings) {
      throw new CatalogError(
        "INVALID_SERVICE_TRANSITION",
        "Express service is not configured for this Store.",
      )
    }
    serviceChargeMinor = calculateServiceChargeMinor({
      subtotalMinor,
      surchargeType:
        settings.expressSurchargeType === ServiceSurchargeType.FIXED
          ? "fixed"
          : "percentage",
      surchargeValue: settings.expressSurchargeValue,
    })
    serviceLevelSnapshot = json({
      label: settings.expressLabel,
      surchargeType:
        settings.expressSurchargeType === ServiceSurchargeType.FIXED
          ? "fixed"
          : "percentage",
      surchargeValue: settings.expressSurchargeValue,
      turnaroundMinutes: settings.expressTurnaroundMinutes,
    })
  }
  const totalMinor = subtotalMinor + serviceChargeMinor
  if (!Number.isSafeInteger(totalMinor))
    throw new CatalogError("INVALID_ORDER", "Service total is too large.")
  const initialPaymentMinor = input.initialPaymentMinor ?? 0
  if (
    !Number.isSafeInteger(initialPaymentMinor) ||
    initialPaymentMinor < 0 ||
    initialPaymentMinor > totalMinor
  ) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Initial payment cannot exceed the Service Order total.",
    )
  }
  if (initialPaymentMinor > 0 && !input.initialPaymentMethod) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Choose a method for the initial payment.",
    )
  }
  if (input.notificationChannel && !input.customerPhone?.trim()) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "SMS or WhatsApp updates require a customer phone number.",
    )
  }
  const dueCommitmentAt =
    input.dueCommitmentAt ??
    (isExpress && settings?.expressTurnaroundMinutes
      ? new Date(Date.now() + settings.expressTurnaroundMinutes * 60_000)
      : undefined)
  if (input.requestedAssigneeId) {
    await assertActiveAssignee(tx, {
      tenantId: input.tenantId,
      userId: input.requestedAssigneeId,
    })
  }
  return {
    store,
    offerings,
    settings,
    resolvedLines,
    scaleByOffering,
    isExpress,
    subtotalMinor,
    serviceChargeMinor,
    serviceLevelSnapshot,
    totalMinor,
    initialPaymentMinor,
    dueCommitmentAt,
  }
}

export async function createServiceIntakeDraftInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateServiceIntakeInput,
) {
  assertSchemaVersion(input.schemaVersion)
  if (input.lines.length === 0) {
    throw new CatalogError(
      "INVALID_ORDER",
      "Service Intake requires at least one Service Offering.",
    )
  }
  const payloadHash = hash(input)

  const previous = await tx.serviceIntake.findUnique({
    include: { lines: true },
    where: {
      tenantId_clientIntakeId: {
        clientIntakeId: input.clientIntakeId,
        tenantId: input.tenantId,
      },
    },
  })
  if (previous) {
    if (previous.payloadHash !== payloadHash) {
      throw new CatalogError(
        "IDEMPOTENCY_MISMATCH",
        "This Service Intake identity was already used with different input.",
      )
    }
    return previous
  }
  const {
    scaleByOffering,
    isExpress,
    serviceChargeMinor,
    serviceLevelSnapshot,
    initialPaymentMinor,
    dueCommitmentAt,
  } = await prepareServiceIntakeInTransaction(tx, input)
  const intake = await tx.serviceIntake.create({
    data: {
      clientIntakeId: input.clientIntakeId,
      conditionNote: input.conditionNote?.trim() || null,
      createdByUserId: input.actorUserId,
      customerEmail: input.customerEmail?.trim() || null,
      customerName: input.customerName?.trim() || null,
      customerPhone: input.customerPhone?.trim() || null,
      dueCommitmentAt,
      initialPaymentMethod: commercialPaymentMethod(input.initialPaymentMethod),
      initialPaymentMinor,
      initialPaymentReference: input.initialPaymentReference?.trim() || null,
      instructions: input.instructions?.trim() || null,
      payloadHash,
      priority:
        input.priority === "urgent" || isExpress
          ? ServicePriority.URGENT
          : ServicePriority.NORMAL,
      notificationChannel: serviceNotificationChannel(
        input.notificationChannel,
      ),
      requestedAssigneeId: input.requestedAssigneeId,
      requestedAt: input.requestedAt,
      schemaVersion: input.schemaVersion,
      serviceChargeMinor,
      serviceLevel: isExpress ? ServiceLevel.EXPRESS : ServiceLevel.STANDARD,
      serviceLevelSnapshot,
      storeId: input.storeId,
      tenantId: input.tenantId,
    },
  })
  await tx.serviceIntakeLine.createMany({
    data: input.lines.map((line) => ({
      approvedQuotePriceMinor: line.approvedQuotePriceMinor,
      expectedFixedPriceMinor: line.expectedFixedPriceMinor,
      intakeId: intake.id,
      offeringId: line.offeringId,
      quantity: parseExactDecimal(line.quantity, {
        allowZero: false,
        maxScale: scaleByOffering.get(line.offeringId) ?? 0,
      }),
    })),
  })
  return tx.serviceIntake.findUniqueOrThrow({
    include: { lines: true },
    where: { id: intake.id },
  })
}

type ConfirmServiceIntakeInput = {
  actorUserId: string
  intakeId: string
  customerId?: string
  initialPaymentMoneyAccountId?: string
  schemaVersion: number
  tenantId: string
}
type PersistedServiceIntake = Prisma.ServiceIntakeGetPayload<{
  include: { lines: true }
}>

export async function confirmServiceIntakeInTransaction(
  tx: Prisma.TransactionClient,
  input: ConfirmServiceIntakeInput,
) {
  assertSchemaVersion(input.schemaVersion)
  const intake = await tx.serviceIntake.findFirst({
    include: { lines: true },
    where: { id: input.intakeId, tenantId: input.tenantId },
  })
  return confirmPersistedServiceIntakeInTransaction(tx, input, intake)
}

/** Only canonical draft/lookup results from this transaction enter this private body. */
async function confirmPersistedServiceIntakeInTransaction(
  tx: Prisma.TransactionClient,
  input: ConfirmServiceIntakeInput,
  intake: PersistedServiceIntake | null,
) {
  assertSchemaVersion(input.schemaVersion)
  if (
    !intake ||
    intake.id !== input.intakeId ||
    intake.tenantId !== input.tenantId
  ) {
    throw new CatalogError(
      "SERVICE_INTAKE_NOT_FOUND",
      "Service Intake not found.",
    )
  }
  if (intake.status === ServiceIntakeStatus.CONFIRMED) {
    if (!intake.commercialOrderId) {
      throw new CatalogError(
        "INVALID_SERVICE_TRANSITION",
        "Confirmed Service Intake is missing its Commercial Order.",
      )
    }
    const jobs = await tx.serviceJob.findMany({
      include: jobGraph,
      where: { intakeId: intake.id },
    })
    const notificationIntents = await tx.serviceNotificationIntent.findMany({
      select: { id: true },
      where: { serviceJob: { intakeId: intake.id } },
    })
    return {
      intakeId: intake.id,
      jobs: jobs.map(serializeJob),
      notificationIntentIds: notificationIntents.map((intent) => intent.id),
      orderId: intake.commercialOrderId,
    }
  }
  if (intake.status !== ServiceIntakeStatus.DRAFT) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "Only a Draft Service Intake can be confirmed.",
    )
  }
  const order = await createCommercialOrderInTransaction(tx, {
    actorUserId: input.actorUserId,
    clientOrderId: `${intake.clientIntakeId}:order`,
    customerId: input.customerId,
    customerEmail: intake.customerEmail ?? undefined,
    customerName: intake.customerName ?? undefined,
    customerPhone: intake.customerPhone ?? undefined,
    createTrackedServiceWork: false,
    lines: intake.lines.map((line) => ({
      approvedQuotePriceMinor: line.approvedQuotePriceMinor ?? undefined,
      expectedFixedPriceMinor: line.expectedFixedPriceMinor ?? undefined,
      offeringId: line.offeringId,
      quantity: line.quantity.toString(),
    })),
    notes: intake.instructions ?? undefined,
    schemaVersion: 1,
    serviceChargeMinor: intake.serviceChargeMinor,
    storeId: intake.storeId,
    tenantId: input.tenantId,
  })
  if (intake.initialPaymentMinor > 0 && intake.initialPaymentMethod) {
    await recordCommercialOrderPaymentInTransaction(tx, {
      actorUserId: input.actorUserId,
      amountMinor: intake.initialPaymentMinor,
      clientPaymentId: `${intake.clientIntakeId}:initial-payment`,
      moneyAccountId: input.initialPaymentMoneyAccountId,
      method:
        intake.initialPaymentMethod === CommercialPaymentMethod.BANK_TRANSFER
          ? "bank_transfer"
          : intake.initialPaymentMethod === CommercialPaymentMethod.CARD
            ? "card"
            : intake.initialPaymentMethod === CommercialPaymentMethod.POS
              ? "pos"
              : intake.initialPaymentMethod === CommercialPaymentMethod.OTHER
                ? "other"
                : "cash",
      orderId: order.id,
      reference: intake.initialPaymentReference ?? undefined,
      tenantId: input.tenantId,
    })
  }
  const trackedOrderLines = await tx.commercialOrderLine.findMany({
    include: {
      snapshot: true,
    },
    where: {
      orderId: order.id,
      snapshot: { serviceWorkPolicy: ServiceWorkPolicy.TRACKED },
    },
  })
  const jobs: JobGraph[] = []
  const notificationIntentIds: string[] = []
  if (trackedOrderLines.length > 0) {
    const job = await tx.serviceJob.create({
      data: {
        clientJobId: `${intake.clientIntakeId}:job:1`,
        commercialOrderId: order.id,
        createdByUserId: input.actorUserId,
        currentAssigneeUserId: intake.requestedAssigneeId,
        intakeId: intake.id,
        priority: intake.priority,
        storeId: intake.storeId,
        tenantId: input.tenantId,
      },
    })
    for (const orderLine of trackedOrderLines) {
      const policy = orderLine.snapshot?.serviceAuthorizationPolicy
      if (!policy) {
        throw new CatalogError(
          "INVALID_SERVICE_TRANSITION",
          "Tracked work is missing its Service Offering policy.",
        )
      }
      const authorizedByPayment =
        policy === WorkAuthorizationPolicy.AFTER_REQUIRED_PAYMENT &&
        intake.initialPaymentMinor >= order.totalMinor
      const status =
        policy === WorkAuthorizationPolicy.ON_ORDER_CONFIRMATION ||
        authorizedByPayment
          ? WorkAuthorizationStatus.AUTHORIZED
          : policy === WorkAuthorizationPolicy.AFTER_REQUIRED_PAYMENT
            ? WorkAuthorizationStatus.PENDING_PAYMENT
            : WorkAuthorizationStatus.PENDING_RELEASE
      const line = await tx.serviceJobLine.create({
        data: {
          allocatedQuantity: orderLine.quantity,
          allocationSnapshot: json(orderLine.snapshot),
          authorizationPolicy: policy,
          authorizationSource:
            status === WorkAuthorizationStatus.AUTHORIZED
              ? authorizedByPayment
                ? "payment"
                : "order_confirmation"
              : null,
          authorizationStatus: status,
          authorizedAt:
            status === WorkAuthorizationStatus.AUTHORIZED ? new Date() : null,
          commercialOrderLineId: orderLine.id,
          serviceJobId: job.id,
        },
      })
      await tx.serviceWorkEvent.create({
        data: {
          actorUserId: input.actorUserId,
          payload: json({
            allocatedQuantity: line.allocatedQuantity.toString(),
          }),
          serviceJobId: job.id,
          serviceJobLineId: line.id,
          source: "service_intake",
          tenantId: input.tenantId,
          type: ServiceWorkEventType.CREATED,
        },
      })
      if (status === WorkAuthorizationStatus.AUTHORIZED) {
        await tx.serviceWorkEvent.create({
          data: {
            actorUserId: input.actorUserId,
            reason: authorizedByPayment
              ? "Commercial Order payment completed"
              : undefined,
            serviceJobId: job.id,
            serviceJobLineId: line.id,
            source: authorizedByPayment
              ? "commercial_payment"
              : "service_intake",
            tenantId: input.tenantId,
            type: ServiceWorkEventType.AUTHORIZED,
          },
        })
      }
    }
    if (intake.requestedAssigneeId) {
      await tx.serviceWorkAssignment.create({
        data: {
          assignedByUserId: input.actorUserId,
          assignedUserId: intake.requestedAssigneeId,
          reason: "Assigned during Intake",
          serviceJobId: job.id,
        },
      })
    }
    if (intake.dueCommitmentAt) {
      await tx.serviceDueCommitment.create({
        data: {
          createdByUserId: input.actorUserId,
          promisedAt: intake.dueCommitmentAt,
          reason: "Committed during Intake",
          serviceJobId: job.id,
        },
      })
    }
    if (intake.dueCommitmentAt) {
      const intent = await replaceDueReminder(tx, {
        actorUserId: input.actorUserId,
        channel: intake.notificationChannel,
        customerPhone: intake.customerPhone,
        orderNumber: order.orderNumber,
        promisedAt: intake.dueCommitmentAt,
        serviceJobId: job.id,
        storeId: intake.storeId,
        tenantId: input.tenantId,
      })
      if (intent) notificationIntentIds.push(intent.id)
    }
    jobs.push(await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }))
  }
  await tx.serviceIntake.update({
    data: {
      commercialOrderId: order.id,
      confirmedAt: new Date(),
      status: ServiceIntakeStatus.CONFIRMED,
    },
    where: { id: intake.id },
  })
  return {
    intakeId: intake.id,
    jobs: jobs.map(serializeJob),
    notificationIntentIds,
    orderId: order.id,
  }
}

/** Root entry points always open exactly one bounded transaction. */
export function createServiceIntakeDraft(
  db: PrismaClient,
  input: CreateServiceIntakeInput,
) {
  return runInOwnTransaction(db, (tx) =>
    createServiceIntakeDraftInTransaction(tx, input),
  )
}
export function confirmServiceIntake(
  db: PrismaClient,
  input: Parameters<typeof confirmServiceIntakeInTransaction>[1],
) {
  return runInOwnTransaction(db, (tx) =>
    confirmServiceIntakeInTransaction(tx, input),
  )
}
export async function createAndConfirmServiceIntakeInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateServiceIntakeInput,
) {
  const draft = await createServiceIntakeDraftInTransaction(tx, input)
  const customerId =
    draft.status === ServiceIntakeStatus.CONFIRMED
      ? input.customerId
      : await resolveServiceIntakeCustomer(tx, input)
  return confirmPersistedServiceIntakeInTransaction(
    tx,
    {
      actorUserId: input.actorUserId,
      intakeId: draft.id,
      customerId,
      initialPaymentMoneyAccountId: input.initialPaymentMoneyAccountId,
      schemaVersion: input.schemaVersion,
      tenantId: input.tenantId,
    },
    draft,
  )
}
export function createAndConfirmServiceIntake(
  db: PrismaClient,
  input: CreateServiceIntakeInput,
) {
  return runInOwnTransaction(db, (tx) =>
    createAndConfirmServiceIntakeInTransaction(tx, input),
  )
}

const allowedTransitions = new Map<
  ServiceJobLineStatus,
  ServiceJobLineStatus[]
>([
  [
    ServiceJobLineStatus.QUEUED,
    [
      ServiceJobLineStatus.IN_PROGRESS,
      ServiceJobLineStatus.BLOCKED,
      ServiceJobLineStatus.READY_FOR_HANDOFF,
      ServiceJobLineStatus.CANCELLED,
    ],
  ],
  [
    ServiceJobLineStatus.IN_PROGRESS,
    [
      ServiceJobLineStatus.BLOCKED,
      ServiceJobLineStatus.READY_FOR_HANDOFF,
      ServiceJobLineStatus.CANCELLED,
    ],
  ],
  [
    ServiceJobLineStatus.BLOCKED,
    [
      ServiceJobLineStatus.QUEUED,
      ServiceJobLineStatus.IN_PROGRESS,
      ServiceJobLineStatus.CANCELLED,
    ],
  ],
  [
    ServiceJobLineStatus.READY_FOR_HANDOFF,
    [ServiceJobLineStatus.IN_PROGRESS, ServiceJobLineStatus.CANCELLED],
  ],
  [ServiceJobLineStatus.COMPLETED, []],
  [ServiceJobLineStatus.CANCELLED, []],
])

function lineStatus(value: string) {
  if (value === "in_progress") return ServiceJobLineStatus.IN_PROGRESS
  if (value === "blocked") return ServiceJobLineStatus.BLOCKED
  if (value === "ready_for_handoff") {
    return ServiceJobLineStatus.READY_FOR_HANDOFF
  }
  if (value === "completed") return ServiceJobLineStatus.COMPLETED
  if (value === "cancelled") return ServiceJobLineStatus.CANCELLED
  return ServiceJobLineStatus.QUEUED
}

async function lockServiceLineMutation(
  tx: Prisma.TransactionClient,
  input: { lineId: string; tenantId: string },
) {
  const source = await tx.serviceJobLine.findFirst({
    select: {
      commercialOrderLineId: true,
      serviceJobId: true,
      serviceJob: { select: { commercialOrderId: true, storeId: true } },
      commercialOrderLine: {
        select: {
          orderId: true,
          order: { select: { storeId: true, tenantId: true } },
        },
      },
    },
    where: { id: input.lineId, serviceJob: { tenantId: input.tenantId } },
  })
  if (!source)
    throw new CatalogError(
      "SERVICE_JOB_NOT_FOUND",
      "Service Job Line not found.",
    )
  if (
    source.commercialOrderLine.orderId !==
      source.serviceJob.commercialOrderId ||
    source.commercialOrderLine.order.storeId !== source.serviceJob.storeId ||
    source.commercialOrderLine.order.tenantId !== input.tenantId
  )
    throw new CatalogError(
      "INVALID_ORDER",
      "Service allocation does not belong to this Order.",
    )
  const locked = await lockCommerceFinancialOrder(tx, {
    orderId: source.serviceJob.commercialOrderId,
    tenantId: input.tenantId,
  })
  if (!locked || locked.order.storeId !== source.serviceJob.storeId)
    throw new CatalogError("INVALID_ORDER", "Service Order not found.")
  const jobs = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ServiceJob"
    WHERE "id" = ${source.serviceJobId} AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${source.serviceJob.storeId}
      AND "commercialOrderId" = ${locked.order.id}
    FOR UPDATE
  `
  if (jobs.length !== 1)
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Service Job linkage changed. Reload before retrying.",
    )
  const lines = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "ServiceJobLine"
    WHERE "id" = ${input.lineId} AND "serviceJobId" = ${source.serviceJobId}
      AND "commercialOrderLineId" = ${source.commercialOrderLineId}
    FOR UPDATE
  `
  if (lines.length !== 1)
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Service allocation linkage changed. Reload before retrying.",
    )
}

/** Captures the original history identity inside the caller's receipt transaction. */
export type ServiceWorkEventReceipt = {
  id: string
  type: ServiceWorkEventType
  createdAt: Date
  effectiveAt: Date
}
export type ServiceWorkEventReceiptObserver = (
  event: ServiceWorkEventReceipt,
) => void

export type TransitionServiceJobLineInput = {
  actorUserId: string
  clientCommandId: string
  effectiveAt?: Date
  expectedRevision: number
  lineId: string
  reason?: string
  schemaVersion: number
  source: string
  tenantId: string
  toStatus:
    | "blocked"
    | "cancelled"
    | "completed"
    | "in_progress"
    | "queued"
    | "ready_for_handoff"
}

export function prepareServiceJobLineTransition(
  line: {
    status: ServiceJobLineStatus
    authorizationStatus: WorkAuthorizationStatus
  },
  toStatus: TransitionServiceJobLineInput["toStatus"],
) {
  const next = lineStatus(toStatus)
  if (!allowedTransitions.get(line.status)?.includes(next)) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "This Service Job Line transition is not allowed.",
    )
  }
  if (
    next !== ServiceJobLineStatus.CANCELLED &&
    line.authorizationStatus !== WorkAuthorizationStatus.AUTHORIZED
  ) {
    throw new CatalogError(
      "SERVICE_WORK_NOT_AUTHORIZED",
      "Tracked work must be authorized before progress can change.",
    )
  }
  return next
}

export async function transitionServiceJobLineInTransaction(
  tx: Prisma.TransactionClient,
  input: TransitionServiceJobLineInput,
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  assertSchemaVersion(input.schemaVersion)
  const previous = await tx.serviceWorkEvent.findUnique({
    where: {
      tenantId_clientCommandId: {
        clientCommandId: input.clientCommandId,
        tenantId: input.tenantId,
      },
    },
  })
  if (previous) {
    onEvent?.(previous)
    return serializeJob(
      await loadJob(tx, {
        jobId: previous.serviceJobId,
        tenantId: input.tenantId,
      }),
    )
  }
  await lockServiceLineMutation(tx, input)
  const line = await tx.serviceJobLine.findFirst({
    include: { serviceJob: true },
    where: { id: input.lineId, serviceJob: { tenantId: input.tenantId } },
  })
  if (!line) {
    throw new CatalogError(
      "SERVICE_JOB_NOT_FOUND",
      "Service Job Line not found.",
    )
  }
  if (line.revision !== input.expectedRevision) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Service Job Line changed before this transition.",
    )
  }
  const next = prepareServiceJobLineTransition(line, input.toStatus)
  const update = await tx.serviceJobLine.updateMany({
    data: {
      cancelledAt:
        next === ServiceJobLineStatus.CANCELLED ? new Date() : undefined,
      completedAt:
        next === ServiceJobLineStatus.COMPLETED ? new Date() : undefined,
      revision: { increment: 1 },
      status: next,
    },
    where: { id: line.id, revision: line.revision },
  })
  if (update.count !== 1) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Service Job Line changed while applying this transition.",
    )
  }
  const event = await tx.serviceWorkEvent.create({
    data: {
      actorUserId: input.actorUserId,
      clientCommandId: input.clientCommandId,
      effectiveAt: input.effectiveAt,
      fromStatus: line.status,
      reason: input.reason?.trim() || null,
      serviceJobId: line.serviceJobId,
      serviceJobLineId: line.id,
      source: input.source,
      tenantId: input.tenantId,
      toStatus: next,
      type: ServiceWorkEventType.STATUS_CHANGED,
    },
  })
  onEvent?.(event)
  if (next === ServiceJobLineStatus.CANCELLED)
    await creditCancelledServiceWorkInTransaction(tx, {
      actorUserId: input.actorUserId,
      cancelledQuantity: line.allocatedQuantity.toString(),
      clientOperationId: `service-cancel:${event.id}`,
      orderId: line.serviceJob.commercialOrderId,
      orderLineId: line.commercialOrderLineId,
      reason:
        `Work cancelled: ${input.reason?.trim() || "no reason given"}`.slice(
          0,
          500,
        ),
      tenantId: input.tenantId,
    })
  await tx.serviceJob.update({
    data: { revision: { increment: 1 } },
    where: { id: line.serviceJobId },
  })
  return serializeJob(
    await loadJob(tx, {
      jobId: line.serviceJobId,
      tenantId: input.tenantId,
    }),
  )
}

export async function transitionServiceJobLine(
  db: PrismaClient,
  input: TransitionServiceJobLineInput,
) {
  assertSchemaVersion(input.schemaVersion)
  return runInOwnTransaction(db, (tx) =>
    transitionServiceJobLineInTransaction(tx, input),
  )
}

export async function authorizeServiceJobLine(
  db: PrismaClient,
  input: {
    actorUserId: string
    clientCommandId: string
    expectedRevision: number
    lineId: string
    reason: string
    source: "manual_release" | "payment"
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    await lockServiceLineMutation(tx, input)
    const line = await tx.serviceJobLine.findFirst({
      include: {
        commercialOrderLine: { include: { order: true } },
        serviceJob: true,
      },
      where: { id: input.lineId, serviceJob: { tenantId: input.tenantId } },
    })
    if (!line)
      throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job Line not found.")
    if (line.revision !== input.expectedRevision) {
      throw new CatalogError(
        "REVISION_CONFLICT",
        "Job Line changed before authorization.",
      )
    }
    if (
      input.source === "payment" &&
      line.commercialOrderLine.order.paymentStatus !== PaymentStatus.PAID
    ) {
      throw new CatalogError(
        "SERVICE_WORK_NOT_AUTHORIZED",
        "The required Commercial Order payment is not complete.",
      )
    }
    if (
      input.source === "manual_release" &&
      line.authorizationPolicy !== WorkAuthorizationPolicy.MANUAL_RELEASE
    ) {
      throw new CatalogError(
        "SERVICE_WORK_NOT_AUTHORIZED",
        "This Offering is not configured for manual work release.",
      )
    }
    await tx.serviceJobLine.update({
      data: {
        authorizationSource: input.source,
        authorizationStatus: WorkAuthorizationStatus.AUTHORIZED,
        authorizedAt: new Date(),
        revision: { increment: 1 },
      },
      where: { id: line.id },
    })
    await tx.serviceWorkEvent.create({
      data: {
        actorUserId: input.actorUserId,
        clientCommandId: input.clientCommandId,
        reason: input.reason.trim(),
        serviceJobId: line.serviceJobId,
        serviceJobLineId: line.id,
        source: input.source,
        tenantId: input.tenantId,
        type: ServiceWorkEventType.AUTHORIZED,
      },
    })
    return serializeJob(
      await loadJob(tx, { jobId: line.serviceJobId, tenantId: input.tenantId }),
    )
  })
}

export async function splitServiceJobLine(
  db: PrismaClient,
  input: {
    actorUserId: string
    clientCommandId: string
    expectedRevision: number
    lineId: string
    quantity: string
    reason: string
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    await lockServiceLineMutation(tx, input)
    const line = await tx.serviceJobLine.findFirst({
      include: { serviceJob: true },
      where: { id: input.lineId, serviceJob: { tenantId: input.tenantId } },
    })
    if (!line)
      throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job Line not found.")
    if (line.revision !== input.expectedRevision) {
      throw new CatalogError(
        "REVISION_CONFLICT",
        "Job Line changed before splitting.",
      )
    }
    if (
      line.status === ServiceJobLineStatus.COMPLETED ||
      line.status === ServiceJobLineStatus.CANCELLED
    ) {
      throw new CatalogError(
        "SERVICE_ALLOCATION_CONFLICT",
        "Completed or cancelled work cannot be split.",
      )
    }
    const quantity = parseExactDecimal(input.quantity, {
      allowZero: false,
      maxScale: 6,
    })
    if (
      compareExactDecimals(quantity, line.allocatedQuantity.toString()) >= 0
    ) {
      throw new CatalogError(
        "SERVICE_ALLOCATION_CONFLICT",
        "Split quantity must be smaller than the current allocation.",
      )
    }
    const remaining = subtractExactDecimals(
      line.allocatedQuantity.toString(),
      quantity,
    )
    const newJob = await tx.serviceJob.create({
      data: {
        clientJobId: `${line.serviceJob.clientJobId}:split:${randomUUID()}`,
        commercialOrderId: line.serviceJob.commercialOrderId,
        createdByUserId: input.actorUserId,
        intakeId: line.serviceJob.intakeId,
        priority: line.serviceJob.priority,
        splitFromJobId: line.serviceJobId,
        storeId: line.serviceJob.storeId,
        tenantId: input.tenantId,
      },
    })
    await tx.serviceJobLine.update({
      data: { allocatedQuantity: remaining, revision: { increment: 1 } },
      where: { id: line.id },
    })
    const newLine = await tx.serviceJobLine.create({
      data: {
        allocatedQuantity: quantity,
        allocationSnapshot: line.allocationSnapshot as Prisma.InputJsonValue,
        authorizationPolicy: line.authorizationPolicy,
        authorizationSource: line.authorizationSource,
        authorizationStatus: line.authorizationStatus,
        authorizedAt: line.authorizedAt,
        commercialOrderLineId: line.commercialOrderLineId,
        serviceJobId: newJob.id,
        status: line.status,
      },
    })
    await tx.serviceWorkEvent.create({
      data: {
        actorUserId: input.actorUserId,
        clientCommandId: input.clientCommandId,
        payload: json({
          movedQuantity: quantity,
          sourceLineId: line.id,
          targetJobId: newJob.id,
          targetLineId: newLine.id,
        }),
        reason: input.reason.trim(),
        serviceJobId: line.serviceJobId,
        serviceJobLineId: line.id,
        source: "service_work",
        tenantId: input.tenantId,
        type: ServiceWorkEventType.SPLIT,
      },
    })
    return {
      sourceJob: serializeJob(
        await loadJob(tx, {
          jobId: line.serviceJobId,
          tenantId: input.tenantId,
        }),
      ),
      targetJob: serializeJob(
        await loadJob(tx, { jobId: newJob.id, tenantId: input.tenantId }),
      ),
    }
  })
}

export type AssignServiceJobInput = {
  actorUserId: string
  assigneeUserId: string
  expectedRevision: number
  jobId: string
  reason?: string
  tenantId: string
}

export async function assignServiceJobInTransaction(
  tx: Prisma.TransactionClient,
  input: AssignServiceJobInput,
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  const job = await tx.serviceJob.findFirst({
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job) throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job not found.")
  if (job.revision !== input.expectedRevision) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Job changed before assignment.",
    )
  }
  await assertActiveAssignee(tx, {
    tenantId: input.tenantId,
    userId: input.assigneeUserId,
  })
  await tx.serviceWorkAssignment.updateMany({
    data: { endedAt: new Date() },
    where: { endedAt: null, serviceJobId: job.id },
  })
  await tx.serviceWorkAssignment.create({
    data: {
      assignedByUserId: input.actorUserId,
      assignedUserId: input.assigneeUserId,
      previousUserId: job.currentAssigneeUserId,
      reason: input.reason?.trim() || null,
      serviceJobId: job.id,
    },
  })
  await tx.serviceJob.update({
    data: {
      currentAssigneeUserId: input.assigneeUserId,
      revision: { increment: 1 },
    },
    where: { id: job.id },
  })
  const event = await tx.serviceWorkEvent.create({
    data: {
      actorUserId: input.actorUserId,
      payload: json({ assigneeUserId: input.assigneeUserId }),
      reason: input.reason?.trim() || null,
      serviceJobId: job.id,
      source: "service_work",
      tenantId: input.tenantId,
      type: job.currentAssigneeUserId
        ? ServiceWorkEventType.REASSIGNED
        : ServiceWorkEventType.ASSIGNED,
    },
  })
  onEvent?.(event)
  return serializeJob(
    await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }),
  )
}

export async function assignServiceJob(
  db: PrismaClient,
  input: AssignServiceJobInput,
) {
  return runInOwnTransaction(db, (tx) =>
    assignServiceJobInTransaction(tx, input),
  )
}

export type RescheduleServiceJobInput = {
  actorUserId: string
  expectedRevision: number
  jobId: string
  promisedAt: Date
  reason: string
  tenantId: string
}

export async function rescheduleServiceJobInTransaction(
  tx: Prisma.TransactionClient,
  input: RescheduleServiceJobInput,
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  const job = await loadJob(tx, {
    jobId: input.jobId,
    tenantId: input.tenantId,
  })
  if (!job) throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job not found.")
  if (job.revision !== input.expectedRevision) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Job changed before rescheduling.",
    )
  }
  const previous = [...job.dueCommitments]
    .reverse()
    .find((commitment) => !commitment.supersededAt)
  if (previous) {
    await tx.serviceDueCommitment.update({
      data: { supersededAt: new Date() },
      where: { id: previous.id },
    })
  }
  await tx.serviceDueCommitment.create({
    data: {
      createdByUserId: input.actorUserId,
      previousPromisedAt: previous?.promisedAt,
      promisedAt: input.promisedAt,
      reason: input.reason.trim(),
      serviceJobId: job.id,
    },
  })
  await tx.serviceJob.update({
    data: { revision: { increment: 1 } },
    where: { id: job.id },
  })
  const event = await tx.serviceWorkEvent.create({
    data: {
      actorUserId: input.actorUserId,
      payload: json({
        previousPromisedAt: previous?.promisedAt ?? null,
        promisedAt: input.promisedAt,
      }),
      reason: input.reason.trim(),
      serviceJobId: job.id,
      source: "service_work",
      tenantId: input.tenantId,
      type: previous
        ? ServiceWorkEventType.DUE_COMMITMENT_REVISED
        : ServiceWorkEventType.DUE_COMMITMENT_CREATED,
    },
  })
  onEvent?.(event)
  await replaceDueReminder(tx, {
    actorUserId: input.actorUserId,
    channel: job.intake?.notificationChannel ?? null,
    customerPhone: job.commercialOrder.customerPhone,
    orderNumber: job.commercialOrder.orderNumber,
    promisedAt: input.promisedAt,
    serviceJobId: job.id,
    storeId: job.storeId,
    tenantId: input.tenantId,
  })
  return serializeJob(
    await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }),
  )
}

export async function rescheduleServiceJob(
  db: PrismaClient,
  input: RescheduleServiceJobInput,
) {
  return runInOwnTransaction(db, (tx) =>
    rescheduleServiceJobInTransaction(tx, input),
  )
}

export type AddServiceInternalNoteInput = {
  actorUserId: string
  body: string
  clientCommandId: string
  jobId: string
  lineId?: string
  tenantId: string
}

export async function addServiceInternalNoteInTransaction(
  tx: Prisma.TransactionClient,
  input: AddServiceInternalNoteInput,
) {
  const job = await tx.serviceJob.findFirst({
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job) throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job not found.")
  const note = await tx.serviceInternalNote.upsert({
    create: {
      actorUserId: input.actorUserId,
      body: input.body.trim(),
      clientCommandId: input.clientCommandId,
      serviceJobId: job.id,
      serviceJobLineId: input.lineId,
    },
    update: {},
    where: {
      serviceJobId_clientCommandId: {
        clientCommandId: input.clientCommandId,
        serviceJobId: job.id,
      },
    },
  })
  return note
}

export async function addServiceInternalNote(
  db: PrismaClient,
  input: AddServiceInternalNoteInput,
) {
  return runInOwnTransaction(db, (tx) =>
    addServiceInternalNoteInTransaction(tx, input),
  )
}

export type RecordServiceExceptionInput = {
  actorUserId: string
  description: string
  jobId: string
  lineId?: string
  tenantId: string
  type: "customer_rejection" | "delay" | "failed_attempt" | "other" | "quality"
}

export async function recordServiceExceptionInTransaction(
  tx: Prisma.TransactionClient,
  input: RecordServiceExceptionInput,
) {
  const job = await loadJob(tx, {
    jobId: input.jobId,
    tenantId: input.tenantId,
  })
  const type =
    input.type === "delay"
      ? ServiceExceptionType.DELAY
      : input.type === "quality"
        ? ServiceExceptionType.QUALITY
        : input.type === "failed_attempt"
          ? ServiceExceptionType.FAILED_ATTEMPT
          : input.type === "customer_rejection"
            ? ServiceExceptionType.CUSTOMER_REJECTION
            : ServiceExceptionType.OTHER
  return tx.serviceException.create({
    data: {
      actorUserId: input.actorUserId,
      description: input.description.trim(),
      outcome: ServiceExceptionOutcome.OPEN,
      serviceJobId: job.id,
      serviceJobLineId: input.lineId,
      type,
    },
  })
}

export async function recordServiceException(
  db: PrismaClient,
  input: RecordServiceExceptionInput,
) {
  return runInOwnTransaction(db, (tx) =>
    recordServiceExceptionInTransaction(tx, input),
  )
}

export type CreateServiceReworkInput = {
  actorUserId: string
  clientCommandId: string
  lineId: string
  quantity: string
  reason: string
  tenantId: string
}

/** Canonical completed-allocation and exact quantity gate shared with review. */
export function prepareServiceReworkQuantity(
  source: {
    status: ServiceJobLineStatus
    allocatedQuantity: { toString(): string }
  },
  requestedQuantity: string,
) {
  if (source.status !== ServiceJobLineStatus.COMPLETED) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "Post-completion rework requires a completed source allocation.",
    )
  }
  const quantity = parseExactDecimal(requestedQuantity, {
    allowZero: false,
    maxScale: 6,
  })
  if (compareExactDecimals(quantity, source.allocatedQuantity.toString()) > 0) {
    throw new CatalogError(
      "SERVICE_ALLOCATION_CONFLICT",
      "Rework quantity cannot exceed the completed source allocation.",
    )
  }
  return quantity
}

export async function createServiceReworkInTransaction(
  tx: Prisma.TransactionClient,
  input: CreateServiceReworkInput,
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  const source = await tx.serviceJobLine.findFirst({
    include: { serviceJob: true },
    where: { id: input.lineId, serviceJob: { tenantId: input.tenantId } },
  })
  if (!source)
    throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job Line not found.")
  const quantity = prepareServiceReworkQuantity(source, input.quantity)
  const job = await tx.serviceJob.create({
    data: {
      clientJobId: `${source.serviceJob.clientJobId}:rework:${randomUUID()}`,
      commercialOrderId: source.serviceJob.commercialOrderId,
      createdByUserId: input.actorUserId,
      priority: source.serviceJob.priority,
      reworkOfJobId: source.serviceJobId,
      storeId: source.serviceJob.storeId,
      tenantId: input.tenantId,
    },
  })
  const line = await tx.serviceJobLine.create({
    data: {
      allocatedQuantity: quantity,
      allocationSnapshot: source.allocationSnapshot as Prisma.InputJsonValue,
      authorizationPolicy: source.authorizationPolicy,
      authorizationSource: "rework",
      authorizationStatus: WorkAuthorizationStatus.AUTHORIZED,
      authorizedAt: new Date(),
      commercialOrderLineId: source.commercialOrderLineId,
      reworkOfLineId: source.id,
      serviceJobId: job.id,
    },
  })
  const event = await tx.serviceWorkEvent.create({
    data: {
      actorUserId: input.actorUserId,
      clientCommandId: input.clientCommandId,
      payload: json({ quantity, sourceLineId: source.id }),
      reason: input.reason.trim(),
      serviceJobId: job.id,
      serviceJobLineId: line.id,
      source: "service_work",
      tenantId: input.tenantId,
      type: ServiceWorkEventType.REWORK,
    },
  })
  onEvent?.(event)
  return serializeJob(
    await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }),
  )
}
export async function createServiceRework(
  db: PrismaClient,
  input: CreateServiceReworkInput,
) {
  return runInOwnTransaction(db, (tx) =>
    createServiceReworkInTransaction(tx, input),
  )
}

function evidencePurpose(value: string) {
  if (value === "intake_condition")
    return ServiceEvidencePurpose.INTAKE_CONDITION
  if (value === "progress") return ServiceEvidencePurpose.PROGRESS
  if (value === "completion") return ServiceEvidencePurpose.COMPLETION
  if (value === "exception") return ServiceEvidencePurpose.EXCEPTION
  if (value === "approval") return ServiceEvidencePurpose.APPROVAL
  if (value === "handoff") return ServiceEvidencePurpose.HANDOFF
  return ServiceEvidencePurpose.OTHER
}

function evidenceMediaType(value: string) {
  if (value === "photo") return ServiceEvidenceMediaType.PHOTO
  if (value === "video") return ServiceEvidenceMediaType.VIDEO
  return ServiceEvidenceMediaType.FILE
}

export async function captureServiceEvidence(
  db: PrismaClient,
  input: {
    actorUserId: string
    assetReference?: string
    capturedAt?: Date
    clientEvidenceId: string
    jobId: string
    label?: string
    lineId?: string
    mediaType: "file" | "photo" | "video"
    purpose:
      | "approval"
      | "completion"
      | "exception"
      | "handoff"
      | "intake_condition"
      | "other"
      | "progress"
    tenantId: string
    uploadStatus?: "failed" | "local" | "queued"
  },
) {
  const job = await loadJob(db, {
    jobId: input.jobId,
    tenantId: input.tenantId,
  })
  const status =
    input.uploadStatus === "failed"
      ? ServiceEvidenceUploadStatus.FAILED
      : input.uploadStatus === "queued"
        ? ServiceEvidenceUploadStatus.QUEUED
        : ServiceEvidenceUploadStatus.LOCAL
  return db.$transaction(async (tx) => {
    await assertAttachmentEntitlement(tx, input)
    const evidence = await tx.serviceEvidence.upsert({
      create: {
        assetReference: input.assetReference,
        capturedAt: input.capturedAt,
        clientEvidenceId: input.clientEvidenceId,
        label: input.label?.trim() || null,
        mediaType: evidenceMediaType(input.mediaType),
        purpose: evidencePurpose(input.purpose),
        serviceJobId: job.id,
        serviceJobLineId: input.lineId,
        tenantId: input.tenantId,
        uploadStatus: status,
        uploadedAt: null,
        uploaderUserId: input.actorUserId,
      },
      update: {},
      where: {
        tenantId_clientEvidenceId: {
          clientEvidenceId: input.clientEvidenceId,
          tenantId: input.tenantId,
        },
      },
    })
    await tx.serviceEvidenceAuditEvent.create({
      data: {
        action: ServiceEvidenceAuditAction.CAPTURED,
        actorUserId: input.actorUserId,
        evidenceId: evidence.id,
      },
    })
    return evidence
  })
}

export async function updateServiceEvidenceUpload(
  db: PrismaClient,
  input: {
    actorUserId: string
    assetReference?: string
    evidenceId: string
    failureReason?: string
    safePublicAssetId?: string
    safetyMetadata?: Record<string, unknown>
    status: "available" | "failed" | "queued" | "uploading"
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    const evidence = await tx.serviceEvidence.findFirst({
      where: { id: input.evidenceId, tenantId: input.tenantId },
    })
    if (!evidence) {
      throw new CatalogError(
        "SERVICE_EVIDENCE_UNAVAILABLE",
        "Service Evidence not found.",
      )
    }
    // A failed upload may still be marked for cleanup after a downgrade.
    if (input.status !== "failed") await assertAttachmentEntitlement(tx, input)
    const status =
      input.status === "available"
        ? ServiceEvidenceUploadStatus.AVAILABLE
        : input.status === "failed"
          ? ServiceEvidenceUploadStatus.FAILED
          : input.status === "uploading"
            ? ServiceEvidenceUploadStatus.UPLOADING
            : ServiceEvidenceUploadStatus.QUEUED
    const updated = await tx.serviceEvidence.update({
      data: {
        assetReference: input.assetReference,
        failureReason: input.failureReason,
        safePublicAssetId: input.safePublicAssetId,
        safetyMetadata: input.safetyMetadata
          ? json(input.safetyMetadata)
          : undefined,
        uploadStatus: status,
        uploadedAt:
          status === ServiceEvidenceUploadStatus.AVAILABLE
            ? new Date()
            : undefined,
      },
      where: { id: evidence.id },
    })
    await tx.serviceEvidenceAuditEvent.create({
      data: {
        action:
          status === ServiceEvidenceUploadStatus.AVAILABLE
            ? ServiceEvidenceAuditAction.UPLOAD_SUCCEEDED
            : status === ServiceEvidenceUploadStatus.FAILED
              ? ServiceEvidenceAuditAction.UPLOAD_FAILED
              : status === ServiceEvidenceUploadStatus.UPLOADING
                ? ServiceEvidenceAuditAction.UPLOAD_STARTED
                : ServiceEvidenceAuditAction.UPLOAD_QUEUED,
        actorUserId: input.actorUserId,
        evidenceId: evidence.id,
        reason: input.failureReason,
      },
    })
    return updated
  })
}

export type StartServiceEvidencePhotoInput = {
  actorUserId: string
  clientEvidenceId: string
  contentDigest: string
  contentType: string
  jobId: string
  label?: string
  lineId?: string
  purpose: "exception" | "progress" | "completion" | "handoff" | "other"
  sizeBytes: number
  tenantId: string
}

/**
 * Records the promised private photo before its bytes arrive. Retrying the
 * same clientEvidenceId resumes it; a different file under it is refused.
 */
export async function startServiceEvidencePhotoUpload(
  db: PrismaClient,
  input: StartServiceEvidencePhotoInput,
) {
  const job = await db.serviceJob.findFirst({
    select: { id: true },
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job) throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Job not found.")
  return db.$transaction(async (tx) => {
    await assertAttachmentEntitlement(tx, input)
    const existing = await tx.serviceEvidence.findUnique({
      where: {
        tenantId_clientEvidenceId: {
          clientEvidenceId: input.clientEvidenceId,
          tenantId: input.tenantId,
        },
      },
    })
    if (existing) {
      if (
        existing.serviceJobId !== job.id ||
        existing.contentDigest !== input.contentDigest ||
        existing.contentType !== input.contentType ||
        existing.sizeBytes !== input.sizeBytes
      )
        throw new CatalogError(
          "IDEMPOTENCY_MISMATCH",
          "This photo upload was started with a different file.",
        )
      return existing
    }
    const evidence = await tx.serviceEvidence.create({
      data: {
        capturedAt: new Date(),
        clientEvidenceId: input.clientEvidenceId,
        contentDigest: input.contentDigest,
        contentType: input.contentType,
        label: input.label?.trim() || null,
        mediaType: ServiceEvidenceMediaType.PHOTO,
        purpose: evidencePurpose(input.purpose),
        serviceJobId: job.id,
        serviceJobLineId: input.lineId,
        sizeBytes: input.sizeBytes,
        tenantId: input.tenantId,
        uploadStatus: ServiceEvidenceUploadStatus.QUEUED,
        uploaderUserId: input.actorUserId,
        visibility: ServiceEvidenceVisibility.PRIVATE,
      },
    })
    await tx.serviceEvidenceAuditEvent.createMany({
      data: [
        ServiceEvidenceAuditAction.CAPTURED,
        ServiceEvidenceAuditAction.UPLOAD_QUEUED,
      ].map((action) => ({
        action,
        actorUserId: input.actorUserId,
        evidenceId: evidence.id,
      })),
    })
    return evidence
  })
}

/** A tenant's private photo with the promised bytes, for upload or viewing. */
export async function readServiceEvidenceFile(
  db: PrismaClient,
  input: { evidenceId: string; tenantId: string },
) {
  const evidence = await db.serviceEvidence.findFirst({
    where: {
      contentDigest: { not: null },
      id: input.evidenceId,
      tenantId: input.tenantId,
    },
  })
  if (!evidence?.contentDigest || !evidence.contentType || !evidence.sizeBytes)
    throw new CatalogError(
      "SERVICE_EVIDENCE_UNAVAILABLE",
      "This photo is not available.",
    )
  return {
    ...evidence,
    contentDigest: evidence.contentDigest,
    contentType: evidence.contentType,
    sizeBytes: evidence.sizeBytes,
  }
}

/** Verified bytes are stored; the photo stays private to the business. */
export async function markServiceEvidencePhotoUploaded(
  db: PrismaClient,
  input: {
    actorUserId: string
    evidenceId: string
    storagePath: string
    storageProvider: string
    storageStoreId: string | null
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    const updated = await tx.serviceEvidence.updateMany({
      data: {
        storagePath: input.storagePath,
        storageProvider: input.storageProvider,
        storageStoreId: input.storageStoreId,
        uploadStatus: ServiceEvidenceUploadStatus.AVAILABLE,
        uploadedAt: new Date(),
      },
      where: {
        id: input.evidenceId,
        tenantId: input.tenantId,
        uploadStatus: {
          in: [
            ServiceEvidenceUploadStatus.QUEUED,
            ServiceEvidenceUploadStatus.UPLOADING,
            ServiceEvidenceUploadStatus.FAILED,
          ],
        },
      },
    })
    if (updated.count !== 1) return false
    await tx.serviceEvidenceAuditEvent.create({
      data: {
        action: ServiceEvidenceAuditAction.UPLOAD_SUCCEEDED,
        actorUserId: input.actorUserId,
        evidenceId: input.evidenceId,
      },
    })
    return true
  })
}

export async function publishServiceEvidence(
  db: PrismaClient,
  input: {
    actorUserId: string
    evidenceId: string
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    const evidence = await tx.serviceEvidence.findFirst({
      where: { id: input.evidenceId, tenantId: input.tenantId },
    })
    if (
      !evidence ||
      evidence.uploadStatus !== ServiceEvidenceUploadStatus.AVAILABLE ||
      !evidence.safePublicAssetId ||
      !evidence.safetyMetadata
    ) {
      throw new CatalogError(
        "SERVICE_EVIDENCE_UNAVAILABLE",
        "Only an available, safety-reviewed asset can be published.",
      )
    }
    await assertAttachmentEntitlement(tx, input)
    const tracking = await tx.customerTrackingAccess.findFirst({
      where: {
        serviceJobId: evidence.serviceJobId,
        status: "ACTIVE",
        tenantId: input.tenantId,
      },
    })
    if (!tracking) {
      throw new CatalogError(
        "SERVICE_EVIDENCE_UNAVAILABLE",
        "Publishing Evidence requires active customer tracking scope.",
      )
    }
    const updated = await tx.serviceEvidence.update({
      data: {
        publishedAt: new Date(),
        visibility: ServiceEvidenceVisibility.PUBLISHED,
      },
      where: { id: evidence.id },
    })
    await tx.serviceEvidenceAuditEvent.create({
      data: {
        action: ServiceEvidenceAuditAction.PUBLISHED,
        actorUserId: input.actorUserId,
        evidenceId: evidence.id,
      },
    })
    return updated
  })
}

export async function revokeServiceEvidencePublication(
  db: PrismaClient,
  input: {
    actorUserId: string
    evidenceId: string
    reason: string
    tenantId: string
  },
) {
  return db.$transaction(async (tx) => {
    const evidence = await tx.serviceEvidence.findFirst({
      where: { id: input.evidenceId, tenantId: input.tenantId },
    })
    if (!evidence) {
      throw new CatalogError(
        "SERVICE_EVIDENCE_UNAVAILABLE",
        "Service Evidence not found.",
      )
    }
    const updated = await tx.serviceEvidence.update({
      data: {
        revokedAt: new Date(),
        uploadStatus: ServiceEvidenceUploadStatus.REVOKED,
        visibility: ServiceEvidenceVisibility.REVOKED,
      },
      where: { id: evidence.id },
    })
    await tx.serviceEvidenceAuditEvent.create({
      data: {
        action: ServiceEvidenceAuditAction.PUBLICATION_REVOKED,
        actorUserId: input.actorUserId,
        evidenceId: evidence.id,
        reason: input.reason.trim(),
      },
    })
    return updated
  })
}

export async function getServiceJob(
  db: PrismaClient,
  input: { jobId: string; tenantId: string },
) {
  const job = await db.serviceJob.findFirst({
    include: jobGraph,
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job) return null
  const serialized = serializeJob(job)
  if (!serialized.handoff?.byUserId) return serialized
  const handedOffBy = await db.user.findUnique({
    select: { name: true },
    where: { id: serialized.handoff.byUserId },
  })
  return {
    ...serialized,
    handoff: { ...serialized.handoff, byName: handedOffBy?.name || null },
  }
}

export async function listServiceWorkQueue(
  db: PrismaClient,
  input: {
    assigneeUserId?: string
    due?: "all" | "overdue" | "today"
    limit?: number
    priority?: "normal" | "urgent"
    storeId?: string
    tenantId: string
  },
) {
  const now = new Date()
  const endOfToday = new Date(now)
  endOfToday.setHours(23, 59, 59, 999)
  const jobs = await db.serviceJob.findMany({
    include: jobGraph,
    orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
    take: Math.min(Math.max(input.limit ?? 100, 1), 200),
    where: {
      currentAssigneeUserId: input.assigneeUserId,
      dueCommitments:
        input.due && input.due !== "all"
          ? {
              some: {
                promisedAt:
                  input.due === "overdue"
                    ? { lt: now }
                    : { gte: now, lte: endOfToday },
                supersededAt: null,
              },
            }
          : undefined,
      priority:
        input.priority === "urgent"
          ? ServicePriority.URGENT
          : input.priority === "normal"
            ? ServicePriority.NORMAL
            : undefined,
      storeId: input.storeId,
      tenantId: input.tenantId,
    },
  })
  return jobs
    .map(serializeJob)
    .filter((job) => !["cancelled", "completed"].includes(job.summary))
}

export const SERVICE_WORK_STAGES = [
  "open",
  "todo",
  "doing",
  "stuck",
  "ready",
  "done",
] as const

export type ServiceWorkStage = (typeof SERVICE_WORK_STAGES)[number]

const READY_OR_COMPLETED = [
  ServiceJobLineStatus.READY_FOR_HANDOFF,
  ServiceJobLineStatus.COMPLETED,
]
const UNFINISHED = [
  ServiceJobLineStatus.QUEUED,
  ServiceJobLineStatus.IN_PROGRESS,
  ServiceJobLineStatus.BLOCKED,
]

/**
 * Line conditions for each list stage. They follow derivedJobSummary:
 * todo = queued, doing = in progress or partly ready, stuck = blocked,
 * ready = ready for hand-over, done = completed (handed over).
 */
export function serviceWorkStageLines(
  stage: ServiceWorkStage | "all" | "cancelled",
): Prisma.ServiceJobWhereInput {
  switch (stage) {
    case "all":
      return {}
    case "cancelled":
      return {
        lines: { some: {}, every: { status: ServiceJobLineStatus.CANCELLED } },
      }
    case "todo":
      return {
        AND: [
          { lines: { some: { status: ServiceJobLineStatus.QUEUED } } },
          {
            lines: {
              none: {
                status: {
                  in: [
                    ...READY_OR_COMPLETED,
                    ServiceJobLineStatus.BLOCKED,
                    ServiceJobLineStatus.IN_PROGRESS,
                  ],
                },
              },
            },
          },
        ],
      }
    case "doing":
      return {
        OR: [
          {
            AND: [
              {
                lines: { some: { status: ServiceJobLineStatus.IN_PROGRESS } },
              },
              {
                lines: {
                  none: {
                    status: {
                      in: [...READY_OR_COMPLETED, ServiceJobLineStatus.BLOCKED],
                    },
                  },
                },
              },
            ],
          },
          {
            AND: [
              { lines: { some: { status: { in: READY_OR_COMPLETED } } } },
              { lines: { some: { status: { in: UNFINISHED } } } },
            ],
          },
        ],
      }
    case "stuck":
      return {
        AND: [
          { lines: { some: { status: ServiceJobLineStatus.BLOCKED } } },
          { lines: { none: { status: { in: READY_OR_COMPLETED } } } },
        ],
      }
    case "ready":
      return {
        AND: [
          {
            lines: {
              some: { status: ServiceJobLineStatus.READY_FOR_HANDOFF },
            },
          },
          { lines: { none: { status: { in: UNFINISHED } } } },
        ],
      }
    case "done":
      return {
        AND: [
          { lines: { some: { status: ServiceJobLineStatus.COMPLETED } } },
          {
            lines: {
              none: {
                status: {
                  in: [...UNFINISHED, ServiceJobLineStatus.READY_FOR_HANDOFF],
                },
              },
            },
          },
        ],
      }
    default:
      return {
        lines: {
          some: {
            status: {
              notIn: [
                ServiceJobLineStatus.COMPLETED,
                ServiceJobLineStatus.CANCELLED,
              ],
            },
          },
        },
      }
  }
}

type ServiceWorkQueueFilter = {
  assigneeUserId?: string
  due?: "all" | "overdue" | "today"
  priority?: "normal" | "urgent"
  query?: string
  storeId?: string
  tenantId: string
}

/** How many jobs sit in each list stage, for the stage tabs. */
export async function countServiceWorkQueueStages(
  db: PrismaClient,
  input: ServiceWorkQueueFilter,
) {
  const counts = await Promise.all(
    SERVICE_WORK_STAGES.map((stage) =>
      db.serviceJob.count({
        where: serviceWorkQueueWhere({ ...input, stage }),
      }),
    ),
  )
  return Object.fromEntries(
    SERVICE_WORK_STAGES.map((stage, index) => [stage, counts[index] ?? 0]),
  ) as Record<ServiceWorkStage, number>
}

function serviceWorkQueryMatches(
  normalizedQuery: string,
): Prisma.ServiceJobWhereInput[] {
  return [
    { clientJobId: { contains: normalizedQuery, mode: "insensitive" } },
    {
      commercialOrder: {
        is: {
          OR: [
            {
              orderNumber: {
                contains: normalizedQuery,
                mode: "insensitive",
              },
            },
            {
              customerName: {
                contains: normalizedQuery,
                mode: "insensitive",
              },
            },
            {
              customerPhone: {
                contains: normalizedQuery,
                mode: "insensitive",
              },
            },
            {
              customerEmail: {
                contains: normalizedQuery,
                mode: "insensitive",
              },
            },
          ],
        },
      },
    },
    {
      lines: {
        some: {
          commercialOrderLine: {
            snapshot: {
              is: {
                OR: [
                  {
                    catalogItemName: {
                      contains: normalizedQuery,
                      mode: "insensitive",
                    },
                  },
                  {
                    variantName: {
                      contains: normalizedQuery,
                      mode: "insensitive",
                    },
                  },
                  {
                    offeringName: {
                      contains: normalizedQuery,
                      mode: "insensitive",
                    },
                  },
                ],
              },
            },
          },
        },
      },
    },
  ]
}

function serviceWorkQueueWhere(
  input: ServiceWorkQueueFilter & {
    stage?: ServiceWorkStage | "all" | "cancelled"
  },
): Prisma.ServiceJobWhereInput {
  const now = new Date()
  const endOfToday = new Date(now)
  endOfToday.setHours(23, 59, 59, 999)
  const normalizedQuery = input.query?.trim()
  const baseWhere: Prisma.ServiceJobWhereInput = {
    AND: [serviceWorkStageLines(input.stage ?? "open")],
    currentAssigneeUserId: input.assigneeUserId,
    dueCommitments:
      input.due && input.due !== "all"
        ? {
            some: {
              promisedAt:
                input.due === "overdue"
                  ? { lt: now }
                  : { gte: now, lte: endOfToday },
              supersededAt: null,
            },
          }
        : undefined,
    priority:
      input.priority === "urgent"
        ? ServicePriority.URGENT
        : input.priority === "normal"
          ? ServicePriority.NORMAL
          : undefined,
    storeId: input.storeId,
    tenantId: input.tenantId,
  }
  if (!normalizedQuery) return baseWhere
  return {
    ...baseWhere,
    OR: serviceWorkQueryMatches(normalizedQuery),
  }
}

export async function listServiceWorkQueuePage(
  db: PrismaClient,
  input: {
    assigneeUserId?: string
    cursor?: string
    due?: "all" | "overdue" | "today"
    limit?: number
    priority?: "normal" | "urgent"
    query?: string
    sort?: { direction: "asc" | "desc"; field: "createdAt" | "priority" }
    stage?: ServiceWorkStage | "all" | "cancelled"
    storeId?: string
    tenantId: string
  },
) {
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50)
  const baseWhere = serviceWorkQueueWhere({ ...input, query: undefined })
  const where = serviceWorkQueueWhere(input)
  const sortFields: Array<{
    direction: "asc" | "desc"
    field: "createdAt" | "priority"
  }> = input.sort
    ? [
        {
          field: input.sort.field,
          direction: input.sort.direction,
        },
      ]
    : [...DEFAULT_SERVICE_WORK_QUEUE_SORT]
  const cursor = input.cursor
    ? await db.serviceJob.findFirst({
        where: buildScopedListCursorWhere(
          where,
          input.cursor,
        ) as Prisma.ServiceJobWhereInput,
      })
    : null
  if (input.cursor && !cursor) {
    throw new CatalogError(
      "INVALID_ORDER",
      "The service queue changed. Refresh to continue.",
    )
  }
  const orderBy = [
    ...sortFields.map(({ field, direction }) => ({ [field]: direction })),
    { id: DEFAULT_SERVICE_WORK_QUEUE_ID_DIRECTION },
  ] as Prisma.ServiceJobOrderByWithRelationInput[]
  const continuationKeys: ListSortKey[] = cursor
    ? [
        ...sortFields.map(({ field, direction }) => ({
          field,
          direction,
          value: cursor[field],
          enumValues:
            field === "priority" ? Object.values(ServicePriority) : undefined,
        })),
        {
          field: "id",
          direction: DEFAULT_SERVICE_WORK_QUEUE_ID_DIRECTION,
          value: cursor.id,
        },
      ]
    : []
  const [records, totalCount] = await Promise.all([
    db.serviceJob.findMany({
      include: jobListGraph,
      orderBy,
      take: limit + 1,
      where: cursor
        ? (buildScopedListPageWhere(
            where,
            continuationKeys,
          ) as Prisma.ServiceJobWhereInput)
        : where,
    }),
    db.serviceJob.count({ where: baseWhere }),
  ])
  const hasNextPage = records.length > limit
  const pageRecords = hasNextPage ? records.slice(0, limit) : records

  return {
    items: pageRecords.map(serializeJob),
    nextCursor: hasNextPage ? pageRecords.at(-1)?.id : undefined,
    totalCount,
  }
}

/** Shared Store eligibility for service choices and fresh Intake confirmation. */
export function serviceAssigneeWhere(input: {
  tenantId: string
  storeId: string
  userId?: string
}): Prisma.MembershipWhereInput {
  return {
    tenantId: input.tenantId,
    userId: input.userId,
    status: "ACTIVE",
    role: { in: ["OWNER", "ADMIN", "MANAGER", "CASHIER", "OPERATOR"] },
    OR: [
      { role: { in: ["OWNER", "ADMIN"] } },
      { staffAccessMode: "LEGACY" },
      {
        staffStoreAssignments: {
          some: {
            tenantId: input.tenantId,
            storeId: input.storeId,
            status: "ACTIVE",
          },
        },
      },
    ],
  }
}

export async function listServiceAssignees(
  db: PrismaClient,
  input: { tenantId: string; storeId?: string },
) {
  const memberships = await db.membership.findMany({
    include: { user: true },
    orderBy: { createdAt: "asc" },
    where: input.storeId
      ? serviceAssigneeWhere({
          tenantId: input.tenantId,
          storeId: input.storeId,
        })
      : {
          status: MembershipStatus.ACTIVE,
          tenantId: input.tenantId,
        },
  })
  return memberships.map((membership) => ({
    email: membership.user.email,
    id: membership.userId,
    name:
      membership.user.displayName ||
      membership.user.name ||
      membership.user.email,
    role: membership.role,
  }))
}

export async function createAutomaticReadyNotificationIntent(
  db: PrismaClient,
  input: { actorUserId: string; jobId: string; tenantId: string },
) {
  const job = await db.serviceJob.findFirst({
    include: {
      commercialOrder: true,
      intake: true,
      lines: true,
      store: { include: { serviceSettings: true } },
    },
    where: { id: input.jobId, tenantId: input.tenantId },
  })
  if (!job || derivedJobSummary(job.lines) !== "ready_for_handoff") {
    return null
  }
  await cancelOutstandingDueReminders(db, job.id)
  if (!job.store.serviceSettings?.autoNotifyReady) return null
  const channel =
    job.intake?.notificationChannel ??
    job.store.serviceSettings.defaultNotificationChannel
  const customerPhone =
    job.intake?.customerPhone ?? job.commercialOrder.customerPhone
  if (
    !customerPhone ||
    (channel !== ServiceNotificationChannel.SMS &&
      channel !== ServiceNotificationChannel.WHATSAPP)
  ) {
    return null
  }
  return db.serviceNotificationIntent.upsert({
    create: {
      audienceKey: job.commercialOrder.orderNumber,
      businessEventKey: `${job.id}:ready:${job.revision}`,
      channel,
      createdByUserId: input.actorUserId,
      customerPhone,
      renderedMessage: `Your order ${job.commercialOrder.orderNumber} is ready for collection.`,
      serviceJobId: job.id,
      status: ServiceNotificationIntentStatus.READY,
      storeId: job.storeId,
      templatePurpose: "ready_for_collection",
      tenantId: input.tenantId,
    },
    update: {},
    where: {
      tenantId_businessEventKey_audienceKey_templatePurpose: {
        audienceKey: job.commercialOrder.orderNumber,
        businessEventKey: `${job.id}:ready:${job.revision}`,
        templatePurpose: "ready_for_collection",
        tenantId: input.tenantId,
      },
    },
  })
}

export type RecordServiceHandoffInput = {
  actorUserId: string
  /**
   * The exact balance the staff member saw and confirmed would stay owing.
   * Without it, hand-over still needs the full amount settled.
   */
  acceptOutstandingBalanceMinor?: number
  clientCommandId: string
  expectedRevision: number
  jobId: string
  /** Customer collected it, or it was delivered. Defaults to collected. */
  method?: "collected" | "delivered"
  note?: string
  payment?: {
    amountMinor: number
    method: CommercialPaymentMethodValue
    /** Where the collected money lands; required once Finance is set up. */
    moneyAccountId?: string
    reference?: string
  }
  tenantId: string
}

/** Canonical handoff line gate; cancelled allocations never authorize empty work. */
export function assertServiceHandoffReady(
  lines: Array<{
    status: ServiceJobLineStatus
    authorizationStatus: WorkAuthorizationStatus
  }>,
) {
  const activeLines = lines.filter(
    (line) => line.status !== ServiceJobLineStatus.CANCELLED,
  )
  const canHandoff =
    activeLines.length > 0 &&
    activeLines.every(
      (line) =>
        line.authorizationStatus === WorkAuthorizationStatus.AUTHORIZED &&
        (line.status === ServiceJobLineStatus.READY_FOR_HANDOFF ||
          line.status === ServiceJobLineStatus.COMPLETED),
    )
  if (!canHandoff) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "All active Service lines must be ready before customer collection.",
    )
  }
}

export type CompleteServiceJobInput = Omit<
  RecordServiceHandoffInput,
  "acceptOutstandingBalanceMinor" | "method" | "payment"
> & { storeId: string }

/** Shared locked fulfillment path; completing work never records collection or payment. */
async function finishServiceJobInTransaction(
  tx: Prisma.TransactionClient,
  input: RecordServiceHandoffInput & { storeId?: string },
  operation: "complete" | "handoff",
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  const isHandoff = operation === "handoff"
  const discoveredJob = await tx.serviceJob.findFirst({
    select: { commercialOrderId: true, id: true, storeId: true },
    where: {
      id: input.jobId,
      tenantId: input.tenantId,
      ...(input.storeId ? { storeId: input.storeId } : {}),
    },
  })
  if (!discoveredJob) {
    throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Service Job not found.")
  }
  const financialOrder = await lockCommerceFinancialOrder(tx, {
    orderId: discoveredJob.commercialOrderId,
    tenantId: input.tenantId,
  })
  if (!financialOrder) {
    throw new CatalogError("INVALID_ORDER", "Commercial Order not found.")
  }
  if (financialOrder.order.storeId !== discoveredJob.storeId) {
    throw new CatalogError("INVALID_ORDER", "Commercial Order not found.")
  }
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "ServiceBooking"
    WHERE "commercialOrderId" = ${discoveredJob.commercialOrderId}
      AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${financialOrder.order.storeId}
    ORDER BY "id"
    FOR UPDATE
  `
  const lockedJobs = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "ServiceJob"
    WHERE "id" = ${input.jobId}
      AND "tenantId" = ${input.tenantId}
      AND "storeId" = ${discoveredJob.storeId}
    FOR UPDATE
  `
  if (lockedJobs.length !== 1) {
    throw new CatalogError("SERVICE_JOB_NOT_FOUND", "Service Job not found.")
  }
  const job = await loadJob(tx, {
    jobId: input.jobId,
    tenantId: input.tenantId,
  })
  if (job.commercialOrderId !== discoveredJob.commercialOrderId) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      "Service Job Order linkage changed. Reload the Service Job before retrying.",
    )
  }
  if (!isHandoff && derivedJobSummary(job.lines) === "completed")
    return serializeJob(job)
  if (isHandoff && job.handedOffAt) {
    const original = job.events.filter(
      (event) => event.type === ServiceWorkEventType.REMOTE_HANDOFF,
    )
    const [event] = original
    // Only a retry of the same command replays; another hand-over is refused.
    if (
      original.length === 1 &&
      event &&
      event.clientCommandId === input.clientCommandId
    ) {
      onEvent?.(event)
      return serializeJob(job)
    }
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "This job was already handed over to the customer.",
    )
  }
  if (!isCommercialOrderFulfillmentAllowed(financialOrder.order.status))
    throw new CatalogError(
      "INVALID_ORDER",
      isHandoff
        ? "This Order cannot be handed over in its current state."
        : "This Order cannot be completed in its current state.",
    )
  if (job.revision !== input.expectedRevision) {
    throw new CatalogError(
      "REVISION_CONFLICT",
      isHandoff
        ? "Service Job changed before customer collection."
        : "Service Job changed. Reload before completing the work.",
    )
  }
  assertServiceHandoffReady(job.lines)
  let paymentStatus = financialOrder.order.paymentStatus
  let balanceOwedMinor = 0
  if (isHandoff) {
    if (input.payment) {
      await recordCommercialOrderPaymentInTransaction(tx, {
        actorUserId: input.actorUserId,
        amountMinor: input.payment.amountMinor,
        clientPaymentId: `${input.clientCommandId}:collection-payment`,
        method: input.payment.method,
        moneyAccountId: input.payment.moneyAccountId,
        orderId: job.commercialOrderId,
        reference: input.payment.reference,
        tenantId: input.tenantId,
      })
    }
    const settledOrder = await tx.commercialOrder.findUniqueOrThrow({
      include: { payments: { select: { id: true } } },
      where: { id: job.commercialOrderId },
    })
    paymentStatus = settledOrder.paymentStatus
    const settledAmountPaidMinor = effectiveCommercialAmountPaid({
      amountPaidMinor: settledOrder.amountPaidMinor,
      paymentCount: settledOrder.payments.length,
      paymentStatus: settledOrder.paymentStatus,
      totalMinor: settledOrder.totalMinor,
    })
    balanceOwedMinor = Math.max(
      0,
      settledOrder.totalMinor - settledAmountPaidMinor,
    )
    // Unpaid hand-over is allowed only against the exact balance confirmed.
    if (
      balanceOwedMinor > 0 &&
      input.acceptOutstandingBalanceMinor !== balanceOwedMinor
    ) {
      throw new CatalogError(
        "INVALID_ORDER",
        input.acceptOutstandingBalanceMinor === undefined
          ? "Collect the outstanding balance before handing over this order."
          : "The amount still owed changed. Review it before handing over.",
      )
    }
  }
  const finishedAt = new Date()
  const handoffMethod = input.method ?? "collected"
  const reason =
    input.note?.trim() ||
    (isHandoff
      ? handoffMethod === "delivered"
        ? "Delivered to customer"
        : "Collected by customer"
      : "Service work completed")
  const source = isHandoff ? "customer_handoff" : "work_completion"
  for (const line of job.lines) {
    if (line.status !== ServiceJobLineStatus.READY_FOR_HANDOFF) continue
    await tx.serviceJobLine.update({
      data: {
        completedAt: finishedAt,
        revision: { increment: 1 },
        status: ServiceJobLineStatus.COMPLETED,
      },
      where: { id: line.id },
    })
    await tx.serviceWorkEvent.create({
      data: {
        actorUserId: input.actorUserId,
        clientCommandId: `${input.clientCommandId}:line:${line.id}`,
        fromStatus: line.status,
        reason,
        serviceJobId: job.id,
        serviceJobLineId: line.id,
        source,
        tenantId: input.tenantId,
        toStatus: ServiceJobLineStatus.COMPLETED,
        type: ServiceWorkEventType.STATUS_CHANGED,
      },
    })
  }
  const event = await tx.serviceWorkEvent.create({
    data: {
      actorUserId: input.actorUserId,
      clientCommandId: input.clientCommandId,
      ...(isHandoff
        ? {
            payload: json({
              balanceOwedMinor,
              method: handoffMethod,
              paymentStatus,
            }),
          }
        : {
            fromStatus: ServiceJobLineStatus.READY_FOR_HANDOFF,
            toStatus: ServiceJobLineStatus.COMPLETED,
          }),
      reason,
      serviceJobId: job.id,
      source,
      tenantId: input.tenantId,
      type: isHandoff
        ? ServiceWorkEventType.REMOTE_HANDOFF
        : ServiceWorkEventType.STATUS_CHANGED,
    },
  })
  onEvent?.(event)
  await tx.serviceJob.update({
    data: {
      completedAt: job.completedAt ?? finishedAt,
      ...(isHandoff
        ? {
            handedOffAt: finishedAt,
            handedOffByUserId: input.actorUserId,
            handoffNote: input.note?.trim() || null,
          }
        : {}),
      revision: { increment: 1 },
    },
    where: { id: job.id },
  })
  const orderComplete = await readCommercialOrderLinesComplete(tx, {
    orderId: job.commercialOrderId,
    storeId: job.storeId,
    tenantId: input.tenantId,
  })
  await tx.commercialOrder.update({
    data: {
      completedAt: orderComplete
        ? (financialOrder.order.completedAt ?? finishedAt)
        : undefined,
      status: orderComplete ? OrderStatus.COMPLETED : OrderStatus.FULFILLING,
    },
    where: { id: job.commercialOrderId },
  })
  await cancelOutstandingDueReminders(tx, job.id)
  return serializeJob(
    await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }),
  )
}
export function recordServiceHandoffInTransaction(
  tx: Prisma.TransactionClient,
  input: RecordServiceHandoffInput,
  onEvent?: ServiceWorkEventReceiptObserver,
) {
  return finishServiceJobInTransaction(tx, input, "handoff", onEvent)
}

export function completeServiceJobInTransaction(
  tx: Prisma.TransactionClient,
  input: CompleteServiceJobInput,
) {
  return finishServiceJobInTransaction(tx, input, "complete")
}

export function completeServiceJob(
  db: PrismaClient,
  input: CompleteServiceJobInput,
) {
  return runInOwnTransaction(db, (tx) =>
    completeServiceJobInTransaction(tx, input),
  )
}

export async function recordServiceHandoff(
  db: PrismaClient,
  input: RecordServiceHandoffInput,
) {
  return runInOwnTransaction(db, (tx) =>
    recordServiceHandoffInTransaction(tx, input),
  )
}

export async function batchUpdateServiceJobs(
  db: PrismaClient,
  input: {
    action: "delay" | "mark_in_progress" | "mark_ready"
    actorUserId: string
    jobs: Array<{ expectedRevision: number; jobId: string }>
    reason: string
    shiftMinutes?: number
    tenantId: string
  },
) {
  if (input.jobs.length === 0 || input.jobs.length > 100) {
    throw new CatalogError(
      "INVALID_SERVICE_TRANSITION",
      "Select between 1 and 100 Service Jobs.",
    )
  }
  return db.$transaction(async (tx) => {
    const discovered = await tx.serviceJob.findMany({
      select: { id: true, commercialOrderId: true, storeId: true },
      where: {
        id: { in: input.jobs.map((job) => job.jobId) },
        tenantId: input.tenantId,
      },
    })
    if (discovered.length !== input.jobs.length)
      throw new CatalogError(
        "SERVICE_JOB_NOT_FOUND",
        "Select distinct existing Service Jobs.",
      )
    const orders = await tx.commercialOrder.findMany({
      select: { id: true, currencyCode: true, customerId: true, storeId: true },
      where: {
        id: { in: discovered.map((job) => job.commercialOrderId) },
        tenantId: input.tenantId,
      },
      orderBy: [{ currencyCode: "asc" }, { id: "asc" }],
    })
    // All books/accounts precede every Order/job lock, including mixed-currency batches.
    for (const order of orders)
      await lockCommerceFinancialContext(tx, {
        ...order,
        tenantId: input.tenantId,
      })
    for (const order of [...orders].sort((left, right) =>
      left.id.localeCompare(right.id),
    )) {
      const locked = await lockCommerceFinancialOrder(tx, {
        expectedIdentity: {
          currencyCode: order.currencyCode,
          customerId: order.customerId,
        },
        orderId: order.id,
        tenantId: input.tenantId,
      })
      if (
        !locked ||
        locked.order.storeId !== order.storeId ||
        locked.order.currencyCode !== order.currencyCode ||
        locked.order.customerId !== order.customerId
      )
        throw new CatalogError(
          "REVISION_CONFLICT",
          "Service Order identity changed. Reload the batch.",
        )
    }
    for (const job of [...discovered].sort((left, right) =>
      left.id.localeCompare(right.id),
    )) {
      if (
        !orders.some(
          (order) =>
            order.id === job.commercialOrderId && order.storeId === job.storeId,
        )
      )
        throw new CatalogError("INVALID_ORDER", "Service Order not found.")
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "ServiceJob"
        WHERE "id" = ${job.id} AND "tenantId" = ${input.tenantId}
          AND "storeId" = ${job.storeId} AND "commercialOrderId" = ${job.commercialOrderId}
        FOR UPDATE
      `
      if (rows.length !== 1)
        throw new CatalogError(
          "REVISION_CONFLICT",
          "Service Job linkage changed. Reload the batch.",
        )
    }
    const results: ReturnType<typeof serializeJob>[] = []
    for (const requested of input.jobs) {
      const job = await loadJob(tx, {
        jobId: requested.jobId,
        tenantId: input.tenantId,
      })
      if (job.revision !== requested.expectedRevision) {
        throw new CatalogError(
          "REVISION_CONFLICT",
          `Service Job ${job.commercialOrder.orderNumber} changed before the batch update.`,
        )
      }
      if (input.action === "delay") {
        const shiftMinutes = input.shiftMinutes ?? 1_440
        if (!Number.isSafeInteger(shiftMinutes) || shiftMinutes <= 0) {
          throw new CatalogError(
            "INVALID_SERVICE_TRANSITION",
            "Delay duration must be a positive number of minutes.",
          )
        }
        const currentDue = [...job.dueCommitments]
          .reverse()
          .find((commitment) => !commitment.supersededAt)
        if (!currentDue) {
          throw new CatalogError(
            "INVALID_SERVICE_TRANSITION",
            `Service Job ${job.commercialOrder.orderNumber} has no promised date to delay.`,
          )
        }
        const promisedAt = new Date(
          currentDue.promisedAt.getTime() + shiftMinutes * 60_000,
        )
        await tx.serviceDueCommitment.update({
          data: { supersededAt: new Date() },
          where: { id: currentDue.id },
        })
        await tx.serviceDueCommitment.create({
          data: {
            createdByUserId: input.actorUserId,
            previousPromisedAt: currentDue.promisedAt,
            promisedAt,
            reason: input.reason.trim(),
            serviceJobId: job.id,
          },
        })
        await tx.serviceException.create({
          data: {
            actorUserId: input.actorUserId,
            description: input.reason.trim(),
            serviceJobId: job.id,
            type: ServiceExceptionType.DELAY,
          },
        })
        await tx.serviceWorkEvent.create({
          data: {
            actorUserId: input.actorUserId,
            payload: json({
              previousPromisedAt: currentDue.promisedAt,
              promisedAt,
            }),
            reason: input.reason.trim(),
            serviceJobId: job.id,
            source: "service_batch",
            tenantId: input.tenantId,
            type: ServiceWorkEventType.DELAY,
          },
        })
        await replaceDueReminder(tx, {
          actorUserId: input.actorUserId,
          channel: job.intake?.notificationChannel ?? null,
          customerPhone: job.commercialOrder.customerPhone,
          orderNumber: job.commercialOrder.orderNumber,
          promisedAt,
          serviceJobId: job.id,
          storeId: job.storeId,
          tenantId: input.tenantId,
        })
      } else {
        const nextStatus =
          input.action === "mark_ready"
            ? ServiceJobLineStatus.READY_FOR_HANDOFF
            : ServiceJobLineStatus.IN_PROGRESS
        for (const line of job.lines) {
          if (
            line.authorizationStatus !== WorkAuthorizationStatus.AUTHORIZED ||
            !allowedTransitions.get(line.status)?.includes(nextStatus)
          ) {
            continue
          }
          await tx.serviceJobLine.update({
            data: { revision: { increment: 1 }, status: nextStatus },
            where: { id: line.id },
          })
          await tx.serviceWorkEvent.create({
            data: {
              actorUserId: input.actorUserId,
              fromStatus: line.status,
              reason: input.reason.trim(),
              serviceJobId: job.id,
              serviceJobLineId: line.id,
              source: "service_batch",
              tenantId: input.tenantId,
              toStatus: nextStatus,
              type: ServiceWorkEventType.STATUS_CHANGED,
            },
          })
        }
      }
      await tx.serviceJob.update({
        data: { revision: { increment: 1 } },
        where: { id: job.id },
      })
      results.push(
        serializeJob(
          await loadJob(tx, { jobId: job.id, tenantId: input.tenantId }),
        ),
      )
    }
    return results
  })
}
