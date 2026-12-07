import { useAuthContext } from "@/hooks/use-auth"
import { getBaseUrl } from "@/lib/base-url"
import { getSession } from "@/lib/session-store"
import { streamFileUpload } from "@/lib/stream-file-upload"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import { useQuery } from "@tanstack/react-query"
import { useCallback, useEffect, useRef } from "react"
import { AppState } from "react-native"
import { create } from "zustand"
import type { CatalogEntry } from "./cart-model"
import {
  adoptServerLines,
  currentShoppingScopeKey,
  readScope,
  saveCatalog,
  saveRecentLoose,
  shoppingScopeKey,
  useShoppingScopeState,
  useShoppingTripStore,
  writeScope,
} from "./trip-store"
import {
  type ShoppingSyncPorts,
  ShoppingUploadError,
  pendingCount,
  runShoppingSync,
} from "./trip-sync"

type TrpcClient = ReturnType<typeof useTRPCClient>

/** Connection state as the last sync saw it (not persisted). */
export const useShoppingSyncStatus = create<{
  status: "idle" | "syncing" | "offline" | "synced"
  lastSyncedAt: number | null
}>(() => ({ status: "idle", lastSyncedAt: null }))

function syncPorts(client: TrpcClient): ShoppingSyncPorts {
  return {
    createMall: async ({ name }) => {
      const { mall } = await client.shopping.malls.create.mutate({ name })
      return { id: mall.id, name: mall.name }
    },
    openTrip: async (input) => {
      const { trip } = await client.shopping.trips.open.mutate(input)
      return {
        id: trip.id,
        status: trip.status,
        currencyCode: trip.currencyCode,
      }
    },
    createPhotoIntent: async (photo) =>
      client.shopping.photos.createIntent.mutate({
        kind: "PRODUCT",
        contentType: photo.mimeType,
        sizeBytes: photo.sizeBytes,
        contentDigest: photo.digest,
        clientPhotoId: photo.localPhotoId,
      }),
    command: async (input) => {
      const { line } = await client.shopping.trips.command.mutate(input)
      return { line }
    },
    uploadPhoto: async ({ photoId, uri, contentType }) => {
      const session = getSession()
      if (!session?.token || !session.profile.businessSlug)
        throw new ShoppingUploadError(401, "Sign in again to upload photos.")
      const { ok, body } = await streamFileUpload({
        url: `${getBaseUrl()}/api/shopping/photos/${encodeURIComponent(photoId)}/upload`,
        uri,
        headers: {
          "x-app-authorization": `Bearer ${session.token}`,
          "x-tenant-slug": session.profile.businessSlug,
          "x-trpc-source": "mobile",
          "Content-Type": contentType,
        },
        timeoutMs: 90_000,
      })
      if (ok) return
      const code =
        body && typeof body === "object" && "code" in body
          ? String(body.code)
          : ""
      const message =
        body && typeof body === "object" && "error" in body
          ? String(body.error)
          : "The photo didn't upload."
      // Storage hiccups retry; a refused photo (removed, wrong bytes) stops.
      throw new ShoppingUploadError(
        code === "STORAGE_UNAVAILABLE" || !code ? 503 : 400,
        message,
      )
    },
  }
}

let running = false
let again = false
let requestSync: (() => Promise<void>) | null = null
let current: Promise<void> | null = null

/** Sync now (e.g. before Finish shopping); resolves when this round ends. */
export async function syncShoppingNow() {
  await requestSync?.()
}

/**
 * Sends this runner's queued Shopping changes whenever something is waiting:
 * right after a change, every 15 s while there is a backlog, and when the app
 * comes back to the foreground. One sync at a time.
 */
export function useShoppingSync() {
  const client = useTRPCClient()
  const { profile } = useAuthContext()
  const scopeKey = shoppingScopeKey(profile)
  const hydrated = useShoppingTripStore((store) => store.hasHydrated)
  const pending = pendingCount(useShoppingScopeState(scopeKey))
  const clientRef = useRef(client)
  clientRef.current = client

  const sync = useCallback(async () => {
    if (!scopeKey || !hydrated) return
    if (running) {
      again = true
      return current ?? undefined
    }
    running = true
    let done: () => void = () => undefined
    current = new Promise<void>((resolve) => {
      done = resolve
    })
    try {
      do {
        again = false
        useShoppingSyncStatus.setState({ status: "syncing" })
        const outcome = await runShoppingSync({
          read: () => readScope(scopeKey),
          write: (update) => writeScope(scopeKey, update),
          ports: syncPorts(clientRef.current),
          live: () => currentShoppingScopeKey() === scopeKey,
          now: Date.now,
        })
        useShoppingSyncStatus.setState(
          outcome === "offline"
            ? { status: "offline" }
            : { status: "synced", lastSyncedAt: Date.now() },
        )
        if (outcome === "offline") break
      } while (again)
    } finally {
      running = false
      current = null
      done()
    }
  }, [scopeKey, hydrated])

  useEffect(() => {
    requestSync = sync
    return () => {
      if (requestSync === sync) requestSync = null
    }
  }, [sync])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new queued change (pending) is the trigger
  useEffect(() => {
    const timer = setTimeout(() => void sync(), 300)
    return () => clearTimeout(timer)
  }, [sync, pending])

  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => void sync(), 15_000)
    return () => clearInterval(timer)
  }, [sync, pending])

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync()
    })
    return () => listener.remove()
  }, [sync])

  return sync
}

