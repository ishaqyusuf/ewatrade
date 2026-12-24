"use client"
import { publicCartOfferingIds } from "@ewatrade/events/policy"
import { useMemo as useOfferingMemo } from "react"

import type { StorefrontCommerceAdapter } from "@ewatrade/storefront-contracts/commerce"

import type { StorefrontPresentation } from "@/lib/storefront-presentation"
import { StorefrontCommerceProvider } from "@ewatrade/storefront-runtime/commerce/provider"
import { CommerceStudioProvider } from "@ewatrade/storefront-templates/commerce-studio/context"
import { CommerceStudioShell } from "@ewatrade/storefront-templates/commerce-studio/shell"
import {
  storefrontFeaturePresentation,
  storefrontUsesFeaturePage,
} from "@ewatrade/storefront-templates/feature-presentation"
import { StorefrontFeatureShell } from "@ewatrade/storefront-templates/feature-shell"
import { StorefrontViewport } from "@ewatrade/storefront-templates/viewport"
import { usePathname } from "next/navigation"
import {
  type ReactNode,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react"
import { StorefrontLoading } from "./storefront-loading"
import { useStorefrontLiveTelemetry } from "./use-storefront-live-telemetry"

const PresentationContext = createContext<{
  revision: string
  synchronize(data: StorefrontPresentation): void
} | null>(null)

export function StorefrontShell({
  data,
  adapter,
  domain,
  children,
}: {
  data: StorefrontPresentation
  adapter: StorefrontCommerceAdapter
  /** Public store domain for the template header on feature routes. */
  domain?: string
  children: ReactNode
}) {
  const [presentation, setPresentation] = useState(data)
  const [serverRevision, setServerRevision] = useState(data.revision)
  // A server refresh can update the layout; ordinary navigation updates via its page.
  if (serverRevision !== data.revision) {
    setServerRevision(data.revision)
    setPresentation(data)
  }
  const pathname = usePathname() ?? "/"
  const items = presentation.snapshot.resources.catalog.items
  const allowed = useOfferingMemo(() => publicCartOfferingIds(items), [items])
  const observeCommerce = useStorefrontLiveTelemetry(
    presentation.snapshot.resources.business.slug || "storefront",
    pathname,
    allowed,
  )
  const routeKind = pathname.startsWith("/receipt/")
    ? "receipt"
    : pathname === "/checkout"
      ? "checkout"
      : pathname === "/account"
        ? "account"
        : "page"
  const current =
    pathname === "/"
      ? (presentation.activePage ?? "home")
      : (pathname.split("/")[1] ?? "home")
  const featurePage =
    routeKind !== "page" || storefrontUsesFeaturePage(presentation.snapshot)
  const context = useMemo(
    () => ({ revision: presentation.revision, synchronize: setPresentation }),
    [presentation.revision],
  )
  return (
    <PresentationContext.Provider value={context}>
      {presentation.snapshot.composition.template.key === "commerce-studio" ? (
        <CommerceStudioProvider
          key={presentation.snapshot.resources.business.slug}
          snapshot={presentation.snapshot}
          customer={presentation.customer}
          adapter={adapter}
          preview={false}
        >
          {/* The persistent shell sits outside StorefrontTemplate, so it supplies the
              named container its responsive rules query. */}
          <StorefrontViewport>
            <CommerceStudioShell current={current} routeKind={routeKind}>
              {children}
            </CommerceStudioShell>
          </StorefrontViewport>
        </CommerceStudioProvider>
      ) : (
        <StorefrontCommerceProvider
          key={presentation.snapshot.resources.business.slug}
          snapshot={presentation.snapshot}
          customer={presentation.customer}
          adapter={adapter}
          preview={false}
          receiptRoute={routeKind === "receipt"}
          onObserve={observeCommerce}
          presentation={storefrontFeaturePresentation(presentation.snapshot)}
        >
          {featurePage ? (
            // Feature routes render no template renderer, so the shell supplies
            // the one named container their responsive rules query.
            <StorefrontViewport>
              <StorefrontFeatureShell domain={domain} featurePage>
                {children}
              </StorefrontFeatureShell>
            </StorefrontViewport>
          ) : (
            <StorefrontFeatureShell domain={domain} featurePage={false}>
              {children}
            </StorefrontFeatureShell>
          )}
        </StorefrontCommerceProvider>
      )}
    </PresentationContext.Provider>
  )
}

/** Fresh server page data updates the retained shell without another server read. */
export function StorefrontPageBoundary({
  data,
  children,
}: { data: StorefrontPresentation; children: ReactNode }) {
  const presentation = useContext(PresentationContext)
  const synchronize = presentation?.synchronize
  useEffect(() => {
    synchronize?.(data)
  }, [data, synchronize])
  if (!presentation || presentation.revision !== data.revision)
    return <StorefrontLoading />
  return children
}
