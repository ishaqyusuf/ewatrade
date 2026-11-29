"use client"

import { StorefrontAttribution } from "@ewatrade/storefront-runtime/primitives"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { CSSProperties } from "react"
import type { SectionInstance } from "../../../storefront-contracts/src/manifest"
import { CommerceStudioSectionPreview } from "../commerce-studio/render"
import { MarketHallDetail } from "../market-hall/render"
import { ServiceConciergeHeader } from "../service-concierge/render"
import { TemplateActions, TemplateHost } from "../shared/commerce"
import { onAccentColor, readableCanvasColors } from "../shared/theme"
import { portableFamily, portableSectionKind } from "./catalog"
import type { CanvasEditing } from "./copy"
import { CanvasSection } from "./section"
import { ShopfrontHeader, isShopfront } from "./shopfront"

export type { CanvasEditing } from "./copy"
export { phraseKeys } from "./rotation"
export { CanvasSection } from "./section"

type Props = {
  snapshot: StorefrontClientSnapshot
  domain: string
  after?: string
  customerChatOrigin: string
  pageKey?: string
  editing?: CanvasEditing
  onPageChange?: (key: string) => void
}

export function CanvasStorefront({
  snapshot,
  domain,
  pageKey = "home",
  editing,
  onPageChange,
  customerChatOrigin,
  after,
  syncUrl = false,
}: Props & { syncUrl?: boolean }) {
  const { composition, resources } = snapshot
  const page =
    composition.pages.find((entry) => entry.key === pageKey) ??
    composition.pages[0]
  if (!page) return null
  const family = portableFamily(composition.template.key)
  const concierge = composition.template.key === "service-concierge"
  const shopfront = isShopfront(composition.template)
  const theme = {
    ...(shopfront
      ? { "--cv-on-accent": onAccentColor(composition.theme.accent) }
      : {}),
    "--cv-accent": composition.theme.accent,
    "--cv-accent-text": readableCanvasColors(composition.theme).accentText,
    "--cv-background": readableCanvasColors(composition.theme).background,
    "--cv-radius":
      composition.theme.radius === "none"
        ? "0px"
        : composition.theme.radius === "rounded"
          ? "14px"
          : "4px",
    fontFamily:
      composition.theme.font === "serif"
        ? 'Georgia, "Times New Roman", serif'
        : concierge
          ? '"Manrope", "Geist", system-ui, sans-serif'
          : '"Geist", system-ui, sans-serif',
  } as CSSProperties
  const site = (
    <div
      className={`cv-site tf-store tf-${family === "desk" ? "desk" : "retail"}${shopfront ? " cv-shopfront" : ""}`}
      data-template={composition.template.key}
      data-page={page.key}
      style={theme}
    >
      {shopfront ? (
        <ShopfrontHeader
          name={resources.business.name}
          pages={composition.pages}
          current={page.key}
          domain={domain}
          onPageChange={onPageChange}
          sticky={!editing && !onPageChange}
        />
      ) : concierge ? (
        <ServiceConciergeHeader
          name={resources.business.name}
          pages={composition.pages}
          current={page.key}
          onPageChange={onPageChange}
        />
      ) : (
        <header className={`cv-header cv-${family}`}>
          <div className="cv-wrap">
            <strong>{resources.business.name}</strong>
            <nav aria-label="Storefront pages">
              {composition.pages.map((entry) => (
                <a
                  key={entry.key}
                  href={entry.key === "home" ? "/" : `/${entry.key}`}
                  aria-current={page.key === entry.key ? "page" : undefined}
                  onClick={
                    onPageChange
                      ? (event) => {
                          event.preventDefault()
                          onPageChange(entry.key)
                        }
                      : undefined
                  }
                >
                  {entry.key === "home" ? "Home" : "About"}
                </a>
              ))}
            </nav>
            <TemplateActions domain={domain} />
          </div>
        </header>
      )}
      <main>
        {page.sections
          .filter(
            (section) =>
              section.visible &&
              !["studio-header", "studio-footer"].includes(section.type),
          )
          .map((section) => (
            <CanvasSection
              key={section.id}
              syncUrl={syncUrl && !editing && !onPageChange}
              section={section}
              snapshot={snapshot}
              domain={domain}
              after={after}
              customerChatOrigin={customerChatOrigin}
              editing={editing}
            />
          ))}
      </main>
      <footer className="cv-footer">
        <div className="cv-wrap">
          {shopfront ? (
            <span>© {resources.business.name}</span>
          ) : (
            <span>
              {resources.business.name} · {domain}
            </span>
          )}
          <span>
            <StorefrontAttribution />
          </span>
        </div>
      </footer>
    </div>
  )
  return (
    <TemplateHost snapshot={snapshot}>
      {family === "hall" ? (
        <MarketHallDetail
          domain={domain}
          // A portable collection on the same page already owns the ?item= dialog.
          deepLink={
            !page.sections.some(
              (section) =>
                section.visible &&
                portableSectionKind(section.type) === "collection",
            )
          }
          syncUrl={syncUrl && !editing && !onPageChange}
        >
          {site}
        </MarketHallDetail>
      ) : (
        site
      )}
    </TemplateHost>
  )
}

export function CanvasSectionPreview({
  section,
  snapshot,
}: { section: SectionInstance; snapshot: StorefrontClientSnapshot }) {
  if (section.type.startsWith("commerce-studio-"))
    return (
      <CommerceStudioSectionPreview section={section} snapshot={snapshot} />
    )
  const minimal = {
    ...snapshot,
    mode: "preview" as const,
    resources: {
      ...snapshot.resources,
      catalog: {
        ...snapshot.resources.catalog,
        items: snapshot.resources.catalog.items.slice(0, 4),
      },
    },
  }
  const shopfront = isShopfront(
    snapshot.composition.template,
    section.source?.templateKey ?? snapshot.composition.template.key,
  )
  const theme = {
    ...(shopfront
      ? { "--cv-on-accent": onAccentColor(snapshot.composition.theme.accent) }
      : {}),
    "--cv-accent": snapshot.composition.theme.accent,
    "--cv-accent-text": readableCanvasColors(snapshot.composition.theme)
      .accentText,
    "--cv-background": readableCanvasColors(snapshot.composition.theme)
      .background,
    "--cv-radius":
      snapshot.composition.theme.radius === "rounded"
        ? "14px"
        : snapshot.composition.theme.radius === "none"
          ? "0px"
          : "4px",
    fontFamily:
      snapshot.composition.theme.font === "serif"
        ? "Georgia, serif"
        : "system-ui, sans-serif",
  } as CSSProperties
  return (
    <TemplateHost snapshot={minimal}>
      <div
        className={`cv-site tf-store tf-retail${shopfront ? " cv-shopfront" : ""}`}
        style={theme}
      >
        <CanvasSection
          section={section}
          snapshot={minimal}
          domain={`${snapshot.resources.business.slug}.ewatrade.com`}
          thumbnail
        />
      </div>
    </TemplateHost>
  )
}
