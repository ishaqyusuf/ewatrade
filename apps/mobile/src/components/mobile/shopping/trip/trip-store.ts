import { getSession } from "@/lib/session-store"
import { zustandStorage } from "@/store/mmkv"
import * as Crypto from "expo-crypto"
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import {
  type CatalogEntry,
  type LocalLine,
  type LocalLineCommand,
  type LocalProduct,
  applyLocalCommand,
} from "./cart-model"
import {
  type LocalMall,
  type LocalPhoto,
  type LocalTrip,
  type ServerLine,
  type ServerTripRow,
  type ShoppingScopeState,
  adoptOpenServerTrips,
  emptyScopeState,
  recordShelfPrice,
} from "./trip-sync"

/**
 * Shopping trips on this phone, kept per runner and business (its own offline
 * scope, apart from the sales queue). Ownership is captured when a change is
 * made and never inferred later: another account or business on this phone
 * sees and sends nothing of it.
 */
type ShoppingTripStore = {
  scopes: Record<string, ShoppingScopeState>
  hasHydrated: boolean
  update: (
    scopeKey: string,
    updater: (state: ShoppingScopeState) => ShoppingScopeState,
  ) => void
}

export const useShoppingTripStore = create<ShoppingTripStore>()(
  persist(
    (set) => ({
      scopes: {},
      hasHydrated: false,
      update: (scopeKey, updater) =>
        set((store) => ({
          scopes: {
            ...store.scopes,
            [scopeKey]: updater(store.scopes[scopeKey] ?? emptyScopeState()),
          },
        })),
    }),
    {
      name: "shopping-trips-v1",
      storage: createJSONStorage(() => zustandStorage),
      partialize: (store) => ({ scopes: store.scopes }),
      onRehydrateStorage: () => () => {
        useShoppingTripStore.setState({ hasHydrated: true })
      },
    },
  ),
)

/** Runner + business, from the signed-in session. */
export function shoppingScopeKey(
  profile: { id?: string; businessId?: string } | null | undefined,
) {
  return profile?.id && profile.businessId
    ? `${profile.id}:${profile.businessId}`
    : null
}

export function currentShoppingScopeKey() {
  return shoppingScopeKey(getSession()?.profile)
}

const EMPTY = emptyScopeState()

export function useShoppingScopeState(scopeKey: string | null) {
  return useShoppingTripStore((store) =>
    scopeKey ? (store.scopes[scopeKey] ?? EMPTY) : EMPTY,
  )
}

export function readScope(scopeKey: string) {
  return useShoppingTripStore.getState().scopes[scopeKey] ?? emptyScopeState()
}

export function writeScope(
  scopeKey: string,
  updater: (state: ShoppingScopeState) => ShoppingScopeState,
) {
  useShoppingTripStore.getState().update(scopeKey, updater)
}

/** Client ids the server accepts: `[A-Za-z0-9_-]{8,64}`. */
export function newClientId() {
  return Crypto.randomUUID()
}

/** The open trip on this phone, newest first. */
export function openLocalTrips(state: ShoppingScopeState) {
  return Object.values(state.trips)
    .filter((trip) => !trip.closed)
    .sort((a, b) => b.startedAt - a.startedAt)
}

/** Remembers malls from the server for picking offline; keeps local ones. */
export function rememberMalls(
  scopeKey: string,
  malls: Array<{
    id: string
    name: string
    lastVisitedAt: Date | string | null
  }>,
) {
  writeScope(scopeKey, (state) => {
    const next: LocalMall[] = [...state.malls]
    for (const mall of malls) {
      const at = next.findIndex((item) => item.serverMallId === mall.id)
      const lastVisitedAt = mall.lastVisitedAt
        ? new Date(mall.lastVisitedAt).toISOString()
        : null
      if (at >= 0) {
        const known = next[at]
        next[at] = {
          ...known,
          name: mall.name,
          // A visit made here offline is newer than the server's.
          lastVisitedAt:
            (known.lastVisitedAt ?? "") > (lastVisitedAt ?? "")
              ? known.lastVisitedAt
              : lastVisitedAt,
        }
      } else
        next.push({
          localMallId: `srv-${mall.id}`,
          serverMallId: mall.id,
          name: mall.name,
          lastVisitedAt,
        })
    }
    return { ...state, malls: next }
  })
}

