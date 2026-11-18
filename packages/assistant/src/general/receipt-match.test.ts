import { describe, expect, test } from "bun:test"
import {
  type ReceiptFacts,
  isReceiptSelfName,
  matchReceipt,
  matchReceiptAccount,
  matchReceiptOrder,
  receiptCaptionFacts,
  receiptNameMatches,
  receiptPurpose,
} from "./receipt-match"

const main = {
  id: "main",
  name: "Main bank",
  bankAccountNumber: "0123454417",
  bankAccountHolder: "Mama Ada Provisions",
  bankName: "GTBank",
}
const bisi = {
  id: "bisi",
  name: "Bisi Opay",
  bankAccountNumber: "8100093051",
  bankAccountHolder: "Bisi Ojo",
  bankName: "OPay",
}
const cash = { id: "cash", name: "Cash till Yaba" }
const accounts = [main, bisi, cash]
const orders = [
  {
    id: "o38",
    orderNumber: "S-1038",
    customerName: "Musa Ibrahim",
    customerId: "musa",
    balanceMinor: 6_200_000,
  },
  {
    id: "o39",
    orderNumber: "S-1039",
    customerName: "Chidi Eze",
    customerId: "chidi",
    balanceMinor: 2_450_000,
  },
  {
    id: "o36",
    orderNumber: "S-1036",
    customerName: "Funmi Bello",
    customerId: "funmi-s",
    balanceMinor: 940_000,
  },
]
const categories = ["Transport", "Generator fuel", "Rent", "Salaries"]
const facts = (over: Partial<ReceiptFacts>): ReceiptFacts => ({
  amountMinor: 6_200_000,
  senderName: null,
  senderAccount: null,
  senderBank: null,
  recipientName: "MAMA ADA PROVISIONS",
  recipientAccount: "0123454417",
  recipientBank: "GTBank",
  narration: null,
  caption: null,
  ...over,
})
const match = (over: Partial<ReceiptFacts>) =>
  matchReceipt({
    facts: facts(over),
    accounts,
    orders,
    categoryNames: categories,
  })

describe("receipt names", () => {
  test("word order, extra names and typos", () => {
    expect(receiptNameMatches("IBRAHIM MUSA ABDULLAHI", "Musa Ibrahim")).toBe(
      true,
    )
    expect(receiptNameMatches("chidi", "Chidi Eze")).toBe(true)
    expect(receiptNameMatches("AMAKA EZE", "Chidi Eze")).toBe(false)
    expect(receiptNameMatches("Ibrahim Muza", "Musa Ibrahim")).toBe(false)
    expect(receiptNameMatches("Ibrahiim Musa", "Musa Ibrahim")).toBe(true)
    expect(receiptNameMatches(null, "Musa Ibrahim")).toBe(false)
  })
})

describe("receipt accounts", () => {
  test("full, masked and last-four numbers", () => {
    const side = (account: string) => ({ account, name: null, bank: null })
    expect(matchReceiptAccount(side("0123454417"), accounts)?.id).toBe("main")
    expect(matchReceiptAccount(side("012****417"), accounts)?.id).toBe("main")
    expect(matchReceiptAccount(side("******3051"), accounts)?.id).toBe("bisi")
    expect(matchReceiptAccount(side("9999999999"), accounts)).toBeNull()
    // The bank name printed with the number is not part of it.
    expect(matchReceiptAccount(side("GTBank | 0123454417"), accounts)?.id).toBe(
      "main",
    )
    expect(
      matchReceiptAccount(side("Access Bank | 012****417"), accounts)?.id,
    ).toBe("main")
    expect(matchReceiptAccount(side("9PSB 8100093051"), accounts)?.id).toBe(
      "bisi",
    )
    expect(
      matchReceiptAccount(side("Xpress Bank 012xxxx417"), accounts)?.id,
    ).toBe("main")
  })
  test("never guesses between two accounts with the same digits", () => {
    const twin = {
      ...main,
      id: "twin",
      bankAccountNumber: "7770004417",
      bankAccountHolder: "Tunde Bakare",
      bankName: "UBA",
    }
    expect(
      matchReceiptAccount({ account: "****4417", name: null, bank: null }, [
        main,
        twin,
      ]),
    ).toBeNull()
    expect(
      matchReceiptAccount(
        { account: "****4417", name: "TUNDE BAKARE", bank: "UBA" },
        [main, twin],
      )?.id,
    ).toBe("twin")
  })
  test("holder name with an agreeing bank when no number is printed", () => {
    expect(
      matchReceiptAccount(
        { account: null, name: "BISI OJO", bank: "OPay Digital" },
        accounts,
      )?.id,
    ).toBe("bisi")
    expect(
      matchReceiptAccount(
        { account: null, name: "BISI OJO", bank: "Access" },
        accounts,
      ),
    ).toBeNull()
  })
})

