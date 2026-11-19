import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { ORDER_PAYMENT_METHOD_LABELS } from "@ewatrade/utils/finance-payment-methods"
import {
  type GeneralAnswer,
  activityAmount,
  generalStoredPartSchema,
  moneyAccountActivityDays,
} from "../general/contracts"
import type { ReadRecordOrigin } from "../general/read-record-target"
import { capabilityActionHandoffLink } from "./capability-action-handoff"
import { compactWhatsAppReadPreview } from "./compact-preview"
import {
  type GeneralConversationTarget,
  assistantResponseAppLink,
  conversationAppLink,
} from "./conversation-links"
import { savedChannelQuestion } from "./draft-question"
import { assistantPayoutDraftAppLink } from "./payout-draft-links"
import {
  chunkWhatsAppFormattedReply,
  formatChannelAsOf,
  whatsAppBold,
  whatsAppDataText,
  whatsAppHeading,
  whatsAppLiteralText,
  whatsAppModelText,
} from "./presentation"
import {
  moneyAccountAppLink,
  plannedReportAppLink,
  readRecordAppLink,
} from "./read-record-links"

export const WHATSAPP_RENDER_VERSION = "whatsapp-reply-v5"
export function supportedWhatsAppReplyRenderer(version: string) {
  return [
    "whatsapp-reply-v1",
    "whatsapp-reply-v2",
    "whatsapp-reply-v3",
    "whatsapp-reply-v4",
    WHATSAPP_RENDER_VERSION,
  ].includes(version)
}
// Conservative product limit; current provider/version limits remain a release verification gate.
export const WHATSAPP_REPLY_CHUNK_UNITS = 3000
export const WHATSAPP_REPLY_MAX_CHUNKS = 16
export type WhatsAppRenderedReply = {
  version: typeof WHATSAPP_RENDER_VERSION
  kind: "reply" | "app_review"
  chunks: string[]
}

