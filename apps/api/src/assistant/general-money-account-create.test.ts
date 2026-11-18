import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test"
import {
  type MoneyAccountCreate,
  moneyAccountCreateAction,
} from "@ewatrade/assistant/general/contracts"
import type { GeneralTransactionContext } from "./general-actions"

// Only the canonical Finance writes are stood in for; the adapter, its name
// checks, the review presentation and the channel projection are real.
const writes: Array<{ name: string; input: Record<string, unknown> }> = []
const actual = await import("@ewatrade/db/queries")
mock.module("@ewatrade/db/queries", () => ({
  ...actual,
  createFinanceBookInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    writes.push({ name: "book", input })
    return { id: "new-book" }
  },
  createFinanceMoneyAccountInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    writes.push({ name: "account", input })
    return { id: "new-account", ...input }
  },
  recordFinanceMoneyMovementInTransaction: async (
    _tx: unknown,
    input: Record<string, unknown>,
  ) => {
    writes.push({ name: "movement", input })
    return { entryId: "opening-entry" }
  },
}))
const { moneyAccountCreateRecord } = await import(
  "./general-money-account-create"
)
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
function context(
  options: {
    role?: string
    book?: { closedThrough: Date | null } | null
    accounts?: Array<{ id: string; name: string; bankAccountNumber?: string }>
  } = {},
) {
  const book =
    options.book === null
      ? null
      : {
          id: "book",
          startsAt,
          closedThrough: options.book?.closedThrough ?? null,
          timezone: "Africa/Lagos",
        }
  const accounts = (
    options.accounts ?? [
      { id: "main", name: "Main bank", bankAccountNumber: "0123444417" },
      { id: "cash", name: "Cash till Yaba" },
    ]
  ).map((row) => ({
    purpose: "BANK",
    bankAccountNumber: null,
    ...row,
  }))
  const role = options.role ?? "OWNER"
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
      $queryRaw: async () => [],
      financeBook: {
        findUnique: async () => book,
      },
      financeAccount: {
        findMany: async () => (book ? accounts : []),
        findFirst: async () => null,
        update: async (input: Record<string, unknown>) => {
          writes.push({ name: "details", input })
          return {}
        },
      },
    },
  } as unknown as GeneralTransactionContext
}
const zenith = moneyAccountCreateAction.parse({
  action: "money_account_create",
  kind: "BANK",
  name: "Zenith Main",
  bankName: "Zenith Bank",
  accountNumber: "1012345678",
  openingBalanceMinor: 45000000,
})

test("review shows a complete, masked card and no question", async () => {
  const ctx = context()
  const prepared = await moneyAccountCreateRecord.prepare(ctx, zenith)
  expect(prepared).toEqual(zenith)
  const review = await moneyAccountCreateRecord.review(ctx, prepared)
  expect(review.question).toBeUndefined()
  expect(review.choices).toEqual([])
  expect(review.lines).toEqual([
    "Zenith Main · Zenith Bank ··5678",
    "Opening balance: ₦450,000.00 · as of today",
  ])
  expect(review.presentation?.summary).toEqual({
    party: "New account",
    context: "Zenith Main · Bank",
    amount: "₦450,000.00",
    amountLabel: "Opening balance",
  })
  expect(review.presentation?.facts).toEqual([
    { label: "Bank", value: "Zenith Bank" },
    { label: "Account number", value: "··5678" },
    { label: "As of", value: "Today" },
  ])
  const shown = JSON.stringify(review)
  expect(shown).not.toContain("1012345678")
  expect(shown).toContain("opening balance, not income or owner funds")
  expect(shown).toContain("opening balances are dated 1 Jan 2026")
})

