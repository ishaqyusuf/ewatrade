import type { DbClient } from "../types"
import { ShoppingError } from "./errors"

export function normalizeShoppingMallName(name: string) {
  const display = name.trim().replace(/\s+/g, " ")
  if (display.length < 1 || display.length > 120)
    throw new ShoppingError(
      "INVALID_INPUT",
      "Enter a mall name of up to 120 characters.",
    )
  return { name: display, nameKey: display.toLowerCase() }
}

const mallSelect = {
  id: true,
  name: true,
  locationText: true,
  latitude: true,
  longitude: true,
  lastVisitedAt: true,
  createdAt: true,
} as const

export type ShoppingMallRecord = {
  id: string
  name: string
  locationText: string | null
  latitude: number | null
  longitude: number | null
  lastVisitedAt: Date | null
  createdAt: Date
}

/** Recently visited first, then newest; optional name search. */
export async function listShoppingMalls(
  db: DbClient,
  input: { tenantId: string; query?: string; limit?: number },
): Promise<ShoppingMallRecord[]> {
  const query = input.query?.trim()
  return db.shoppingMall.findMany({
    where: {
      tenantId: input.tenantId,
      ...(query ? { name: { contains: query, mode: "insensitive" } } : {}),
    },
    orderBy: [
      { lastVisitedAt: { sort: "desc", nulls: "last" } },
      { createdAt: "desc" },
    ],
    take: Math.min(Math.max(input.limit ?? 50, 1), 200),
    select: mallSelect,
  })
}

/** Same name (any case/spacing) returns the existing mall instead of a second one. */
export async function createShoppingMall(
  db: DbClient,
  input: {
    tenantId: string
    name: string
    locationText?: string | null
    latitude?: number | null
    longitude?: number | null
    actorUserId: string
  },
): Promise<{ mall: ShoppingMallRecord; created: boolean }> {
  const { name, nameKey } = normalizeShoppingMallName(input.name)
  const created = await db.shoppingMall.createManyAndReturn({
    data: [
      {
        tenantId: input.tenantId,
        name,
        nameKey,
        locationText: input.locationText?.trim() || null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        createdByUserId: input.actorUserId,
      },
    ],
    skipDuplicates: true,
    select: mallSelect,
  })
  if (created[0]) return { mall: created[0], created: true }
  const existing = await db.shoppingMall.findUnique({
    where: { tenantId_nameKey: { tenantId: input.tenantId, nameKey } },
    select: mallSelect,
  })
  if (!existing) throw new ShoppingError("NOT_FOUND", "Mall not found.")
  return { mall: existing, created: false }
}

export async function requireShoppingMall(
  db: DbClient,
  input: { tenantId: string; mallId: string },
) {
  const mall = await db.shoppingMall.findFirst({
    where: { id: input.mallId, tenantId: input.tenantId },
    select: mallSelect,
  })
  if (!mall) throw new ShoppingError("NOT_FOUND", "Mall not found.")
  return mall
}
