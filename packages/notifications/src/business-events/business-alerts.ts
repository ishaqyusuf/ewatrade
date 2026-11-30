import { z } from "zod"
import { businessActivityMoneySchema } from "./contracts"

/**
 * Phone-first business alerts: storefront activity and stock thresholds.
 *
 * These are recorded as Business Activity events, fanned out inline to
 * the business's receipts and pushed to registered devices. They are not
 * routed through the gated in-app outbox cadence.
 */
export const businessAlertTypes = [
  "order.storefront_requested",
  "service.storefront_requested",
  "customer.storefront_replied",
  "request.storefront_reminder",
  "payment.storefront_reported",
  "inventory.low_stock",
  "inventory.out_of_stock",
] as const
export type BusinessAlertType = (typeof businessAlertTypes)[number]
export const businessAlertTypeSchema = z.enum(businessAlertTypes)

const id = z.string().trim().min(1).max(160)
const label = z.string().trim().min(1).max(240)
const reference = z.string().trim().min(1).max(80)

export const storefrontRequestedAlertPayload = z
  .object({
    requestId: id,
    reference,
    customerLabel: label.nullable(),
    itemSummary: label.nullable(),
  })
  .strict()
export const storefrontRepliedAlertPayload = z
  .object({
    requestKind: z.enum(["order", "service"]),
    requestId: id,
    reference,
    customerLabel: label.nullable(),
  })
  .strict()
/** A request still waiting for the business a day after it arrived. */
export const storefrontReminderAlertPayload = storefrontRepliedAlertPayload
export const storefrontPaymentReportedAlertPayload = z
  .object({
    /** The storefront order request the claim belongs to, when there is one. */
    requestId: id.nullable(),
    orderId: id,
    orderNumber: label,
    reportId: id,
    customerLabel: label.nullable(),
    amount: businessActivityMoneySchema,
  })
  .strict()
export const stockThresholdAlertPayload = z
  .object({
    catalogItemId: id,
    itemName: label,
    quantity: z.number().finite(),
    lowStockLevel: z.number().finite().nullable(),
  })
  .strict()

export type StorefrontRequestedAlertPayload = z.infer<
  typeof storefrontRequestedAlertPayload
>
export type StorefrontRepliedAlertPayload = z.infer<
  typeof storefrontRepliedAlertPayload
>
export type StorefrontReminderAlertPayload = z.infer<
  typeof storefrontReminderAlertPayload
>
export type StorefrontPaymentReportedAlertPayload = z.infer<
  typeof storefrontPaymentReportedAlertPayload
>
export type StockThresholdAlertPayload = z.infer<
  typeof stockThresholdAlertPayload
>

export type BusinessAlertPayloadByType = {
  "order.storefront_requested": StorefrontRequestedAlertPayload
  "service.storefront_requested": StorefrontRequestedAlertPayload
  "customer.storefront_replied": StorefrontRepliedAlertPayload
  "request.storefront_reminder": StorefrontReminderAlertPayload
  "payment.storefront_reported": StorefrontPaymentReportedAlertPayload
  "inventory.low_stock": StockThresholdAlertPayload
  "inventory.out_of_stock": StockThresholdAlertPayload
}

export const businessAlertPayloadSchemas = {
  "order.storefront_requested": storefrontRequestedAlertPayload,
  "service.storefront_requested": storefrontRequestedAlertPayload,
  "customer.storefront_replied": storefrontRepliedAlertPayload,
  "request.storefront_reminder": storefrontReminderAlertPayload,
  "payment.storefront_reported": storefrontPaymentReportedAlertPayload,
  "inventory.low_stock": stockThresholdAlertPayload,
  "inventory.out_of_stock": stockThresholdAlertPayload,
} as const satisfies Record<BusinessAlertType, z.ZodType>

export function isBusinessAlertType(type: string): type is BusinessAlertType {
  return (businessAlertTypes as readonly string[]).includes(type)
}

const quantityLabel = (value: number) =>
  Number.isInteger(value) ? String(value) : value.toFixed(2)

