"use client"

import { offeringAvailability } from "@ewatrade/storefront-runtime/commerce/model"
import { useOptionalStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import type { PublicCatalogItem } from "../../../storefront-contracts/src/resources"

type Item = Pick<
  PublicCatalogItem,
  | "id"
  | "kind"
  | "name"
  | "options"
  | "photoUrl"
  | "illustrationId"
  | "storefrontPolicy"
>

/**
 * The option a one-tap "Add to bag" would add: the picked option, else the first
 * one that can be ordered now. Price-on-request and sold-out options are left to
 * the full product page or an enquiry. Presentation only; the server rechecks.
 */
export function quickAddOption(item: Item, optionId?: string) {
  if (item.kind !== "PRODUCT") return null
  const orderable = (option: Item["options"][number]) =>
    option.priceMinor !== null && !offeringAvailability(item, option).blockedNow
  const picked = optionId
    ? item.options.find((option) => option.id === optionId)
    : undefined
  if (picked) return orderable(picked) ? picked : null
  return item.options.find(orderable) ?? null
}

/**
 * One-tap bag add for template item dialogs when the storefront takes order
 * requests. Returns null when ordering is off for this item. Calling it adds
 * one of the option and opens the bag, or returns the bag's error message.
 */
export function useQuickAddToBag(item: Item | null, optionId?: string) {
  const commerce = useOptionalStorefrontCommerce()
  const option = item ? quickAddOption(item, optionId) : null
  if (!commerce?.ordering || !item || !option) return null
  return () => {
    const scale = option.unit?.scale ?? 0
    const failure = commerce.addToBag({
      itemId: item.id,
      offeringId: option.id,
      quantity: "1",
      priceMinor: option.priceMinor,
      currencyCode: option.currencyCode,
      itemName: item.name.slice(0, 160),
      optionName: item.options.length > 1 ? option.name.slice(0, 160) : "",
      unitLabel: option.unit?.label ?? null,
      scale,
      photoUrl: option.photoUrl ?? item.photoUrl ?? null,
      illustrationId: item.illustrationId,
    })
    if (!failure) commerce.setBagOpen(true)
    return failure
  }
}