/** Plain text only. Model/record URLs never become an invented or executable handoff. */
export function whatsAppPlainText(value: string) {
  return [...value]
    .filter((point) => {
      const code = point.codePointAt(0) ?? 0
      return (
        code === 9 ||
        code === 10 ||
        code === 13 ||
        (code >= 32 &&
          code !== 127 &&
          !(code >= 0x202a && code <= 0x202e) &&
          !(code >= 0x2066 && code <= 0x2069))
      )
    })
    .join("")
    .replace(/\[([^\]\n]+)\]\([^\)\n]+\)/g, "$1")
    .replace(/https?:\/\/[^\s<>]+/gi, "[link omitted]")
    .replace(/\bwww\.[^\s<>]+/gi, "[link omitted]")
    .replace(/```[^\n]*\n?/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*|__/g, "")
    .split("\n")
    .flatMap((line) => {
      const trimmed = line.trim()
      if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return [line]
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.trim())
      return cells.every((cell) => /^:?-+:?$/.test(cell))
        ? []
        : [cells.join(" · ")]
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}
type ReadLinkOptions = {
  trustedAppOrigin?: string
  currentScope?: ReadRecordOrigin
  conversation?: GeneralConversationTarget
  messageId?: string
  includeContext?: boolean
  /** The Business time zone for "as of"; UTC is named when unknown. */
  timeZone?: string
}
/** The owner's line: the short summary when the read wrote one, else its detail. */
function ownerLine(answer: GeneralAnswer) {
  return answer.summary ?? answer.detail
}
/** "_shop repairs_", or the literal text when it has formatting marks. */
function italic(value: string) {
  const text = whatsAppDataText(value)
  return /[*_~`\n]/.test(text) ? whatsAppLiteralText(text) : `_${text}_`
}
/** Latest transactions on one account, grouped by day as in Workshop 21m. */
function accountActivityLines(answer: GeneralAnswer) {
  const activity = answer.accountActivity
  if (!activity) return []
  const days = moneyAccountActivityDays(activity)
  return [
    `Balance: ${whatsAppBold(whatsAppDataText(answer.value))}`,
    ...(days.length
      ? days.map((day) =>
          [
            whatsAppBold(day.day),
            ...day.rows.map(
              (row) =>
                `- ${activityAmount(row.amountMinor, activity.currencyCode)} · ${whatsAppLiteralText(whatsAppDataText(row.title))}${row.note ? ` · ${italic(row.note)}` : ""}`,
            ),
          ].join("\n"),
        )
      : ["No transactions yet."]),
    ...(activity.more ? ["Older transactions are on the account page."] : []),
  ]
}
function answerText(answer: GeneralAnswer, options: ReadLinkOptions) {
  const lines = answer.accountActivity
    ? [
        whatsAppHeading(whatsAppDataText(answer.title), "💰"),
        ...accountActivityLines(answer),
      ]
    : [
        whatsAppHeading(whatsAppDataText(answer.title)),
        whatsAppBold(whatsAppDataText(answer.value)),
      ]
  if (answer.accountActivity) {
    // Rows above; the model detail is never repeated.
  } else if (answer.records) {
    lines.push(
      ...answer.records.rows.map(
        (row, i) =>
          `${i + 1}. ${whatsAppLiteralText(whatsAppDataText(row.title))} (${row.type.replace(/_/g, " ")})${row.subtitle ? ` — ${whatsAppLiteralText(whatsAppDataText(row.subtitle))}` : ""}`,
      ),
    )
    if (ownerLine(answer)) lines.push(ownerLine(answer))
    if (answer.records.rows.length) lines.push("Limited page, not a total.")
    if (answer.records.labelsShortened)
      lines.push(
        "Some record labels are shortened; open EwaTrade for the full names.",
      )
  } else if (answer.accounts) {
    lines.push(
      ...answer.accounts.rows.map(
        (row, i) =>
          `${i + 1}. ${row.name} — ${row.balanceMinor !== undefined && answer.accounts?.currencyCode ? formatFinanceMoney(row.balanceMinor, answer.accounts.currencyCode) : row.kind}${row.paused ? " · paused" : ""}${row.defaultMethods ? "" : ` · ${row.methods.map((method) => ORDER_PAYMENT_METHOD_LABELS[method]).join(", ")}`}`,
      ),
    )
    if (ownerLine(answer)) lines.push(ownerLine(answer))
    if (answer.accounts.more)
      lines.push(
        "More accounts are not shown; this page is not a complete list.",
      )
  } else if (ownerLine(answer)) lines.push(ownerLine(answer))
  // The header names the Business and Store, so no scope line (as on Telegram).
  const asOf =
    options.includeContext === false
      ? undefined
      : formatChannelAsOf(answer.asOf, options.timeZone)
  if (asOf) lines.push(`_${asOf}_`)
  if (answer.chatChoices?.length)
    lines.push(
      ...answer.chatChoices.map(
        (choice, index) => `${index + 1}. ${choice.title}`,
      ),
      "Use an option button, or reply to this message with Choice 1 (or another listed choice). Choices expire after 10 minutes.",
    )
  if (answer.target)
    lines.push("Open the saved record in EwaTrade for its full review.")
  const text = whatsAppDataText(lines.join("\n\n"))
  const { trustedAppOrigin, currentScope } = options
  if (!trustedAppOrigin || !currentScope) return text
  const targets = [
    { target: answer.target, prefix: "" },
    ...(answer.records?.rows.map((row, index) => ({
      target: row.target,
      prefix: `${index + 1}. `,
    })) ?? []),
  ]
  const links = targets.flatMap(({ target, prefix }) => {
    const link = readRecordAppLink(target, {
      trustedAppOrigin,
      currentScope,
    })
    return link ? [`${prefix}${link.label}:\n${link.href}`] : []
  })
  const account = moneyAccountAppLink(answer.accountActivity, {
    trustedAppOrigin,
    currentScope,
  })
  if (account) links.push(`${account.label}:\n${account.href}`)
  if (answer.handoff) {
    const handoff = capabilityActionHandoffLink(answer.handoff, {
      trustedAppOrigin,
      currentScope,
    })
    // A planned report also names its app page, beside the same saved chat.
    const report = handoff
      ? plannedReportAppLink(answer.handoff.capabilityId, { trustedAppOrigin })
      : undefined
    if (report) links.push(`${report.label}:\n${report.href}`)
    if (handoff) links.push(`${handoff.label}:\n${handoff.href}`)
  }
  const payout = answer.payoutDraft
  if (
    payout &&
    payout.origin.tenantId === currentScope.tenantId &&
    payout.origin.storeId === currentScope.storeId
  ) {
    const href = assistantPayoutDraftAppLink(payout.draftId, trustedAppOrigin)
    if (href) links.push(`Finish payout in EwaTrade:\n${href}`)
  }
  return links.length ? `${text}\n\n${[...new Set(links)].join("\n")}` : text
}
/** Segment by grapheme and count UTF-16 units conservatively, preserving money, whitespace and emoji. */
export function chunkWhatsAppReply(
  text: string,
  maxUnits = WHATSAPP_REPLY_CHUNK_UNITS,
) {
  if (
    !Number.isInteger(maxUnits) ||
    maxUnits < 64 ||
    maxUnits > WHATSAPP_REPLY_CHUNK_UNITS ||
    text.length > WHATSAPP_REPLY_CHUNK_UNITS * WHATSAPP_REPLY_MAX_CHUNKS
  )
    throw Error("Invalid WhatsApp reply bound.")
  const tokens: string[] = []
  let token = ""
  let whitespace: boolean | undefined
  for (const { segment } of new Intl.Segmenter("en", {
    granularity: "grapheme",
  }).segment(text)) {
    const next = /^[ \t\r\n]+$/u.test(segment)
    if (whitespace !== undefined && next !== whitespace) {
      tokens.push(token)
      token = ""
    }
    whitespace = next
    token += segment
  }
  if (token) tokens.push(token)
  const chunks: string[] = []
  let current = ""
  for (const piece of tokens) {
    if (piece.length > maxUnits) throw Error("Unrenderable WhatsApp token.")
    if (current.length + piece.length > maxUnits) {
      chunks.push(current)
      current = ""
    }
    current += piece
  }
  if (current) chunks.push(current)
  return chunks
}
function savedConversationLink(options: ReadLinkOptions) {
  if (!options.trustedAppOrigin || !options.currentScope) return ""
  const link = conversationAppLink(options.conversation, {
    trustedAppOrigin: options.trustedAppOrigin,
    currentScope: options.currentScope,
  })
  return link
    ? `\n\nSelect the original business and Store shown above.\n${link.label}:\n${link.href}`
    : ""
}
const appReview = (
  scopeLabel?: string,
  options: ReadLinkOptions = {},
): WhatsAppRenderedReply => ({
  version: WHATSAPP_RENDER_VERSION,
  kind: "app_review",
  chunks: [
    `${scopeLabel ? `${scopeLabel}\n\n` : ""}Your full reply is saved in EwaTrade. Open this conversation there to review it.${savedConversationLink(options)}`,
  ],
})
/** Render the committed allowlisted message, never SDK deltas, tool envelopes or approval credentials. */
export function renderWhatsAppFinalReply(
  parts: unknown,
  options: { scopeLabel?: string } & ReadLinkOptions = {},
): WhatsAppRenderedReply {
  const scopeLabel = options.scopeLabel
    ? whatsAppPlainText(options.scopeLabel)
    : undefined
  if (
    options.scopeLabel !== undefined &&
    (!scopeLabel || scopeLabel.length > 500)
  )
    return appReview()
  if (!Array.isArray(parts) || !parts.length || parts.length > 80)
    return appReview(scopeLabel, options)
  const answers: GeneralAnswer[] = []
  const texts: string[] = []
  // A step question of an unfinished draft is plain text with its own controls.
  const question = savedChannelQuestion(parts)
  for (const part of parts) {
    const parsed = generalStoredPartSchema.safeParse(part)
    if (!parsed.success || parsed.data.type === "data-setup-attachment")
      return appReview(scopeLabel, options)
    if (parsed.data.type === "data-channel-question") continue
    if (
      parsed.data.type === "data-general-proposal-reference" &&
      question?.draft?.proposalId === parsed.data.data.proposalId &&
      question.draft.revision === parsed.data.data.revision &&
      question.draft.payloadHash === parsed.data.data.payloadHash
    )
      continue
    // Exact proposal references are server provenance, never plain text or an
    // executable review. The review settlement adapter handles them separately.
    if (parsed.data.type === "data-general-proposal-reference")
      return {
        version: WHATSAPP_RENDER_VERSION,
        kind: "app_review",
        chunks: [
          `${scopeLabel ? `${scopeLabel}\n\n` : ""}Your saved draft needs the complete review in EwaTrade. Open this same chat to review, edit or confirm it.${savedConversationLink(options)}`,
        ],
      }
    if (parsed.data.type === "data-general-answer")
      answers.push(parsed.data.data)
    else texts.push(whatsAppModelText(parsed.data.text))
  }
  const responseLink =
    options.trustedAppOrigin && options.currentScope
      ? assistantResponseAppLink(options.messageId, {
          trustedAppOrigin: options.trustedAppOrigin,
          currentScope: options.currentScope,
          conversation: options.conversation,
        })
      : undefined
  const compact = responseLink
    ? compactWhatsAppReadPreview(answers, options.timeZone)
    : null
  if (compact && responseLink) {
    const content = `${scopeLabel ? `${whatsAppBold(scopeLabel)}\n\n` : ""}${compact}\n\n${responseLink.label}:\n${responseLink.href}`
    // A malformed/oversized name never splits a fact or manufactures a partial URL.
    if (content.length <= WHATSAPP_REPLY_CHUNK_UNITS)
      return {
        version: WHATSAPP_RENDER_VERSION,
        kind: "reply",
        chunks: [content],
      }
    return {
      version: WHATSAPP_RENDER_VERSION,
      kind: "app_review",
      chunks: [
        `${scopeLabel ? `${whatsAppBold(scopeLabel)}\n\n` : ""}Your full response is saved in EwaTrade.\n\n${responseLink.label}:\n${responseLink.href}`,
      ],
    }
  }
  // Server-built facts supersede model narration; all precise money remains authoritative strings.
  const formattedAnswers = answers.map((answer, index) =>
    answerText(answer, {
      ...options,
      includeContext:
        answer.scope !== answers[index + 1]?.scope ||
        answer.asOf !== answers[index + 1]?.asOf,
    }),
  )
  // Ordinary replies carry no saved-chat footer; the full chat link is only
  // sent when the reply itself lives in EwaTrade (app review).
  const body = (answers.length ? formattedAnswers : texts)
    .filter(Boolean)
    .join("\n\n")
  if (
    !body ||
    body.length > WHATSAPP_REPLY_CHUNK_UNITS * WHATSAPP_REPLY_MAX_CHUNKS
  )
    return appReview(scopeLabel, options)
  try {
    const scopePrefix = scopeLabel ? `${whatsAppBold(scopeLabel)}\n\n` : ""
    const pieces = chunkWhatsAppFormattedReply(
      body,
      WHATSAPP_REPLY_CHUNK_UNITS - scopePrefix.length - 12,
    )
    const chunks = pieces.map(
      (piece, index) =>
        `${pieces.length > 1 ? `(${index + 1}/${pieces.length})\n` : ""}${scopePrefix}${piece}`,
    )
    return chunks.length <= WHATSAPP_REPLY_MAX_CHUNKS
      ? { version: WHATSAPP_RENDER_VERSION, kind: "reply", chunks }
      : appReview(scopeLabel, options)
  } catch {
    return appReview(scopeLabel, options)
  }
}
