import { isCatalogPhotoVariant } from "@ewatrade/catalog/photo-contracts"
import {
  CatalogAiError,
  readCatalogAiSuggestionTarget,
} from "@ewatrade/db/catalog-ai-images"
import {
  CatalogPhotoError,
  getCatalogPhotoReadTarget,
} from "@ewatrade/db/catalog-photos"
import type { OpenAPIHono } from "@hono/zod-openapi"
import type { Context } from "hono"
import { catalogPhotoMetadataSchema } from "../schemas/catalog-photos"
import { createTRPCContext, resolveProtectedTenantContext } from "../trpc/init"
import { catalogPhotoActorScope } from "./photo-access"
import {
  type CatalogPhotoDelivery,
  loadCatalogPhotoDelivery,
} from "./photo-delivery"
import { catalogPhotoHttpError } from "./photo-http-errors"

/** An asset ID is bound to one source digest at intent time, so its preview
 * bytes never change; a signed-in browser may keep them privately for a day.
 * Every request (and 304) still passes fresh authorization. */
function previewResponse(context: Context, photo: CatalogPhotoDelivery) {
  const headers = {
    "Content-Type": "image/webp",
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": "inline",
    Vary: "Cookie, Authorization",
    ETag: `"${photo.contentDigest}"`,
  }
  // Hono merges context headers over a returned Response, so replace the
  // request-wide no-store (kept for early error returns) explicitly.
  context.header("Cache-Control", headers["Cache-Control"])
  if (!photo.bytes || context.req.header("If-None-Match") === headers.ETag)
    return new Response(null, { status: 304, headers })
  return new Response(Buffer.from(photo.bytes), {
    headers: { ...headers, "Content-Length": String(photo.sizeBytes) },
  })
}

export function registerCatalogPhotoPreviewRoutes(app: OpenAPIHono) {
  app.get("/api/catalog/photos/:assetId/preview", async (context) => {
    context.header("Cache-Control", "private, no-store")
    try {
      const parsed = catalogPhotoMetadataSchema.safeParse({
        assetId: context.req.param("assetId"),
        storeId: context.req.query("storeId"),
      })
      const variant = context.req.query("variant") ?? "display"
      if (!parsed.success || !isCatalogPhotoVariant(variant))
        return context.json({ error: "Invalid photo preview." }, 400)
      const ctx = await resolveProtectedTenantContext(
        await createTRPCContext(undefined, context),
      )
      const scope = catalogPhotoActorScope(ctx, parsed.data.storeId)
      const lookup = { ...scope, assetId: parsed.data.assetId }
      const target = await getCatalogPhotoReadTarget(ctx.db, lookup)
      const photo = await loadCatalogPhotoDelivery(
        ctx.db,
        target,
        variant,
        context.req.raw.signal,
        { ifNoneMatch: context.req.header("If-None-Match") },
      )
      // Revocation/removal during provider/decoder work must not release bytes.
      const freshContext = await resolveProtectedTenantContext(
        await createTRPCContext(undefined, context),
      )
      const freshScope = catalogPhotoActorScope(
        freshContext,
        parsed.data.storeId,
      )
      if (
        freshScope.actorUserId !== scope.actorUserId ||
        freshScope.tenantId !== scope.tenantId ||
        freshScope.storeId !== scope.storeId
      )
        throw new CatalogPhotoError("PHOTO_NOT_FOUND", "Photo not found.")
      const current = await getCatalogPhotoReadTarget(freshContext.db, {
        ...freshScope,
        assetId: parsed.data.assetId,
      })
      if (
        current.storageStoreId !== target.storageStoreId ||
        current.photo.contentDigest !== target.photo.contentDigest ||
        current.photo.storagePath !== target.photo.storagePath
      )
        throw new CatalogPhotoError("PHOTO_NOT_FOUND", "Photo not found.")
      return previewResponse(context, photo)
    } catch (error) {
      return catalogPhotoHttpError(error)
    }
  })
}

/**
 * Suggested public AI images. Any signed-in merchant who manages the Store
 * may view one; the source business, prompt and item stay hidden.
 */
export function registerCatalogAiSuggestionPreviewRoutes(app: OpenAPIHono) {
  app.get("/api/catalog/photos/suggested/:assetId/preview", async (context) => {
    context.header("Cache-Control", "private, no-store")
    try {
      const parsed = catalogPhotoMetadataSchema.safeParse({
        assetId: context.req.param("assetId"),
        storeId: context.req.query("storeId"),
      })
      const variant = context.req.query("variant") ?? "thumbnail"
      if (!parsed.success || !isCatalogPhotoVariant(variant))
        return context.json({ error: "Invalid photo preview." }, 400)
      const ctx = await resolveProtectedTenantContext(
        await createTRPCContext(undefined, context),
      )
      const scope = catalogPhotoActorScope(ctx, parsed.data.storeId)
      const tenant = await ctx.db.tenant.findUniqueOrThrow({
        where: { id: scope.tenantId },
        select: { dataClassification: true },
      })
      const target = await readCatalogAiSuggestionTarget(ctx.db, {
        assetId: parsed.data.assetId,
        dataClassification: tenant.dataClassification,
      })
      const photo = await loadCatalogPhotoDelivery(
        ctx.db,
        target,
        variant,
        context.req.raw.signal,
        { ifNoneMatch: context.req.header("If-None-Match") },
      )
      // Removal during decoder work must not release bytes.
      const current = await readCatalogAiSuggestionTarget(ctx.db, {
        assetId: parsed.data.assetId,
        dataClassification: tenant.dataClassification,
      })
      if (current.photo.contentDigest !== target.photo.contentDigest)
        throw new CatalogPhotoError("PHOTO_NOT_FOUND", "Photo not found.")
      return previewResponse(context, photo)
    } catch (error) {
      if (error instanceof CatalogAiError)
        return context.json({ error: "Photo not found." }, 404)
      return catalogPhotoHttpError(error)
    }
  })
}
