import type { ShopHandoffCheck } from "@/lib/shop-handoff-core"

/**
 * First-launch handoff result, handed from the splash (welcome routing) to
 * `/shop/continue`. In memory only: it is the result of one check on one
 * launch. `/shop/continue` with nothing stashed shows the scan / paste
 * fallback.
 */
let pending: ShopHandoffCheck | null = null

export function stashShopHandoffCheck(check: ShopHandoffCheck) {
  pending = check
}

export function readShopHandoffCheck(): ShopHandoffCheck | null {
  return pending
}

export function clearShopHandoffCheck() {
  pending = null
}
