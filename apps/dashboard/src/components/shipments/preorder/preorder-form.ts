import type {
  RouterInputs,
  RouterOutputs,
} from "@ewatrade/api/trpc/routers/_app"
import {
  type PreorderPlan,
  type PreorderPlanInput,
  type PreorderScheduleLine,
  buildPreorderSchedule,
  normalizePreorderPlan,
} from "@ewatrade/storefront-contracts/preorders"

export type PreorderItem = RouterOutputs["preorders"]["item"]
export type PreorderConfig = Omit<
  RouterInputs["preorders"]["updateItem"],
  "itemId" | "expectedRevision"
>

export type PlanRowDraft = { date: string; value: string }

/** Everything the setup screen edits. Money is typed in naira. */
export type PreorderForm = {
  minUnits: string
  maxUnits: string
  deadlineDate: string
  deadlineTime: string
  paymentMode: "PAY_TO_BOOK" | "VERIFY_THEN_PAY"
  holdHours: string
  unitPrice: string
  shippingMode: "FIXED" | "LATER"
  plannedUnits: string
  markupKind: "PERCENT" | "AMOUNT"
  markupValue: string
  fxBufferPercent: string
  unitShipping: string
  planKind: "FULL" | "PLAN"
  valueMode: "PERCENT" | "AMOUNT"
  deposit: string
  rows: PlanRowDraft[]
  balanceDate: string
  termsText: string
  bankAccountId: string
}

/** Business time is WAT (UTC+1), matching the server's schedule dates. */
const WAT_MS = 60 * 60_000

export function watToday(now = new Date()) {
  return new Date(now.getTime() + WAT_MS).toISOString().slice(0, 10)
}

export function addDays(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Naira typed by a person (commas allowed) to a kobo string; null if not a positive amount. */
export function nairaToKobo(value: string): string | null {
  const match = /^(\d{1,13})(?:\.(\d{1,2}))?$/.exec(
    value.replace(/,/g, "").trim(),
  )
  if (!match?.[1]) return null
  const kobo =
    BigInt(match[1]) * BigInt(100) + BigInt((match[2] ?? "").padEnd(2, "0"))
  return kobo > BigInt(0) ? kobo.toString() : null
}

export function koboToNaira(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return ""
  const kobo = BigInt(value)
  const whole = (kobo / BigInt(100)).toString()
  const fraction = (kobo % BigInt(100)).toString().padStart(2, "0")
  return fraction === "00" ? whole : `${whole}.${fraction}`
}

function units(value: string) {
  const n = Number(value.trim())
  return value.trim() && Number.isInteger(n) && n > 0 ? n : null
}

const DEFAULT_TERMS =
  "Arrival dates are estimates. Your place is confirmed once your first payment is verified. Pay each instalment by its date; after a 3-day grace period the shop may cancel the booking. If the shipment is cancelled, verified payments are refunded."

export function emptyPreorderForm(input: {
  unitPriceMinor: number | null
  expectedAt: Date | string | null
  today: string
}): PreorderForm {
  const expected = input.expectedAt
    ? new Date(input.expectedAt).toISOString().slice(0, 10)
    : null
  const deadline =
    expected && addDays(expected, -21) > input.today
      ? addDays(expected, -21)
      : addDays(input.today, 14)
  return {
    minUnits: "",
    maxUnits: "",
    deadlineDate: deadline,
    deadlineTime: "23:59",
    paymentMode: "PAY_TO_BOOK",
    holdHours: "24",
    unitPrice:
      input.unitPriceMinor === null ? "" : koboToNaira(input.unitPriceMinor),
    shippingMode: "FIXED",
    plannedUnits: "",
    markupKind: "PERCENT",
    markupValue: "0",
    fxBufferPercent: "0",
    unitShipping: "",
    planKind: "FULL",
    valueMode: "PERCENT",
    deposit: "30",
    rows: [],
    balanceDate: expected ?? addDays(input.today, 60),
    termsText: DEFAULT_TERMS,
    bankAccountId: "",
  }
}

/** The deadline instant shown back as WAT date + time. */
function watParts(date: Date | string) {
  const iso = new Date(new Date(date).getTime() + WAT_MS).toISOString()
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) }
}

