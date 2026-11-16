import { StatusBanner } from "@/components/mobile/status-banner"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import { useQuery } from "@tanstack/react-query"
import { randomUUID } from "expo-crypto"
import { type Href, useRouter } from "expo-router"
import { useEffect, useRef, useState } from "react"
import { FinanceConnectedMoneyRecipient } from "./finance-connected-money-recipient"

type PrepareInput = RouterInputs["connectedBanking"]["payout"]["prepare"]
type PayoutDetails = Pick<PrepareInput, "amountMinor" | "narration"> & {
  finance: NonNullable<PrepareInput["finance"]>
}
const emptyRecipient = { bankCode: "", accountNumber: "" }

export function useConnectedFinancePayout(
  bookId: string,
  sourceAccountId: string | null | undefined,
  enabled = true,
) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const router = useRouter()
  const active = enabled && Boolean(sourceAccountId)
  const sources = useQuery(
    trpc.connectedBanking.finance.sources.queryOptions(
      { bookId },
      {
        enabled: active,
        retry: false,
        refetchOnMount: "always",
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        trpc: { abortOnUnmount: true },
      },
    ),
  )
  const linked = active
    ? (sources.data?.find((row) => row.accountId === sourceAccountId) ?? null)
    : null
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
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  const intent = useRef<{ signature: string; id: string } | null>(null)
  useEffect(() => () => inFlight.current?.abort(), [])

  const ready =
    !active ||
    (sources.isSuccess &&
      sources.isFetchedAfterMount &&
      (!linked ||
        (linked.canSend &&
          Boolean(recipient.bankCode) &&
          /^\d{10}$/.test(recipient.accountNumber))))

  async function prepare(details: PayoutDetails, onPrepared?: () => void) {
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
    }
    const signature = JSON.stringify([scope, payload])
    if (intent.current?.signature !== signature)
      intent.current = { signature, id: randomUUID() }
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
      onPrepared?.()
      router.push({
        pathname: "/finance-connected-account/[accountId]",
        params: { accountId: result.connectionId, payoutId: result.id },
      } as Href)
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
    active &&
    (!sources.isFetchedAfterMount || sources.isPending || sources.isError) ? (
      <StatusBanner
        tone="muted"
        message={
          sources.isError
            ? "Could not check connected accounts."
            : "Checking connected account…"
        }
        actionLabel={sources.isError ? "Try again" : undefined}
        onActionPress={
          sources.isError ? () => void sources.refetch() : undefined
        }
      />
    ) : linked?.canSend ? (
      <FinanceConnectedMoneyRecipient
        key={scope}
        connectionId={linked.connectionId}
        connectionVersion={linked.connectionVersion}
        disabled={pending}
        recipient={recipient}
        onChange={(next) => setDraft({ scope, recipient: next })}
      />
    ) : linked ? (
      <StatusBanner
        tone="warning"
        message="Sending is unavailable for this connected account."
      />
    ) : null
  return {
    linked,
    ready,
    needsRecipient: Boolean(linked?.canSend),
    fields,
    prepare,
    error,
    pending,
  }
}
