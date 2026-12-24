import { createHmac } from "node:crypto"

export const storefrontProject = "ewatrade-storefront"

function storefrontHmac(
  secret: string,
  tenantId: string,
  kind: "business" | "visitor",
  value: string,
) {
  return createHmac("sha256", secret)
    .update(JSON.stringify([storefrontProject, tenantId, kind, value]))
    .digest("hex")
}

/**
 * Stable business-scoped group input reference for `ewatrade-storefront`.
 * Shared between ingest and reporting reads so both derive the exact same digest.
 */
export function storefrontBusinessGroupKey(secret: string, tenantId: string) {
  return `grp_${storefrontHmac(secret, tenantId, "business", tenantId)}`
}

/** Stable visitor reference scoped to one business and the storefront project. */
export function storefrontVisitorKey(
  secret: string,
  tenantId: string,
  visitorId: string,
) {
  return `vis_${storefrontHmac(secret, tenantId, "visitor", visitorId)}`
}
