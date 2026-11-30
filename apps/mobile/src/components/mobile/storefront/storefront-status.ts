import type { StatusPillTone } from "@/components/mobile/green-till/kit"
import { useAuthContext } from "@/hooks/use-auth"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"

/** Owner/Admin storefront status (`storefront.status`); others never ask. */
export function useStorefrontStatus() {
  const auth = useAuthContext()
  const trpc = useTRPC()
  const offline = useOperationalModeStore((s) => s.isOfflineMode)
  const owner = ["OWNER", "ADMIN"].includes(
    auth.profile?.role?.toUpperCase() ?? "",
  )
  const query = useQuery(
    trpc.storefront.status.queryOptions(undefined, {
      enabled: auth.isAuthenticated && owner && !offline,
      retry: false,
      staleTime: 30_000,
    }),
  )
  return { owner, offline, query }
}

export type StorefrontStatusData = NonNullable<
  ReturnType<typeof useStorefrontStatus>["query"]["data"]
>

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })

/** One headline, one line and one pill for every status surface on mobile. */
export function storefrontStatusCopy(status: StorefrontStatusData): {
  title: string
  detail: string | null
  pill: { label: string; tone: StatusPillTone }
  /** The one next step on the phone; null once there is nothing to do. */
  action: string | null
} {
  switch (status.nextAction) {
    case "set_up":
      return {
        title: "Your online store isn’t set up",
        detail: "Give customers a shop they can order from.",
        pill: { label: "Not set up", tone: "muted" },
        action: "Set up your store",
      }
    case "publish":
      return {
        title: "Your store is ready to publish",
        detail: "Customers can’t see it until you publish.",
        pill: { label: "Not live", tone: "warn" },
        action: "Review and publish",
      }
    case "unpause":
      return {
        title: "Your online store is paused",
        detail: "Customers can’t visit while this store is turned off.",
        pill: { label: "Paused", tone: "warn" },
        action: null,
      }
    case "publish_changes":
      return {
        title: "Your store is live",
        detail: "You have saved changes that aren’t live yet.",
        pill: { label: "Live", tone: "ok" },
        action: "Publish changes",
      }
    case "fix_domain":
      return {
        title: "Your store is live",
        detail: `${status.pendingDomain?.hostname ?? "Your web address"} needs attention.`,
        pill: { label: "Live", tone: "ok" },
        action: null,
      }
    default:
      return {
        title: "Your store is live",
        detail: status.publishedAt
          ? `Published ${day.format(new Date(status.publishedAt))}`
          : null,
        pill: { label: "Live", tone: "ok" },
        action: null,
      }
  }
}

/** Shown without the scheme, like a typed address. */
export const displayUrl = (url: string) => url.replace(/^https?:\/\//, "")

/**
 * The card belongs near the top while a started store asks for something:
 * orders or requests waiting, or a publish/unpause step. "Set up" is only an
 * invitation, so it stays below today's sales for owners without a store.
 */
export const storefrontNeedsOwner = (status: StorefrontStatusData) =>
  status.waiting.orders + status.waiting.requests > 0 ||
  (status.nextAction !== "share" && status.nextAction !== "set_up")
