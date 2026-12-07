import { Text } from "@/components/ui/text"
import type { ReactNode } from "react"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { FlatScreen } from "./flat"

/**
 * Full-screen step of the Shopping join flow (anything that types is full
 * screen, never a sheet), flat (Workshop scan-to-join 02 v2): plain top bar,
 * a heading and lede, the fields, and the actions under them on the same
 * surface.
 */
export function ShoppingFormScreen({
  title = "",
  heading,
  lede,
  onBack,
  onClose,
  closeLabel = "Close",
  trailing,
  footer,
  banner,
  children,
}: {
  title?: string
  heading: string
  lede?: ReactNode
  onBack?: () => void
  onClose?: () => void
  closeLabel?: string
  trailing?: ReactNode
  footer?: ReactNode
  /** Full-width strip under the lede (an info or error banner). */
  banner?: ReactNode
  children?: ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <FlatScreen
      closeLabel={onBack ? "Back" : closeLabel}
      keyboard
      kind={onBack ? "back" : "close"}
      onClose={onBack ?? onClose ?? (() => undefined)}
      title={title}
      trailing={trailing}
    >
      <View style={{ flexGrow: 1, paddingBottom: insets.bottom }}>
        <View style={{ gap: 6, paddingHorizontal: 18, paddingTop: 10 }}>
          <Text
            accessibilityRole="header"
            className="text-[26px] font-extrabold tracking-[-0.5px] [-rn-line-height:32] text-foreground"
          >
            {heading}
          </Text>
          {lede ? (
            <Text className="text-[16px] [-rn-line-height:22] text-muted-foreground">
              {lede}
            </Text>
          ) : null}
        </View>
        {banner ? <View style={{ marginTop: 16 }}>{banner}</View> : null}
        <View style={{ gap: 14, marginTop: 18, paddingHorizontal: 18 }}>
          {children}
        </View>
        {footer ? (
          <View style={{ gap: 4, paddingHorizontal: 18, paddingTop: 22 }}>
            {footer}
          </View>
        ) : null}
      </View>
    </FlatScreen>
  )
}
