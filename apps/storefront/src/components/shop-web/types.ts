/** Server → client props for the shop-code web pages. Plain data only. */
export type ShopView = {
  token: string
  businessId: string
  name: string
  initials: string
  /** Same-origin logo path, or null for initials. */
  logoSrc: string | null
  currencyCode: string
  /** "14 Admiralty Way, Lekki" style line, when the business has one. */
  place: string | null
  phone: string | null
  inStore: boolean
  /** Online ordering: the business's live storefront. */
  storefrontUrl: string | null
  /** `ewatrade://s/<token>`: opens the installed app on this shop. */
  appUrl: string | null
}

export type ShopOrderRow = {
  id: string
  number: string
  status: "OPEN" | "SUBMITTED" | "CANCELLED"
  itemCount: number
  pricedTotalMinor: number
  missingPriceLineCount: number
  createdAt: string
}

export type ShopShopper = {
  /** This browser already has a guest (or account) session for shopping. */
  signedIn: boolean
  /** Saved to a phone number or email. */
  secured: boolean
}

export type CatalogCard = {
  id: string
  name: string
  priceMinor: number | null
  isFromPrice: boolean
  photoUrl: string | null
  href: string
}

export type ShopCatalog = {
  items: CatalogCard[]
  categories: { id: string; name: string }[]
  category: string | null
  q: string
  hasMore: boolean
}
