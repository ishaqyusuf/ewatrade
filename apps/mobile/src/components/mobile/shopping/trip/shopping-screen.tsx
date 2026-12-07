import { ScreenBar } from "@/components/mobile/green-till/screen-bar"
import { useColors } from "@/hooks/use-color"
import { type ReactNode, useState } from "react"
import { ScrollView, View } from "react-native"
import {
  KeyboardAwareScrollView,
  KeyboardStickyView,
} from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/**
 * Shopping screen chrome (Workshop shopping-trip 01): round close/back,
 * centred title, the body, and actions floating plainly at the bottom.
 * `keyboard` makes the body ride the keyboard (forms).
 */
export function ShoppingScreen({
  title,
  kind = "back",
  closeLabel,
  onClose,
  trailing,
  header,
  footer,
  keyboard = false,
  scroll = true,
  children,
  testID,
}: {
  title: string
  kind?: "back" | "close"
  closeLabel: string
  onClose: () => void
  trailing?: ReactNode
  /** In place of the screen bar (the trips home header). */
  header?: ReactNode
  footer?: ReactNode
  keyboard?: boolean
  scroll?: boolean
  children: ReactNode
  testID?: string
}) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  // The footer rides on top of the keyboard, so a focused field has to clear
  // the footer as well, not just the keyboard.
  const [footerHeight, setFooterHeight] = useState(0)
  const bodyStyle = {
    flexGrow: 1,
    gap: 14,
    paddingBottom: footer ? 24 : insets.bottom + 24,
    paddingHorizontal: 18,
    paddingTop: 6,
  }
  return (
    <View
      style={{
        backgroundColor: colors.background,
        flex: 1,
        paddingTop: insets.top + 8,
      }}
      testID={testID}
    >
      <View style={{ paddingBottom: 10, paddingHorizontal: 18 }}>
        {header ?? (
          <ScreenBar
            kind={kind}
            label={closeLabel}
            onPress={onClose}
            title={title}
            trailing={trailing}
          />
        )}
      </View>
      {!scroll ? (
        <View style={{ flex: 1 }}>{children}</View>
      ) : keyboard ? (
        <KeyboardAwareScrollView
          bottomOffset={(footer ? footerHeight : 0) + 16}
          contentContainerStyle={bodyStyle}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </KeyboardAwareScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={bodyStyle}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      )}
      {footer ? (
        // On screens that type, the action rides above the keyboard; the
        // home-indicator inset is dropped while the keyboard is up.
        <KeyboardStickyView
          enabled={Boolean(keyboard)}
          offset={{ closed: 0, opened: insets.bottom }}
        >
          <View
            onLayout={(event) =>
              setFooterHeight(event.nativeEvent.layout.height)
            }
            style={{
              backgroundColor: colors.background,
              gap: 10,
              paddingBottom: insets.bottom + 12,
              paddingHorizontal: 18,
              paddingTop: 8,
            }}
          >
            {footer}
          </View>
        </KeyboardStickyView>
      ) : null}
    </View>
  )
}

/** Blank Shopping background while this phone's saved trips load. */
export function ShoppingWaiting() {
  const colors = useColors()
  return <View style={{ backgroundColor: colors.background, flex: 1 }} />
}
