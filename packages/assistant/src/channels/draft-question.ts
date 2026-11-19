import { z } from "zod"

/**
 * The controls of one step question on WhatsApp and Telegram (Workshop family
 * 21): bank and account lists, Skip number, Add summary / Skip, Record anyway /
 * Change account and the like. Saved with the question's reply; a tap is only
 * the position of a choice, and it resolves to the choice's saved `text`, the
 * same words the handlers accept when typed. A choice is bound to the exact
 * draft revision (or receipt question) it was asked for, so a tap after the
 * draft changed answers "That choice expired. Nothing was changed."
 */
export const CHANNEL_QUESTION_PART = "data-channel-question" as const
export const CHANNEL_QUESTION_MAX_CHOICES = 10
export const CHANNEL_CHOICE_EXPIRED =
  "That choice expired. Nothing was changed."
export const CHANNEL_CHOICE_CANCELLED = "❌ Cancelled. Nothing was changed."

const plain = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        [...value].every((point) => {
          const code = point.codePointAt(0) ?? 0
          return (
            code >= 32 &&
            code !== 127 &&
            !(code >= 0x202a && code <= 0x202e) &&
            !(code >= 0x2066 && code <= 0x2069)
          )
        }) && !/https?:\/\/|\bwww\./i.test(value),
      "Plain choice text only.",
    )
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
export const channelQuestionChoiceSchema = z
  .object({
    title: plain(60),
    text: plain(300),
    description: plain(72).optional(),
    /** Cancels exactly the bound draft revision (a typed "Cancel" never decides a draft in chat). */
    cancel: z.literal(true).optional(),
  })
  .strict()
export const channelQuestionSchema = z
  .object({
    /** The draft revision the question was asked for. */
    draft: z
      .object({
        proposalId: id,
        revision: z.number().int().positive(),
        payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .strict()
      .optional(),
    /** A receipt question (which amount, add as my account) and the state it was asked in. */
    receipt: z
      .object({
        id,
        status: z.string().min(1).max(32),
        kind: z.string().min(1).max(40),
      })
      .strict()
      .optional(),
    /** A bank list (3 columns on Telegram) or an account list (2 columns). */
    grid: z.enum(["bank", "account"]).optional(),
    choices: z.array(channelQuestionChoiceSchema).max(10),
    /** A typed answer: Telegram ForceReply's input placeholder. */
    placeholder: plain(64).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.draft) !== Boolean(value.receipt), {
    message: "A question is bound to one draft or one receipt.",
  })
export type ChannelQuestion = z.infer<typeof channelQuestionSchema>
export type ChannelQuestionChoice = ChannelQuestion["choices"][number]

/** The single saved question of a committed reply, or undefined. */
export function savedChannelQuestion(parts: unknown) {
  if (!Array.isArray(parts) || parts.length > 80) return
  const rows = parts.flatMap((part: unknown) => {
    if (
      !part ||
      typeof part !== "object" ||
      !("type" in part) ||
      part.type !== CHANNEL_QUESTION_PART ||
      !("data" in part)
    )
      return []
    const parsed = channelQuestionSchema.safeParse(part.data)
    return parsed.success ? [parsed.data] : [null]
  })
  return rows.length === 1 && rows[0] ? rows[0] : undefined
}

/** Shorten on a grapheme boundary with an ellipsis, for provider title limits. */
export function channelChoiceLabel(value: string, max: number) {
  const text = value.replace(/\s+/g, " ").trim()
  const graphemes = [
    ...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text),
  ].map((part) => part.segment)
  if (graphemes.join("").length <= max) return text
  let result = ""
  for (const segment of graphemes) {
    if (result.length + segment.length > max - 1) break
    result += segment
  }
  return `${result.trimEnd()}…`
}

const listButton = { bank: "Choose bank", account: "Choose account" } as const
const listSection = { bank: "Banks", account: "Accounts" } as const

/**
 * WhatsApp: up to three short choices are reply buttons; a bank or account
 * choice, or more than three, is a single-section list (Meta: 10 rows, button
 * ≤20, row title ≤24, description ≤72). IDs carry only the sent message and a
 * position; the saved text is read again when tapped.
 */
export function whatsAppQuestionControls(
  outboxId: string,
  question: ChannelQuestion,
):
  | { buttons: { id: string; title: string }[] }
  | {
      list: {
        button: string
        sectionTitle: string
        rows: { id: string; title: string; description?: string }[]
      }
    }
  | undefined {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(outboxId)) return
  const parsed = channelQuestionSchema.safeParse(question)
  if (!parsed.success || !parsed.data.choices.length) return
  const { choices, grid } = parsed.data
  const rowId = (index: number) => `wa-reply:${outboxId}:${index + 1}`
  if (!grid && choices.length <= 3)
    return {
      buttons: choices.map((choice, index) => ({
        id: rowId(index),
        title: channelChoiceLabel(choice.title, 20),
      })),
    }
  return {
    list: {
      button: grid ? listButton[grid] : "Choose",
      sectionTitle: grid ? listSection[grid] : "Options",
      rows: choices.map((choice, index) => ({
        id: rowId(index),
        title: channelChoiceLabel(choice.title, 24),
        ...(choice.description
          ? { description: channelChoiceLabel(choice.description, 72) }
          : {}),
      })),
    },
  }
}

/** Telegram inline keyboard: banks in 3 columns, accounts in 2, a few short choices in one row. */
export function telegramQuestionKeyboard(
  question: ChannelQuestion,
  prefix: string,
) {
  const parsed = channelQuestionSchema.safeParse(question)
  if (!parsed.success || !parsed.data.choices.length) return []
  const { choices, grid } = parsed.data
  const columns =
    grid === "bank"
      ? 3
      : grid === "account"
        ? 2
        : choices.length <= 3
          ? choices.length
          : 1
  const buttons = choices.map((choice, index) => ({
    text: channelChoiceLabel(choice.title, 64),
    data: `${prefix}${index + 1}`,
  }))
  const rows: (typeof buttons)[] = []
  for (let index = 0; index < buttons.length; index += columns)
    rows.push(buttons.slice(index, index + columns))
  return rows
}
