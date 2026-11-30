"use client"

import {
  handleStorefrontItemClick,
  storefrontItemHref,
} from "@ewatrade/storefront-runtime/links"
import { useStorefrontAction } from "@ewatrade/storefront-runtime/react"
import { type ReactNode, createContext, useContext } from "react"
import type { SectionInstance } from "../../../storefront-contracts/src/manifest"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import type { useCommerceDetail } from "../shared/commerce"

export type Copy = (
  field: string,
  fallback?: string,
  multiline?: boolean,
) => ReactNode

/** Props every market-hall section receives from the canvas host. */
export type SectionProps = {
  section: SectionInstance
  copy: Copy
  editing?: boolean
}

type Detail = ReturnType<typeof useCommerceDetail> & { linkable: boolean }
export const DetailContext = createContext<Detail | null>(null)

export function useDetail() {
  return useContext(DetailContext)
}

export function useChatAvailable() {
  const action = useStorefrontAction()
  return (item: PublicCatalogItem) =>
    action.allowed({ type: "openConversation" }) ||
    action.allowed({ type: "whatsappEnquiry", itemId: item.id })
}

/** Names and artwork share the existing detail action and real public URL. */
export function ItemDetailLink({
  item,
  children,
  className = "",
}: {
  item: PublicCatalogItem
  children: ReactNode
  className?: string
}) {
  const detail = useContext(DetailContext)
  const label = `${item.kind === "SERVICE" ? "View service" : "View details"}: ${item.name}`
  const classes = `mh-detail-link ${className}`
  return detail?.linkable ? (
    <a
      href={storefrontItemHref(item.id)}
      className={classes}
      aria-label={label}
      onClick={(event) =>
        handleStorefrontItemClick(event, () =>
          detail.open(item, event.currentTarget),
        )
      }
    >
      {children}
    </a>
  ) : (
    <button
      type="button"
      className={classes}
      aria-label={label}
      onClick={(event) => detail?.open(item, event.currentTarget)}
    >
      {children}
    </button>
  )
}
