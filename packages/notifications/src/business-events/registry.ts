import { z } from "zod"
import {
  type BusinessAlertType,
  presentBusinessAlert,
  stockThresholdAlertPayload,
  storefrontPaymentReportedAlertPayload,
  storefrontReminderAlertPayload,
  storefrontRepliedAlertPayload,
  storefrontRequestedAlertPayload,
} from "./business-alerts"
import {
  type BusinessActivityCategory,
  type BusinessActivityView,
  type BusinessEventCatalogItem,
  type BusinessEventType,
  businessActivityMoneySchema,
  businessEventTypes,
} from "./contracts"

/** Canonical method enums are display labels; custom recorded labels stay intact. */
export function presentBusinessPaymentMethod(method: string) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(method)) return method
  const words = method.replaceAll("_", " ").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Refunds are money out. Keep the recorded payload's exact magnitude immutable. */
export function presentBusinessPaymentAmount(
  amount: NonNullable<BusinessActivityView["amount"]>,
  refund: boolean,
) {
  if (!refund) return amount
  const minor = BigInt(amount.minor)
  return { ...amount, minor: (minor > BigInt(0) ? -minor : minor).toString() }
}

const id = z.string().trim().min(1).max(160)
const label = z.string().trim().min(1).max(240)
const role = z.enum([
  "OWNER",
  "ADMIN",
  "MANAGER",
  "CASHIER",
  "OPERATOR",
  "SUPPORT",
  "MEMBER",
])
const roleLabel = (value: z.infer<typeof role>) =>
  value.charAt(0) + value.slice(1).toLowerCase()
const money = businessActivityMoneySchema.refine(
  (amount) => BigInt(amount.minor) >= BigInt(0),
  "A recorded amount cannot be negative.",
)
const orderIdentity = { orderId: id, orderNumber: label }

export const orderRecordedActivityPayload = z
  .object({
    ...orderIdentity,
    customerLabel: label.nullable(),
    amount: money,
    status: label,
  })
  .strict()
export const paymentRecordedActivityPayload = z
  .object({ ...orderIdentity, paymentId: id, method: label, amount: money })
  .strict()
export const staffInvitedActivityPayload = z
  .object({
    invitationId: id,
    commandId: id.nullable().default(null),
    membershipId: id,
    role,
  })
  .strict()
export const staffAcceptedActivityPayload = z
  .object({ membershipId: id, role })
  .strict()
export const financeMovementActivityPayload = z
  .object({
    movementId: id,
    bookId: id,
    movementKind: z.enum([
      "TRANSFER",
      "CONTRIBUTION",
      "WITHDRAWAL",
      "REVERSAL",
    ]),
    amount: money,
    fromAccountLabel: label.nullable(),
    toAccountLabel: label.nullable(),
  })
  .strict()

/** Connected banking lifecycle; credentials and raw source ids never appear here. */
export const bankConnectionActivityPayload = z
  .object({
    connectionId: id,
    provider: z.enum(["KUDA", "MONNIFY"]),
    environment: z.enum(["TEST", "LIVE"]),
    action: z.enum([
      "started",
      "replaced",
      "connected",
      "verification_failed",
      "paused",
      "disconnected",
    ]),
    connectionVersion: z.number().int().min(1),
    accountNumberSuffix: z
      .string()
      .regex(/^\d{1,4}$/)
      .nullable(),
    errorCode: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]{0,63}$/)
      .nullable(),
  })
  .strict()

type Presentation = Pick<
  BusinessActivityView,
  "summary" | "detail" | "subject" | "amount" | "statusAtEvent" | "target"
>
type Handler<Schema extends z.ZodType> = {
  label: string
  description: string
  category: BusinessActivityCategory
  schema: Schema
  present: (payload: z.output<Schema>, actorLabel: string) => Presentation
}
function defineHandler<Schema extends z.ZodType>(handler: Handler<Schema>) {
  return {
    ...handler,
    presentUnknown(payload: unknown, actorLabel: string): Presentation {
      return handler.present(
        handler.schema.parse(payload),
        label.parse(actorLabel),
      )
    },
  }
}

function alertHandler<Schema extends z.ZodType>(input: {
  type: BusinessAlertType
  label: string
  description: string
  category: BusinessActivityCategory
  schema: Schema
  subject: (payload: z.output<Schema>) => Presentation["subject"]
  target?: (payload: z.output<Schema>) => Presentation["target"]
  amount?: (payload: z.output<Schema>) => Presentation["amount"]
}) {
  return defineHandler({
    label: input.label,
    description: input.description,
    category: input.category,
    schema: input.schema,
    present: (payload) => {
      const copy = presentBusinessAlert(input.type, payload)
      return {
        summary: copy.title,
        detail: copy.body,
        subject: input.subject(payload),
        amount: input.amount?.(payload) ?? null,
        statusAtEvent: null,
        target: input.target?.(payload) ?? null,
      }
    },
  })
}

