import { expect, test } from "bun:test"
import {
  cleanReviewText,
  productReviewHideSchema,
  productReviewReplySchema,
  productReviewWriteSchema,
  reviewerDisplayName,
  summaryAverage,
} from "./reviews"

test("review text loses tags, links and control characters", () => {
  expect(
    cleanReviewText(
      "  <b>Great</b> slides!\u0007 See www.cheap.example.com or https://x.io/a  \n\n\n\nFits  well ",
    ),
  ).toBe("Great slides! See or\n\nFits well")
  expect(cleanReviewText("Order from adafabrics.ng today")).toBe(
    "Order from today",
  )
})

test("write schema keeps stars 1–5 and empties blank text", () => {
  const base = {
    catalogItemId: "item_1",
    clientOperationId: "6f1c2b0e-8d3a-4a51-9a59-2a8d7b6f0c11",
  }
  expect(
    productReviewWriteSchema.parse({
      ...base,
      rating: 5,
      title: "  ",
      body: "<p></p>",
    }),
  ).toMatchObject({ rating: 5, title: null, body: null })
  expect(
    productReviewWriteSchema.safeParse({ ...base, rating: 0 }).success,
  ).toBe(false)
  expect(
    productReviewWriteSchema.safeParse({ ...base, rating: 6 }).success,
  ).toBe(false)
  expect(
    productReviewWriteSchema.safeParse({
      ...base,
      rating: 4,
      title: "x".repeat(81),
    }).success,
  ).toBe(false)
})

test("hide needs a listed reason, and Other needs a note", () => {
  const base = { reviewId: "r1", expectedRevision: 1 }
  expect(
    productReviewHideSchema.safeParse({ ...base, reason: "SPAM" }).success,
  ).toBe(true)
  expect(
    productReviewHideSchema.safeParse({ ...base, reason: "RUDE" }).success,
  ).toBe(false)
  expect(
    productReviewHideSchema.safeParse({ ...base, reason: "OTHER" }).success,
  ).toBe(false)
  expect(
    productReviewHideSchema.safeParse({
      ...base,
      reason: "OTHER",
      note: "Duplicate",
    }).success,
  ).toBe(true)
})

test("an empty reply is refused", () => {
  const base = { reviewId: "r1", expectedRevision: 1 }
  expect(
    productReviewReplySchema.safeParse({ ...base, reply: " <i></i> " }).success,
  ).toBe(false)
  expect(
    productReviewReplySchema.parse({ ...base, reply: " Thank you! " }).reply,
  ).toBe("Thank you!")
})

test("reviewer names show first name and last initial only", () => {
  expect(reviewerDisplayName("adaeze kalu okafor")).toBe("Adaeze O.")
  expect(reviewerDisplayName("Sani")).toBe("Sani")
  expect(reviewerDisplayName("  ")).toBe("Verified buyer")
  expect(reviewerDisplayName(null)).toBe("Verified buyer")
})

test("average has one decimal place", () => {
  expect(summaryAverage(104, 23)).toBe(4.5)
  expect(summaryAverage(0, 0)).toBeNull()
})
