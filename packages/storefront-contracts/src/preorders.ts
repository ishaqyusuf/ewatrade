import { z } from "zod"

/**
 * Preorder contracts shared by the merchant API, the storefront and the booking
 * page. The schedule math lives here so every surface shows the same kobo.
 *
 * Money here is integer minor units (kobo) as numbers, like other storefront
 * contracts. Merchant tRPC procedures return the same values as strings.
 */

export const PREORDER_PLAN_MAX_ROWS = 12
export const PREORDER_MAX_QUANTITY = 9999

export type PreorderPlanKind = "FULL" | "PLAN"
export type PreorderPlanValueMode = "PERCENT" | "AMOUNT"
export type PreorderDueKind = "AT_BOOKING" | "DATE"

/**
 * One plan row. PERCENT value: percent of the goods total, up to 2 decimals.
 * AMOUNT value: kobo per unit (multiplied by quantity). The last row is the
 * remainder and carries no value, so the plan always totals 100%.
 */
export type PreorderPlanRow = {
  position: number
  dueKind: PreorderDueKind
  /** Calendar date `YYYY-MM-DD` (end of that day, business time) for DATE rows. */
  dueDate: string | null
  value: string | null
}

export type PreorderPlan = {
  kind: PreorderPlanKind
  valueMode: PreorderPlanValueMode
  rows: PreorderPlanRow[]
}

export class PreorderPlanError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "PreorderPlanError"
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const PERCENT = /^\d{1,2}(\.\d{1,2})?$/
const AMOUNT = /^\d{1,15}$/

const planRowSchema = z
  .object({
    dueKind: z.enum(["AT_BOOKING", "DATE"]),
    dueDate: z.string().regex(DATE).nullable().optional(),
    value: z.string().trim().max(20).nullable().optional(),
  })
  .strict()

export const preorderPlanInputSchema = z
  .object({
    kind: z.enum(["FULL", "PLAN"]),
    valueMode: z.enum(["PERCENT", "AMOUNT"]),
    rows: z.array(planRowSchema).max(PREORDER_PLAN_MAX_ROWS),
  })
  .strict()

export type PreorderPlanInput = z.infer<typeof preorderPlanInputSchema>

function percentBasisPoints(value: string) {
  if (!PERCENT.test(value))
    throw new PreorderPlanError("Enter each percentage as a number below 100.")
  const [whole = "0", fraction = ""] = value.split(".")
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"))
}

/**
 * Normalizes and validates a plan against the unit price. `today` is the
 * business-local date (`YYYY-MM-DD`); every DATE row must be after it.
 */
export function normalizePreorderPlan(
  input: PreorderPlanInput,
  context: { unitPriceMinor: number; today: string },
): PreorderPlan {
  if (input.kind === "FULL")
    return {
      kind: "FULL",
      valueMode: input.valueMode,
      rows: [
        { position: 1, dueKind: "AT_BOOKING", dueDate: null, value: null },
      ],
    }
  const rows = input.rows
  if (rows.length < 2)
    throw new PreorderPlanError(
      "Add a deposit and at least one dated payment, or choose Full payment.",
    )
  const [first, ...rest] = rows
  if (!first || first.dueKind !== "AT_BOOKING")
    throw new PreorderPlanError("The first row is the deposit due at booking.")
  let previous = context.today
  let committed = 0
  const normalized: PreorderPlanRow[] = []
  for (const [index, row] of rows.entries()) {
    const last = index === rows.length - 1
    if (index > 0) {
      if (row.dueKind !== "DATE" || !row.dueDate)
        throw new PreorderPlanError(
          "Give every payment after the deposit a date.",
        )
      if (row.dueDate <= previous)
        throw new PreorderPlanError(
          index === 1
            ? "Payment dates must be after today."
            : "Payment dates must go forward.",
        )
      previous = row.dueDate
    }
    if (last) {
      normalized.push({
        position: index + 1,
        dueKind: row.dueKind,
        dueDate: row.dueDate ?? null,
        value: null,
      })
      continue
    }
    const value = row.value?.trim() ?? ""
    if (input.valueMode === "PERCENT") {
      const bp = percentBasisPoints(value)
      if (bp <= 0) throw new PreorderPlanError("Each payment must be above 0%.")
      committed += bp
    } else {
      if (!AMOUNT.test(value) || Number(value) <= 0)
        throw new PreorderPlanError("Each payment must be above ₦0.")
      committed += Number(value)
    }
    normalized.push({
      position: index + 1,
      dueKind: row.dueKind,
      dueDate: index === 0 ? null : (row.dueDate ?? null),
      value: input.valueMode === "PERCENT" ? value : String(Number(value)),
    })
  }
  const limit = input.valueMode === "PERCENT" ? 10_000 : context.unitPriceMinor
  if (committed >= limit)
    throw new PreorderPlanError(
      "Leave something for the balance: the scheduled payments must be less than the full price.",
    )
  if (rest.length === 0) throw new PreorderPlanError("Add the balance row.")
  return { kind: "PLAN", valueMode: input.valueMode, rows: normalized }
}

