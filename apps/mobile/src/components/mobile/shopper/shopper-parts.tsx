import { BusinessLogoMark } from "@/components/mobile/business-logo/business-logo-mark"
import { useFlatColors } from "@/components/mobile/shopping/flat"
import { Icon, type IconKeys } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { BottomSheetView } from "@gorhom/bottom-sheet"
import { Image } from "expo-image"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { Text as NativeText, View } from "react-native"
import { businessInitials, catalogPhotoUri } from "./shopper-format"

/** The shop's logo, or its initials on a tint (Workshop `K.logo`). */
export function ShopLogo({
  name,
  logoPath,
  size = 40,
}: {
  name: string
  logoPath: string | null | undefined
  size?: number
}) {
  const colors = useFlatColors()
  const radius = Math.round(size * 0.28)
  return (
    <BusinessLogoMark
      fallback={
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.mint,
            borderRadius: radius,
            height: size,
            justifyContent: "center",
            width: size,
          }}
        >
          <NativeText
            style={{
              color: colors.mintForeground,
              fontSize: Math.round(size * 0.36),
              fontWeight: "800",
            }}
          >
            {businessInitials(name)}
          </NativeText>
        </View>
      }
      path={logoPath}
      radius={radius}
      size={size}
    />
  )
}

/** A catalog photo (public), or a muted box when there is none. */
export function CatalogPhoto({
  path,
  size,
  variant = "thumbnail",
  radius = 12,
}: {
  path: string | null | undefined
  size: number | "full"
  variant?: "thumbnail" | "card"
  radius?: number
}) {
  const colors = useFlatColors()
  const [failed, setFailed] = useState(false)
  const uri = failed ? null : catalogPhotoUri(path, variant)
  const box =
    size === "full"
      ? { aspectRatio: 1, width: "100%" as const }
      : { height: size, width: size }
  return (
    <View
      style={{
        ...box,
        alignItems: "center",
        backgroundColor: colors.muted,
        borderRadius: radius,
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {uri ? (
        <Image
          contentFit="cover"
          onError={() => setFailed(true)}
          source={{ uri }}
          style={{ height: "100%", width: "100%" }}
        />
      ) : (
        <Icon
          className={size === "full" ? "size-[48px]" : "size-[22px]"}
          color={colors.mutedForeground}
          name="Package"
        />
      )}
    </View>
  )
}

/**
 * A bottom sheet for a few choices (no keyboard), running the chosen action
 * only once it has closed so a route push never fights the closing sheet.
 */
export function ShopperSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title?: string
  onClose: () => void
  children: (choose: (action: () => void) => void) => ReactNode
}) {
  const sheet = useModal()
  const next = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (open) sheet.present()
    else sheet.dismiss()
  }, [open, sheet.present, sheet.dismiss])
  const choose = (action: () => void) => {
    next.current = action
    sheet.dismiss()
  }
  return (
    <Modal
      enableDynamicSizing
      hideHeader={!title}
      onDismiss={() => {
        const action = next.current
        next.current = null
        onClose()
        action?.()
      }}
      ref={sheet.ref}
      snapPoints={[]}
      title={title}
    >
      <BottomSheetView style={{ gap: 10, paddingBottom: 20 }}>
        {children(choose)}
      </BottomSheetView>
    </Modal>
  )
}

/** Small coloured tag (Workshop `.f-tag`). */
export function ShopTag({
  label,
  tone = "muted",
}: {
  label: string
  tone?: "muted" | "amber" | "mint" | "sky" | "lilac"
}) {
  const colors = useFlatColors()
  const palette = {
    muted: [colors.muted, colors.mutedForeground],
    amber: [colors.amber, colors.amberForeground],
    mint: [colors.mint, colors.mintForeground],
    sky: [colors.sky, colors.skyForeground],
    lilac: [colors.sky, colors.skyForeground],
  }[tone]
  return (
    <View
      style={{
        alignSelf: "flex-start",
        backgroundColor: palette[0],
        borderRadius: 999,
        paddingHorizontal: 9,
        paddingVertical: 3,
      }}
    >
      <NativeText
        style={{
          color: palette[1],
          fontSize: 12,
          fontWeight: "700",
          lineHeight: 16,
        }}
      >
        {label}
      </NativeText>
    </View>
  )
}

/** Plain text button (Workshop `.btn.text`). */
export function TextButton({
  label,
  icon,
  onPress,
  tone = "default",
  testID,
}: {
  label: string
  icon?: IconKeys
  onPress: () => void
  tone?: "default" | "danger"
  testID?: string
}) {
  const colors = useFlatColors()
  const color = tone === "danger" ? colors.destructive : colors.foreground
  return (
    <Pressable
      accessibilityRole="button"
      className="min-h-12 w-full flex-row items-center justify-center gap-2 rounded-xl"
      haptic
      onPress={onPress}
      rippleColor="foreground"
      testID={testID}
    >
      {icon ? <Icon className="size-[18px]" color={color} name={icon} /> : null}
      <Text
        className={
          tone === "danger"
            ? "text-[16px] font-bold text-destructive"
            : "text-[16px] font-bold text-foreground"
        }
      >
        {label}
      </Text>
    </Pressable>
  )
}

/** Round − n + stepper for a quantity. */
export function QuantityStepper({
  value,
  onChange,
  label,
  size = 34,
  max = 999,
}: {
  value: number
  onChange: (next: number) => void
  label: string
  size?: number
  max?: number
}) {
  const colors = useFlatColors()
  const button = (kind: "minus" | "plus") => {
    const disabled = kind === "minus" ? value <= 1 : value >= max
    return (
      <Pressable
        accessibilityLabel={
          kind === "plus" ? `One more ${label}` : `One less ${label}`
        }
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        haptic
        hitSlop={6}
        noRipple
        onPress={() => onChange(kind === "plus" ? value + 1 : value - 1)}
      >
        <View
          style={{
            alignItems: "center",
            backgroundColor: colors.muted,
            borderRadius: size / 2,
            height: size,
            justifyContent: "center",
            opacity: disabled ? 0.4 : 1,
            width: size,
          }}
        >
          <Icon
            className="size-[16px]"
            color={colors.foreground}
            name={kind === "plus" ? "Plus" : "Minus"}
          />
        </View>
      </Pressable>
    )
  }
  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
      {button("minus")}
      <Text
        accessibilityLabel={`Quantity ${value}`}
        className="min-w-[28px] text-center text-[16px] font-extrabold tabular-nums text-foreground"
      >
        {value}
      </Text>
      {button("plus")}
    </View>
  )
}
