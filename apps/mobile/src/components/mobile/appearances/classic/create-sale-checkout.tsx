import { ActionButton } from "@/components/mobile/action-button"
import { OrderSummary } from "@/components/mobile/appearances/classic/order-summary"
import { BottomSearchFooter } from "@/components/mobile/bottom-search-footer"
import { CatalogFreeSaleSummaryRows } from "@/components/mobile/create-sale/catalog-free-sale-lines"
import { CheckoutMoneyAccountField } from "@/components/mobile/create-sale/checkout-money-account"
import { CheckoutReturnables } from "@/components/mobile/create-sale/checkout-returnables"
import {
  PAYMENT_METHODS,
  deliveryDateLabel,
} from "@/components/mobile/create-sale/create-sale-model"
import type { SaleStepViewProps } from "@/components/mobile/create-sale/create-sale-presentation"
import { MoneyField } from "@/components/mobile/money-field"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Switch } from "@/components/ui/switch"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { noteFloatingScroll } from "@/lib/floating-scroll-fade"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { cn } from "@/lib/utils"
import { formatMinorMoney, minorToMajorInput } from "@ewatrade/utils"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useState } from "react"
import { Platform } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"

const money = (minor: number, currency: string) =>
  formatMinorMoney(minor, currency).replace(/\.00(?=\D*$)/, "")

const PAYMENT_CHOICES: ReadonlyArray<
  readonly ["paid" | "part" | "pending", string, IconKeys]
> = [
  ["paid", "Paid in full", "Check"],
  ["part", "Part payment", "Wallet"],
  ["pending", "Payment pending", "Clock"],
]

const METHOD_ICON: Record<string, IconKeys> = {
  bank_transfer: "Building",
  cash: "Wallet",
  pos: "CreditCard",
}

