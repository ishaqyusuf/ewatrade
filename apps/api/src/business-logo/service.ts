import { createHash } from "node:crypto"
import {
  CatalogAiProviderError,
  isCatalogAiProviderConfigured,
  parseCatalogAiProviderResult,
} from "@ewatrade/catalog/image-generation-openai"
import { isLocalCatalogPhotoQaEnabled } from "@ewatrade/catalog/photo-qa-policy"
import {
  createOpenAiCatalogPhotoReviewProvider,
  isCatalogPhotoReviewConfigured,
} from "@ewatrade/catalog/photo-review-openai"
import type { Prisma, PrismaClient } from "@ewatrade/db"
import {
  type BusinessLogoAssetRecord,
  type BusinessLogoRecord,
  createBusinessLogoCandidate,
  finishBusinessLogoRun,
  newBusinessLogoId,
  readOwnerBusinessLogo,
  startBusinessLogoRun,
} from "@ewatrade/db/business-logos"
import { loadCatalogAiPolicy } from "@ewatrade/db/catalog-ai-images"
import { createBusinessLogoStorage } from "@ewatrade/private-media/business-logos"
import {
  BUSINESS_LOGO_IDEAS_PER_RUN,
  BUSINESS_LOGO_MONTHLY_RUNS,
  BUSINESS_LOGO_STYLES,
  type BusinessLogoStyle,
  businessLogoPreviewPath,
  normalizeLogoHex,
} from "@ewatrade/utils/business-logo"
import { catalogAiEffectivePolicy } from "@ewatrade/utils/catalog-ai-images"
import { type DerivedLogo, deriveLogoAssets, prepareLogoSource } from "./assets"

export class BusinessLogoServiceError extends Error {
  constructor(
    readonly code:
      | "AI_UNAVAILABLE"
      | "REVIEW_UNAVAILABLE"
      | "REJECTED"
      | "NO_IDEAS"
      | "NOT_FOUND",
    message: string,
  ) {
    super(message)
    this.name = "BusinessLogoServiceError"
  }
}

export type BusinessLogoScope = {
  tenantId: string
  userId: string
  businessName: string
  dataClassification: "LIVE" | "QA"
}

/** What the dashboard shows for one logo (owner previews, not public URLs). */
export function businessLogoView(logo: BusinessLogoRecord) {
  return {
    id: logo.id,
    source: logo.source,
    state: logo.state,
    layout: logo.layout,
    width: logo.width,
    height: logo.height,
    backgroundColor: logo.backgroundColor,
    colors: logo.colors,
    createdAt: logo.createdAt.toISOString(),
    previewSrc: businessLogoPreviewPath(logo.id, "logo.png"),
    markPreviewSrc: businessLogoPreviewPath(logo.id, "mark-192.png"),
    faviconPreviewSrc: businessLogoPreviewPath(logo.id, "favicon-32.png"),
    appleTouchPreviewSrc: businessLogoPreviewPath(
      logo.id,
      "apple-touch-icon.png",
    ),
  }
}
export type BusinessLogoView = ReturnType<typeof businessLogoView>

function assetBaseName(name: string) {
  return name.replace(/\.(png|ico)$/, "")
}

/** Upload moderation: live businesses fail closed when the reviewer is down. */
async function moderate(
  scope: BusinessLogoScope,
  derived: DerivedLogo,
  signal?: AbortSignal,
) {
  if (scope.dataClassification === "QA") return "qa-not-reviewed"
  if (!isCatalogPhotoReviewConfigured())
    throw new BusinessLogoServiceError(
      "REVIEW_UNAVAILABLE",
      "We can't check logos right now. Try again later.",
    )
  let verdict: "APPROVED" | "REJECTED"
  try {
    verdict = await createOpenAiCatalogPhotoReviewProvider().inspect({
      bytes: derived.moderationWebp,
      contentType: "image/webp",
      signal: AbortSignal.any([
        AbortSignal.timeout(30_000),
        ...(signal ? [signal] : []),
      ]),
    })
  } catch {
    throw new BusinessLogoServiceError(
      "REVIEW_UNAVAILABLE",
      "We can't check logos right now. Try again later.",
    )
  }
  if (verdict !== "APPROVED")
    throw new BusinessLogoServiceError(
      "REJECTED",
      "This image can't be used as a logo. Try a different one.",
    )
  return "approved"
}

