import {
  type CatalogEntry,
  type LocalLine,
  type LocalLineCommand,
  type LocalProduct,
  type ShoppingLinePriceSource,
  mergeProduct,
  sameProduct,
} from "./cart-model"

/**
 * Offline-first Shopping trip state for one runner in one business, and the
 * replay that sends it to the server (plan Key decision 6). Every change is a
 * queued command with client ids, so sending it twice is safe; photos upload
 * after the lines, in the background, with retry.
 */

export type LocalMall = {
  localMallId: string
  serverMallId: string | null
  name: string
  lastVisitedAt: string | null
}

export type LocalTrip = {
  localTripId: string
  clientTripId: string
  serverTripId: string | null
  localMallId: string
  mallName: string
  currencyCode: string
  startedAt: number
  lines: LocalLine[]
  /** Set when the server refused the trip (finished elsewhere, removed). */
  syncError: string | null
  /** Finished or cancelled on the server: kept until its queue is empty. */
  closed: boolean
  /** When this phone last changed the cart; older server reads are stale. */
  linesChangedAt?: number
}

export type LocalPhoto = {
  localPhotoId: string
  uri: string
  mimeType: string
  sizeBytes: number
  /** SHA-256 hex of the bytes, worked out when the photo was taken. */
  digest: string
  serverPhotoId: string | null
  uploaded: boolean
  attempts: number
  nextAttemptAt: number
  lastError: string | null
}

export type QueuedOp =
  | { opId: string; kind: "createMall"; localMallId: string }
  | { opId: string; kind: "openTrip"; localTripId: string }
  | {
      opId: string
      kind: "line"
      localTripId: string
      command: LocalLineCommand
    }

export type ShoppingScopeState = {
  malls: LocalMall[]
  trips: Record<string, LocalTrip>
  queue: QueuedOp[]
  photos: Record<string, LocalPhoto>
  /** Price book per server mall id, for scanning without signal. */
  catalogs: Record<string, { fetchedAt: number; entries: CatalogEntry[] }>
  /** "Recent items at this mall" without a barcode, per server mall id. */
  recentLoose: Record<string, CatalogEntry[]>
  /** Products made on this phone; found by barcode before they sync. */
  localProducts: CatalogEntry[]
  /** Short messages about changes the server refused. */
  notices: string[]
  /** Last `shopping.access` answer, so Shopping opens without signal. */
  access: ShoppingAccessSnapshot | null
}

export type ShoppingAccessSnapshot = {
  businessName: string
  currencyCode: string
  enabled: boolean
  canRecord: boolean
  canManage: boolean
}

export function emptyScopeState(): ShoppingScopeState {
  return {
    malls: [],
    trips: {},
    queue: [],
    photos: {},
    catalogs: {},
    recentLoose: {},
    localProducts: [],
    notices: [],
    access: null,
  }
}

/**
 * A shelf price typed on this phone goes straight into its price book for
 * that mall, so the next scan shows it without waiting for a catalog read.
 * Without a server mall yet (made offline) it is kept on the product itself.
 */
export function recordShelfPrice(
  state: ShoppingScopeState,
  localTripId: string,
  product: LocalProduct,
  priceMinor: number,
  now: number,
): ShoppingScopeState {
  const trip = state.trips[localTripId]
  if (!trip) return state
  const latestPrice = {
    priceMinor,
    observedAt: new Date(now).toISOString(),
    source: "SHELF" as const,
  }
  const serverMallId =
    state.malls.find((mall) => mall.localMallId === trip.localMallId)
      ?.serverMallId ?? null
  const localProducts = state.localProducts.map((entry) =>
    sameProduct(entry, product) ? { ...entry, latestPrice } : entry,
  )
  if (!serverMallId) return { ...state, localProducts }
  const catalog = state.catalogs[serverMallId]
  const entries = catalog?.entries ?? []
  const known = entries.some((entry) => sameProduct(entry, product))
  return {
    ...state,
    localProducts,
    catalogs: {
      ...state.catalogs,
      [serverMallId]: {
        // Kept stale on purpose: a fresh read still replaces it soon.
        fetchedAt: catalog?.fetchedAt ?? 0,
        entries: known
          ? entries.map((entry) =>
              sameProduct(entry, product) ? { ...entry, latestPrice } : entry,
            )
          : [...entries, { ...product, latestPrice }],
      },
    },
  }
}

