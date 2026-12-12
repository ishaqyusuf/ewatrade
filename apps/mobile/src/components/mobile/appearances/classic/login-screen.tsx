import { GreenTillAuthScreen } from "@/components/mobile/green-till/auth-screen"
import type { LoginPresentationProps } from "@/components/mobile/login/login-presentation"

export function ClassicLoginScreen({
  actions,
  children,
  footer,
}: LoginPresentationProps) {
  return (
    <GreenTillAuthScreen
      title="Sign in"
      actions={actions}
      spacing="dimmed"
      testID="green-gate-login"
    >
      {children}
      {footer}
    </GreenTillAuthScreen>
  )
}
