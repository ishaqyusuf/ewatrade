"use client"

import { StorefrontBrandMark } from "@ewatrade/storefront-runtime/brand-mark"

import { CommerceLink } from "@ewatrade/storefront-runtime/commerce/navigation"
import { useStorefrontCommerce } from "@ewatrade/storefront-runtime/commerce/provider"
import { StorefrontFeatureActions } from "@ewatrade/storefront-runtime/features/actions"
import { BagSheet } from "@ewatrade/storefront-runtime/features/bag"
import { Toaster } from "@ewatrade/ui"
import type { ReactNode } from "react"
import { isAssembly } from "../canvas/assembly"
import { isAtelier } from "../canvas/atelier"
import { CanvasChrome } from "../canvas/render"
import { isShopfront } from "../canvas/shopfront"
import { storefrontUsesCanvasChrome } from "./feature-presentation"
import { TemplateHost } from "./template-host"

/** Shared feature-page chrome; each family injects its brand through the adapter. */
export function StorefrontFeatureShell({
  children,
  featurePage,
  onReturn,
  domain,
}: {
  children: ReactNode
  featurePage: boolean
  onReturn?: () => void
  /** Public store domain, for the template header's share and enquiry links. */
  domain?: string
}) {
  const { snapshot, themeStyle, href, preview, navigate } =
    useStorefrontCommerce()
  const qaBanner =
    snapshot.mode === "preview" && !preview ? (
      <aside className="sf-feature-qa-banner">
        Local QA preview · test data · no messages are sent
      </aside>
    ) : null
  const dock = (
    <div className="sf-feature-root sf-feature-dock" style={themeStyle}>
      <StorefrontFeatureActions
        runningBag={
          !featurePage &&
          (isShopfront(snapshot.composition.template) ||
            isAtelier(snapshot.composition.template) ||
            isAssembly(snapshot.composition.template))
        }
      />
    </div>
  )
  let body: ReactNode
  if (!featurePage)
    body = (
      <>
        {children}
        {dock}
      </>
    )
  else if (storefrontUsesCanvasChrome(snapshot))
    // Checkout, receipt and item pages sit inside the template's own header,
    // footer and theme, exactly as its pages do.
    body = (
      <TemplateHost snapshot={snapshot}>
        <CanvasChrome
          snapshot={snapshot}
          domain={domain ?? storefrontDomain(snapshot.resources.business.slug)}
          current={null}
          sticky={!preview}
          onPageChange={
            preview
              ? (key) => {
                  onReturn?.()
                  navigate(key === "home" ? "/" : `/${key}`)
                }
              : undefined
          }
        >
          <div
            className="sf-feature-root sf-feature-page"
            style={themeStyle}
            data-font={snapshot.composition.theme.font}
          >
            {qaBanner}
            <main id="storefront-feature-main">{children}</main>
          </div>
        </CanvasChrome>
        {dock}
      </TemplateHost>
    )
  else
    body = (
      <div
        className="sf-feature-root"
        style={themeStyle}
        data-font={snapshot.composition.theme.font}
      >
        <header className="sf-feature-header">
          <CommerceLink
            href={href("/")}
            className="sf-feature-brand"
            onClick={(event) => {
              if (preview) {
                event.preventDefault()
                onReturn?.()
              }
            }}
          >
            <StorefrontBrandMark
              name={snapshot.resources.business.name}
              logo={snapshot.resources.business.logo}
            >
              {snapshot.resources.business.name}
            </StorefrontBrandMark>
          </CommerceLink>
          <nav aria-label="Storefront">
            <CommerceLink
              href={href("/")}
              onClick={(event) => {
                if (preview) {
                  event.preventDefault()
                  onReturn?.()
                }
              }}
            >
              Storefront
            </CommerceLink>
          </nav>
          <StorefrontFeatureActions />
        </header>
        {qaBanner}
        <main id="storefront-feature-main">{children}</main>
        <footer className="sf-feature-footer">
          {snapshot.resources.business.name}
        </footer>
      </div>
    )
  return (
    <>
      {body}
      <BagSheet />
      {preview ? null : <Toaster position="top-center" />}
    </>
  )
}

function storefrontDomain(slug: string) {
  return `${slug || "store"}.ewatrade.com`
}