describe("matching a receipt", () => {
  test("19a sender name finds the owing order", () => {
    const outcome = match({ senderName: "MUSA IBRAHIM" })
    expect(outcome).toMatchObject({
      kind: "order_payment",
      reason: "sender",
      excessMinor: 0,
    })
    expect(outcome.kind === "order_payment" && outcome.order.id).toBe("o38")
  })
  test("19b remark names the customer when someone else paid", () => {
    const outcome = match({
      amountMinor: 940_000,
      senderName: "TOLU BELLO",
      narration: "Funmi Bello order",
    })
    expect(outcome).toMatchObject({ kind: "order_payment", reason: "remark" })
    expect(outcome.kind === "order_payment" && outcome.order.id).toBe("o36")
  })
  test("an order number in the remark wins", () => {
    const outcome = match({
      amountMinor: 100_000,
      senderName: "MUSA IBRAHIM",
      narration: "bal S1039",
    })
    expect(outcome.kind === "order_payment" && outcome.order.id).toBe("o39")
  })
  test("19c no match asks, then the typed name finds it", () => {
    expect(
      match({ amountMinor: 2_450_000, senderName: "AMAKA EZE" }),
    ).toMatchObject({ kind: "ask_order" })
    const typed = matchReceiptOrder({
      account: main,
      amountMinor: 2_450_000,
      facts: { narration: null, caption: null, senderName: "AMAKA EZE" },
      orders,
      typed: "chidi",
    })
    expect(typed).toMatchObject({ kind: "order_payment", reason: "typed" })
  })
  test("19d part payment and paying too much", () => {
    expect(
      match({ amountMinor: 4_000_000, senderName: "MUSA IBRAHIM" }),
    ).toMatchObject({
      kind: "order_payment",
      amountMinor: 4_000_000,
      excessMinor: 0,
    })
    expect(
      match({ amountMinor: 3_000_000, senderName: "CHIDI EZE" }),
    ).toMatchObject({
      kind: "order_payment",
      amountMinor: 2_450_000,
      excessMinor: 550_000,
    })
  })
  test("several orders for one customer: exact balance, else choose", () => {
    const two = [
      ...orders,
      {
        id: "o44",
        orderNumber: "S-1044",
        customerName: "Musa Ibrahim",
        customerId: "musa",
        balanceMinor: 1_000_000,
      },
    ]
    const exact = matchReceipt({
      facts: facts({ amountMinor: 1_000_000, senderName: "MUSA IBRAHIM" }),
      accounts,
      orders: two,
      categoryNames: [],
    })
    expect(exact.kind === "order_payment" && exact.order.id).toBe("o44")
    const neither = matchReceipt({
      facts: facts({ amountMinor: 500_000, senderName: "MUSA IBRAHIM" }),
      accounts,
      orders: two,
      categoryNames: [],
    })
    expect(neither).toMatchObject({ kind: "choose_order" })
  })
  test("19e both sides are business accounts: a transfer", () => {
    const outcome = match({
      amountMinor: 18_000_000,
      senderName: "BISI OJO",
      senderAccount: "810****051",
      senderBank: "OPay",
      narration: "today sales",
    })
    expect(outcome).toMatchObject({
      kind: "own_transfer",
      from: { id: "bisi" },
      to: { id: "main" },
    })
  })
  test("19f money out by remark: a payment out with the remark as its type", () => {
    const out = (narration: string) =>
      match({
        amountMinor: 1_500_000,
        senderName: "MAMA ADA PROVISIONS",
        senderAccount: "0123454417",
        recipientName: "IKEDI MOTORS",
        recipientAccount: "2099911111",
        recipientBank: "Zenith",
        narration,
      })
    expect(out("transport goods yaba")).toMatchObject({
      kind: "payment_out",
      from: { id: "main" },
      purpose: { type: "expense", categoryName: "Transport" },
    })
    expect(out("personal use")).toMatchObject({
      kind: "payment_out",
      purpose: { type: "owner_withdrawal" },
    })
    expect(out("misc")).toMatchObject({ kind: "payment_out", purpose: null })
    // No printed recipient keeps the old money-out question.
    expect(
      match({
        amountMinor: 1_500_000,
        senderAccount: "0123454417",
        recipientName: null,
        recipientAccount: null,
        recipientBank: null,
        narration: "misc",
      }),
    ).toMatchObject({ kind: "money_out", account: { id: "main" } })
  })
  test("19h paid into an account that isn't the business's", () => {
    expect(
      match({
        recipientAccount: "0228812000",
        recipientName: "TUNDE BAKARE",
        recipientBank: "GTBank",
      }),
    ).toMatchObject({ kind: "unknown_account" })
  })
  test("19j no amount", () => {
    expect(match({ amountMinor: null })).toMatchObject({ kind: "unreadable" })
  })
})

