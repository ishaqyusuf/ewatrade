import { expect, test } from "bun:test"
import {
  canCancelAfterApproval,
  exactLineTotalMinor,
  latestEmail,
  parseMoneyInput,
  requestFilterFor,
  requestStatus,
} from "./website-requests-model"

test("lifecycle statuses land in the list that needs the next step", () => {
  expect(requestFilterFor("submitted")).toBe("needs_action")
  expect(requestFilterFor("needs_information")).toBe("needs_action")
  expect(requestFilterFor("quoted")).toBe("needs_action")
  expect(requestFilterFor("payment_claimed")).toBe("needs_action")
  expect(requestFilterFor("approved")).toBe("awaiting_payment")
  expect(requestFilterFor("awaiting_payment")).toBe("awaiting_payment")
  expect(requestFilterFor("paid")).toBe("paid")
  expect(requestFilterFor("ready")).toBe("paid")
  expect(requestFilterFor("completed")).toBe("done")
  expect(requestFilterFor("declined")).toBe("done")
  expect(requestFilterFor("cancelled")).toBe("done")
  expect(requestFilterFor("withdrawn")).toBe("done")
})

test("status pill uses the shared labels", () => {
  expect(requestStatus("submitted")).toEqual({ label: "New", tone: "warn" })
  expect(requestStatus("payment_claimed").label).toBe("Payment claimed")
  expect(requestStatus("ready").tone).toBe("ok")
  expect(canCancelAfterApproval("paid")).toBe(true)
  expect(canCancelAfterApproval("completed")).toBe(false)
})

test("money input and exact line totals", () => {
  expect(parseMoneyInput("1,500")).toBe(150_000)
  expect(parseMoneyInput("12.5")).toBe(1250)
  expect(parseMoneyInput("abc")).toBeNull()
  expect(exactLineTotalMinor(150_000, "2")).toBe(300_000)
  expect(exactLineTotalMinor(333, "0.5")).toBeNull()
})

test("latest email of a kind is the newest one", () => {
  const emails = [
    {
      emailKind: "approved",
      status: "failed",
      at: "2026-11-29T10:00:00Z",
      error: "x",
    },
    {
      emailKind: "approved",
      status: "sent",
      at: "2026-11-29T09:00:00Z",
      error: null,
    },
  ]
  expect(latestEmail(emails, "approved")?.status).toBe("failed")
  expect(latestEmail(emails, "completed")).toBeNull()
  expect(latestEmail(emails, null)).toBeNull()
})
