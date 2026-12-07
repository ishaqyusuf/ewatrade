import { Icon, type IconKeys } from "@/components/ui/icon"
import { Input } from "@/components/ui/input-2"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { cn } from "@/lib/utils"
import {
  formatCurrencyInput,
  getCurrencySymbol,
  normalizeCurrencyInput,
} from "@ewatrade/utils"
import { Image } from "expo-image"
import { useState } from "react"
import type { ReceiptPriceMode } from "./receipt-math"
import { shoppingPhotoSource } from "./receipt-photo-upload"

/** Product or receipt photo from private storage, or a quiet placeholder. */
export function ShoppingThumb({
  photoId,
  uri,
  size = 44,
  icon = "Package",
  label,
}: {
  photoId?: string | null
  /** A local file (a photo just taken) wins over the stored one. */
  uri?: string | null
  size?: number
  icon?: IconKeys
  label: string
}) {
  const colors = useColors()
  const [failed, setFailed] = useState(false)
  const source = uri
    ? { uri }
    : photoId && !failed
      ? shoppingPhotoSource(photoId)
      : null
  return (
    <View
      accessibilityLabel={label}
      accessible
      style={{
        alignItems: "center",
        backgroundColor: colors.muted,
        borderRadius: 12,
        height: size,
        justifyContent: "center",
        overflow: "hidden",
        width: size,
      }}
    >
      {source ? (
        <Image
          contentFit="cover"
          onError={() => setFailed(true)}
          source={source}
          style={{ height: size, width: size }}
        />
      ) : (
        <Icon className="size-[18px] text-muted-foreground" name={icon} />
      )}
    </View>
  )
}

/** A small "₦ 1,200" field for one receipt line or the receipt total. */
export function CompactMoneyInput({
  value,
  onChangeValue,
  currencyCode,
  accessibilityLabel,
  wide = false,
  testID,
  onFocus,
}: {
  value: string
  onChangeValue: (value: string) => void
  currencyCode: string
  accessibilityLabel: string
  wide?: boolean
  testID?: string
  onFocus?: () => void
}) {
  const colors = useColors()
  const [focused, setFocused] = useState(false)
  return (
    <View
      style={{
        alignItems: "center",
        backgroundColor: colors.card,
        borderColor: focused ? colors.primary : colors.border,
        borderRadius: 12,
        borderWidth: focused ? 2 : 1,
        flexDirection: "row",
        gap: 4,
        minHeight: 44,
        paddingHorizontal: focused ? 9 : 10,
        width: wide ? 150 : 116,
      }}
    >
      <Text className="text-base font-semibold text-muted-foreground">
        {getCurrencySymbol(currencyCode)}
      </Text>
      <Input
        accessibilityLabel={accessibilityLabel}
        expand
        inputTextAlign="right"
        keyboardType="decimal-pad"
        onBlur={() => setFocused(false)}
        onChangeText={(next) => onChangeValue(normalizeCurrencyInput(next))}
        onFocus={() => {
          setFocused(true)
          onFocus?.()
        }}
        placeholder="0"
        returnKeyType="done"
        selectTextOnFocus
        style={{ fontVariant: ["tabular-nums"], fontWeight: "700", height: 42 }}
        testID={testID}
        unstyled
        value={formatCurrencyInput(value)}
      />
    </View>
  )
}

/** Each / Line total: what the typed amount means. */
export function PriceModeToggle({
  mode,
  onChange,
  label,
}: {
  mode: ReceiptPriceMode
  onChange: (mode: ReceiptPriceMode) => void
  label: string
}) {
  return (
    <View
      accessibilityLabel={`${label} price type`}
      className="flex-row self-start rounded-full bg-muted p-0.5"
    >
      {(
        [
          ["each", "Each"],
          ["line", "Line total"],
        ] as const
      ).map(([value, text]) => {
        const selected = mode === value
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn(
              "min-h-[30px] justify-center rounded-full px-3",
              selected && "bg-card shadow-sm",
            )}
            haptic
            key={value}
            onPress={() => onChange(value)}
          >
            <Text
              className={cn(
                "text-xs font-bold",
                selected ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {text}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

/** − 3 + for the till's count. */
export function TillCountStepper({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (value: number) => void
  label: string
}) {
  const colors = useColors()
  const button = (icon: IconKeys, next: number, disabled: boolean) => (
    <View className="overflow-hidden rounded-full">
      <Pressable
        accessibilityLabel={`${icon === "Minus" ? "One less" : "One more"} ${label}`}
        accessibilityRole="button"
        className="size-10 items-center justify-center rounded-full bg-muted"
        disabled={disabled}
        haptic
        onPress={() => onChange(next)}
      >
        <Icon
          className="size-[16px]"
          color={disabled ? colors.mutedForeground : colors.foreground}
          name={icon}
        />
      </Pressable>
    </View>
  )
  return (
    <View className="flex-row items-center gap-3">
      {button("Minus", value - 1, value <= 1)}
      <Text
        accessibilityLabel={`${label}: ${value}`}
        className="min-w-[28px] text-center text-lg font-extrabold tabular-nums text-foreground"
      >
        {value}
      </Text>
      {button("Plus", value + 1, false)}
    </View>
  )
}
