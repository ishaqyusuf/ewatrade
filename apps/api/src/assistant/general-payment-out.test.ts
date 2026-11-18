import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test"
import {
  type PaymentOut,
  paymentOutAction,
  paymentOutStep,
} from "@ewatrade/assistant/general/contracts"
import type { GeneralTransactionContext } from "./general-actions"

// Only the canonical Finance reviews and writes are stood in for; the
// adapter, its routing checks, the review card and the channel projection are real.
const writes: Array<{ name: string; input: Record<string, unknown> }> = []
const actual = await import("@ewatrade/db/queries")
mock.module("@ewatrade/db/queries", () => ({
  ...actual,
  getFinanceExpenseReview: async () => ({ ok: true }),
  getFinanceMoneyMovementReview: async () => ({ ok: true }),
  recordFinanceExpenseInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    writes.push({ name: "expense", input })
    return { id: "bill" }
  },
  recordFinanceMoneyMovementInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    writes.push({ name: "movement", input })
    return { entryId: "entry" }
  },
}))
const { paymentOutRecord } = await import("./general-payment-out")
const { projectChannelProposalReview } = await import(
  "./channel-proposal-review"
)
const { proposalDigest } = await import("./proposal-security")

const oldKey = process.env.ASSISTANT_APPROVAL_SIGNING_KEY
beforeAll(() => {
  process.env.ASSISTANT_APPROVAL_SIGNING_KEY = "m".repeat(32)
})
afterAll(() => {
  if (oldKey === undefined)
    Reflect.deleteProperty(process.env, "ASSISTANT_APPROVAL_SIGNING_KEY")
  else process.env.ASSISTANT_APPROVAL_SIGNING_KEY = oldKey
})
beforeEach(() => {
  writes.length = 0
})

const startsAt = new Date("2026-01-01T00:00:00.000Z")
function context(role = "OWNER", balance = 124000000n) {
  return {
    session: { user: { id: "user" }, session: { id: "session" } },
    requestHeaders: new Headers({ "x-assistant-client": "dashboard" }),
    tenantContext: {
      tenant: {
        id: "tenant",
        name: "Mama Ada Provisions",
        dataClassification: "QA",
        currencyCode: "NGN",
        retailOpsPlanId: "pro",
        timezone: "Africa/Lagos",
      },
      membership: { id: "member", role },
      activeStore: { id: "store", name: "Yaba", currencyCode: "NGN" },
      stores: [{ id: "store" }],
      staffAccess: {
        status: "ACTIVE",
        mode: "LEGACY",
        businessRole: role,
        assignments: [],
      },
    },
    db: {
      financeBook: {
        findUnique: async () => ({
          id: "book",
          currencyCode: "NGN",
          startsAt,
          closedThrough: null,
          timezone: "Africa/Lagos",
        }),
      },
      financeAccount: {
        findMany: async () => [
          {
            id: "main",
            code: "1100",
            name: "Main bank",
            kind: "ASSET",
            purpose: "BANK",
            bankAccountNumber: "0123444417",
          },
          {
            id: "cash",
            code: "1000",
            name: "Cash till Yaba",
            kind: "ASSET",
            purpose: "CASH",
            bankAccountNumber: null,
          },
          {
            id: "opex",
            code: "6000",
            name: "Operating expenses",
            kind: "EXPENSE",
            purpose: "OPERATING_EXPENSE",
            bankAccountNumber: null,
          },
          {
            id: "transport",
            code: "6100",
            name: "Transport",
            kind: "EXPENSE",
            purpose: "OPERATING_EXPENSE",
            bankAccountNumber: null,
          },
        ],
      },
      financeJournalLine: {
        groupBy: async () => [
          {
            accountId: "main",
            _sum: { debitMinor: balance, creditMinor: 0n },
          },
        ],
      },
    },
  } as unknown as GeneralTransactionContext
}
const draft = paymentOutAction.parse({
  action: "money_payment_out",
  amountMinor: 2000000,
  recipientName: "Alaja",
  fromAccountName: "main bank",
  summary: "shop repairs",
})

