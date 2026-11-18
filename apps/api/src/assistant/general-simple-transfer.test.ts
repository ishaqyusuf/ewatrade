import { afterAll, beforeAll, expect, mock, test } from "bun:test"
// Only the Finance review/write boundary is stood in for.
const movements: Array<Record<string, unknown>> = []
const actualQueries = await import("@ewatrade/db/queries")
mock.module("@ewatrade/db/queries", () => ({
  ...actualQueries,
  getFinanceMoneyMovementReview: async () => ({ ok: true }),
  recordFinanceMoneyMovementInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    movements.push(input)
    return { entryId: "entry" }
  },
}))
const oldKey = process.env.ASSISTANT_APPROVAL_SIGNING_KEY
beforeAll(() => {
  process.env.ASSISTANT_APPROVAL_SIGNING_KEY = "m".repeat(32)
})
afterAll(() => {
  if (oldKey === undefined)
    Reflect.deleteProperty(process.env, "ASSISTANT_APPROVAL_SIGNING_KEY")
  else process.env.ASSISTANT_APPROVAL_SIGNING_KEY = oldKey
})
import { simpleTransferAction } from "@ewatrade/assistant/general/contracts"
import type { GeneralTransactionContext } from "./general-actions"
const { simpleTransferRecord } = await import("./general-simple-transfer")
function context(role = "OWNER") {
  return {
    session: { user: { id: "user" }, session: { id: "session" } },
    requestHeaders: new Headers({ "x-assistant-client": "dashboard" }),
    tenantContext: {
      tenant: {
        id: "tenant",
        dataClassification: "QA",
        currencyCode: "NGN",
        retailOpsPlanId: "pro",
        timezone: "Africa/Lagos",
      },
      membership: { id: "member", role },
      activeStore: { id: "store", currencyCode: "NGN" },
      stores: [{ id: "store" }],
      staffAccess: {
        status: "ACTIVE",
        mode: "LEGACY",
        businessRole: role,
        assignments: [],
      },
    },
    db: {
      assistantAttachment: { findMany: async () => [] },
      financeBook: {
        findUnique: async () => ({
          id: "book",
          currencyCode: "NGN",
          startsAt: new Date("2026-01-01"),
          closedThrough: null,
        }),
        findFirst: async () => ({
          id: "book",
          startsAt: new Date("2026-01-01"),
          closedThrough: null,
          timezone: "Africa/Lagos",
        }),
      },
      financeJournalLine: {
        // Main bank holds ₦1,240,000; Cash till Yaba ₦184,500.
        groupBy: async () => [
          {
            accountId: "bank",
            _sum: { debitMinor: 124000000n, creditMinor: 0n },
          },
          {
            accountId: "cash",
            _sum: { debitMinor: 20000000n, creditMinor: 1550000n },
          },
        ],
      },
      financeAccount: {
        findMany: async () => [
          {
            id: "cash",
            name: "Shop cash",
            purpose: "CASH",
            paymentMethods: [],
            paymentsPausedAt: null,
          },
          {
            id: "bank",
            name: "Ishaq PalmPay",
            purpose: "BANK",
            paymentMethods: [],
            paymentsPausedAt: null,
          },
        ],
      },
    },
  } as unknown as GeneralTransactionContext
}