export type PreorderScheduleLineKind =
  | "FULL"
  | "DEPOSIT"
  | "INSTALMENT"
  | "BALANCE"
  | "SHIPPING"

export type PreorderScheduleLine = {
  key: string
  kind: PreorderScheduleLineKind
  /** True when due at booking (or at approval for verify-then-pay). */
  atBooking: boolean
  /** `YYYY-MM-DD` for dated lines; null when due at booking. */
  dueDate: string | null
  amountMinor: number
}

function safe(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER))
    throw new PreorderPlanError("This booking total is too large.")
  return Number(value)
}

/**
 * The plan applied to (unit price × quantity), plus a shipping line
 * (unit shipping × quantity) once shipping is known: at booking when FIXED,
 * on the merchant's chosen date when set later. Kobo rounding goes to the
 * remainder row, so lines always sum to the booking total.
 */
export function buildPreorderSchedule(input: {
  plan: PreorderPlan
  unitPriceMinor: number
  quantity: number
  unitShippingMinor: number | null
  shippingMode: "FIXED" | "LATER"
  shippingDueDate: string | null
}): PreorderScheduleLine[] {
  if (!Number.isInteger(input.quantity) || input.quantity < 1)
    throw new PreorderPlanError("Choose at least 1 unit.")
  const quantity = BigInt(input.quantity)
  const goods = BigInt(input.unitPriceMinor) * quantity
  const lines: PreorderScheduleLine[] = []
  if (input.plan.kind === "FULL") {
    lines.push({
      key: "plan-1",
      kind: "FULL",
      atBooking: true,
      dueDate: null,
      amountMinor: safe(goods),
    })
  } else {
    let used = BigInt(0)
    const rows = input.plan.rows
    for (const [index, row] of rows.entries()) {
      const last = index === rows.length - 1
      let amount: bigint
      if (last) amount = goods - used
      else if (input.plan.valueMode === "PERCENT") {
        const bp = BigInt(percentBasisPoints(row.value ?? "0"))
        amount = (goods * bp + BigInt(5000)) / BigInt(10_000)
      } else amount = BigInt(row.value ?? "0") * quantity
      if (amount < BigInt(0) || used + amount > goods)
        throw new PreorderPlanError("The plan no longer fits this price.")
      used += amount
      lines.push({
        key: `plan-${row.position}`,
        kind: index === 0 ? "DEPOSIT" : last ? "BALANCE" : "INSTALMENT",
        atBooking: row.dueKind === "AT_BOOKING",
        dueDate: row.dueKind === "AT_BOOKING" ? null : row.dueDate,
        amountMinor: safe(amount),
      })
    }
  }
  if (input.unitShippingMinor !== null && input.unitShippingMinor > 0) {
    const fixed = input.shippingMode === "FIXED"
    lines.push({
      key: "shipping",
      kind: "SHIPPING",
      atBooking: fixed,
      dueDate: fixed ? null : input.shippingDueDate,
      amountMinor: safe(BigInt(input.unitShippingMinor) * quantity),
    })
  }
  return lines
}

export type PreorderLineStatus = "PAID" | "DUE" | "OVERDUE" | "UPCOMING"

export type PreorderScheduleLineState = PreorderScheduleLine & {
  dueAt: string | null
  paidMinor: number
  status: PreorderLineStatus
}

const DAY_MS = 86_400_000

/** End of a business-local calendar day as an instant (offset in minutes east of UTC). */
function endOfDay(date: string, utcOffsetMinutes: number) {
  return Date.parse(`${date}T23:59:59.999Z`) - utcOffsetMinutes * 60_000
}

/**
 * Applies verified money to lines in due order (at-booking lines first, then by
 * date). A line past its due date plus the grace days and not fully paid is
 * Overdue. `startedAt` is when at-booking lines fell due (booking or approval);
 * null while nothing is due yet (verify-then-pay awaiting approval).
 */
