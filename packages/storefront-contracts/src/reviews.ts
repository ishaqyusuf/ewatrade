import { z } from "zod"

/**
 * Product reviews (storefront reviews plan RV-01..RV-05). Only verified buyers
 * write; anyone reads published reviews; the business replies and hides with a
 * listed reason, and never edits the buyer's words.
 */

export const REVIEW_TITLE_MAX = 80
export const REVIEW_BODY_MAX = 2_000
export const REVIEW_REPLY_MAX = 1_000
export const REVIEW_HIDE_NOTE_MAX = 300
export const REVIEW_PAGE_SIZE = 10
/** Owner decision D2: a buyer can review for 12 months after fulfilment. */
export const REVIEW_WINDOW_DAYS = 365

export const productReviewHideReasons = [
  "ABUSIVE",
  "SPAM",
  "PERSONAL_INFORMATION",
  "NOT_ABOUT_PRODUCT",
  "OTHER",
] as const
export type ProductReviewHideReason = (typeof productReviewHideReasons)[number]

export const productReviewHideReasonLabels: Record<
  ProductReviewHideReason,
  string
> = {
  ABUSIVE: "Abusive or hateful",
  SPAM: "Spam or advertising",
  PERSONAL_INFORMATION: "Personal information",
  NOT_ABOUT_PRODUCT: "Not about this product",
  OTHER: "Other",
}

const TAG = /<[^>]*>/g
const URL =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|ng|io|co|shop|store|xyz|info|biz|me|app|link|ly)(?:\/\S*)?/gi
/** Drops control characters except tab and newline. */
function dropControls(value: string) {
  let out = ""
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code === 9 || code === 10 || (code >= 32 && code !== 127)) out += char
  }
  return out
}

/** Trim, drop HTML tags, links and control characters, keep at most one blank line. */
export function cleanReviewText(value: string) {
  return dropControls(value)
    .replace(TAG, "")
    .replace(URL, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

const optionalText = (max: number) =>
  z
    .string()
    .max(max * 2)
    .optional()
    .nullable()
    .transform((value) => {
      const cleaned = value ? cleanReviewText(value) : ""
      return cleaned ? cleaned : null
    })
    .refine((value) => value === null || value.length <= max, {
      message: `Keep it under ${max} characters.`,
    })

export const productReviewWriteSchema = z
  .object({
    catalogItemId: z.string().min(1).max(64),
    rating: z.number().int().min(1).max(5),
    title: optionalText(REVIEW_TITLE_MAX),
    body: optionalText(REVIEW_BODY_MAX),
    clientOperationId: z.string().uuid(),
    /** Revision the customer edited; absent when writing a new review. */
    expectedRevision: z.number().int().positive().optional(),
  })
  .strict()
export type ProductReviewWrite = z.input<typeof productReviewWriteSchema>

export const productReviewDeleteSchema = z
  .object({
    reviewId: z.string().min(1).max(64),
    expectedRevision: z.number().int().positive(),
  })
  .strict()

export const productReviewReplySchema = z
  .object({
    reviewId: z.string().min(1).max(64),
    expectedRevision: z.number().int().positive(),
    reply: z
      .string()
      .max(REVIEW_REPLY_MAX * 2)
      .transform(cleanReviewText)
      .refine((value) => value.length > 0, { message: "Write a reply." })
      .refine((value) => value.length <= REVIEW_REPLY_MAX, {
        message: `Keep the reply under ${REVIEW_REPLY_MAX} characters.`,
      }),
  })
  .strict()

export const productReviewHideSchema = z
  .object({
    reviewId: z.string().min(1).max(64),
    expectedRevision: z.number().int().positive(),
    reason: z.enum(productReviewHideReasons),
    note: z
      .string()
      .max(REVIEW_HIDE_NOTE_MAX * 2)
      .optional()
      .nullable()
      .transform((value) => (value ? cleanReviewText(value) : "") || null),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.reason === "OTHER" && !value.note)
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a short note for Other.",
      })
    if (value.note && value.note.length > REVIEW_HIDE_NOTE_MAX)
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: `Keep the note under ${REVIEW_HIDE_NOTE_MAX} characters.`,
      })
  })

export const productReviewRevisionSchema = z
  .object({
    reviewId: z.string().min(1).max(64),
    expectedRevision: z.number().int().positive(),
  })
  .strict()

/** "Adaeze K." from a display name; never the full surname, phone or email. */
export function reviewerDisplayName(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean)
  const first = parts[0]
  if (!first) return "Verified buyer"
  const last = parts.length > 1 ? parts[parts.length - 1] : ""
  const initial = last ? ` ${last[0]?.toUpperCase()}.` : ""
  return `${first[0]?.toUpperCase()}${first.slice(1)}${initial}`
}

export type ProductReviewStars = [number, number, number, number, number]

export type ProductReviewSummaryView = {
  count: number
  /** One decimal place; null without reviews. */
  average: number | null
  /** Count per star, index 0 = 1 star. */
  stars: ProductReviewStars
}

export type ProductReviewOptionAverage = {
  optionName: string
  count: number
  average: number
}

export type PublicProductReview = {
  id: string
  rating: number
  title: string | null
  body: string | null
  reviewer: string
  optionName: string
  createdAt: string
  edited: boolean
  reply: { text: string; at: string } | null
}

export type PublicProductReviewPage = {
  summary: ProductReviewSummaryView
  /** Options buyers bought, for the "Bought in size" filter (2+ options only). */
  options: ProductReviewOptionAverage[]
  reviews: PublicProductReview[]
  nextCursor: string | null
}

/** What the product page shows the signed-in customer about their own review. */
export type OwnProductReviewState =
  | { kind: "signed-out" }
  | { kind: "not-eligible" }
  | {
      kind: "can-review"
      optionName: string
      /** When the order was ready or completed (ISO). */
      boughtAt: string
      /** Customer-facing order reference. */
      orderRef: string
    }
  | {
      kind: "reviewed"
      review: PublicProductReview & {
        revision: number
        hidden: { reason: ProductReviewHideReason; note: string | null } | null
      }
    }

/** One product page load: the public list and, when signed in, the customer's own state. */
export type StorefrontProductReviews = {
  page: PublicProductReviewPage
  own: OwnProductReviewState
}

/** Account page: "Your reviews" and "Waiting for your review". */
export type StorefrontReviewAccount = {
  reviews: {
    id: string
    catalogItemId: string
    itemName: string
    rating: number
    title: string | null
    body: string | null
    revision: number
    createdAt: string
    hidden: { reason: ProductReviewHideReason; note: string | null } | null
    reply: boolean
  }[]
  waiting: {
    catalogItemId: string
    itemName: string
    optionName: string
    orderRef: string
    fulfilledAt: string
  }[]
}

export function summaryAverage(sum: number, count: number) {
  return count > 0 ? Math.round((sum / count) * 10) / 10 : null
}