const businessAlertHandlers = {
  "order.storefront_requested": alertHandler({
    type: "order.storefront_requested",
    label: "New order request",
    description: "A customer sent an order request from your online store.",
    category: "orders",
    schema: storefrontRequestedAlertPayload,
    subject: (payload) => ({
      kind: "storefront_order_request",
      id: payload.requestId,
      label: payload.reference,
    }),
  }),
  "service.storefront_requested": alertHandler({
    type: "service.storefront_requested",
    label: "New service request",
    description: "A customer sent a service request from your online store.",
    category: "services",
    schema: storefrontRequestedAlertPayload,
    subject: (payload) => ({
      kind: "storefront_service_request",
      id: payload.requestId,
      label: payload.reference,
    }),
  }),
  "customer.storefront_replied": alertHandler({
    type: "customer.storefront_replied",
    label: "Customer replied",
    description: "A customer replied on an online store request.",
    category: "customers",
    schema: storefrontRepliedAlertPayload,
    subject: (payload) => ({
      kind:
        payload.requestKind === "service"
          ? "storefront_service_request"
          : "storefront_order_request",
      id: payload.requestId,
      label: payload.reference,
    }),
  }),
  "request.storefront_reminder": alertHandler({
    type: "request.storefront_reminder",
    label: "Request still waiting",
    description: "An online store request has waited a day for your reply.",
    category: "orders",
    schema: storefrontReminderAlertPayload,
    subject: (payload) => ({
      kind:
        payload.requestKind === "service"
          ? "storefront_service_request"
          : "storefront_order_request",
      id: payload.requestId,
      label: payload.reference,
    }),
  }),
  "payment.storefront_reported": alertHandler({
    type: "payment.storefront_reported",
    label: "Customer says they've paid",
    description:
      "A customer reported a transfer. It is unverified until you confirm it.",
    category: "payments",
    schema: storefrontPaymentReportedAlertPayload,
    subject: (payload) =>
      payload.requestId
        ? {
            kind: "storefront_order_request",
            id: payload.requestId,
            label: payload.orderNumber,
          }
        : { kind: "order", id: payload.orderId, label: payload.orderNumber },
    target: (payload) => ({ kind: "order", id: payload.orderId }),
    amount: (payload) => payload.amount,
  }),
  "inventory.low_stock": alertHandler({
    type: "inventory.low_stock",
    label: "Low stock",
    description: "An item dropped to its low stock alert level.",
    category: "inventory",
    schema: stockThresholdAlertPayload,
    subject: (payload) => ({
      kind: "catalog_item",
      id: payload.catalogItemId,
      label: payload.itemName,
    }),
    target: (payload) => ({ kind: "catalog_item", id: payload.catalogItemId }),
  }),
  "inventory.out_of_stock": alertHandler({
    type: "inventory.out_of_stock",
    label: "Out of stock",
    description: "An item ran out of stock.",
    category: "inventory",
    schema: stockThresholdAlertPayload,
    subject: (payload) => ({
      kind: "catalog_item",
      id: payload.catalogItemId,
      label: payload.itemName,
    }),
    target: (payload) => ({ kind: "catalog_item", id: payload.catalogItemId }),
  }),
}

