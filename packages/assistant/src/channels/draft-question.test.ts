import { expect, test } from "bun:test"
import { moneyAccountBankChoices } from "../general/money-account-create"
import {
  CHANNEL_QUESTION_PART,
  type ChannelQuestion,
  channelQuestionSchema,
  savedChannelQuestion,
  telegramQuestionKeyboard,
  whatsAppQuestionControls,
} from "./draft-question"
import { renderWhatsAppFinalReply } from "./render"

const draft = {
  proposalId: "proposal_1",
  revision: 3,
  payloadHash: "a".repeat(64),
}
const banks: ChannelQuestion = {
  draft,
  grid: "bank",
  choices: moneyAccountBankChoices.map((title) => ({
    title,
    text: title,
    ...(title === "Other bank" ? { description: "Type the name" } : {}),
  })),
}
const accounts: ChannelQuestion = {
  draft,
  grid: "account",
  choices: [
    {
      title: "Main bank ··4417",
      text: "Use from account: acc_main",
      description: "₦1,240,000.00",
    },
    {
      title: "Cash till Surulere and the long name",
      text: "Use from account: acc_cash",
      description: "₦96,200.00",
    },
    { title: "POS wallet", text: "Use from account: acc_pos" },
  ],
}
const summary: ChannelQuestion = {
  draft,
  choices: [
    { title: "Add summary", text: "Add summary" },
    { title: "Skip", text: "Skip" },
  ],
}

test("WhatsApp: a few short choices are buttons, banks and accounts are lists", () => {
  expect(whatsAppQuestionControls("outbox_1", summary)).toEqual({
    buttons: [
      { id: "wa-reply:outbox_1:1", title: "Add summary" },
      { id: "wa-reply:outbox_1:2", title: "Skip" },
    ],
  })
  const bank = whatsAppQuestionControls("outbox_1", banks)
  expect(bank && "list" in bank ? bank.list.button : undefined).toBe(
    "Choose bank",
  )
  expect(bank && "list" in bank ? bank.list.rows.length : 0).toBe(9)
  expect(bank && "list" in bank ? bank.list.rows.at(-1) : undefined).toEqual({
    id: "wa-reply:outbox_1:9",
    title: "Other bank",
    description: "Type the name",
  })
  const account = whatsAppQuestionControls("outbox_1", accounts)
  expect(account && "list" in account ? account.list : undefined).toEqual({
    button: "Choose account",
    sectionTitle: "Accounts",
    rows: [
      {
        id: "wa-reply:outbox_1:1",
        title: "Main bank ··4417",
        description: "₦1,240,000.00",
      },
      {
        id: "wa-reply:outbox_1:2",
        title: "Cash till Surulere and…",
        description: "₦96,200.00",
      },
      { id: "wa-reply:outbox_1:3", title: "POS wallet" },
    ],
  })
  // Typed-only questions and unsafe source ids send no controls.
  expect(
    whatsAppQuestionControls("outbox_1", { draft, choices: [] }),
  ).toBeUndefined()
  expect(whatsAppQuestionControls("bad id", summary)).toBeUndefined()
})

test("Telegram: banks in three columns, accounts in two, a pair in one row", () => {
  expect(
    telegramQuestionKeyboard(banks, "ch:").map((row) => row.length),
  ).toEqual([3, 3, 3])
  expect(
    telegramQuestionKeyboard(accounts, "ch:").map((row) => row.length),
  ).toEqual([2, 1])
  expect(telegramQuestionKeyboard(summary, "ch:")).toEqual([
    [
      { text: "Add summary", data: "ch:1" },
      { text: "Skip", data: "ch:2" },
    ],
  ])
})

test("a question is bound to one draft or one receipt and read once from saved parts", () => {
  expect(channelQuestionSchema.safeParse({ choices: [] }).success).toBe(false)
  expect(
    channelQuestionSchema.safeParse({
      draft,
      receipt: { id: "read_1", status: "AWAITING_ACCOUNT", kind: "x" },
      choices: [],
    }).success,
  ).toBe(false)
  const part = { type: CHANNEL_QUESTION_PART, data: summary }
  expect(savedChannelQuestion([{ type: "text", text: "Hi" }, part])).toEqual(
    summary,
  )
  expect(savedChannelQuestion([part, part])).toBeUndefined()
  expect(
    savedChannelQuestion([
      { type: CHANNEL_QUESTION_PART, data: { ...summary, choices: "x" } },
    ]),
  ).toBeUndefined()
})

test("a step question of an unfinished draft is sent as its text, not an app review", () => {
  const reference = { type: "data-general-proposal-reference", data: draft }
  const text = { type: "text", text: "Add a summary?" }
  const asked = renderWhatsAppFinalReply([
    text,
    reference,
    { type: CHANNEL_QUESTION_PART, data: summary },
  ])
  expect(asked.kind).toBe("reply")
  expect(asked.chunks).toEqual(["Add a summary?"])
  // A question about another revision never unlocks the reference.
  expect(
    renderWhatsAppFinalReply([
      text,
      reference,
      {
        type: CHANNEL_QUESTION_PART,
        data: { ...summary, draft: { ...draft, revision: 4 } },
      },
    ]).kind,
  ).toBe("app_review")
  expect(renderWhatsAppFinalReply([text, reference]).kind).toBe("app_review")
})
