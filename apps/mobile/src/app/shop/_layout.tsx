import { Stack } from "expo-router"

/**
 * Shopper (shop codes H5): continue from the install, scan a shop's code,
 * the shop's in-store orders and online catalog. Every screen draws its own
 * flat chrome. Guests and accounts alike; screens that need a shopper
 * redirect to `/shop/continue` themselves.
 */
export default function ShopLayout() {
  return <Stack screenOptions={{ headerShown: false }} />
}
