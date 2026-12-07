import { ShopContinueScreen } from "@/components/mobile/shopper/shop-continue-screen"
import {
  shopHref,
  useFollowedShops,
} from "@/components/mobile/shopper/use-shopper"
import { FlatWaiting } from "@/components/mobile/shopping/flat"
import { useAuthContext } from "@/hooks/use-auth"
import { Redirect } from "expo-router"

/** Shopping start: the last opened shop, else "Scan the shop's code". */
export default function ShopIndexRoute() {
  const auth = useAuthContext()
  const follows = useFollowedShops(auth.isAuthenticated)
  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  if (follows.isPending) return <FlatWaiting />
  const shops = follows.data?.shops ?? []
  const target = follows.data?.lastOpened ?? shops[0]?.business.id
  if (target) return <Redirect href={shopHref(target) as never} />
  return <ShopContinueScreen />
}
