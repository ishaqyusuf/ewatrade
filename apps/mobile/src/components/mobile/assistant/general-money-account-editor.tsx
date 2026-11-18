import { BottomSheetInputProvider } from "@/components/ui/bottom-sheet-input-context"
import { BottomSheetKeyboardAwareScrollView } from "@/components/ui/bottom-sheet-keyboard-aware-scroll-view"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import {
  type GeneralAction,
  type MoneyAccountCreate,
  maskAccountNumber,
  moneyAccountCreateFromForm,
  moneyAccountCreateKinds,
  moneyAccountKindLabel,
} from "@ewatrade/assistant/general/contracts"
import { minorToMajorInput } from "@ewatrade/utils/currency"
import { useState } from "react"
import { ActionButton } from "../action-button"
import { FormField } from "../form-field"
import { MoneyField } from "../money-field"
import { ReceiptSourceBlock } from "./chat-photo"
import { receiptSourceNote } from "./native-receipt-source"

/** Name, type, bank, number and opening balance of a new account draft. */
export function GeneralMoneyAccountEditor(props: {
  initial: MoneyAccountCreate
  currencyCode: string
  disabled: boolean
  onSave: (payload: GeneralAction) => void
}) {
  const { initial, disabled } = props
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
  const [error, setError] = useState<string | null>(null)
  const save = () => {
    if (disabled) return
    const result = moneyAccountCreateFromForm(initial, {
      name,
      kind,
      bankName,
      accountNumber,
      balance,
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
        <FormField
          label="Name"
          value={name}
          editable={!disabled}
          maxLength={120}
          onChangeText={setName}
        />
        <View className="gap-2">
          <Text className="text-sm font-medium">Type</Text>
          <View className="flex-row flex-wrap gap-2">
            {moneyAccountCreateKinds.map((option) => (
              <ActionButton
                key={option}
                className="w-auto px-3"
                variant={kind === option ? "default" : "outline"}
                disabled={disabled}
                accessibilityState={{ selected: kind === option }}
                onPress={() => setKind(option)}
              >
                {moneyAccountKindLabel[option]}
              </ActionButton>
            ))}
          </View>
        </View>
        {kind !== "CASH" ? (
          <>
            <FormField
              label={kind === "MOBILE_MONEY" ? "Provider" : "Bank"}
              value={bankName}
              editable={!disabled}
              maxLength={100}
              onChangeText={setBankName}
            />
            <FormField
              label="Account number"
              value={accountNumber}
              placeholder={
                initial.accountNumber
                  ? `${maskAccountNumber(initial.accountNumber)} · type a new number to change it`
                  : "10 digits, or leave empty"
              }
              keyboardType="number-pad"
              editable={!disabled}
              maxLength={14}
              onChangeText={setAccountNumber}
            />
          </>
        ) : null}
        <MoneyField
          label="Opening balance"
          currencyCode={props.currencyCode}
          value={balance}
          onChangeValue={setBalance}
          editable={!disabled}
        />
        {initial.thenMove?.receipt ? (
          <ReceiptSourceBlock
            attachmentId={initial.thenMove.receipt.attachmentId}
            {...receiptSourceNote(
              initial.thenMove.receipt,
              initial.thenMove.effectiveAt,
            )}
          />
        ) : null}
        <Text className="text-xs text-muted-foreground">
          Counts as an opening balance, not income. Nothing changes until you
          confirm the refreshed review.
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