test("prepare resolves the paying account and the Operating expenses fallback", async () => {
  const prepared = await paymentOutRecord.prepare(context(), draft)
  expect(prepared).toMatchObject({
    fromMoneyAccountId: "main",
    fromAccountName: "Main bank",
    expenseCategoryId: "opex",
    categoryName: "Operating expenses",
    bookId: "book",
  })
  expect(prepared.type).toBeUndefined()
  expect(prepared.ask).toBeUndefined()
  // Owner withdrawal drops the category; Expense keeps a named one.
  expect(
    await paymentOutRecord.prepare(context(), {
      ...prepared,
      type: "OWNER_WITHDRAWAL",
    }),
  ).not.toHaveProperty("expenseCategoryId")
  expect(
    await paymentOutRecord.prepare(context(), {
      ...prepared,
      type: "EXPENSE",
      expenseCategoryId: undefined,
      categoryName: "transport",
    }),
  ).toMatchObject({ type: "EXPENSE", expenseCategoryId: "transport" })
  await expect(
    paymentOutRecord.prepare(context(), {
      ...draft,
      effectiveAt: new Date(Date.now() + 86_400_000).toISOString(),
    }),
  ).rejects.toThrow("Payments can't be dated after today.")
  await expect(
    paymentOutRecord.prepare(context(), {
      ...draft,
      effectiveAt: "2025-12-30T12:00:00.000Z",
    }),
  ).rejects.toThrow("Bookkeeping starts on 1 Jan 2026.")
  await expect(
    paymentOutRecord.prepare(context("CASHIER"), draft),
  ).rejects.toBeDefined()
})

test("review: To Alaja, not your account, From, Date, Summary and balance", async () => {
  const ctx = context()
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const prepared = await paymentOutRecord.prepare(ctx, {
    ...draft,
    effectiveAt: yesterday,
  })
  const review = await paymentOutRecord.review(ctx, prepared)
  expect(review.question).toBeUndefined()
  expect(review.choices).toEqual([])
  expect(review.lines[0]).toBe("₦20,000.00 to Alaja · Not one of your accounts")
  expect(review.lines.slice(1, 3)).toEqual([
    "Type: Payment out",
    "From: Main bank ··4417",
  ])
  expect(review.lines[3]).toStartWith("Date: Yesterday, ")
  expect(review.lines.slice(4)).toEqual([
    "Summary: shop repairs",
    "Main bank ··4417: ₦1,240,000.00 → ₦1,220,000.00",
  ])
  expect(review.presentation?.summary).toEqual({
    party: "Payment out · Alaja",
    context: "Not one of your accounts",
    amount: "₦20,000.00",
    amountLabel: "Paid out",
  })
  const shown = JSON.stringify(review)
  expect(shown).not.toContain("0123444417")
  expect(shown).toContain("no account is created")
  expect(shown).toContain("EwaTrade does not send money")
  // Native WhatsApp/Telegram review with its own title.
  const expiresAt = new Date(Date.now() + 10 * 60_000)
  const projection = projectChannelProposalReview(
    {
      id: "proposal",
      revision: 2,
      payloadHash: proposalDigest(prepared),
      status: "PENDING",
      action: "money_payment_out",
      actionVersion: 1,
      expiresAt,
    },
    {
      id: "proposal",
      revision: 2,
      payload: prepared,
      status: "PENDING",
      expiresAt: expiresAt.toISOString(),
      receipt: null,
      approvalToken: "token",
      review: review.lines,
      presentation: review.presentation,
      choices: [],
    },
    {
      businessName: "Mama Ada Provisions",
      storeName: "Yaba",
      currencyCode: "NGN",
    },
  )
  expect(projection.kind).toBe("review")
  if (projection.kind === "review")
    expect(projection.review.title).toBe("🧾 Review payment out")
})

