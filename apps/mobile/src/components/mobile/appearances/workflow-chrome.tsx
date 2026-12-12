import type { WorkflowModalChromeProps } from "@/components/mobile/workflow-modal-screen"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColorScheme, useColors } from "@/hooks/use-color"
import { StatusBar } from "expo-status-bar"
import { VariableContextProvider } from "nativewind"
import type { ReactNode } from "react"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { SearchFooterScope } from "../search-footer-scope"

// WorkflowModalScreen retains the shared authentication, role and close-route policy.
export function MobileWorkflowChrome({
  children,
  closeLabel,
  hideHeader,
  title,
  onClose,
  onBack,
  backLabel,
  trailing,
}: WorkflowModalChromeProps & {
  /** Replaces the X with a back chevron for a nested view (Green Till). */
  onBack?: () => void
  backLabel?: string
  /** Optional trailing control. */
  trailing?: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const { colorScheme } = useColorScheme()
  return (
    <VariableContextProvider value={{ "--workflow-shell-top": insets.top }}>
      <View className="flex-1 bg-background pt-[var(--workflow-shell-top)]">
        <StatusBar
          animated
          backgroundColor={colors.background}
          style={colorScheme === "dark" ? "light" : "dark"}
        />
        {!hideHeader ? (
          <View className="min-h-[69px] flex-row items-center gap-2 pl-2.5 pr-[22px] py-1">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={onBack ? (backLabel ?? "Back") : closeLabel}
              onPress={onBack ?? onClose}
              haptic
              className="size-12 items-center justify-center rounded-full active:bg-accent"
            >
              <Icon
                name={onBack ? "ChevronLeft" : "X"}
                className="size-6 text-foreground"
              />
            </Pressable>
            <Text
              accessibilityRole="header"
              className="min-w-0 flex-1 text-[21px] leading-[26px] font-bold tracking-tight text-foreground"
            >
              {title}
            </Text>
            {trailing}
          </View>
        ) : null}
        <SearchFooterScope className="min-h-0 flex-1 bg-background">
          {children}
        </SearchFooterScope>
      </View>
    </VariableContextProvider>
  )
}
