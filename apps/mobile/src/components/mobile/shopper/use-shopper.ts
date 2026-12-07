import { useAuthContext } from "@/hooks/use-auth"
import { type MobileSession, setSession } from "@/lib/session-store"
import type { HandoffShop } from "@/lib/shop-handoff-core"
import { getShoppingInstallationId } from "@/lib/shopping-installation"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback } from "react"

export type Shop = HandoffShop
export type FollowedShop =
  RouterOutputs["shop"]["follows"]["list"]["shops"][number]
export type AgeBand = "AGE_13_TO_15" | "AGE_16_TO_17" | "ADULT"

export function shopHref(businessId: string) {
  return `/shop/${encodeURIComponent(businessId)}`
}

/** The shopper's followed shops (last opened first). */
export function useFollowedShops(enabled = true) {
  const trpc = useTRPC()
  return useQuery(
    trpc.shop.follows.list.queryOptions(undefined, {
      enabled,
      retry: false,
      staleTime: 30_000,
    }),
  )
}

/** A followed shop by business id, from the follows list. */
export function useFollowedShop(businessId: string) {
  const follows = useFollowedShops()
  const entry = follows.data?.shops.find(
    (item) => item.business.id === businessId,
  )
  return { follows, entry, shop: entry?.shop ?? null }
}

/** A guest session for this phone only (no business membership). */
export function guestSession(result: {
  token: string
  expiresAt: string | Date
  userId: string
}): MobileSession {
  return {
    expiresAt: new Date(result.expiresAt).toISOString(),
    token: result.token,
    profile: {
      id: result.userId,
      name: "Shopper",
      email: "",
      status: "ACTIVE",
    },
    accessProfile: {
      hasBusinessAccess: false,
      hasCustomerHistory: false,
      hasShops: true,
    },
  }
}

/**
 * Opens a shop for this phone: starts a guest when nobody is signed in
 * (`guest` carries the age and legal answers), follows the shop, then goes
 * to it. Throws the server's error (caller shows it).
 */
export function useOpenShop() {
  const client = useTRPCClient()
  const auth = useAuthContext()
  const queryClient = useQueryClient()
  const trpc = useTRPC()
  return useCallback(
    async (input: {
      shop: Shop
      source: "SCAN" | "HANDOFF"
      guest?: {
        ageBand: AgeBand
        legalVersion?: string | null
      }
      /** "replace" (first launch) or "push" (another shop from inside). */
      navigation?: "replace" | "push"
      router: { replace: (href: never) => void; push: (href: never) => void }
    }) => {
      let session: MobileSession | null = null
      if (!auth.isAuthenticated) {
        if (!input.guest) throw new Error("Choose your age to continue.")
        const started = await client.shop.guest.start.mutate({
          surface: "app",
          installationId: getShoppingInstallationId(),
          ageBand: input.guest.ageBand,
          ...(input.guest.legalVersion
            ? {
                legalVersion: input.guest.legalVersion,
                acceptedTerms: true as const,
                acknowledgedPrivacyNotice: true as const,
              }
            : {}),
        })
        session = guestSession(started)
        // Later calls in this function read the token from the store.
        setSession(session)
      }
      await client.shop.follow.mutate({
        token: input.shop.token,
        source: input.source,
      })
      await queryClient.invalidateQueries({
        queryKey: trpc.shop.follows.list.queryKey(),
      })
      const href = shopHref(input.shop.business.id)
      if (session) {
        auth.applyAuthenticatedSession(session, href)
        return
      }
      if (input.navigation === "push") input.router.push(href as never)
      else input.router.replace(href as never)
    },
    [auth, client, queryClient, trpc],
  )
}
