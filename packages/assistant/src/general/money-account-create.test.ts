import { expect, test } from "bun:test"
import {
  type MoneyAccountCreate,
  applyMoneyAccountCreateReply,
  isMoneyAccountCreateIntent,
  maskAccountNumber,
  moneyAccountCreateAction,
  moneyAccountCreateLabel,
  moneyAccountCreateQuestion,
  moneyAccountCreateStep,
  moneyAccountFactsFromText,
} from "./money-account-create"
import { isSimpleMoneyInIntent, moneyInFactsFromText } from "./simple-money-in"
import { isSimpleTransferIntent } from "./simple-transfer"
import {
  canonicalStatedMoneyDraft,
  statedMoneyFromCanonical,
} from "./stated-money"

const start = (text: string) =>
  moneyAccountCreateAction.parse({
    action: "money_account_create",
    ...moneyAccountFactsFromText(text),
  })
function reply(draft: MoneyAccountCreate, text: string) {
  const result = applyMoneyAccountCreateReply(draft, text)
  if (!result) throw Error(`No answer for ${text}`)
  return result
}

test("create requests are recognised; money-in and transfers keep theirs", () => {
  for (const text of [
    "create bank account",
    "Create money account",
    "add bank account",
    "add bank account Zenith Main, Zenith Bank, 1012345678, 450k",
    "create cash account Front desk",
    "add my PalmPay account",
    "please open a new Opay account",
    "Add mobile money account",
  ]) {
    expect(isMoneyAccountCreateIntent(text)).toBe(true)
    expect(isSimpleMoneyInIntent(text)).toBe(false)
    expect(isSimpleTransferIntent(text)).toBe(false)
  }
  for (const text of [
    "put 20k into Shop cash",
    "add 20k to Zenith account",
    "move 5k from A to B",
    "create a customer",
    "add account",
    "what is in my bank account",
  ])
    expect(isMoneyAccountCreateIntent(text)).toBe(false)
  expect(isSimpleMoneyInIntent("put 20k into Shop cash")).toBe(true)
  expect(moneyInFactsFromText("put 20k into Shop cash")).toMatchObject({
    amountMinor: 2000000,
    accountName: "Shop cash",
  })
  expect(isSimpleTransferIntent("move 5k from A to B")).toBe(true)
})

test("step by step: name → bank → number → balance → review", () => {
  let draft = start("create bank account")
  expect(draft).toEqual({ action: "money_account_create", kind: "BANK" })
  expect(moneyAccountCreateStep(draft)).toBe("name")
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "What should the new account be called? For example, Zenith Main.",
  )
  draft = reply(draft, "Zenith Main").draft
  expect(moneyAccountCreateStep(draft)).toBe("bank")
  const bank = moneyAccountCreateQuestion(draft)
  expect(bank?.question).toBe("Which bank is Zenith Main with?")
  expect(bank?.choices.map((choice) => choice.label)).toContain("Zenith Bank")
  expect(bank?.choices.map((choice) => choice.label)).toContain("Other bank")
  expect(reply(draft, "Other bank")).toEqual({
    draft,
    ask: "Which bank? Type its name.",
  })
  draft = reply(draft, "zenith").draft
  expect(draft.bankName).toBe("Zenith Bank")
  expect(moneyAccountCreateStep(draft)).toBe("number")
  expect(moneyAccountCreateQuestion(draft)).toEqual({
    question: "What's the 10-digit account number?",
    choices: [{ label: "Skip number", text: "Skip number" }],
  })
  draft = reply(draft, "1012345678").draft
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "How much is in Zenith Main ··5678 now? Send 0 if it's empty.",
  )
  draft = reply(draft, "450k").draft
  expect(moneyAccountCreateStep(draft)).toBe("review")
  expect(draft).toEqual({
    action: "money_account_create",
    kind: "BANK",
    name: "Zenith Main",
    bankName: "Zenith Bank",
    accountNumber: "1012345678",
    openingBalanceMinor: 45000000,
  })
  expect(moneyAccountCreateLabel(draft)).toBe(
    "Zenith Main · Zenith Bank ··5678",
  )
  // Edits at review, in a few words.
  expect(reply(draft, "balance 400k").draft.openingBalanceMinor).toBe(40000000)
  expect(reply(draft, "name Zenith Shop").draft.name).toBe("Zenith Shop")
  expect(reply(draft, "bank GTBank").draft.bankName).toBe("GTBank")
})

test("a generic money account asks its kind after the name", () => {
  let draft = start("create money account")
  expect(draft.kind).toBeUndefined()
  draft = reply(draft, "Till 2").draft
  expect(moneyAccountCreateStep(draft)).toBe("kind")
  expect(
    moneyAccountCreateQuestion(draft)?.choices.map((c) => c.label),
  ).toEqual(["Bank", "Cash", "Mobile money"])
  draft = reply(draft, "Cash").draft
  expect(moneyAccountCreateStep(draft)).toBe("balance")
})

