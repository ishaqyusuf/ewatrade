import { createHmac } from "node:crypto"
import { z } from "zod"

export const STOREFRONT_LIVE_WINDOW_MS = 5 * 60 * 1000
export const STOREFRONT_LIVE_TTL_SECONDS = 300
export const STOREFRONT_LIVE_MAX_LINES = 20
export const STOREFRONT_LIVE_PAGE_SIZE = 20

export type StorefrontLiveStage = "browsing" | "in_cart" | "checking_out"
export type StorefrontCartMutationSource =
  | "add"
  | "edit"
  | "remove"
  | "restored"
  | "stage"

export type StorefrontLiveLineInput = {
  offeringId: string
  catalogItemId: string
  itemName: string
  optionName: string | null
  unitLabel: string | null
  quantity: string
  unitPriceMinor: number | null
  currencyCode: string
  sensitive?: boolean
}

export type StorefrontLiveStoredLine = {
  offeringId: string
  catalogItemId: string
  itemName: string
  optionName: string | null
  unitLabel: string
  quantity: string
  unitPriceMinor: number | null
  lineTotalMinor: number | null
  currencyCode: string
  firstAddedAt: string | null
  lastAddedAt: string | null
  firstSeenAt: string
}

type StoredCart = {
  cartGenerationId: string
  visitorKey: string
  siteId: string
  revision: number
  stage: "in_cart" | "checking_out"
  lines: StorefrontLiveStoredLine[]
  hasSuppressedLines: boolean
  lastActiveAt: number
  lastChangedAt: number
}

export type StorefrontLiveCartSummary = {
  cartHandle: string
  stage: "in_cart" | "checking_out"
  lineCount: number
  distinctProductCount: number
  totalUnitsByUnit: Array<{ unitLabel: string; quantity: string }>
  estimatedSubtotalMinor: number | null
  currencyCode: string
  hasSuppressedLines: boolean
  previewItemName: string
  extraLineCount: number
  lastActiveAt: string
  lastChangedAt: string
  lastAddedAt: string | null
}

export type StorefrontLiveCartDetail = {
  cartHandle: string
  stage: "in_cart" | "checking_out"
  currencyCode: string
  estimatedSubtotalMinor: number | null
  hasSuppressedLines: boolean
  lastActiveAt: string
  lastChangedAt: string
  lines: StorefrontLiveStoredLine[]
}

export type StorefrontLiveProductSummary = {
  catalogItemId: string
  name: string
  cartCount: number
  unitsByUnit: Array<{ unitLabel: string; quantity: string }>
}

export type StorefrontLiveSummaryDto = {
  status: "available" | "empty"
  asOf: string
  windowSeconds: number
  liveVisitors: number
  browsingCount: number
  inCartCount: number
  checkingOutCount: number
  activeCartsCount: number
  distinctProductsInCarts: number
  unitsByUnit: Array<{ unitLabel: string; quantity: string }>
  estimatedTotalsByCurrency: Array<{
    currencyCode: string
    estimatedSubtotalMinor: number
    hasPartialTotals: boolean
  }>
  productsInCarts: StorefrontLiveProductSummary[]
  carts: {
    items: StorefrontLiveCartSummary[]
    totalCount: number
    nextCursor: string | null
  }
}

const MAX_ACTIVE_CARTS = 250
type Change = {
  key: string
  tomb: string
  expected: string | null
  value: string | null
  index: string
}
export interface StorefrontLiveBackingStore {
  get(key: string): Promise<string | null>
  change(change: Change): Promise<boolean>
  touch(index: string, visitor: string): Promise<void>
  count(index: string): Promise<number>
  carts(index: string): Promise<string[]>
}

