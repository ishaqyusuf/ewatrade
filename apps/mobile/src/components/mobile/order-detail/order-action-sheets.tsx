import {
  ClassicOrderActionStack,
  ClassicOrderActionSummary,
  ClassicOrderActionWarning,
  ClassicOrderConfirmationDetail,
  ClassicOrderPaymentChoice,
} from "@/components/mobile/appearances/classic/order-action-presentation"
import { ConnectedOrderPayment } from "@/components/mobile/finance/connected-order-payment"
import { FormField } from "@/components/mobile/form-field"
import { FullScreenModal } from "@/components/mobile/full-screen-form"
import { MoneyField } from "@/components/mobile/money-field"
import { StatusBanner } from "@/components/mobile/status-banner"
import { BottomSheetKeyboardAwareScrollView } from "@/components/ui/bottom-sheet-keyboard-aware-scroll-view"
import { Modal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import {
  ORDER_PAYMENT_METHODS,
  type OrderFulfilmentConfirmation,
} from "@/lib/order-action-sheet-model"
import type { RouterInputs } from "@ewatrade/api/trpc/routers/_app"
import { majorToMinor, minorToMajorInput } from "@ewatrade/utils"
import {
  type BottomSheetModal,
  BottomSheetScrollView,
} from "@gorhom/bottom-sheet"
import { type ReactNode, forwardRef, useState } from "react"
import { useWindowDimensions } from "react-native"

export type OrderPaymentMethod =
  RouterInputs["orders"]["recordPayment"]["method"]

export const OrderPaymentSheet = forwardRef<
  BottomSheetModal,
  {
    amountPaid: string
    balanceMinor?: number
    balanceLabel: string
    currencyCode: string
    error: string | null
    isLoading: boolean
    isOffline: boolean
    onAmountPaidChange: (value: string) => void
    onCancel: () => void
    onConfirm: () => void
    onPaymentMethodChange: (value: OrderPaymentMethod) => void
    onReferenceChange: (value: string) => void
    paymentMethod: OrderPaymentMethod
    quickFill?: ReactNode
    /** Where the money lands (Into row), under the method. */
    accountField?: ReactNode
    attachment?: ReactNode
    connectedOrder?: {
      orderId: string
      storeId: string
      onVerified: (paymentId: string) => Promise<void>
    }
    reference: string
  }
>(function OrderPaymentSheet(
  {
    amountPaid,
    balanceMinor,
    balanceLabel,
    currencyCode,
    error,
    isLoading,
    isOffline,
    onAmountPaidChange,
    onCancel,
    onConfirm,
    onPaymentMethodChange,
    onReferenceChange,
    paymentMethod,
    quickFill,
    accountField,
    attachment,
    connectedOrder,
    reference,
  },
  ref,
) {
  const [open, setOpen] = useState(false)
  const [connected, setConnected] = useState(false)
  const [checking, setChecking] = useState(false)
  return (
    <FullScreenModal
      ref={ref}
      title={connected ? "Verify bank payment" : "Record payment"}
      closeDisabled={checking || Boolean(attachment && isLoading)}
      onBack={
        connected
          ? () => {
              if (!checking) setConnected(false)
            }
          : undefined
      }
      backLabel={connected ? "Back to payment" : undefined}
      onChange={(index) => setOpen(index >= 0)}
      onDismiss={() => {
        setConnected(false)
        setChecking(false)
      }}
      footer={
        connected ? undefined : (
          <ClassicOrderActionStack
            actionLabel="Save payment"
            disabled={isOffline}
            isLoading={isLoading}
            loadingLabel="Saving…"
            onCancel={onCancel}
            onConfirm={onConfirm}
          />
        )
      }
    >
      <View className="flex-1">
        <BottomSheetKeyboardAwareScrollView
          bottomOffset={24}
          extraKeyboardSpace={24}
          keyboardShouldPersistTaps="handled"
        >
          <View className="gap-5 px-5 pb-6 pt-1">
            <ClassicOrderActionSummary
              label="Balance due"
              value={balanceLabel}
            />
            {attachment}
            {error && !connected ? (
              <StatusBanner
                icon="AlertCircle"
                message={error}
                title="Payment was not recorded"
                tone="destructive"
              />
            ) : null}
            {connected ? null : quickFill}
            {balanceMinor !== undefined ? (
              <View className="flex-row flex-wrap gap-2">
                {[
                  ["Full", balanceMinor],
                  ["Half", Math.floor(balanceMinor / 2)],
                ].map(([label, amount]) => (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    accessibilityLabel={`Use ${label} balance`}
                    disabled={
                      checking || isLoading || isOffline || Number(amount) <= 0
                    }
                    className="min-h-[44px] justify-center rounded-[14px] bg-tint-mint px-4"
                    onPress={() =>
                      onAmountPaidChange(minorToMajorInput(Number(amount)))
                    }
                  >
                    <Text className="text-sm font-bold text-tint-mint-foreground">
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <MoneyField
              editable={!checking && !isLoading && !isOffline}
              currencyCode={currencyCode}
              label={connected ? "Amount to verify" : "Amount received"}
              onChangeValue={onAmountPaidChange}
              value={amountPaid}
            />
            {open && connectedOrder ? (
              <ConnectedOrderPayment
                key={`${connectedOrder.storeId}:${connectedOrder.orderId}`}
                {...connectedOrder}
                currencyCode={currencyCode}
                amountMinor={majorToMinor(amountPaid)}
                balanceDueMinor={balanceMinor}
                allowed={!isLoading && !isOffline}
                active={connected}
                onOpen={() => setConnected(true)}
                onBusy={setChecking}
              />
            ) : null}
            {connected ? null : (
              <View className="gap-2">
                <Text className="text-sm font-bold text-foreground">
                  Payment method
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {ORDER_PAYMENT_METHODS.map(([value, label]) => (
                    <ClassicOrderPaymentChoice
                      key={value}
                      label={label}
                      selected={paymentMethod === value}
                      onPress={() => onPaymentMethodChange(value)}
                    />
                  ))}
                </View>
                {accountField}
                <FormField
                  label="Reference"
                  onChangeText={onReferenceChange}
                  placeholder="Optional"
                  value={reference}
                />
              </View>
            )}
          </View>
        </BottomSheetKeyboardAwareScrollView>
      </View>
    </FullScreenModal>
  )
})

OrderPaymentSheet.displayName = "OrderPaymentSheet"

export const OrderFulfilmentConfirmationSheet = forwardRef<
  BottomSheetModal,
  {
    error: string | null
    isLoading: boolean
    onCancel: () => void
    onConfirm: () => void
    presentation: OrderFulfilmentConfirmation | null
  }
>(function OrderFulfilmentConfirmationSheet(
  { error, isLoading, onCancel, onConfirm, presentation },
  ref,
) {
  const { height } = useWindowDimensions()
  const largeTextLayout = useLargeTextLayout()

  return (
    <Modal
      maxDynamicContentSize={Math.round(
        height * (largeTextLayout ? 0.92 : 0.64),
      )}
      ref={ref}
      snapPoints={[largeTextLayout ? "92%" : "64%"]}
      title={presentation?.title ?? "Fulfilment"}
    >
      {presentation ? (
        <View className="flex-1">
          <BottomSheetScrollView keyboardShouldPersistTaps="handled">
            <View className="gap-4 px-5 pb-5">
              <ClassicOrderActionSummary
                label={presentation.summaryLabel}
                value={presentation.summaryValue}
              />

              <ClassicOrderConfirmationDetail presentation={presentation} />

              {error ? (
                <StatusBanner
                  icon="AlertCircle"
                  message={error}
                  title="Fulfilment was not recorded"
                  tone="destructive"
                />
              ) : (
                <ClassicOrderActionWarning message={presentation.warning} />
              )}
            </View>
          </BottomSheetScrollView>
          <View className="border-t border-border px-5 pb-5 pt-3">
            <ClassicOrderActionStack
              actionLabel={presentation.actionLabel}
              isLoading={isLoading}
              loadingLabel="Recording…"
              onCancel={onCancel}
              onConfirm={onConfirm}
            />
          </View>
        </View>
      ) : null}
    </Modal>
  )
})

OrderFulfilmentConfirmationSheet.displayName =
  "OrderFulfilmentConfirmationSheet"