test("the review projects to a native WhatsApp/Telegram review", async () => {
  const ctx = context()
  const review = await moneyAccountCreateRecord.review(ctx, zenith)
  const expiresAt = new Date(Date.now() + 10 * 60_000)
  const proposal = {
    id: "proposal",
    revision: 2,
    payload: zenith,
    status: "PENDING",
    expiresAt: expiresAt.toISOString(),
    receipt: null,
    approvalToken: "token",
    review: review.lines,
    presentation: review.presentation,
    choices: [],
  }
  const projection = projectChannelProposalReview(
    {
      id: "proposal",
      revision: 2,
      payloadHash: proposalDigest(zenith),
      status: "PENDING",
      action: "money_account_create",
      actionVersion: 1,
      expiresAt,
    },
    proposal,
    {
      businessName: "Mama Ada Provisions",
      storeName: "Yaba",
      currencyCode: "NGN",
    },
  )
  expect(projection.kind).toBe("review")
  if (projection.kind !== "review") return
  expect(projection.review.title).toBe("🧾 Review new account")
  // Unfinished drafts never get a channel confirmation.
  const partial: MoneyAccountCreate = { ...zenith }
  partial.openingBalanceMinor = undefined
  expect(
    projectChannelProposalReview(
      {
        id: "proposal",
        revision: 2,
        payloadHash: proposalDigest(partial),
        status: "PENDING",
        action: "money_account_create",
        actionVersion: 1,
        expiresAt,
      },
      { ...proposal, payload: partial },
      {
        businessName: "Mama Ada Provisions",
        storeName: "Yaba",
        currencyCode: "NGN",
      },
    ).kind,
  ).toBe("app_review")
})

test("questions come from the draft; a used name asks for a new one", async () => {
  const ctx = context()
  const taken = await moneyAccountCreateRecord.prepare(
    ctx,
    moneyAccountCreateAction.parse({
      action: "money_account_create",
      kind: "BANK",
      name: "main BANK",
    }),
  )
  expect(taken).toEqual({
    action: "money_account_create",
    kind: "BANK",
    takenName: "Main bank",
    takenNumberEnding: "4417",
  })
  const review = await moneyAccountCreateRecord.review(ctx, taken)
  expect(review.question).toBe(
    "You already have Main bank ··4417. Use a different name for the new one?",
  )
  expect(review.choices.map((choice) => choice.label)).toEqual([
    "New name",
    "Cancel",
  ])
  expect(review.presentation).toBeUndefined()
  // Cash never keeps bank details.
  expect(
    await moneyAccountCreateRecord.prepare(ctx, {
      ...zenith,
      kind: "CASH",
      name: "Front desk",
    }),
  ).toEqual({
    action: "money_account_create",
    kind: "CASH",
    name: "Front desk",
    openingBalanceMinor: 45000000,
  })
})

test("confirm creates the account, its details and one opening balance at the Book start", async () => {
  const receipt = await moneyAccountCreateRecord.execute(
    context(),
    zenith,
    "assistant_key",
  )
  expect(writes.map((write) => write.name)).toEqual([
    "account",
    "details",
    "movement",
  ])
  expect(writes[0]?.input).toMatchObject({
    bookId: "book",
    name: "Zenith Main",
    purpose: "BANK",
  })
  expect(String(writes[0]?.input.code)).toMatch(/^CHAT_[0-9a-f]{20}$/)
  expect(writes[0]?.input.mobileMoney).toBeUndefined()
  expect(writes[1]?.input).toEqual({
    where: { id: "new-account" },
    data: { bankName: "Zenith Bank", bankAccountNumber: "1012345678" },
  })
  expect(writes[2]?.input).toMatchObject({
    bookId: "book",
    accountId: "new-account",
    kind: "OPENING_BALANCE",
    amountMinor: "45000000",
    effectiveAt: startsAt,
    clientCommandId: "assistant_key",
  })
  expect(receipt).toEqual({
    kind: "finance_money_account",
    recordId: "new-account",
    bookId: "book",
    title: "Zenith Main added",
    detail: "Zenith Main added with ₦450,000.00. Zenith Bank ··5678.",
  })
})

