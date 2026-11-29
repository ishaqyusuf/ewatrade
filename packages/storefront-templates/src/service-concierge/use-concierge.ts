"use client"

import { useStorefrontItemView } from "@ewatrade/events/storefront-client"
import type { PublicCatalogItem } from "@ewatrade/storefront-contracts"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import { serviceRequestUrl } from "@ewatrade/storefront-runtime/links"
import {
  useStorefrontCatalog,
  useStorefrontContact,
  useStorefrontContext,
  useStorefrontTheme,
} from "@ewatrade/storefront-runtime/react"
import { useEffect, useId, useState } from "react"
import {
  catalogListingFiltered,
  catalogListingHref,
  catalogListingQuery,
} from "../shared/catalog-listing"
import { enquirySelection, useNavigation } from "../shared/commerce"
import { orderServiceOptionIds } from "../shared/service-option-picker"
import { defaultOptionIds } from "./price"

/**
 * All collection state: the active service, per-service option picks, the open
 * detail, and which request/enquiry actions the current public form allows.
 */
export function useConciergeCollection(domain: string) {
  const ids = useId()
  const catalog = useStorefrontCatalog()
  const contact = useStorefrontContact()
  const { business, mode } = useStorefrontContext()
  const theme = useStorefrontTheme()
  const action = useNavigation()
  const items =
    catalog.highlightedItem &&
    !catalog.items.some((item) => item.id === catalog.highlightedItem?.id)
      ? [catalog.highlightedItem, ...catalog.items]
      : catalog.items
  const services = items.filter((item) => item.kind === "SERVICE")
  const products = items.filter((item) => item.kind === "PRODUCT")
  const [serviceId, setServiceId] = useState(
    catalog.highlightedItem?.kind === "SERVICE"
      ? catalog.highlightedItem.id
      : (services[0]?.id ?? ""),
  )
  // One active service; every service keeps its own option selection. Once a
  // customer changes it, an empty selection stays empty (no implicit re-pick).
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const commerce = useOptionalStorefrontCommerce()
  const [detailId, setLocalDetailId] = useState(
    catalog.highlightedItem?.id ?? "",
  )
  const setDetailId = (id: string) => {
    if (id && commerce?.snapshot.composition.schemaVersion === 2)
      commerce.openItem(id)
    else setLocalDetailId(id)
  }
  const detail = items.find((item) => item.id === detailId)
  useStorefrontItemView(detail ?? null)
  const [noticeFor, setNoticeFor] = useState("")
  const highlighted = catalog.highlightedItem
  useEffect(() => {
    if (highlighted?.kind === "SERVICE") setServiceId(highlighted.id)
    setLocalDetailId(highlighted?.id ?? "")
  }, [highlighted?.id, highlighted?.kind])
  const service = services.find((item) => item.id === serviceId) ?? services[0]
  const rawSelectedFor = (item: PublicCatalogItem) =>
    chosen[item.id] ?? defaultOptionIds(item)
  const selectedFor = (item: PublicCatalogItem) =>
    orderServiceOptionIds(item.options, rawSelectedFor(item))
  const choose = (item: PublicCatalogItem, next: string[]) =>
    setChosen((current) => ({ ...current, [item.id]: next }))
  const formIds = contact.serviceRequestEntry?.offeringIds ?? []
  /** The request entry only accepts this service's options on the current public form. */
  const requestable = (item: PublicCatalogItem) =>
    item.options.some((option) => formIds.includes(option.id)) &&
    action.allowed({
      type: "openServiceRequest",
      itemId: item.id,
      offeringId: item.options[0]?.id ?? item.id,
    })
  const requestFor = (item: PublicCatalogItem, selected: string[]) => {
    const [first] = selected
    if (
      !first ||
      selected.length > 20 ||
      !selected.every((id) => {
        const option = item.options.find((entry) => entry.id === id)
        return (
          !!option &&
          formIds.includes(id) &&
          option.availability !== "OUT_OF_STOCK"
        )
      })
    )
      return null
    const href = serviceRequestUrl(
      `https://${domain}`,
      contact.serviceRequestEntry,
      item,
      first,
      selected,
    )
    const carried = href
      ? new URL(href).searchParams.getAll("serviceOfferingId")
      : []
    const next = {
      type: "openServiceRequest" as const,
      itemId: item.id,
      offeringId: first,
      offeringIds: selected,
    }
    return carried.length === selected.length &&
      carried.every((id, index) => id === selected[index]) &&
      action.allowed(next)
      ? next
      : null
  }
  const selected = service ? selectedFor(service) : []
  const canRequest = service ? requestable(service) : false
  const request = service && canRequest ? requestFor(service, selected) : null
  // Every current pick travels as public IDs; a cleared selection stays generic.
  const serviceEnquiry = service
    ? enquirySelection(service, service.options, rawSelectedFor(service)).action
    : null
  const enquiry =
    serviceEnquiry && action.allowed(serviceEnquiry) ? serviceEnquiry : null
  const noticeKey = (item: PublicCatalogItem) =>
    `${item.id}:${selectedFor(item).join(",")}`
  const query = catalogListingQuery(catalog.query)
  const filtered = catalogListingFiltered(query)
  const listing = (cursor?: string | null) =>
    catalogListingHref(catalog, cursor, query)
  const detailIds = detail?.kind === "SERVICE" ? selectedFor(detail) : []
  const detailRequest =
    detail?.kind === "SERVICE" && requestable(detail)
      ? requestFor(detail, detailIds)
      : null
  return {
    ids,
    catalog,
    business,
    mode,
    theme,
    action,
    services,
    products,
    service,
    setServiceId,
    choose,
    rawSelectedFor,
    requestable,
    selected,
    canRequest,
    request,
    enquiry,
    noticeFor,
    setNoticeFor,
    noticeKey,
    query,
    filtered,
    listing,
    detail,
    setDetailId,
    detailIds,
    detailRequest,
  }
}

export type ConciergeCollection = ReturnType<typeof useConciergeCollection>