test("review from a receipt (21o–21s): masked account, receipt date and source", async () => {
  const ctx = context()
  const printedAt = new Date(Date.now() - 60_000).toISOString()
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const receipt = {
    attachmentId: "attachment",
    party: "ALAJA BABATUNDE",
    account: "Zenith ··2210",
  }
  const fromReceipt = await paymentOutRecord.prepare(ctx, {
    ...draft,
    recipientName: "Alaja Babatunde",
    effectiveAt: printedAt,
    receipt,
  })
  expect(fromReceipt.receipt).toEqual(receipt)
  const read = await paymentOutRecord.review(ctx, fromReceipt)
  expect(read.lines[0]).toBe(
    "₦20,000.00 to Alaja Babatunde · Zenith ··2210 · Not one of your accounts",
  )
  expect(read.lines[3]).toMatch(/^Date: Today, \d{1,2}:\d{2} [ap]m$/)
  expect(read.lines.at(-1)).toBe("Read from the receipt.")
  // 21p: the caption moved the day; the receipt's time stays visible.
  const captioned = await paymentOutRecord.prepare(ctx, {
    ...fromReceipt,
    effectiveAt: yesterday,
    receipt: { ...receipt, caption: true, receiptAt: printedAt },
  })
  const moved = await paymentOutRecord.review(ctx, captioned)
  expect(moved.lines[3]).toMatch(
    /^Date: Yesterday, \d+ \w+ \(receipt says Today, \d{1,2}:\d{2} [ap]m\)$/,
  )
  expect(moved.lines.at(-1)).toBe("Read from the receipt and your caption.")
  const rows = moved.presentation?.sections?.[0]?.rows ?? []
  expect(rows.find((row) => row.label === "Date")?.detail).toMatch(
    /^Receipt says Today, /,
  )
  // 21s: the caption's amount, with the receipt's shown.
  const smaller = await paymentOutRecord.review(
    ctx,
    await paymentOutRecord.prepare(ctx, {
      ...fromReceipt,
      amountMinor: 1_000_000,
      receipt: { ...receipt, caption: true, receiptAmountMinor: 2_000_000 },
    }),
  )
  expect(smaller.lines).toContain("The receipt shows ₦20,000.00.")
  // The native WhatsApp/Telegram review stays complete with the receipt lines.
  const expiresAt = new Date(Date.now() + 10 * 60_000)
  const projection = projectChannelProposalReview(
    {
      id: "proposal",
      revision: 1,
      payloadHash: proposalDigest(captioned),
      status: "PENDING",
      action: "money_payment_out",
      actionVersion: 1,
      expiresAt,
    },
    {
      id: "proposal",
      revision: 1,
      payload: captioned,
      status: "PENDING",
      expiresAt: expiresAt.toISOString(),
      receipt: null,
      approvalToken: "token",
      review: moved.lines,
      presentation: moved.presentation,
      choices: [],
    },
    {
      businessName: "Mama Ada Provisions",
      storeName: "Yaba",
      currencyCode: "NGN",
    },
  )
  expect(projection.kind).toBe("review")
})

test("questions come with choices: paying account, summary, who and sent", async () => {
  const ctx = context()
  const noAccount: PaymentOut = paymentOutAction.parse({
    action: "money_payment_out",
    amountMinor: 2000000,
    recipientName: "Alaja",
  })
  const from = await paymentOutRecord.review(
    ctx,
    await paymentOutRecord.prepare(ctx, noAccount),
  )
  expect(from.question).toBe(
    "Alaja isn't one of your accounts. Which account did the ₦20,000.00 leave?",
  )
  expect(from.choices).toEqual([
    { label: "Main bank ··4417", text: "Use from account: main" },
    { label: "Cash till Yaba", text: "Use from account: cash" },
  ])
  expect(from.presentation).toBeUndefined()
  const summary = await paymentOutRecord.review(
    ctx,
    await paymentOutRecord.prepare(ctx, {
      ...noAccount,
      fromMoneyAccountId: "main",
      ask: "summary",
    }),
  )
  expect(summary.question).toBe("Add a summary?")
  expect(summary.choices.map((choice) => choice.label)).toEqual([
    "Add summary",
    "Skip",
  ])
  const who = await paymentOutRecord.review(ctx, { ...noAccount, ask: "who" })
  expect(who.choices.map((choice) => choice.label)).toEqual([
    "Someone I paid",
    "My account",
  ])
  const sent = await paymentOutRecord.review(ctx, { ...noAccount, ask: "sent" })
  expect(sent.choices.map((choice) => choice.label)).toEqual([
    "Already sent",
    "Not yet",
  ])
  await expect(
    paymentOutRecord.validate(ctx, { ...noAccount, ask: "who" }, true),
  ).rejects.toThrow("Answer the payment questions first.")
  // A name that is one of the accounts is never a payment out.
  await expect(
    paymentOutRecord.validate(
      ctx,
      { ...noAccount, recipientName: "Cash till Yaba" },
      false,
    ),
  ).rejects.toThrow("Cash till Yaba is one of your accounts.")
})

