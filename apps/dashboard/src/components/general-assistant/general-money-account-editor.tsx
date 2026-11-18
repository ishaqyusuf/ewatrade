"use client"
import {
  type GeneralAction,
  type MoneyAccountCreate,
  maskAccountNumber,
  moneyAccountCreateFromForm,
  moneyAccountCreateKinds,
  moneyAccountKindLabel,
} from "@ewatrade/assistant/general/contracts"
import { Button, Input } from "@ewatrade/ui"
import { minorToMajorInput } from "@ewatrade/utils/currency"
import { useId, useState } from "react"
import { GeneralReceiptSourceBlock } from "./general-receipt-source"

/** Name, type, bank, number and opening balance of a new account draft. */
export function GeneralMoneyAccountEditor({
  initial,
  disabled,
  onSave,
  onCancel,
}: {
  initial: MoneyAccountCreate
  disabled: boolean
  onSave: (payload: GeneralAction) => void
  onCancel: () => void
}) {
  const fieldId = useId()
  const [name, setName] = useState(initial.name ?? initial.takenName ?? "")
  const [kind, setKind] = useState(initial.kind ?? "BANK")
  const [bankName, setBankName] = useState(initial.bankName ?? "")
  // The saved number is only shown masked; typing a new one replaces it.
  const [accountNumber, setAccountNumber] = useState("")
  const [balance, setBalance] = useState(
    initial.openingBalanceMinor === undefined
      ? ""
      : minorToMajorInput(initial.openingBalanceMinor),
  )
  const [error, setError] = useState("")
  const save = () => {
    const result = moneyAccountCreateFromForm(initial, {
      name,
      kind,
      bankName,
      accountNumber,
      balance,
    })
    if (!result.ok) return setError(result.error)
    setError("")
    onSave(result.payload)
  }
  return (
    <div className="grid gap-4">
      <label htmlFor={`${fieldId}-name`} className="grid gap-2 text-sm">
        Name
        <Input
          id={`${fieldId}-name`}
          value={name}
          maxLength={120}
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2">Type</legend>
        <div className="flex flex-wrap gap-2">
          {moneyAccountCreateKinds.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={kind === option ? "default" : "outline"}
              aria-pressed={kind === option}
              disabled={disabled}
              onClick={() => setKind(option)}
            >
              {moneyAccountKindLabel[option]}
            </Button>
          ))}
        </div>
      </fieldset>
      {kind !== "CASH" ? (
        <>
          <label htmlFor={`${fieldId}-bank`} className="grid gap-2 text-sm">
            {kind === "MOBILE_MONEY" ? "Provider" : "Bank"}
            <Input
              id={`${fieldId}-bank`}
              value={bankName}
              maxLength={100}
              disabled={disabled}
              onChange={(event) => setBankName(event.target.value)}
            />
          </label>
          <label htmlFor={`${fieldId}-number`} className="grid gap-2 text-sm">
            Account number
            <Input
              id={`${fieldId}-number`}
              value={accountNumber}
              inputMode="numeric"
              maxLength={14}
              placeholder={
                initial.accountNumber
                  ? `${maskAccountNumber(initial.accountNumber)} · type a new number to change it`
                  : "10 digits, or leave empty"
              }
              disabled={disabled}
              onChange={(event) => setAccountNumber(event.target.value)}
            />
          </label>
        </>
      ) : null}
      <label htmlFor={`${fieldId}-balance`} className="grid gap-2 text-sm">
        Opening balance
        <Input
          id={`${fieldId}-balance`}
          value={balance}
          inputMode="decimal"
          disabled={disabled}
          onChange={(event) => setBalance(event.target.value)}
        />
      </label>
      {initial.thenMove?.receipt ? (
        <GeneralReceiptSourceBlock receipt={initial.thenMove.receipt} />
      ) : null}
      <p className="text-xs text-muted-foreground">
        Counts as an opening balance, not income. Nothing changes until you
        confirm the refreshed review.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button disabled={disabled} onClick={save}>
          Update
        </Button>
        <Button variant="ghost" disabled={disabled} onClick={onCancel}>
          Close
        </Button>
      </div>
    </div>
  )
}
