import { useAuthContext } from "@/hooks/use-auth"
import { isLocalSessionToken } from "@/lib/session-store"
import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"

/**
 * Logo mark path of the business the session works in, read from the same
 * `tenant.businesses` cache as the business switch list. Offline it keeps the
 * last read; local demo sessions have no server logo.
 */
export function useCurrentBusinessLogoMarkPath() {
  const auth = useAuthContext()
  const trpc = useTRPC()
  const isOffline = useOperationalModeStore((state) => state.isOfflineMode)
  const local = isLocalSessionToken(auth.token)
  const businessId = auth.profile?.businessId
  const businesses = useQuery(
    trpc.tenant.businesses.queryOptions(undefined, {
      enabled: !!auth.session && !!businessId && !local && !isOffline,
      retry: false,
      staleTime: 5 * 60_000,
    }),
  )
  if (local || !businessId) return null
  return (
    businesses.data?.find((business) => business.id === businessId)
      ?.logoMarkPath ?? null
  )
}
