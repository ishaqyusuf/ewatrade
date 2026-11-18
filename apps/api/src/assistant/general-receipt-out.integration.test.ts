import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { createHash, randomUUID } from "node:crypto"
import {
  createFinanceBook,
  getActiveTenantForUser,
  recordFinanceMoneyMovement,
} from "@ewatrade/db/queries"
import type {
  ChatReceiptExtraction,
  ChatReceiptReadResult,
} from "@ewatrade/payments/chat-receipt"
import {
  setupAttachmentStorage,
  setupAttachmentTarget,
} from "./attachment-storage"
import type { GeneralContext } from "./general-context"
import {
  decideGeneralProposal,
  generalProposalForApp,
  generalProposalWithReview,
} from "./general-proposals"

/**
 * Outgoing bank receipts (Workshop family 21o–21t) on a guarded Development
 * QA business: payment out, caption overrides, own-account move, a new own
 * account, amount mismatch, unreadable and duplicate. The reader is a fixture;
 * OpenAI is never called.
 */
const RECEIPT = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
])
const env = {
  ...process.env,
  ASSISTANT_RECEIPT_QA_LIVE: "true",
  ASSISTANT_RECEIPT_OPENAI_API_KEY: "synthetic-never-called",
  APP_ENV: "local",
}
const lagosDay = (at: Date | string) =>
  new Date(at).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" })

async function removeFixtures(db: typeof import("@ewatrade/db")["prisma"]) {
  const tenants = await db.tenant.findMany({
    where: {
      dataClassification: "QA",
      qaSourceDomain: "chat-receipt-out.test",
    },
    select: { id: true },
  })
  for (const { id: tenantId } of tenants) {
    const books = await db.financeBook.findMany({
      where: { tenantId },
      select: { id: true },
    })
    const where = { bookId: { in: books.map((book) => book.id) } }
    await db.$transaction(
      async (tx) => {
        await tx.financeBillPayment.deleteMany({ where })
        await tx.financeBillLine.deleteMany({ where })
        await tx.financeBill.deleteMany({ where })
        await tx.financeJournalLine.deleteMany({ where })
        await tx.financeJournalEntry.deleteMany({ where })
        await tx.financeCommand.deleteMany({ where })
        await tx.financePeriod.deleteMany({ where })
        await tx.financeAccount.deleteMany({ where })
        await tx.financeBook.deleteMany({ where: { tenantId } })
        await tx.tenant.delete({ where: { id: tenantId } })
      },
      { maxWait: 10_000, timeout: 60_000 },
    )
  }
}