/** A trip as the server's trip list returns it. */
export type ServerTripRow = {
  id: string
  status: string
  shopperUserId: string
  currencyCode: string
  startedAt: Date | string
  mall: { id: string; name: string }
}

/**
 * This runner's trips still open on the server but not on this phone (started
 * on another phone, or before a reinstall) become this phone's open trips, so
 * they can be resumed here. Lines arrive when the trip's detail is read.
 */
export function adoptOpenServerTrips(
  state: ShoppingScopeState,
  rows: ReadonlyArray<ServerTripRow>,
  userId: string,
): { state: ShoppingScopeState; adopted: number } {
  const known = new Set(
    Object.values(state.trips).flatMap((trip) =>
      trip.serverTripId ? [trip.serverTripId] : [],
    ),
  )
  const mine = rows.filter(
    (row) =>
      row.status === "OPEN" &&
      row.shopperUserId === userId &&
      !known.has(row.id),
  )
  if (!mine.length) return { state, adopted: 0 }
  const malls = [...state.malls]
  const trips = { ...state.trips }
  for (const row of mine) {
    let mall = malls.find((item) => item.serverMallId === row.mall.id)
    if (!mall) {
      mall = {
        localMallId: `srv-${row.mall.id}`,
        serverMallId: row.mall.id,
        name: row.mall.name,
        lastVisitedAt: null,
      }
      malls.push(mall)
    }
    const localTripId = `srv-trip-${row.id}`
    trips[localTripId] = {
      localTripId,
      // Never sent: the trip exists on the server already.
      clientTripId: localTripId,
      serverTripId: row.id,
      localMallId: mall.localMallId,
      mallName: row.mall.name,
      currencyCode: row.currencyCode,
      startedAt: new Date(row.startedAt).getTime(),
      lines: [],
      syncError: null,
      closed: false,
    }
  }
  return { state: { ...state, malls, trips }, adopted: mine.length }
}

/** The product shape the server returns on a line. */
export type ServerProduct = {
  id: string
  barcode: string | null
  name: string | null
  photoId: string | null
  clientProductId: string | null
}

export type ServerLine = {
  clientLineId: string
  quantity: number
  unitPriceMinor: number | null
  priceSource: ShoppingLinePriceSource
  removedAt: Date | string | null
  product: ServerProduct
}

export type WireLineCommand =
  | (Omit<Extract<LocalLineCommand, { kind: "add" }>, "newProduct"> & {
      newProduct?: {
        clientProductId: string
        barcode?: string | null
        name?: string | null
        photoId?: string | null
      }
    })
  | Exclude<LocalLineCommand, { kind: "add" }>

export type ShoppingSyncPorts = {
  createMall: (input: { name: string }) => Promise<{ id: string; name: string }>
  openTrip: (input: { mallId: string; clientTripId: string }) => Promise<{
    id: string
    status: string
    currencyCode: string
  }>
  createPhotoIntent: (photo: LocalPhoto) => Promise<{ photoId: string }>
  command: (input: {
    tripId: string
    command: WireLineCommand
  }) => Promise<{ line: ServerLine }>
  uploadPhoto: (input: {
    photoId: string
    uri: string
    contentType: string
  }) => Promise<void>
}

export type SyncErrorKind = "network" | "server" | "refused"

/** Thrown by an upload port for an HTTP answer that is not a success. */
export class ShoppingUploadError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/**
 * No answer at all → network (try again when back online). 5xx / 429 → the
 * server is busy (try again later). Anything else the server said no to.
 */
