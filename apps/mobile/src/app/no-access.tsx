import { ClassicNoAccessScreen } from "@/components/mobile/green-till/no-access-screen"
import { NoAccessSavedSales } from "@/components/mobile/no-access-saved-sales"
import { StartupSplash } from "@/components/mobile/startup-splash"
import { useAuthContext } from "@/hooks/use-auth"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { useTRPC } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import * as Clipboard from "expo-clipboard"
import { Redirect } from "expo-router"
import { useRouter } from "expo-router"

export default function NoAccessRoute() {
  const auth = useAuthContext()
  const router = useRouter()
  const trpc = useTRPC()
  const access = useQuery(
    trpc.auth.getMobileAccessProfile.queryOptions(undefined, {
      enabled: auth.isAuthenticated,
      retry: false,
    }),
  )
  // A Shopping runner (only `shopping.trips`, no store) has no workspace to
  // open, but does have Shopping.
  const shopping = useQuery(
    trpc.shopping.access.queryOptions(undefined, {
      enabled: auth.isAuthenticated && isShoppingErrandEnabled(),
      retry: false,
    }),
  )
  if (access.data?.setupPending) return <Redirect href="/owner-setup" />
  if (shopping.data?.enabled && shopping.data.canRecord)
    return <Redirect href={"/shopping" as never} />
  if (shopping.isPending && auth.isAuthenticated && isShoppingErrandEnabled())
    return <StartupSplash state="busy" />
  return (
    <ClassicNoAccessScreen
      email={auth.profile?.email}
      onStart={() => router.push("/sign-up")}
      onShareEmail={() => {
        if (auth.profile?.email)
          void Clipboard.setStringAsync(auth.profile.email)
      }}
      onAccount={() => router.push("/account-privacy")}
      onCheck={() => router.replace("/")}
      onSignOut={auth.onLogout}
      savedSales={<NoAccessSavedSales />}
    />
  )
}
