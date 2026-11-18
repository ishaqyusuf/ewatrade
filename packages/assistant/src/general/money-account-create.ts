import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { z } from "zod"
import { collectedDetailsText } from "./collected-details"
import { receiptSourceSchema } from "./receipt-source"
import { saleFactsFromText } from "./simple-sale"

/** Bank and mobile money (BANK purpose, `mobileMoney`) or a cash drawer. */
export const moneyAccountCreateKinds = ["BANK", "CASH", "MOBILE_MONEY"] as const
export type MoneyAccountCreateKind = (typeof moneyAccountCreateKinds)[number]

/**
 * A new money account and the balance already in it. Optional fields are
 * omitted until used, so older clients keep parsing saved drafts.
 */
export const moneyAccountCreateAction = z
  .object({
    action: z.literal("money_account_create"),
    name: z.string().trim().min(1).max(120).optional(),
    kind: z.enum(moneyAccountCreateKinds).optional(),
    /** Bank, or the mobile money provider. Never set for cash. */
    bankName: z.string().trim().min(1).max(100).optional(),
    /** NUBAN: exactly 10 digits. Shown masked (··5678) everywhere. */
    accountNumber: z
      .string()
      .regex(/^\d{10}$/)
      .optional(),
    /** The owner skipped the number, or a second wrong number left it out. */
    skipNumber: z.boolean().optional(),
    /** Digits in the last wrong number; asked again once. */
    badNumberDigits: z.number().int().min(0).max(40).optional(),
    /** A name already used in the Book, with the existing account's last 4 digits. */
    takenName: z.string().trim().min(1).max(200).optional(),
    takenNumberEnding: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    /** Money in the account now. Zero is allowed and posts nothing. */
    openingBalanceMinor: z
      .number()
      .int()
      .min(0)
      .max(100_000_000_000_000)
      .optional(),
    /**
     * "move 20k to Alaja" → My account: the move offered once this account is
     * added (Workshop 21j). Recorded only after its own review and Confirm.
     */
    thenMove: z
      .object({
        amountMinor: z.number().int().positive().max(100_000_000_000_000),
        fromAccountName: z.string().trim().min(1).max(200).optional(),
        fromMoneyAccountId: z.string().trim().min(1).max(128).optional(),
        note: z.string().trim().min(1).max(400).optional(),
        effectiveAt: z.iso.datetime().optional(),
        /** The move was read from a bank receipt (21r): its balance is asked as "before this". */
        receipt: receiptSourceSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
export type MoneyAccountCreate = z.infer<typeof moneyAccountCreateAction>

export function moneyAccountCreateStep(input: MoneyAccountCreate) {
  if (!input.name) return "name"
  if (!input.kind) return "kind"
  if (input.kind !== "CASH") {
    if (!input.bankName) return "bank"
    if (!input.accountNumber && !input.skipNumber) return "number"
  }
  if (input.openingBalanceMinor === undefined) return "balance"
  return "review"
}

/** "1012345678" → "··5678". */
export function maskAccountNumber(value: string) {
  return `··${value.slice(-4)}`
}

export const moneyAccountKindLabel: Record<MoneyAccountCreateKind, string> = {
  BANK: "Bank",
  CASH: "Cash",
  MOBILE_MONEY: "Mobile money",
}

const banks = [
  ["Access Bank", /^access(?:\s*bank)?$/i],
  ["First Bank", /^(?:first\s*bank|fbn)(?:\s+of\s+nigeria)?$/i],
  ["GTBank", /^(?:gt\s*b(?:ank)?|gtco|guaranty\s+trust(?:\s+bank)?)$/i],
  ["UBA", /^(?:uba|united\s+bank\s+for\s+africa)$/i],
  ["Zenith Bank", /^zenith(?:\s*bank)?$/i],
  ["Fidelity Bank", /^fidelity(?:\s*bank)?$/i],
  ["FCMB", /^(?:fcmb|first\s+city\s+monument\s+bank)$/i],
  ["Union Bank", /^union(?:\s*bank)?$/i],
  ["Sterling Bank", /^sterling(?:\s*bank)?$/i],
  ["Stanbic IBTC", /^stanbic(?:\s*ibtc)?(?:\s*bank)?$/i],
  ["Wema Bank", /^wema(?:\s*bank)?$/i],
  ["Ecobank", /^eco\s*bank$/i],
  ["Polaris Bank", /^polaris(?:\s*bank)?$/i],
  ["Keystone Bank", /^keystone(?:\s*bank)?$/i],
  ["Kuda", /^kuda(?:\s*(?:bank|mfb))?$/i],
] as const
const providers = [
  ["Moniepoint", /^monie\s*point$/i],
  ["Opay", /^o-?\s*pay$/i],
  ["PalmPay", /^palm\s*pay$/i],
] as const

/** A known Nigerian bank or mobile money provider, by its usual names. */
export function knownMoneyProvider(text: string) {
  const value = text.trim().replace(/[.!]+$/, "")
  for (const [name, pattern] of providers)
    if (pattern.test(value)) return { name, mobileMoney: true }
  for (const [name, pattern] of banks)
    if (pattern.test(value)) return { name, mobileMoney: false }
  return undefined
}

/** The choices shown when asking which bank, in Workshop order. */
export const moneyAccountBankChoices = [
  "Access Bank",
  "First Bank",
  "GTBank",
  "UBA",
  "Zenith Bank",
  "Moniepoint",
  "Opay",
  "PalmPay",
  "Other bank",
]

const kindWord = String.raw`(?:bank|cash|money|mobile[\s-]?money|momo|wallet|savings|o-?pay|palm\s?pay|monie\s?point)`
const intentPattern = new RegExp(
  String.raw`^(?:please\s+)?(?:(?:can|could)\s+you\s+|i\s+want\s+to\s+|i'?d\s+like\s+to\s+|help\s+me\s+|let'?s\s+)?(?:create|add|open|set\s*up|make|register|new)\s+(?:(?:a|an|my|new|another|the|one)\s+)*(${kindWord}(?:\s+${kindWord})?)\s+account\b`,
  "i",
)

/** "create bank account", "add my PalmPay account", "create cash account Front desk". */
export function isMoneyAccountCreateIntent(text: string) {
  return intentPattern.test(collectedDetailsText(text).trim())
}

const namePattern = /^[\p{L}\p{N}][\p{L}\p{N} .&’'()/-]{0,119}$/u
const amountPattern =
  /^(?:₦|N|NGN)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?:\s*(?:k|m|thousand|million))?)(?:\s*(?:naira|NGN))?$/i

function amountMinor(text: string) {
  const value = text.trim().replace(/[.!]+$/, "")
  const match = value.match(amountPattern)?.[1]
  return match === undefined
    ? undefined
    : saleFactsFromText(`amount ${match}`).receivedMinor
}

/** A spoken account number: digits with optional spaces or dashes. */
function numberDigits(text: string) {
  const value = text.trim()
  return /^\+?\d[\d\s-]*\d$/.test(value) ? value.replace(/\D/g, "") : undefined
}

/** A 10-digit number, or how many digits a wrong one had. */
function accountNumberFacts(
  digits: string,
  kind: MoneyAccountCreateKind | undefined,
): Partial<MoneyAccountCreate> {
  // Mobile money numbers are usually the phone number without its first 0.
  const value =
    kind !== "BANK" && digits.length === 11 && digits.startsWith("0")
      ? digits.slice(1)
      : digits
  return value.length === 10
    ? { accountNumber: value, badNumberDigits: undefined }
    : { badNumberDigits: value.length }
}

function kindFromWords(words: string) {
  const provider = words
    .split(/\s+(?=\S)/)
    .map((word) => knownMoneyProvider(word))
    .find(Boolean)
  if (provider?.mobileMoney || knownMoneyProvider(words)?.mobileMoney)
    return {
      kind: "MOBILE_MONEY" as const,
      bankName: (provider ?? knownMoneyProvider(words))?.name,
    }
  if (/\b(?:mobile[\s-]?money|momo|wallet)\b/i.test(words))
    return { kind: "MOBILE_MONEY" as const }
  if (/\bcash\b/i.test(words)) return { kind: "CASH" as const }
  if (/\b(?:bank|savings)\b/i.test(words)) return { kind: "BANK" as const }
  return {}
}

/** "balance: 400k"; with `loose`, also "balance 400k". */
function label(words: string, loose: boolean) {
  return new RegExp(
    String.raw`^(?:${words})(?:\s+(?:is|to)\s+|\s*[:=]\s*${loose ? String.raw`|\s+` : ""})(.+)$`,
    "i",
  )
}

/**
 * Labelled corrections: "balance 400k", "number 1012345678", and with `loose`
 * (not while asking for a name or bank) "name Zenith Shop", "bank GTBank".
 */
function labelledFacts(
  part: string,
  kind: MoneyAccountCreateKind | undefined,
  loose = true,
): Partial<MoneyAccountCreate> | undefined {
  const balance = part.match(
    label(
      String.raw`(?:(?:opening|current|starting)\s+)?(?:balance|amount)`,
      true,
    ),
  )?.[1]
  if (balance !== undefined) {
    const minor = amountMinor(balance)
    return minor === undefined ? undefined : { openingBalanceMinor: minor }
  }
  if (
    /^(?:skip(?:\s+(?:the\s+)?number)?|no\s+(?:account\s+)?number)$/i.test(part)
  )
    return {
      skipNumber: true,
      accountNumber: undefined,
      badNumberDigits: undefined,
    }
  const number = part.match(
    label(String.raw`(?:account\s+)?(?:number|no\.|nuban)`, true),
  )?.[1]
  if (number !== undefined) {
    if (/^(?:skip|none|not now)$/i.test(number.trim()))
      return {
        skipNumber: true,
        accountNumber: undefined,
        badNumberDigits: undefined,
      }
    const digits = numberDigits(number)
    return digits ? accountNumberFacts(digits, kind) : undefined
  }
  const bank = part.match(
    label(String.raw`(?:bank|provider)(?:\s+name)?`, loose),
  )?.[1]
  if (bank !== undefined && namePattern.test(bank.trim())) {
    const known = knownMoneyProvider(bank)
    return {
      bankName: known?.name ?? bank.trim(),
      ...(known?.mobileMoney
        ? { kind: "MOBILE_MONEY" as const }
        : known && kind === "MOBILE_MONEY"
          ? { kind: "BANK" as const }
          : {}),
    }
  }
  const name = part.match(
    label(String.raw`(?:account\s+)?name|call\s+it|rename(?:\s+it)?`, loose),
  )?.[1]
  if (name !== undefined && namePattern.test(name.trim()))
    return {
      name: name.trim(),
      takenName: undefined,
      takenNumberEnding: undefined,
    }
  const type = loose
    ? part.match(
        /^(?:type|kind|make\s+it|it'?s|it\s+is)(?:\s+is|\s+to)?\s*[:=]?\s*(?:a\s+)?(bank|cash|mobile[\s-]?money)(?:\s+account)?$/i,
      )?.[1]
    : undefined
  if (type !== undefined) {
    const next = kindFromWords(type).kind
    return next === "CASH"
      ? {
          kind: next,
          bankName: undefined,
          accountNumber: undefined,
          skipNumber: undefined,
          badNumberDigits: undefined,
        }
      : { kind: next }
  }
  return undefined
}

/**
 * Facts from a create request ("add bank account Zenith Main, Zenith Bank,
 * 1012345678, 450k") or a labelled correction. Free parts are name, then bank.
 */
export function moneyAccountFactsFromText(
  input: string,
  current?: Pick<MoneyAccountCreate, "kind">,
): Partial<MoneyAccountCreate> {
  const text = collectedDetailsText(input).trim()
  const facts: Partial<MoneyAccountCreate> = {}
  const intent = text.match(intentPattern)
  let rest = text
  if (intent) {
    Object.assign(facts, kindFromWords(intent[1] ?? ""))
    rest = text
      .slice(intent[0].length)
      .replace(/^\s*[:,–—-]?\s*(?:(?:called|named|for)\s+)?/i, "")
  }
  const kind = facts.kind ?? current?.kind
  const free: string[] = []
  for (const raw of rest.split(/\s*,\s+|\s*;\s*|\s*\n+\s*|\s+-\s+/)) {
    const part = raw.trim().replace(/[.!]+$/, "")
    if (!part) continue
    const labelled = labelledFacts(part, kind, false)
    if (labelled) {
      Object.assign(facts, labelled)
      continue
    }
    const digits = numberDigits(part)
    if (digits && digits.length >= 9 && !/[,.]/.test(part)) {
      Object.assign(facts, accountNumberFacts(digits, kind))
      continue
    }
    const minor = amountMinor(part)
    if (minor !== undefined) {
      facts.openingBalanceMinor = minor
      continue
    }
    const trailing = part.match(/^(.*\S)\s+(\+?\d[\d\s-]{7,}\d)$/)
    const trailingDigits = trailing?.[2]?.replace(/\D/g, "")
    if (trailing?.[1] && trailingDigits && trailingDigits.length >= 9) {
      Object.assign(facts, accountNumberFacts(trailingDigits, kind))
      free.push(trailing[1])
      continue
    }
    free.push(part)
  }
  if (!intent) return facts
  for (const part of free) {
    if (!namePattern.test(part)) continue
    const known = knownMoneyProvider(part)
    if (!facts.name) facts.name = part
    else if (!facts.bankName) {
      facts.bankName = known?.name ?? part
      if (known?.mobileMoney) facts.kind = "MOBILE_MONEY"
      else if (!facts.kind) facts.kind = "BANK"
    }
  }
  if (facts.kind === "CASH") {
    facts.bankName = undefined
    facts.accountNumber = undefined
    facts.badNumberDigits = undefined
  }
  return facts
}

/** Drops undefined keys so stored payloads omit unused optional fields. */
export function compactMoneyAccountCreate(
  input: MoneyAccountCreate,
): MoneyAccountCreate {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as MoneyAccountCreate
}

/**
 * Applies one reply to the current question. Returns the next draft and an
 * optional lead line, or `null` when the text doesn't answer this draft.
 */
export function applyMoneyAccountCreateReply(
  draft: MoneyAccountCreate,
  input: string,
): { draft: MoneyAccountCreate; lead?: string; ask?: string } | null {
  const text = collectedDetailsText(input).trim()
  if (!text) return null
  const step = moneyAccountCreateStep(draft)
  const next = (facts: Partial<MoneyAccountCreate>, lead?: string) => ({
    draft: compactMoneyAccountCreate({ ...draft, ...facts }),
    ...(lead ? { lead } : {}),
  })
  if (step === "name" && draft.takenName && /^new\s+name$/i.test(text))
    return next({ takenName: undefined, takenNumberEnding: undefined })
  // Corrections and one-message facts first; then the bare answer to the question.
  const labelled = labelledFacts(
    text.replace(/[.!]+$/, ""),
    draft.kind,
    step !== "name" && step !== "bank",
  )
  if (labelled) {
    const facts = { ...labelled }
    if (
      facts.badNumberDigits !== undefined &&
      draft.badNumberDigits !== undefined
    )
      return next(
        { badNumberDigits: undefined, skipNumber: true },
        "Still not 10 digits, so the number is left out. Add it later on the account page.",
      )
    return next(facts)
  }
  switch (step) {
    case "name":
      return namePattern.test(text)
        ? next({
            name: text,
            takenName: undefined,
            takenNumberEnding: undefined,
          })
        : null
    case "kind": {
      const kind = kindFromWords(text)
      return kind.kind && /^[\p{L} -]{2,40}$/u.test(text) ? next(kind) : null
    }
    case "bank": {
      if (/^other(?:\s+bank)?$/i.test(text))
        return { draft, ask: "Which bank? Type its name." }
      if (!namePattern.test(text) || text.length > 100) return null
      const known = knownMoneyProvider(text)
      return next({
        bankName: known?.name ?? text,
        ...(known?.mobileMoney
          ? { kind: "MOBILE_MONEY" as const }
          : known && draft.kind === "MOBILE_MONEY"
            ? { kind: "BANK" as const }
            : {}),
      })
    }
    case "number": {
      if (
        /^(?:skip|skip\s+(?:the\s+)?number|no(?:\s+number)?|none|not\s+now)$/i.test(
          text,
        )
      )
        return next({ skipNumber: true, badNumberDigits: undefined })
      const digits = numberDigits(text)
      if (!digits) return null
      const facts = accountNumberFacts(digits, draft.kind)
      if (facts.accountNumber) return next(facts)
      if (draft.badNumberDigits !== undefined)
        return next(
          { badNumberDigits: undefined, skipNumber: true },
          "Still not 10 digits, so the number is left out. Add it later on the account page.",
        )
      return next(facts)
    }
    case "balance": {
      const minor = amountMinor(text)
      return minor === undefined ? null : next({ openingBalanceMinor: minor })
    }
    default:
      return null
  }
}

/** The one question for an unfinished draft, worded as in the Workshop scenes. */
export function moneyAccountCreateQuestion(
  draft: MoneyAccountCreate,
  currencyCode = "NGN",
):
  | {
      question: string
      choices: Array<{ label: string; text: string }>
    }
  | undefined {
  const choice = (label: string) => ({ label, text: label })
  const name = draft.name ?? ""
  const masked = draft.accountNumber
    ? ` ${maskAccountNumber(draft.accountNumber)}`
    : ""
  switch (moneyAccountCreateStep(draft)) {
    case "name":
      if (draft.takenName)
        return {
          question: `You already have ${draft.takenName}${draft.takenNumberEnding ? ` ··${draft.takenNumberEnding}` : ""}. Use a different name for the new one?`,
          choices: [choice("New name"), choice("Cancel")],
        }
      return {
        question:
          draft.kind === "MOBILE_MONEY" && draft.bankName
            ? `What should the ${draft.bankName} account be called? For example, Ada ${draft.bankName}.`
            : "What should the new account be called? For example, Zenith Main.",
        choices: [],
      }
    case "kind":
      return {
        question: `Is ${name} a bank, cash or mobile money account?`,
        choices: ["Bank", "Cash", "Mobile money"].map(choice),
      }
    case "bank":
      return draft.kind === "MOBILE_MONEY"
        ? {
            question: `Which mobile money provider is ${name} with?`,
            choices: ["Moniepoint", "Opay", "PalmPay", "Other bank"].map(
              choice,
            ),
          }
        : {
            question: `Which bank is ${name} with?`,
            choices: moneyAccountBankChoices.map(choice),
          }
    case "number":
      if (draft.badNumberDigits !== undefined)
        return {
          question: `That number has ${draft.badNumberDigits} digit${draft.badNumberDigits === 1 ? "" : "s"}. Account numbers have 10. Send it again, or skip it.`,
          choices: [choice("Skip number")],
        }
      return {
        question:
          draft.kind === "MOBILE_MONEY"
            ? `What's the ${draft.bankName} account number? It's usually your phone number without the first 0.`
            : "What's the 10-digit account number?",
        choices: [choice("Skip number")],
      }
    case "balance":
      // Added from a receipt (21r): the balance before the receipt's money came in.
      if (draft.thenMove?.receipt)
        return {
          question: `How much was in ${draft.thenMove.receipt.account ?? `${name}${masked}`} before this ${formatFinanceMoney(String(draft.thenMove.amountMinor), currencyCode || "NGN")}? Send 0 if it was empty.`,
          choices: [],
        }
      return {
        question:
          draft.kind === "CASH"
            ? `How much cash is at ${name} now? Send 0 if it's empty.`
            : `How much is in ${name}${masked} now? Send 0 if it's empty.`,
        choices: [],
      }
    default:
      return undefined
  }
}

/** One masked line for summaries: "Zenith Main · Zenith Bank ··5678". */
export function moneyAccountCreateLabel(draft: MoneyAccountCreate) {
  if (!draft.name) return "New money account"
  if (draft.kind === "CASH") return `${draft.name} · Cash`
  const bank =
    draft.bankName ?? (draft.kind ? moneyAccountKindLabel[draft.kind] : "")
  return [
    draft.name,
    [bank, draft.accountNumber ? maskAccountNumber(draft.accountNumber) : ""]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join(" · ")
}

/**
 * An editor's fields back into a draft. A blank number keeps the reviewed one
 * (it is only ever shown masked); "skip" clears it. The balance is in major units.
 */
export function moneyAccountCreateFromForm(
  initial: MoneyAccountCreate,
  form: {
    name: string
    kind: MoneyAccountCreateKind
    bankName: string
    accountNumber: string
    balance: string
  },
): { ok: true; payload: MoneyAccountCreate } | { ok: false; error: string } {
  const name = form.name.trim()
  if (!namePattern.test(name)) return { ok: false, error: "Enter a name." }
  const balance = form.balance.trim().replaceAll(",", "")
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(balance))
    return { ok: false, error: "Enter how much is in it now, or 0." }
  const [whole = "0", fraction = ""] = balance.split(".")
  const openingBalanceMinor = Number(
    BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")),
  )
  if (form.kind === "CASH")
    return {
      ok: true,
      payload: compactMoneyAccountCreate({
        action: "money_account_create",
        name,
        kind: "CASH",
        openingBalanceMinor,
        thenMove: initial.thenMove,
      }),
    }
  const bankName = form.bankName.trim()
  if (!bankName || bankName.length > 100)
    return { ok: false, error: "Enter the bank or provider." }
  const typed = form.accountNumber.trim()
  let number: Pick<MoneyAccountCreate, "accountNumber" | "skipNumber"> = {
    accountNumber: initial.accountNumber,
    skipNumber: initial.accountNumber ? undefined : true,
  }
  if (/^skip$/i.test(typed)) number = { skipNumber: true }
  else if (typed) {
    const facts = accountNumberFacts(typed.replace(/\D/g, ""), form.kind)
    if (!facts.accountNumber)
      return { ok: false, error: "Account numbers have 10 digits." }
    number = { accountNumber: facts.accountNumber }
  }
  const known = knownMoneyProvider(bankName)
  return {
    ok: true,
    payload: compactMoneyAccountCreate({
      action: "money_account_create",
      name,
      kind: known?.mobileMoney ? "MOBILE_MONEY" : form.kind,
      bankName: known?.name ?? bankName,
      ...number,
      openingBalanceMinor,
      thenMove: initial.thenMove,
    }),
  }
}

/**
 * After an account added from "move 20k to Alaja" → My account, the move is
 * offered once: "Move ₦20,000.00 from Main bank to Alaja now?" (21j).
 */
export function moneyAccountMoveOffer(
  draft: MoneyAccountCreate,
  currencyCode: string,
  channel = false,
) {
  const move = draft.thenMove
  if (!move || !draft.name) return undefined
  const amount = formatFinanceMoney(
    String(move.amountMinor),
    currencyCode || "NGN",
  )
  const from = move.fromAccountName ? ` from ${move.fromAccountName}` : ""
  return channel
    ? `Move ${amount}${from} to *${draft.name}* now?\n\nReply *Move it*.`
    : `Move ${amount}${from} to ${draft.name} now? Reply Move it.`
}
export const isMoveItReply = (text: string) =>
  /^(?:(?:yes,?\s+)?move\s+it(?:\s+now)?|move\s+(?:the\s+money\s+)?now)[.!]?$/i.test(
    text.trim(),
  )
