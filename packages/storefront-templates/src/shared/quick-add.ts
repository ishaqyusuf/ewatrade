"use client"

import {
  addDays,
  dateInZone,
  defaultBusinessTimeZone,
  formatPreferredDate,
  offeringAvailability,
  preorderDates,
} from "@ewatrade/storefront-runtime/commerce/model"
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
  return (quantity = "1", openBag = true) => {
    const failure = commerce.addToBag({
      ...quickAddLine(item, option),
      quantity,
    })
    if (!failure && openBag) commerce.setBagOpen(true)
    return failure
  }
}

/** One of `option` as a bag line: what every one-tap add puts in the bag. */
export function quickAddLine(item: Item, option: Item["options"][number]) {
  return {
    itemId: item.id,
    offeringId: option.id,
    quantity: "1",
    priceMinor: option.priceMinor,
    currencyCode: option.currencyCode,
    itemName: item.name.slice(0, 160),
    optionName: item.options.length > 1 ? option.name.slice(0, 160) : "",
    unitLabel: option.unit?.label ?? null,
    scale: option.unit?.scale ?? 0,
    photoUrl: option.photoUrl ?? item.photoUrl ?? null,
    illustrationId: item.illustrationId,
  }
}

/**
 * The option a dated "Request ahead" would use: only for a product that can't
 * be ordered now (sold out or marked unavailable) and whose business allows
 * requests ahead. The full product page does the same; legacy designs only
 * have this dialog, so it offers the path too.
 */
export function requestAheadOption(item: Item, optionId?: string) {
  if (item.kind !== "PRODUCT" || quickAddOption(item, optionId)) return null
  const eligible = (option: Item["options"][number]) => {
    const state = offeringAvailability(item, option)
    return option.priceMinor !== null && state.blockedNow && state.bookAhead
  }
  const picked = optionId
    ? item.options.find((option) => option.id === optionId)
    : undefined
  if (picked) return eligible(picked) ? picked : null
  return item.options.find(eligible) ?? null
}

/**
 * Dated request-ahead from a template dialog. Returns null when the item can be
 * added now, ordering is off, or the business doesn't allow requests ahead.
 * `add(date)` returns an error message, or null after adding and opening the bag.
 */
export function useRequestAhead(
  item: Item | null,
  optionId: string | undefined,
  timeZone: string | undefined,
) {
  const commerce = useOptionalStorefrontCommerce()
  const option = item ? requestAheadOption(item, optionId) : null
  if (!commerce?.ordering || !item || !option) return null
  const earliest = addDays(dateInZone(timeZone ?? defaultBusinessTimeZone), 1)
  return {
    earliest,
    add(date: string) {
      if (!date) return "Choose a date."
      if (date < earliest) return "Choose a date after today."
      // One request carries one preferred date for everything requested ahead.
      const other = preorderDates(commerce.bag.lines).find(
        (entry) => entry !== date,
      )
      if (other)
        return `Your bag already has items requested ahead for ${formatPreferredDate(other)}. Choose that date or send this separately.`
      const failure = commerce.addToBag({
        itemId: item.id,
        offeringId: option.id,
        quantity: "1",
        priceMinor: option.priceMinor,
        currencyCode: option.currencyCode,
        itemName: item.name.slice(0, 160),
        optionName: item.options.length > 1 ? option.name.slice(0, 160) : "",
        unitLabel: option.unit?.label ?? null,
        scale: option.unit?.scale ?? 0,
        photoUrl: option.photoUrl ?? item.photoUrl ?? null,
        illustrationId: item.illustrationId,
        intent: "preorder",
        preferredDate: date,
      })
      if (!failure) commerce.setBagOpen(true)
      return failure
    },
  }
}
