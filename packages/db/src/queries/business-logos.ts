import { randomBytes } from "node:crypto"
import type { Prisma, PrismaClient } from "../../generated/prisma/client"
import { runInOwnTransaction } from "./own-transaction"
import type { DbClient } from "./types"

export class BusinessLogoError extends Error {
  constructor(
    readonly code: "NOT_FOUND" | "LIMIT" | "BUSY",
    message: string,
  ) {
    super(message)
    this.name = "BusinessLogoError"
  }
}

/** One stored file of a logo; mirrors the `assets` JSON column. */
export type BusinessLogoAssetRecord = {
  name: string
  contentType: "image/png" | "image/x-icon"
  contentDigest: string
  sizeBytes: number
  width: number
  height: number
}

export type BusinessLogoRecord = {
  id: string
  tenantId: string
  source: "UPLOAD" | "AI"
  state: "CANDIDATE" | "ACTIVE" | "RETIRED" | "REMOVED"
  storageProvider: string
  assets: BusinessLogoAssetRecord[]
  layout: "mark" | "wordmark"
  width: number
  height: number
  backgroundColor: string
  colors: string[]
  createdAt: Date
}

const logoSelect = {
  id: true,
  tenantId: true,
  source: true,
  state: true,
  storageProvider: true,
  assets: true,
  layout: true,
  width: true,
  height: true,
  backgroundColor: true,
  colors: true,
  createdAt: true,
} as const

type LogoRow = {
  id: string
  tenantId: string
  source: "UPLOAD" | "AI"
  state: "CANDIDATE" | "ACTIVE" | "RETIRED" | "REMOVED"
  storageProvider: string
  assets: Prisma.JsonValue
  layout: string
  width: number
  height: number
  backgroundColor: string
  colors: string[]
  createdAt: Date
}

function parseAssets(value: Prisma.JsonValue): BusinessLogoAssetRecord[] {
  if (!Array.isArray(value)) return []
  const assets: BusinessLogoAssetRecord[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    const { name, contentType, contentDigest, sizeBytes, width, height } =
      entry as Record<string, unknown>
    if (
      typeof name === "string" &&
      (contentType === "image/png" || contentType === "image/x-icon") &&
      typeof contentDigest === "string" &&
      typeof sizeBytes === "number" &&
      typeof width === "number" &&
      typeof height === "number"
    )
      assets.push({
        name,
        contentType,
        contentDigest,
        sizeBytes,
        width,
        height,
      })
  }
  return assets
}

function toRecord(row: LogoRow): BusinessLogoRecord {
  return {
    ...row,
    layout: row.layout === "wordmark" ? "wordmark" : "mark",
    assets: parseAssets(row.assets),
  }
}

/** Lowercase id that is safe in public asset URLs. */
export function newBusinessLogoId() {
  return `bl${randomBytes(12).toString("hex")}`
}

