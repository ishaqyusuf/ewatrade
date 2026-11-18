import { describe, expect, setDefaultTimeout, test } from "bun:test"
import { randomUUID } from "node:crypto"
import {
  createFinanceBook,
  getActiveTenantForUser,
  recordFinanceMoneyMovement,
} from "@ewatrade/db/queries"
import type { GeneralContext } from "./general-context"

const enabled = process.env.RUN_DATABASE_INTEGRATION_TESTS === "1"
if (enabled) setDefaultTimeout(600_000)
const lagosDay = (at: Date) =>
  at.toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" })
;(enabled ? describe : describe.skip)("payment out on Neon Development", () => {
  test("records money paid to someone outside once, never as an account", async () => {
    const { prisma: db } = await import("@ewatrade/db")
    const marker = randomUUID()
    let tenantId: string | undefined
    let userId: string | undefined
    try {
      const user = await db.user.create({
        data: {
          email: `payment-out-${marker}@example.test`,
          name: "Payment Out QA",
          ageBand: "ADULT",
        },
      })
      userId = user.id
      const tenant = await db.tenant.create({
        data: {
          slug: `payment-out-${marker}`,
          name: "Payment Out QA",
          type: "MERCHANT",
          enabledModes: ["MERCHANT"],
          dataClassification: "QA",
          qaSourceDomain: "payment-out.test",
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
          token: `payment-out-${marker}`,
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
      const main = await db.financeAccount.create({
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
      await recordFinanceMoneyMovement(db, {
        tenantId,
        actorUserId: user.id,
        bookId: book.id,
        accountId: main.id,
        kind: "OPENING_BALANCE",
        amountMinor: "124000000",
        description: "Opening balance",
        effectiveAt: startsAt,
        clientCommandId: `opening-${marker}`,
      })
      const { handleMoneyAccountCreateChat } = await import(
        "./general-money-account-create-chat"
      )
      const { handlePaymentOutChat } = await import(
        "./general-payment-out-chat"
      )
      const { handleSimpleTransferChat } = await import(
        "./general-simple-transfer-chat"
      )
      // The turn's handler order: new account, payment out, move.
      const send = async (text: string) => {
        const turn = {
          conversationId: conversation.id,
          messageId: `out_${randomUUID()}`,
          text,
          imageIds: [],
          history: [],
        }
        return (
          (await handleMoneyAccountCreateChat(ctx, turn)) ??
          (await handlePaymentOutChat(ctx, turn)) ??
          (await handleSimpleTransferChat(ctx, turn))
        )?.text
      }
      const bills = () =>
        db.financeBill.findMany({
          where: { bookId: book.id },
          include: { lines: true, payments: true },
          orderBy: { createdAt: "asc" },
        })
      const alajaAccounts = () =>
        db.financeAccount.count({
          where: { bookId: book.id, name: { contains: "Alaja" } },
        })

      // An own account stays a move; empty Shop cash warns below zero first (21l).
      expect(await send("move 5k from Shop cash to Main bank")).toBe(
        "Shop cash would go below zero. It has ₦0.00. Taking out ₦5,000.00 leaves −₦5,000.00.",
      )
      expect(await send("cancel")).toBe("Cancelled.")

      // 21h: outside recipient → paying account → summary → review → confirm once.
      expect(await send("20,000 naira transfer to Alaja")).toBe(
        "Alaja isn't one of your accounts. Which account did the ₦20,000.00 leave?",
      )
      expect(await send("Main bank")).toBe("Add a summary?")
      expect(await send("Add summary")).toBe(
        "Send the summary, like fuel money or rent.",
      )
      expect(await send("shop repairs")).toBe(
        "Record ₦20,000.00 paid to Alaja from Main bank (Payment out) for shop repairs? Confirm or change anything.",
      )
      expect(await bills()).toHaveLength(0)
      expect(await send("confirm")).toBe(
        "Payment out recorded. ₦20,000.00 to Alaja · shop repairs. Main bank ··4417: ₦1,220,000.00.",
      )
      expect(await send("confirm")).toBe("Already recorded.")
      const [first] = await bills()
      expect(first).toMatchObject({
        kind: "EXPENSE",
        payeeName: "Alaja",
        description: "shop repairs",
        totalMinor: 2000000n,
        paidMinor: 2000000n,
        actorUserId: user.id,
      })
      const opex = await db.financeAccount.findFirstOrThrow({
        where: { bookId: book.id, code: "6000" },
      })
      expect(first?.lines.map((line) => line.accountId)).toEqual([opex.id])
      expect(first?.payments.map((payment) => payment.accountId)).toEqual([
        main.id,
      ])
      const entries = await db.financeJournalEntry.findMany({
        where: { bookId: book.id },
        include: { lines: true },
      })
      for (const entry of entries)
        expect(
          entry.lines.reduce(
            (total, line) => total + line.debitMinor - line.creditMinor,
            0n,
          ),
        ).toBe(0n)
      expect(await alajaAccounts()).toBe(0)

      // 21i: account and date in the message; dated yesterday in Lagos.
      expect(await send("20k sent to Alaja from Main bank yesterday")).toBe(
        "Add a summary?",
      )
      expect(await send("Skip")).toBe(
        "Record ₦20,000.00 paid to Alaja from Main bank (Payment out)? Confirm or change anything.",
      )
      expect(await send("confirm")).toContain("Main bank ··4417: ₦1,200,000.00")
      const second = (await bills())[1]
      expect(lagosDay(second?.incurredAt ?? new Date(0))).toBe(
        lagosDay(new Date(Date.now() - 86_400_000)),
      )
      expect(second?.description).toBe("Payment to Alaja")

      // 21j: "move" to an unknown name asks who it is.
      expect(await send("move 20k to Alaja")).toBe(
        "Is Alaja one of your accounts? None of them is called Alaja.",
      )
      expect(await send("Someone I paid")).toBe(
        "Alaja isn't one of your accounts. Which account did the ₦20,000.00 leave?",
      )
      expect(await send("cancel")).toBe("Cancelled. Nothing was changed.")
      expect(await send("move 20k to Alaja")).toContain("Is Alaja one")
      expect(await send("My account")).toBe(
        "Alaja will be added as your account.\n\nWhich bank is Alaja with?",
      )
      expect(await send("cancel")).toBe("Cancelled. Nothing was changed.")

      // 21k: "send" asks whether it already went; Not yet records nothing.
      expect(await send("send 20k to Alaja")).toBe(
        "Did the ₦20,000.00 already go to Alaja?",
      )
      expect(await send("Not yet")).toContain("use the payout form in EwaTrade")

      // A later date is asked again; Owner withdrawal posts a movement.
      expect(await send("20k to Alaja from Main bank tomorrow")).toBe(
        "⚠️ Payments can't be dated after today.\nWhen did the ₦20,000.00 leave?",
      )
      expect(await send("Today")).toBe("Add a summary?")
      expect(await send("Skip")).toContain("(Payment out)")
      expect(await send("type owner withdrawal")).toContain(
        "(Owner withdrawal)",
      )
      expect(await send("confirm")).toContain("Owner withdrawal recorded.")
      expect(
        await db.financeJournalEntry.count({
          where: { bookId: book.id, sourceKind: "OWNER_WITHDRAWAL" },
        }),
      ).toBe(1)
      expect(await bills()).toHaveLength(2)
      expect(await alajaAccounts()).toBe(0)
      const balance = async (accountId: string) => {
        const sum = await db.financeJournalLine.aggregate({
          where: { bookId: book.id, accountId },
          _sum: { debitMinor: true, creditMinor: true },
        })
        return (sum._sum.debitMinor ?? 0n) - (sum._sum.creditMinor ?? 0n)
      }
      expect(await balance(main.id)).toBe(118000000n)

      // 21l: a payment that takes Main bank below zero warns once; Change
      // account asks again for the next account; Record anyway still records.
      expect(
        await send("2m transfer to Alaja from Main bank for shop fit-out"),
      ).toBe(
        "Main bank would go below zero. It has ₦1,180,000.00. Taking out ₦2,000,000.00 leaves −₦820,000.00.",
      )
      expect(await send("Change account")).toBe(
        "Alaja isn't one of your accounts. Which account did the ₦2,000,000.00 leave?",
      )
      expect(await send("Shop cash")).toBe(
        "Shop cash would go below zero. It has ₦0.00. Taking out ₦2,000,000.00 leaves −₦2,000,000.00.",
      )
      expect(await send("Change account")).toContain("Which account")
      expect(await send("Main bank")).toContain("Main bank would go below zero")
      expect(await bills()).toHaveLength(2)
      expect(await send("Record anyway")).toBe(
        "Record ₦2,000,000.00 paid to Alaja from Main bank (Payment out) for shop fit-out? Confirm or change anything.",
      )
      expect(await send("confirm")).toContain("Main bank ··4417: -₦820,000.00")
      expect(await balance(main.id)).toBe(-82000000n)
      expect(await bills()).toHaveLength(3)

      // A move that newly goes below zero at Confirm asks again, then records.
      await recordFinanceMoneyMovement(db, {
        tenantId,
        actorUserId: user.id,
        bookId: book.id,
        accountId: main.id,
        kind: "OWNER_CONTRIBUTION",
        amountMinor: "100000000",
        description: "Top up",
        effectiveAt: new Date(Date.now() - 60_000),
        clientCommandId: `top-up-${marker}`,
      })
      const shopCash = await db.financeAccount.findFirstOrThrow({
        where: { bookId: book.id, code: "1000" },
      })
      expect(await send("move 10k from Main bank to Shop cash for float")).toBe(
        "Record ₦10,000.00 from Main bank to Shop cash for float. Proceed or change anything?",
      )
      await recordFinanceMoneyMovement(db, {
        tenantId,
        actorUserId: user.id,
        bookId: book.id,
        accountId: main.id,
        kind: "OWNER_WITHDRAWAL",
        amountMinor: "17500000",
        description: "Owner took cash",
        effectiveAt: new Date(Date.now() - 30_000),
        clientCommandId: `withdrawal-${marker}`,
      })
      // Main bank now holds ₦5,000, so ₦10,000 leaves −₦5,000.
      expect(await send("confirm")).toBe(
        "Main bank would go below zero. It has ₦5,000.00. Taking out ₦10,000.00 leaves −₦5,000.00.",
      )
      expect(await balance(shopCash.id)).toBe(0n)
      expect(await send("Record anyway")).toBe(
        "Record ₦10,000.00 from Main bank to Shop cash for float. Proceed or change anything?",
      )
      expect(await send("confirm")).toBe(
        "Recorded ₦10,000.00 from Main bank to Shop cash.",
      )
      expect(await balance(main.id)).toBe(-500000n)
      expect(await balance(shopCash.id)).toBe(1000000n)

      // 21j: "move 20k to Alaja" → My account adds Alaja, then offers the
      // move; Move it drafts it into Alaja with its usual questions.
      expect(await send("move 20k to Alaja")).toContain("Is Alaja one")
      expect(await send("My account")).toBe(
        "Alaja will be added as your account.\n\nWhich bank is Alaja with?",
      )
      expect(await send("GTBank")).toContain("number")
      expect(await send("skip")).toContain("How much")
      expect(await send("0")).toContain("Confirm or change anything")
      expect(await send("confirm")).toBe(
        "Alaja added. No opening balance.\n\nMove ₦20,000.00 to Alaja now? Reply Move it.",
      )
      expect(await alajaAccounts()).toBe(1)
      const alaja = await db.financeAccount.findFirstOrThrow({
        where: { bookId: book.id, name: "Alaja" },
      })
      expect(await send("Move it")).toBe("Which account is it moving from?")
      // Asking again returns the same draft, never a second one.
      expect(await send("Move it")).toBe("Which account is it moving from?")
      // Shop cash holds ₦10,000: warned before the summary question.
      expect(await send("Shop cash")).toBe(
        "Shop cash would go below zero. It has ₦10,000.00. Taking out ₦20,000.00 leaves −₦10,000.00.",
      )
      expect(await send("Record anyway")).toBe("Add a summary?")
      expect(await send("Skip")).toBe(
        "Record ₦20,000.00 from Shop cash to Alaja. Proceed or change anything?",
      )
      expect(await send("confirm")).toBe(
        "Recorded ₦20,000.00 from Shop cash to Alaja.",
      )
      expect(await send("Move it")).toBe("Already recorded.")
      expect(await balance(alaja.id)).toBe(2000000n)
      expect(await balance(shopCash.id)).toBe(-1000000n)
      expect(await alajaAccounts()).toBe(1)

      // 21m: Main bank's latest 5 transactions, newest first, with who and why.
      const { readMoneyAccountTransactions } = await import(
        "./general-money-account-activity"
      )
      const read = await readMoneyAccountTransactions(ctx, {
        accountName: "main bank",
      })
      if (!read.found) throw Error("Expected Main bank")
      expect(read.activity.account).toBe("Main bank ··4417")
      expect(read.activity.balanceMinor).toBe(String(await balance(main.id)))
      expect(read.activity.rows).toHaveLength(5)
      expect(read.activity.more).toBe(true)
      expect(read.activity.rows[0]?.balanceAfterMinor).toBe(
        read.activity.balanceMinor,
      )
      const times = read.activity.rows.map((row) =>
        new Date(row.effectiveAt).getTime(),
      )
      expect([...times].sort((a, b) => b - a)).toEqual(times)
      expect(read.activity.rows).toContainEqual(
        expect.objectContaining({
          title: "To Shop cash",
          kind: "Transfer",
          note: "float",
          amountMinor: "-1000000",
        }),
      )
      expect(read.activity.rows).toContainEqual(
        expect.objectContaining({
          title: "Alaja",
          kind: "Payment out",
          note: "shop fit-out",
          amountMinor: "-200000000",
        }),
      )
      const missing = await readMoneyAccountTransactions(ctx, {
        accountName: "GTBank",
      })
      expect(missing.found).toBe(false)
      expect(missing.answer.summary).toBe(
        "None of your accounts is called GTBank.",
      )
    } finally {
      if (tenantId)
        await db.$transaction(
          async (tx) => {
            const books = await tx.financeBook.findMany({
              where: { tenantId },
              select: { id: true },
            })
            const bookIds = books.map((row) => row.id)
            await tx.financeBillPayment.deleteMany({
              where: { bookId: { in: bookIds } },
            })
            await tx.financeBillLine.deleteMany({
              where: { bookId: { in: bookIds } },
            })
            await tx.financeBill.deleteMany({
              where: { bookId: { in: bookIds } },
            })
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
})
