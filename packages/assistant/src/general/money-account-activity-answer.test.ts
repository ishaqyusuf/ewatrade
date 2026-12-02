import { afterEach, expect, setSystemTime, test } from "bun:test"
import { renderWhatsAppFinalReply } from "../channels/render"
import { generalAnswerSchema } from "./contracts"
import {
  generalMoneyAccountActivityAnswer,
  moneyAccountActivityDays,
  moneyAccountActivitySubline,
  moneyAccountNotFoundAnswer,
  moneyAccountTransactionsRequest,
} from "./money-account-activity-answer"

const now = new Date("2026-11-18T13:00:00.000Z")
afterEach(() => setSystemTime())
const origin = { tenantId: "tenant", storeId: "store" }
// Main bank after 21f and 21h: ₦1,240,000 + ₦10,000 − ₦20,000 (Workshop 21m).
const activity = {
  accountId: "main",
  bookId: "book",
  account: "Main bank ··4417",
  currencyCode: "NGN",
  timeZone: "Africa/Lagos",
  balanceMinor: "123000000",
  rows: [
    {
      title: "Alaja",
      kind: "Payment out",
      note: "shop repairs",
      effectiveAt: "2026-11-18T07:43:00.000Z",
      amountMinor: "-2000000",
      balanceAfterMinor: "123000000",
    },
    {
      title: "From Cash till Yaba",
      kind: "Transfer",
      note: "XYZ",
      effectiveAt: "2026-11-18T06:56:00.000Z",
      amountMinor: "1000000",
      balanceAfterMinor: "125000000",
    },
    {
      title: "Musa Ibrahim",
      kind: "Payment received",
      effectiveAt: "2026-11-17T10:00:00.000Z",
      amountMinor: "6200000",
    },
    {
      title: "Transport",
      effectiveAt: "2026-11-16T10:00:00.000Z",
      amountMinor: "-1500000",
    },
  ],
  more: true,
  origin,
}

test("plain transactions requests name the account; other reads keep their owners", () => {
  for (const [text, name] of [
    ["show Main bank transactions", "Main bank"],
    ["Show Main bank transactions?", "Main bank"],
    ["last transactions in Cash till Yaba", "Cash till Yaba"],
    ["show me the latest 5 transactions on Main bank account", "Main bank"],
    ["Main bank history", "Main bank"],
    ["transactions for POS wallet", "POS wallet"],
  ] as const)
    expect(moneyAccountTransactionsRequest(text)).toBe(name)
  for (const text of [
    "show transactions",
    "show me transactions",
    "my transactions",
    "customer transactions",
    "show sales history",
    "Musa's statement from the customer ledger",
    "show account balances",
    "move 20k to Alaja",
  ])
    expect(moneyAccountTransactionsRequest(text)).toBeUndefined()
})

test("the answer carries balance, rows newest first and the account link scope", () => {
  const answer = generalAnswerSchema.parse(
    generalMoneyAccountActivityAnswer(activity, now.toISOString()),
  )
  expect(answer.title).toBe("Main bank ··4417")
  expect(answer.value).toBe("₦1,230,000.00")
  expect(answer.summary).toBe("Balance now")
  expect(answer.accountActivity?.rows).toHaveLength(4)
  expect(answer.detail).toContain("Payment out")
  expect(moneyAccountActivityDays(activity, now).map((day) => day.day)).toEqual(
    ["Today", "Yesterday, 17 Nov", "Mon 16 Nov"],
  )
  expect(
    moneyAccountActivitySubline(activity.rows[0] as never, "Africa/Lagos", now),
  ).toBe("Payment out · shop repairs · Today, 8:43 am")
  // A malformed activity is dropped, never the whole answer.
  expect(
    generalAnswerSchema.parse({
      ...answer,
      accountActivity: { ...activity, rows: "bad" },
    }).accountActivity,
  ).toBeUndefined()
})

test("WhatsApp lists the latest rows by day with View all; unknown accounts offer to add one", () => {
  setSystemTime(now)
  const reply = renderWhatsAppFinalReply(
    [
      { type: "text", text: "Here are the latest transactions on Main bank." },
      {
        type: "data-general-answer",
        data: generalMoneyAccountActivityAnswer(activity, now.toISOString()),
      },
    ],
    {
      trustedAppOrigin: "https://dash.ewatrade.com",
      currentScope: origin,
    },
  )
  const text = reply.chunks.join("\n")
  expect(text).toContain("💰 *Main bank ··4417*")
  expect(text).toContain("Balance: *₦1,230,000.00*")
  expect(text).toContain(
    "*Today*\n- −₦20,000.00 · Alaja · _shop repairs_\n- +₦10,000.00 · From Cash till Yaba · _XYZ_",
  )
  expect(text).toContain("- −₦15,000.00 · Transport")
  expect(text).toContain(
    "View all in EwaTrade:\nhttps://dash.ewatrade.com/finance/accounts?financeAccountId=main",
  )
  // Another Store's read never links.
  expect(
    renderWhatsAppFinalReply(
      [
        {
          type: "data-general-answer",
          data: generalMoneyAccountActivityAnswer(activity, now.toISOString()),
        },
      ],
      {
        trustedAppOrigin: "https://dash.ewatrade.com",
        currentScope: { tenantId: "tenant", storeId: "other" },
      },
    ).chunks.join("\n"),
  ).not.toContain("financeAccountId")
  const missing = generalAnswerSchema.parse(
    moneyAccountNotFoundAnswer(
      "GTBank",
      ["Main bank", "Cash till Yaba"],
      "NGN",
    ),
  )
  expect(missing.summary).toBe("None of your accounts is called GTBank.")
  expect(missing.chatChoices?.map((choice) => choice.title)).toEqual([
    "Add account",
    "All accounts",
  ])
  expect(missing.detail).toContain("Main bank, Cash till Yaba")
})
