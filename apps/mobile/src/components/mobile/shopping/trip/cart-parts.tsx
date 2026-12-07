import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { GREEN_TILL_THEME } from "@/lib/green-till-theme"
import { useEffect } from "react"
import { View as NativeView } from "react-native"
import { FLAT_GUTTER, FlatDivider, useFlatColors } from "../flat"
import {
  type LocalLine,
  formatShoppingMinor,
  lineTotalMinor,
  productName,
} from "./cart-model"
import { ProductThumb } from "./product-thumb"

/** − n + without a text field (no keyboard in a cart row or a sheet). */
export function MiniStepper({
  value,
  onChange,
  label,
  min = 1,
  size = 34,
  removeAtMin = false,
  outlined = false,
}: {
  value: number
  onChange: (next: number) => void
  label: string
  min?: number
  size?: number
  /** At the minimum the − button removes the line instead. */
  removeAtMin?: boolean
  /** Flat rows: hairline-ringed buttons with no fill. */
  outlined?: boolean
}) {
  const colors = useColors()
  const flat = useFlatColors()
  const atMin = value <= min
  const button = (
    kind: "minus" | "plus",
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      accessibilityLabel={
        kind === "plus"
          ? `One more ${label}`
          : atMin && removeAtMin
            ? `Remove ${label}`
            : `One less ${label}`
      }
      accessibilityRole="button"
      disabled={disabled}
      haptic
      hitSlop={6}
      onPress={onPress}
      style={{
        alignItems: "center",
        backgroundColor: outlined ? "transparent" : colors.muted,
        borderColor: outlined ? flat.line : "transparent",
        borderRadius: size / 2,
        borderWidth: 1,
        height: size,
        justifyContent: "center",
        opacity: disabled ? 0.4 : 1,
        width: size,
      }}
    >
      <Icon
        className="size-[16px]"
        color={colors.foreground}
        name={
          kind === "plus" ? "Plus" : atMin && removeAtMin ? "Trash" : "Minus"
        }
      />
    </Pressable>
  )
  return (
    <View
      className={
        outlined ? "flex-row items-center" : "flex-row items-center gap-2"
      }
    >
      {button("minus", () => onChange(value - 1), atMin && !removeAtMin)}
      <Text
        accessibilityLabel={`Quantity ${value}`}
        className="min-w-[26px] text-center text-base font-extrabold tabular-nums text-foreground"
      >
        {String(value)}
      </Text>
      {button("plus", () => onChange(value + 1))}
    </View>
  )
}

export function CartLineRow({
  line,
  currencyCode,
  localUri,
  highlighted,
  onPress,
  onQuantity,
  divider,
}: {
  line: LocalLine
  currencyCode: string
  localUri: string | null
  highlighted: boolean
  onPress: () => void
  onQuantity: (next: number) => void
  divider: boolean
}) {
  const colors = useFlatColors()
  const total = lineTotalMinor(line)
  const name = productName(line.product)
  return (
    <Pressable
      accessibilityLabel={`${name}, ${line.quantity}`}
      accessibilityRole="button"
      className="w-full"
      haptic
      onPress={onPress}
      rippleColor="foreground"
      rippleOpacity={0.06}
    >
      {({ pressed }) => (
        <NativeView
          style={{
            alignItems: "center",
            backgroundColor: pressed
              ? colors.muted
              : highlighted
                ? colors.highlight
                : "transparent",
            flexDirection: "row",
            gap: 12,
            paddingHorizontal: FLAT_GUTTER,
            paddingVertical: 12,
          }}
        >
          {divider ? <FlatDivider inset={82} position="top" /> : null}
          <ProductThumb localUri={localUri} product={line.product} size={52} />
          <View className="min-w-0 flex-1">
            <Text
              className={
                line.product.name
                  ? "text-[16px] font-bold [-rn-line-height:22] text-foreground"
                  : "text-[16px] font-bold italic [-rn-line-height:22] text-muted-foreground"
              }
              numberOfLines={2}
            >
              {name}
            </Text>
            {line.unitPriceMinor === null ? (
              <Text className="text-[14px] font-bold [-rn-line-height:20] text-tint-amber-foreground">
                Price not listed
              </Text>
            ) : (
              <Text className="text-[14px] tabular-nums [-rn-line-height:20] text-muted-foreground">
                {`${formatShoppingMinor(line.unitPriceMinor, currencyCode)} each`}
              </Text>
            )}
          </View>
          <View className="items-end gap-1.5">
            <Text
              className={
                total === null
                  ? "text-[16px] font-extrabold tabular-nums [-rn-line-height:22] text-muted-foreground"
                  : "text-[16px] font-extrabold tabular-nums [-rn-line-height:22] text-foreground"
              }
            >
              {total === null ? "—" : formatShoppingMinor(total, currencyCode)}
            </Text>
            <MiniStepper
              label={name}
              onChange={onQuantity}
              outlined
              removeAtMin
              size={34}
              value={line.quantity}
            />
          </View>
        </NativeView>
      )}
    </Pressable>
  )
}

export type UndoNotice = {
  id: number
  text: string
  undo: (() => void) | null
}

/**
 * "Added …" / "Removed …" with Undo, full width. At the top edge while the
 * camera is docked, otherwise above the footer. Hides after a few seconds.
 */
export function UndoBar({
  notice,
  onDone,
  top,
  bottom,
}: {
  notice: UndoNotice | null
  onDone: () => void
  top?: number
  bottom?: number
}) {
  const palette = GREEN_TILL_THEME[useColorScheme().colorScheme]
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(onDone, 4_500)
    return () => clearTimeout(timer)
  }, [notice, onDone])
  if (!notice) return null
  return (
    <NativeView
      pointerEvents="box-none"
      style={[
        { left: 12, position: "absolute", right: 12 },
        top === undefined ? { bottom: bottom ?? 12 } : { top },
      ]}
    >
      <View
        accessibilityLiveRegion="polite"
        className="flex-row items-center gap-2.5 rounded-2xl bg-foreground px-4 py-3 shadow-sm"
      >
        <View className="size-6 items-center justify-center rounded-full bg-gold">
          <Icon
            className="size-[14px]"
            color={palette.goldForeground}
            name="Check"
          />
        </View>
        <Text
          className="min-w-0 flex-1 text-sm font-bold text-background"
          numberOfLines={1}
        >
          {notice.text}
        </Text>
        {notice.undo ? (
          <Pressable
            accessibilityLabel={`Undo: ${notice.text}`}
            accessibilityRole="button"
            haptic
            hitSlop={8}
            onPress={() => {
              notice.undo?.()
              onDone()
            }}
          >
            <Text className="text-sm font-extrabold text-gold">Undo</Text>
          </Pressable>
        ) : null}
      </View>
    </NativeView>
  )
}
