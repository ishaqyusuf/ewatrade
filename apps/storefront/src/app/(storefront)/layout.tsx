import { StorefrontShell } from "@/components/storefront/storefront-shell"
import { commerceAdapter } from "@/lib/storefront-commerce-adapter"
import {
  customerView,
  loadCustomerSession,
  loadStorefrontFrame,
} from "@/lib/storefront-pages"
import { storefrontPresentation } from "@/lib/storefront-presentation"
import "@ewatrade/storefront-templates/styles.css"
import { getStorefrontDomain } from "@ewatrade/utils"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

export default async function StorefrontLayout({
  children,
}: { children: ReactNode }) {
  // Resolve publication before the route's loading boundary can stream HTTP 200.
  // Nothing streams until the publication is known, so both reads run together.
  const [{ load }, session] = await Promise.all([
    loadStorefrontFrame("shell"),
    loadCustomerSession(),
  ])
  if (load.status !== "ready") notFound()
  const customer = load.snapshot.resources.commerce
    ? customerView(session)
    : null
  return (
    <StorefrontShell
      data={storefrontPresentation(load.snapshot, customer)}
      adapter={commerceAdapter}
      domain={`${load.snapshot.resources.business.slug}.${getStorefrontDomain(process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com")}`}
    >
      {children}
    </StorefrontShell>
  )
}
