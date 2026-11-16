"use client"

import { ConnectedPayoutRecipientFields } from "@/components/connected-banking/connected-payout-recipient-fields"
import { useConnectBankNavigation } from "@/components/connected-banking/use-connected-banking"
import { FormFeedback } from "@/components/forms/form-feedback"
import type { AssistantFinancePayoutDraft } from "@/hooks/use-assistant-payout-draft"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import type { ConnectedMoneyPayout } from "./connected-money-review"

type PrepareInput = RouterInputs["connectedBanking"]["payout"]["prepare"]
type PayoutDetails = Pick<PrepareInput, "amountMinor" | "narration"> & {
  finance: NonNullable<PrepareInput["finance"]>
}
const emptyRecipient = { bankCode: "", accountNumber: "" }

export function useConnectedFinancePayout(
  bookId: string,
  sourceAccountId: string | null | undefined,
  enabled = true,
  assistantDraft?: AssistantFinancePayoutDraft,
) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const navigate = useConnectBankNavigation()
  const active = enabled && Boolean(sourceAccountId)
  const sources = useQuery(
    trpc.connectedBanking.finance.sources.queryOptions(
      { bookId },
      { enabled: active, retry: false },
    ),
  )
  const currentLink = active
    ? (sources.data?.find((row) => row.accountId === sourceAccountId) ?? null)
    : null
  const linked =
    assistantDraft && currentLink?.connectionId !== assistantDraft.connectionId
      ? null
      : currentLink
  const scope = linked
    ? `${bookId}:${sourceAccountId}:${linked.connectionId}:${linked.connectionVersion}:${linked.mappingRevision}`
    : ""
  const activeScope = useRef(scope)
  activeScope.current = scope
  const [draft, setDraft] = useState<{
    scope: string
    recipient: typeof emptyRecipient
  } | null>(null)
  const recipient = draft?.scope === scope ? draft.recipient : emptyRecipient
  const [review, setReview] = useState<ConnectedMoneyPayout | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  const intent = useRef<{ signature: string; id: string } | null>(null)
  useEffect(() => () => inFlight.current?.abort(), [])

  const ready =
    (!active && !assistantDraft) ||
    (sources.isSuccess &&
      ((!linked && !assistantDraft) ||
        (linked?.canSend === true &&
          Boolean(recipient.bankCode) &&
          /^\d{10}$/.test(recipient.accountNumber))))

  async function prepare(details: PayoutDetails) {
    if (
      !linked ||
      !ready ||
      inFlight.current ||
      details.finance.bookId !== bookId ||
      details.finance.accountId !== sourceAccountId
    )
      return false
    const payload = {
      ...details,
      ...recipient,
      connectionId: linked.connectionId,
      connectionVersion: linked.connectionVersion,
      ...(assistantDraft ? { assistantDraftId: assistantDraft.draftId } : {}),
    }
    const signature = JSON.stringify([scope, payload])
    if (intent.current?.signature !== signature)
      intent.current = { signature, id: crypto.randomUUID() }
    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const current = () =>
      !controller.signal.aborted &&
      generation === getDataCacheGeneration() &&
      activeScope.current === scope
    inFlight.current = controller
    setError(null)
    setPending(true)
    try {
      const result = await client.connectedBanking.payout.prepare.mutate(
        { ...payload, clientIntentId: intent.current.id },
        { signal: controller.signal },
      )
      if (!current()) return false
      if (result.expired) {
        intent.current = null
        setError("The payout review expired. Review the payment again.")
        return false
      }
      setReview(result)
      return true
    } catch (failure) {
      if (current())
        setError(
          failure instanceof Error
            ? failure.message
            : "The payout review is unavailable.",
        )
      return false
    } finally {
      inFlight.current = null
      if (!controller.signal.aborted && generation === getDataCacheGeneration())
        setPending(false)
    }
  }

  const fields =
    active && (sources.isPending || sources.isError) ? (
      <FormFeedback appearance="dashboard">
        {sources.isError
          ? "Could not check connected accounts. Reopen this form to try again."
          : "Checking connected account…"}
      </FormFeedback>
    ) : linked?.canSend ? (
      <ConnectedPayoutRecipientFields
        key={scope}
        connectionId={linked.connectionId}
        connectionVersion={linked.connectionVersion}
        disabled={pending}
        recipient={recipient}
        onChange={(next) => setDraft({ scope, recipient: next })}
      />
    ) : linked || assistantDraft ? (
      <FormFeedback appearance="dashboard">
        Sending is unavailable for this connected account.
      </FormFeedback>
    ) : null
  return {
    linked,
    ready,
    needsRecipient: Boolean(linked?.canSend),
    fields,
    prepare,
    error,
    pending,
    review,
    onBack: () => setReview(null),
    openPayout: () => {
      if (review)
        navigate("payouts", {
          connectionId: review.connectionId,
          payoutId: review.id,
        })
    },
  }
}