test("with no Book yet, the Book is created and the opening balance is dated its start", async () => {
  const before = Date.now()
  await moneyAccountCreateRecord.execute(context({ book: null }), zenith, "k0")
  expect(writes.map((write) => write.name)).toEqual([
    "book",
    "account",
    "details",
    "movement",
  ])
  const bookStart = writes[0]?.input.startsAt as Date
  expect(bookStart.getTime()).toBeGreaterThanOrEqual(before)
  expect(writes[1]?.input).toMatchObject({ bookId: "new-book" })
  expect(writes[3]?.input).toMatchObject({
    bookId: "new-book",
    effectiveAt: bookStart,
  })
})

test("mobile money, cash and a zero balance", async () => {
  await moneyAccountCreateRecord.execute(
    context(),
    moneyAccountCreateAction.parse({
      action: "money_account_create",
      kind: "MOBILE_MONEY",
      name: "Ada PalmPay",
      bankName: "PalmPay",
      accountNumber: "8031234567",
      openingBalanceMinor: 6200000,
    }),
    "k1",
  )
  expect(writes[0]?.input).toMatchObject({
    purpose: "BANK",
    mobileMoney: true,
  })
  writes.length = 0
  const cash = await moneyAccountCreateRecord.execute(
    context(),
    moneyAccountCreateAction.parse({
      action: "money_account_create",
      kind: "CASH",
      name: "Front desk",
      openingBalanceMinor: 0,
    }),
    "k2",
  )
  // No bank details for cash, and no journal for an empty account.
  expect(writes.map((write) => write.name)).toEqual(["account"])
  expect(writes[0]?.input).toMatchObject({ purpose: "CASH" })
  expect(cash.detail).toBe("Front desk added. No opening balance. Cash.")
})

test("names are rechecked when confirming; closed first periods and cashiers are refused", async () => {
  await expect(
    moneyAccountCreateRecord.execute(
      context(),
      { ...zenith, name: "Main Bank" },
      "k",
    ),
  ).rejects.toThrow("You already have Main bank")
  await expect(
    moneyAccountCreateRecord.validate(
      context({ book: { closedThrough: new Date("2026-03-31") } }),
      zenith,
      true,
    ),
  ).rejects.toThrow("first bookkeeping period is closed")
  // An empty account can still be added to a Book with a closed first period.
  expect(
    await moneyAccountCreateRecord.validate(
      context({ book: { closedThrough: new Date("2026-03-31") } }),
      { ...zenith, openingBalanceMinor: 0 },
      true,
    ),
  ).toMatchObject({ id: "book" })
  await expect(
    moneyAccountCreateRecord.validate(
      context(),
      moneyAccountCreateAction.parse({
        action: "money_account_create",
        name: "Zenith Main",
      }),
      true,
    ),
  ).rejects.toThrow("Answer the account questions first.")
  await expect(
    moneyAccountCreateRecord.prepare(context({ role: "CASHIER" }), zenith),
  ).rejects.toBeDefined()
  expect(writes).toEqual([])
})

test("an account added for a move offers that move once it's confirmed (21j)", async () => {
  const forMove = {
    ...zenith,
    name: "Alaja",
    thenMove: { amountMinor: 2000000, fromAccountName: "Main bank" },
  }
  const review = await moneyAccountCreateRecord.review(context(), forMove)
  expect(review.lines).toContain(
    "Then: move ₦20,000.00 from Main bank into it (asked after you confirm)",
  )
  const receipt = await moneyAccountCreateRecord.execute(
    context(),
    forMove,
    "assistant_move",
  )
  // Only the account and its opening balance are written; the move is offered.
  expect(writes.filter((write) => write.name === "movement")).toHaveLength(1)
  expect(receipt.detail).toBe(
    "Alaja added with ₦450,000.00. Zenith Bank ··5678. Move ₦20,000.00 from Main bank to Alaja now? Reply Move it.",
  )
})
