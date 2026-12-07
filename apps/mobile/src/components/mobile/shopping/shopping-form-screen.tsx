import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { Text } from "@/components/ui/text"
import type { ReactNode } from "react"
import { View } from "react-native"
import { KeyboardAwareScrollView } from "react-native-keyboard-controller"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/**
 * Full-screen step of the Shopping join flow (anything that types is full
 * screen, never a sheet): workflow chrome, a heading and lede, the fields,
 * and the actions floating plainly at the bottom.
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
  children?: ReactNode
}) {
  const insets = useSafeAreaInsets()
  return (
    <MobileWorkflowChrome
      backLabel="Back"
      closeLabel={closeLabel}
      hideHeader={false}
      keyboardBottomOffset={24}
      onBack={onBack}
      onClose={onClose ?? (() => undefined)}
      title={title}
      trailing={trailing}
    >
      <KeyboardAwareScrollView
        bottomOffset={24}
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: insets.bottom + 16,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 6 }}>
          <Text
            accessibilityRole="header"
            className="text-[26px] font-extrabold tracking-[-0.6px] [-rn-line-height:32] text-foreground"
          >
            {heading}
          </Text>
          {lede ? (
            <Text className="text-[15px] [-rn-line-height:22] text-muted-foreground">
              {lede}
            </Text>
          ) : null}
        </View>
        <View style={{ gap: 14, marginTop: 22 }}>{children}</View>
        <View style={{ flexGrow: 1, minHeight: 20 }} />
        {footer ? <View style={{ gap: 8 }}>{footer}</View> : null}
      </KeyboardAwareScrollView>
    </MobileWorkflowChrome>
  )
}