describe("purpose words", () => {
  test("saved category names win over built-in words", () => {
    expect(receiptPurpose("diesel for gen", ["Generator fuel"])).toEqual({
      type: "expense",
      categoryName: "Generator fuel",
    })
    expect(receiptPurpose("shop rent nov", [])).toEqual({
      type: "expense",
      categoryName: "Rent",
    })
    expect(receiptPurpose("for my upkeep", [])).toEqual({
      type: "owner_withdrawal",
    })
  })
})

describe("outgoing receipts (family 21)", () => {
  const self = ["Mama Ada Provisions", "Ada Okafor", "Bisi Ojo"]
  const zenith = {
    id: "zenith",
    name: "Zenith Main",
    bankAccountNumber: "1012345678",
    bankName: "Zenith Bank",
  }
  const out = (over: Partial<ReceiptFacts>, extra = {}) =>
    matchReceipt({
      facts: facts({
        amountMinor: 2_000_000,
        senderName: "MAMA ADA PROVISIONS",
        senderAccount: "0123454417",
        senderBank: "GTBank",
        recipientName: "ALAJA BABATUNDE",
        recipientAccount: "221****210",
        recipientBank: "Zenith",
        narration: "fuel money",
        ...over,
      }),
      accounts: [...accounts, zenith],
      orders,
      categoryNames: ["Rent"],
      selfNames: self,
      ...extra,
    })

  test("21o a debit to someone outside is a payment out from the matched account", () => {
    // The built-in word only becomes the type when the category is saved (server side).
    expect(out({})).toMatchObject({
      kind: "payment_out",
      from: { id: "main" },
      purpose: { type: "expense", categoryName: "Generator fuel" },
    })
    expect(out({ narration: "misc" })).toMatchObject({ purpose: null })
  })
  test("21o the owner's name with an unsaved number: the one account at that bank", () => {
    expect(
      out({ senderAccount: "0987****21", senderName: "ADA OKAFOR" }),
    ).toMatchObject({ kind: "payment_out", from: { id: "main" } })
    // Two accounts at the bank (or none named): asked later, never guessed.
    expect(
      out({
        senderAccount: null,
        senderName: "ADA OKAFOR",
        senderBank: "Access Bank",
      }),
    ).toMatchObject({ kind: "payment_out", from: null })
  })
  test("21p the caption wins for the paying account", () => {
    expect(out({ caption: "from Bisi Opay, yesterday" })).toMatchObject({
      kind: "payment_out",
      from: { id: "bisi" },
    })
  })
  test("21p a caption purpose sets the type before the narration", () => {
    expect(out({ caption: "personal use" })).toMatchObject({
      purpose: { type: "owner_withdrawal" },
    })
    expect(out({ caption: "shop rent" })).toMatchObject({
      purpose: { type: "expense", categoryName: "Rent" },
    })
  })
  test("21q the recipient's number is one of your accounts: a transfer", () => {
    expect(
      out({
        recipientName: "OKAFOR ADAEZE",
        recipientAccount: "101****678",
        recipientBank: "Zenith",
        narration: "to zenith",
      }),
    ).toMatchObject({
      kind: "own_transfer",
      from: { id: "main" },
      to: { id: "zenith" },
    })
    // Not a transfer: the same receipt as a payment out.
    expect(
      out(
        {
          recipientName: "OKAFOR ADAEZE",
          recipientAccount: "101****678",
          recipientBank: "Zenith",
        },
        { outside: true },
      ),
    ).toMatchObject({ kind: "payment_out", from: { id: "main" } })
  })
  test("21r the owner's name or 'my new …' at an unsaved account asks to add it", () => {
    const palmpay = {
      recipientName: "ADA OKAFOR",
      recipientAccount: "8031234567",
      recipientBank: "PalmPay",
    }
    expect(out(palmpay)).toMatchObject({
      kind: "new_own_account",
      from: { id: "main" },
    })
    expect(
      out({ recipientName: "TOLU ADEYEMI", caption: "my new palmpay" }),
    ).toMatchObject({ kind: "new_own_account" })
    // Someone I paid.
    expect(out(palmpay, { outside: true })).toMatchObject({
      kind: "payment_out",
    })
  })
  test("incoming customer payments still match orders first", () => {
    expect(
      matchReceipt({
        facts: facts({ senderName: "MUSA IBRAHIM", caption: "from Musa" }),
        accounts,
        orders,
        categoryNames: categories,
        selfNames: self,
      }),
    ).toMatchObject({ kind: "order_payment", order: { id: "o38" } })
    // Not the business's account, not sent by the business: ask which account got it.
    expect(
      matchReceipt({
        facts: facts({
          senderName: "MUSA IBRAHIM",
          recipientAccount: "0228812000",
          recipientName: "TUNDE BAKARE",
          caption: "from Musa",
        }),
        accounts,
        orders,
        categoryNames: categories,
        selfNames: self,
      }),
    ).toMatchObject({ kind: "unknown_account" })
  })
  test("21t an unreadable debit says so", () => {
    expect(out({ amountMinor: null })).toEqual({
      kind: "unreadable",
      outgoing: true,
    })
    expect(match({ amountMinor: null })).toEqual({ kind: "unreadable" })
  })
})

