import { storefrontManifest } from "@/components/storefront/storefront-metadata"
import { loadFactoryStorefront } from "@/lib/storefront-factory"
import { prisma } from "@ewatrade/db"
import type { MetadataRoute } from "next"
import { headers } from "next/headers"

export const dynamic = "force-dynamic"

/** Per-business manifest; the host decides which business it describes. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { load, storefront } = await loadFactoryStorefront(
    prisma,
    (await headers()).get("host") ?? "",
  )
  if (load.status !== "ready" || !storefront)
    return { start_url: "/", display: "browser" }
  return storefrontManifest(storefront)
}
