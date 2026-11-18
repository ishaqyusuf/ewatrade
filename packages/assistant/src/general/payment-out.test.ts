import { expect, test } from "bun:test"
import { isMoneyAccountCreateIntent } from "./money-account-create"
import {
  isAlreadySentReply,
  isMyAccountReply,
  isNotYetReply,
  isOwnMoneyAccountName,
  isSomeoneIPaidReply,
  paymentOutAction,
  paymentOutFactsFromText,
  paymentOutFromForm,
  paymentOutIntent,
  paymentOutQuestion,
  paymentOutStep,
} from "./payment-out"
import { isSimpleExpenseIntent } from "./simple-expense"
import { isSimpleMoneyInIntent } from "./simple-money-in"
import { isSimpleTransferIntent } from "./simple-transfer"

const accounts = [
  { name: "Cash till Yaba", purpose: "CASH" },
  { name: "Main bank", purpose: "BANK" },
  { name: "POS wallet", purpose: "CLEARING" },
  { name: "Bisi Opay", purpose: "BANK" },
]

test("outside recipients, amounts, accounts, dates and summaries", () => {
  for (const [text, wording, facts] of [
    [
      "20,000 naira transfer to Alaja",
      "record",
      { amountMinor: 2000000, recipientName: "Alaja" },
    ],
    [
      "20k sent to Alaja from Main bank yesterday",
      "record",
      {
        amountMinor: 2000000,
        recipientName: "Alaja",
        fromAccountName: "Main bank",
      },
    ],
    [
      "paid Alaja 5k",
      "record",
      { amountMinor: 500000, recipientName: "Alaja" },
    ],
    [
      "transfer 20k to Alaja for fuel",
      "record",
      { amountMinor: 2000000, recipientName: "Alaja", summary: "fuel" },
    ],
    [
      "20k to Alaja from Main bank tomorrow",
      "record",
      {
        amountMinor: 2000000,
        recipientName: "Alaja",
        fromAccountName: "Main bank",
      },
    ],
    [
      "move 20k to Alaja",
      "move",
      { amountMinor: 2000000, recipientName: "Alaja" },
    ],
    [
      "send 20k to Alaja",
      "send",
      { amountMinor: 2000000, recipientName: "Alaja" },
    ],
    ["pay Alaja 5k", "send", { amountMinor: 500000, recipientName: "Alaja" }],
    [
      "sent 20k to Alaja from Main bank this morning",
      "record",
      { recipientName: "Alaja", fromAccountName: "Main bank" },
    ],
  ] as const) {
    expect(paymentOutIntent(text)).toBe(wording)
    expect(paymentOutFactsFromText(text)).toMatchObject(facts)
  }
})

test("routing: own accounts stay moves; other workflows keep their own", () => {
  // The handler checks the name against the Book: own → move, else payment out.
  expect(isOwnMoneyAccountName("Main bank", accounts)).toBe(true)
  expect(isOwnMoneyAccountName("main BANK", accounts)).toBe(true)
  expect(isOwnMoneyAccountName("cash", accounts)).toBe(true)
  expect(isOwnMoneyAccountName("New bank", accounts)).toBe(true)
  expect(isOwnMoneyAccountName("Alaja", accounts)).toBe(false)
  expect(
    paymentOutFactsFromText(
      "move 10k from Cash till Yaba to Main bank for XYZ",
    ),
  ).toMatchObject({ recipientName: "Main bank" })
  expect(
    isSimpleTransferIntent("move 10k from Cash till Yaba to Main bank"),
  ).toBe(true)
  // Spending, money in and new accounts never become a payment out.
  expect(paymentOutIntent("spent 5k on feed from Shop cash")).toBeUndefined()
  expect(isSimpleExpenseIntent("spent 5k on feed from Shop cash")).toBe(true)
  expect(paymentOutIntent("put 20k into Shop cash")).toBeUndefined()
  expect(isSimpleMoneyInIntent("put 20k into Shop cash")).toBe(true)
  expect(paymentOutIntent("create bank account")).toBeUndefined()
  expect(isMoneyAccountCreateIntent("create bank account")).toBe(true)
  for (const text of [
    "paid rent 50k",
    "paid the supplier 20k",
    "transfer receipt",
    "send payment link to Ada",
    "move 5k from Shop cash to my Opay",
    "how much did I send to Alaja?",
    "refund 5k to Ada",
  ])
    expect(paymentOutIntent(text)).toBeUndefined()
})

