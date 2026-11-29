import { readStorefrontFeatureConfig } from "@ewatrade/storefront-contracts/features"
import type { StorefrontRoute } from "@ewatrade/storefront-contracts/routes"
import type { StorefrontFeaturePresentation } from "@ewatrade/storefront-runtime/feature-theme"
import { storefrontFeatureTokens } from "@ewatrade/storefront-runtime/feature-theme"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import { isCanvasManifest } from "../canvas/catalog"
import { canvasVersion } from "../canvas/manifests"
import {
  commerceThemeStyle,
  headerSettings,
} from "../commerce-studio/presentation"
import { onAccentColor, readableCanvasColors } from "./theme"

/** Trusted family adapters own branding. No feature implementation selects templates. */
export function storefrontFeaturePresentation(
  snapshot: StorefrontClientSnapshot,
): StorefrontFeaturePresentation {
  if (snapshot.composition.template.key === "commerce-studio")
    return {
      details: headerSettings(snapshot.composition),
      style: commerceThemeStyle(snapshot.composition.theme),
    }
  const config = readStorefrontFeatureConfig(snapshot.composition)
  return {
    details: {
      tagline: "",
      location: "",
      hours: "",
      deliveryNote: "",
      showLogin: true,
      offerPickup: config?.orders.fulfilment.includes("pickup") ?? false,
      offerDelivery: config?.orders.fulfilment.includes("delivery") ?? false,
    },
    style: storefrontUsesCanvasChrome(snapshot)
      ? canvasFeatureTokens(snapshot.composition)
      : ({
          ...storefrontFeatureTokens(snapshot.composition.theme),
          "--sf-feature-font-body": "system-ui, sans-serif",
          "--sf-feature-font-heading":
            snapshot.composition.theme.font === "serif"
              ? "Georgia, serif"
              : "system-ui, sans-serif",
        } as StorefrontFeaturePresentation["style"]),
  }
}

/** Canvas templates (Shopfront among them) host feature pages in their own frame. */
export function storefrontUsesCanvasChrome(snapshot: StorefrontClientSnapshot) {
  return (
    snapshot.composition.template.key !== "commerce-studio" &&
    isCanvasManifest(snapshot.composition.template)
  )
}

/**
 * Feature tokens that match the canvas page around them: the same readable
 * background, accent ink, on-accent colour, radius and type as `.cv-site`.
 */
function canvasFeatureTokens(
  composition: StorefrontClientSnapshot["composition"],
): StorefrontFeaturePresentation["style"] {
  const { theme } = composition
  const colors = readableCanvasColors(theme)
  const font =
    theme.font === "serif"
      ? 'Georgia, "Times New Roman", serif'
      : composition.template.key === "service-concierge"
        ? '"Manrope", "Geist", system-ui, sans-serif'
        : '"Geist", system-ui, sans-serif'
  return {
    ...storefrontFeatureTokens({ ...theme, background: colors.background }),
    "--sf-feature-accent-ink": colors.accentText,
    // Same pin as canvas/shopfront isShopfront; that module is client-only.
    ...(composition.template.key === "catalog-v4" &&
    composition.template.version === canvasVersion
      ? { "--sf-feature-on-accent": onAccentColor(theme.accent) }
      : {}),
    "--sf-feature-radius":
      theme.radius === "none"
        ? "0px"
        : theme.radius === "rounded"
          ? "14px"
          : "4px",
    "--sf-feature-font-body": font,
    "--sf-feature-font-heading": font,
  } as StorefrontFeaturePresentation["style"]
}

export function storefrontSharedDetail(snapshot: StorefrontClientSnapshot) {
  return snapshot.composition.schemaVersion === 2
    ? snapshot.resources.catalog.highlightedItem
    : null
}

export function storefrontUsesFeaturePage(
  snapshot: StorefrontClientSnapshot,
  route?: StorefrontRoute,
) {
  return Boolean(
    (route && route.kind !== "page") || storefrontSharedDetail(snapshot),
  )
}
