"use client"

import { useStorefrontCatalog } from "@ewatrade/storefront-runtime/react"
import type { ReactNode } from "react"
import { useCommerceDetail } from "../shared/commerce"
import { DetailContext } from "./detail-context"
import { ItemSheet } from "./item-sheet"

/**
 * One detail Sheet per page. `syncUrl` is set only by the storefront host: opening details pushes
 * ?item= so Back closes the Sheet. Embedded previews never touch the host URL.
 */
export function MarketHallDetail({
  domain,
  deepLink,
  syncUrl,
  children,
}: {
  domain: string
  deepLink: boolean
  syncUrl: boolean
  children: ReactNode
}) {
  const catalog = useStorefrontCatalog()
  const detail = useCommerceDetail({
    domain,
    initial: deepLink ? catalog.highlightedItem : null,
    history: syncUrl ? "push" : "none",
  })
  return (
    <DetailContext.Provider value={{ ...detail, linkable: syncUrl }}>
      {children}
      <ItemSheet detail={detail} domain={domain} />
    </DetailContext.Provider>
  )
}
