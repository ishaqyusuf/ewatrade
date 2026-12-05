import type { PublicStorefront } from "@/components/storefront/storefront-types"
import { resolveStorefrontApiOrigin } from "./api-origin"

const MAX_BYTES = 2 * 1024 * 1024

/**
 * The live logo as a data URL for the share card (the image renderer cannot
 * follow same-origin paths). Any failure falls back to initials.
 */
export async function shareLogoData(
  store: Pick<PublicStorefront, "logo">,
  fetcher: typeof fetch = fetch,
) {
  const logo = store.logo
  if (!logo) return null
  const path = logo.layout === "wordmark" ? logo.src : logo.markSrc
  try {
    const origin = resolveStorefrontApiOrigin({
      apiUrl: process.env.API_URL,
      publicApiUrl: process.env.NEXT_PUBLIC_API_URL,
    })
    const response = await fetcher(new URL(path, origin), {
      redirect: "error",
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    })
    if (!response.ok || response.headers.get("content-type") !== "image/png")
      return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!bytes.byteLength || bytes.byteLength > MAX_BYTES) return null
    return {
      layout: logo.layout,
      width: logo.width,
      height: logo.height,
      src: `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`,
    }
  } catch {
    return null
  }
}
export type ShareLogo = NonNullable<Awaited<ReturnType<typeof shareLogoData>>>
