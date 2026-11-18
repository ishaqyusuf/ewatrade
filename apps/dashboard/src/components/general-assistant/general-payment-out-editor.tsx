"use client"
import { useTRPC } from "@/trpc/client"
import {
  type GeneralAction,
  type PaymentOut,
  type PaymentOutType,
  paymentOutFromForm,
  paymentOutType,
  paymentOutTypeLabel,
  paymentOutTypes,
} from "@ewatrade/assistant/general/contracts"
import { Button, Input } from "@ewatrade/ui"
import { minorToMajorInput } from "@ewatrade/utils/currency"
import { useQuery } from "@tanstack/react-query"
import { useId, useState } from "react"
import {
  GeneralReceiptSays,
  GeneralReceiptSourceBlock,
} from "./general-receipt-source"
import { localDay, moneyInEffectiveAt } from "./general-simple-money-in-editor"

/** Amount, recipient, paying account, type, date and summary of a payment out. */
export function GeneralPaymentOutEditor({
  initial,
  disabled,
  onSave,
  onCancel,
}: {
  initial: PaymentOut
  disabled: boolean
  onSave: (payload: GeneralAction) => void
  onCancel: () => void
}) {
  const fieldId = useId()
  const trpc = useTRPC()
  // Choices only; a failed read leaves the reviewed values.
  const options = useQuery({
    ...trpc.assistant.paymentOutOptions.queryOptions({}),
    retry: false,
  })
  const [amount, setAmount] = useState(minorToMajorInput(initial.amountMinor))
  const [recipientName, setRecipientName] = useState(
    initial.recipientName ?? "",
  )
  const [from, setFrom] = useState({
    id: initial.fromMoneyAccountId,
    name: initial.fromAccountName,
  })
  const [type, setType] = useState<PaymentOutType>(paymentOutType(initial))
  const [category, setCategory] = useState({
    id: initial.expenseCategoryId,
    name: initial.categoryName,
  })
  const [day, setDay] = useState(() =>
    localDay(initial.effectiveAt ? new Date(initial.effectiveAt) : new Date()),
  )
  const [summary, setSummary] = useState(initial.summary ?? "")
  const [error, setError] = useState("")
  const today = localDay(new Date())
  const startsAt = options.data?.book.startsAt
  const save = () => {
    const effectiveAt = moneyInEffectiveAt(day, initial.effectiveAt)
    if (effectiveAt === null || day > today)
      return setError("Payments can't be dated after today.")
    if (type === "EXPENSE" && !category.id)
      return setError("Choose the expense category.")
    const result = paymentOutFromForm(initial, {
      amount,
      recipientName,
      fromMoneyAccountId: from.id,
      fromAccountName: from.name,
      type,
      expenseCategoryId: category.id,
      categoryName: category.name,
      effectiveAt,
      summary,
    })
    if (!result.ok) return setError(result.error)
    setError("")
    onSave(result.payload)
  }
  return (
    <div className="grid gap-4">
      <label htmlFor={`${fieldId}-amount`} className="grid gap-2 text-sm">
        Amount
        <Input
          id={`${fieldId}-amount`}
          inputMode="decimal"
          value={amount}
          disabled={disabled}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      <label htmlFor={`${fieldId}-to`} className="grid gap-2 text-sm">
        To
        <Input
          id={`${fieldId}-to`}
          value={recipientName}
          maxLength={160}
          disabled={disabled}
          onChange={(event) => setRecipientName(event.target.value)}
        />
        <span className="text-xs text-muted-foreground">
          Not one of your accounts
        </span>
      </label>
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2">Type</legend>
        <div className="flex flex-wrap gap-2">
          {paymentOutTypes.map((option) => (
            <Button
              key={option}
              size="sm"
              variant={type === option ? "default" : "outline"}
              aria-pressed={type === option}
              disabled={disabled}
              onClick={() => setType(option)}
            >
              {paymentOutTypeLabel[option]}
            </Button>
          ))}
        </div>
      </fieldset>
      {type === "EXPENSE" ? (
        <fieldset className="grid gap-2 text-sm">
          <legend className="mb-2">Category</legend>
          <div className="flex flex-wrap gap-2">
            {(options.data?.categories ?? []).map((row) => (
              <Button
                key={row.id}
                size="sm"
                variant={category.id === row.id ? "default" : "outline"}
                aria-pressed={category.id === row.id}
                disabled={disabled}
                onClick={() => setCategory({ id: row.id, name: row.name })}
              >
                {row.name}
              </Button>
            ))}
          </div>
        </fieldset>
      ) : null}
      <fieldset className="grid gap-2 text-sm">
        <legend className="mb-2">From</legend>
        <div className="flex flex-wrap gap-2">
          {(options.data?.accounts ?? []).map((row) => (
            <Button
              key={row.id}
              size="sm"
              variant={from.id === row.id ? "default" : "outline"}
              aria-pressed={from.id === row.id}
              disabled={disabled}
              onClick={() => setFrom({ id: row.id, name: row.name })}
            >
              {row.label}
            </Button>
          ))}
          {!options.data && from.name ? (
            <span className="text-muted-foreground">{from.name}</span>
          ) : null}
        </div>
      </fieldset>
      <label htmlFor={`${fieldId}-date`} className="grid gap-2 text-sm">
        Date
        <Input
          id={`${fieldId}-date`}
          type="date"
          value={day}
          min={startsAt ? localDay(new Date(startsAt)) : undefined}
          max={today}
          disabled={disabled}
          onChange={(event) => setDay(event.target.value)}
        />
        {initial.receipt ? (
          <GeneralReceiptSays
            receipt={initial.receipt}
            effectiveAt={initial.effectiveAt}
          />
        ) : null}
      </label>
      <label htmlFor={`${fieldId}-summary`} className="grid gap-2 text-sm">
        Summary (optional)
        <Input
          id={`${fieldId}-summary`}
          value={summary}
          maxLength={200}
          placeholder="What it was for"
          disabled={disabled}
          onChange={(event) => setSummary(event.target.value)}
        />
      </label>
      {initial.receipt ? (
        <GeneralReceiptSourceBlock receipt={initial.receipt} />
      ) : null}
      <p className="text-xs text-muted-foreground">
        Records money already paid. Nothing changes until you confirm the
        refreshed review.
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
