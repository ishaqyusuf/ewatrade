import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { moneyAccountCreateAction } from "@ewatrade/assistant/general/contracts"
import {
  claimAssistantWhatsAppInbox,
  nextAssistantWhatsAppInbox,
  recoverAssistantWhatsAppInboxRun,
  retryAssistantWhatsAppInbox,
  settleAssistantWhatsAppInbox,
} from "@ewatrade/db/assistant-whatsapp"
import {
  createFinanceBookInTransaction,
  recordFinanceMoneyMovementInTransaction,
} from "@ewatrade/db/queries"
import { createAssistantWhatsAppActionFixture } from "./channel-action-integration-fixture"
import { createLinkedAssistantContext } from "./channel-principal"
import { processAssistantWhatsAppReplyChoiceTurn } from "./channel-reply-choice-turn"
import { prepareAssistantWhatsAppReview } from "./channel-review-staging"
import {
  type ChannelTurnDependencies,
  processAssistantChannelTurn,
} from "./channel-turn"
import { prepareAssistantWhatsAppWebReview } from "./channel-web-review-staging"
import { createGeneralAssistantTurn } from "./general-turn"

/**
 * Family 21 on WhatsApp (S6): a draft's step question is sent as its text with
 * a native list or buttons, a tap answers exactly that draft revision, an old
 * tap expires and Cancel cancels only its own draft. Real turn, settlement and
 * delivery bookkeeping on the guarded dev database; no provider is called.
 */
const enabled = process.env.RUN_DATABASE_INTEGRATION_TESTS === "1"
const suite = enabled ? describe : describe.skip
const fixture = createAssistantWhatsAppActionFixture("wa-draft-question")
let deps: ChannelTurnDependencies

beforeAll(async () => {
  await fixture.setup()
  if (!enabled) return
  const { db, tenantId, userId } = fixture
  await db.$transaction(async (tx) => {
    const actor = { tenantId, actorUserId: userId }
    const startsAt = new Date("2026-01-01T00:00:00.000Z")
    const book = await createFinanceBookInTransaction(tx, {
      ...actor,
      startsAt,
    })
    const cash = await tx.financeAccount.findUniqueOrThrow({
      where: { bookId_code: { bookId: book.id, code: "1000" } },
    })
    await recordFinanceMoneyMovementInTransaction(tx, {
      ...actor,
      storeId: fixture.storeId,
      bookId: book.id,
      accountId: cash.id,
      kind: "OPENING_BALANCE",
      amountMinor: "5000000",
      description: "Opening balance",
      effectiveAt: startsAt,
      clientCommandId: `opening-${book.id}`,
    })
  })
  deps = {
    enabled: () => true,
    claim: (id) => claimAssistantWhatsAppInbox(db, id, [userId]),
    recover: (lease) => recoverAssistantWhatsAppInboxRun(db, lease),
    context: (principal, requestId, lease) =>
      createLinkedAssistantContext(db, principal, requestId, lease),
    createTurn: createGeneralAssistantTurn,
    replyChoice: processAssistantWhatsAppReplyChoiceTurn,
    settle: async (lease, errorCode) => {
      const review = errorCode
        ? undefined
        : await prepareAssistantWhatsAppReview(db, lease)
      const webReview =
        errorCode || review
          ? undefined
          : await prepareAssistantWhatsAppWebReview(db, lease)
      return settleAssistantWhatsAppInbox(db, lease, {
        permittedUserIds: [userId],
        errorCode,
        review,
        webReview,
      })
    },
    retry: (lease) => retryAssistantWhatsAppInbox(db, lease),
    next: (bindingId) => nextAssistantWhatsAppInbox(db, bindingId),
  }
}, 120_000)
afterAll(async () => {
  if (enabled && fixture.db) {
    // Only this fixture's synthetic QA Book: its opening balance and accounts.
    const { db, tenantId } = fixture
    const books = await db.financeBook.findMany({ where: { tenantId } })
    const bookIds = books.map((book) => book.id)
    await db.$transaction(
      async (tx) => {
        await tx.businessActivityEvent.deleteMany({ where: { tenantId } })
        await tx.financeCommand.deleteMany({
          where: { bookId: { in: bookIds } },
        })
        await tx.financeJournalLine.deleteMany({
          where: { bookId: { in: bookIds } },
        })
        await tx.financeJournalEntry.deleteMany({
          where: { bookId: { in: bookIds } },
        })
        await tx.financeAccount.deleteMany({
          where: { bookId: { in: bookIds } },
        })
        await tx.financeBook.deleteMany({ where: { tenantId } })
      },
      { maxWait: 10_000, timeout: 30_000 },
    )
  }
  await fixture.cleanup()
}, 120_000)

