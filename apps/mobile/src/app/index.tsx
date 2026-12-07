import { StartupSplash } from "@/components/mobile/startup-splash"
import { FirstLaunchGate } from "@/components/mobile/welcome/first-launch-gate"
import { useAuthContext } from "@/hooks/use-auth"
import { getCustomerConversationSession } from "@/lib/customer-conversation-store"
import {
  type MobileShell,
  getLastMobileShell,
} from "@/lib/customer-shell-preference"
import { resolveMobileEntryDestination } from "@/lib/mobile-entry-routing"
import { readPendingOnboarding } from "@/lib/onboarding-continuation-store"
import { startupAccessFailureState } from "@/lib/startup-splash-state"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { Redirect } from "expo-router"
import { useEffect, useState } from "react"

export default function StartRoute() {
  const [pendingSetup, setPendingSetup] = useState<boolean | null>(null)
  const [lastShell, setLastShell] = useState<MobileShell | null>(null)
  const auth = useAuthContext()
  const trpc = useTRPC()
  const accessProfile = useQuery(
    trpc.auth.getMobileAccessProfile.queryOptions(undefined, {
      enabled: auth.isAuthenticated,
      retry: false,
    }),
  )

  useEffect(() => {
    void readPendingOnboarding()
      .then((value) => setPendingSetup(Boolean(value)))
      .catch(() => setPendingSetup(false))
    void getLastMobileShell()
      .then(setLastShell)
      .catch(() => setLastShell("business"))
  }, [])

  useEffect(() => {
    if (!accessProfile.data) return
    if (
      auth.accessProfile?.setupPending === accessProfile.data.setupPending &&
      auth.accessProfile?.hasBusinessAccess ===
        accessProfile.data.hasBusinessAccess &&
      auth.accessProfile?.hasCustomerHistory ===
        accessProfile.data.hasCustomerHistory &&
      auth.accessProfile?.hasShops === accessProfile.data.hasShops
    ) {
      return
    }

    auth.updateAccessProfile(accessProfile.data)
  }, [accessProfile.data, auth])

  if (pendingSetup === null) return <StartupSplash />
  if (pendingSetup && !auth.isAuthenticated)
    return <Redirect href="/continue-onboarding" />

  if (
    !lastShell ||
    (auth.isAuthenticated &&
      (accessProfile.isPending ||
        (accessProfile.isError && accessProfile.isFetching)))
  ) {
    return <StartupSplash state="busy" />
  }

  if (auth.isAuthenticated && accessProfile.isError) {
    return (
      <StartupSplash
        state={startupAccessFailureState(accessProfile.error)}
        onRetry={() => void accessProfile.refetch()}
      />
    )
  }

  if (pendingSetup && !accessProfile.data?.setupPending)
    return <Redirect href="/continue-onboarding" />

  const guestSession = getCustomerConversationSession()
  const destination = resolveMobileEntryDestination({
    accessProfile: accessProfile.data ?? null,
    hasGuestCapability: Boolean(guestSession),
    hasSession: auth.isAuthenticated,
    lastShell,
  })

  if (destination.kind === "owner-setup")
    return <Redirect href="/owner-setup" />

  if (destination.kind === "customer") {
    const last = guestSession?.lastConversation
    return last ? (
      <Redirect
        href={{
          pathname: "/(customer)/conversations/[conversationId]",
          params: {
            conversationId: last.conversationId,
            publicToken: last.publicToken,
          },
        }}
      />
    ) : (
      <Redirect href="/(customer)/conversations" />
    )
  }

  if (destination.kind === "login") {
    // First launch: shop handoff → /shop/continue, else welcome steps once.
    return <FirstLaunchGate />
  }

  if (destination.kind === "shop") return <Redirect href="/shop" />

  if (destination.kind === "no-access") return <Redirect href="/no-access" />

  return <Redirect href="/dashboard" />
}
