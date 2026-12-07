import {
  CatalogAiError,
  readCatalogAiSuggestionTarget,
} from "@ewatrade/db/catalog-ai-images"
import {
  CatalogPhotoError,
  getCatalogPhotoReadTarget,
} from "@ewatrade/db/catalog-photos"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { catalogPhotoMetadataSchema } from "../schemas/catalog-photos"
import { createTRPCContext, resolveProtectedTenantContext } from "../trpc/init"
import { catalogPhotoActorScope } from "./photo-access"
import { loadCatalogPhotoDelivery } from "./photo-delivery"
import { catalogPhotoHttpError } from "./photo-http-errors"

export function registerCatalogPhotoPreviewRoutes(app: OpenAPIHono) {
  app.get("/api/catalog/photos/:assetId/preview", async (context) => {
    context.header("Cache-Control", "private, no-store")
    try {
      const parsed = catalogPhotoMetadataSchema.safeParse({
        assetId: context.req.param("assetId"),
        storeId: context.req.query("storeId"),
      })
      const variant = context.req.query("variant") ?? "display"
      if (!parsed.success || (variant !== "display" && variant !== "thumbnail"))
        return context.json({ error: "Invalid photo preview." }, 400)
      const ctx = await resolveProtectedTenantContext(
        await createTRPCContext(undefined, context),
      )
      const scope = catalogPhotoActorScope(ctx, parsed.data.storeId)
      const lookup = { ...scope, assetId: parsed.data.assetId }
      const target = await getCatalogPhotoReadTarget(ctx.db, lookup)
      const processed = await loadCatalogPhotoDelivery(
        ctx.db,
        target,
        context.req.raw.signal,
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
      const photo = processed[variant]
      return new Response(Buffer.from(photo.bytes), {
        headers: {
          "Content-Type": "image/webp",
          "Content-Length": String(photo.sizeBytes),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
          Vary: "Cookie, Authorization",
        },
      })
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
      if (!parsed.success || (variant !== "display" && variant !== "thumbnail"))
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
      const processed = await loadCatalogPhotoDelivery(
        ctx.db,
        target,
        context.req.raw.signal,
      )
      // Removal during decoder work must not release bytes.
      const current = await readCatalogAiSuggestionTarget(ctx.db, {
        assetId: parsed.data.assetId,
        dataClassification: tenant.dataClassification,
      })
      if (current.photo.contentDigest !== target.photo.contentDigest)
        throw new CatalogPhotoError("PHOTO_NOT_FOUND", "Photo not found.")
      const photo = processed[variant]
      return new Response(Buffer.from(photo.bytes), {
        headers: {
          "Content-Type": "image/webp",
          "Content-Length": String(photo.sizeBytes),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
          Vary: "Cookie, Authorization",
        },
      })
    } catch (error) {
      if (error instanceof CatalogAiError)
        return context.json({ error: "Photo not found." }, 404)
      return catalogPhotoHttpError(error)
    }
  })
}