export function classifySyncError(error: unknown): {
  kind: SyncErrorKind
  code: string | null
  message: string
} {
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Something went wrong."
  if (error instanceof ShoppingUploadError)
    return {
      kind:
        error.status >= 500 || error.status === 429 || error.status === 0
          ? "server"
          : "refused",
      code: null,
      message,
    }
  const data =
    error && typeof error === "object" && "data" in error
      ? (error as { data?: unknown }).data
      : undefined
  if (!data || typeof data !== "object")
    return { kind: "network", code: null, message }
  const status =
    "httpStatus" in data && typeof data.httpStatus === "number"
      ? data.httpStatus
      : 0
  const code =
    "shoppingErrorCode" in data && typeof data.shoppingErrorCode === "string"
      ? data.shoppingErrorCode
      : null
  if (!status || status >= 500 || status === 429)
    return { kind: "server", code, message }
  return { kind: "refused", code, message }
}

/** The server no longer takes changes for this trip. */
const TRIP_BLOCKING_CODES = new Set([
  "TRIP_NOT_OPEN",
  "TRIP_CLOSED",
  "SHOPPING_NOT_ENABLED",
  "SHOPPING_FORBIDDEN",
  "MEMBERSHIP_SUSPENDED",
])

const UPLOAD_MAX_ATTEMPTS = 8
export function uploadBackoffMs(attempts: number) {
  return Math.min(5 * 60_000, 10_000 * 2 ** Math.max(0, attempts - 1))
}

function tripOf(op: QueuedOp) {
  return op.kind === "createMall" ? null : op.localTripId
}

/** The first queued change that may go now (a blocked trip's changes wait). */
export function nextOp(state: ShoppingScopeState) {
  return state.queue.find((op) => {
    const tripId = tripOf(op)
    return !tripId || !state.trips[tripId]?.syncError
  })
}

/** Changes still waiting for one trip (or all trips), for the offline banner. */
export function pendingCount(state: ShoppingScopeState, localTripId?: string) {
  const ops = state.queue.filter(
    (op) => !localTripId || tripOf(op) === localTripId,
  ).length
  const photos = Object.values(state.photos).filter(
    (photo) =>
      !photo.uploaded &&
      photo.attempts < UPLOAD_MAX_ATTEMPTS &&
      (!localTripId ||
        state.trips[localTripId]?.lines.some(
          (line) => line.product.localPhotoId === photo.localPhotoId,
        )),
  ).length
  return ops + photos
}

function serverProduct(
  product: ServerProduct,
  local: LocalProduct,
): LocalProduct {
  return mergeProduct(local, {
    productId: product.id,
    clientProductId: product.clientProductId,
    barcode: product.barcode,
    name: product.name,
    photoId: product.photoId,
    localPhotoId: null,
  })
}

/** Folds the server's answer for one command into the local trip. */
export function applyServerLine(
  state: ShoppingScopeState,
  localTripId: string,
  sentClientLineId: string,
  line: ServerLine,
): ShoppingScopeState {
  const trip = state.trips[localTripId]
  if (!trip) return state
  // The server merged a repeat add into the line it already had: follow it.
  const renamed = line.clientLineId !== sentClientLineId
  let lines = trip.lines
  let queue = state.queue
  if (renamed) {
    const target = lines.find((item) => item.clientLineId === line.clientLineId)
    lines = target
      ? lines.filter((item) => item.clientLineId !== sentClientLineId)
      : lines.map((item) =>
          item.clientLineId === sentClientLineId
            ? { ...item, clientLineId: line.clientLineId }
            : item,
        )
    queue = queue.map((op) =>
      op.kind === "line" &&
      op.localTripId === localTripId &&
      op.command.clientLineId === sentClientLineId
        ? { ...op, command: { ...op.command, clientLineId: line.clientLineId } }
        : op,
    )
  }
  // Later queued changes to the same line still apply on top of the server's
  // answer, so only take its numbers once nothing else is waiting for it.
  const settled = !queue.some(
    (op) =>
      op.kind === "line" &&
      op.localTripId === localTripId &&
      op.command.clientLineId === line.clientLineId,
  )
  lines = lines.map((item) => {
    if (item.clientLineId !== line.clientLineId) return item
    const product = serverProduct(line.product, item.product)
    return settled
      ? {
          ...item,
          product,
          quantity: line.quantity,
          unitPriceMinor: line.unitPriceMinor,
          priceSource: line.priceSource,
          removed: Boolean(line.removedAt),
        }
      : { ...item, product }
  })
  const clientProductId = line.product.clientProductId
  // Other lines and the offline product list learn the new product's id too.
  if (clientProductId)
    lines = lines.map((item) =>
      item.product.clientProductId === clientProductId &&
      !item.product.productId
        ? { ...item, product: serverProduct(line.product, item.product) }
        : item,
    )
  const localProducts = clientProductId
    ? state.localProducts.map((entry) =>
        entry.clientProductId === clientProductId
          ? { ...entry, ...serverProduct(line.product, entry) }
          : entry,
      )
    : state.localProducts
  return {
    ...state,
    queue,
    localProducts,
    trips: { ...state.trips, [localTripId]: { ...trip, lines } },
  }
}

