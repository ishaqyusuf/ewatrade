import {
  type CatalogStoredPhoto,
  catalogPhotoStoragePath,
} from "@ewatrade/catalog/photo-contracts"
import {
  type CatalogAiFacts,
  catalogAiFactsSchema,
} from "@ewatrade/utils/catalog-ai-images"
import { Prisma } from "../../../generated/prisma/client"
import type { DbClient } from "../types"
import { retainedCatalogAiImages } from "./library"
import { CatalogAiError } from "./policy"

/**
 * Public AI images: every delivered, retained AI output whose lineage starts
 * with an AI generation. Refinements of a merchant's real photo stay private,
 * because they still show that business's own product.
 */
function publicCatalogAiImages(dataClassification: "LIVE" | "QA") {
  return Prisma.sql`
    ${retainedCatalogAiImages()}
      AND t."dataClassification" = ${dataClassification}::"QaDataClassification"
      AND EXISTS (
        SELECT 1 FROM "CatalogAiImageVersion" r
        WHERE r."assetId" = v."rootAssetId" AND r."sourceAssetId" IS NULL
          AND r."tenantId" = v."tenantId"
      )
  `
}

export type CatalogAiSuggestionCandidate = {
  assetId: string
  facts: Pick<CatalogAiFacts, "name" | "description" | "category">
}

const CANDIDATE_LIMIT = 40
const STOP_WORDS = new Set(["and", "for", "the", "with", "of", "per", "pcs"])

/** Lowercase search words from the merchant's own name and category. */
export function catalogAiSuggestionTerms(
  facts: Pick<CatalogAiFacts, "name" | "category">,
) {
  const words = `${facts.name} ${facts.category}`
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
  return [...new Set(words)].slice(0, 8)
}

const likePattern = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`

/**
 * Category-first candidate list for the suggestion tool. Matches the same kind
 * (Product/Service), then the same category or a shared name/category word.
 * One row per distinct image bytes; images already on the item are excluded.
 */
export async function listCatalogAiSuggestionCandidates(
  db: DbClient,
  input: {
    tenantId: string
    dataClassification: "LIVE" | "QA"
    facts: CatalogAiFacts
    excludeAssetIds?: string[]
  },
): Promise<CatalogAiSuggestionCandidate[]> {
  const category = input.facts.category.trim().toLowerCase()
  const terms = catalogAiSuggestionTerms(input.facts)
  if (!category && terms.length === 0) return []
  const excluded = input.excludeAssetIds?.length
    ? await db.catalogPhotoAsset.findMany({
        where: { tenantId: input.tenantId, id: { in: input.excludeAssetIds } },
        select: { contentDigest: true },
      })
    : []
  const excludedDigests = excluded.map((row) => row.contentDigest)
  const text = Prisma.sql`lower(coalesce(j.facts->>'name', '') || ' ' || coalesce(j.facts->>'category', ''))`
  const categoryMatch = category
    ? Prisma.sql`lower(trim(coalesce(j.facts->>'category', ''))) = ${category}`
    : Prisma.sql`FALSE`
  const termMatch = terms.length
    ? Prisma.sql`(${Prisma.join(
        terms.map((term) => Prisma.sql`${text} LIKE ${likePattern(term)}`),
        " OR ",
      )})`
    : Prisma.sql`FALSE`
  const rows = await db.$queryRaw<
    Array<{ assetId: string; facts: unknown; score: number }>
  >`
    SELECT "assetId", facts, score FROM (
      SELECT DISTINCT ON (a."contentDigest")
        a.id AS "assetId", j.facts, j."deliveredAt",
        (CASE WHEN ${categoryMatch} THEN 2 ELSE 0 END
          + CASE WHEN ${termMatch} THEN 1 ELSE 0 END)::int AS score
      ${publicCatalogAiImages(input.dataClassification)}
        AND j.facts->>'kind' = ${input.facts.kind}
        AND (${categoryMatch} OR ${termMatch})
        ${
          excludedDigests.length
            ? Prisma.sql`AND a."contentDigest" NOT IN (${Prisma.join(excludedDigests)})`
            : Prisma.empty
        }
      ORDER BY a."contentDigest", j."deliveredAt" DESC
    ) candidates
    ORDER BY score DESC, "deliveredAt" DESC, "assetId"
    LIMIT ${CANDIDATE_LIMIT}
  `
  return rows.flatMap((row) => {
    const parsed = catalogAiFactsSchema.safeParse(
      typeof row.facts === "object" && row.facts
        ? Object.fromEntries(
            Object.entries(row.facts).filter(([key]) =>
              ["kind", "name", "description", "category"].includes(key),
            ),
          )
        : row.facts,
    )
    if (!parsed.success) return []
    const { name, description, category } = parsed.data
    return [
      {
        assetId: row.assetId,
        facts: { name, description: description.slice(0, 300), category },
      },
    ]
  })
}

/**
 * Stored bytes of one public AI image, for any signed-in merchant of the same
 * data classification. Never exposes the source business or its prompt.
 */
export async function readCatalogAiSuggestionTarget(
  db: DbClient,
  input: { assetId: string; dataClassification: "LIVE" | "QA" },
) {
  const [row] = await db.$queryRaw<
    Array<{
      assetId: string
      tenantId: string
      storeId: string
      storagePath: string
      storageStoreId: string
      storageProvider: CatalogStoredPhoto["storageProvider"]
      contentDigest: string
      sizeBytes: number
      reviewDisplayDigest: string
      reviewPolicyVersion: string | null
    }>
  >`
    SELECT a.id AS "assetId", a."tenantId", a."storeId", a."storagePath",
      a."storageStoreId", a."storageProvider", a."contentDigest", a."sizeBytes",
      a."reviewDisplayDigest", a."reviewPolicyVersion"
    ${publicCatalogAiImages(input.dataClassification)}
      AND a.id = ${input.assetId}
    LIMIT 1
  `
  if (!row)
    throw new CatalogAiError(
      "NOT_FOUND",
      "This suggested image is no longer available.",
    )
  const {
    storageStoreId,
    reviewDisplayDigest,
    reviewPolicyVersion,
    ...stored
  } = row
  const photo: CatalogStoredPhoto = { ...stored, contentType: "image/webp" }
  if (photo.storagePath !== catalogPhotoStoragePath(photo))
    throw new CatalogAiError(
      "NOT_FOUND",
      "This suggested image is no longer available.",
    )
  return {
    photo,
    storageStoreId,
    scope: {
      tenantId: photo.tenantId,
      storeId: photo.storeId,
      dataClassification: input.dataClassification,
    },
    review: reviewPolicyVersion
      ? {
          displayDigest: reviewDisplayDigest,
          policyVersion: reviewPolicyVersion,
        }
      : null,
  }
}
