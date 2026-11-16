import { randomUUID } from "node:crypto"
import { z } from "zod"
import { generalConversationWhere } from "../assistant-general"
import { resolveAssistantWhatsAppConversation } from "../assistant-whatsapp/conversations"
import { AssistantWhatsAppError } from "../assistant-whatsapp/authority"
import { isConnectedBankingEnabledForTenant } from "../connected-banking-launch-gate"
import type { DbClient } from "../types"
import {
  CONNECTED_BANKING_FINANCE_ROLES,
  type ConnectedBankingActor,
  assertConnectedBankingRole,
} from "./access"
import { ConnectedBankingDomainError } from "./errors"

const draftLifetimeMs = 30 * 60_000
const scopeLabel = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !/[\p{Cc}\p{Cf}]/u.test(value) &&
        !/\d{8,}/.test(value.replace(/[\s.-]/g, "")) &&
        !/(?:https?:\/\/|\b(?:api\s*key|secret\s*key|password|otp|pin|verification code|account\s*(?:number|no\.?))\b)/iu.test(
          value,
        ),
      "Keep bank account numbers and codes in the payout form.",
    )
const assistantPayoutFactsSchema = z
  .object({
    amountMinor: z.string().regex(/^[1-9]\d{0,17}$/),
    payee: scopeLabel(120).optional(),
    purpose: scopeLabel(160).optional(),
  })
  .strict()

type AssistantPayoutScope = ConnectedBankingActor & { storeId: string }

function unavailable() {
  return new ConnectedBankingDomainError(
    "NOT_FOUND",
    "This payout draft expired or is unavailable in your current workspace.",
  )
}

function assertDraftEnabled(scope: AssistantPayoutScope) {
  if (
    process.env.CONNECTED_BANKING_ASSISTANT_DRAFTS_ENABLED !== "true" ||
    !isConnectedBankingEnabledForTenant(scope.tenantId)
  )
    throw unavailable()
  assertConnectedBankingRole(scope, CONNECTED_BANKING_FINANCE_ROLES)
}

function conversationScope(scope: AssistantPayoutScope) {
  return {
    ...generalConversationWhere({ ...scope, userId: scope.actorUserId }),
    store: { status: "ACTIVE" as const },
    tenant: {
      isActive: true,
      dataClassification: "LIVE" as const,
      qaPurgeStartedAt: null,
      users: {
        some: {
          userId: scope.actorUserId,
          status: "ACTIVE" as const,
          role: { in: [...CONNECTED_BANKING_FINANCE_ROLES] },
        },
      },
    },
  }
}

export async function saveAssistantPayoutDraft(
  db: DbClient,
  scope: AssistantPayoutScope,
  input: z.input<typeof assistantPayoutFactsSchema> & {
    conversationId: string
    whatsAppBindingId?: string
    clientIntentId?: string
  },
) {
  assertDraftEnabled(scope)
  const { conversationId, whatsAppBindingId, clientIntentId, ...raw } = input
  const facts = assistantPayoutFactsSchema.safeParse(raw)
  if (!facts.success)
    throw new ConnectedBankingDomainError(
      "BAD_REQUEST",
      "Use a valid naira amount and a short payee or purpose. Enter bank details in the payout form.",
    )
  const conversation = await db.assistantConversation.findFirst({
    where: { id: conversationId, ...conversationScope(scope) },
    select: { id: true },
  })
  if (!conversation) throw unavailable()
  const values = {
    conversationId: conversation.id,
    whatsAppBindingId: whatsAppBindingId ?? null,
    clientIntentId: clientIntentId ?? `assistant-payout-${randomUUID()}`,
    amountMinor: BigInt(facts.data.amountMinor),
    payee: facts.data.payee ?? null,
    purpose: facts.data.purpose ?? null,
  }
  const draft = await db.assistantPayoutDraft.upsert({
    where: { clientIntentId: values.clientIntentId },
    create: { ...values, expiresAt: new Date(Date.now() + draftLifetimeMs) },
    update: {},
    select: {
      id: true,
      conversationId: true,
      whatsAppBindingId: true,
      amountMinor: true,
      payee: true,
      purpose: true,
      expiresAt: true,
    },
  })
  if (
    draft.conversationId !== values.conversationId ||
    draft.whatsAppBindingId !== values.whatsAppBindingId ||
    draft.amountMinor !== values.amountMinor ||
    draft.payee !== values.payee ||
    draft.purpose !== values.purpose
  )
    throw new ConnectedBankingDomainError(
      "STALE_CONNECTION",
      "This assistant request already has a different payout draft. Start a new request.",
    )
  if (draft.expiresAt <= new Date()) throw unavailable()
  return { draftId: draft.id }
}

/** An opaque ID is a locator. Rechecking the original conversation and
 * linked source makes a forwarded link useless to any other person or Store. */
export async function readAssistantPayoutDraft(
  db: DbClient,
  scope: AssistantPayoutScope,
  draftId: string,
) {
  assertDraftEnabled(scope)
  const draft = await db.assistantPayoutDraft.findFirst({
    where: {
      id: draftId,
      expiresAt: { gt: new Date() },
      conversation: conversationScope(scope),
    },
    select: {
      id: true,
      clientIntentId: true,
      amountMinor: true,
      payee: true,
      purpose: true,
      expiresAt: true,
      conversationId: true,
      whatsAppBinding: {
        select: {
          id: true,
          grantId: true,
          identityGeneration: true,
          grantGeneration: true,
          selectionGeneration: true,
          identity: { select: { phoneNumberId: true, senderId: true } },
        },
      },
    },
  })
  if (!draft) throw unavailable()
  if (draft.whatsAppBinding) {
    const binding = draft.whatsAppBinding
    try {
      const current = await resolveAssistantWhatsAppConversation(db, {
        kind: "linked_whatsapp",
        bindingId: binding.id,
        grantId: binding.grantId,
        identityGeneration: binding.identityGeneration,
        grantGeneration: binding.grantGeneration,
        selectionGeneration: binding.selectionGeneration,
        ...binding.identity,
      })
      if (
        current.conversation.id !== draft.conversationId ||
        current.scope.userId !== scope.actorUserId ||
        current.scope.tenantId !== scope.tenantId ||
        current.scope.storeId !== scope.storeId
      )
        throw unavailable()
    } catch (error) {
      if (error instanceof AssistantWhatsAppError) throw unavailable()
      throw error
    }
  }
  return draft
}

export async function getAssistantPayoutDraft(
  db: DbClient,
  scope: AssistantPayoutScope,
  draftId: string,
) {
  const draft = await readAssistantPayoutDraft(db, scope, draftId)
  const payout = await db.connectedBankPayout.findUnique({
    where: {
      tenantId_createdByUserId_clientIntentId: {
        tenantId: scope.tenantId,
        createdByUserId: scope.actorUserId,
        clientIntentId: draft.clientIntentId,
      },
    },
    select: { id: true, connectionId: true },
  })
  return {
    draftId: draft.id,
    amountMinor: draft.amountMinor.toString(),
    payee: draft.payee,
    purpose: draft.purpose,
    expiresAt: draft.expiresAt,
    payout,
  }
}