/** Review the order before choosing payment and delivery. */
export function ClassicSaleCheckout({
  model,
  actionsHeight,
  onActionsHeightChange: setActionsHeight,
}: SaleStepViewProps) {
  const largeText = useLargeTextLayout()
  const colors = useColors()
  const { colorScheme } = useColorScheme()
  const palette = GREEN_TILL_THEME[colorScheme]
  const {
    isOffline,
    error,
    amountReceived,
    setAmountReceived,
    paymentMethod,
    setPaymentMethod,
    deliveryDueAt,
    deliveryPickerMode,
    setDeliveryPickerMode,
    setFulfillNowRequested,
    changeDeliveryDueAt,
    selectedRows,
    selectedCustomer,
    setStep,
    totalMinor,
    currencyCode,
    paymentSummary,
    fulfillmentOption,
    submit,
    isSubmitting,
  } = model
  const [enteringPartPayment, setEnteringPartPayment] = useState(false)
  const paymentChoice =
    paymentSummary.receivedMinor === totalMinor && totalMinor > 0
      ? "paid"
      : paymentSummary.receivedMinor > 0 || enteringPartPayment
        ? "part"
        : "pending"
  const balance = paymentSummary.balanceDueMinor
  const saleLineCount = selectedRows.length + model.catalogFreeLines.length
  const hasStockLines = selectedRows.some(
    (row) => row.offering.kind === "product_unit",
  )
  const itemCount = `${saleLineCount} ${saleLineCount === 1 ? "item" : "items"}`
  const methodLabel =
    PAYMENT_METHODS.find(([value]) => value === paymentMethod)?.[1] ?? "Cash"
  const initials = selectedCustomer?.name
    .split(/\s+/)
    .map((part) => Array.from(part)[0] ?? "")
    .slice(0, 2)
    .join("")
    .toUpperCase()

  return (
    <View className="flex-1">
      {/* The balance stays put while payment and order details scroll. */}
      <View className="px-4 pb-2">
        <OrderSummary
          label="Order total"
          amount={money(totalMinor, currencyCode)}
          pill={{
            label: isOffline ? "Will queue" : itemCount,
            tone: isOffline ? "offline" : "synced",
          }}
          sub={
            balance > 0
              ? `Balance due ${money(balance, currencyCode)} · received ${money(paymentSummary.receivedMinor, currencyCode)}`
              : `${methodLabel} · nothing left to collect`
          }
        />
      </View>
      <KeyboardAwareScrollView
        onScroll={noteFloatingScroll}
        scrollEventThrottle={16}
        className="flex-1"
        bottomOffset={actionsHeight + 12}
        extraKeyboardSpace={0}
        disableScrollOnKeyboardHide
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-2 px-4 pb-[var(--sale-actions-bottom)]">
          {error ? (
            <StatusBanner
              icon="AlertCircle"
              message={error}
              title="Could not confirm order"
              tone="destructive"
            />
          ) : null}
          {isOffline ? (
            <StatusBanner
              icon="Wind"
              message="The Order, amount received, payment method, and customer details will sync together when you reconnect."
              title="Offline checkout"
              tone="warning"
            />
          ) : null}
          <View className="border-b border-border py-1">
            <View className="min-h-[58px] flex-row items-center gap-3 border-b border-border py-2.5">
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: selectedCustomer
                    ? palette.lilac
                    : palette.sky,
                  borderRadius: 999,
                  height: 40,
                  justifyContent: "center",
                  width: 40,
                }}
              >
                {selectedCustomer ? (
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={{
                      color: palette.lilacForeground,
                      fontSize: 16,
                      fontWeight: "800",
                    }}
                  >
                    {initials}
                  </Text>
                ) : (
                  <Icon
                    className="size-[18px]"
                    color={palette.skyForeground}
                    name="ShoppingBag"
                  />
                )}
              </View>
              <View className="min-w-0 flex-1">
                <Text
                  numberOfLines={1}
                  className="text-base font-semibold text-foreground"
                >
                  {selectedCustomer?.name ?? "Walk-in customer"}
                </Text>
                <Text
                  numberOfLines={1}
                  className="text-sm text-muted-foreground"
                >
                  {selectedCustomer
                    ? [selectedCustomer.phone, selectedCustomer.email]
                        .filter(Boolean)
                        .join(" · ") || "No contact details"
                    : "No customer attached to this sale"}
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Change customer"
                accessibilityRole="button"
                className="min-h-11 justify-center px-1"
                haptic
                onPress={() => setStep("customer")}
              >
                <Text className="text-xs font-extrabold text-primary">
                  Change
                </Text>
              </Pressable>
            </View>
            <SectionLabel
              action={{
                label: "Edit",
                accessibilityLabel: "Edit sale items",
                onPress: () => setStep("items"),
              }}
            >
              Items
            </SectionLabel>
            {selectedRows.map(
              ({ id, offering, quantity, totalMinor: lineTotal }, index) => (
                <View
                  key={id}
                  className={cn(
                    "gap-2 py-2.5",
                    !largeText && "flex-row items-start justify-between",
                    index < selectedRows.length - 1 && "border-b border-border",
                  )}
                >
                  <View className="min-w-0 flex-1">
                    <Text className="text-base font-semibold text-foreground">
                      {offering.displayName}
                    </Text>
                    <Text className="text-sm text-muted-foreground">
                      {`${quantity} × ${money(offering.fixedPriceMinor ?? 0, offering.currencyCode)}`}
                    </Text>
                  </View>
                  <Text className="text-sm font-extrabold tabular-nums text-foreground">
                    {money(lineTotal ?? 0, offering.currencyCode)}
                  </Text>
                </View>
              ),
            )}
            <CatalogFreeSaleSummaryRows
              model={model}
              hasRowsAbove={selectedRows.length > 0}
            />
          </View>

          <SectionLabel>Payment</SectionLabel>
          <View className={cn("gap-2", !largeText && "flex-row")}>
            {PAYMENT_CHOICES.map(([choice, label, icon]) => {
              const on = paymentChoice === choice
              return (
                <Pressable
                  key={choice}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{
                    selected: on,
                    disabled: model.actionsLocked,
                  }}
                  disabled={model.actionsLocked}
                  haptic
                  onPress={() => {
                    setEnteringPartPayment(choice === "part")
                    if (choice === "paid")
                      setAmountReceived(minorToMajorInput(totalMinor))
                    else if (choice === "pending" || paymentChoice === "paid")
                      setAmountReceived("")
                  }}
                  className={cn(
                    "min-h-20 items-center justify-center gap-2 rounded-2xl border p-2",
                    !largeText && "flex-1",
                    on ? "border-primary bg-primary/10" : "border-border",
                  )}
                >
                  <Icon
                    name={icon}
                    className={cn(
                      "size-5",
                      on ? "text-primary" : "text-foreground",
                    )}
                  />
                  <Text
                    className={cn(
                      "text-center text-sm font-semibold",
                      on ? "text-primary" : "text-foreground",
                    )}
                  >
                    {label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
          <Text className="text-sm text-muted-foreground">
            {paymentChoice === "paid"
              ? `Collect ${money(totalMinor, currencyCode)} now`
              : paymentChoice === "part"
                ? "Enter what they paid now"
                : "Record now, collect later"}
          </Text>
          {paymentChoice !== "pending" ? (
            <View
              className={cn(
                "mt-1.5 gap-2",
                largeText ? "flex-col" : "flex-row",
              )}
            >
              {PAYMENT_METHODS.map(([value, label]) => {
                const on = paymentMethod === value
                return (
                  <Pressable
                    key={value}
                    accessibilityRole="radio"
                    accessibilityLabel={label}
                    accessibilityState={{
                      selected: on,
                      disabled: model.actionsLocked,
                    }}
                    disabled={model.actionsLocked}
                    haptic
                    onPress={() => setPaymentMethod(value)}
                    style={{
                      alignItems: "center",
                      backgroundColor: on ? colors.primary : colors.card,
                      borderRadius: 14,
                      flex: largeText ? undefined : 1,
                      flexDirection: largeText ? "row" : "column",
                      paddingVertical: 10,
                      gap: 7,
                      minHeight: 44,
                      justifyContent: "center",
                    }}
                  >
                    <Icon
                      className="size-[17px]"
                      color={on ? colors.primaryForeground : colors.foreground}
                      name={METHOD_ICON[value] ?? "Wallet"}
                    />
                    <Text
                      style={{
                        color: on
                          ? colors.primaryForeground
                          : colors.foreground,
                        fontSize: 14,
                        textAlign: "center",
                        fontWeight: "700",
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          ) : null}
          {paymentChoice === "part" ? (
            <View className="mt-1.5">
              <MoneyField
                editable={!model.actionsLocked}
                actionLabel="All amount paid"
                currencyCode={currencyCode}
                error={paymentSummary.error ?? undefined}
                label="Amount received"
                onActionPress={() =>
                  setAmountReceived(minorToMajorInput(totalMinor))
                }
                onChangeValue={setAmountReceived}
                placeholder="0.00"
                value={amountReceived}
              />
            </View>
          ) : null}
          <CheckoutMoneyAccountField
            accounts={model.paymentAccountList}
            disabled={model.actionsLocked}
            method={paymentMethod}
            methodLabel={methodLabel}
            onChoose={model.chooseAccount}
            onRecordPending={() => {
              setEnteringPartPayment(false)
              setAmountReceived("")
            }}
            onRetry={model.retryPaymentAccounts}
            receivedLabel={money(paymentSummary.receivedMinor, currencyCode)}
            state={model.accountState}
          />

          <CheckoutReturnables model={model} />

          <SectionLabel>Delivery</SectionLabel>
          <View className="border-b border-border py-1">
            <View className="min-h-[58px] flex-row items-center gap-3 border-b border-border py-2.5">
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: palette.sky,
                  borderRadius: 12,
                  height: 38,
                  justifyContent: "center",
                  width: 38,
                }}
              >
                <Icon
                  className="size-[18px]"
                  color={palette.skyForeground}
                  name="Calendar"
                />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-base font-semibold text-foreground">
                  {deliveryDateLabel(deliveryDueAt)}
                </Text>
                <Text className="text-sm text-muted-foreground">
                  Delivery due
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Change delivery date"
                accessibilityRole="button"
                className="min-h-11 justify-center px-1"
                disabled={model.actionsLocked}
                haptic
                onPress={() => setDeliveryPickerMode("date")}
              >
                <Text className="text-xs font-extrabold text-primary">
                  Date
                </Text>
              </Pressable>
              <Pressable
                accessibilityLabel="Change delivery time"
                accessibilityRole="button"
                className="min-h-11 justify-center px-1"
                disabled={model.actionsLocked}
                haptic
                onPress={() => setDeliveryPickerMode("time")}
              >
                <Text className="text-xs font-extrabold text-primary">
                  Time
                </Text>
              </Pressable>
            </View>
            {deliveryPickerMode ? (
              <View className="items-center border-b border-border py-2">
                <DateTimePicker
                  display={Platform.OS === "ios" ? "spinner" : "default"}
                  minimumDate={new Date()}
                  mode={deliveryPickerMode}
                  onChange={changeDeliveryDueAt}
                  value={deliveryDueAt}
                />
                {Platform.OS === "ios" ? (
                  <Pressable
                    accessibilityLabel="Close delivery picker"
                    className="min-h-11 justify-center px-4"
                    onPress={() => setDeliveryPickerMode(null)}
                  >
                    <Text className="font-bold text-primary">Done</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <View className="min-h-[58px] flex-row items-center gap-3 py-2.5">
              <View className="min-w-0 flex-1">
                <Text className="text-base font-semibold text-foreground">
                  {hasStockLines ? "Fulfil stock now" : "Mark as fulfilled"}
                </Text>
                <Text className="text-sm text-muted-foreground">
                  {fulfillmentOption.reason ??
                    (hasStockLines
                      ? "Commit reserved stock when you confirm"
                      : "Handed over or done when you confirm")}
                </Text>
              </View>
              <Switch
                accessibilityLabel="Fulfill goods stock when this order is confirmed"
                checked={fulfillmentOption.fulfillNow}
                disabled={
                  model.actionsLocked || !fulfillmentOption.canFulfillNow
                }
                onCheckedChange={setFulfillNowRequested}
              />
            </View>
          </View>
        </View>
      </KeyboardAwareScrollView>

      <BottomSearchFooter
        variant="action-bar"
        onHeightChange={setActionsHeight}
        accessibilityLabel="Checkout actions"
        onChangeText={() => undefined}
        placeholder=""
        searchVisible={false}
        totalCount={0}
        value=""
      >
        <ActionButton
          disabled={model.actionsLocked || model.accountBlocksConfirm}
          icon={isOffline ? "Clock" : "Check"}
          isLoading={isSubmitting}
          loadingLabel="Confirming sale"
          onPress={() => void submit()}
        >
          {`${isOffline ? "Queue order" : "Confirm sale"} · ${money(totalMinor, currencyCode)}`}
        </ActionButton>
      </BottomSearchFooter>
    </View>
  )
}

function SectionLabel({
  action,
  children,
}: {
  action?: { accessibilityLabel: string; label: string; onPress: () => void }
  children: string
}) {
  return (
    <View className="mt-3 min-h-8 flex-row items-center justify-between">
      <Text className="text-xl font-bold tracking-tight text-foreground">
        {children}
      </Text>
      {action ? (
        <Pressable
          accessibilityLabel={action.accessibilityLabel}
          accessibilityRole="button"
          className="min-h-11 justify-center px-1"
          haptic
          onPress={action.onPress}
        >
          <Text className="text-xs font-extrabold text-primary">
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}