// Same compare-and-set contract as Redis. No await between check and write.
export class InMemoryLiveBackingStore implements StorefrontLiveBackingStore {
  readonly #values = new Map<string, { value: string; expires: number }>()
  readonly #indices = new Map<string, Map<string, number>>()
  constructor(private now: () => number = Date.now) {}
  #read(key: string) {
    const v = this.#values.get(key)
    if (v && v.expires > this.now()) return v.value
    this.#values.delete(key)
    return null
  }
  async get(key: string) {
    return this.#read(key)
  }
  #index(key: string) {
    const entries = this.#indices.get(key) ?? new Map<string, number>()
    for (const [id, expires] of entries)
      if (expires <= this.now()) {
        entries.delete(id)
        this.#values.delete(id)
      }
    this.#indices.set(key, entries)
    return entries
  }
  async touch(index: string, visitor: string) {
    this.#index(index).set(visitor, this.now() + STOREFRONT_LIVE_WINDOW_MS)
  }
  async count(index: string) {
    return this.#index(index).size
  }
  async carts(index: string) {
    const entries = this.#index(index)
    if (entries.size > MAX_ACTIVE_CARTS)
      throw Error("Live cart capacity reached")
    return Array.from(entries.keys()).flatMap((k) => this.#read(k) ?? [])
  }
  async change(c: Change) {
    const expires = this.now() + STOREFRONT_LIVE_WINDOW_MS
    const entries = this.#index(c.index)
    if (c.value === null) {
      this.#values.set(c.tomb, { value: "closed", expires })
      this.#values.delete(c.key)
      entries.delete(c.key)
      return true
    }
    if (this.#read(c.tomb) || this.#read(c.key) !== c.expected) return false
    this.#values.set(c.key, { value: c.value, expires })
    entries.set(c.key, expires)
    return true
  }
}

function toMicros(value: string): bigint | null {
  const trimmed = value.trim()
  if (!/^\d{1,15}(?:\.\d{1,6})?$/.test(trimmed)) return null
  const [whole = "0", fraction = ""] = trimmed.split(".")
  const micros =
    BigInt(whole) * BigInt(1_000_000) + BigInt(fraction.padEnd(6, "0"))
  return micros > BigInt(0) ? micros : null
}

function addDecimals(a: string, b: string): string {
  const ma = toMicros(a) ?? BigInt(0)
  const mb = toMicros(b) ?? BigInt(0)
  const sum = ma + mb
  const whole = sum / BigInt(1_000_000)
  const fraction = (sum % BigInt(1_000_000))
    .toString()
    .padStart(6, "0")
    .replace(/0+$/, "")
  return fraction ? `${whole}.${fraction}` : whole.toString()
}

function computeLineTotalMinor(
  unitPriceMinor: number | null,
  quantity: string,
): number | null {
  if (unitPriceMinor === null || !Number.isInteger(unitPriceMinor)) return null
  const micros = toMicros(quantity)
  if (micros === null) return null
  const total = BigInt(unitPriceMinor) * micros
  if (total % BigInt(1_000_000) !== BigInt(0)) return null
  const minor = total / BigInt(1_000_000)
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : null
}

function normalizeUnitLabel(unit: string | null | undefined): string {
  const trimmed = unit?.trim()
  return trimmed && trimmed.length > 0 ? trimmed : "unit"
}

export const storefrontLivePayloadSchema = z
  .object({
    kind: z.enum(["heartbeat", "cart", "close"]),
    visitorId: z.string().min(6).max(128),
    cartGenerationId: z.string().min(6).max(128).optional(),
    revision: z.number().int().nonnegative().max(1_000_000).optional(),
    stage: z.enum(["browsing", "in_cart", "checking_out"]).optional(),
    source: z.enum(["add", "edit", "remove", "restored", "stage"]).optional(),
    reason: z.enum(["submitted", "cleared", "emptied"]).optional(),
    lines: z
      .array(
        z
          .object({
            offeringId: z.string().min(1).max(64),
            quantity: z
              .string()
              .regex(/^\d{1,6}(?:\.\d{1,6})?$/)
              .refine((v) => Number(v) > 0),
          })
          .strict(),
      )
      .max(STOREFRONT_LIVE_MAX_LINES)
      .optional(),
  })
  .strict()

export class StorefrontLiveStore {
  readonly #store: StorefrontLiveBackingStore
  readonly #now: () => number
  readonly #handleSecret: string

  constructor(options: {
    store: StorefrontLiveBackingStore
    now?: () => number
    handleSecret?: string
  }) {
    this.#store = options.store
    this.#now = options.now ?? (() => Date.now())
    this.#handleSecret =
      options.handleSecret ??
      process.env.LOGLY_STOREFRONT_IDENTITY_SECRET ??
      "ewatrade-local-live-handle-secret"
  }

  #visitorIndexKey(tenantId: string) {
    return `sf:live:v2:{${tenantId}}:visitors`
  }
  #cartIndexKey(tenantId: string) {
    return `sf:live:v2:{${tenantId}}:carts`
  }
  #cartKey(tenantId: string, cartGenerationId: string) {
    return `sf:live:v2:{${tenantId}}:${this.#cartHandle(tenantId, cartGenerationId)}`
  }
  #tombstoneKey(tenantId: string, cartGenerationId: string) {
    return `sf:live:v2:{${tenantId}}:closed:${cartGenerationId}`
  }
  #cartHandle(tenantId: string, cartGenerationId: string) {
    const digest = createHmac("sha256", this.#handleSecret)
      .update(
        JSON.stringify(["storefront-live-cart", tenantId, cartGenerationId]),
      )
      .digest("hex")
      .slice(0, 16)
    return `cart_${digest}`
  }

  /** Heartbeat updates presence freshness without overwriting cart lines or lastChangedAt. */
  async recordHeartbeat(input: {
    tenantId: string
    siteId: string
    visitorKey: string
    stage?: StorefrontLiveStage
    cartGenerationId?: string
  }): Promise<{ accepted: true }> {
    const now = this.#now()
    await this.#store.touch(
      this.#visitorIndexKey(input.tenantId),
      input.visitorKey,
    )
    if (input.cartGenerationId) {
      const key = this.#cartKey(input.tenantId, input.cartGenerationId)
      const raw = await this.#store.get(key)
      if (raw) {
        const cart = JSON.parse(raw) as StoredCart
        if (
          cart.visitorKey === input.visitorKey &&
          cart.siteId === input.siteId
        ) {
          // Only a revisioned snapshot may change stage. A racing edit or close wins.
          await this.#store.change({
            key,
            expected: raw,
            value: JSON.stringify({ ...cart, lastActiveAt: now }),
            index: this.#cartIndexKey(input.tenantId),
            tomb: this.#tombstoneKey(input.tenantId, input.cartGenerationId),
          })
        }
      }
    }
    return { accepted: true }
  }

  /** Records a validated cart snapshot, enforcing revision order, tombstones, and line timestamps. */
  async recordCartSnapshot(
    input: {
      tenantId: string
      siteId: string
      visitorKey: string
      cartGenerationId: string
      revision: number
      stage: "in_cart" | "checking_out"
      source: StorefrontCartMutationSource
      lines: StorefrontLiveLineInput[]
    },
    attempt = 0,
  ): Promise<{ accepted: boolean; reason?: string }> {
    if (input.lines.length > STOREFRONT_LIVE_MAX_LINES) {
      return { accepted: false, reason: "line_limit_exceeded" }
    }
    const tomb = await this.#store.get(
      this.#tombstoneKey(input.tenantId, input.cartGenerationId),
    )
    if (tomb) {
      return { accepted: false, reason: "generation_closed" }
    }

    const now = this.#now()
    const nowIso = new Date(now).toISOString()
    const existingRaw = await this.#store.get(
      this.#cartKey(input.tenantId, input.cartGenerationId),
    )
    const existing = existingRaw
      ? (JSON.parse(existingRaw) as StoredCart)
      : null

    if (
      existing &&
      (existing.visitorKey !== input.visitorKey ||
        existing.siteId !== input.siteId)
    )
      return { accepted: false, reason: "scope_mismatch" }
    if (existing && input.revision <= existing.revision) {
      return { accepted: false, reason: "stale_revision" }
    }

    if (
      new Set(input.lines.map((l) => l.offeringId)).size !== input.lines.length
    )
      return { accepted: false, reason: "duplicate_offering" }
    const existingLinesByOffering = new Map(
      (existing?.lines ?? []).map((line) => [line.offeringId, line]),
    )

    let hasSuppressedLines = false
    const storedLines: StorefrontLiveStoredLine[] = []

    for (const rawLine of input.lines) {
      if (rawLine.sensitive) {
        hasSuppressedLines = true
        continue
      }
      if (!toMicros(rawLine.quantity)) continue
      const prev = existingLinesByOffering.get(rawLine.offeringId)
      let firstAddedAt: string | null = prev?.firstAddedAt ?? null
      let lastAddedAt: string | null = prev?.lastAddedAt ?? null
      const firstSeenAt = prev?.firstSeenAt ?? nowIso

      if (input.source === "add") {
        if (!prev) {
          firstAddedAt = nowIso
          lastAddedAt = nowIso
        } else if (prev.quantity !== rawLine.quantity) {
          // Merging into existing offering preserves firstAddedAt, updates lastAddedAt.
          firstAddedAt = prev.firstAddedAt ?? nowIso
          lastAddedAt = nowIso
        }
      } else if (input.source === "edit") {
        // Explicit quantity edits leave firstAddedAt and lastAddedAt unchanged.
        firstAddedAt = prev?.firstAddedAt ?? null
        lastAddedAt = prev?.lastAddedAt ?? null
      } else if (input.source === "restored" && !prev) {
        // Restored bag lines have unknown original add time -> display "First seen".
        firstAddedAt = null
        lastAddedAt = null
      }

      storedLines.push({
        offeringId: rawLine.offeringId,
        catalogItemId: rawLine.catalogItemId,
        itemName: rawLine.itemName.slice(0, 120),
        optionName: rawLine.optionName
          ? rawLine.optionName.slice(0, 120)
          : null,
        unitLabel: normalizeUnitLabel(rawLine.unitLabel),
        quantity: rawLine.quantity,
        unitPriceMinor: rawLine.unitPriceMinor,
        lineTotalMinor: computeLineTotalMinor(
          rawLine.unitPriceMinor,
          rawLine.quantity,
        ),
        currencyCode: rawLine.currencyCode,
        firstAddedAt,
        lastAddedAt,
        firstSeenAt,
      })
    }

    if (!storedLines.length)
      return { accepted: false, reason: "no_eligible_lines" }

    const cart: StoredCart = {
      cartGenerationId: input.cartGenerationId,
      visitorKey: input.visitorKey,
      siteId: input.siteId,
      revision: input.revision,
      stage: input.stage,
      lines: storedLines,
      hasSuppressedLines,
      lastActiveAt: now,
      lastChangedAt:
        input.source === "stage" && existing ? existing.lastChangedAt : now,
    }

    const saved = await this.#store.change({
      key: this.#cartKey(input.tenantId, input.cartGenerationId),
      index: this.#cartIndexKey(input.tenantId),
      tomb: this.#tombstoneKey(input.tenantId, input.cartGenerationId),
      expected: existingRaw,
      value: JSON.stringify(cart),
    })
    if (!saved)
      return attempt < 2
        ? this.recordCartSnapshot(input, attempt + 1)
        : { accepted: false, reason: "conflict" }
    await this.recordHeartbeat({
      tenantId: input.tenantId,
      siteId: input.siteId,
      visitorKey: input.visitorKey,
      stage: input.stage,
    })
    return { accepted: true }
  }

  /** Closes a cart generation with a short-lived tombstone so delayed writes cannot reopen it. */
  async closeCart(input: {
    tenantId: string
    siteId: string
    visitorKey: string
    cartGenerationId: string
    reason: "submitted" | "cleared" | "emptied"
  }): Promise<{ accepted: true }> {
    await this.#store.change({
      key: this.#cartKey(input.tenantId, input.cartGenerationId),
      index: this.#cartIndexKey(input.tenantId),
      tomb: this.#tombstoneKey(input.tenantId, input.cartGenerationId),
      value: null,
      expected: null,
    })
    await this.recordHeartbeat({
      tenantId: input.tenantId,
      siteId: input.siteId,
      visitorKey: input.visitorKey,
      stage: "browsing",
    })
    return { accepted: true }
  }

  async #loadActiveCarts(
    tenantId: string,
    cutoff: number,
  ): Promise<StoredCart[]> {
    const active = (await this.#store.carts(this.#cartIndexKey(tenantId)))
      .map((raw) => JSON.parse(raw) as StoredCart)
      .filter((c) => c.lastActiveAt > cutoff && c.lines.length)
    return active.sort(
      (a, b) =>
        b.lastActiveAt - a.lastActiveAt ||
        b.lastChangedAt - a.lastChangedAt ||
        a.cartGenerationId.localeCompare(b.cartGenerationId),
    )
  }

  async getLiveSummary(
    tenantId: string,
    options?: {
      stage?: "all" | "in_cart" | "checking_out"
      catalogItemId?: string
      cursor?: string | null
      limit?: number
    },
  ): Promise<StorefrontLiveSummaryDto> {
    const now = this.#now()
    const cutoff = now - STOREFRONT_LIVE_WINDOW_MS

    const [visitorCount, activeCarts] = await Promise.all([
      this.#store.count(this.#visitorIndexKey(tenantId)),
      this.#loadActiveCarts(tenantId, cutoff),
    ])
    let checkingOutCount = 0
    let inCartCount = 0
    for (const cart of activeCarts) {
      if (cart.stage === "checking_out") checkingOutCount += 1
      else inCartCount += 1
    }
    const liveVisitors = Math.max(
      visitorCount,
      new Set(activeCarts.map((c) => c.visitorKey)).size,
    )
    const browsingCount = Math.max(
      0,
      liveVisitors - inCartCount - checkingOutCount,
    )

    const distinctProducts = new Set<string>()
    const globalUnits = new Map<string, string>()
    const totalsByCurrency = new Map<
      string,
      { subtotal: number; partial: boolean }
    >()
    const productStats = new Map<
      string,
      {
        catalogItemId: string
        name: string
        cartIds: Set<string>
        unitsByUnit: Map<string, string>
      }
    >()

    const toCartSummary = (cart: StoredCart): StorefrontLiveCartSummary => {
      const unitMap = new Map<string, string>()
      const prodIds = new Set<string>()
      let subtotal = 0
      let complete = !cart.hasSuppressedLines
      let latestAdd: string | null = null
      const currencyCode = cart.lines[0]?.currencyCode ?? "NGN"

      for (const line of cart.lines) {
        prodIds.add(line.catalogItemId)
        unitMap.set(
          line.unitLabel,
          addDecimals(unitMap.get(line.unitLabel) ?? "0", line.quantity),
        )
        if (line.lineTotalMinor === null || line.currencyCode !== currencyCode)
          complete = false
        else subtotal += line.lineTotalMinor
        if (line.lastAddedAt && (!latestAdd || line.lastAddedAt > latestAdd)) {
          latestAdd = line.lastAddedAt
        }
      }

      return {
        cartHandle: this.#cartHandle(tenantId, cart.cartGenerationId),
        stage: cart.stage,
        lineCount: cart.lines.length,
        distinctProductCount: prodIds.size,
        totalUnitsByUnit: [...unitMap.entries()].map(
          ([unitLabel, quantity]) => ({
            unitLabel,
            quantity,
          }),
        ),
        estimatedSubtotalMinor: complete ? subtotal : null,
        currencyCode,
        hasSuppressedLines: cart.hasSuppressedLines,
        previewItemName: cart.lines[0]?.itemName ?? "Cart item",
        extraLineCount: Math.max(0, cart.lines.length - 1),
        lastActiveAt: new Date(cart.lastActiveAt).toISOString(),
        lastChangedAt: new Date(cart.lastChangedAt).toISOString(),
        lastAddedAt: latestAdd,
      }
    }

    for (const cart of activeCarts) {
      let cartSubtotal = 0
      let cartComplete = !cart.hasSuppressedLines
      const currencyCode = cart.lines[0]?.currencyCode ?? "NGN"
      for (const line of cart.lines) {
        distinctProducts.add(line.catalogItemId)
        globalUnits.set(
          line.unitLabel,
          addDecimals(globalUnits.get(line.unitLabel) ?? "0", line.quantity),
        )
        if (line.lineTotalMinor === null || line.currencyCode !== currencyCode)
          cartComplete = false
        else cartSubtotal += line.lineTotalMinor

        const p = productStats.get(line.catalogItemId) ?? {
          catalogItemId: line.catalogItemId,
          name: line.itemName,
          cartIds: new Set<string>(),
          unitsByUnit: new Map<string, string>(),
        }
        p.cartIds.add(cart.cartGenerationId)
        p.unitsByUnit.set(
          line.unitLabel,
          addDecimals(p.unitsByUnit.get(line.unitLabel) ?? "0", line.quantity),
        )
        productStats.set(line.catalogItemId, p)
      }
      const cur = totalsByCurrency.get(currencyCode) ?? {
        subtotal: 0,
        partial: false,
      }
      cur.subtotal += cartSubtotal
      if (!cartComplete) cur.partial = true
      totalsByCurrency.set(currencyCode, cur)
    }

    const filteredCarts = activeCarts
      .filter((cart) => {
        if (
          options?.stage &&
          options.stage !== "all" &&
          cart.stage !== options.stage
        ) {
          return false
        }
        if (
          options?.catalogItemId &&
          !cart.lines.some((l) => l.catalogItemId === options.catalogItemId)
        ) {
          return false
        }
        return true
      })
      .map(toCartSummary)

    const limit = Math.min(
      Math.max(1, options?.limit ?? STOREFRONT_LIVE_PAGE_SIZE),
      STOREFRONT_LIVE_PAGE_SIZE,
    )
    let startIndex = 0
    if (options?.cursor) {
      const idx = filteredCarts.findIndex(
        (c) => c.cartHandle === options.cursor,
      )
      if (idx >= 0) startIndex = idx + 1
    }
    const page = filteredCarts.slice(startIndex, startIndex + limit)
    const nextCursor =
      startIndex + limit < filteredCarts.length
        ? (page[page.length - 1]?.cartHandle ?? null)
        : null

    return {
      status:
        liveVisitors > 0 || activeCarts.length > 0 ? "available" : "empty",
      asOf: new Date(now).toISOString(),
      windowSeconds: STOREFRONT_LIVE_TTL_SECONDS,
      liveVisitors,
      browsingCount,
      inCartCount,
      checkingOutCount,
      activeCartsCount: activeCarts.length,
      distinctProductsInCarts: distinctProducts.size,
      unitsByUnit: [...globalUnits.entries()].map(([unitLabel, quantity]) => ({
        unitLabel,
        quantity,
      })),
      estimatedTotalsByCurrency: [...totalsByCurrency.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([currencyCode, entry]) => ({
          currencyCode,
          estimatedSubtotalMinor: entry.subtotal,
          hasPartialTotals: entry.partial,
        })),
      productsInCarts: [...productStats.values()]
        .map((entry) => ({
          catalogItemId: entry.catalogItemId,
          name: entry.name,
          cartCount: entry.cartIds.size,
          unitsByUnit: [...entry.unitsByUnit.entries()].map(
            ([unitLabel, quantity]) => ({ unitLabel, quantity }),
          ),
        }))
        .sort(
          (a, b) => b.cartCount - a.cartCount || a.name.localeCompare(b.name),
        )
        .slice(0, STOREFRONT_LIVE_PAGE_SIZE),
      carts: {
        items: page,
        totalCount: filteredCarts.length,
        nextCursor,
      },
    }
  }

  async getLiveCartDetail(
    tenantId: string,
    cartHandle: string,
  ): Promise<StorefrontLiveCartDetail | null> {
    const cutoff = this.#now() - STOREFRONT_LIVE_WINDOW_MS
    if (!/^cart_[a-f0-9]{16}$/.test(cartHandle)) return null
    const raw = await this.#store.get(`sf:live:v2:{${tenantId}}:${cartHandle}`)
    const match = raw ? (JSON.parse(raw) as StoredCart) : null
    if (match && match.lastActiveAt <= cutoff) return null
    if (!match) return null
    let subtotal = 0
    let complete = !match.hasSuppressedLines
    for (const line of match.lines) {
      if (
        line.lineTotalMinor === null ||
        line.currencyCode !== match.lines[0]?.currencyCode
      )
        complete = false
      else subtotal += line.lineTotalMinor
    }
    return {
      cartHandle,
      stage: match.stage,
      currencyCode: match.lines[0]?.currencyCode ?? "NGN",
      estimatedSubtotalMinor: complete ? subtotal : null,
      hasSuppressedLines: match.hasSuppressedLines,
      lastActiveAt: new Date(match.lastActiveAt).toISOString(),
      lastChangedAt: new Date(match.lastChangedAt).toISOString(),
      lines: match.lines.slice(0, STOREFRONT_LIVE_MAX_LINES),
    }
  }
}