/** A mall typed by name, saved on this phone first. */
export function addLocalMall(scopeKey: string, name: string) {
  const display = name.trim().replace(/\s+/g, " ")
  const existing = readScope(scopeKey).malls.find(
    (mall) => mall.name.toLowerCase() === display.toLowerCase(),
  )
  if (existing) return existing
  const mall: LocalMall = {
    localMallId: `mall-${newClientId()}`,
    serverMallId: null,
    name: display,
    lastVisitedAt: null,
  }
  writeScope(scopeKey, (state) => ({
    ...state,
    malls: [mall, ...state.malls],
    queue: [
      ...state.queue,
      {
        opId: newClientId(),
        kind: "createMall",
        localMallId: mall.localMallId,
      },
    ],
  }))
  return mall
}

/**
 * Starts a trip at the mall, or resumes this phone's open trip there. The
 * server resumes its own open trip at that mall too, so both agree.
 */
export function startLocalTrip(
  scopeKey: string,
  mall: LocalMall,
  currencyCode: string,
) {
  const state = readScope(scopeKey)
  const resumed = openLocalTrips(state).find(
    (trip) => trip.localMallId === mall.localMallId && !trip.syncError,
  )
  if (resumed) return resumed
  const trip: LocalTrip = {
    localTripId: `trip-${newClientId()}`,
    clientTripId: newClientId(),
    serverTripId: null,
    localMallId: mall.localMallId,
    mallName: mall.name,
    currencyCode,
    startedAt: Date.now(),
    lines: [],
    syncError: null,
    closed: false,
  }
  writeScope(scopeKey, (current) => ({
    ...current,
    malls: current.malls.map((item) =>
      item.localMallId === mall.localMallId
        ? { ...item, lastVisitedAt: new Date().toISOString() }
        : item,
    ),
    trips: { ...current.trips, [trip.localTripId]: trip },
    queue: [
      ...current.queue,
      { opId: newClientId(), kind: "openTrip", localTripId: trip.localTripId },
    ],
  }))
  return trip
}

/** Applies a cart change on the phone now and queues it for the server. */
export function queueLineCommand(
  scopeKey: string,
  localTripId: string,
  command: LocalLineCommand,
  context: { product?: LocalProduct; knownPriceMinor?: number | null } = {},
) {
  writeScope(scopeKey, (state) => {
    const trip = state.trips[localTripId]
    if (!trip) return state
    const now = Date.now()
    const shelfPriceMinor =
      command.kind === "add" || command.kind === "setPrice"
        ? command.shelfPriceMinor
        : null
    const pricedProduct =
      command.kind === "add"
        ? context.product
        : command.kind === "setPrice"
          ? trip.lines.find(
              (line) => line.clientLineId === command.clientLineId,
            )?.product
          : undefined
    const priced =
      typeof shelfPriceMinor === "number" && pricedProduct
        ? recordShelfPrice(
            state,
            localTripId,
            pricedProduct,
            shelfPriceMinor,
            now,
          )
        : state
    return {
      ...priced,
      trips: {
        ...state.trips,
        [localTripId]: {
          ...trip,
          lines: applyLocalCommand(trip.lines, command, {
            ...context,
            now,
          }),
          linesChangedAt: now,
        },
      },
      queue: [
        ...state.queue,
        { opId: newClientId(), kind: "line", localTripId, command },
      ],
    }
  })
}

/** Keeps a captured photo for upload once there is signal. */
export function savePhoto(
  scopeKey: string,
  photo: Omit<
    LocalPhoto,
    "serverPhotoId" | "uploaded" | "attempts" | "nextAttemptAt" | "lastError"
  >,
) {
  writeScope(scopeKey, (state) => ({
    ...state,
    photos: {
      ...state.photos,
      [photo.localPhotoId]: {
        ...photo,
        serverPhotoId: null,
        uploaded: false,
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
      },
    },
  }))
}

/** A photo taken for an item that was then not added. */
export function forgetPhoto(scopeKey: string, localPhotoId: string) {
  const photo = readScope(scopeKey).photos[localPhotoId]
  writeScope(scopeKey, (state) => {
    const { [localPhotoId]: _gone, ...photos } = state.photos
    return { ...state, photos }
  })
  return photo?.uri ?? null
}

/** A product made on this phone, so scanning it again (offline) finds it. */
export function rememberLocalProduct(scopeKey: string, entry: CatalogEntry) {
  writeScope(scopeKey, (state) => ({
    ...state,
    localProducts: [
      ...state.localProducts.filter(
        (item) => item.clientProductId !== entry.clientProductId,
      ),
      entry,
    ],
  }))
}

export function saveCatalog(
  scopeKey: string,
  serverMallId: string,
  entries: CatalogEntry[],
) {
  writeScope(scopeKey, (state) => ({
    ...state,
    catalogs: {
      ...state.catalogs,
      [serverMallId]: { fetchedAt: Date.now(), entries },
    },
  }))
}