export function formFromItem(item: PreorderItem): PreorderForm {
  const deadline = watParts(item.commitDeadline)
  const calc = item.shippingCalculator as {
    plannedUnits?: number | null
    markupKind?: "PERCENT" | "AMOUNT"
    markupValue?: string
    fxBufferPercent?: string
  } | null
  const rows = item.plan.rows
  const amount = item.plan.valueMode === "AMOUNT"
  const value = (v: string | null) => (amount ? koboToNaira(v) : (v ?? ""))
  const middle = rows.slice(1, -1)
  const last = rows.length > 1 ? rows[rows.length - 1] : null
  return {
    minUnits: item.minUnits ? String(item.minUnits) : "",
    maxUnits: item.maxUnits ? String(item.maxUnits) : "",
    deadlineDate: deadline.date,
    deadlineTime: deadline.time,
    paymentMode: item.paymentMode,
    holdHours: String(item.holdHours),
    unitPrice: koboToNaira(item.unitPriceMinor),
    shippingMode: item.shippingMode,
    plannedUnits: calc?.plannedUnits ? String(calc.plannedUnits) : "",
    markupKind: calc?.markupKind ?? "PERCENT",
    markupValue:
      calc?.markupKind === "AMOUNT"
        ? koboToNaira(calc.markupValue ?? "0")
        : (calc?.markupValue ?? "0"),
    fxBufferPercent: calc?.fxBufferPercent ?? "0",
    unitShipping: koboToNaira(item.unitShippingMinor),
    planKind: item.plan.kind,
    valueMode: item.plan.valueMode,
    deposit: item.plan.kind === "PLAN" ? value(rows[0]?.value ?? null) : "30",
    rows: middle.map((r) => ({ date: r.dueDate ?? "", value: value(r.value) })),
    balanceDate: last?.dueDate ?? "",
    termsText: item.termsText,
    bankAccountId: item.bankAccountId ?? "",
  }
}

const filled = (row: PlanRowDraft) => row.date !== "" || row.value.trim() !== ""

/** Plan value as the API stores it: percent string, or kobo per unit. */
function planValue(form: PreorderForm, value: string) {
  return form.valueMode === "AMOUNT"
    ? (nairaToKobo(value) ?? "0")
    : value.trim()
}

export function planInputFrom(form: PreorderForm): PreorderPlanInput {
  if (form.planKind === "FULL")
    return { kind: "FULL", valueMode: form.valueMode, rows: [] }
  return {
    kind: "PLAN",
    valueMode: form.valueMode,
    rows: [
      { dueKind: "AT_BOOKING", value: planValue(form, form.deposit) },
      ...form.rows.filter(filled).map((row) => ({
        dueKind: "DATE" as const,
        dueDate: row.date || null,
        value: planValue(form, row.value),
      })),
      { dueKind: "DATE", dueDate: form.balanceDate || null },
    ],
  }
}

/** Live plan state: the normalized plan or the reason it can't be saved, and what is left to schedule. */
export function planState(form: PreorderForm, today: string) {
  const unitPriceMinor = Number(nairaToKobo(form.unitPrice) ?? "0")
  let plan: PreorderPlan | null = null
  let error: string | null = null
  try {
    plan = normalizePreorderPlan(planInputFrom(form), { unitPriceMinor, today })
  } catch (failure) {
    error = failure instanceof Error ? failure.message : "Check the plan."
  }
  // Planned so far, in basis points (PERCENT) or kobo per unit (AMOUNT).
  const values =
    form.planKind === "PLAN"
      ? [form.deposit, ...form.rows.filter(filled).map((r) => r.value)]
      : []
  const planned = values.reduce((sum, v) => {
    if (form.valueMode === "AMOUNT") return sum + Number(nairaToKobo(v) ?? "0")
    const n = Number(v.trim())
    return sum + (Number.isFinite(n) ? Math.round(n * 100) : 0)
  }, 0)
  const whole = form.valueMode === "PERCENT" ? 10_000 : unitPriceMinor
  return {
    plan,
    error,
    planned,
    remaining: whole - planned,
    whole,
    unitPriceMinor,
  }
}

export function unitShippingMinor(
  form: PreorderForm,
  suggested: string | null,
) {
  if (form.shippingMode === "LATER") return null
  return nairaToKobo(form.unitShipping) ?? suggested
}

/** The schedule a buyer of `quantity` units would see, or null while the plan is invalid. */
export function previewSchedule(
  form: PreorderForm,
  today: string,
  quantity: number,
  shippingMinor: string | null,
): PreorderScheduleLine[] | null {
  const { plan, unitPriceMinor } = planState(form, today)
  if (!plan || unitPriceMinor <= 0) return null
  try {
    return buildPreorderSchedule({
      plan,
      unitPriceMinor,
      quantity,
      unitShippingMinor: shippingMinor === null ? null : Number(shippingMinor),
      shippingMode: form.shippingMode,
      shippingDueDate: null,
    })
  } catch {
    return null
  }
}