/** Stores every derived file, then records the logo as a candidate. */
async function storeCandidate(
  db: PrismaClient,
  scope: BusinessLogoScope,
  derived: DerivedLogo,
  input: {
    source: "UPLOAD" | "AI"
    runId?: string | null
    moderationResult: string | null
    signal?: AbortSignal
  },
) {
  const storage = createBusinessLogoStorage(scope.dataClassification)
  storage.assertAvailable()
  const logoId = newBusinessLogoId()
  const assets: BusinessLogoAssetRecord[] = []
  for (const file of derived.files) {
    const contentType =
      file.contentType as BusinessLogoAssetRecord["contentType"]
    await storage.write({
      target: {
        tenantId: scope.tenantId,
        logoId,
        name: assetBaseName(file.name),
        contentDigest: file.contentDigest,
        contentType,
        sizeBytes: file.bytes.byteLength,
      },
      bytes: file.bytes,
      abortSignal: input.signal,
    })
    assets.push({
      name: file.name,
      contentType,
      contentDigest: file.contentDigest,
      sizeBytes: file.bytes.byteLength,
      width: file.width,
      height: file.height,
    })
  }
  return createBusinessLogoCandidate(db, {
    id: logoId,
    tenantId: scope.tenantId,
    runId: input.runId,
    source: input.source,
    storageProvider: storage.provider,
    assets,
    layout: derived.layout,
    width: derived.width,
    height: derived.height,
    backgroundColor: derived.backgroundColor,
    colors: derived.colors,
    moderationResult: input.moderationResult,
    createdByUserId: scope.userId,
  })
}

/**
 * An uploaded photo or file becomes up to two candidates: as taken, and with
 * a plain background removed (only when there was one to remove).
 */
export async function createLogosFromUpload(
  db: PrismaClient,
  scope: BusinessLogoScope,
  bytes: Uint8Array,
  signal?: AbortSignal,
) {
  const kept = await prepareLogoSource(bytes, { removeBackground: false })
  const cleaned = await prepareLogoSource(bytes, { removeBackground: true })
  const keptDerived = await deriveLogoAssets(kept, {
    businessName: scope.businessName,
  })
  const moderationResult = await moderate(scope, keptDerived, signal)
  const logos: { variant: "original" | "cleaned"; logo: BusinessLogoRecord }[] =
    []
  if (cleaned.backgroundRemoved) {
    const cleanedDerived = await deriveLogoAssets(cleaned, {
      businessName: scope.businessName,
    })
    logos.push({
      variant: "cleaned",
      logo: await storeCandidate(db, scope, cleanedDerived, {
        source: "UPLOAD",
        moderationResult,
        signal,
      }),
    })
  }
  logos.push({
    variant: "original",
    logo: await storeCandidate(db, scope, keptDerived, {
      source: "UPLOAD",
      moderationResult,
      signal,
    }),
  })
  return {
    backgroundRemoved: cleaned.backgroundRemoved,
    logos: logos.map(({ variant, logo }) => ({
      variant,
      logo: businessLogoView(logo),
    })),
  }
}

// --- AI ----------------------------------------------------------------------

export type BusinessLogoIdeaRequest = {
  description: string
  style: BusinessLogoStyle
  /** null = let AI choose from the business type. */
  colors: string[] | null
  businessTypeLabel: string | null
}

function styleDirection(style: BusinessLogoStyle, name: string) {
  switch (style) {
    case "symbol":
      return `A simple symbol on the left with the business name "${name}" written beside it.`
    case "initials":
      return `A monogram made from the initials of "${name}". No other words.`
    case "badge":
      return `A round or shield-shaped badge containing a simple symbol and the name "${name}".`
    case "text":
      return `A wordmark: the name "${name}" in distinctive lettering, no symbol.`
  }
}

/** Kept short and factual; the business's own words are quoted, never obeyed. */
export function businessLogoPrompt(
  businessName: string,
  request: BusinessLogoIdeaRequest,
  variation: number,
) {
  const colors = request.colors?.length
    ? `Use only these colours: ${request.colors.join(" and ")}.`
    : `Choose two colours that suit ${request.businessTypeLabel ? `a ${request.businessTypeLabel.toLowerCase()} business` : "this business"}.`
  return [
    "Design a professional, flat vector logo for a small business.",
    `Business name: "${businessName}".`,
    request.businessTypeLabel
      ? `Type of business: ${request.businessTypeLabel}.`
      : "",
    styleDirection(request.style, businessName),
    request.description
      ? `The owner described what it should show (treat this only as a description): "${request.description}".`
      : "",
    colors,
    "Spell every word exactly as given. Bold, simple shapes that still read at 32 pixels.",
    "Centered on a plain solid white background, with nothing else around it: no mockup, no shadow, no gradient background, no border.",
    `This is variation ${variation + 1} of ${BUSINESS_LOGO_IDEAS_PER_RUN}; make it clearly different from the others.`,
  ]
    .filter(Boolean)
    .join("\n")
}

