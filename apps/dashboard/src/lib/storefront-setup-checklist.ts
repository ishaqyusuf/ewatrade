/** What a published store still needs before customers can reach the business. */
export type StorefrontSetupFacts = {
  products: number
  services: number
  /** The Store's customer phone normalises to a WhatsApp number. */
  whatsApp: boolean
  /** An active service request form is set up for this Store. */
  serviceForm: boolean
  /** The plan includes Finance (where bank details live); null when unknown. */
  financeAvailable: boolean | null
  /** A bank money account has name, number and holder for payment links. */
  bankDetails: boolean
  storeId: string | null
}

export type StorefrontSetupItem = {
  key: "items" | "whatsapp" | "service_form" | "bank_details"
  title: string
  detail: string
  href: string
}

/** Only the steps still missing, in the order an owner should do them. */
export function storefrontSetupChecklist(
  facts: StorefrontSetupFacts,
): StorefrontSetupItem[] {
  const items: StorefrontSetupItem[] = []
  if (facts.products + facts.services === 0)
    items.push({
      key: "items",
      title: "Add items to sell",
      detail: "Customers can request products and services once they show",
      href: "/catalog",
    })
  if (!facts.whatsApp)
    items.push({
      key: "whatsapp",
      title: "Add a WhatsApp number so customers can reach you",
      detail: "Shows an Enquire on WhatsApp button on your store",
      href: facts.storeId
        ? `/settings/stores?storeDetail=${encodeURIComponent(facts.storeId)}`
        : "/settings/stores",
    })
  if (facts.services > 0 && !facts.serviceForm)
    items.push({
      key: "service_form",
      title: "Turn on service requests",
      detail: "Lets customers ask for a quote on your services",
      href: facts.storeId
        ? `/settings/service-commerce?storeId=${encodeURIComponent(facts.storeId)}`
        : "/settings/service-commerce",
    })
  if (
    facts.products > 0 &&
    facts.financeAvailable !== false &&
    !facts.bankDetails
  )
    items.push({
      key: "bank_details",
      title: "Add bank details for payment links",
      detail: "Customers pay for approved orders by bank transfer",
      href: "/finance/accounts",
    })
  return items
}