let singletonLiveStore: StorefrontLiveStore | null = null

/**
 * Shared live store instance. Uses in-memory expiry in non-production when
 * `STOREFRONT_REDIS_URL` is absent; returns `null` in production if `STOREFRONT_REDIS_URL` is absent
 * (fail closed, never using an in-process map in production).
 */
export function getSharedStorefrontLiveStore(options?: {
  backingStore?: StorefrontLiveBackingStore
}): StorefrontLiveStore | null {
  if (options?.backingStore) {
    return new StorefrontLiveStore({ store: options.backingStore })
  }
  if (
    process.env.NODE_ENV === "production" &&
    (process.env.LOGLY_STOREFRONT_IDENTITY_SECRET?.trim().length ?? 0) < 32
  )
    return null
  if (singletonLiveStore) return singletonLiveStore
  const redisUrl = process.env.STOREFRONT_REDIS_URL?.trim()
  if (
    redisUrl &&
    (process.env.NODE_ENV !== "production" || redisUrl.startsWith("rediss://"))
  ) {
    // Lazy Redis client using the existing `redis` dependency when configured.
    const backing = createLazyRedisBackingStore(redisUrl)
    singletonLiveStore = new StorefrontLiveStore({ store: backing })
    return singletonLiveStore
  }
  if (process.env.NODE_ENV === "production") {
    return null
  }
  singletonLiveStore = new StorefrontLiveStore({
    store: new InMemoryLiveBackingStore(),
  })
  return singletonLiveStore
}

