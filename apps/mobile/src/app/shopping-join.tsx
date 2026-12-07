import { ShoppingJoinScreen } from "@/components/mobile/shopping/shopping-join-screen"
import { isShoppingErrandEnabled } from "@/lib/feature-flags"
import { Redirect, useLocalSearchParams } from "expo-router"

export default function ShoppingJoinRoute() {
  const { token, joined } = useLocalSearchParams<{
    token?: string
    joined?: string
  }>()
  const value = typeof token === "string" ? token : ""
  if (!isShoppingErrandEnabled() || !/^[A-Za-z0-9_-]{43}$/.test(value))
    return <Redirect href="/" />
  return (
    <ShoppingJoinScreen key={value} token={value} joined={joined === "1"} />
  )
}
