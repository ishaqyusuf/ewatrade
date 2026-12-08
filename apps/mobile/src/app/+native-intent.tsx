import { isDevelopmentAppVariant } from "@/lib/app-variant"
import { resolveAssistantResponseLink } from "@/lib/assistant-response-link"
import {
  initializeCustomerConversationStore,
  setPendingCustomerTransfer,
} from "@/lib/customer-conversation-store"
import {
  resolveCustomerConversationQaPath,
  resolveCustomerDeepLink,
} from "@/lib/customer-deep-link"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { markWelcomeStepsSeen } from "@/lib/first-launch"
import { linkBypassesWelcome } from "@/lib/first-launch-core"
import { resolveGreenTillQaPath } from "@/lib/green-till-qa-link"
import { resolveOnboardingContinuationLink } from "@/lib/onboarding-continuation-link"
import {
  onboardingLinkConfiguration,
  savePendingOnboarding,
} from "@/lib/onboarding-continuation-store"
import { resolveSavedRecordLink } from "@/lib/saved-record-link"
import { resolveShopAppLink } from "@/lib/shop-app-link"
import { resolveShoppingCodeLink } from "@/lib/shopping-code-link"
import Constants from "expo-constants"

let continuationAttempt = 0

export async function redirectSystemPath({
  initial,
  path,
}: {
  initial: boolean
  path: string
}) {
  const resolved = await resolveSystemPath(path)
  // A link that opened the app on first launch skips the welcome steps.
  if (linkBypassesWelcome(initial, resolved))
    await markWelcomeStepsSeen().catch(() => undefined)
  return resolved
}

async function resolveSystemPath(path: string) {
  const greenTillQa = resolveGreenTillQaPath(
    path,
    __DEV__ && isDevelopmentAppVariant(),
  )
  if (greenTillQa) return greenTillQa
  const shop = resolveShopAppLink(path, {
    errandEnabled: isShoppingErrandEnabled(),
  })
  if (shop) return shop
  const shoppingCode = resolveShoppingCodeLink(path, {
    enabled: isShoppingErrandEnabled(),
  })
  if (shoppingCode) return shoppingCode
  try {
    const continuation = resolveOnboardingContinuationLink(
      path,
      onboardingLinkConfiguration(),
    )
    if (continuation) {
      await savePendingOnboarding(continuation)
      return `/continue-onboarding?attempt=${Date.now()}-${++continuationAttempt}`
    }
  } catch {
    // Never drop into a different signup session when secure persistence fails.
    return "/continue-onboarding?error=storage"
  }
  let dashboardUrl: string | undefined
  try {
    dashboardUrl = onboardingLinkConfiguration().dashboardUrl
  } catch {
    dashboardUrl = undefined
  }
  const response = resolveAssistantResponseLink(
    path,
    dashboardUrl,
    typeof Constants.expoConfig?.scheme === "string"
      ? Constants.expoConfig.scheme
      : "ewatrade",
  )
  if (response) return response
  const savedRecord = resolveSavedRecordLink(path, dashboardUrl)
  if (savedRecord) return savedRecord
  const qaPath = resolveCustomerConversationQaPath(path, __DEV__)
  if (qaPath) return qaPath

  const resolved = resolveCustomerDeepLink(path)
  if (resolved.pendingTransfer) {
    await initializeCustomerConversationStore()
    setPendingCustomerTransfer(resolved.pendingTransfer)
  }
  return resolved.path
}