test("steps: questions in the Workshop order, ask fields only while open", () => {
  const base = paymentOutAction.parse({
    action: "money_payment_out",
    amountMinor: 2000000,
    recipientName: "Alaja",
  })
  expect(paymentOutStep(base)).toBe("from")
  expect(paymentOutStep({ ...base, ask: "who" })).toBe("who")
  expect(paymentOutStep({ ...base, ask: "sent" })).toBe("sent")
  const paid = {
    ...base,
    fromMoneyAccountId: "main",
    fromAccountName: "Main bank",
    expenseCategoryId: "opex",
    bookId: "book",
    ask: "summary" as const,
  }
  expect(paymentOutStep(paid)).toBe("summary")
  expect(paymentOutStep({ ...paid, ask: undefined })).toBe("review")
  expect(paymentOutStep({ ...paid, summary: "shop repairs" })).toBe("review")
  // An owner withdrawal has no category.
  expect(
    paymentOutStep({
      ...paid,
      type: "OWNER_WITHDRAWAL",
      expenseCategoryId: undefined,
      ask: undefined,
    }),
  ).toBe("review")
  expect(
    paymentOutStep({ ...paid, type: "EXPENSE", expenseCategoryId: undefined }),
  ).toBe("category")
  expect(paymentOutQuestion(base, { currencyCode: "NGN" })?.question).toBe(
    "Alaja isn't one of your accounts. Which account did the ₦20,000.00 leave?",
  )
  expect(
    paymentOutQuestion({ ...base, ask: "who" }, { currencyCode: "NGN" }),
  ).toEqual({
    question: "Is Alaja one of your accounts? None of them is called Alaja.",
    choices: [
      { label: "Someone I paid", text: "Someone I paid" },
      { label: "My account", text: "My account" },
    ],
  })
  expect(
    paymentOutQuestion({ ...base, ask: "sent" }, { currencyCode: "NGN" })
      ?.question,
  ).toBe("Did the ₦20,000.00 already go to Alaja?")
  expect(
    paymentOutQuestion({ ...paid }, { currencyCode: "NGN", channel: true })
      ?.question,
  ).toBe("Add a summary?\n\nReply *Add summary* or *Skip*.")
  expect(
    paymentOutQuestion({ ...base, ask: "date" }, { currencyCode: "NGN" })
      ?.question,
  ).toBe(
    "⚠️ Payments can't be dated after today.\nWhen did the ₦20,000.00 leave?",
  )
  expect(isSomeoneIPaidReply("Someone I paid")).toBe(true)
  expect(isMyAccountReply("My account")).toBe(true)
  expect(isAlreadySentReply("Already sent")).toBe(true)
  expect(isNotYetReply("Not yet")).toBe(true)
  // Unused optional fields stay absent for older apps.
  expect(Object.keys(base).sort()).toEqual([
    "action",
    "amountMinor",
    "recipientName",
  ])
})

test("type and category corrections; editor fields", () => {
  expect(paymentOutFactsFromText("type expense")).toEqual({ type: "EXPENSE" })
  expect(paymentOutFactsFromText("Owner withdrawal")).toEqual({
    type: "OWNER_WITHDRAWAL",
  })
  expect(paymentOutFactsFromText("category Transport")).toEqual({
    categoryName: "Transport",
    type: "EXPENSE",
  })
  expect(paymentOutFactsFromText("amount 15k")).toEqual({
    amountMinor: 1500000,
  })
  expect(paymentOutFactsFromText("summary shop repairs")).toEqual({
    summary: "shop repairs",
  })
  const initial = paymentOutAction.parse({
    action: "money_payment_out",
    amountMinor: 2000000,
    recipientName: "Alaja",
    bookId: "book",
    effectiveAt: "2026-11-17T11:00:00.000Z",
  })
  expect(
    paymentOutFromForm(initial, {
      amount: "25,000",
      recipientName: "Alaja",
      fromMoneyAccountId: "main",
      fromAccountName: "Main bank",
      type: "OWNER_WITHDRAWAL",
      expenseCategoryId: "opex",
      effectiveAt: initial.effectiveAt,
      summary: " ",
    }),
  ).toEqual({
    ok: true,
    payload: {
      action: "money_payment_out",
      amountMinor: 2500000,
      recipientName: "Alaja",
      fromMoneyAccountId: "main",
      fromAccountName: "Main bank",
      type: "OWNER_WITHDRAWAL",
      effectiveAt: "2026-11-17T11:00:00.000Z",
      bookId: "book",
    },
  })
  expect(
    paymentOutFromForm(initial, {
      amount: "0",
      recipientName: "Alaja",
      type: "PAYMENT_OUT",
      summary: "",
    }),
  ).toEqual({ ok: false, error: "Enter the amount paid." })
})
