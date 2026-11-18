import { expect, test } from "bun:test"
import {
  acknowledgeBelowZero,
  belowZeroNeedsAnswer,
  belowZeroQuestion,
  belowZeroReviewLine,
  isChangeAccountReply,
  isRecordAnywayReply,
  nextBelowZeroWarning,
} from "./below-zero"
import {
  paymentOutAction,
  paymentOutQuestion,
  paymentOutStep,
} from "./payment-out"
import {
  simpleTransferAction,
  simpleTransferQuestion,
  simpleTransferStep,
} from "./simple-transfer"

// Cash till Surulere holds ₦96,200; ₦100,000 leaves −₦3,800 (Workshop 21l).
const surulere = {
  accountId: "surulere",
  amountMinor: 10_000_000,
  balanceMinor: 9_620_000n,
}

test("warns only below zero and binds Record anyway to account and amount", () => {
  expect(
    nextBelowZeroWarning(undefined, { ...surulere, amountMinor: 9_620_000 }),
  ).toBeUndefined()
  const warning = nextBelowZeroWarning(undefined, surulere)
  expect(warning).toEqual({
    accountId: "surulere",
    amountMinor: 10_000_000,
    balanceMinor: "9620000",
  })
  expect(belowZeroNeedsAnswer(undefined, surulere)).toBe(true)
  const acknowledged = acknowledgeBelowZero(warning, {
    accountId: "surulere",
    amountMinor: 10_000_000,
  })
  expect(acknowledged?.acknowledged).toBe(true)
  // Same account and amount: still acknowledged, even as the balance moves.
  expect(
    nextBelowZeroWarning(acknowledged, { ...surulere, balanceMinor: 0n })
      ?.acknowledged,
  ).toBe(true)
  expect(belowZeroNeedsAnswer(acknowledged, surulere)).toBe(false)
  // Another amount or account asks again.
  expect(
    belowZeroNeedsAnswer(acknowledged, {
      ...surulere,
      amountMinor: 11_000_000,
    }),
  ).toBe(true)
  expect(
    belowZeroNeedsAnswer(acknowledged, { ...surulere, accountId: "yaba" }),
  ).toBe(true)
})

test("warning and review copy match the Workshop", () => {
  const warning = nextBelowZeroWarning(undefined, surulere)
  if (!warning) throw Error("Expected a warning")
  expect(
    belowZeroQuestion(warning, {
      accountName: "Cash till Surulere",
      currencyCode: "NGN",
      channel: true,
    }),
  ).toEqual({
    question:
      "⚠️ Cash till Surulere has *₦96,200.00*.\nTaking out ₦100,000.00 leaves it at *−₦3,800.00*.\n\nReply *Record anyway* or *Change account*.",
    choices: [
      { label: "Record anyway", text: "Record anyway" },
      { label: "Change account", text: "Change account" },
    ],
  })
  expect(
    belowZeroQuestion(warning, {
      accountName: "Cash till Surulere",
      currencyCode: "NGN",
    }).question,
  ).toBe(
    "Cash till Surulere would go below zero. It has ₦96,200.00. Taking out ₦100,000.00 leaves −₦3,800.00.",
  )
  expect(belowZeroReviewLine(warning, "Cash till Surulere", "NGN")).toBe(
    "⚠️ Below zero: Cash till Surulere goes to −₦3,800.00",
  )
  for (const text of ["Record anyway", "record it anyway", "Yes, record it"])
    expect(isRecordAnywayReply(text)).toBe(true)
  for (const text of ["Change account", "use another account"])
    expect(isChangeAccountReply(text)).toBe(true)
  expect(isRecordAnywayReply("record 20k")).toBe(false)
})

test("moves and payments out stop at the warning until Record anyway", () => {
  const warning = nextBelowZeroWarning(undefined, surulere)
  const move = simpleTransferAction.parse({
    action: "money_transfer_simple",
    amountMinor: 10_000_000,
    fromMoneyAccountId: "surulere",
    fromAccountName: "Cash till Surulere",
    toMoneyAccountId: "main",
    toAccountName: "Main bank",
    note: "end of day",
    belowZero: warning,
  })
  expect(simpleTransferStep(move)).toBe("balance")
  expect(
    simpleTransferQuestion(move, { currencyCode: "NGN" })?.choices,
  ).toHaveLength(2)
  expect(
    simpleTransferStep({
      ...move,
      belowZero: acknowledgeBelowZero(warning, {
        accountId: "surulere",
        amountMinor: 10_000_000,
      }),
    }),
  ).toBe("review")
  // A stored draft without a warning has no such field for older apps.
  expect(
    JSON.stringify(
      simpleTransferAction.parse({ ...move, belowZero: undefined }),
    ),
  ).not.toContain("belowZero")
  const payment = paymentOutAction.parse({
    action: "money_payment_out",
    amountMinor: 10_000_000,
    recipientName: "Alaja",
    fromMoneyAccountId: "surulere",
    fromAccountName: "Cash till Surulere",
    expenseCategoryId: "opex",
    bookId: "book",
    summary: "repairs",
    belowZero: warning,
  })
  expect(paymentOutStep(payment)).toBe("balance")
  expect(
    paymentOutQuestion(payment, { currencyCode: "NGN", channel: true })
      ?.question,
  ).toContain("Taking out ₦100,000.00 leaves it at *−₦3,800.00*")
})
