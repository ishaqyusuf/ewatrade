import { ActionButton } from "@/components/mobile/action-button"
import { FormField } from "@/components/mobile/form-field"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useAuthContext } from "@/hooks/use-auth"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { getDataCacheGeneration, useTRPC, useTRPCClient } from "@/trpc/client"
import { formatFinanceMoney } from "@ewatrade/utils/finance-money"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import * as Crypto from "expo-crypto"
import { useEffect, useRef, useState } from "react"
import { Keyboard, Linking } from "react-native"
import {
  ListCard,
  RecordRow,
  SectionHeader,
  StatusPill,
} from "../green-till/kit"

type PaymentScope = { orderId: string; storeId: string }

export function ConnectedOrderPayment({
  orderId,
  storeId,
  currencyCode,
  amountMinor,
  balanceDueMinor,
  allowed,
  active,
  onOpen,
  onBusy,
  onVerified,
}: PaymentScope & {
  currencyCode: string
  amountMinor: number | null
  balanceDueMinor?: number
  allowed: boolean
  active: boolean
  onOpen: () => void
  onBusy: (busy: boolean) => void
  onVerified: (paymentId: string) => Promise<void>
}) {
  const { profile } = useAuthContext()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const trpc = useTRPC()
  const client = useTRPCClient()
  const cache = useQueryClient()
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [reference, setReference] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const operation = useRef<{ binding: string; id: string } | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  const eligible =
    allowed &&
    !offline &&
    currencyCode === "NGN" &&
    profile?.storeId === storeId &&
    ["OWNER", "ADMIN"].includes(profile?.role?.trim().toUpperCase() ?? "")
  const readOptions = {
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: "always" as const,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    trpc: { abortOnUnmount: true },
  }
  const availability = useQuery(
    trpc.connectedBanking.availability.queryOptions(undefined, {
      ...readOptions,
      enabled: eligible,
    }),
  )
  const enabled =
    eligible && availability.isSuccess && availability.data.enabled
  const scope = { orderId, storeId }
  const status = useQuery(
    trpc.connectedBanking.payment.status.queryOptions(scope, {
      ...readOptions,
      enabled,
    }),
  )
  const accounts = useQuery(
    trpc.connectedBanking.connections.queryOptions(
      { includeDisconnected: false },
      { ...readOptions, enabled },
    ),
  )
  const choices = (accounts.data ?? []).filter(
    (row) => row.status === "CONNECTED" && row.readiness.paymentConfirmation,
  )
  const chosen = choices.find((row) => row.id === sourceId)
  const saved = status.isSuccess ? status.data : null
  const checking = saved?.status === "CHECKING"
  const needsReview = saved?.status === "NEEDS_REVIEW"
  const checkoutUrl =
    checking && saved?.provider === "MONNIFY" ? saved.checkoutUrl : null
  const canStart = Boolean(
    chosen &&
      amountMinor !== null &&
      Number.isSafeInteger(amountMinor) &&
      amountMinor > 0 &&
      amountMinor <= Math.min(balanceDueMinor ?? 100_000_000, 100_000_000) &&
      (chosen.provider === "MONNIFY" || reference.trim()),
  )

  async function verify() {
    if (
      !enabled ||
      request.current ||
      useOperationalModeStore.getState().isOfflineMode
    )
      return
    if (!checking && (!canStart || !chosen || !amountMinor)) return
    if (!status.isSuccess || status.isFetching || needsReview) return

    const controller = new AbortController()
    const generation = getDataCacheGeneration()
    const current = () =>
      !controller.signal.aborted && generation === getDataCacheGeneration()
    request.current = controller
    setPending(true)
    onBusy(true)
    setError(null)
    Keyboard.dismiss()
    try {
      const result =
        checking && saved
          ? await client.connectedBanking.payment.check.mutate(
              { storeId, attemptId: saved.id },
              { signal: controller.signal },
            )
          : await (async () => {
              if (!chosen || !amountMinor) return null
              const providerReference =
                chosen.provider === "KUDA" ? reference.trim() : undefined
              const binding = JSON.stringify([
                storeId,
                orderId,
                chosen.id,
                chosen.connectionVersion,
                amountMinor,
                providerReference,
              ])
              if (operation.current?.binding !== binding)
                operation.current = { binding, id: Crypto.randomUUID() }
              return client.connectedBanking.payment.start.mutate(
                {
                  ...scope,
                  connectionId: chosen.id,
                  connectionVersion: chosen.connectionVersion,
                  operationId: operation.current.id,
                  amountMinor: String(amountMinor),
                  providerReference,
                },
                { signal: controller.signal },
              )
            })()
      if (!result || !current()) return
      cache.setQueryData(
        trpc.connectedBanking.payment.status.queryKey(scope),
        result,
      )
      if (result.status === "VERIFIED" && result.paymentId)
        await onVerified(result.paymentId)
    } catch (failure) {
      if (current())
        setError(
          failure instanceof Error
            ? failure.message
            : "The bank payment could not be checked.",
        )
    } finally {
      if (request.current === controller) request.current = null
      if (current()) {
        setPending(false)
        onBusy(false)
      }
    }
  }

  async function openCheckout(url: string) {
    if (!enabled || useOperationalModeStore.getState().isOfflineMode) return
    try {
      const expectedHost =
        saved?.environment === "TEST"
          ? "sandbox.sdk.monnify.com"
          : "sdk.monnify.com"
      const parsed = new URL(url)
      if (
        parsed.origin !== `https://${expectedHost}` ||
        parsed.username ||
        parsed.password
      )
        throw new Error("Invalid checkout URL.")
      await Linking.openURL(parsed.href)
    } catch {
      setError("Monnify checkout could not open. Try again from this payment.")
    }
  }

  if (!active)
    return enabled && (choices.length > 0 || checking || needsReview) ? (
      <ActionButton variant="outline" onPress={onOpen}>
        {checking || needsReview
          ? "View bank payment status"
          : "Verify with connected bank"}
      </ActionButton>
    ) : null

  if (!enabled)
    return (
      <StatusBanner
        message={
          offline
            ? "Reconnect to check a bank payment."
            : "Connected bank payment is unavailable for this Store."
        }
        tone="warning"
      />
    )

  const payer = saved?.provider === "KUDA" ? "Kuda Business" : "Monnify"
  return (
    <View className="gap-3">
      {checking || needsReview ? (
        <>
          <StatusBanner
            title={
              needsReview
                ? "Bank payment needs review"
                : "Waiting for bank payment"
            }
            message={`${payer} · ${formatFinanceMoney(saved?.expectedMinor ?? "0", currencyCode)}`}
            tone={needsReview ? "warning" : undefined}
          />
          {checkoutUrl ? (
            <ActionButton
              variant="outline"
              disabled={pending || status.isFetching}
              onPress={() => void openCheckout(checkoutUrl)}
            >
              Open Monnify checkout
            </ActionButton>
          ) : null}
          {checking && saved?.reviewReason === "CHECKOUT_UNCONFIRMED" ? (
            <Text className="text-sm text-muted-foreground">
              The checkout link is unavailable. You can still check this payment.
            </Text>
          ) : null}
        </>
      ) : (
        <>
          <SectionHeader title="Connected account" />
          <ListCard>
            {choices.map((row) => (
              <RecordRow
                key={row.id}
                title={row.provider === "KUDA" ? "Kuda Business" : "Monnify"}
                meta={`${row.provider === "KUDA" ? "Main account" : "Wallet"}${row.accountNumberSuffix ? ` · •••• ${row.accountNumberSuffix}` : ""}${row.environment === "TEST" ? " · Test" : ""}`}
                avatar={{ icon: "Building2", tint: "sky" }}
                status={
                  row.id === sourceId ? (
                    <StatusPill label="Selected" tone="info" />
                  ) : undefined
                }
                onPress={
                  pending
                    ? undefined
                    : () => {
                        setSourceId(row.id)
                        setReference("")
                        setError(null)
                      }
                }
              />
            ))}
          </ListCard>
          {chosen?.provider === "KUDA" ? (
            <FormField
              label="Bank transaction reference"
              maxLength={100}
              editable={!pending}
              value={reference}
              onChangeText={setReference}
            />
          ) : null}
          {saved?.status === "EXPIRED" ? (
            <Text className="text-sm text-muted-foreground">
              The previous check expired.
            </Text>
          ) : null}
        </>
      )}
      {status.isError ? (
        <StatusBanner
          message="The saved bank payment status could not load."
          actionLabel="Try again"
          onActionPress={() => void status.refetch()}
          tone="warning"
        />
      ) : null}
      {error ? <StatusBanner message={error} tone="warning" /> : null}
      {!needsReview ? (
        <ActionButton
          disabled={
            !status.isSuccess || status.isFetching || (!checking && !canStart)
          }
          isLoading={pending}
          onPress={() => void verify()}
        >
          {checking
            ? "Check payment status"
            : chosen?.provider === "MONNIFY"
              ? "Create Monnify checkout"
              : "Verify this transfer"}
        </ActionButton>
      ) : null}
    </View>
  )
}