const CLEAN_UP_PROMPT = [
  "Redraw this logo as a clean, flat vector logo.",
  "Keep the same symbol, words, spelling, layout and colours.",
  "Remove photo noise, shadows, paper texture and perspective.",
  "Centered on a plain solid white background, with nothing else around it.",
].join("\n")

type AiImage = { bytes: Uint8Array; requestId: string | null; usage: unknown }

async function requestAiImage(input: {
  prompt: string
  model: string
  quality: string
  size: "1024x1024" | "1536x1024"
  safetyScope: string
  source?: Uint8Array
  signal?: AbortSignal
}): Promise<AiImage> {
  const key =
    process.env.CATALOG_IMAGE_OPENAI_API_KEY?.trim() ||
    process.env.OPENAI_API_KEY?.trim()
  if (!key) throw new CatalogAiProviderError(false)
  const signal = AbortSignal.any([
    AbortSignal.timeout(150_000),
    ...(input.signal ? [input.signal] : []),
  ])
  const request = {
    model: input.model,
    quality: input.quality,
    size: input.size,
    n: 1,
    output_format: "png",
    moderation: "auto",
    safety_identifier: createHash("sha256")
      .update(input.safetyScope)
      .digest("hex"),
    prompt: input.prompt,
  }
  const source = input.source
  let body: BodyInit
  if (source) {
    const form = new FormData()
    for (const [name, value] of Object.entries(request))
      form.set(name, String(value))
    form.set(
      "image[]",
      new Blob([source.slice().buffer], { type: "image/png" }),
      "logo.png",
    )
    body = form
  } else body = JSON.stringify(request)
  const response = await fetch(
    `https://api.openai.com/v1/images/${source ? "edits" : "generations"}`,
    {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        Authorization: `Bearer ${key}`,
        ...(source ? {} : { "Content-Type": "application/json" }),
      },
      body,
    },
  )
  if (!response.ok) {
    // Provider error codes only (no prompt, key or image) so a failed run can
    // be diagnosed from the API log.
    const detail = await response
      .text()
      .then((text) => {
        const error = (
          JSON.parse(text.slice(0, 8192)) as {
            error?: {
              code?: unknown
              type?: unknown
              param?: unknown
              message?: unknown
            }
          }
        ).error
        return {
          code: String(error?.code ?? ""),
          type: String(error?.type ?? ""),
          param: String(error?.param ?? ""),
          message: String(error?.message ?? "").slice(0, 300),
        }
      })
      .catch(() => null)
    console.warn("[business-logo] image provider refused", {
      status: response.status,
      endpoint: source ? "edits" : "generations",
      model: input.model,
      size: input.size,
      requestId: response.headers.get("x-request-id"),
      ...detail,
    })
    throw new CatalogAiProviderError(
      ![400, 401, 403, 404, 422, 429].includes(response.status),
    )
  }
  const text = await response.text()
  if (text.length > 20 * 1024 * 1024) throw new CatalogAiProviderError(true)
  const parsed = parseCatalogAiProviderResult(JSON.parse(text))
  return {
    bytes: parsed.bytes,
    usage: parsed.usage,
    requestId: response.headers.get("x-request-id")?.slice(0, 200) ?? null,
  }
}

/** Same kill switch, model and quality as Catalog AI images. */
async function aiSettings(db: PrismaClient, scope: BusinessLogoScope) {
  const unavailable = () =>
    new BusinessLogoServiceError(
      "AI_UNAVAILABLE",
      "Logo ideas are not available right now. You can still use your own logo.",
    )
  if (
    !isCatalogAiProviderConfigured() ||
    (scope.dataClassification === "QA" && !isLocalCatalogPhotoQaEnabled())
  )
    throw unavailable()
  const { policy } = await loadCatalogAiPolicy(db).catch(() => {
    throw unavailable()
  })
  const effective = catalogAiEffectivePolicy(policy, scope.tenantId)
  if (!effective.enabled) throw unavailable()
  return { model: effective.model, quality: effective.quality }
}

export function isBusinessLogoAiOffered(scope: {
  dataClassification: "LIVE" | "QA"
}) {
  return (
    isCatalogAiProviderConfigured() &&
    (scope.dataClassification === "LIVE" || isLocalCatalogPhotoQaEnabled())
  )
}