/** Field problems the API would refuse; shown before saving. */
export function formProblems(
  form: PreorderForm,
  ctx: { today: string; lineQuantity: number | null; suggested: string | null },
) {
  const problems: Partial<Record<keyof PreorderForm | "plan", string>> = {}
  const min = units(form.minUnits)
  const max = units(form.maxUnits)
  if (form.minUnits.trim() && !min) problems.minUnits = "Enter whole units."
  if (form.maxUnits.trim() && !max) problems.maxUnits = "Enter whole units."
  if (min && max && min > max)
    problems.minUnits = "The minimum can't be more than the maximum."
  if (max && ctx.lineQuantity && max > ctx.lineQuantity)
    problems.maxUnits = `More than the ${ctx.lineQuantity} on this shipment.`
  if (!form.deadlineDate) problems.deadlineDate = "Choose the last day to book."
  else if (form.deadlineDate < ctx.today)
    problems.deadlineDate = "Choose a date from today."
  const hold = units(form.holdHours)
  if (form.paymentMode === "PAY_TO_BOOK" && (!hold || hold > 168))
    problems.holdHours = "Hold places for 1 to 168 hours."
  if (!nairaToKobo(form.unitPrice)) problems.unitPrice = "Enter the item price."
  if (form.shippingMode === "FIXED" && !unitShippingMinor(form, ctx.suggested))
    problems.unitShipping = "Enter the shipping price, or choose Set later."
  if (!form.termsText.trim()) problems.termsText = "Enter the booking terms."
  const plan = planState(form, ctx.today)
  if (plan.error) problems.plan = plan.error
  return problems
}

export function configFrom(
  form: PreorderForm,
  ctx: { suggested: string | null; basis: "MIN" | "MAX" | "PLANNED" | null },
): PreorderConfig {
  const shipping = unitShippingMinor(form, ctx.suggested)
  return {
    minUnits: units(form.minUnits),
    maxUnits: units(form.maxUnits),
    commitDeadline: new Date(
      `${form.deadlineDate}T${form.deadlineTime || "23:59"}:00+01:00`,
    ),
    paymentMode: form.paymentMode,
    holdHours: units(form.holdHours) ?? 24,
    unitPriceMinor: nairaToKobo(form.unitPrice) ?? "0",
    shippingMode: form.shippingMode,
    unitShippingMinor: form.shippingMode === "FIXED" ? shipping : null,
    shippingCalculator:
      form.shippingMode === "FIXED" && ctx.basis
        ? {
            basis: ctx.basis,
            plannedUnits: units(form.plannedUnits),
            markupKind: form.markupKind,
            markupValue: markupValueFor(form),
            fxBufferPercent: form.fxBufferPercent.trim() || "0",
          }
        : null,
    termsText: form.termsText.trim(),
    bankAccountId: form.bankAccountId || null,
    plan: planInputFrom(form),
  }
}

/** Markup as the API takes it: percent string, or kobo per unit. */
export function markupValueFor(form: PreorderForm) {
  if (form.markupKind === "AMOUNT")
    return form.markupValue.trim()
      ? (nairaToKobo(form.markupValue) ?? "0")
      : "0"
  return form.markupValue.trim() || "0"
}

/** Converts plan values when the %/₦ switch flips, so the plan keeps its shape. */
export function switchValueMode(
  form: PreorderForm,
  next: "PERCENT" | "AMOUNT",
): PreorderForm {
  if (next === form.valueMode) return form
  const price = Number(nairaToKobo(form.unitPrice) ?? "0")
  const convert = (v: string) => {
    if (!v.trim() || price <= 0) return ""
    if (next === "AMOUNT") {
      const kobo = Math.round((price * Number(v)) / 100)
      return koboToNaira(String(Math.round(kobo / 100) * 100))
    }
    const kobo = Number(nairaToKobo(v) ?? "0")
    return String(Math.round((kobo / price) * 10_000) / 100)
  }
  return {
    ...form,
    valueMode: next,
    deposit: convert(form.deposit),
    rows: form.rows.map((r) => ({ ...r, value: convert(r.value) })),
  }
}
