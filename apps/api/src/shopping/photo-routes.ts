import {
  isShoppingError,
  markShoppingPhotoUploaded,
  readShoppingPhoto,
  requireShoppingActor,
} from "@ewatrade/db/shopping"
import { attachmentContentEtag } from "@ewatrade/private-media/attachment-thumbnails"
import { PrivateObjectStorageError } from "@ewatrade/private-media/object-storage"
import {
  SHOPPING_PHOTO_MAX_BYTES,
  acceptsShoppingPhotoBytes,
  createShoppingPhotoStorage,
} from "@ewatrade/private-media/shopping-photos"
import {
  VerifiedUploadError,
  readVerifiedUpload,
} from "@ewatrade/private-media/verified-upload"
import { QaProviderPolicyError } from "@ewatrade/utils/qa-provider-policy"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { TRPCError } from "@trpc/server"
import { getHTTPStatusCodeFromError } from "@trpc/server/http"
import type { Context } from "hono"
import { z } from "zod"
import { createTRPCContext, resolveProtectedTenantContext } from "../trpc/init"
import {
  attachmentBytesResponse,
  attachmentNotModified,
  attachmentThumbnailResponse,
  matchesAttachmentEtag,
  parseAttachmentContentVariant,
  storeAttachmentThumbnail,
} from "../utils/private-attachment-media"
import { shoppingHttpStatus } from "./errors"

const photoIdSchema = z.string().min(1).max(64)

function refuse(
  context: Context,
  status: number,
  code: string,
  message: string,
) {
  context.header("Cache-Control", "private, no-store")
  return context.json({ code, error: message }, status as 400)
}

/** Anyone recording trips for this business (switch on, shopping.trips); never public. */
async function admit(context: Context) {
  const ctx = await resolveProtectedTenantContext(
    await createTRPCContext(undefined, context),
  )
  const actor = await requireShoppingActor(ctx.db, {
    tenantId: ctx.tenantContext.tenant.id,
    membershipId: ctx.tenantContext.membership.id,
    userId: ctx.session.user.id,
  })
  return {
    db: ctx.db,
    tenantId: actor.tenantId,
    dataClassification: ctx.tenantContext.tenant.dataClassification,
  }
}

function target(row: Awaited<ReturnType<typeof readShoppingPhoto>>) {
  return {
    tenantId: row.tenantId,
    photoId: row.id,
    kind: row.kind,
    contentDigest: row.contentDigest,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
  }
}

function mapError(context: Context, error: unknown) {
  if (context.req.raw.body && !context.req.raw.body.locked)
    void context.req.raw.body.cancel().catch(() => undefined)
  if (isShoppingError(error))
    return refuse(context, shoppingHttpStatus(error), error.code, error.message)
  if (error instanceof VerifiedUploadError)
    return refuse(context, error.status, "UPLOAD_REFUSED", error.message)
  if (error instanceof QaProviderPolicyError)
    return refuse(
      context,
      412,
      "UPLOADS_UNAVAILABLE",
      "Photo uploads are unavailable for this business.",
    )
  if (
    error instanceof PrivateObjectStorageError &&
    error.code === "INTEGRITY_MISMATCH"
  )
    return refuse(
      context,
      400,
      "UPLOAD_REFUSED",
      "The photo must match the upload you started.",
    )
  if (error instanceof PrivateObjectStorageError)
    return refuse(
      context,
      503,
      "STORAGE_UNAVAILABLE",
      "Photos can't be saved right now. Try again in a moment.",
    )
  if (error instanceof TRPCError)
    return refuse(
      context,
      getHTTPStatusCodeFromError(error),
      error.code,
      error.message,
    )
  throw error
}

/**
 * Product and receipt photos. The intent comes from shopping.photos.createIntent
 * (type, size, SHA-256); the bytes follow here and must match it.
 */
export function registerShoppingPhotoRoutes(
  app: Pick<OpenAPIHono, "get" | "put">,
) {
  app.put("/api/shopping/photos/:photoId/upload", async (context) => {
    context.header("Cache-Control", "private, no-store")
    try {
      const photoId = photoIdSchema.safeParse(context.req.param("photoId"))
      if (!photoId.success)
        return refuse(context, 400, "BAD_REQUEST", "Invalid photo.")
      const { db, tenantId, dataClassification } = await admit(context)
      const row = await readShoppingPhoto(db, {
        tenantId,
        photoId: photoId.data,
      })
      // A replay after a successful upload returns the current state.
      if (row.uploadStatus === "AVAILABLE") {
        void context.req.raw.body?.cancel().catch(() => undefined)
        return context.json({ photoId: row.id, status: row.uploadStatus })
      }
      if (row.uploadStatus === "REVOKED")
        return refuse(context, 409, "UPLOAD_REFUSED", "This photo was removed.")
      const bytes = await readVerifiedUpload(context.req.raw, row, {
        maxBytes: SHOPPING_PHOTO_MAX_BYTES,
        accepts: acceptsShoppingPhotoBytes,
      })
      const storage = createShoppingPhotoStorage(dataClassification)
      const { storagePath } = await storage.stage({
        target: target(row),
        bytes,
        abortSignal: context.req.raw.signal,
      })
      await markShoppingPhotoUploaded(db, {
        tenantId,
        photoId: row.id,
        storagePath,
        storageProvider: storage.provider,
        storageStoreId: storage.storeId ?? null,
      })
      await storeAttachmentThumbnail(storage, {
        target: target(row),
        bytes,
        contentType: row.contentType,
      })
      return context.json({ photoId: row.id, status: "AVAILABLE" })
    } catch (error) {
      return mapError(context, error)
    }
  })

  /** The photo, or with `?variant=thumbnail` a ≈320 px WebP. Authorized on every request. */
  app.get("/api/shopping/photos/:photoId/content", async (context) => {
    try {
      const photoId = photoIdSchema.safeParse(context.req.param("photoId"))
      const variant = parseAttachmentContentVariant(
        context.req.query("variant"),
      )
      if (!photoId.success || !variant)
        return refuse(context, 400, "BAD_REQUEST", "Invalid photo.")
      const { db, tenantId, dataClassification } = await admit(context)
      const row = await readShoppingPhoto(db, {
        tenantId,
        photoId: photoId.data,
      })
      if (row.uploadStatus !== "AVAILABLE" || !row.storagePath)
        return refuse(
          context,
          404,
          "PHOTO_NOT_READY",
          "This photo is still uploading.",
        )
      const etag = attachmentContentEtag(row.contentDigest, variant)
      if (matchesAttachmentEtag(context.req.header("if-none-match"), etag))
        return attachmentNotModified(etag)
      const storage = createShoppingPhotoStorage(dataClassification)
      if (variant === "thumbnail")
        return await attachmentThumbnailResponse(context, storage, {
          target: target(row),
          contentDigest: row.contentDigest,
          contentType: row.contentType,
        })
      const bytes = await storage.read({ target: target(row) })
      return attachmentBytesResponse({
        bytes,
        contentType: row.contentType,
        etag,
      })
    } catch (error) {
      return mapError(context, error)
    }
  })
}