test("one message goes straight to review", () => {
  const draft = start(
    "add bank account Zenith Main, Zenith Bank, 1012345678, 450k",
  )
  expect(draft).toEqual({
    action: "money_account_create",
    kind: "BANK",
    name: "Zenith Main",
    bankName: "Zenith Bank",
    accountNumber: "1012345678",
    openingBalanceMinor: 45000000,
  })
  expect(moneyAccountCreateStep(draft)).toBe("review")
  expect(moneyAccountCreateQuestion(draft)).toBeUndefined()
})

test("cash skips bank and number; zero balance is allowed", () => {
  let draft = start("create cash account Front desk")
  expect(draft).toEqual({
    action: "money_account_create",
    kind: "CASH",
    name: "Front desk",
  })
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "How much cash is at Front desk now? Send 0 if it's empty.",
  )
  draft = reply(draft, "15,000").draft
  expect(draft.openingBalanceMinor).toBe(1500000)
  expect(moneyAccountCreateStep(draft)).toBe("review")
  expect(moneyAccountCreateLabel(draft)).toBe("Front desk · Cash")
  const empty = reply(start("create cash account Drawer"), "0").draft
  expect(empty.openingBalanceMinor).toBe(0)
  expect(moneyAccountCreateStep(empty)).toBe("review")
})

test("mobile money is a provider account; phone numbers lose the first 0", () => {
  let draft = start("add my PalmPay account")
  expect(draft).toEqual({
    action: "money_account_create",
    kind: "MOBILE_MONEY",
    bankName: "PalmPay",
  })
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "What should the PalmPay account be called? For example, Ada PalmPay.",
  )
  draft = reply(draft, "Ada PalmPay").draft
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "What's the PalmPay account number? It's usually your phone number without the first 0.",
  )
  expect(reply(draft, "08031234567").draft.accountNumber).toBe("8031234567")
  draft = reply(draft, "8031234567").draft
  draft = reply(draft, "62k").draft
  expect(moneyAccountCreateStep(draft)).toBe("review")
  expect(moneyAccountCreateLabel(draft)).toBe("Ada PalmPay · PalmPay ··4567")
  expect(start("add PalmPay account Ada PalmPay 8031234567")).toEqual({
    action: "money_account_create",
    kind: "MOBILE_MONEY",
    bankName: "PalmPay",
    name: "Ada PalmPay",
    accountNumber: "8031234567",
  })
  // Choosing a provider from the bank list marks the account mobile money.
  const bank = reply(start("create bank account Shop wallet"), "Opay").draft
  expect(bank).toMatchObject({ kind: "MOBILE_MONEY", bankName: "Opay" })
})

test("a wrong number is asked again once, then left out; Skip number works", () => {
  let draft = start("add bank account Zenith Main, Zenith Bank")
  expect(moneyAccountCreateStep(draft)).toBe("number")
  draft = reply(draft, "101234567").draft
  expect(draft.badNumberDigits).toBe(9)
  expect(moneyAccountCreateQuestion(draft)?.question).toBe(
    "That number has 9 digits. Account numbers have 10. Send it again, or skip it.",
  )
  const fixed = reply(draft, "1012345678").draft
  expect(fixed.accountNumber).toBe("1012345678")
  expect(fixed.badNumberDigits).toBeUndefined()
  const again = reply(draft, "10123456")
  expect(again.lead).toBe(
    "Still not 10 digits, so the number is left out. Add it later on the account page.",
  )
  expect(again.draft).toMatchObject({ skipNumber: true })
  expect(again.draft.badNumberDigits).toBeUndefined()
  expect(moneyAccountCreateQuestion(again.draft)?.question).toBe(
    "How much is in Zenith Main now? Send 0 if it's empty.",
  )
  const skipped = reply(draft, "Skip number").draft
  expect(skipped.skipNumber).toBe(true)
  expect(moneyAccountCreateStep(skipped)).toBe("balance")
  expect(
    start("add bank account Zenith Main, Zenith Bank, 101234567, 450k")
      .badNumberDigits,
  ).toBe(9)
})

test("a used name asks for a new one", () => {
  const draft = moneyAccountCreateAction.parse({
    action: "money_account_create",
    kind: "BANK",
    takenName: "Main bank",
    takenNumberEnding: "4417",
  })
  expect(moneyAccountCreateQuestion(draft)).toEqual({
    question:
      "You already have Main bank ··4417. Use a different name for the new one?",
    choices: [
      { label: "New name", text: "New name" },
      { label: "Cancel", text: "Cancel" },
    ],
  })
  const renamed = reply(draft, "New name").draft
  expect(renamed.takenName).toBeUndefined()
  expect(moneyAccountCreateQuestion(renamed)?.question).toBe(
    "What should the new account be called? For example, Zenith Main.",
  )
  expect(reply(draft, "Shop GTBank").draft).toEqual({
    action: "money_account_create",
    kind: "BANK",
    name: "Shop GTBank",
  })
})