test("source reuses exact/cash; missing destination stages without writing", async () => {
  const p = await simpleTransferRecord.prepare(
    context(),
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 500000,
      fromAccountName: "cash",
      toAccountName: "New bank",
    }),
  )
  expect(p).toMatchObject({
    fromMoneyAccountId: "cash",
    fromAccountName: "Shop cash",
    bookId: "book",
    newToAccount: { name: "New bank", kind: "BANK" },
    note: "",
  })
  const q = await simpleTransferRecord.prepare(context(), {
    ...p,
    toAccountName: "PalmPay Ishaq",
    newToAccount: undefined,
  })
  expect(q.newToAccount).toBeUndefined()
  const review = await simpleTransferRecord.review(context(), q)
  expect(review.question).toBe("To which account?")
  expect(review.choices).toContainEqual({
    label: "Ishaq PalmPay",
    text: "Use to account: bank",
  })
})
test("unknown source offers existing choices; foreign/same/role/date refuse", async () => {
  const base = simpleTransferAction.parse({
    action: "money_transfer_simple",
    amountMinor: 100,
    fromAccountName: "Unknown",
  })
  const p = await simpleTransferRecord.prepare(context(), base)
  expect(p.fromMoneyAccountId).toBeUndefined()
  expect(
    (await simpleTransferRecord.review(context(), p)).choices,
  ).toHaveLength(2)
  await expect(
    simpleTransferRecord.validate(context(), p, true),
  ).rejects.toBeDefined()
  await expect(
    simpleTransferRecord.prepare(context(), {
      ...base,
      fromMoneyAccountId: "foreign",
    }),
  ).rejects.toBeDefined()
  await expect(
    simpleTransferRecord.validate(
      context(),
      { ...base, fromMoneyAccountId: "cash", toMoneyAccountId: "cash" },
      false,
    ),
  ).rejects.toBeDefined()
  await expect(
    simpleTransferRecord.prepare(context("CASHIER"), base),
  ).rejects.toBeDefined()
  await expect(
    simpleTransferRecord.validate(
      context(),
      { ...base, effectiveAt: new Date(Date.now() + 60000).toISOString() },
      false,
    ),
  ).rejects.toBeDefined()
})

test("summary prompt, dated review and both balances before → after", async () => {
  const ctx = context()
  const base = await simpleTransferRecord.prepare(
    ctx,
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 1000000,
      fromAccountName: "Shop cash",
      toAccountName: "Ishaq PalmPay",
      summaryPrompt: "ask",
    }),
  )
  const asked = await simpleTransferRecord.review(ctx, base)
  expect(asked.question).toBe("Add a summary?")
  expect(asked.choices.map((choice) => choice.label)).toEqual([
    "Add summary",
    "Skip",
  ])
  expect(asked.presentation).toBeUndefined()
  // A summary closes the question and the field disappears.
  const summarised = await simpleTransferRecord.prepare(ctx, {
    ...base,
    note: "XYZ",
  })
  expect("summaryPrompt" in summarised).toBe(false)
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const review = await simpleTransferRecord.review(ctx, {
    ...summarised,
    effectiveAt: yesterday,
  })
  expect(review.question).toBeUndefined()
  expect(review.lines[1]).toStartWith("Yesterday, ")
  expect(review.lines.slice(2)).toEqual([
    "Summary: XYZ",
    "Shop cash: ₦184,500.00 → ₦174,500.00",
    "Ishaq PalmPay: ₦1,240,000.00 → ₦1,250,000.00",
  ])
  const shown = JSON.stringify(review.presentation)
  expect(shown).toContain("Summary: XYZ")
  expect(shown).toContain('"label":"Date","value":"Yesterday, ')
  expect(shown).toContain("₦174,500.00")
  await expect(
    simpleTransferRecord.prepare(ctx, {
      ...summarised,
      effectiveAt: new Date(Date.now() + 86_400_000).toISOString(),
    }),
  ).rejects.toThrow("Transfers can't be dated after today.")
})

test("a move read from a receipt (21q) names the printed account and its source", async () => {
  const ctx = context()
  const printedAt = new Date(Date.now() - 60_000).toISOString()
  const prepared = await simpleTransferRecord.prepare(
    ctx,
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 1000000,
      fromMoneyAccountId: "cash",
      fromAccountName: "Shop cash",
      toMoneyAccountId: "bank",
      toAccountName: "Ishaq PalmPay",
      note: "to palmpay",
      effectiveAt: printedAt,
      receipt: {
        attachmentId: "attachment",
        party: "ISHAQ YUSUF",
        account: "PalmPay ··4567",
      },
    }),
  )
  const review = await simpleTransferRecord.review(ctx, prepared)
  expect(review.lines.slice(-2)).toEqual([
    "ISHAQ YUSUF at PalmPay ··4567 is your Ishaq PalmPay.",
    "Read from the receipt.",
  ])
  expect(JSON.stringify(review.presentation)).toContain(
    "Read from the receipt.",
  )
  // The caption moved it to yesterday: the receipt's own time is kept.
  const moved = await simpleTransferRecord.review(ctx, {
    ...prepared,
    effectiveAt: new Date(Date.now() - 86_400_000).toISOString(),
    receipt: {
      ...prepared.receipt,
      attachmentId: "attachment",
      caption: true,
      receiptAt: printedAt,
    },
  })
  expect(moved.lines.at(-2)).toMatch(/^Receipt says Today, /)
  expect(moved.lines.at(-1)).toBe("Read from the receipt and your caption.")
})

