import { expect, test } from "bun:test"
import {
  hideProblem,
  hideReasonLabel,
  isConflict,
  orderLine,
  overviewRow,
  replyProblem,
  reviewAgo,
  reviewDate,
  reviewErrorText,
} from "./product-reviews-model"

const now = new Date("2026-12-07T12:00:00Z")

test("dates read as today, days ago, then the date", () => {
  expect(reviewAgo("2026-12-07T08:00:00Z", now)).toBe("Today")
  expect(reviewAgo("2026-12-06T08:00:00Z", now)).toBe("Yesterday")
  expect(reviewAgo("2026-12-04T08:00:00Z", now)).toBe("3 days ago")
  expect(reviewAgo("2026-11-21T08:00:00Z", now)).toBe("21 Nov")
  expect(reviewDate("2025-10-08T08:00:00Z", now)).toBe("8 Oct 2025")
})

test("online store row leads with low ratings to answer", () => {
  expect(overviewRow(undefined).title).toBe("Reviews")
  expect(
    overviewRow({
      count: 0,
      average: null,
      toAnswer: 0,
      hidden: 0,
      items: [],
      canManage: true,
    }).meta,
  ).toBe("None yet. Buyers can review what they bought.")
  expect(
    overviewRow({
      count: 57,
      average: 4.46,
      toAnswer: 2,
      hidden: 1,
      items: [],
      canManage: true,
    }),
  ).toEqual({
    title: "2 low ratings to answer",
    meta: "4.5 average from 57 reviews",
    attention: true,
  })
  expect(
    overviewRow({
      count: 1,
      average: 5,
      toAnswer: 0,
      hidden: 0,
      items: [],
      canManage: false,
    }),
  ).toEqual({
    title: "Reviews",
    meta: "5.0 average from 1 review",
    attention: false,
  })
})

test("reply and hide forms check what the server checks", () => {
  expect(replyProblem("   ")).toBe("Write a reply first.")
  expect(replyProblem("Thank you!")).toBeNull()
  expect(replyProblem("x".repeat(1001))).toContain("1000")
  expect(hideProblem(null, "")).toBe("Choose a reason.")
  expect(hideProblem("OTHER", " ")).toBe("Say why, so the buyer understands.")
  expect(hideProblem("OTHER", "Posted twice")).toBeNull()
  expect(hideProblem("SPAM", "")).toBeNull()
})

test("hidden reason, order line and conflicts", () => {
  expect(hideReasonLabel("PERSONAL_INFORMATION")).toBe("Personal information")
  expect(hideReasonLabel("OTHER", "Posted twice")).toBe("Posted twice")
  expect(
    orderLine({
      source: "ONLINE_ORDER",
      order: { reference: "ADA-1088", orderId: null },
    }),
  ).toBe("Online order ADA-1088")
  expect(
    orderLine({
      source: "SHOP_ORDER",
      order: { reference: "ORD-012", orderId: "o1" },
    }),
  ).toBe("Shop order ORD-012")
  expect(
    orderLine({
      source: "SHOP_ORDER",
      order: { reference: null, orderId: null },
    }),
  ).toBeNull()
  const conflict = { data: { code: "CONFLICT" } }
  expect(isConflict(conflict)).toBe(true)
  expect(reviewErrorText(conflict)).toContain("latest is loaded")
  expect(reviewErrorText(new Error("Only owners."))).toBe("Only owners.")
})
