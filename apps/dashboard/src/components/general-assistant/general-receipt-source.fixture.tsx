import { expect, mock, test } from "bun:test"
import type {
  GeneralProposal,
  MoneyAccountCreate,
  PaymentOut,
  SimpleTransfer,
} from "@ewatrade/assistant/general/contracts"
import { renderToStaticMarkup } from "react-dom/server"

mock.module("./general-product-picture", () => ({
  GeneralProductPicture: () => null,
}))
mock.module("@/trpc/client", () => ({
  useTRPC: () => ({
    assistant: {
      paymentOutOptions: {
        queryOptions: () => ({ queryKey: ["paymentOutOptions"] }),
      },
      simpleTransferOptions: {
        queryOptions: () => ({ queryKey: ["simpleTransferOptions"] }),
      },
    },
  }),
}))
mock.module("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined }),
}))
const { GeneralProposalCard } = await import("./general-proposal-card")
const { GeneralPaymentOutEditor } = await import("./general-payment-out-editor")
const { GeneralMoneyAccountEditor } = await import(
  "./general-money-account-editor"
)
const { GeneralSimpleTransferEditor } = await import(
  "./general-simple-transfer-editor"
)
const { draftReceipt, receiptSourceNote } = await import(
  "./general-receipt-source"
)

const thumb = (id: string) => `/api/assistant/attachments/${id}/content`
const now = new Date()
const yesterday = new Date(now.getTime() - 24 * 3_600_000).toISOString()
const later = new Date(now.getTime() + 30 * 60_000).toISOString()
const noop = () => {}

const paymentOut = (payload: Partial<PaymentOut> = {}) =>
  ({
    action: "money_payment_out",
    amountMinor: 2_000_000,
    recipientName: "Alaja Babatunde",
    fromAccountName: "Main bank",
    fromMoneyAccountId: "acc_main",
    effectiveAt: now.toISOString(),
    receipt: { attachmentId: "att_r1", account: "Zenith ··2210" },
    ...payload,
  }) as PaymentOut
const transfer = (payload: Partial<SimpleTransfer> = {}) =>
  ({
    action: "money_transfer_simple",
    amountMinor: 10_000_000,
    fromAccountName: "Main bank",
    fromMoneyAccountId: "acc_main",
    toAccountName: "Zenith Main",
    toMoneyAccountId: "acc_zen",
    effectiveAt: now.toISOString(),
    attachmentIds: [],
    receipt: {
      attachmentId: "att_r2",
      party: "OKAFOR ADAEZE",
      account: "Zenith ··5678",
    },
    ...payload,
  }) as SimpleTransfer
const accountCreate = (payload: Partial<MoneyAccountCreate> = {}) =>
  ({
    action: "money_account_create",
    name: "Ada PalmPay",
    kind: "MOBILE_MONEY",
    bankName: "PalmPay",
    openingBalanceMinor: 3_200_000,
    thenMove: {
      amountMinor: 3_000_000,
      fromAccountName: "Main bank",
      effectiveAt: now.toISOString(),
      receipt: { attachmentId: "att_r3" },
    },
    ...payload,
  }) as MoneyAccountCreate
const proposal = (
  payload: GeneralProposal["payload"],
  fields: Partial<GeneralProposal> = {},
) =>
  ({
    id: "p1",
    revision: 1,
    payload,
    status: "PENDING",
    expiresAt: later,
    receipt: null,
    review: ["Paid out"],
    choices: [],
    approvalToken: "t",
    ...fields,
  }) as GeneralProposal
const presented = {
  summary: {
    party: "Payment out · Alaja Babatunde",
    amount: "₦20,000.00",
    amountLabel: "Paid out",
  },
  facts: [{ label: "Date", value: "Yesterday" }],
} as GeneralProposal["presentation"]
const card = (value: GeneralProposal) =>
  renderToStaticMarkup(
    <GeneralProposalCard
      proposal={value}
      currencyCode="NGN"
      disabled={false}
      onConfirm={noop}
      onCancel={noop}
      onEdit={noop}
      onReply={noop}
    />,
  )

test("only receipt drafts name their receipt and its date", () => {
  expect(draftReceipt(paymentOut())?.receipt.attachmentId).toBe("att_r1")
  expect(draftReceipt(transfer())?.receipt.attachmentId).toBe("att_r2")
  expect(draftReceipt(accountCreate())).toEqual({
    receipt: { attachmentId: "att_r3" },
    effectiveAt: now.toISOString(),
  })
  expect(draftReceipt(paymentOut({ receipt: undefined }))).toBeNull()
  expect(draftReceipt(accountCreate({ thenMove: undefined }))).toBeNull()
})

