"use client"

import { getDataCacheGeneration, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useQuery } from "@tanstack/react-query"

export type AssistantPayoutDraft =
  RouterOutputs["connectedBanking"]["payout"]["assistantDraft"]

export type AssistantFinancePayoutDraft = Pick<
  AssistantPayoutDraft,
  "draftId" | "amountMinor" | "payee" | "purpose"
> & {
  accountId: string
  connectionId: string
  moneyKind: "TRANSFER" | "OWNER_WITHDRAWAL" | null
}

/** Scope the POST read to the current app identity and drop it on unmount. */
export function useAssistantPayoutDraft(draftId: string | null) {
  const client = useTRPCClient()
  return useQuery({
    queryKey: ["assistant-payout-draft", getDataCacheGeneration(), draftId],
    enabled: Boolean(draftId),
    queryFn: ({ signal }) =>
      client.connectedBanking.payout.assistantDraft.mutate(
        { draftId: draftId ?? "" },
        { signal },
      ),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}
