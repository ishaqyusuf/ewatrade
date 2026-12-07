import {
  FlatRow,
  FlatRows,
  FlatScreen,
  FlatWaiting,
} from "@/components/mobile/shopping/flat"
import { Switch } from "@/components/ui/switch"
import { useAuthContext } from "@/hooks/use-auth"
import {
  getLastMobileShell,
  setLastMobileShell,
} from "@/lib/customer-shell-preference"
import { Redirect, useRouter } from "expo-router"
import { useEffect, useState } from "react"
import { View } from "react-native"
import { experienceLine } from "./shop-continue-screen"
import { RowIcon } from "./shop-home-screen"
import { ShopLogo } from "./shopper-parts"
import { shopHref, useFollowedShops } from "./use-shopper"

/**
 * "Shopping · Shops you follow" (Workshop shopper-app 01, group 2, for a
 * person who also runs a business): the followed shops, scan another, and
 * "Open in Shopping next time".
 */
export function ShopShopsScreen() {
  const router = useRouter()
  const auth = useAuthContext()
  const follows = useFollowedShops(auth.isAuthenticated)
  const [shell, setShell] = useState<"shop" | "other" | null>(null)
  useEffect(() => {
    void getLastMobileShell().then((value) =>
      setShell(value === "shop" ? "shop" : "other"),
    )
  }, [])
  if (!auth.isAuthenticated)
    return <Redirect href={"/shop/continue" as never} />
  if (follows.isPending) return <FlatWaiting />
  const shops = follows.data?.shops ?? []
  const business = auth.profile?.businessName
  const back = () => {
    if (router.canGoBack()) router.back()
    else router.replace("/" as never)
  }
  return (
    <FlatScreen
      onClose={back}
      sub="Shops you follow"
      testID="shop-shops"
      title="Shopping"
    >
      <FlatRows>
        {shops.map((item) => (
          <FlatRow
            chevron
            key={item.business.id}
            lead={
              <ShopLogo
                logoPath={item.business.logoPath}
                name={item.business.name}
              />
            }
            onPress={() => router.push(shopHref(item.business.id) as never)}
            sub={
              item.shop ? experienceLine(item.shop) : "Not open in the app yet"
            }
            title={item.business.name}
          />
        ))}
        <FlatRow
          lead={<RowIcon icon="QrCodeScan" tone="gold" />}
          onPress={() => router.push("/shop/scan" as never)}
          title="Scan a shop’s code"
        />
      </FlatRows>
      {auth.accessProfile?.hasBusinessAccess ? (
        <View style={{ marginTop: 18 }}>
          <FlatRows>
            <FlatRow
              end={
                <Switch
                  accessibilityLabel="Open in Shopping next time"
                  checked={shell === "shop"}
                  disabled={shell === null}
                  onCheckedChange={(on) => {
                    setShell(on ? "shop" : "other")
                    void setLastMobileShell(on ? "shop" : "business")
                  }}
                />
              }
              lead={<RowIcon icon="ShoppingBag" />}
              sub={`Skip ${business ?? "your business"} when the app opens`}
              title="Open in Shopping next time"
            />
          </FlatRows>
        </View>
      ) : null}
    </FlatScreen>
  )
}
