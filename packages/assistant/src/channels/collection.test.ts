import { expect, test } from "bun:test"
import { paymentOutAction } from "../general/payment-out"
import { simpleExpenseAction } from "../general/simple-expense"
import { simpleMoneyInAction } from "../general/simple-money-in"
import { simpleSaleAction } from "../general/simple-sale"
import { simpleTransferAction } from "../general/simple-transfer"
import { whatsAppDraftCollectionReply } from "./collection"

test("an incomplete expense asks all known gaps together without asking optional fields", () => {
  const reply = whatsAppDraftCollectionReply(
    simpleExpenseAction.parse({
      action: "expense_record_simple",
    }),
  )
  for (const detail of [
    "Amount",
    "expense was for",
    "already been paid",
    "If already paid",
    "category",
  ])
    expect(reply).toContain(detail)
  expect(reply).not.toMatch(/payee|date|description|bookId|attachment|photo/i)
  const unpaid = whatsAppDraftCollectionReply(
    simpleExpenseAction.parse({
      action: "expense_record_simple",
      amountMinor: 500000,
      description: "Feed",
      paid: false,
      bookId: "book",
      expenseCategoryId: "category",
    }),
  )
  expect(unpaid).toBe("Draft ready for review.")
})

test("owner funds and transfers ask only unresolved requirements, retaining known names as choices", () => {
  const money = whatsAppDraftCollectionReply(
    simpleMoneyInAction.parse({
      action: "money_in_record",
    }),
  )
  expect(money).toContain("1. Amount.")
  expect(money).toContain("2. Account name")
  const transfer = whatsAppDraftCollectionReply(
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 500000,
      fromMoneyAccountId: "cash",
      fromAccountName: "Shop cash",
      toAccountName: "PalmPay",
    }),
  )
  expect(transfer).toContain("destination matching “PalmPay”")
  expect(transfer).not.toContain("Amount.")
  expect(transfer).not.toContain("Source account")
  expect(transfer).not.toContain("Shop cash")
  // A changed source (21l Change account) asks one question, answered from the account list.
  expect(
    whatsAppDraftCollectionReply(
      simpleTransferAction.parse({
        action: "money_transfer_simple",
        amountMinor: 10000000,
        toMoneyAccountId: "bank",
        toAccountName: "Main bank",
      }),
    ),
  ).toBe("Which account did the ₦100,000.00 come from?")
  expect(
    whatsAppDraftCollectionReply(
      simpleMoneyInAction.parse({
        action: "money_in_record",
        amountMinor: 500000,
        moneyAccountId: "cash",
      }),
    ),
  ).toBe("Draft ready for review.")
})

test("a partially paid sale asks total and description in one reply without repeating resolved customer/account/amount", () => {
  const sale = simpleSaleAction.parse({
    action: "sale_record",
    receivedMinor: 500000,
    partial: true,
    moneyAccountId: "cash",
    accountName: "Shop cash",
    customerId: "ada",
    customerName: "Ada",
  })
  const reply = whatsAppDraftCollectionReply(sale)
  expect(reply).toContain("1. Full sale total")
  expect(reply).toContain("2. What was sold")
  expect(reply).not.toMatch(
    /receiving account|which customer|amount already received for/i,
  )
  expect(
    whatsAppDraftCollectionReply({
      ...sale,
      totalMinor: 800000,
      description: "Egg",
    }),
  ).toBe("Draft ready for review.")
})

test("customer ambiguity remains explicit and optional customer identity is not invented", () => {
  const sale = simpleSaleAction.parse({
    action: "sale_record",
    receivedMinor: 500000,
    moneyAccountId: "cash",
    description: "Egg",
    customerName: "Ada",
  })
  expect(whatsAppDraftCollectionReply(sale)).toContain(
    "Which customer matches “Ada”",
  )
  expect(
    whatsAppDraftCollectionReply({ ...sale, customerName: undefined }),
  ).toBe("Draft ready for review.")
})

test("a complete move without a summary asks Add summary or Skip once", () => {
  const draft = simpleTransferAction.parse({
    action: "money_transfer_simple",
    amountMinor: 5000000,
    fromMoneyAccountId: "pos",
    toMoneyAccountId: "main",
    summaryPrompt: "ask",
  })
  expect(whatsAppDraftCollectionReply(draft)).toBe(
    "Add a summary?\n_A few words on what the ₦50,000.00 is for._\n\nReply *Add summary* or *Skip*.",
  )
  expect(
    whatsAppDraftCollectionReply({ ...draft, summaryPrompt: "adding" }),
  ).toBe("Send the summary, like `end of day` or `rent`.")
  expect(whatsAppDraftCollectionReply({ ...draft, note: "XYZ" })).toBe(
    "Draft ready for review.",
  )
})

test("a payment out asks one question at a time on WhatsApp and Telegram", () => {
  const draft = paymentOutAction.parse({
    action: "money_payment_out",
    amountMinor: 2000000,
    recipientName: "Alaja",
  })
  expect(whatsAppDraftCollectionReply(draft)).toBe(
    "💸 *Alaja* isn't one of your accounts, so this is a payment out.\nWhich account did the ₦20,000.00 leave? Send the account name.",
  )
  expect(whatsAppDraftCollectionReply({ ...draft, ask: "who" })).toBe(
    "Is *Alaja* one of your accounts?\n_None of your accounts is called Alaja._\n\nReply *Someone I paid* or *My account*.",
  )
  expect(whatsAppDraftCollectionReply({ ...draft, ask: "sent" })).toBe(
    "Did the ₦20,000.00 already go to Alaja?\n\nReply *Already sent* or *Not yet*.",
  )
  expect(
    whatsAppDraftCollectionReply({
      ...draft,
      fromMoneyAccountId: "main",
      expenseCategoryId: "opex",
      bookId: "book",
    }),
  ).toBe("Draft ready for review.")
})