/** The mobile route a push or list row opens (expo-router path). */
export function businessAlertPath(
  type: BusinessAlertType,
  raw: unknown,
): string | null {
  switch (type) {
    case "order.storefront_requested":
      return `/website-requests/${encodeURIComponent(storefrontRequestedAlertPayload.parse(raw).requestId)}`
    case "service.storefront_requested":
      return `/website-requests/${encodeURIComponent(storefrontRequestedAlertPayload.parse(raw).requestId)}?kind=service`
    case "customer.storefront_replied":
    case "request.storefront_reminder": {
      const payload = storefrontRepliedAlertPayload.parse(raw)
      return `/website-requests/${encodeURIComponent(payload.requestId)}${payload.requestKind === "service" ? "?kind=service" : ""}`
    }
    case "payment.storefront_reported": {
      const payload = storefrontPaymentReportedAlertPayload.parse(raw)
      return payload.requestId
        ? `/website-requests/${encodeURIComponent(payload.requestId)}`
        : `/order/${encodeURIComponent(payload.orderId)}`
    }
    case "inventory.low_stock":
    case "inventory.out_of_stock":
      return `/catalog-item/${encodeURIComponent(stockThresholdAlertPayload.parse(raw).catalogItemId)}`
  }
}

/** Short, phone-first copy shared by the push and the in-app list. */
export function presentBusinessAlert(
  type: BusinessAlertType,
  raw: unknown,
): { title: string; body: string } {
  switch (type) {
    case "order.storefront_requested":
    case "service.storefront_requested": {
      const payload = storefrontRequestedAlertPayload.parse(raw)
      const noun =
        type === "order.storefront_requested"
          ? "order request"
          : "service request"
      return {
        title: `New ${noun} ${payload.reference}`,
        body:
          [payload.customerLabel, payload.itemSummary]
            .filter(Boolean)
            .join(": ") || "From your online store",
      }
    }
    case "customer.storefront_replied": {
      const payload = storefrontRepliedAlertPayload.parse(raw)
      return {
        title: `${payload.customerLabel ?? "A customer"} replied`,
        body: `On ${payload.requestKind} request ${payload.reference}`,
      }
    }
    case "request.storefront_reminder": {
      const payload = storefrontReminderAlertPayload.parse(raw)
      return {
        title: `Still waiting: ${payload.requestKind} request ${payload.reference}`,
        body: `${payload.customerLabel ?? "A customer"} is waiting for your reply.`,
      }
    }
    case "payment.storefront_reported": {
      const payload = storefrontPaymentReportedAlertPayload.parse(raw)
      return {
        title: `${payload.customerLabel ?? "A customer"} says they've paid`,
        body: `${payload.amount.currencyCode} ${(Number(payload.amount.minor) / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for ${payload.orderNumber}. Check before you confirm.`,
      }
    }
    case "inventory.low_stock": {
      const payload = stockThresholdAlertPayload.parse(raw)
      return {
        title: `${payload.itemName} is running low`,
        body: `${quantityLabel(payload.quantity)} left${payload.lowStockLevel === null ? "" : ` (alert at ${quantityLabel(payload.lowStockLevel)})`}`,
      }
    }
    case "inventory.out_of_stock": {
      const payload = stockThresholdAlertPayload.parse(raw)
      return {
        title: `${payload.itemName} is out of stock`,
        body: "Restock it or mark it unavailable on your online store.",
      }
    }
  }
}

/**
 * Whether stock moving from `before` to `after` crosses an alert threshold.
 * Only a downward crossing alerts, so repeated sales below the level stay quiet
 * until stock is restocked above it again.
 */
export function stockThresholdCrossed(input: {
  before: number
  after: number
  lowStockLevel: number | null
}): "inventory.out_of_stock" | "inventory.low_stock" | null {
  const { before, after, lowStockLevel } = input
  if (after >= before) return null
  if (after <= 0 && before > 0) return "inventory.out_of_stock"
  if (
    lowStockLevel !== null &&
    lowStockLevel > 0 &&
    after > 0 &&
    after <= lowStockLevel &&
    before > lowStockLevel
  )
    return "inventory.low_stock"
  return null
}
