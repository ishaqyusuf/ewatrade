"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { useTRPC } from "@/trpc/client"
import { Button, ControlField, Input } from "@ewatrade/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { PROVIDERS, maskedNumber } from "./connected-banking-model"
import {
  useBankConnections,
  useBankingActor,
  useConnectedBankingAvailability,
} from "./use-connected-banking"

export function ConnectedOrderPayment({
  orderId,
  storeId,
  currencyCode,
  amountMinor,
  onVerified,
  onModeChange,
}: {
  orderId: string
  storeId: string
  currencyCode: string
  amountMinor: number | null
  onVerified: (paymentId: string) => Promise<void>
  onModeChange?: (connected: boolean) => void
}) {
  const trpc = useTRPC()
  const cache = useQueryClient()
  const availability = useConnectedBankingAvailability()
  const actor = useBankingActor(availability.enabled)
  const enabled =
    availability.enabled && actor.canRefresh && currencyCode === "NGN"
  const connections = useBankConnections(enabled)
  const statusInput = { storeId, orderId }
  const status = useQuery(
    trpc.connectedBanking.payment.status.queryOptions(statusInput, { enabled }),
  )
  const [open, setOpen] = useState(false)
  const [connectionId, setConnectionId] = useState("")
  const [reference, setReference] = useState("")
  const request = useRef<{ binding: string; operationId: string } | null>(null)

  const start = useMutation(
    trpc.connectedBanking.payment.start.mutationOptions({
      gcTime: 0,
      onSuccess: async (attempt) => {
        cache.setQueryData(
          trpc.connectedBanking.payment.status.queryKey(statusInput),
          attempt,
        )
        if (attempt?.status === "VERIFIED" && attempt.paymentId)
          await onVerified(attempt.paymentId)
      },
    }),
  )
  const check = useMutation(
    trpc.connectedBanking.payment.check.mutationOptions({
      onSuccess: async (attempt) => {
        cache.setQueryData(
          trpc.connectedBanking.payment.status.queryKey(statusInput),
          attempt,
        )
        if (attempt?.status === "VERIFIED" && attempt.paymentId)
          await onVerified(attempt.paymentId)
      },
    }),
  )

  const choices = (connections.data ?? []).filter(
    (row) => row.readiness.paymentConfirmation,
  )
  const saved = status.data
  const pending = start.isPending || check.isPending
  const selected = choices.find((row) => row.id === connectionId) ?? choices[0]
  const active =
    saved?.status === "CHECKING" || saved?.status === "NEEDS_REVIEW"
  const inConnectedMode = enabled && (active || (open && choices.length > 0))
  useEffect(() => {
    onModeChange?.(inConnectedMode)
  }, [inConnectedMode, onModeChange])
  const error = start.error ?? check.error
  if (!enabled || (!choices.length && !active)) return null
  if (!open && !active)
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Verify with connected bank
      </Button>
    )

  return (
    <section
      aria-label="Connected bank payment"
      className="grid gap-3 rounded-lg border border-border p-3"
    >
      {active ? (
        <>
          <p className="text-sm font-medium">
            {saved.status === "CHECKING"
              ? "Checking bank payment"
              : "Bank payment needs review"}
          </p>
          {saved.checkoutUrl ? (
            <a
              className="text-sm underline"
              href={saved.checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open Monnify checkout
            </a>
          ) : null}
          {saved.status === "CHECKING" &&
          saved.reviewReason === "CHECKOUT_UNCONFIRMED" ? (
            <p className="text-sm text-muted-foreground">
              The checkout link is unavailable. You can still check this payment.
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => check.mutate({ storeId, attemptId: saved.id })}
          >
            {pending ? "Checking…" : "Check payment status"}
          </Button>
        </>
      ) : (
        <>
          <ControlField label="Connected account">
            <select
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={selected?.id ?? ""}
              disabled={pending}
              onChange={(event) => {
                setConnectionId(event.target.value)
                setReference("")
              }}
            >
              {choices.map((row) => (
                <option key={row.id} value={row.id}>
                  {PROVIDERS[row.provider].name}{" "}
                  {maskedNumber(row.accountNumberSuffix)}
                </option>
              ))}
            </select>
          </ControlField>
          {selected?.provider === "KUDA" ? (
            <ControlField label="Bank transaction reference">
              <Input
                value={reference}
                maxLength={100}
                disabled={pending}
                onChange={(event) => setReference(event.target.value)}
              />
            </ControlField>
          ) : null}
          <Button
            type="button"
            disabled={
              pending ||
              !selected ||
              !amountMinor ||
              (selected.provider === "KUDA" && !reference.trim())
            }
            onClick={() => {
              if (!selected || !amountMinor || amountMinor <= 0) return
              const providerReference =
                selected.provider === "KUDA" ? reference.trim() : undefined
              const binding = JSON.stringify([
                orderId,
                selected.id,
                selected.connectionVersion,
                amountMinor,
                providerReference,
              ])
              if (request.current?.binding !== binding)
                request.current = { binding, operationId: crypto.randomUUID() }
              start.mutate({
                ...statusInput,
                connectionId: selected.id,
                connectionVersion: selected.connectionVersion,
                operationId: request.current.operationId,
                amountMinor: String(amountMinor),
                providerReference,
              })
            }}
          >
            {pending
              ? "Starting…"
              : selected?.provider === "MONNIFY"
                ? "Create Monnify checkout"
                : "Verify this transfer"}
          </Button>
        </>
      )}
      {error ? (
        <FormFeedback appearance="dashboard">{error.message}</FormFeedback>
      ) : null}
      {!active ? (
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Use manual payment
        </Button>
      ) : null}
      {saved?.status === "EXPIRED" ? (
        <p className="text-sm text-muted-foreground">The last check expired.</p>
      ) : null}
    </section>
  )
}