/** First instant of the current UTC month; the AI allowance resets here. */
export function businessLogoPeriodStart(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

/** A run that is still RUNNING after this is treated as abandoned. */
const RUN_STALE_MS = 5 * 60 * 1000
const CANDIDATE_LIMIT = 12

/** Runs that count against the monthly AI allowance. */
function countedRuns(tenantId: string, now: Date) {
  return {
    tenantId,
    startedAt: { gte: businessLogoPeriodStart(now) },
    OR: [
      { status: "SUCCEEDED" as const },
      { status: "RUNNING" as const },
      { status: "FAILED" as const, deliveredCount: { gt: 0 } },
    ],
  }
}

export async function readBusinessLogoState(
  db: DbClient,
  input: { tenantId: string; now?: Date },
) {
  const now = input.now ?? new Date()
  const tenant = await db.tenant.findUnique({
    where: { id: input.tenantId },
    select: {
      name: true,
      activeLogoId: true,
      stores: {
        select: { metadata: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  })
  if (!tenant) throw new BusinessLogoError("NOT_FOUND", "Business not found.")
  const [active, candidates, runsUsed] = await Promise.all([
    tenant.activeLogoId
      ? db.businessLogo.findFirst({
          where: {
            id: tenant.activeLogoId,
            tenantId: input.tenantId,
            state: "ACTIVE",
          },
          select: logoSelect,
        })
      : null,
    db.businessLogo.findMany({
      where: { tenantId: input.tenantId, state: "CANDIDATE" },
      orderBy: { createdAt: "desc" },
      take: CANDIDATE_LIMIT,
      select: logoSelect,
    }),
    db.businessLogoRun.count({ where: countedRuns(input.tenantId, now) }),
  ])
  return {
    businessName: tenant.name,
    storeMetadata: tenant.stores[0]?.metadata ?? null,
    active: active ? toRecord(active) : null,
    candidates: candidates.map(toRecord),
    runsUsed,
  }
}

/**
 * Admits one AI run against the monthly allowance. Serialised per business so
 * two quick clicks cannot both pass the check.
 */
export async function startBusinessLogoRun(
  db: PrismaClient,
  input: {
    tenantId: string
    userId: string
    kind: "generate" | "clean-up"
    request: Prisma.InputJsonValue
    model: string
    quality: string
    requestedCount: number
    monthlyLimit: number
    now?: Date
  },
) {
  const now = input.now ?? new Date()
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`business-logo-runs:${input.tenantId}`}, 0))`
    const busy = await tx.businessLogoRun.findFirst({
      where: {
        tenantId: input.tenantId,
        status: "RUNNING",
        startedAt: { gte: new Date(now.getTime() - RUN_STALE_MS) },
      },
      select: { id: true },
    })
    if (busy)
      throw new BusinessLogoError(
        "BUSY",
        "Your last ideas are still being drawn. Try again in a moment.",
      )
    const used = await tx.businessLogoRun.count({
      where: countedRuns(input.tenantId, now),
    })
    if (used >= input.monthlyLimit)
      throw new BusinessLogoError(
        "LIMIT",
        "You have used this month's logo ideas. More are available next month.",
      )
    return tx.businessLogoRun.create({
      data: {
        tenantId: input.tenantId,
        createdByUserId: input.userId,
        kind: input.kind,
        request: input.request,
        model: input.model,
        quality: input.quality,
        requestedCount: input.requestedCount,
        startedAt: now,
      },
      select: { id: true },
    })
  })
}

export async function finishBusinessLogoRun(
  db: DbClient,
  input: {
    runId: string
    deliveredCount: number
    usage?: Prisma.InputJsonValue | null
    providerRequestIds: string[]
    errorCode?: string | null
  },
) {
  await db.businessLogoRun.update({
    where: { id: input.runId },
    data: {
      status: input.deliveredCount > 0 ? "SUCCEEDED" : "FAILED",
      deliveredCount: input.deliveredCount,
      ...(input.usage ? { usage: input.usage } : {}),
      providerRequestIds: input.providerRequestIds.slice(0, 10),
      errorCode: input.errorCode ?? null,
      finishedAt: new Date(),
    },
  })
}

export async function createBusinessLogoCandidate(
  db: DbClient,
  input: {
    id: string
    tenantId: string
    runId?: string | null
    source: "UPLOAD" | "AI"
    storageProvider: string
    assets: BusinessLogoAssetRecord[]
    layout: "mark" | "wordmark"
    width: number
    height: number
    backgroundColor: string
    colors: string[]
    moderationResult: string | null
    createdByUserId: string
  },
) {
  const row = await db.businessLogo.create({
    data: {
      id: input.id,
      tenantId: input.tenantId,
      runId: input.runId ?? null,
      source: input.source,
      state: "CANDIDATE",
      storageProvider: input.storageProvider,
      assets: input.assets,
      layout: input.layout,
      width: input.width,
      height: input.height,
      backgroundColor: input.backgroundColor,
      colors: input.colors,
      moderationResult: input.moderationResult,
      createdByUserId: input.createdByUserId,
    },
    select: logoSelect,
  })
  return toRecord(row)
}

/** Makes one logo live; the previous live logo stays reachable as RETIRED. */
export async function activateBusinessLogo(
  db: PrismaClient,
  input: { tenantId: string; logoId: string },
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`business-logo-active:${input.tenantId}`}, 0))`
    const logo = await tx.businessLogo.findFirst({
      where: {
        id: input.logoId,
        tenantId: input.tenantId,
        // REMOVED is allowed so "Undo" right after removing brings it back.
        state: { in: ["CANDIDATE", "ACTIVE", "RETIRED", "REMOVED"] },
      },
      select: { id: true },
    })
    if (!logo) throw new BusinessLogoError("NOT_FOUND", "Logo not found.")
    await tx.businessLogo.updateMany({
      where: {
        tenantId: input.tenantId,
        state: "ACTIVE",
        id: { not: input.logoId },
      },
      data: { state: "RETIRED" },
    })
    const now = new Date()
    const row = await tx.businessLogo.update({
      where: { id: input.logoId },
      data: { state: "ACTIVE", activatedAt: now, removedAt: null },
      select: logoSelect,
    })
    await tx.tenant.update({
      where: { id: input.tenantId },
      data: { activeLogoId: input.logoId },
    })
    return toRecord(row)
  })
}

/** Takes the live logo down everywhere; the website falls back to initials. */
export async function removeActiveBusinessLogo(
  db: PrismaClient,
  input: { tenantId: string },
) {
  return runInOwnTransaction(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`business-logo-active:${input.tenantId}`}, 0))`
    const now = new Date()
    const removed = await tx.businessLogo.updateMany({
      where: { tenantId: input.tenantId, state: { in: ["ACTIVE", "RETIRED"] } },
      data: { state: "REMOVED", removedAt: now },
    })
    await tx.tenant.update({
      where: { id: input.tenantId },
      data: { activeLogoId: null },
    })
    return { removed: removed.count }
  })
}

/** Public read: only logos that are or were live, never candidates. */
export async function readPublicBusinessLogo(
  db: DbClient,
  input: { logoId: string },
) {
  const row = await db.businessLogo.findFirst({
    where: { id: input.logoId, state: { in: ["ACTIVE", "RETIRED"] } },
    select: { ...logoSelect, tenant: { select: { dataClassification: true } } },
  })
  if (!row) return null
  const { tenant, ...logo } = row
  return {
    logo: toRecord(logo),
    dataClassification: tenant.dataClassification,
  }
}

/** Owner read for previews of candidates. */
export async function readOwnerBusinessLogo(
  db: DbClient,
  input: { tenantId: string; logoId: string },
) {
  const row = await db.businessLogo.findFirst({
    where: {
      id: input.logoId,
      tenantId: input.tenantId,
      state: { not: "REMOVED" },
    },
    select: logoSelect,
  })
  return row ? toRecord(row) : null
}
