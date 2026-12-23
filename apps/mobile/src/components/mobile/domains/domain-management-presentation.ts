export const DOMAIN_MANAGEMENT_COPY = {
  connectAction: "Connect a domain you own",
  emptyMessage: "Connect a domain you already own to your online store.",
  emptyTitle: "No custom domain yet",
  includedAddressMessage:
    "Your included Storefront address remains available when you connect a custom domain.",
  includedAddressTitle: "Free ẸwáTrade address",
  purpose: "Manage your store address and check domain connections.",
} as const

export type DomainManagementStep =
  | "list"
  | "details"
  | "connect"
  | "verify"
  | "progress"

export function shouldLoadDomainList(businessId: string | null | undefined) {
  return Boolean(businessId)
}

export function shouldLoadDomainOrder(
  businessId: string | null | undefined,
  step: DomainManagementStep,
  orderId: string | null | undefined,
) {
  return Boolean(businessId) && step === "progress" && Boolean(orderId)
}

export function resolveDomainBusinessId(
  localBusinessId: string | null | undefined,
  authenticatedBusinessId: string | null | undefined,
) {
  return localBusinessId ?? authenticatedBusinessId ?? null
}

/** Plain words for a connection status; codes never reach the screen. */
export const DOMAIN_CONNECTION_LABEL: Record<string, string> = {
  ACTIVE: "Live",
  DISCONNECTED: "Disconnected",
  DNS_CONFIGURING: "Connecting",
  FAILED: "Needs attention",
  OWNERSHIP_PENDING: "Needs one record",
  VERIFYING: "Connecting",
}

export const DOMAIN_PAYMENT_LABEL: Record<string, string> = {
  CREATED: "Waiting for payment",
  FAILED: "Payment failed",
  PAID: "Paid",
  PENDING: "Checking payment",
  REFUND_PENDING: "Refund on the way",
  REFUNDED: "Refunded",
}

export const DOMAIN_REGISTRATION_LABEL: Record<string, string> = {
  FAILED: "Failed",
  PENDING: "Waiting",
  REGISTERED: "Done",
  REGISTERING: "In progress",
  UNCERTAIN: "Being reviewed",
}

/** What disconnecting does, named before the owner confirms. */
export function domainDisconnectMessage(domain: {
  hostname: string
  type: string
}) {
  return domain.type === "MANAGED"
    ? `Your online store goes back to its free ẸwáTrade web address. You still own ${domain.hostname} and can connect it again later.`
    : `Your online store goes back to its free ẸwáTrade web address. ${domain.hostname} stays with the company you bought it from, and you can connect it again later.`
}