function createLazyRedisBackingStore(
  redisUrl: string,
): StorefrontLiveBackingStore {
  async function connect() {
    const { createClient } = await import("redis")
    const client = createClient({
      url: redisUrl,
      disableOfflineQueue: true,
      socket: { connectTimeout: 1500, reconnectStrategy: false },
    })
    client.on("error", () => {
      if (!client.isOpen) pending = null
    })
    await client.connect()
    return client
  }
  let pending: ReturnType<typeof connect> | null = null
  async function run(script: string, keys: string[], args: string[]) {
    pending ??= connect().catch((error) => {
      pending = null
      throw error
    })
    const client = await pending
    return client
      .withCommandOptions({ abortSignal: AbortSignal.timeout(1500) })
      .eval(script, { keys, arguments: args })
  }
  const ttl = String(STOREFRONT_LIVE_TTL_SECONDS)
  const trim = `local now=tonumber(redis.call("TIME")[1])
 redis.call("ZREMRANGEBYSCORE",KEYS[1],"-inf",now-tonumber(ARGV[1]))
 `
  return {
    async get(key) {
      const raw = await run('return redis.call("GET",KEYS[1])', [key], [])
      return typeof raw === "string" ? raw : null
    },
    async touch(key, id) {
      await run(
        `${trim}redis.call("ZADD",KEYS[1],now,ARGV[2]);return redis.call("EXPIRE",KEYS[1],ARGV[1])`,
        [key],
        [ttl, id],
      )
    },
    async count(key) {
      return Number(
        await run(`${trim}return redis.call("ZCARD",KEYS[1])`, [key], [ttl]),
      )
    },
    async carts(key) {
      const rows = await run(
        `${trim}
 if redis.call("ZCARD",KEYS[1])>tonumber(ARGV[2]) then return redis.error_reply("Live cart capacity reached") end
 local ids=redis.call("ZRANGE",KEYS[1],0,-1)
 if #ids==0 then return {} end
 return redis.call("MGET",unpack(ids))`,
        [key],
        [ttl, String(MAX_ACTIVE_CARTS)],
      )
      if (!Array.isArray(rows)) throw Error("Invalid live cart response")
      return rows.filter((v): v is string => typeof v === "string")
    },
    async change(c) {
      return (
        (await run(
          `${trim}
 if ARGV[3]=="" then
 redis.call("SETEX",KEYS[3],ARGV[1],"closed")
 redis.call("DEL",KEYS[2])
 redis.call("ZREM",KEYS[1],KEYS[2])
 return 1 end
 if redis.call("EXISTS",KEYS[3])==1 or (redis.call("GET",KEYS[2]) or "")~=ARGV[2] then return 0 end
 redis.call("SETEX",KEYS[2],ARGV[1],ARGV[3])
 redis.call("ZADD",KEYS[1],now,KEYS[2])
 redis.call("EXPIRE",KEYS[1],ARGV[1])
 return 1`,
          [c.index, c.key, c.tomb],
          [ttl, c.expected ?? "", c.value ?? ""],
        )) === 1
      )
    },
  }
}

// Never infer privacy approval from the presence of a project credential.
// An explicit sole wildcard selects all eligible published businesses.
export function liveTenantApproved(
  tenantId: string,
  env: Record<string, string | undefined> = process.env,
) {
  return (
    env.LOGLY_STOREFRONT_LIVE_ENABLED === "true" &&
    Boolean(tenantId) &&
    (env.STOREFRONT_LIVE_APPROVED_TENANTS?.trim() === "*" ||
      (env.STOREFRONT_LIVE_APPROVED_TENANTS ?? "")
        .split(",")
        .some((id) => id.trim() === tenantId))
  )
}