export function saveRecentLoose(
  scopeKey: string,
  serverMallId: string,
  entries: CatalogEntry[],
) {
  writeScope(scopeKey, (state) => ({
    ...state,
    recentLoose: { ...state.recentLoose, [serverMallId]: entries },
  }))
}

export function dismissNotices(scopeKey: string) {
  writeScope(scopeKey, (state) => ({ ...state, notices: [] }))
}

/**
 * Matches this phone's trips to the server's list: a trip the server lists as
 * finished or cancelled is closed here (once nothing is waiting to sync), and
 * one listed as open again (an owner reopened it) can be resumed. A trip the
 * list doesn't show (older page, read before it synced) is left as it is.
 * Returns how many trips this closed.
 */
export function reconcileTripStatuses(
  scopeKey: string,
  rows: ReadonlyArray<{ id: string; status: string }>,
) {
  let closed = 0
  const statusById = new Map(rows.map((row) => [row.id, row.status]))
  writeScope(scopeKey, (state) => {
    let changed = false
    const trips = { ...state.trips }
    for (const trip of Object.values(state.trips)) {
      const status = trip.serverTripId
        ? statusById.get(trip.serverTripId)
        : undefined
      if (!status) continue
      const finished = status !== "OPEN"
      if (finished === trip.closed) continue
      if (
        finished &&
        state.queue.some(
          (op) =>
            op.kind !== "createMall" && op.localTripId === trip.localTripId,
        )
      )
        continue
      trips[trip.localTripId] = { ...trip, closed: finished }
      changed = true
      if (finished) closed += 1
    }
    return changed ? { ...state, trips } : state
  })
  return closed
}

/** This runner's trips open on the server (another phone) open here too. */
export function resumeServerTrips(
  scopeKey: string,
  userId: string,
  rows: ReadonlyArray<ServerTripRow>,
) {
  let adopted = 0
  writeScope(scopeKey, (state) => {
    const result = adoptOpenServerTrips(state, rows, userId)
    adopted = result.adopted
    return result.state
  })
  return adopted
}

/**
 * The server's lines become the cart once nothing for the trip is waiting
 * (a trip resumed from another phone, or changed by the owner). Photos taken
 * here stay attached.
 */
export function adoptServerLines(
  scopeKey: string,
  localTripId: string,
  lines: Array<
    Omit<ServerLine, "removedAt"> & {
      removedAt: Date | string | null
      createdAt: Date | string
    }
  >,
  /** When the server lines were read: a read from before this phone's last
   * change would undo it, so it is refused and the caller reads again. */
  fetchedAt: number,
) {
  let stale = false
  writeScope(scopeKey, (state) => {
    const trip = state.trips[localTripId]
    if (
      !trip ||
      state.queue.some(
        (op) => op.kind !== "createMall" && op.localTripId === localTripId,
      )
    )
      return state
    if (trip.linesChangedAt && fetchedAt <= trip.linesChangedAt) {
      stale = true
      return state
    }
    const known = new Map(trip.lines.map((line) => [line.clientLineId, line]))
    const next: LocalLine[] = lines.map((line) => {
      const local = known.get(line.clientLineId)
      return {
        clientLineId: line.clientLineId,
        product: {
          productId: line.product.id,
          clientProductId: line.product.clientProductId,
          barcode: line.product.barcode,
          name: line.product.name,
          photoId: line.product.photoId,
          localPhotoId: local?.product.localPhotoId ?? null,
        },
        quantity: line.quantity,
        unitPriceMinor: line.unitPriceMinor,
        priceSource: line.priceSource,
        removed: Boolean(line.removedAt),
        addedAt: local?.addedAt ?? new Date(line.createdAt).getTime(),
      }
    })
    const same =
      next.length === trip.lines.length &&
      next.every((line, index) => {
        const old = trip.lines[index]
        return (
          old &&
          old.clientLineId === line.clientLineId &&
          old.quantity === line.quantity &&
          old.unitPriceMinor === line.unitPriceMinor &&
          old.removed === line.removed &&
          old.product.photoId === line.product.photoId &&
          old.product.name === line.product.name
        )
      })
    if (same) return state
    return {
      ...state,
      trips: { ...state.trips, [localTripId]: { ...trip, lines: next } },
    }
  })
  return stale ? "stale" : "adopted"
}

/** A trip the server refused: drop it from this phone. */
export function discardLocalTrip(scopeKey: string, localTripId: string) {
  writeScope(scopeKey, (state) => {
    const { [localTripId]: _gone, ...trips } = state.trips
    return {
      ...state,
      trips,
      queue: state.queue.filter(
        (op) => op.kind === "createMall" || op.localTripId !== localTripId,
      ),
    }
  })
}