export function preorderScheduleState(input: {
  lines: PreorderScheduleLine[]
  paidMinor: number
  startedAt: Date | null
  now: Date
  graceDays: number
  utcOffsetMinutes?: number
}) {
  const offset = input.utcOffsetMinutes ?? 60
  const ordered = [...input.lines].sort((a, b) => {
    if (a.atBooking !== b.atBooking) return a.atBooking ? -1 : 1
    return (a.dueDate ?? "").localeCompare(b.dueDate ?? "")
  })
  let remaining = input.paidMinor
  const now = input.now.getTime()
  const states: PreorderScheduleLineState[] = ordered.map((line) => {
    const paidMinor = Math.min(remaining, line.amountMinor)
    remaining -= paidMinor
    const dueMs = line.atBooking
      ? (input.startedAt?.getTime() ?? null)
      : line.dueDate
        ? endOfDay(line.dueDate, offset)
        : null
    const status: PreorderLineStatus =
      paidMinor >= line.amountMinor
        ? "PAID"
        : dueMs === null || dueMs > now
          ? line.atBooking && dueMs !== null
            ? "DUE"
            : "UPCOMING"
          : now > dueMs + input.graceDays * DAY_MS
            ? "OVERDUE"
            : "DUE"
    return {
      ...line,
      dueAt: dueMs === null ? null : new Date(dueMs).toISOString(),
      paidMinor,
      status,
    }
  })
  const totalMinor = input.lines.reduce(
    (sum, line) => sum + line.amountMinor,
    0,
  )
  const paid = Math.min(input.paidMinor, totalMinor)
  const next = states.find((line) => line.status !== "PAID") ?? null
  return {
    lines: states,
    totalMinor,
    paidMinor: paid,
    balanceMinor: totalMinor - paid,
    overpaidMinor: Math.max(0, input.paidMinor - totalMinor),
    overdue: states.some((line) => line.status === "OVERDUE"),
    nextDue: next
      ? {
          key: next.key,
          amountMinor: next.amountMinor - next.paidMinor,
          dueAt: next.dueAt,
          status: next.status,
        }
      : null,
  }
}

/** Derived item state shown to buyers. */
export type PreorderItemState =
  | "GATHERING"
  | "CONFIRMED"
  | "FULLY_BOOKED"
  | "DEADLINE_PASSED"
  | "CLOSED"

/**
 * Places left are shown only when low: at or below the item's threshold, or by
 * default at or below 5 units or 20% of the maximum.
 */
export function preorderPlacesLow(input: {
  maxUnits: number | null
  placesLeft: number | null
  lowPlacesThreshold: number | null
}) {
  if (input.maxUnits === null || input.placesLeft === null) return false
  if (input.placesLeft <= 0) return false
  if (input.lowPlacesThreshold !== null)
    return input.placesLeft <= input.lowPlacesThreshold
  return input.placesLeft <= 5 || input.placesLeft * 5 <= input.maxUnits
}

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const plain = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(
      (value) => !/<\s*\/?\s*[a-z!]|javascript:/i.test(value),
      "Use plain text only.",
    )

/** Buyer booking from the product page. Prices and plan are evidence only. */
export const storefrontPreorderBookingSchema = z
  .object({
    clientRequestId: z.string().uuid(),
    preorderItemId: id,
    quantity: z
      .number()
      .int("Choose whole units.")
      .min(1, "Choose at least 1 unit.")
      .max(PREORDER_MAX_QUANTITY, "That quantity is too large."),
    customerName: plain(120).pipe(z.string().min(1, "Enter your name.")),
    customerPhone: z
      .string()
      .trim()
      .min(7, "Enter your WhatsApp number.")
      .max(32),
    customerEmail: z.string().trim().email().max(200).optional(),
    acceptTerms: z.literal(true, { error: "Accept the terms to book." }),
    /** What the buyer saw; a change refuses the booking so they can review. */
    observedUnitPriceMinor: z.number().int().nonnegative(),
    observedUnitShippingMinor: z.number().int().nonnegative().nullable(),
    observedPlanId: id,
  })
  .strict()

export type StorefrontPreorderBookingInput = z.infer<
  typeof storefrontPreorderBookingSchema
>

export const storefrontPreorderCancelSchema = z
  .object({ expectedRevision: z.number().int().min(0) })
  .strict()

export type PreorderShipmentStage = "IN_PRODUCTION" | "SHIPPED" | "ARRIVED"

export type PreorderBookingStatus =
  | "HELD"
  | "AWAITING_APPROVAL"
  | "AWAITING_PAYMENT"
  | "ACTIVE"
  | "EXPIRED"
  | "CANCELLED"
  | "CONVERTED"
  | "REFUND_PENDING"
  | "REFUNDED"