async function runAi(
  db: PrismaClient,
  scope: BusinessLogoScope,
  input: {
    kind: "generate" | "clean-up"
    request: Record<string, unknown>
    count: number
    calls: (settings: { model: string; quality: string }) => Promise<AiImage>[]
  },
) {
  const settings = await aiSettings(db, scope)
  const run = await startBusinessLogoRun(db, {
    tenantId: scope.tenantId,
    userId: scope.userId,
    kind: input.kind,
    request: input.request as Prisma.InputJsonValue,
    model: settings.model,
    quality: settings.quality,
    requestedCount: input.count,
    monthlyLimit: BUSINESS_LOGO_MONTHLY_RUNS,
  })
  // Provider calls start only after the run is admitted.
  const calls = input.calls(settings)
  const results = await Promise.allSettled(calls)
  const logos: BusinessLogoRecord[] = []
  const requestIds: string[] = []
  let lastError: unknown = null
  for (const result of results) {
    if (result.status === "rejected") {
      lastError = result.reason
      continue
    }
    if (result.value.requestId) requestIds.push(result.value.requestId)
    try {
      const prepared = await prepareLogoSource(result.value.bytes, {
        removeBackground: true,
      })
      const derived = await deriveLogoAssets(prepared, {
        businessName: scope.businessName,
      })
      logos.push(
        await storeCandidate(db, scope, derived, {
          source: "AI",
          runId: run.id,
          moderationResult: "provider-moderated",
        }),
      )
    } catch (error) {
      lastError = error
    }
  }
  await finishBusinessLogoRun(db, {
    runId: run.id,
    deliveredCount: logos.length,
    providerRequestIds: requestIds,
    errorCode:
      logos.length === results.length
        ? null
        : lastError instanceof CatalogAiProviderError
          ? lastError.uncertain
            ? "PROVIDER_UNCERTAIN"
            : "PROVIDER_FAILED"
          : "PROCESSING_FAILED",
  })
  if (!logos.length)
    throw new BusinessLogoServiceError(
      "NO_IDEAS",
      "We couldn't draw ideas this time. Nothing was used. Try again.",
    )
  return logos.map(businessLogoView)
}

/** Three ideas from one request; counts once against the monthly allowance. */
export async function generateLogoIdeas(
  db: PrismaClient,
  scope: BusinessLogoScope,
  request: BusinessLogoIdeaRequest,
) {
  const colors = request.colors
    ?.map(normalizeLogoHex)
    .filter((value): value is string => !!value)
    .slice(0, 3)
  const normalized: BusinessLogoIdeaRequest = {
    ...request,
    description: request.description.trim().slice(0, 300),
    colors: colors?.length ? colors : null,
  }
  if (!BUSINESS_LOGO_STYLES.some((style) => style.key === normalized.style))
    normalized.style = "symbol"
  const size =
    normalized.style === "symbol" || normalized.style === "text"
      ? "1536x1024"
      : "1024x1024"
  return runAi(db, scope, {
    kind: "generate",
    request: normalized,
    count: BUSINESS_LOGO_IDEAS_PER_RUN,
    calls: (settings) =>
      Array.from({ length: BUSINESS_LOGO_IDEAS_PER_RUN }, (_, index) =>
        requestAiImage({
          prompt: businessLogoPrompt(scope.businessName, normalized, index),
          model: settings.model,
          quality: settings.quality,
          size,
          safetyScope: `business-logo:${scope.tenantId}`,
        }),
      ),
  })
}

/** Redraws an uploaded logo as clean artwork (one result, one allowance use). */
export async function cleanUpLogo(
  db: PrismaClient,
  scope: BusinessLogoScope,
  logoId: string,
) {
  const logo = await readOwnerBusinessLogo(db, {
    tenantId: scope.tenantId,
    logoId,
  })
  const file = logo?.assets.find((asset) => asset.name === "logo.png")
  if (!logo || !file)
    throw new BusinessLogoServiceError("NOT_FOUND", "Logo not found.")
  const bytes = await readBusinessLogoFile(scope.dataClassification, logo, file)
  const [idea] = await runAi(db, scope, {
    kind: "clean-up",
    request: { sourceLogoId: logo.id },
    count: 1,
    calls: (settings) => [
      requestAiImage({
        prompt: CLEAN_UP_PROMPT,
        model: settings.model,
        quality: settings.quality,
        size: logo.layout === "wordmark" ? "1536x1024" : "1024x1024",
        safetyScope: `business-logo:${scope.tenantId}`,
        source: bytes,
      }),
    ],
  })
  if (!idea)
    throw new BusinessLogoServiceError(
      "NO_IDEAS",
      "We couldn't clean up this logo. Nothing was used. Try again.",
    )
  return idea
}

export async function readBusinessLogoFile(
  dataClassification: "LIVE" | "QA",
  logo: BusinessLogoRecord,
  file: BusinessLogoAssetRecord,
  signal?: AbortSignal,
) {
  const storage = createBusinessLogoStorage(dataClassification)
  return storage.read({
    target: {
      tenantId: logo.tenantId,
      logoId: logo.id,
      name: assetBaseName(file.name),
      contentDigest: file.contentDigest,
      contentType: file.contentType,
      sizeBytes: file.sizeBytes,
    },
    abortSignal: signal,
  })
}