describe("receipt captions", () => {
  test("21p summary and date", () => {
    expect(receiptCaptionFacts("for generator diesel, yesterday")).toEqual({
      own: false,
      outside: false,
      date: { kind: "yesterday" },
      summary: "generator diesel",
    })
    expect(receiptCaptionFacts("generator diesel")).toMatchObject({
      summary: "generator diesel",
    })
    expect(receiptCaptionFacts("")).toEqual({ own: false, outside: false })
  })
  test("21s amount and recipient, never a summary", () => {
    expect(receiptCaptionFacts("10k to Alaja")).toEqual({
      own: false,
      outside: false,
      amountMinor: 1_000_000,
      recipientName: "Alaja",
    })
    // Counts that aren't money stay out.
    expect(receiptCaptionFacts("2 bags").amountMinor).toBeUndefined()
  })
  test("21r own and outside", () => {
    expect(receiptCaptionFacts("my new palmpay")).toMatchObject({
      own: true,
      outside: false,
    })
    expect(receiptCaptionFacts("my new palmpay").summary).toBeUndefined()
    expect(receiptCaptionFacts("for my upkeep").own).toBe(false)
    expect(receiptCaptionFacts("someone I paid")).toMatchObject({
      own: false,
      outside: true,
    })
  })
  test("self names need two words", () => {
    expect(isReceiptSelfName("ADA OKAFOR", ["Ada Okafor"])).toBe(true)
    expect(isReceiptSelfName("ADA BELLO", ["Ada"])).toBe(false)
    expect(isReceiptSelfName("ADA", ["Ada Okafor"])).toBe(false)
  })
})
