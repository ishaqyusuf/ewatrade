import { BottomSheetInputProvider } from "@/components/ui/bottom-sheet-input-context"
import { BottomSheetKeyboardAwareScrollView } from "@/components/ui/bottom-sheet-keyboard-aware-scroll-view"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useTRPC } from "@/trpc/client"
import {
  type GeneralAction,
  type PaymentOut,
  type PaymentOutType,
  moneyDateLabel,
  paymentOutFromForm,
  paymentOutType,
  paymentOutTypeLabel,
  paymentOutTypes,
  resolveMoneyDate,
} from "@ewatrade/assistant/general/contracts"
import { minorToMajorInput } from "@ewatrade/utils/currency"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { ActionButton } from "../action-button"
import { FormField } from "../form-field"
import { MoneyField } from "../money-field"
import { ReceiptSourceBlock } from "./chat-photo"
import { receiptSourceNote } from "./native-receipt-source"

const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"

/** Choice chips: the selected one is filled, the rest outlined. */
function Chips<T extends string>(props: {
  label: string
  options: Array<{ value: T; label: string }>
  value: T | undefined
  disabled: boolean
  onPick: (value: T) => void
}) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium">{props.label}</Text>
      <View className="flex-row flex-wrap gap-2">
        {props.options.map((option) => (
          <ActionButton
            key={option.value}
            className="w-auto px-3"
            variant={props.value === option.value ? "default" : "outline"}
            disabled={props.disabled}
            accessibilityState={{ selected: props.value === option.value }}
            onPress={() => props.onPick(option.value)}
          >
            {option.label}
          </ActionButton>
        ))}
      </View>
    </View>
  )
}

/** Amount, recipient, paying account, type, date and summary of a payment out. */
export function GeneralPaymentOutEditor(props: {
  initial: PaymentOut
  currencyCode: string
  disabled: boolean
  onSave: (payload: GeneralAction) => void
}) {
  const { initial, disabled } = props
  const trpc = useTRPC()
  // Choices only; a failed read keeps the reviewed account and category.
  const options = useQuery(
    trpc.assistant.paymentOutOptions.queryOptions(
      {},
      { retry: false, staleTime: 0, gcTime: 0 },
    ),
  )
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
  // "keep" is the reviewed date; today means now when saved.
  const [date, setDate] = useState<"keep" | "today" | "yesterday">("keep")
  const [summary, setSummary] = useState(initial.summary ?? "")
  const [error, setError] = useState<string | null>(null)
  const accounts = options.data?.accounts ?? []
  const categories = options.data?.categories ?? []
  const read = initial.receipt
    ? receiptSourceNote(initial.receipt, initial.effectiveAt, zone())
    : undefined
  const save = () => {
    if (disabled) return
    if (type === "EXPENSE" && !category.id)
      return setError("Choose the expense category.")
    const yesterday = resolveMoneyDate({ kind: "yesterday" }, zone())
    const result = paymentOutFromForm(initial, {
      amount,
      recipientName,
      fromMoneyAccountId: from.id,
      fromAccountName: from.name,
      type,
      expenseCategoryId: category.id,
      categoryName: category.name,
      effectiveAt:
        date === "keep"
          ? initial.effectiveAt
          : date === "yesterday" && "effectiveAt" in yesterday
            ? yesterday.effectiveAt
            : undefined,
      summary,
    })
    if (!result.ok) return setError(result.error)
    setError(null)
    props.onSave(result.payload)
  }
  return (
    <BottomSheetInputProvider>
      <BottomSheetKeyboardAwareScrollView
        contentContainerStyle={{
          gap: 16,
          paddingHorizontal: 18,
          paddingBottom: 32,
        }}
      >
        <MoneyField
          label="Amount"
          currencyCode={props.currencyCode}
          value={amount}
          onChangeValue={setAmount}
          editable={!disabled}
        />
        <FormField
          label="To"
          value={recipientName}
          editable={!disabled}
          maxLength={160}
          onChangeText={setRecipientName}
        />
        <Text className="text-xs text-muted-foreground">
          Not one of your accounts
        </Text>
        <Chips
          label="Type"
          options={paymentOutTypes.map((value) => ({
            value,
            label: paymentOutTypeLabel[value],
          }))}
          value={type}
          disabled={disabled}
          onPick={setType}
        />
        {type === "EXPENSE" ? (
          <Chips
            label="Category"
            options={categories.map((row) => ({
              value: row.id,
              label: row.name,
            }))}
            value={category.id}
            disabled={disabled}
            onPick={(id) =>
              setCategory({
                id,
                name: categories.find((row) => row.id === id)?.name,
              })
            }
          />
        ) : null}
        {accounts.length ? (
          <Chips
            label="From"
            options={accounts.map((row) => ({
              value: row.id,
              label: row.label,
            }))}
            value={from.id}
            disabled={disabled}
            onPick={(id) =>
              setFrom({ id, name: accounts.find((row) => row.id === id)?.name })
            }
          />
        ) : (
          <Text className="text-sm">
            From: {from.name ?? "Choose an account"}
          </Text>
        )}
        <Chips
          label="Date"
          options={[
            ...(initial.effectiveAt
              ? [
                  {
                    value: "keep" as const,
                    label: moneyDateLabel(initial.effectiveAt, zone()),
                  },
                ]
              : []),
            { value: "today" as const, label: "Today" },
            { value: "yesterday" as const, label: "Yesterday" },
          ]}
          value={date === "keep" && !initial.effectiveAt ? "today" : date}
          disabled={disabled}
          onPick={setDate}
        />
        {read?.receiptSays ? (
          <Text className="-mt-2 text-xs text-muted-foreground">
            {read.receiptSays}
          </Text>
        ) : null}
        <FormField
          label="Summary (optional)"
          value={summary}
          placeholder="What it was for"
          editable={!disabled}
          maxLength={200}
          onChangeText={setSummary}
        />
        {initial.receipt && read ? (
          <ReceiptSourceBlock
            attachmentId={initial.receipt.attachmentId}
            source={read.source}
          />
        ) : null}
        <Text className="text-xs text-muted-foreground">
          Records money already paid. Nothing changes until you confirm the
          refreshed review.
        </Text>
        {error ? (
          <Text accessibilityRole="alert" className="text-sm text-destructive">
            {error}
          </Text>
        ) : null}
        <ActionButton disabled={disabled} onPress={save}>
          Save and review
        </ActionButton>
      </BottomSheetKeyboardAwareScrollView>
    </BottomSheetInputProvider>
  )
}
