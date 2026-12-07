import type { AppRouter } from "@ewatrade/api/trpc/routers/_app"
import {
  type ProductReviewHideReason,
  productReviewHideReasonLabels,
} from "@ewatrade/storefront-contracts/reviews"
import type { inferRouterOutputs } from "@trpc/server"

type Outputs = inferRouterOutputs<AppRouter>["productReviews"]
export type ReviewList = Outputs["list"]
export type ReviewListItem = ReviewList["reviews"][number]
export type ReviewDetail = Outputs["get"]["review"]
export type ItemReviewSummary = Outputs["itemSummary"]
export type ReviewFilter = "to_answer" | "hidden" | "all"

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
export function reviewDate(iso: string) {
  const date = new Date(iso)
  return date.getFullYear() === new Date().getFullYear()
    ? shortDay.format(date)
    : longDay.format(date)
}

/** "Today", "3 days ago", or the date. */
export function reviewAgo(iso: string) {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return `${days} days ago`
  return reviewDate(iso)
}

export function hideReasonLabel(
  reason: ProductReviewHideReason,
  note?: string | null,
) {
  return reason === "OTHER" && note
    ? note
    : productReviewHideReasonLabels[reason]
}

export function reviewsPath(reviewId?: string) {
  return reviewId
    ? `/reviews?review=${encodeURIComponent(reviewId)}`
    : "/reviews"
}

/** Someone changed the review first (compare-and-set on its revision). */
export function isConflict(error: unknown) {
  return (
    (error as { data?: { code?: string } } | null)?.data?.code === "CONFLICT"
  )
}

export function errorMessage(error: unknown) {
  if (isConflict(error))
    return "This review changed while you had it open. The latest is loaded now; check it and try again."
  return error instanceof Error ? error.message : "That didn't work. Try again."
}
