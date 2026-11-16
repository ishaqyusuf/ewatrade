"use client"

import {
  PROVIDERS,
  maskedNumber,
} from "@/components/connected-banking/connected-banking-model"
import {
  useConnectBankNavigation,
  useInvalidateConnectedBanking,
} from "@/components/connected-banking/use-connected-banking"
import { getDataCacheGeneration, useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button } from "@ewatrade/ui"
import { useMutation } from "@tanstack/react-query"
import { FinanceDetails, FinanceReview } from "./form-fields"
import { moneyText } from "./review-changes"

export type ConnectedMoneyPayout =
  RouterOutputs["connectedBanking"]["payout"]["prepare"]

export function ConnectedMoneyReview({
  payout,
  sourceName,
  destinationName,
  description,
  onBack,
}: {
  payout: ConnectedMoneyPayout
  sourceName: string
  destinationName?: string
  description: string
  onBack: () => void
}) {
  const trpc = useTRPC()
  const navigate = useConnectBankNavigation()
  const invalidate = useInvalidateConnectedBanking()
  const generation = getDataCacheGeneration()
  function openPayout() {
    if (generation !== getDataCacheGeneration()) return
    navigate("payouts", {
      connectionId: payout.connectionId,
      payoutId: payout.id,
    })
  }
  const approve = useMutation(
    trpc.connectedBanking.payout.approve.mutationOptions({
      networkMode: "always",
      retry: false,
      onSuccess: openPayout,
      onSettled: () => {
        if (generation === getDataCacheGeneration()) void invalidate()
      },
    }),
  )
  const amount = moneyText(payout.amountMinor, payout.currencyCode)
  const provider = PROVIDERS[payout.provider].short
  const maximumFee =
    payout.feeLimitMinor === null
      ? null
      : moneyText(payout.feeLimitMinor, payout.currencyCode)

  return (
    <FinanceReview
      alert={{ title: `Send ${amount} to ${payout.accountName}?` }}
      command={{
        pending: approve.isPending,
        saved: approve.isSuccess,
        uncertain: false,
        error: approve.error?.message ?? null,
      }}
      confirmLabel="Approve and send"
      confirmDisabled={maximumFee === null || payout.expired}
      onBack={approve.isError ? openPayout : onBack}
      onConfirm={() => {
        if (approve.isPending || approve.isSuccess) return
        approve.mutate({
          payoutId: payout.id,
          reviewDigest: payout.reviewDigest,
        })
      }}
      note="Finance records the movement after the provider confirms it and the bank statement shows the matching debit."
      warning={
        payout.expired
          ? "This payout review expired. Open a new review to send."
          : maximumFee === null
            ? "The provider hasn't confirmed a maximum fee. Sending is unavailable."
            : undefined
      }
    >
      <FinanceDetails
        rows={[
          ["From", `${sourceName} via ${provider}`],
          ["To", destinationName],
          ["Recipient", payout.accountName],
          [
            "Bank account",
            `${payout.bankName} ${maskedNumber(payout.accountSuffix)}`,
          ],
          ["Amount", amount],
          ["Maximum fee", maximumFee],
          ["Note", description],
        ]}
      />
      {approve.isError ? (
        <Button
          type="button"
          variant="link"
          className="self-start px-0"
          onClick={openPayout}
        >
          Open payout details
        </Button>
      ) : null}
    </FinanceReview>
  )
}
