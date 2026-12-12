"use client"

import { useStorefrontItemView } from "@ewatrade/events/storefront-client"
import { serviceRequestUrl } from "@ewatrade/storefront-runtime/links"
import {
  useOfferingOptions,
  useStorefrontCatalog,
  useStorefrontContact,
  useStorefrontContext,
} from "@ewatrade/storefront-runtime/react"
import { useState } from "react"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"
import { type DetailHistory, useDetailHistory } from "./detail-history"
import { enquirySelection } from "./template-actions"
import { useNavigation } from "./template-host"

/**
 * One item-detail state for every layout: selection, option, ?item= URL, focus return,
 * and the canonical request/enquiry actions. "push" lets Back close the detail;
 * "none" is for embedded previews that must not touch the host page URL.
 */
export function useCommerceDetail({
  domain,
  initial,
  history = "replace",
  fallback,
}: {
  domain: string
  initial: PublicCatalogItem | null
  history?: DetailHistory
  /** Inline directories can preview a row without opening it or recording a view. */
  fallback?: PublicCatalogItem
}) {
  const catalog = useStorefrontCatalog()
  const contact = useStorefrontContact()
  const { business } = useStorefrontContext()
  const action = useNavigation()
  const {
    selected: opened,
    open,
    close,
  } = useDetailHistory({
    initial,
    items: catalog.highlightedItem
      ? [...catalog.items, catalog.highlightedItem]
      : catalog.items,
    history,
    siteName: business.name,
  })
  useStorefrontItemView(opened)
  const selected = opened ?? fallback ?? null
  // An option pick belongs to one item; any other open item starts at its first option.
  const [picked, setPicked] = useState({ itemId: "", optionId: "" })
  const optionId = picked.itemId === selected?.id ? picked.optionId : ""
  const setOptionId = (id: string) =>
    setPicked({ itemId: selected?.id ?? "", optionId: id })
  const options = useOfferingOptions(selected?.id ?? "")
  const currentOption =
    options.find((option) => option.id === optionId) ?? options[0]
  // Existing entrypoint owns request scope/intake. No second request form or booking promise.
  const requestHref = selected
    ? serviceRequestUrl(
        `https://${domain}`,
        contact.serviceRequestEntry,
        selected,
        currentOption?.id,
      )
    : null
  const canRequest =
    selected?.kind === "SERVICE" &&
    !!currentOption &&
    requestHref &&
    new URL(requestHref).searchParams.get("serviceOfferingId") ===
      currentOption.id &&
    action.allowed({
      type: "openServiceRequest",
      itemId: selected.id,
      offeringId: currentOption.id,
    })
  const requestAction =
    selected && currentOption && canRequest
      ? {
          type: "openServiceRequest" as const,
          itemId: selected.id,
          offeringId: currentOption.id,
        }
      : null
  const { action: enquiry, selectedOptions } = selected
    ? enquirySelection(
        selected,
        options,
        currentOption ? [currentOption.id] : [],
      )
    : { action: null, selectedOptions: [] }
  const itemAction = enquiry && action.allowed(enquiry) ? enquiry : null
  return {
    selected,
    opened,
    options,
    currentOption,
    selectedOptions,
    setOptionId,
    open,
    close,
    requestAction,
    itemAction,
    action,
  }
}
