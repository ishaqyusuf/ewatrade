import { getBaseUrl } from "@/lib/base-url"
import { LAGOON } from "@/lib/brand-theme"
import { resolveBusinessLogoUrl } from "@ewatrade/utils/business-logo"
import { Image } from "expo-image"
import { type ReactNode, useState } from "react"

/** Absolute logo URL for a `tenant.businesses` mark path, or null. */
export function businessLogoMarkUri(path: string | null | undefined) {
  if (!path) return null
  try {
    return resolveBusinessLogoUrl(path, getBaseUrl())
  } catch {
    // A build without an API origin shows the fallback instead of crashing.
    return null
  }
}

/**
 * A business's live logo mark. Shows `fallback` when the business has no
 * logo, or the image cannot load (offline before it was ever cached, or a
 * logo removed since the list was read). Disk-cached so a seen logo still
 * shows offline; URLs contain the logo id, so a new logo never shows stale.
 */
export function BusinessLogoMark({
  path,
  size,
  radius = 10,
  fallback = null,
}: {
  path: string | null | undefined
  size: number
  radius?: number
  fallback?: ReactNode
}) {
  const uri = businessLogoMarkUri(path)
  const [failedUri, setFailedUri] = useState<string | null>(null)
  if (!uri || failedUri === uri) return <>{fallback}</>
  return (
    <Image
      accessibilityElementsHidden
      importantForAccessibility="no"
      cachePolicy="disk"
      contentFit="contain"
      onError={() => setFailedUri(uri)}
      recyclingKey={uri}
      source={{ uri }}
      style={{
        backgroundColor: LAGOON.light.paper,
        borderRadius: radius,
        height: size,
        width: size,
      }}
      testID="business-logo-mark"
    />
  )
}