function withoutOp(state: ShoppingScopeState, opId: string) {
  return { ...state, queue: state.queue.filter((op) => op.opId !== opId) }
}

function notice(state: ShoppingScopeState, message: string) {
  return { ...state, notices: [...state.notices.slice(-4), message] }
}

export type SyncOutcome = "synced" | "offline" | "retired"

/**
 * Sends queued changes in order, then uploads photos. Stops at the first
 * network or server failure (everything stays queued), and when `live()`
 * turns false (the account or business changed). `write` takes an updater so
 * changes made on screen during a sync are never lost.
 */
export async function runShoppingSync(input: {
  read: () => ShoppingScopeState
  write: (update: (state: ShoppingScopeState) => ShoppingScopeState) => void
  ports: ShoppingSyncPorts
  live: () => boolean
  now: () => number
}): Promise<SyncOutcome> {
  const { read, write, ports, live, now } = input
  for (let guard = 0; guard < 2_000; guard += 1) {
    if (!live()) return "retired"
    const state = read()
    const op = nextOp(state)
    if (!op) break
    try {
      if (op.kind === "createMall") {
        const mall = state.malls.find(
          (item) => item.localMallId === op.localMallId,
        )
        if (!mall || mall.serverMallId) {
          write((current) => withoutOp(current, op.opId))
          continue
        }
        const created = await ports.createMall({ name: mall.name })
        if (!live()) return "retired"
        write((current) =>
          withoutOp(
            {
              ...current,
              malls: current.malls.map((item) =>
                item.localMallId === op.localMallId
                  ? { ...item, serverMallId: created.id, name: created.name }
                  : item,
              ),
            },
            op.opId,
          ),
        )
        continue
      }
      const trip = state.trips[op.localTripId]
      if (!trip) {
        write((current) => withoutOp(current, op.opId))
        continue
      }
      if (op.kind === "openTrip") {
        if (trip.serverTripId) {
          write((current) => withoutOp(current, op.opId))
          continue
        }
        const mall = state.malls.find(
          (item) => item.localMallId === trip.localMallId,
        )
        if (!mall?.serverMallId) {
          // Its mall could not be created: nothing for this trip can go.
          write((current) =>
            blockTrip(current, op.localTripId, "This mall could not be saved."),
          )
          continue
        }
        const opened = await ports.openTrip({
          mallId: mall.serverMallId,
          clientTripId: trip.clientTripId,
        })
        if (!live()) return "retired"
        write((current) => {
          const next = withoutOp(current, op.opId)
          const local = next.trips[op.localTripId]
          if (!local) return next
          return {
            ...next,
            trips: {
              ...next.trips,
              [op.localTripId]: {
                ...local,
                serverTripId: opened.id,
                currencyCode: opened.currencyCode,
                syncError:
                  opened.status === "OPEN"
                    ? null
                    : "This trip is no longer open for changes.",
              },
            },
          }
        })
        continue
      }
      if (!trip.serverTripId) {
        write((current) =>
          blockTrip(current, op.localTripId, "This trip could not be saved."),
        )
        continue
      }
      const wire = await wireCommand(op.command, state, write, ports, live)
      if (!live()) return "retired"
      const result = await ports.command({
        tripId: trip.serverTripId,
        command: wire,
      })
      if (!live()) return "retired"
      write((current) =>
        applyServerLine(
          withoutOp(current, op.opId),
          op.localTripId,
          op.command.clientLineId,
          result.line,
        ),
      )
    } catch (error) {
      const failure = classifySyncError(error)
      if (failure.kind !== "refused") return "offline"
      write((current) => {
        if (op.kind === "createMall")
          return notice(withoutOp(current, op.opId), failure.message)
        if (
          op.kind === "openTrip" ||
          TRIP_BLOCKING_CODES.has(failure.code ?? "")
        )
          return blockTrip(current, op.localTripId, failure.message)
        // One refused change is dropped; the rest of the trip still goes.
        return notice(withoutOp(current, op.opId), failure.message)
      })
    }
  }
  return uploadPhotos({ read, write, ports, live, now })
}

