import { shoppingCodeTokenFromUrl } from "./shopping-code-link"

const SHOP_PATH = /^\/shop(?:\/[A-Za-z0-9_\-[\]/.%]*)?(?:\?.*)?$/

/**
 * Shopper links into the app (shop codes H5):
 * - `ewatrade://shop/<…>` (and `/shop/<…>`) → that `/shop` screen;
 * - a shop-code link (`https://<chat host>/s/<token>`, `ewatrade://s/<token>`)
 *   → `/shop/open?token=` when the Shopping errand isn't on to claim it.
 * Null for anything else.
 */
export function resolveShopAppLink(
  path: string,
  options: { errandEnabled: boolean; host?: string },
) {
  try {
    const url = new URL(path, "https://app.invalid")
    const custom = url.protocol !== "https:" && url.protocol !== "http:"
    if (custom && url.hostname === "shop") {
      const next = `/shop${url.pathname === "/" ? "" : url.pathname}${url.search}`
      return SHOP_PATH.test(next) ? next : "/shop"
    }
    if (!custom && url.hostname === "app.invalid") {
      const next = `${url.pathname}${url.search}`
      if (SHOP_PATH.test(next)) return next
    }
  } catch {
    return null
  }
  if (options.errandEnabled) return null
  const token = shoppingCodeTokenFromUrl(path, options.host)
  return token ? `/shop/open?token=${token}` : null
}