/** Run one admitted inbox through the real turn and settle, then deliver its last message. */
async function run(inboxId: string) {
  expect((await processAssistantChannelTurn(inboxId, deps)).status).toBe(
    "completed",
  )
  const rows = await fixture.db.assistantWhatsAppOutbox.findMany({
    where: { inboxId },
    orderBy: { chunkIndex: "asc" },
  })
  const last = rows.at(-1)
  if (!last) throw Error("Expected a reply")
  return { outbox: last, ...(await fixture.fakeAcceptedDelivery(last.id)) }
}
const say = async (text: string) => run((await fixture.incoming(text)).id)
const pending = () =>
  fixture.db.assistantActionProposal.findFirstOrThrow({
    where: {
      conversationId: fixture.conversationId,
      action: "money_account_create",
      status: "PENDING",
    },
  })

suite("WhatsApp step questions with native controls", () => {
  test("bank list → tap → Skip number → review; an old tap expires", async () => {
    const name = await say("create bank account")
    expect(name.outbox.renderKind).toBe("reply")
    expect(name.body).toContain("What should the new account be called?")
    expect(name.buttons ?? []).toEqual([])
    expect(name.list).toBeUndefined()

    const bank = await say("Zenith Main")
    expect(bank.outbox.renderKind).toBe("reply")
    expect(bank.body).toContain("Which bank is Zenith Main with?")
    expect(bank.list?.button).toBe("Choose bank")
    expect(bank.list?.rows.map((row) => row.title)).toEqual([
      "Access Bank",
      "First Bank",
      "GTBank",
      "UBA",
      "Zenith Bank",
      "Moniepoint",
      "Opay",
      "PalmPay",
      "Other bank",
    ])
    const zenith = bank.list?.rows[4]
    if (!zenith) throw Error("Expected the Zenith Bank row")
    expect(zenith.id).toBe(`wa-reply:${bank.outbox.id}:5`)
    const before = await pending()

    const number = await run(
      (await fixture.tap(zenith.id, zenith.title, bank.providerMessageId)).id,
    )
    const picked = moneyAccountCreateAction.parse((await pending()).payload)
    expect(picked.bankName).toBe("Zenith Bank")
    expect((await pending()).revision).toBeGreaterThan(before.revision)
    expect(number.body).toContain("account number")
    expect(number.buttons?.map((button) => button.title)).toEqual([
      "Skip number",
    ])
    // The bank list asked about an earlier revision: tapping it again changes nothing.
    const stale = await run(
      (await fixture.tap(zenith.id, zenith.title, bank.providerMessageId)).id,
    )
    expect(stale.body).toContain("That choice expired. Nothing was changed.")
    const unchanged = await pending()
    expect(unchanged.revision).toBe((await pending()).revision)

    const skip = number.buttons?.[0]
    if (!skip) throw Error("Expected Skip number")
    // The number question is older than the expiry reply now, so it expired too.
    const late = await run(
      (
        await fixture.tap(
          skip.id,
          skip.title,
          number.providerMessageId,
          "button_reply",
        )
      ).id,
    )
    expect(late.body).toContain("That choice expired. Nothing was changed.")
    expect((await pending()).revision).toBe(unchanged.revision)

    const typed = await say("Skip number")
    expect(typed.body).toContain("How much is in Zenith Main now?")
    const review = await say("450k")
    expect(review.outbox.renderKind).toBe("action_review")
    expect(review.body).toContain("Zenith Main")
    expect(review.body).toContain("Opening balance")
  }, 900_000)

  test("Cancel on a step question cancels exactly that draft", async () => {
    await fixture.switchConversation()
    const taken = await say("create cash account Shop cash")
    expect(taken.body).toContain("You already have Shop cash")
    expect(taken.buttons?.map((button) => button.title)).toEqual([
      "New name",
      "Cancel",
    ])
    const cancel = taken.buttons?.[1]
    if (!cancel) throw Error("Expected Cancel")
    const draft = await pending()
    const done = await run(
      (
        await fixture.tap(
          cancel.id,
          cancel.title,
          taken.providerMessageId,
          "button_reply",
        )
      ).id,
    )
    expect(done.body).toContain("Cancelled. Nothing was changed.")
    expect(
      (
        await fixture.db.assistantActionProposal.findUniqueOrThrow({
          where: { id: draft.id },
        })
      ).status,
    ).toBe("CANCELLED")
  }, 900_000)
})
