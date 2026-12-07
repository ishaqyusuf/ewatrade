import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import {
  type ProductReviewHideReason,
  REVIEW_HIDE_NOTE_MAX,
  REVIEW_REPLY_MAX,
  productReviewHideReasonLabels,
  productReviewHideReasons,
} from "@ewatrade/storefront-contracts/reviews"

export type ReviewOverview = RouterOutputs["productReviews"]["overview"]
export type ReviewListPage = RouterOutputs["productReviews"]["list"]
export type ReviewListItem = ReviewListPage["reviews"][number]
export type ReviewDetail = RouterOutputs["productReviews"]["get"]["review"]
export type ItemReviewSummary = RouterOutputs["productReviews"]["itemSummary"]

export const REVIEW_FILTERS = ["all", "to_answer", "hidden"] as const
export type ReviewFilter = (typeof REVIEW_FILTERS)[number]
export const REVIEW_FILTER_LABELS: Record<ReviewFilter, string> = {
  all: "All",
  to_answer: "To answer",
  hidden: "Hidden",
}

export const HIDE_REASONS = productReviewHideReasons
export type HideReason = ProductReviewHideReason
export const HIDE_REASON_LABELS = productReviewHideReasonLabels
export const REPLY_MAX = REVIEW_REPLY_MAX
export const HIDE_NOTE_MAX = REVIEW_HIDE_NOTE_MAX

export type ReviewAction = "reply" | "hide"

const shortDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
})
const longDay = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

/** "7 Dec" this year, "7 Dec 2025" before. */
export function reviewDate(iso: string, now = new Date()) {
  const date = new Date(iso)
  return date.getFullYear() === now.getFullYear()
    ? shortDay.format(date)
    : longDay.format(date)
}

/** "Today", "Yesterday", "3 days ago", or the date. */
export function reviewAgo(iso: string, now = new Date()) {
  const days = Math.floor(
    (now.getTime() - new Date(iso).getTime()) / 86_400_000,
  )
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return `${days} days ago`
  return reviewDate(iso, now)
}

/** The reason the buyer sees: the note for Other, else the label. */
export function hideReasonLabel(reason: HideReason, note?: string | null) {
  return reason === "OTHER" && note ? note : HIDE_REASON_LABELS[reason]
}

/** "4.5" with one decimal, or "—" before any review. */
export function averageText(average: number | null | undefined) {
  return average == null ? "—" : average.toFixed(1)
}

export function reviewCountText(count: number) {
  return `${count} ${count === 1 ? "review" : "reviews"}`
}

/** Online store row: the count to answer leads, then the average. */
export function overviewRow(overview: ReviewOverview | undefined) {
  if (!overview || (overview.count === 0 && overview.hidden === 0))
    return {
      title: "Reviews",
      meta: "None yet. Buyers can review what they bought.",
      attention: false,
    }
  const title =
    overview.toAnswer > 0
      ? `${overview.toAnswer} low ${overview.toAnswer === 1 ? "rating" : "ratings"} to answer`
      : "Reviews"
  const meta =
    overview.count > 0
      ? `${averageText(overview.average)} average from ${reviewCountText(overview.count)}`
      : `${overview.hidden} hidden`
  return { title, meta, attention: overview.toAnswer > 0 }
}

/** Someone changed the review first (compare-and-set on its revision). */
export function isConflict(error: unknown) {
  return (
    (error as { data?: { code?: string } } | null)?.data?.code === "CONFLICT"
  )
}

export function reviewErrorText(
  error: unknown,
  fallback = "That didn’t work. Try again.",
) {
  if (isConflict(error))
    return "This review changed while you had it open. The latest is loaded now; check it and try again."
  return error instanceof Error && error.message ? error.message : fallback
}

/** Reply form check, matching the server's limits. */
export function replyProblem(text: string) {
  const value = text.trim()
  if (!value) return "Write a reply first."
  if (value.length > REPLY_MAX) return `Keep it under ${REPLY_MAX} characters.`
  return null
}

/** Hide form check: a reason, and a note when the reason is Other. */
export function hideProblem(reason: HideReason | null, note: string) {
  if (!reason) return "Choose a reason."
  if (reason === "OTHER" && !note.trim())
    return "Say why, so the buyer understands."
  if (note.trim().length > HIDE_NOTE_MAX)
    return `Keep it under ${HIDE_NOTE_MAX} characters.`
  return null
}

/** "Online order ADA-1088" / "Shop order #2291" for the review's purchase. */
export function orderLine(review: Pick<ReviewDetail, "source" | "order">) {
  const reference = review.order.reference
  if (!reference) return null
  return review.source === "ONLINE_ORDER"
    ? `Online order ${reference}`
    : `Shop order ${reference}`
}