export const implementedBusinessEventHandlers = {
  ...businessAlertHandlers,
  "settings.storefront_template_update": defineHandler({
    label: "Storefront template updates",
    description:
      "New template features you can review before upgrading your website.",
    category: "settings",
    schema: z
      .object({ siteId: id, templateKey: id, fromVersion: id, toVersion: id })
      .strict(),
    present: (payload) => ({
      summary: "A storefront template update is available",
      detail: `Version ${payload.toVersion}. Review the changes in Storefront Studio.`,
      subject: null,
      amount: null,
      statusAtEvent: null,
      target: null,
    }),
  }),
  "settings.storefront_changed": defineHandler({
    label: "Storefront changed",
    description:
      "An attributed storefront draft or exact design activation; not a delivery claim.",
    category: "settings",
    schema: z
      .object({
        siteId: id,
        action: z.enum([
          "initialized",
          "saved",
          "published",
          "rolled_back",
          "generation_requested",
          "generation_cancelled",
          "design_accepted",
        ]),
        draftRevision: z.number().int().nonnegative(),
        releaseId: id.nullable(),
        baseReleaseId: id.nullable(),
        requestHash: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict(),
    present: (payload, actor) => ({
      summary: `${actor} ${payload.action === "rolled_back" ? "restored" : payload.action === "generation_requested" ? "requested a design for" : payload.action === "generation_cancelled" ? "cancelled a design run for" : payload.action === "design_accepted" ? "accepted a design for" : payload.action} the storefront${payload.action === "saved" || payload.action === "design_accepted" ? " draft" : ""}`,
      detail: `Draft revision ${payload.draftRevision}`,
      subject: null,
      amount: null,
      statusAtEvent: null,
      target: null,
    }),
  }),
  "settings.bank_connection_changed": defineHandler({
    label: "Bank connection changed",
    description:
      "Lifecycle changes for a connected business bank account or wallet.",
    category: "settings",
    schema: bankConnectionActivityPayload,
    present: (payload, actor) => {
      const provider = payload.provider === "KUDA" ? "Kuda Business" : "Monnify"
      const environment = payload.environment === "TEST" ? " (test)" : ""
      const account = payload.accountNumberSuffix
        ? ` ending ${payload.accountNumberSuffix}`
        : ""
      return {
        summary:
          payload.action === "started"
            ? `${actor} started connecting ${provider}${environment}`
            : payload.action === "replaced"
              ? `${actor} replaced the ${provider}${environment} credentials`
              : payload.action === "connected"
                ? `${provider}${environment}${account} connected`
                : payload.action === "verification_failed"
                  ? `${provider}${environment} could not be verified`
                  : payload.action === "paused"
                    ? `${actor} paused ${provider}${environment}${account}`
                    : `${actor} disconnected ${provider}${environment}${account}`,
        detail: payload.errorCode
          ? `Connection version ${payload.connectionVersion} · ${payload.errorCode}`
          : `Connection version ${payload.connectionVersion}`,
        subject: null,
        amount: null,
        statusAtEvent: null,
        target: null,
      }
    },
  }),
  "settings.bank_statement_imported": defineHandler({
    label: "New bank activity",
    description: "New transactions saved from a connected account.",
    category: "settings",
    schema: z
      .object({
        provider: z.enum(["KUDA", "MONNIFY"]),
        count: z.number().int().positive(),
      })
      .strict(),
    present: ({ provider, count }) => ({
      summary: `${count} new ${provider === "KUDA" ? "Kuda Business" : "Monnify"} ${count === 1 ? "transaction" : "transactions"}`,
      detail: null,
      subject: null,
      amount: null,
      statusAtEvent: null,
      target: null,
    }),
  }),
  "settings.bank_payout_result": defineHandler({
    label: "Bank payout status",
    description: "A confirmed provider outcome for a connected bank payout.",
    category: "settings",
    schema: z
      .object({
        provider: z.enum(["KUDA", "MONNIFY"]),
        result: z.enum(["PAID", "FAILED", "RETURNED"]),
      })
      .strict(),
    present: ({ provider, result }) => ({
      summary: `${provider === "KUDA" ? "Kuda Business" : "Monnify"} payout ${result === "PAID" ? "confirmed" : result.toLowerCase()}`,
      detail: null,
      subject: null,
      amount: null,
      statusAtEvent: null,
      target: null,
    }),
  }),
  "order.recorded": defineHandler({
    label: "Order recorded",
    description:
      "A saved order, with its original customer, amount and status.",
    category: "orders",
    schema: orderRecordedActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} recorded order ${payload.orderNumber}`,
      detail: payload.customerLabel ?? "Walk-in",
      subject: {
        kind: "order",
        id: payload.orderId,
        label: payload.orderNumber,
      },
      amount: payload.amount,
      statusAtEvent: { domain: "order", value: payload.status },
      target: { kind: "order", id: payload.orderId },
    }),
  }),
  "payment.recorded": defineHandler({
    label: "Payment recorded",
    description: "A payment saved against an order.",
    category: "payments",
    schema: paymentRecordedActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} recorded payment for ${payload.orderNumber}`,
      detail: presentBusinessPaymentMethod(payload.method),
      subject: {
        kind: "order",
        id: payload.orderId,
        label: payload.orderNumber,
      },
      amount: payload.amount,
      statusAtEvent: null,
      target: {
        kind: "payment",
        id: payload.paymentId,
        orderId: payload.orderId,
      },
    }),
  }),
  "payment.refund_recorded": defineHandler({
    label: "Refund recorded",
    description:
      "A refund saved against an order; it is distinct from a return.",
    category: "payments",
    schema: paymentRecordedActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} recorded refund for ${payload.orderNumber}`,
      detail: presentBusinessPaymentMethod(payload.method),
      subject: {
        kind: "order",
        id: payload.orderId,
        label: payload.orderNumber,
      },
      amount: presentBusinessPaymentAmount(payload.amount, true),
      statusAtEvent: null,
      target: {
        kind: "payment",
        id: payload.paymentId,
        orderId: payload.orderId,
      },
    }),
  }),
  "staff.invited": defineHandler({
    label: "Staff invited",
    description: "A Business member was invited, with the role recorded then.",
    category: "staff",
    schema: staffInvitedActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} invited a staff member as ${roleLabel(payload.role)}`,
      detail: null,
      subject: { kind: "staff_member", id: payload.membershipId, label: null },
      amount: null,
      statusAtEvent: { domain: "staff", value: "INVITED" },
      target: payload.commandId
        ? { kind: "staff_invitation", id: payload.commandId }
        : { kind: "staff_member", id: payload.membershipId },
    }),
  }),
  "staff.invitation_accepted": defineHandler({
    label: "Invitation accepted",
    description: "A Business member completed their invitation onboarding.",
    category: "staff",
    schema: staffAcceptedActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} accepted an invitation`,
      detail: roleLabel(payload.role),
      subject: { kind: "staff_member", id: payload.membershipId, label: null },
      amount: null,
      statusAtEvent: { domain: "staff", value: "ACTIVE" },
      target: { kind: "staff_member", id: payload.membershipId },
    }),
  }),
  "finance.movement_recorded": defineHandler({
    label: "Money movement recorded",
    description:
      "A recorded movement of Business money; not a bank-provider delivery claim.",
    category: "finance",
    schema: financeMovementActivityPayload,
    present: (payload, actor) => ({
      summary: `${actor} recorded ${
        payload.movementKind === "TRANSFER"
          ? "a transfer"
          : payload.movementKind === "CONTRIBUTION"
            ? "money in"
            : payload.movementKind === "WITHDRAWAL"
              ? "money out"
              : "a money reversal"
      }`,
      detail:
        [payload.fromAccountLabel, payload.toAccountLabel]
          .filter(Boolean)
          .join(" → ") || null,
      subject: {
        kind: "finance_movement",
        id: payload.movementId,
        label: null,
      },
      amount: payload.amount,
      statusAtEvent: null,
      target: {
        kind: "finance_movement",
        id: payload.movementId,
        bookId: payload.bookId,
      },
    }),
  }),
} as const

export type ImplementedBusinessEventType =
  keyof typeof implementedBusinessEventHandlers

export function hasBusinessEventHandler(
  type: BusinessEventType,
): type is ImplementedBusinessEventType {
  return Object.hasOwn(implementedBusinessEventHandlers, type)
}

export function parseBusinessEventPayload(
  type: BusinessEventType,
  payload: unknown,
) {
  if (!hasBusinessEventHandler(type))
    throw new Error(
      "This business event does not have a recording handler yet.",
    )
  return implementedBusinessEventHandlers[type].schema.parse(payload)
}

export function presentBusinessEventPayload(
  type: BusinessEventType,
  payload: unknown,
  actorLabel: string,
) {
  if (!hasBusinessEventHandler(type))
    throw new Error(
      "This business event does not have a recording handler yet.",
    )
  return implementedBusinessEventHandlers[type].presentUnknown(
    payload,
    actorLabel,
  )
}

const categoryByPrefix: Record<string, BusinessActivityCategory> = {
  order: "orders",
  payment: "payments",
  staff: "staff",
  inventory: "inventory",
  catalog: "catalog",
  customer: "customers",
  service: "services",
  finance: "finance",
  communication: "communications",
  settings: "settings",
  import: "imports",
}

/** Authority-filter this catalog before returning it. Handlers alone do not mean producers are active. */
export function businessEventCatalog(
  recordingAvailability: Partial<
    Record<BusinessEventType, "recorded" | "legacy">
  > = {},
): BusinessEventCatalogItem[] {
  return businessEventTypes.map((type) => {
    const handler = hasBusinessEventHandler(type)
      ? implementedBusinessEventHandlers[type]
      : null
    const prefix = type.split(".")[0] ?? ""
    const category = handler?.category ?? categoryByPrefix[prefix]
    if (!category) throw new Error("Business event category is not registered.")
    const availability = recordingAvailability[type] ?? "planned"
    if (availability === "recorded" && !handler)
      throw new Error("An event without a handler cannot be recorded.")
    const title =
      handler?.label ?? type.split(".").join(" ").replaceAll("_", " ")
    return {
      type,
      category,
      label: title,
      description:
        handler?.description ?? "Planned recorded business activity.",
      supports: {
        inApp: Boolean(handler) && availability === "recorded",
        email: false,
      },
      availability,
    }
  })
}
