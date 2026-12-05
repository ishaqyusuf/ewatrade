import { canManageTenant, normalizeRole } from "@ewatrade/auth/roles"
import {
  BusinessLogoError,
  readOwnerBusinessLogo,
  readPublicBusinessLogo,
} from "@ewatrade/db/business-logos"
import {
  BUSINESS_LOGO_ASSETS,
  BUSINESS_LOGO_UPLOAD_MAX_BYTES,
  BUSINESS_LOGO_UPLOAD_TYPES,
  isBusinessLogoAssetName,
  isBusinessLogoId,
} from "@ewatrade/utils/business-logo"
import type { OpenAPIHono } from "@hono/zod-openapi"
import { TRPCError } from "@trpc/server"
import { getHTTPStatusCodeFromError } from "@trpc/server/http"
import type { Context } from "hono"
import { BusinessLogoImageError } from "./assets"
import { businessLogoTRPCError } from "./errors"
import {
  BusinessLogoServiceError,
  createLogosFromUpload,
  readBusinessLogoFile,
} from "./service"

const noStore = { "Cache-Control": "private, no-store" }

/** Loaded on first use so the route module stays importable without a database. */
async function protectedTenant(context: Context) {
  const { createTRPCContext, resolveProtectedTenantContext } = await import(
    "../trpc/init"
  )
  return resolveProtectedTenantContext(
    await createTRPCContext(undefined, context),
  )
}

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: noStore })
}

function httpError(error: unknown) {
  if (error instanceof BusinessLogoImageError)
    return jsonError(error.message, 400)
  let mapped: unknown = error
  if (
    error instanceof BusinessLogoError ||
    error instanceof BusinessLogoServiceError
  ) {
    try {
      businessLogoTRPCError(error)
    } catch (trpc) {
      mapped = trpc
    }
  }
  if (mapped instanceof TRPCError)
    return jsonError(mapped.message, getHTTPStatusCodeFromError(mapped))
  throw error
}

/** Reads at most `limit` bytes; larger bodies are refused without buffering. */
async function boundedBody(request: Request, limit: number) {
  const declared = Number(request.headers.get("content-length") ?? "0")
  if (declared > limit) return null
  if (!request.body) return new Uint8Array()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > limit) return null
      chunks.push(chunk.value)
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  return new Uint8Array(Buffer.concat(chunks))
}

export function registerBusinessLogoRoutes(app: OpenAPIHono) {
  app.post("/api/brand/logos/upload", async (context) => {
    context.header("Cache-Control", "private, no-store")
    try {
      const contentType = (context.req.header("content-type") ?? "")
        .split(";")[0]
        ?.trim()
        .toLowerCase()
      if (
        !BUSINESS_LOGO_UPLOAD_TYPES.includes(
          contentType as (typeof BUSINESS_LOGO_UPLOAD_TYPES)[number],
        )
      )
        return jsonError("Use a PNG, JPG or WebP image.", 415)
      const ctx = await protectedTenant(context)
      if ("assistantConversationId" in ctx && ctx.assistantConversationId)
        return jsonError("Not available here.", 403)
      const role = normalizeRole(ctx.tenantContext.membership.role)
      if (!role || !canManageTenant(role))
        return jsonError(
          "Only Owners and Admins can change the business logo.",
          403,
        )
      const bytes = await boundedBody(
        context.req.raw,
        BUSINESS_LOGO_UPLOAD_MAX_BYTES,
      )
      if (!bytes) return jsonError("That image is larger than 4 MB.", 413)
      if (!bytes.byteLength) return jsonError("Choose an image to upload.", 400)
      if (!ctx.session) return jsonError("Sign in to continue.", 401)
      const result = await createLogosFromUpload(
        ctx.db,
        {
          tenantId: ctx.tenantContext.tenant.id,
          userId: ctx.session.user.id,
          businessName: ctx.tenantContext.tenant.name,
          dataClassification: ctx.tenantContext.tenant.dataClassification,
        },
        bytes,
        context.req.raw.signal,
      )
      return context.json(result, 200)
    } catch (error) {
      return httpError(error)
    }
  })

  app.get("/api/brand/logos/:logoId/:asset", async (context) => {
    const logoId = context.req.param("logoId")
    const asset = context.req.param("asset")
    const preview = context.req.query("preview") === "1"
    if (!isBusinessLogoId(logoId) || !isBusinessLogoAssetName(asset))
      return jsonError("Not found.", 404)
    try {
      let found: {
        logo: NonNullable<Awaited<ReturnType<typeof readOwnerBusinessLogo>>>
        dataClassification: "LIVE" | "QA"
      } | null = null
      if (preview) {
        const ctx = await protectedTenant(context)
        const logo = await readOwnerBusinessLogo(ctx.db, {
          tenantId: ctx.tenantContext.tenant.id,
          logoId,
        })
        if (logo)
          found = {
            logo,
            dataClassification: ctx.tenantContext.tenant.dataClassification,
          }
      } else {
        const { prisma } = await import("@ewatrade/db/client")
        found = await readPublicBusinessLogo(prisma, { logoId })
      }
      const file = found?.logo.assets.find((entry) => entry.name === asset)
      if (!found || !file) return jsonError("Not found.", 404)
      const bytes = await readBusinessLogoFile(
        found.dataClassification,
        found.logo,
        file,
        context.req.raw.signal,
      ).catch(() => null)
      if (!bytes) return jsonError("Not found.", 404)
      const contentType =
        BUSINESS_LOGO_ASSETS.find((entry) => entry.name === asset)
          ?.contentType ?? "image/png"
      return new Response(Buffer.from(bytes), {
        headers: {
          "Content-Type": contentType,
          "Content-Length": String(bytes.byteLength),
          // Files never change under a logo id; removal stops new page loads
          // from referencing it, so a day of browser caching is safe.
          "Cache-Control": preview
            ? "private, no-store"
            : "public, max-age=86400, s-maxage=3600, stale-while-revalidate=86400",
          "X-Content-Type-Options": "nosniff",
          "Content-Disposition": "inline",
          ...(preview ? { Vary: "Cookie, Authorization" } : {}),
        },
      })
    } catch (error) {
      if (error instanceof TRPCError)
        return jsonError(error.message, getHTTPStatusCodeFromError(error))
      return httpError(error)
    }
  })
}
