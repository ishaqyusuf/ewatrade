import {
  calendarWindow,
  calendarZone,
  dateKeyFormatter,
} from "@/lib/business-calendar"
import type { GreenTillTint } from "@/lib/green-till-theme"
import { formatMinorMoney } from "@ewatrade/utils"
import { businessDayStart, shiftDayKey } from "@ewatrade/utils/business-day"
import type { StatusPillTone } from "../green-till/kit"

export function salesWindows(now: Date, timeZone = calendarZone()) {
  const day = dateKeyFormatter(timeZone)(now)
  const today = calendarWindow(day, timeZone)
  return {
    today,
    yesterday: {
      createdAfter: businessDayStart(shiftDayKey(day, -1), timeZone),
      createdBefore: today.createdAfter,
    },
  }
}

/** Order statuses that count as sales (not drafts, cancellations or refunds). */
export const SALE_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "FULFILLING",
  "READY_FOR_PICKUP",
  "OUT_FOR_DELIVERY",
  "COMPLETED",
] as const

/** Change vs yesterday, or null when yesterday had no sales to compare with. */
export function salesDelta(todayMinor: number, yesterdayMinor: number) {
  if (yesterdayMinor <= 0) return null
  const change = ((todayMinor - yesterdayMinor) / yesterdayMinor) * 100
  const rounded = Math.round(Math.abs(change))
  return {
    direction: change >= 0 ? ("up" as const) : ("down" as const),
    value: `${rounded}%`,
  }
}

export function timeLabel(date: Date | string, timeZone?: string) {
  if (timeZone)
    return new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(date))
  const value = new Date(date)
  return `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`
}

export function countLabel(count: number, singular: string, plural?: string) {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`
}

/**
 * The done "Add what you sell" step on the first-order Home (Workshop 01):
 * "3 items ready to sell" from the server's count of active items, or the
 * plain label while that count is loading, offline or unavailable.
 */
export function firstOrderCatalogStepSub(activeItemCount?: number) {
  return activeItemCount && activeItemCount > 0
    ? `${countLabel(activeItemCount, "item")} ready to sell`
    : "Ready to sell"
}

/** The payment pill on a recent order row. */
export function orderPaymentPill(order: {
  amountPaidMinor: number
  balanceDueMinor: number
  paymentStatus?: string
  status: string
}): { label: string; tone: StatusPillTone } {
  if (order.status === "CANCELLED") return { label: "Cancelled", tone: "muted" }
  // A completed order whose money all went back is refunded, not paid.
  if (order.status === "REFUNDED" || order.paymentStatus === "REFUNDED")
    return { label: "Refunded", tone: "muted" }
  if (order.status === "DRAFT") return { label: "Draft", tone: "muted" }
  if (order.balanceDueMinor <= 0) return { label: "Paid", tone: "ok" }
  if (order.amountPaidMinor > 0) return { label: "Part paid", tone: "warn" }
  return { label: "Unpaid", tone: "danger" }
}

const AVATAR_TINTS: GreenTillTint[] = ["mint", "sky", "lilac", "amber"]

export function recordAvatar(name: string, index: number) {
  const tint = AVATAR_TINTS[index % AVATAR_TINTS.length] as GreenTillTint
  const trimmed = name.trim()
  if (!trimmed || trimmed.toLowerCase() === "walk-in customer")
    return { icon: "Store" as const, tint }
  const initials = trimmed
    .split(/\s+/)
    .map((part) => Array.from(part)[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase()
  return { initials, tint }
}

export type GreenTillHomeStage =
  | "blocked"
  | "loading"
  | "setup"
  | "first-order"
  | "everyday"

/** Which Home to show for an owner. */
export function greenTillHomeStage(input: {
  catalog: "empty" | "unfinished" | "ready"
  hasOrderHistory: boolean
  workspace:
    | "available"
    | "cached"
    | "loading"
    | "offline-unknown"
    | "unavailable"
}): GreenTillHomeStage {
  if (input.workspace === "loading") return "loading"
  if (
    input.workspace === "unavailable" ||
    input.workspace === "offline-unknown"
  )
    return "blocked"
  if (input.hasOrderHistory) return "everyday"
  return input.catalog === "ready" ? "first-order" : "setup"
}

/** Money as the Home design shows it: no ".00" on whole amounts. */
export function homeMoney(valueMinor: number, currencyCode: string) {
  const formatted = formatMinorMoney(valueMinor, currencyCode)
  return Number.isInteger(valueMinor / 100)
    ? formatted.replace(/\.00$/, "")
    : formatted
}

/**
 * Home's Ask bar chips (Workshop 01 Home v2): questions the assistant answers
 * directly, without a query of their own on Home. Unpaid and sold-today show
 * only when Home's figures have them. Running low is for the owner's Home
 * (reps can't read stock); the assistant uses each product's saved
 * low-stock level, or says none is set.
 */
export function homeAskQuestions(input: {
  unpaidOrders?: number
  soldToday?: number
  mine?: boolean
}) {
  const questions: string[] = []
  if (input.unpaidOrders && input.unpaidOrders > 0)
    questions.push("Which orders are unpaid?")
  if (input.soldToday && input.soldToday > 0)
    questions.push(input.mine ? "What did I sell today?" : "What sold today?")
  if (!input.mine) questions.push("What’s running low?")
  return questions
}
