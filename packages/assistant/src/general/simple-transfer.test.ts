import { expect, test } from "bun:test"
import {
  isAddSummaryReply,
  isSimpleTransferIntent,
  isSkipSummaryReply,
  simpleTransferAction,
  simpleTransferQuestion,
  simpleTransferStep,
  transferFactsFromText,
} from "./simple-transfer"
test("exact short transfer captions and minor units", () => {
  for (const [caption, amount, from, to] of [
    [
      "move 5k from Shop cash to Ishaq PalmPay",
      500000,
      "Shop cash",
      "Ishaq PalmPay",
    ],
    [
      "transferred ₦1,250.50 from cash to palmpay 02 account",
      125050,
      "cash",
      "palmpay 02",
    ],
    [
      "transfer 20 thousand from Bank to Shop cash",
      2000000,
      "Bank",
      "Shop cash",
    ],
  ] as const) {
    expect(isSimpleTransferIntent(caption)).toBe(true)
    expect(transferFactsFromText(caption)).toMatchObject({
      amountMinor: amount,
      fromAccountName: from,
      toAccountName: to,
    })
  }
})
test("collect missing facts without fake account or note", () => {
  const draft = simpleTransferAction.parse({ action: "money_transfer_simple" })
  expect(simpleTransferStep(draft)).toBe("amount")
  expect(draft.attachmentIds).toEqual([])
  expect(draft.note).toBe("")
  expect(simpleTransferStep({ ...draft, amountMinor: 500000 })).toBe("from")
  expect(
    simpleTransferStep({
      ...draft,
      amountMinor: 500000,
      fromMoneyAccountId: "cash",
    }),
  ).toBe("to")
  expect(
    simpleTransferStep({
      ...draft,
      amountMinor: 500000,
      fromMoneyAccountId: "cash",
      newToAccount: { name: "New bank", kind: "BANK" },
    }),
  ).toBe("review")
  for (const amountMinor of [0, -1, 0.1, 100_000_000_000_001])
    expect(
      simpleTransferAction.safeParse({ ...draft, amountMinor }).success,
    ).toBe(false)
  expect(
    simpleTransferAction.safeParse({ ...draft, extractedImageAmount: 500000 })
      .success,
  ).toBe(false)
})
test("other financial and future transfers keep their own workflow", () => {
  for (const s of [
    "move stock from Shop to farm",
    "transfer loan payment",
    "move 5k tomorrow",
    "order 5k paid to bank",
    "spent 5k on feed",
    "move 5k from cash to bank with 200 fees",
    "transfer 20k with currency conversion",
  ])
    expect(isSimpleTransferIntent(s)).toBe(false)
  expect(
    transferFactsFromText("amount 2k note: transport savings"),
  ).toMatchObject({ amountMinor: 200000, note: "transport savings" })
})
test("'for XYZ' is the summary; note: and summary corrections still work", () => {
  expect(
    transferFactsFromText("move 10k from Cash till Yaba to Main bank for XYZ"),
  ).toEqual({
    amountMinor: 1000000,
    fromAccountName: "Cash till Yaba",
    toAccountName: "Main bank",
    note: "XYZ",
  })
  expect(
    transferFactsFromText(
      "move 50k from POS wallet to Main bank for end of day sweep yesterday",
    ),
  ).toMatchObject({ toAccountName: "Main bank", note: "end of day sweep" })
  expect(transferFactsFromText("summary rent")).toEqual({ note: "rent" })
  expect(transferFactsFromText("note: float")).toEqual({ note: "float" })
  expect(transferFactsFromText("no summary")).toEqual({ note: "" })
  expect(
    transferFactsFromText("move 5k from Shop cash to Main bank this morning"),
  ).toMatchObject({ fromAccountName: "Shop cash", toAccountName: "Main bank" })
})

test("a complete move asks once for a summary: Add summary or Skip", () => {
  const complete = simpleTransferAction.parse({
    action: "money_transfer_simple",
    amountMinor: 5000000,
    fromMoneyAccountId: "pos",
    toMoneyAccountId: "main",
  })
  expect(simpleTransferStep(complete)).toBe("review")
  const asked = { ...complete, summaryPrompt: "ask" as const }
  expect(simpleTransferStep(asked)).toBe("summary")
  expect(simpleTransferQuestion(asked, { currencyCode: "NGN" })).toEqual({
    question: "Add a summary?",
    choices: [
      { label: "Add summary", text: "Add summary" },
      { label: "Skip", text: "Skip" },
    ],
  })
  expect(
    simpleTransferQuestion(asked, { currencyCode: "NGN", channel: true })
      ?.question,
  ).toContain("A few words on what the ₦50,000.00 is for.")
  expect(
    simpleTransferQuestion(
      { ...complete, summaryPrompt: "adding" },
      { currencyCode: "NGN" },
    )?.question,
  ).toBe("Send the summary, like rent or end of day.")
  // A summary answers it.
  expect(simpleTransferStep({ ...asked, note: "XYZ" })).toBe("review")
  for (const reply of ["Add summary", "add a summary"])
    expect(isAddSummaryReply(reply)).toBe(true)
  for (const reply of ["Skip", "skip it", "no summary", "No"])
    expect(isSkipSummaryReply(reply)).toBe(true)
  expect(isSkipSummaryReply("end of day")).toBe(false)
  // Unused, the field is absent so older apps keep parsing the draft.
  expect("summaryPrompt" in complete).toBe(false)
})