test("confirm: payment out and expense post a paid expense; withdrawal a movement", async () => {
  const ctx = context("OWNER", 122000000n)
  const at = new Date(Date.now() - 60_000).toISOString()
  const prepared = await paymentOutRecord.prepare(ctx, {
    ...draft,
    effectiveAt: at,
  })
  const receipt = await paymentOutRecord.execute(ctx, prepared, "key-1")
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({
    name: "expense",
    input: {
      bookId: "book",
      payeeName: "Alaja",
      description: "shop repairs",
      incurredAt: new Date(at),
      lines: [
        {
          accountId: "opex",
          description: "shop repairs",
          amountMinor: "2000000",
        },
      ],
      payment: {
        funding: "BUSINESS_ACCOUNT",
        accountId: "main",
        amountMinor: "2000000",
        effectiveAt: new Date(at),
      },
      clientCommandId: "key-1",
    },
  })
  expect(receipt).toEqual({
    kind: "finance_money_account",
    recordId: "main",
    bookId: "book",
    title: "Payment out recorded",
    detail:
      "₦20,000.00 to Alaja · shop repairs. Main bank ··4417: ₦1,220,000.00.",
  })
  writes.length = 0
  const expense = await paymentOutRecord.prepare(ctx, {
    ...prepared,
    type: "EXPENSE",
    expenseCategoryId: "transport",
    summary: undefined,
  })
  expect((await paymentOutRecord.execute(ctx, expense, "key-2")).title).toBe(
    "Expense recorded",
  )
  expect(writes[0]?.input).toMatchObject({
    payeeName: "Alaja",
    description: "Payment to Alaja",
    lines: [{ accountId: "transport" }],
  })
  writes.length = 0
  const withdrawal = await paymentOutRecord.prepare(ctx, {
    ...prepared,
    type: "OWNER_WITHDRAWAL",
  })
  expect((await paymentOutRecord.execute(ctx, withdrawal, "key-3")).title).toBe(
    "Owner withdrawal recorded",
  )
  expect(writes).toEqual([
    {
      name: "movement",
      input: {
        tenantId: "tenant",
        actorUserId: "user",
        storeId: "store",
        bookId: "book",
        accountId: "main",
        kind: "OWNER_WITHDRAWAL",
        amountMinor: "2000000",
        description: "shop repairs",
        effectiveAt: new Date(at),
        clientCommandId: "key-3",
      },
    },
  ])
})

test("below zero: the paying account warns once and Record anyway still records", async () => {
  // Main bank holds ₦10,000; paying ₦20,000 leaves −₦10,000.
  const ctx = context("OWNER", 1000000n)
  const warned = await paymentOutRecord.prepare(ctx, draft)
  expect(warned.belowZero).toEqual({
    accountId: "main",
    amountMinor: 2000000,
    balanceMinor: "1000000",
  })
  expect(paymentOutStep(warned)).toBe("balance")
  const asked = await paymentOutRecord.review(ctx, warned)
  expect(asked.question).toBe(
    "Main bank would go below zero. It has ₦10,000.00. Taking out ₦20,000.00 leaves −₦10,000.00.",
  )
  expect(asked.choices.map((choice) => choice.label)).toEqual([
    "Record anyway",
    "Change account",
  ])
  if (!warned.belowZero) throw Error("Expected a below-zero warning")
  const anyway = await paymentOutRecord.prepare(ctx, {
    ...warned,
    belowZero: { ...warned.belowZero, acknowledged: true },
  })
  expect(paymentOutStep(anyway)).toBe("review")
  const review = await paymentOutRecord.review(ctx, anyway)
  expect(review.lines).toContain(
    "⚠️ Below zero: Main bank ··4417 goes to −₦10,000.00",
  )
  await paymentOutRecord.validate(ctx, anyway, true)
  await paymentOutRecord.execute(ctx, anyway, "below-zero")
  expect(writes).toHaveLength(1)
  // Another amount isn't covered by that Record anyway.
  await expect(
    paymentOutRecord.validate(ctx, { ...anyway, amountMinor: 3000000 }, true),
  ).rejects.toThrow("Reply Record anyway or Change account.")
  // With enough money there is no warning at all.
  expect(
    "belowZero" in (await paymentOutRecord.prepare(context(), anyway)),
  ).toBe(false)
})