test("masking, schema bounds and stated money", () => {
  expect(maskAccountNumber("1012345678")).toBe("··5678")
  expect(
    moneyAccountCreateAction.safeParse({
      action: "money_account_create",
      accountNumber: "101234567",
    }).success,
  ).toBe(false)
  expect(
    moneyAccountCreateAction.safeParse({
      action: "money_account_create",
      openingBalanceMinor: -1,
    }).success,
  ).toBe(false)
  expect(
    canonicalStatedMoneyDraft({
      action: "money_account_create",
      openingBalance: "450,000",
    }),
  ).toEqual({ action: "money_account_create", openingBalanceMinor: 45000000 })
  expect(
    statedMoneyFromCanonical({
      action: "money_account_create",
      openingBalanceMinor: 0,
    }),
  ).toEqual({ action: "money_account_create", openingBalance: "0" })
})

test("editor fields become a draft without exposing or losing the number", async () => {
  const { moneyAccountCreateFromForm } = await import("./money-account-create")
  const initial = moneyAccountCreateAction.parse({
    action: "money_account_create",
    kind: "BANK",
    name: "Zenith Main",
    bankName: "Zenith Bank",
    accountNumber: "1012345678",
    openingBalanceMinor: 45000000,
  })
  const form = {
    name: "Zenith Main",
    kind: "BANK" as const,
    bankName: "Zenith Bank",
    accountNumber: "",
    balance: "400,000",
  }
  expect(moneyAccountCreateFromForm(initial, form)).toEqual({
    ok: true,
    payload: { ...initial, openingBalanceMinor: 40000000 },
  })
  expect(
    moneyAccountCreateFromForm(initial, { ...form, accountNumber: "123" }),
  ).toEqual({ ok: false, error: "Account numbers have 10 digits." })
  expect(
    moneyAccountCreateFromForm(initial, { ...form, accountNumber: "skip" }),
  ).toMatchObject({ ok: true, payload: { skipNumber: true } })
  expect(
    moneyAccountCreateFromForm(initial, { ...form, kind: "CASH" }),
  ).toEqual({
    ok: true,
    payload: {
      action: "money_account_create",
      name: "Zenith Main",
      kind: "CASH",
      openingBalanceMinor: 40000000,
    },
  })
  expect(
    moneyAccountCreateFromForm(initial, { ...form, bankName: "opay" }),
  ).toMatchObject({
    ok: true,
    payload: { kind: "MOBILE_MONEY", bankName: "Opay" },
  })
  expect(
    moneyAccountCreateFromForm(initial, { ...form, balance: "-5" }),
  ).toEqual({ ok: false, error: "Enter how much is in it now, or 0." })
})

test("a move carried from My account is offered once the account is added", async () => {
  const { isMoveItReply, moneyAccountMoveOffer, moneyAccountCreateFromForm } =
    await import("./money-account-create")
  const draft = moneyAccountCreateAction.parse({
    action: "money_account_create",
    name: "Alaja",
    kind: "BANK",
    thenMove: { amountMinor: 2000000, fromAccountName: "Main bank" },
  })
  expect(moneyAccountCreateStep(draft)).toBe("bank")
  expect(moneyAccountMoveOffer(draft, "NGN")).toBe(
    "Move ₦20,000.00 from Main bank to Alaja now? Reply Move it.",
  )
  expect(
    moneyAccountMoveOffer(
      { ...draft, thenMove: { amountMinor: 2000000 } },
      "NGN",
      true,
    ),
  ).toBe("Move ₦20,000.00 to *Alaja* now?\n\nReply *Move it*.")
  expect(
    moneyAccountMoveOffer({ ...draft, thenMove: undefined }, "NGN"),
  ).toBeUndefined()
  for (const text of ["Move it", "move it now", "Yes, move it", "move now"])
    expect(isMoveItReply(text)).toBe(true)
  expect(isMoveItReply("move 20k to Alaja")).toBe(false)
  // Answers and form edits keep the carried move.
  expect(reply(draft, "GTBank").draft.thenMove).toEqual(draft.thenMove)
  const edited = moneyAccountCreateFromForm(draft, {
    name: "Alaja",
    kind: "BANK",
    bankName: "GTBank",
    accountNumber: "skip",
    balance: "0",
  })
  expect(edited.ok && edited.payload.thenMove).toEqual(draft.thenMove)
})
