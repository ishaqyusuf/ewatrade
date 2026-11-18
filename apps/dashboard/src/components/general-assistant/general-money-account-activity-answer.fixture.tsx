import { expect, mock, test } from "bun:test"
import {
  type GeneralAnswer,
  generalMoneyAccountActivityAnswer,
} from "@ewatrade/assistant/general/contracts"
import { renderToStaticMarkup } from "react-dom/server"

mock.module("next/link", () => ({
  default: ({ href, ...props }: { href: string }) => (
    <a href={href} {...props} />
  ),
}))
const { GeneralAnswerCard } = await import("./general-answer-card")

const row = (title: string, amountMinor: string, kind?: string) => ({
  title,
  ...(kind ? { kind } : {}),
  effectiveAt: "2026-11-18T07:43:00.000Z",
  amountMinor,
})
const answer: GeneralAnswer = generalMoneyAccountActivityAnswer({
  accountId: "main",
  bookId: "book",
  account: "Main bank ··4417",
  currencyCode: "NGN",
  timeZone: "Africa/Lagos",
  balanceMinor: "123000000",
  rows: [
    row("Alaja", "-2000000", "Payment out"),
    row("From Cash till Yaba", "1000000", "Transfer"),
    row("Musa Ibrahim", "6200000"),
    row("Transport", "-1500000"),
    row("From Bisi Opay", "18000000"),
  ],
  more: true,
  origin: { tenantId: "tenant", storeId: "store" },
})

test("an account's latest transactions preview three rows and link the account page", () => {
  const html = renderToStaticMarkup(<GeneralAnswerCard answer={answer} />)
  expect(html).toContain("Main bank ··4417")
  expect(html).toContain("₦1,230,000.00")
  expect(html).toContain("Balance now")
  for (const text of ["Alaja", "−₦20,000.00", "+₦10,000.00", "Musa Ibrahim"])
    expect(html).toContain(text)
  // Three in the app; the rest are on the account page.
  expect(html).not.toContain("Transport")
  expect(html).toContain("View all transactions")
  expect(html).toContain('href="/finance/accounts?financeAccountId=main"')
})
