import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { useColors } from "@/hooks/use-color"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { Keyboard, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

/**
 * Login-screen "Scan code" pill, bottom-left (the QA button keeps the
 * bottom-right on preview builds). Scans a shop or shopping access code
 * without signing in. Hidden while the keyboard is up.
 */
export function ShoppingScanCodeButton() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const colors = useColors()
  const [keyboardVisible, setKeyboardVisible] = useState(Keyboard.isVisible())
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () =>
      setKeyboardVisible(true),
    )
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardVisible(false),
    )
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  if (!isShoppingErrandEnabled() || keyboardVisible) return null
  return (
    <View
      pointerEvents="box-none"
      style={{
        bottom: Math.max(insets.bottom, 12) + 16,
        left: Math.max(insets.left, 16),
        position: "absolute",
        zIndex: 50,
      }}
    >
      <View
        style={{
          borderRadius: 24,
          elevation: 6,
          shadowColor: colors.primary,
          shadowOffset: { width: 0, height: 8 },
          shadowOpacity: 0.35,
          shadowRadius: 12,
        }}
      >
        <Pressable
          accessibilityHint="Scan a code from a business to start shopping"
          accessibilityRole="button"
          className="h-12 flex-row items-center gap-2 rounded-full bg-primary pl-3.5 pr-[18px]"
          haptic
          onPress={() => router.push("/shopping-join" as never)}
          testID="login-scan-code"
        >
          <Icon
            className="size-[20px] text-primary-foreground"
            name="QrCodeScan"
          />
          <Text className="text-[15px] font-extrabold text-primary-foreground">
            Scan code
          </Text>
        </Pressable>
      </View>
    </View>
  )
}
