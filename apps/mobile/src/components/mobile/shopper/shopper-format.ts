import { businessInitials } from "@/components/mobile/shopping/shopping-code-qr"
import { isShoppingOffline } from "@/components/mobile/shopping/shopping-errors"
import { formatShoppingMinor } from "@/components/mobile/shopping/trip/cart-model"
import { getBaseUrl } from "@/lib/base-url"

export { businessInitials }

/** Money in minor units, in the shop's currency (₦12,500). */
export function shopMoney(valueMinor: number, currencyCode: string) {
  return formatShoppingMinor(valueMinor, currencyCode)
}

export function itemsLabel(count: number) {
  return `${count} item${count === 1 ? "" : "s"}`
}

export function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`
}

/** API-relative paths (shop logos, public catalog photos) → absolute URLs. */
export function apiAssetUri(path: string | null | undefined) {
  if (!path) return null
  if (/^https?:\/\//.test(path)) return path
  return `${getBaseUrl()}${path.startsWith("/") ? "" : "/"}${path}`
}

/** Public catalog photo at a smaller size (`thumbnail` or `card`). */
export function catalogPhotoUri(
  path: string | null | undefined,
  variant: "thumbnail" | "card",
) {
  const uri = apiAssetUri(path)
  if (!uri) return null
  return `${uri}${uri.includes("?") ? "&" : "?"}variant=${variant}`
}

/** "Order #0142": the last four characters of the order's own id. */
export function orderNumber(clientOrderId: string) {
  return clientOrderId
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(-4)
    .toUpperCase()
}

/** "Today, 11:42 am" / "3 Dec" for a timestamp. */
export function shortWhen(value: number | string | Date, now = new Date()) {
  const date = new Date(value)
  const time = date
    .toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })
    .toLowerCase()
  if (date.toDateString() === now.toDateString()) return `Today, ${time}`
  return date.toLocaleDateString("en-NG", { day: "numeric", month: "short" })
}

/** The server's message for a refusal, else `fallback` (offline says so). */
export function shopperErrorMessage(error: unknown, fallback: string) {
  if (isShoppingOffline(error))
    return "You’re offline. Check your connection and try again."
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message: unknown }).message ?? "")
    // tRPC transport noise is not for shoppers.
    if (message && !/fetch|network|JSON|undefined/i.test(message))
      return message
  }
  return fallback
}