test("the receipt's own time shows only when the caption moved the day", () => {
  const at = new Date("2026-11-18T12:00:00.000Z")
  const printed = "2026-11-18T07:42:00.000Z"
  expect(
    receiptSourceNote(
      { attachmentId: "a", caption: true, receiptAt: printed },
      "2026-11-17T09:00:00.000Z",
      "Africa/Lagos",
      at,
    ),
  ).toEqual({
    source: "Read from the receipt and your caption.",
    receiptSays: "Receipt says Today, 8:42 am",
  })
  expect(
    receiptSourceNote({ attachmentId: "a" }, printed, "Africa/Lagos", at),
  ).toEqual({ source: "Read from the receipt.", receiptSays: undefined })
})

test("a payment out review shows the receipt image, its time and its source", () => {
  const html = card(
    proposal(
      paymentOut({
        effectiveAt: yesterday,
        receipt: {
          attachmentId: "att_r1",
          caption: true,
          receiptAt: now.toISOString(),
        },
      }),
      { presentation: presented },
    ),
  )
  expect(html).toContain(thumb("att_r1"))
  expect(html).toContain("Receipt says Today, ")
  expect(html).toContain("Read from the receipt and your caption.")
})

test("a review without a moved day shows the source but no receipt time", () => {
  const html = card(proposal(paymentOut(), { presentation: presented }))
  expect(html).toContain(thumb("att_r1"))
  expect(html).toContain("Read from the receipt.")
  expect(html).not.toContain("Receipt says")
  // Review lines carry their own source line; only the image is added.
  const lines = card(proposal(paymentOut()))
  expect(lines).toContain(thumb("att_r1"))
  expect(lines).not.toContain("Read from the receipt.")
  const typed = card(proposal(paymentOut({ receipt: undefined })))
  expect(typed).not.toContain("/api/assistant/attachments/")
})

test("a transfer read from a receipt shows the image, the printed party and the source", () => {
  const html = card(
    proposal(
      transfer({
        effectiveAt: yesterday,
        receipt: {
          attachmentId: "att_r2",
          party: "OKAFOR ADAEZE",
          account: "Zenith ··5678",
          receiptAt: now.toISOString(),
        },
      }),
    ),
  )
  const at = (text: string) => html.indexOf(text)
  expect(html).toContain(thumb("att_r2"))
  expect(html).toContain("OKAFOR ADAEZE at Zenith ··5678")
  expect(at("Yesterday · by you")).toBeGreaterThan(-1)
  expect(at("Yesterday · by you")).toBeLessThan(at("Receipt says Today, "))
  expect(at("Receipt says Today, ")).toBeLessThan(at("Read from the receipt."))
})

test("a new account added from a receipt shows the receipt image and source", () => {
  const html = card(proposal(accountCreate()))
  expect(html).toContain(thumb("att_r3"))
})

test("editors show the receipt image without a Remove, and its time under the date", () => {
  const out = renderToStaticMarkup(
    <GeneralPaymentOutEditor
      initial={paymentOut({
        effectiveAt: yesterday,
        receipt: {
          attachmentId: "att_r1",
          caption: true,
          receiptAt: now.toISOString(),
        },
      })}
      disabled={false}
      onSave={noop}
      onCancel={noop}
    />,
  )
  expect(out).toContain(thumb("att_r1"))
  expect(out).toContain("Receipt says Today, ")
  expect(out).toContain("Read from the receipt and your caption.")
  const move = renderToStaticMarkup(
    <GeneralSimpleTransferEditor
      initial={transfer()}
      disabled={false}
      onSave={noop}
      onCancel={noop}
    />,
  )
  expect(move).toContain(thumb("att_r2"))
  expect(move).toContain("Read from the receipt.")
  expect(move).not.toContain('aria-label="Remove receipt"')
  const account = renderToStaticMarkup(
    <GeneralMoneyAccountEditor
      initial={accountCreate()}
      disabled={false}
      onSave={noop}
      onCancel={noop}
    />,
  )
  expect(account).toContain(thumb("att_r3"))
  expect(account).toContain("Read from the receipt.")
  const typed = renderToStaticMarkup(
    <GeneralPaymentOutEditor
      initial={paymentOut({ receipt: undefined })}
      disabled={false}
      onSave={noop}
      onCancel={noop}
    />,
  )
  expect(typed).not.toContain("Read from the receipt")
})
