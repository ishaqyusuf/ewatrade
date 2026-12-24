import { loadFactoryStorefront } from "@/lib/storefront-factory"
import { auth } from "@ewatrade/auth"
import { prisma } from "@ewatrade/db"
import { isQaAnalyticsPrincipal } from "@ewatrade/events/qa-policy-server"
import { storefrontVisitorKey } from "@ewatrade/events/storefront-identity"
import {
  type StorefrontLiveLineInput,
  getSharedStorefrontLiveStore,
  liveTenantApproved,
  storefrontLivePayloadSchema,
} from "@ewatrade/events/storefront-live-store"
import {
  readBatchBody,
  storefrontCollectionEnabled,
} from "@ewatrade/events/storefront-server"

const headers = { "Cache-Control": "private, no-store" }

function liveCaptureEnabled(): boolean {
  if (process.env.LOGLY_STOREFRONT_LIVE_ENABLED !== "true") return false
  if (process.env.NODE_ENV === "production") {
    return storefrontCollectionEnabled(process.env)
  }
  return process.env.NEXT_PUBLIC_LOGLY_STOREFRONT_ENABLED === "true"
}

// Bound malformed or repetitive traffic before resolving a published catalog.
const writes = new Map<string, { until: number; count: number }>()
function allowed(request: Request, host: string) {
  const now = Date.now()
  const key = `${host}|${(request.headers.get("x-vercel-forwarded-for") ?? "local").slice(0, 64)}`
  const entry = writes.get(key)
  if (entry && entry.until > now) return ++entry.count <= 120
  if (writes.size >= 2048) {
    for (const [k, v] of writes) if (v.until <= now) writes.delete(k)
    if (writes.size >= 2048) return false
  }
  writes.set(key, { until: now + 60000, count: 1 })
  return true
}
export async function POST(request: Request) {
  try {
    return await ingest(request)
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
async function ingest(request: Request) {
  if (!liveCaptureEnabled()) {
    return new Response(null, { status: 204, headers })
  }
  if (
    request.headers.get("dnt") === "1" ||
    request.headers.get("sec-gpc") === "1"
  ) {
    return new Response(null, { status: 204, headers })
  }

  const host = request.headers.get("host")
  const origin = request.headers.get("origin")
  const allowedOrigin =
    host &&
    origin &&
    URL.canParse(origin) &&
    new URL(origin).host === host &&
    (process.env.NODE_ENV !== "production" || origin === `https://${host}`)
  if (!allowedOrigin) {
    return Response.json(
      { error: "Origin not allowed" },
      { status: 403, headers },
    )
  }

  const store = getSharedStorefrontLiveStore()
  if (!store) {
    return new Response(null, { status: 204, headers })
  }

  if (!host || !allowed(request, host))
    return new Response(null, { status: 429, headers })
  const payload = await readBatchBody(request, 16384)
  if (!payload.ok)
    return new Response(null, { status: payload.status, headers })
  const rawBody = payload.body
  const parsed = storefrontLivePayloadSchema.safeParse(rawBody)
  if (!parsed.success) {
    return Response.json({ error: "Invalid payload" }, { status: 400, headers })
  }

  const { load } = await loadFactoryStorefront(prisma, host)
  if (
    load.status !== "ready" ||
    load.scope.mode !== "live" ||
    !liveTenantApproved(load.scope.tenantId)
  ) {
    return new Response(null, { status: 204, headers })
  }

  const session = await auth.api.getSession({ headers: request.headers })
  const stored = session
    ? await prisma.session.findUnique({
        where: { id: session.session.id },
        select: { qaAuthorizationId: true },
      })
    : null
  if (
    isQaAnalyticsPrincipal({
      email: session?.user.email,
      qaSession: Boolean(stored?.qaAuthorizationId),
    })
  ) {
    return new Response(null, { status: 204, headers })
  }

  const secret =
    process.env.LOGLY_IDENTITY_SECRET ?? "ewatrade-local-live-visitor-secret"
  const visitorKey = storefrontVisitorKey(
    secret,
    load.scope.tenantId,
    parsed.data.visitorId,
  )

  const generation = parsed.data.cartGenerationId
    ? storefrontVisitorKey(
        secret,
        load.scope.tenantId,
        JSON.stringify([
          load.scope.siteId,
          visitorKey,
          parsed.data.cartGenerationId,
        ]),
      )
    : undefined
  if (parsed.data.kind === "heartbeat") {
    await store.recordHeartbeat({
      tenantId: load.scope.tenantId,
      siteId: load.scope.siteId,
      visitorKey,
      stage: parsed.data.stage,
      cartGenerationId: generation,
    })
    return Response.json({ accepted: true }, { status: 202, headers })
  }

  if (parsed.data.kind === "close") {
    if (!generation) {
      return Response.json(
        { error: "Missing cartGenerationId" },
        { status: 400, headers },
      )
    }
    await store.closeCart({
      tenantId: load.scope.tenantId,
      siteId: load.scope.siteId,
      visitorKey,
      cartGenerationId: generation,
      reason: parsed.data.reason ?? "cleared",
    })
    return Response.json({ accepted: true }, { status: 202, headers })
  }

  // Cart snapshot: resolve every offering against the server-loaded published catalog.
  if (!generation || parsed.data.revision === undefined || !parsed.data.lines) {
    return Response.json(
      { error: "Invalid cart snapshot" },
      { status: 400, headers },
    )
  }

  const offeringLookup = new Map<
    string,
    {
      catalogItemId: string
      itemName: string
      optionName: string | null
      unitLabel: string | null
      unitPriceMinor: number | null
      currencyCode: string
      sensitive: boolean
    }
  >()
  for (const item of load.snapshot.resources.catalog.items) {
    const isSensitive = Boolean(
      item.category?.name &&
        /prescription|pharmacy|controlled/i.test(item.category.name),
    )
    for (const option of item.options) {
      offeringLookup.set(option.id, {
        catalogItemId: item.id,
        itemName: item.name,
        optionName: option.name || null,
        unitLabel: option.unit?.label ?? null,
        unitPriceMinor: option.priceMinor,
        currencyCode: option.currencyCode,
        sensitive: isSensitive,
      })
    }
  }

  const resolvedLines: StorefrontLiveLineInput[] = []
  for (const line of parsed.data.lines) {
    const catalogEntry = offeringLookup.get(line.offeringId)
    if (!catalogEntry) continue
    resolvedLines.push({
      offeringId: line.offeringId,
      quantity: line.quantity,
      ...catalogEntry,
    })
  }

  if (
    resolvedLines.length !== parsed.data.lines.length ||
    !resolvedLines.length
  )
    return new Response(null, { status: 400, headers })
  const result = await store.recordCartSnapshot({
    tenantId: load.scope.tenantId,
    siteId: load.scope.siteId,
    visitorKey,
    cartGenerationId: generation,
    revision: parsed.data.revision,
    stage: parsed.data.stage === "checking_out" ? "checking_out" : "in_cart",
    source: parsed.data.source ?? "edit",
    lines: resolvedLines,
  })

  return Response.json(result, { status: 202, headers })
}
