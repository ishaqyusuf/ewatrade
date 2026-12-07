import { StartupSplash } from "@/components/mobile/startup-splash"
import {
  markWelcomeStepsSeen,
  readWelcomeStepsSeen,
  setFirstLaunchShopHandoff,
} from "@/lib/first-launch"
import {
  type FirstLaunchRoute,
  resolveFirstLaunchRoute,
} from "@/lib/first-launch-core"
import type { ShopHandoffCheck } from "@/lib/shop-handoff-core"
import { useOnboardingStore } from "@/store/onboardingStore"
import { useTRPCClient } from "@/trpc/client"
import { type Href, Redirect } from "expo-router"
import { useEffect, useState } from "react"

/** Owned by the shopper screens (`/shop/continue`, "Continue at <Shop>?"). */
const SHOP_CONTINUE_HREF = "/shop/continue" as Href

type ShopHandoffClient = ReturnType<typeof useTRPCClient>["shop"]["handoff"]

/**
 * The start route's login branch: splash → install handoff check →
 * `/shop/continue` for a shop, else the welcome steps once, else login.
 */
export function FirstLaunchGate() {
  const client = useTRPCClient()
  const hydrated = useOnboardingStore((state) => state.hasHydrated)
  const returningUser = useOnboardingStore(
    (state) => state.hasCompletedOnboarding,
  )
  const [route, setRoute] = useState<FirstLaunchRoute | null>(null)

  useEffect(() => {
    if (!hydrated || route) return
    let cancelled = false
    void resolveFirstLaunchRoute({
      returningUser,
      welcomeSeen: readWelcomeStepsSeen,
      checkShopHandoff: () => checkShopHandoff(client.shop.handoff),
    }).then((next) => {
      if (cancelled) return
      if (next.kind === "shop") {
        setFirstLaunchShopHandoff(next.handoff)
        // A shopper from a shop code never gets the business intro later.
        void markWelcomeStepsSeen().catch(() => undefined)
      }
      setRoute(next)
    })
    return () => {
      cancelled = true
    }
  }, [client, hydrated, returningUser, route])

  if (!route) return <StartupSplash />
  if (route.kind === "shop") return <Redirect href={SHOP_CONTINUE_HREF} />
  if (route.kind === "welcome") return <Redirect href="/welcome" />
  return <Redirect href="/login" />
}

/**
 * Loads the helper lazily: it imports `expo-application`, whose native module
 * an older binary (before the Preview rebuild) lacks, and the import throws.
 * Then this install simply has no handoff and gets the welcome steps.
 */
async function checkShopHandoff(
  handoff: ShopHandoffClient,
): Promise<ShopHandoffCheck> {
  let helper: typeof import("@/lib/shop-handoff")
  try {
    helper = require("@/lib/shop-handoff") as typeof import(
      "@/lib/shop-handoff",
    )
  } catch {
    return { kind: "none", pasteOffered: false, alreadyChecked: false }
  }
  return helper.checkShopHandoffOnFirstLaunch(helper.shopHandoffApi(handoff))
}
