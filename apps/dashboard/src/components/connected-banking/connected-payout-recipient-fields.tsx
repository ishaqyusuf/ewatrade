"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { useTRPC } from "@/trpc/client"
import { Button, ControlField, Input, SelectControl } from "@ewatrade/ui"
import { useMutation } from "@tanstack/react-query"

export type ConnectedPayoutRecipient = {
  bankCode: string
  accountNumber: string
}

export function ConnectedPayoutRecipientFields({
  connectionId,
  connectionVersion,
  recipient,
  onChange,
  disabled,
  savedBankName,
}: {
  connectionId: string
  connectionVersion: number
  recipient: ConnectedPayoutRecipient
  onChange: (recipient: ConnectedPayoutRecipient) => void
  disabled: boolean
  savedBankName?: string
}) {
  const trpc = useTRPC()
  const banks = useMutation(
    trpc.connectedBanking.payout.banks.mutationOptions({
      networkMode: "always",
      retry: false,
    }),
  )

  return (
    <>
      {banks.data ? (
        <ControlField label="Recipient bank" description={savedBankName}>
          <SelectControl
            value={recipient.bankCode}
            disabled={disabled}
            options={[
              { value: "", label: "Choose bank" },
              ...banks.data.map((bank) => ({
                value: bank.code,
                label: bank.name,
              })),
            ]}
            onValueChange={(bankCode) => onChange({ ...recipient, bankCode })}
          />
        </ControlField>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={disabled || banks.isPending}
          onClick={() => banks.mutate({ connectionId, connectionVersion })}
        >
          {banks.isPending ? "Loading banks…" : "Load banks"}
        </Button>
      )}
      {banks.error ? (
        <FormFeedback appearance="dashboard">
          {banks.error.message}
        </FormFeedback>
      ) : null}
      <ControlField label="Recipient account number">
        <Input
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          disabled={disabled}
          readOnly={Boolean(savedBankName)}
          value={recipient.accountNumber}
          onChange={(event) =>
            onChange({ ...recipient, accountNumber: event.target.value })
          }
        />
      </ControlField>
    </>
  )
}
