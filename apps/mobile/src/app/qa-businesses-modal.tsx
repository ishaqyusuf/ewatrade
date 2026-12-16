import { MobileWorkflowChrome } from "@/components/mobile/appearances/workflow-chrome"
import { QaBusinessesScreen } from "@/components/mobile/qa-businesses-screen"
import { useQaAccelerator } from "@/hooks/use-qa-accelerator"
import { Redirect, Stack, useRouter } from "expo-router"
import { useCallback } from "react"
import { useReducedMotion } from "react-native-reanimated"

// The business directory and its account sheet share the authorized QA gate.
export default function QaBusinessesModalRoute() {
  const qa = useQaAccelerator()
  const router = useRouter()
  const reduceMotion = useReducedMotion()
  const close = useCallback(() => {
    if (router.canGoBack()) router.back()
    else router.replace("/")
  }, [router])
  if (!qa.clientEnabled || !qa.capabilityAvailable || !qa.authorization)
    return <Redirect href="/" />
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          presentation: "fullScreenModal",
          // Reduce Motion fades instead of sliding, like the shared presets.
          animation: reduceMotion ? "fade" : "slide_from_bottom",
        }}
      />
      <MobileWorkflowChrome
        closeLabel="Close QA businesses"
        hideHeader={false}
        keyboardBottomOffset={0}
        title="QA businesses"
        onClose={close}
      >
        <QaBusinessesScreen onClose={close} />
      </MobileWorkflowChrome>
    </>
  )
}