const enabled = process.env.RUN_DATABASE_INTEGRATION_TESTS === "1"
if (enabled) setDefaultTimeout(600_000)
;(enabled ? describe : describe.skip)(
  "outgoing receipts on Neon Development",
  () => {
    test("payment out, caption, own move, new account, mismatch, unreadable and duplicate", async () => {
      const { prisma: db } = await import("@ewatrade/db")
      const { handleReceiptChat, handleReceiptFollowUp } = await import(
        "./general-receipt-chat"
      )
      const { handleMoneyAccountCreateChat } = await import(
        "./general-money-account-create-chat"
      )
      const { handleSimpleTransferChat } = await import(
        "./general-simple-transfer-chat"
      )
      const marker = randomUUID()
      let userId: string | undefined
      try {
        const user = await db.user.create({
          data: {
            email: `chat-receipt-out-${marker}@example.test`,
            name: "Ada Okafor",
            firstName: "Ada",
            lastName: "Okafor",
            ageBand: "ADULT",
          },
        })
        userId = user.id
        const tenant = await db.tenant.create({
          data: {
            slug: `chat-receipt-out-${marker}`,
            name: "Mama Ada Provisions",
            type: "MERCHANT",
            enabledModes: ["MERCHANT"],
            currencyCode: "NGN",
            metadata: { retailOps: { subscription: { planId: "pro" } } },
            dataClassification: "QA",
            qaSourceDomain: "chat-receipt-out.test",
            qaMarkedAt: new Date(),
            users: {
              create: { userId: user.id, role: "OWNER", status: "ACTIVE" },
            },
          },
        })
        const tenantId = tenant.id
        const store = await db.store.create({
          data: { tenantId, name: "QA Store", slug: "qa", status: "ACTIVE" },
        })
        const session = await db.session.create({
          data: {
            userId: user.id,
            token: `chat-receipt-out-${marker}`,
            expiresAt: new Date(Date.now() + 60 * 60_000),
          },
        })
        const tenantContext = await getActiveTenantForUser(db, {
          userId: user.id,
          tenantSlug: tenant.slug,
          storeId: store.id,
        })
        if (!tenantContext) throw Error("Fixture context missing")
        const ctx: GeneralContext = {
          db,
          session: { session, user },
          tenantContext,
          tenantSlug: tenant.slug,
          tenantId,
          activeStoreId: store.id,
          requestHeaders: new Headers({ "x-assistant-client": "dashboard" }),
          requestId: marker,
          cfRay: null,
          isInternalRequest: false,
          forcePrimary: false,
          origin: null,
          clientIp: null,
          privacyClientIp: null,
          userAgent: null,
          qaSessionScope: null,
        }
        const startsAt = new Date("2026-01-01T00:00:00Z")
        const book = await createFinanceBook(db, {
          tenantId,
          actorUserId: user.id,
          startsAt,
        })
        const account = (code: string, name: string, bank: string, n: string) =>
          db.financeAccount.create({
            data: {
              bookId: book.id,
              code,
              name,
              kind: "ASSET",
              purpose: "BANK",
              bankName: bank,
              bankAccountNumber: n,
            },
          })
        const main = await account("1190", "Main bank", "GTBank", "0123454417")
        const zenith = await account(
          "1191",
          "Zenith Main",
          "Zenith Bank",
          "1012345678",
        )
        for (const [row, minor] of [
          [main, "124000000"],
          [zenith, "45000000"],
        ] as const)
          await recordFinanceMoneyMovement(db, {
            tenantId,
            actorUserId: user.id,
            bookId: book.id,
            accountId: row.id,
            kind: "OPENING_BALANCE",
            amountMinor: minor,
            description: "Opening balance",
            effectiveAt: startsAt,
            clientCommandId: `opening-${row.code}-${marker}`,
          })
        const conversation = await db.assistantConversation.create({
          data: {
            ownerUserId: user.id,
            purpose: "GENERAL",
            status: "ACTIVE",
            storeId: store.id,
            tenantId,
          },
        })
        const contentDigest = createHash("sha256").update(RECEIPT).digest("hex")
        let sent = 0
        async function attachment() {
          sent += 1
          const row = await db.assistantAttachment.create({
            data: {
              actorUserId: user.id,
              contentDigest,
              contentType: "image/jpeg",
              conversationId: conversation.id,
              fileName: `debit-${sent}.jpg`,
              kind: "IMAGE",
              messageId: `msg_${marker}_${sent}`,
              retentionUntil: new Date(Date.now() + 86_400_000),
              sizeBytes: RECEIPT.byteLength,
              status: "READY",
              storeId: store.id,
              tenantId,
              uploadExpiresAt: new Date(Date.now() + 60_000),
            },
          })
          const { storagePath } = await setupAttachmentStorage("QA").stage({
            bytes: RECEIPT,
            target: setupAttachmentTarget(row),
          })
          return db.assistantAttachment.update({
            data: { storagePath, storageProvider: "local_test" },
            where: { id: row.id },
          })
        }
        // 8:42-ish this morning in Lagos: a few minutes ago.
        const printedAt = new Date(Date.now() - 5 * 60_000).toISOString()
        // Main bank ··4417 → ALAJA BABATUNDE, Zenith ··2210, ₦20,000, "fuel money".
        const debit = (over: Partial<ChatReceiptExtraction> = {}) =>
          ({
            amountText: "20,000.00",
            currencyCode: "NGN",
            senderName: "MAMA ADA PROVISIONS",
            senderAccount: "0123454417",
            senderBank: "GTBank",
            recipientName: "ALAJA BABATUNDE",
            recipientAccount: "2210452210",
            recipientBank: "Zenith Bank",
            narration: "fuel money",
            bankReference: `REF${randomUUID().slice(0, 12)}`,
            dateRaw: "Today 08:42",
            dateTimeIso: printedAt,
            documentKind: "transfer_receipt",
            printedStatus: "successful",
            ...over,
          }) satisfies ChatReceiptExtraction
        const send = async (extraction: ChatReceiptExtraction, text = "") =>
          handleReceiptChat(
            ctx,
            {
              conversationId: conversation.id,
              text,
              attachments: [await attachment()],
            },
            {
              env,
              read: async () =>
                ({
                  extraction,
                  provider: "openai",
                  model: "gpt-4.1-mini",
                  providerRequestId: `resp_${randomUUID()}`,
                  inputTokens: 1,
                  outputTokens: 1,
                }) satisfies ChatReceiptReadResult,
            },
          )
        const reply = (text: string) =>
          handleReceiptFollowUp(
            ctx,
            { conversationId: conversation.id, text },
            env,
          )
        const proposal = (id: string | undefined) =>
          db.assistantActionProposal.findUniqueOrThrow({ where: { id } })
        const review = async (id: string | undefined) =>
          (
            await generalProposalWithReview(ctx, await proposal(id))
          ).review?.join("\n") ?? ""
        const confirm = async (id: string | undefined) => {
          const app = generalProposalForApp(await proposal(id))
          return decideGeneralProposal(ctx, {
            approvalToken: app.approvalToken,
            decision: "confirm",
            proposalId: app.id,
            revision: app.revision,
          })
        }

        // 21o: a debit to someone outside fills the payment out review.
        const first = debit()
        const out = await send(first)
        expect((await proposal(out?.proposalId)).payload).toMatchObject({
          action: "money_payment_out",
          amountMinor: 2_000_000,
          recipientName: "Alaja Babatunde",
          fromMoneyAccountId: main.id,
          summary: "fuel money",
          effectiveAt: printedAt,
          receipt: { party: "ALAJA BABATUNDE", account: "Zenith ··2210" },
        })
        const outReview = await review(out?.proposalId)
        expect(outReview).toContain("Alaja Babatunde · Zenith ··2210")
        expect(outReview).toContain("Read from the receipt.")
        expect(outReview).not.toContain("2210452210")
        const recorded = await confirm(out?.proposalId)
        expect(recorded.status).toBe("COMPLETED")
        expect(recorded.receipt?.title).toBe("Payment out recorded")

        // 21t: the same receipt again records nothing.
        const again = await send(first)
        expect(again?.proposalId).toBeUndefined()
        expect(again?.text).toContain("already recorded")
        expect(again?.text).toContain("to Alaja Babatunde")

        // 21o: the owner's name with an unsaved number pays from the one GTBank account.
        const byOwner = await send(
          debit({ senderName: "ADA OKAFOR", senderAccount: "0987****21" }),
        )
        expect((await proposal(byOwner?.proposalId)).payload).toMatchObject({
          action: "money_payment_out",
          fromMoneyAccountId: main.id,
        })

        // 21p: the caption wins for summary and date; the receipt's day is kept.
        const captioned = await send(debit(), "for generator diesel, yesterday")
        const captionedDraft = (await proposal(captioned?.proposalId))
          .payload as { effectiveAt: string; receipt: Record<string, unknown> }
        expect(captionedDraft).toMatchObject({
          summary: "generator diesel",
          receipt: { caption: true, receiptAt: printedAt },
        })
        expect(lagosDay(captionedDraft.effectiveAt)).toBe(
          lagosDay(new Date(Date.now() - 86_400_000)),
        )
        const captionedReview = await review(captioned?.proposalId)
        expect(captionedReview).toContain("receipt says Today")
        expect(captionedReview).toContain(
          "Read from the receipt and your caption.",
        )
        // Same day: no struck date.
        const sameDay = await send(debit(), "generator diesel")
        const sameDayDraft = (await proposal(sameDay?.proposalId)).payload as {
          receipt: Record<string, unknown>
        }
        expect(sameDayDraft).toMatchObject({
          summary: "generator diesel",
          effectiveAt: printedAt,
          receipt: { caption: true },
        })
        expect(sameDayDraft.receipt.receiptAt).toBeUndefined()

        // 21q: the recipient's number is Zenith Main: a move, not a payment out.
        const own = await send(
          debit({
            amountText: "100,000",
            recipientName: "OKAFOR ADAEZE",
            recipientAccount: "101****678",
            narration: "to zenith",
          }),
        )
        expect(own?.text).toContain("Not a transfer")
        expect((await proposal(own?.proposalId)).payload).toMatchObject({
          action: "money_transfer_simple",
          amountMinor: 10_000_000,
          fromMoneyAccountId: main.id,
          toMoneyAccountId: zenith.id,
          note: "to zenith",
          effectiveAt: printedAt,
          receipt: { party: "OKAFOR ADAEZE", account: "Zenith ··5678" },
        })
        expect(await review(own?.proposalId)).toContain(
          "OKAFOR ADAEZE at Zenith ··5678 is your Zenith Main.",
        )
        const notTransfer = await reply("Not a transfer")
        expect(notTransfer?.text).toContain("What was the ₦100,000?")
        expect((await proposal(own?.proposalId)).status).toBe("CANCELLED")
        const asPayment = await reply("Payment out")
        expect((await proposal(asPayment?.proposalId)).payload).toMatchObject({
          action: "money_payment_out",
          amountMinor: 10_000_000,
          recipientName: "Okafor Adaeze",
          fromMoneyAccountId: main.id,
          summary: "to zenith",
        })

        // 21r: an unsaved PalmPay in the owner's name: add it, then the move.
        const palmpay = debit({
          amountText: "30,000",
          recipientName: "ADA OKAFOR",
          recipientAccount: "8031234567",
          recipientBank: "PalmPay",
          narration: null,
        })
        const asked = await send(palmpay, "my new palmpay")
        expect(asked?.proposalId).toBeUndefined()
        expect(asked?.text).toContain("isn't one of your accounts yet")
        const added = await reply("Add as my account")
        expect(added?.text).toBe(
          "How much was in PalmPay ··4567 before this ₦30,000.00? Send 0 if it was empty.",
        )
        expect((await proposal(added?.proposalId)).payload).toMatchObject({
          action: "money_account_create",
          name: "Ada PalmPay",
          kind: "MOBILE_MONEY",
          bankName: "PalmPay",
          accountNumber: "8031234567",
          thenMove: {
            amountMinor: 3_000_000,
            fromMoneyAccountId: main.id,
            effectiveAt: printedAt,
            receipt: { caption: true, account: "PalmPay ··4567" },
          },
        })
        const turn = (text: string) => ({
          conversationId: conversation.id,
          messageId: `out_${randomUUID()}`,
          text,
          imageIds: [],
          history: [],
        })
        const balanced = await handleMoneyAccountCreateChat(ctx, turn("32k"))
        expect(balanced?.proposalId).toBe(added?.proposalId)
        const accountRow = await confirm(added?.proposalId)
        expect(accountRow.status).toBe("COMPLETED")
        const move = await handleSimpleTransferChat(ctx, turn("Move it"))
        expect((await proposal(move?.proposalId)).payload).toMatchObject({
          action: "money_transfer_simple",
          amountMinor: 3_000_000,
          fromMoneyAccountId: main.id,
          toAccountName: "Ada PalmPay",
          effectiveAt: printedAt,
          receipt: { account: "PalmPay ··4567" },
        })
        // Someone I paid: the same receipt as a payment out.
        // (Another PalmPay: 8031234567 is now Ada PalmPay, so it would be a move.)
        await send({
          ...palmpay,
          recipientAccount: "8030000001",
          bankReference: `REF${randomUUID().slice(0, 12)}`,
        })
        const paid = await reply("Someone I paid")
        expect(paid?.text).toContain("Add a summary?")
        expect((await proposal(paid?.proposalId)).payload).toMatchObject({
          action: "money_payment_out",
          recipientName: "Ada Okafor",
          amountMinor: 3_000_000,
          ask: "summary",
        })

        // 21s: caption and receipt disagree: one question, both answers.
        const mismatch = await send(debit(), "10k to Alaja")
        expect(mismatch?.text).toContain("Which amount?")
        expect(mismatch?.text).toContain("₦20,000 (receipt)")
        const captionAmount = await reply("₦10,000")
        expect(
          (await proposal(captionAmount?.proposalId)).payload,
        ).toMatchObject({
          action: "money_payment_out",
          amountMinor: 1_000_000,
          recipientName: "Alaja Babatunde",
          summary: "fuel money",
          receipt: { caption: true, receiptAmountMinor: 2_000_000 },
        })
        expect(await review(captionAmount?.proposalId)).toContain(
          "The receipt shows ₦20,000.00.",
        )
        await send(debit(), "10k to Alaja")
        const receiptAmount = await reply("₦20,000 (receipt)")
        const receiptDraft = (await proposal(receiptAmount?.proposalId))
          .payload as { amountMinor: number; receipt: Record<string, unknown> }
        expect(receiptDraft.amountMinor).toBe(2_000_000)
        expect(receiptDraft.receipt.receiptAmountMinor).toBeUndefined()
        expect(receiptDraft.receipt.caption).toBeUndefined()

        // 21t: an unreadable debit asks amount and who.
        const blurry = await send(
          debit({ amountText: null, documentKind: "unreadable" }),
        )
        expect(blurry?.text).toContain("I can't read this receipt.")
        expect(blurry?.text).toContain("`20k to Alaja`")

        // Incoming money still goes to order matching, not a payment out.
        const incoming = await send(
          debit({
            senderName: "MUSA IBRAHIM",
            senderAccount: "012****789",
            senderBank: "Access Bank",
            recipientName: "MAMA ADA PROVISIONS",
            recipientAccount: "0123454417",
            recipientBank: "GTBank",
            narration: null,
          }),
          "from Musa",
        )
        expect(incoming?.text).toContain("What is it for?")
      } finally {
        await removeFixtures(db)
        if (userId) await db.user.deleteMany({ where: { id: userId } })
      }
    })
  },
)