function blockTrip(
  state: ShoppingScopeState,
  localTripId: string,
  message: string,
): ShoppingScopeState {
  const trip = state.trips[localTripId]
  if (!trip) return state
  return {
    ...state,
    trips: { ...state.trips, [localTripId]: { ...trip, syncError: message } },
  }
}

/** A new product's photo needs a server id first; its bytes follow later. */
async function wireCommand(
  command: LocalLineCommand,
  state: ShoppingScopeState,
  write: (update: (state: ShoppingScopeState) => ShoppingScopeState) => void,
  ports: ShoppingSyncPorts,
  live: () => boolean,
): Promise<WireLineCommand> {
  if (command.kind !== "add" || !command.newProduct) return command
  const { localPhotoId, ...product } = command.newProduct
  const photo = localPhotoId ? state.photos[localPhotoId] : undefined
  let photoId = photo?.serverPhotoId ?? null
  if (photo && !photoId) {
    try {
      photoId = (await ports.createPhotoIntent(photo)).photoId
      if (live())
        write((current) => {
          const saved = current.photos[photo.localPhotoId]
          return saved
            ? {
                ...current,
                photos: {
                  ...current.photos,
                  [photo.localPhotoId]: { ...saved, serverPhotoId: photoId },
                },
              }
            : current
        })
    } catch (error) {
      // No signal: try the whole command again later. A refused photo (wrong
      // type, too big) must not hold the item back: it goes without one.
      if (classifySyncError(error).kind !== "refused") throw error
      photoId = null
      write((current) => {
        const saved = current.photos[photo.localPhotoId]
        return saved
          ? {
              ...current,
              photos: {
                ...current.photos,
                [photo.localPhotoId]: {
                  ...saved,
                  attempts: UPLOAD_MAX_ATTEMPTS,
                  lastError:
                    error instanceof Error ? error.message : "Photo refused.",
                },
              },
            }
          : current
      })
    }
  }
  const { newProduct: _omit, ...rest } = command
  return { ...rest, newProduct: { ...product, photoId } }
}

async function uploadPhotos(input: {
  read: () => ShoppingScopeState
  write: (update: (state: ShoppingScopeState) => ShoppingScopeState) => void
  ports: ShoppingSyncPorts
  live: () => boolean
  now: () => number
}): Promise<SyncOutcome> {
  const { read, write, ports, live, now } = input
  const due = Object.values(read().photos).filter(
    (photo) =>
      photo.serverPhotoId &&
      !photo.uploaded &&
      photo.attempts < UPLOAD_MAX_ATTEMPTS &&
      photo.nextAttemptAt <= now(),
  )
  for (const photo of due) {
    if (!live()) return "retired"
    const update = (patch: Partial<LocalPhoto>) =>
      write((current) => {
        const saved = current.photos[photo.localPhotoId]
        return saved
          ? {
              ...current,
              photos: {
                ...current.photos,
                [photo.localPhotoId]: { ...saved, ...patch },
              },
            }
          : current
      })
    try {
      await ports.uploadPhoto({
        photoId: photo.serverPhotoId as string,
        uri: photo.uri,
        contentType: photo.mimeType,
      })
      update({ uploaded: true, lastError: null })
    } catch (error) {
      const failure = classifySyncError(error)
      const attempts = photo.attempts + 1
      update({
        attempts,
        nextAttemptAt: now() + uploadBackoffMs(attempts),
        lastError: failure.message,
      })
      if (failure.kind === "network") return "offline"
    }
  }
  return "synced"
}
