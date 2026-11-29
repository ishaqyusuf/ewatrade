import { afterAll, beforeAll, expect, mock, test } from "bun:test"
import type { GeneralContext } from "./general-context"

// Only the canonical Finance reads are stood in for; picking the account, the
// statement window, who each row was with and the card are real.
const calls: Array<{ name: string; input: unknown }> = []
const entries = [
  // Ascending, as the canonical activity read returns them.
  {
    id: "e-opening",
    sequence: "1",
    description: "Opening balance",
    effectiveAt: new Date("2026-01-01T00:00:00.000Z"),
    sourceKind: "OPENING_BALANCE",
    sourceId: null,
    debitMinor: "124000000",
    creditMinor: "0",
    balanceMinor: "124000000",
  },
  {
    id: "e-move",
    sequence: "2",
    description: "XYZ",
    effectiveAt: new Date("2026-11-18T06:56:00.000Z"),
    sourceKind: "TRANSFER",
    sourceId: null,
    debitMinor: "1000000",
    creditMinor: "0",
    balanceMinor: "125000000",
  },
  {
    id: "e-alaja",
    sequence: "3",
    description: "Payment: shop repairs",
    effectiveAt: new Date("2026-11-18T07:43:00.000Z"),
    sourceKind: "BILL_PAYMENT",
    sourceId: "pay-1",
    debitMinor: "0",
    creditMinor: "2000000",
    balanceMinor: "123000000",
  },
]
mock.module("./general-callers", () => ({
  createGeneralDomainCaller: () => ({
    finance: {
      book: async () => ({ id: "book" }),
      balances: async (input: unknown) => {
        calls.push({ name: "balances", input })
        return {
          currencyCode: "NGN",
          startsAt: new Date("2026-01-01T00:00:00.000Z"),
          snapshotSequence: "3",
          accounts: [
            {
              id: "main",
              code: "1100",
              name: "Main bank",
              purpose: "BANK",
              kind: "ASSET",
              archivedAt: null,
              balanceMinor: "123000000",
            },
            {
              id: "yaba",
              code: "1000",
              name: "Cash till Yaba",
              purpose: "CASH",
              kind: "ASSET",
              archivedAt: null,
              balanceMinor: "18450000",
            },
            {
              id: "equity",
              code: "3000",
              name: "Owner equity",
              purpose: "OWNER_EQUITY",
              kind: "EQUITY",
              archivedAt: null,
              balanceMinor: "0",
            },
          ],
        }
      },
      accountActivity: async (input: { from: Date }) => {
        calls.push({ name: "activity", input })
        return {
          snapshotSequence: "3",
          nextCursor: null,
          items: entries.filter((entry) => entry.effectiveAt >= input.from),
        }
      },
    },
  }),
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
const { readMoneyAccountTransactions } = await import(
  "./general-money-account-activity"
)
const { renderTelegramFinalReply } = await import("./telegram-render")

function context(newest = 3) {
  return {
    session: { user: { id: "user" }, session: { id: "session" } },
    requestHeaders: new Headers({ "x-assistant-client": "dashboard" }),
    tenantContext: {
      tenant: {
        id: "tenant",
        dataClassification: "QA",
        currencyCode: "NGN",
        timezone: "Africa/Lagos",
      },
      membership: { id: "member", role: "OWNER" },
      activeStore: { id: "store", currencyCode: "NGN" },
      stores: [{ id: "store" }],
      staffAccess: {
        status: "ACTIVE",
        mode: "LEGACY",
        businessRole: "OWNER",
        assignments: [],
      },
    },
    db: {
      financeBook: {
        findUnique: async () => ({ timezone: "Africa/Lagos" }),
      },
      financeJournalEntry: {
        // Newest first; with six, the fifth newest shares the move's instant.
        findMany: async () =>
          (newest > 5 ? [2, 1, 1, 1, 1, 0] : [2, 1, 0].slice(0, newest)).map(
            (index) => ({ effectiveAt: entries[index]?.effectiveAt }),
          ),
      },
      financeAccount: {
        findFirst: async () => ({
          name: "Main bank",
          bankAccountNumber: "0123444417",
        }),
      },
      financeJournalLine: {
        findMany: async () => [
          { entryId: "e-move", account: { name: "Cash till Yaba" } },
        ],
      },
      financeBillPayment: {
        findMany: async () => [{ id: "pay-1", bill: { payeeName: "Alaja" } }],
      },
    },
  } as unknown as GeneralContext
}

test("latest rows newest first, with who and the summary, and the balance now", async () => {
  const result = await readMoneyAccountTransactions(context(), {
    accountName: "main bank account",
  })
  if (!result.found) throw Error("Expected Main bank")
  expect(result.activity).toMatchObject({
    accountId: "main",
    bookId: "book",
    account: "Main bank ··4417",
    balanceMinor: "123000000",
    more: false,
    origin: { tenantId: "tenant", storeId: "store" },
  })
  expect(result.activity.rows).toEqual([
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
      title: "Opening balance",
      kind: "Opening balance",
      effectiveAt: "2026-01-01T00:00:00.000Z",
      amountMinor: "124000000",
      balanceAfterMinor: "124000000",
    },
  ])
  expect(result.answer.value).toBe("₦1,230,000.00")
  // Under six entries the window starts when bookkeeping started.
  expect(
    (calls.find((call) => call.name === "activity")?.input as { from: Date })
      .from,
  ).toEqual(new Date("2026-01-01T00:00:00.000Z"))
})

test("with more than five entries the window starts at the fifth newest", async () => {
  calls.length = 0
  const result = await readMoneyAccountTransactions(context(6), {
    accountName: "Main bank",
  })
  expect(result.found && result.activity.more).toBe(true)
  expect(
    (calls.find((call) => call.name === "activity")?.input as { from: Date })
      .from,
  ).toEqual(new Date("2026-11-18T06:56:00.000Z"))
  expect(result.found && result.activity.rows.map((row) => row.title)).toEqual([
    "Alaja",
    "From Cash till Yaba",
  ])
})

test("an unknown name lists the current accounts and offers to add one", async () => {
  const result = await readMoneyAccountTransactions(context(), {
    accountName: "GTBank",
  })
  expect(result.found).toBe(false)
  expect(result.answer.summary).toBe("None of your accounts is called GTBank.")
  expect(!result.found && result.accounts).toEqual([
    "Main bank",
    "Cash till Yaba",
  ])
})

test("Telegram shows the rows by day with a View all button", async () => {
  const result = await readMoneyAccountTransactions(context(), {
    accountName: "Main bank",
  })
  const [message] = renderTelegramFinalReply(
    [{ type: "data-general-answer", data: result.answer }],
    {
      trustedAppOrigin: "https://dash.ewatrade.com",
      currentScope: { tenantId: "tenant", storeId: "store" },
      timeZone: "Africa/Lagos",
    },
  )
  const shown = JSON.stringify(message)
  expect(shown).toContain("<b>Main bank ··4417</b>")
  expect(shown).toContain("Balance: ")
  expect(shown).toContain("−₦20,000.00 · Alaja · <i>shop repairs</i>")
  expect(shown).toContain("+₦10,000.00 · From Cash till Yaba · <i>XYZ</i>")
  expect(shown).toContain('"text":"View all"')
  expect(shown).toContain("financeAccountId=main")
})