test("the receipt shows both new balances", async () => {
  movements.length = 0
  const receipt = await simpleTransferRecord.execute(
    context(),
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 1000000,
      fromMoneyAccountId: "cash",
      fromAccountName: "Shop cash",
      toMoneyAccountId: "bank",
      toAccountName: "Ishaq PalmPay",
      note: "XYZ",
      bookId: "book",
      effectiveAt: new Date(Date.now() - 60_000).toISOString(),
    }),
    "key",
  )
  expect(movements[0]).toMatchObject({
    kind: "TRANSFER",
    description: "XYZ",
    clientCommandId: "key",
  })
  // The mocked read returns the same balances; a real one reads after posting.
  expect(receipt.detail).toBe(
    "₦10,000.00 from Shop cash to Ishaq PalmPay. Summary: XYZ. Shop cash: ₦184,500.00 · Ishaq PalmPay: ₦1,240,000.00.",
  )
})

test("below zero: warn once, Record anyway reviews with a warning, a new amount asks again", async () => {
  const ctx = context()
  // Shop cash holds ₦184,500; moving ₦200,000 leaves −₦15,500.
  const warned = await simpleTransferRecord.prepare(
    ctx,
    simpleTransferAction.parse({
      action: "money_transfer_simple",
      amountMinor: 20000000,
      fromAccountName: "Shop cash",
      toAccountName: "Ishaq PalmPay",
      note: "end of day",
    }),
  )
  expect(warned.belowZero).toEqual({
    accountId: "cash",
    amountMinor: 20000000,
    balanceMinor: "18450000",
  })
  const asked = await simpleTransferRecord.review(ctx, warned)
  expect(asked.question).toBe(
    "Shop cash would go below zero. It has ₦184,500.00. Taking out ₦200,000.00 leaves −₦15,500.00.",
  )
  expect(asked.choices.map((choice) => choice.label)).toEqual([
    "Record anyway",
    "Change account",
  ])
  await expect(
    simpleTransferRecord.validate(ctx, warned, true),
  ).rejects.toThrow("Enter the amount and both accounts first.")
  if (!warned.belowZero) throw Error("Expected a below-zero warning")
  const anyway = await simpleTransferRecord.prepare(ctx, {
    ...warned,
    belowZero: { ...warned.belowZero, acknowledged: true },
  })
  expect(anyway.belowZero?.acknowledged).toBe(true)
  const review = await simpleTransferRecord.review(ctx, anyway)
  expect(review.question).toBeUndefined()
  expect(review.lines).toContain("⚠️ Below zero: Shop cash goes to −₦15,500.00")
  expect(JSON.stringify(review.presentation)).toContain(
    '"label":"Warning","value":"Below zero: Shop cash goes to −₦15,500.00"',
  )
  // Never blocked: the acknowledged move records.
  movements.length = 0
  await simpleTransferRecord.validate(ctx, anyway, true)
  await simpleTransferRecord.execute(ctx, anyway, "below-zero")
  expect(movements).toHaveLength(1)
  // The same acknowledgement doesn't cover a bigger amount: asked again at confirm.
  const bigger = { ...anyway, amountMinor: 30000000 }
  await expect(
    simpleTransferRecord.validate(ctx, bigger, true),
  ).rejects.toThrow(
    "Shop cash would go below zero. It has ₦184,500.00. Taking out ₦300,000.00 leaves −₦115,500.00. Reply Record anyway or Change account.",
  )
  const again = await simpleTransferRecord.prepare(ctx, bigger)
  expect(again.belowZero).toEqual({
    accountId: "cash",
    amountMinor: 30000000,
    balanceMinor: "18450000",
  })
  // Within the balance, the warning disappears.
  const within = await simpleTransferRecord.prepare(ctx, {
    ...again,
    amountMinor: 1000000,
  })
  expect("belowZero" in within).toBe(false)
})