function catalogEntry(product: {
  id: string
  barcode: string | null
  name: string | null
  photoId: string | null
  clientProductId: string | null
  latestPrice: {
    priceMinor: number
    observedAt: Date | string
    source: string
  } | null
}): CatalogEntry {
  return {
    productId: product.id,
    clientProductId: product.clientProductId,
    barcode: product.barcode,
    name: product.name,
    photoId: product.photoId,
    localPhotoId: null,
    latestPrice: product.latestPrice
      ? {
          priceMinor: product.latestPrice.priceMinor,
          observedAt: new Date(product.latestPrice.observedAt).toISOString(),
          source: product.latestPrice.source,
        }
      : null,
  }
}

const CATALOG_FRESH_MS = 10 * 60_000

/**
 * Downloads the mall's price book (every known product and its latest price
 * here) and the recent loose items, so scanning works without signal.
 */
export async function refreshMallCatalog(
  client: TrpcClient,
  scopeKey: string,
  serverMallId: string,
  options: { force?: boolean } = {},
) {
  const cached = readScope(scopeKey).catalogs[serverMallId]
  if (
    !options.force &&
    cached &&
    Date.now() - cached.fetchedAt < CATALOG_FRESH_MS
  )
    return
  const entries: CatalogEntry[] = []
  let cursor: string | undefined
  for (let page = 0; page < 20; page += 1) {
    const result = await client.shopping.products.catalog.query({
      mallId: serverMallId,
      limit: 500,
      ...(cursor ? { cursor } : {}),
    })
    entries.push(...result.products.map(catalogEntry))
    if (!result.nextCursor) break
    cursor = result.nextCursor
  }
  if (currentShoppingScopeKey() !== scopeKey) return
  saveCatalog(scopeKey, serverMallId, entries)
  const recent = await client.shopping.products.recent.query({
    mallId: serverMallId,
    withoutBarcodeOnly: true,
    limit: 30,
  })
  if (currentShoppingScopeKey() !== scopeKey) return
  saveRecentLoose(scopeKey, serverMallId, recent.map(catalogEntry))
}

/**
 * `shopping.access` for the signed-in business, remembered so Shopping
 * still opens in a mall without signal.
 */
export function useShoppingAccess() {
  const trpc = useTRPC()
  const { profile } = useAuthContext()
  const scopeKey = shoppingScopeKey(profile)
  const hydrated = useShoppingTripStore((store) => store.hasHydrated)
  const cached = useShoppingScopeState(scopeKey).access
  const query = useQuery(
    trpc.shopping.access.queryOptions(undefined, {
      enabled: Boolean(scopeKey),
      retry: 1,
      staleTime: 60_000,
    }),
  )
  const data = query.data
  useEffect(() => {
    if (!data || !scopeKey) return
    writeScope(scopeKey, (state) => ({
      ...state,
      access: {
        businessName: data.business.name,
        currencyCode: data.business.currencyCode,
        enabled: data.enabled,
        canRecord: data.canRecord,
        canManage: data.canManage,
      },
    }))
  }, [data, scopeKey])
  const access = data
    ? {
        businessName: data.business.name,
        currencyCode: data.business.currencyCode,
        enabled: data.enabled,
        canRecord: data.canRecord,
        canManage: data.canManage,
      }
    : cached
  return {
    scopeKey,
    userId: profile?.id ?? null,
    access,
    /** This phone's saved trips have loaded (until then a trip looks missing). */
    hydrated: hydrated && Boolean(scopeKey),
    ready: hydrated && (Boolean(access) || !query.isPending),
    error: !access && query.isError ? query.error.message : null,
    refetch: query.refetch,
  }
}

/**
 * With nothing waiting for the trip, the server's lines become its cart: a
 * trip resumed from another phone, or changed by the owner.
 */
export function useServerTripLines(
  scopeKey: string | null,
  localTripId: string | null,
) {
  const trpc = useTRPC()
  const scope = useShoppingScopeState(scopeKey)
  const trip = localTripId ? scope.trips[localTripId] : undefined
  const serverTripId = trip?.serverTripId ?? null
  const queued = scope.queue.some(
    (op) => op.kind !== "createMall" && op.localTripId === localTripId,
  )
  const detail = useQuery(
    trpc.shopping.trips.detail.queryOptions(
      { tripId: serverTripId ?? "" },
      { enabled: Boolean(serverTripId) && !queued, retry: false },
    ),
  )
  useEffect(() => {
    if (!detail.data || !scopeKey || !localTripId || queued) return
    const result = adoptServerLines(
      scopeKey,
      localTripId,
      detail.data.lines,
      detail.dataUpdatedAt,
    )
    // Read before the last change synced: read again rather than undo it.
    if (result === "stale") void detail.refetch()
  }, [
    detail.data,
    detail.dataUpdatedAt,
    detail.refetch,
    scopeKey,
    localTripId,
    queued,
  ])
  return detail
}
