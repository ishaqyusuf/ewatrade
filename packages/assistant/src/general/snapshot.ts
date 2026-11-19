import { z } from "zod"
import {
  generalAnswerSchema,
  generalProposalSchema,
  generalStoredPartSchema,
} from "./contracts"
/**
 * The saved-chat shape this app build parses, sent on every assistant request.
 * The server leaves newer fields and actions (money accounts and payments out,
 * 18 Nov 2026) out of conversation reads for installed apps that don't send it,
 * so an older build keeps loading its chats instead of failing to parse them.
 */
export const ASSISTANT_CLIENT_SCHEMA_HEADER = "x-assistant-schema"
export const ASSISTANT_CLIENT_SCHEMA = "20261118"
/** Platform-free GENERAL thread model shared by the dashboard and mobile. */
const textPart = z.object({
  type: z.literal("text"),
  text: z.string().max(16000),
})
export const generalSnapshotSchema = z.object({
  conversation: z.object({ id: z.string(), title: z.string().nullable() }),
  messages: z
    .array(
      z.object({
        id: z.string(),
        role: z.enum(["user", "assistant", "system"]),
        parts: z.array(generalStoredPartSchema),
        createdAt: z.coerce.date().optional(),
      }),
    )
    .max(42),
  responseMessage: z
    .object({
      id: z.string(),
      historical: z.boolean(),
      latestStartId: z.string().optional(),
    })
    .optional(),
  proposals: z.array(generalProposalSchema).max(60),
  /**
   * Saved actions this client cannot show (another client's action, retired
   * version or receipt format). Kept visible so a draft never silently vanishes.
   */
  unavailableProposals: z
    .array(
      z.object({
        id: z.string(),
        status: z.string(),
        reason: z.enum([
          "payload_unavailable",
          "version_unavailable",
          "receipt_unavailable",
          "client_unavailable",
        ]),
      }),
    )
    .max(60)
    .default([]),
  activeRunId: z.string().nullable(),
  allowance: z.object({
    // Deprecated numeric compatibility field; token-only servers mirror remainingTokens.
    remainingRequests: z.number(),
    remainingTokens: z.number(),
    repliesUnlimited: z.boolean().optional(),
    requestLimit: z.number().nullable().optional(),
    tokenLimit: z.number().optional(),
    resetsAt: z.string(),
  }),
  businessName: z.string(),
  storeName: z.string(),
  currencyCode: z.string(),
})
export type GeneralSnapshot = z.infer<typeof generalSnapshotSchema>
export function readGeneralSnapshot(value: unknown) {
  const parsed = generalSnapshotSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
export function generalPlainText(parts: unknown) {
  if (!Array.isArray(parts)) return ""
  return parts
    .flatMap((p) => {
      const parsed = textPart.safeParse(p)
      return parsed.success ? [parsed.data.text] : []
    })
    .join("\n")
}
export function generalAnswers(parts: unknown) {
  if (!Array.isArray(parts)) return []
  return parts.flatMap((part) => {
    if (
      !part ||
      typeof part !== "object" ||
      part.type !== "data-general-answer"
    )
      return []
    const parsed = generalAnswerSchema.safeParse(part.data)
    return parsed.success ? [parsed.data] : []
  })
}
/** Explicit projection: only text/records, never approval credentials or stream parts. */
export function generalSavedSnapshot(data: GeneralSnapshot): GeneralSnapshot {
  return {
    ...data,
    activeRunId: null,
    proposals: data.proposals.map(
      ({ approvalToken: _, ...proposal }) => proposal,
    ),
  }
}
