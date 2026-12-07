import { isCatalogPhotoVariant } from "@ewatrade/catalog/photo-contracts"
import {
  CatalogPhotoError,
  getCatalogPublicPhotoTarget,
} from "@ewatrade/db/catalog-photos"
import { prisma } from "@ewatrade/db/client"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { loadCatalogPhotoDelivery } from "./photo-delivery"
import { catalogPhotoHttpError } from "./photo-http-errors"

/** Public URLs carry `v=<display digest prefix>` (see `publicCatalogPhotoPath`).
 * A matching version is immutable for browsers. Shared caches keep it at most
 * an hour, which bounds how long an unpublished photo can still be served.
 * Unversioned or stale-version requests revalidate every time. */
export function publicCatalogPhotoCacheHeaders(
  version: string | undefined,
  displayDigest: string,
): { "Cache-Control": string; "CDN-Cache-Control": string } {
  if (version && version.length >= 12 && displayDigest.startsWith(version))
    return {
      "Cache-Control": "public, max-age=31536000, immutable",
      "CDN-Cache-Control": "public, max-age=3600",
    }
  return {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "no-store",
  }
}

export function registerCatalogPublicPhotoRoutes(app: OpenAPIHono) {
  app.get(
    "/api/catalog/public/stores/:storeId/photos/:assetId",
    async (context) => {
      context.header("Cache-Control", "no-store")
      try {
        const lookup = {
          assetId: context.req.param("assetId"),
          storeId: context.req.param("storeId"),
        }
        const variant = context.req.query("variant") ?? "display"
        const version = context.req.query("v")
        if (
          !Object.values(lookup).every((value) =>
            /^[a-zA-Z0-9_-]{1,128}$/.test(value),
          ) ||
          !isCatalogPhotoVariant(variant) ||
          (version !== undefined && !/^[a-f0-9]{12,64}$/.test(version))
        )
          return context.json({ error: "Photo not found." }, 404)
        const target = await getCatalogPublicPhotoTarget(prisma, lookup)
        const photo = await loadCatalogPhotoDelivery(
          prisma,
          target,
          variant,
          context.req.raw.signal,
          { ifNoneMatch: context.req.header("If-None-Match") },
        )
        const current = await getCatalogPublicPhotoTarget(prisma, lookup)
        if (
          photo.displayDigest !== target.displayDigest ||
          current.displayDigest !== target.displayDigest ||
          current.photo.contentDigest !== target.photo.contentDigest ||
          current.storageStoreId !== target.storageStoreId ||
          current.photo.storagePath !== target.photo.storagePath
        )
          throw new CatalogPhotoError("PHOTO_NOT_FOUND", "Photo not found.")
        const headers = {
          "Content-Type": "image/webp",
          ...publicCatalogPhotoCacheHeaders(version, target.displayDigest),
          "X-Content-Type-Options": "nosniff",
          ETag: `"${photo.contentDigest}"`,
        }
        // Hono merges context headers over a returned Response, so replace the
        // request-wide no-store (kept for early error returns) explicitly.
        context.header("Cache-Control", headers["Cache-Control"])
        // Every 304 still passes the complete publication/verdict gates.
        if (
          !photo.bytes ||
          context.req.header("If-None-Match") === headers.ETag
        )
          return new Response(null, { status: 304, headers })
        return new Response(Buffer.from(photo.bytes), {
          headers: { ...headers, "Content-Length": String(photo.sizeBytes) },
        })
      } catch (error) {
        return catalogPhotoHttpError(error)
      }
    },
  )
}
