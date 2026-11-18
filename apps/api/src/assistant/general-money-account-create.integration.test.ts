import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { createFinanceBook, getActiveTenantForUser } from "@ewatrade/db/queries"
import type { GeneralContext } from "./general-context"
import { generalProposalForApp } from "./general-proposals"

const enabled = process.env.RUN_DATABASE_INTEGRATION_TESTS === "1"
if (enabled) setDefaultTimeout(240_000)
;(enabled ? describe : describe.skip)(
  "money account create on Neon Development",
  () => {
    test("asks one thing at a time, then adds the account and one opening balance", async () => {
      const { prisma: db } = await import("@ewatrade/db")
      const marker = randomUUID()
      let tenantId: string | undefined
      let userId: string | undefined
      try {
        const user = await db.user.create({
          data: {
            email: `money-account-${marker}@example.test`,
            name: "Money Account QA",
            ageBand: "ADULT",
          },
        })
        userId = user.id
        const tenant = await db.tenant.create({
          data: {
            slug: `money-account-${marker}`,
            name: "Money Account QA",
            type: "MERCHANT",
            enabledModes: ["MERCHANT"],
            dataClassification: "QA",
            qaSourceDomain: "money-account.test",
            qaMarkedAt: new Date(),
            users: {
              create: { userId: user.id, role: "OWNER", status: "ACTIVE" },
            },
          },
        })
        tenantId = tenant.id
        const store = await db.store.create({
          data: { tenantId, name: "QA Store", slug: "qa", status: "ACTIVE" },
        })
        const session = await db.session.create({
          data: {
            userId: user.id,
            token: `money-account-${marker}`,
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
        const conversation = await db.assistantConversation.create({
          data: {
            ownerUserId: user.id,
            purpose: "GENERAL",
            status: "ACTIVE",
            storeId: store.id,
            tenantId,
          },
        })
        const startsAt = new Date("2026-01-01T00:00:00Z")
        const book = await createFinanceBook(db, {
          tenantId,
          actorUserId: user.id,
          startsAt,
        })
        await db.financeAccount.create({
          data: {
            bookId: book.id,
            code: "1190",
            name: "Main bank",
            kind: "ASSET",
            purpose: "BANK",
            bankName: "GTBank",
            bankAccountNumber: "0123444417",
          },
        })
        const { handleMoneyAccountCreateChat } = await import(
          "./general-money-account-create-chat"
        )
        const send = async (text: string) =>
          (
            await handleMoneyAccountCreateChat(ctx, {
              conversationId: conversation.id,
              messageId: `account_${randomUUID()}`,
              text,
              imageIds: [],
            })
          )?.text
        const journals = () =>
          db.financeJournalEntry.count({ where: { bookId: book.id } })

        expect(await send("put 20k into Shop cash")).toBeUndefined()
        expect(await send("create bank account")).toBe(
          "What should the new account be called? For example, Zenith Main.",
        )
        expect(await send("Main bank")).toBe(
          "You already have Main bank ··4417. Use a different name for the new one?",
        )
        expect(await send("New name")).toBe(
          "What should the new account be called? For example, Zenith Main.",
        )
        expect(await send("Zenith Main")).toBe(
          "Which bank is Zenith Main with?",
        )
        expect(await send("Zenith Bank")).toBe(
          "What's the 10-digit account number?",
        )
        expect(await send("101234567")).toBe(
          "That number has 9 digits. Account numbers have 10. Send it again, or skip it.",
        )
        expect(await send("1012345678")).toBe(
          "How much is in Zenith Main ··5678 now? Send 0 if it's empty.",
        )
        expect(await send("450k")).toBe(
          "Add Zenith Main · Zenith Bank ··5678 with an opening balance of ₦450,000.00? Confirm or change anything.",
        )
        // Nothing is written before Confirm.
        expect(
          await db.financeAccount.count({
            where: { bookId: book.id, name: "Zenith Main" },
          }),
        ).toBe(0)
        expect(await journals()).toBe(0)
        expect(await send("balance 400k")).toContain("₦400,000.00")
        expect(await send("confirm")).toBe(
          "Zenith Main added with ₦400,000.00.",
        )
        expect(await send("confirm")).toBe("Already added.")

        const account = await db.financeAccount.findFirstOrThrow({
          where: { bookId: book.id, name: "Zenith Main" },
        })
        expect(account).toMatchObject({
          kind: "ASSET",
          purpose: "BANK",
          mobileMoney: false,
          bankName: "Zenith Bank",
          bankAccountNumber: "1012345678",
          bankAccountHolder: null,
        })
        const entries = await db.financeJournalEntry.findMany({
          where: { bookId: book.id },
          include: { lines: { include: { account: true } } },
        })
        expect(entries).toHaveLength(1)
        const [entry] = entries
        expect(entry?.sourceKind).toBe("OPENING_BALANCE")
        expect(entry?.effectiveAt.toISOString()).toBe(startsAt.toISOString())
        expect(
          entry?.lines.find((line) => line.accountId === account.id)
            ?.debitMinor,
        ).toBe(40000000n)
        expect(
          entry?.lines.find((line) => line.account.code === "3900")
            ?.creditMinor,
        ).toBe(40000000n)
        const completed = await db.assistantActionProposal.findFirstOrThrow({
          where: { conversationId: conversation.id, status: "COMPLETED" },
        })
        expect(generalProposalForApp(completed).receipt).toMatchObject({
          kind: "finance_money_account",
          recordId: account.id,
          bookId: book.id,
          title: "Zenith Main added",
        })

        // Mobile money with an empty balance: no journal.
        expect(
          await send("add PalmPay account Ada PalmPay 8031234567, 0"),
        ).toBe(
          "Add Ada PalmPay · PalmPay ··4567 with an opening balance of ₦0.00? Confirm or change anything.",
        )
        expect(await send("confirm")).toBe(
          "Ada PalmPay added. No opening balance.",
        )
        expect(
          await db.financeAccount.findFirstOrThrow({
            where: { bookId: book.id, name: "Ada PalmPay" },
          }),
        ).toMatchObject({
          purpose: "BANK",
          mobileMoney: true,
          bankName: "PalmPay",
          bankAccountNumber: "8031234567",
        })
        expect(await journals()).toBe(1)

        // Cash asks only the balance; Cancel writes nothing.
        expect(await send("create cash account Front desk")).toBe(
          "How much cash is at Front desk now? Send 0 if it's empty.",
        )
        expect(await send("15,000")).toContain("Front desk · Cash")
        expect(await send("cancel")).toBe("Cancelled. Nothing was changed.")
        expect(
          await db.financeAccount.count({
            where: { bookId: book.id, name: "Front desk" },
          }),
        ).toBe(0)
        expect(await journals()).toBe(1)
      } finally {
        if (tenantId)
          await db.$transaction(
            async (tx) => {
              const books = await tx.financeBook.findMany({
                where: { tenantId },
                select: { id: true },
              })
              const bookIds = books.map((row) => row.id)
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
              await tx.tenant.deleteMany({ where: { id: tenantId } })
            },
            { maxWait: 10000, timeout: 30000 },
          )
        if (userId) await db.user.deleteMany({ where: { id: userId } })
        await db.$disconnect()
      }
    })
  },
)
