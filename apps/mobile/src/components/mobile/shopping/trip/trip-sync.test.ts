import { describe, expect, test } from "bun:test"
import { summarizeCart } from "./cart-model"
import {
  type ServerLine,
  type ShoppingScopeState,
  type ShoppingSyncPorts,
  type WireLineCommand,
  adoptOpenServerTrips,
  classifySyncError,
  emptyScopeState,
  pendingCount,
  recordShelfPrice,
  runShoppingSync,
} from "./trip-sync"

/** A trip built entirely offline: new mall, a known item, a new item with a photo, changes. */
function offlineTrip(): ShoppingScopeState {
  const state = emptyScopeState()
  state.malls = [
    {
      localMallId: "mall-local1",
      serverMallId: null,
      name: "Market Square, Ago",
      lastVisitedAt: null,
    },
  ]
  state.photos = {
    "photo-local1": {
      localPhotoId: "photo-local1",
      uri: "file:///photo.jpg",
      mimeType: "image/jpeg",
      sizeBytes: 1234,
      digest: "a".repeat(64),
      serverPhotoId: null,
      uploaded: false,
      attempts: 0,
      nextAttemptAt: 0,
      lastError: null,
    },
  }
  const fresh = {
    productId: null,
    clientProductId: "prod-local1",
    barcode: "6152000047815",
    name: null,
    photoId: null,
    localPhotoId: "photo-local1",
  }
  state.trips = {
    "trip-local1": {
      localTripId: "trip-local1",
      clientTripId: "trip-client1",
      serverTripId: null,
      localMallId: "mall-local1",
      mallName: "Market Square, Ago",
      currencyCode: "NGN",
      startedAt: 0,
      syncError: null,
      closed: false,
      lines: [
        {
          clientLineId: "line-known1",
          product: {
            productId: "p-milk",
            clientProductId: null,
            barcode: "6154000034572",
            name: "Peak Milk",
            photoId: null,
            localPhotoId: null,
          },
          quantity: 3,
          unitPriceMinor: 685_000,
          priceSource: "KNOWN",
          removed: false,
          addedAt: 1,
        },
        {
          clientLineId: "line-fresh1",
          product: fresh,
          quantity: 1,
          unitPriceMinor: null,
          priceSource: "MISSING",
          removed: false,
          addedAt: 2,
        },
      ],
    },
  }
  state.localProducts = [{ ...fresh, latestPrice: null }]
  state.queue = [
    { opId: "op-1", kind: "createMall", localMallId: "mall-local1" },
    { opId: "op-2", kind: "openTrip", localTripId: "trip-local1" },
    {
      opId: "op-3",
      kind: "line",
      localTripId: "trip-local1",
      command: {
        kind: "add",
        commandId: "cmd-add-known",
        clientLineId: "line-known1",
        quantity: 1,
        productId: "p-milk",
      },
    },
    {
      opId: "op-4",
      kind: "line",
      localTripId: "trip-local1",
      command: {
        kind: "increment",
        commandId: "cmd-inc-known",
        clientLineId: "line-known1",
        by: 2,
      },
    },
    {
      opId: "op-5",
      kind: "line",
      localTripId: "trip-local1",
      command: {
        kind: "add",
        commandId: "cmd-add-fresh",
        clientLineId: "line-fresh1",
        quantity: 1,
        newProduct: {
          clientProductId: "prod-local1",
          barcode: "6152000047815",
          localPhotoId: "photo-local1",
        },
      },
    },
  ]
  return state
}

/** An in-memory server that applies commands exactly once per command id. */
function fakeServer() {
  let online = false
  const calls: string[] = []
  const commandIds = new Map<string, ServerLine>()
  const lines = new Map<string, ServerLine>()
  const uploads: string[] = []
  const offlineError = () => new TypeError("Network request failed")
  const ports: ShoppingSyncPorts = {
    createMall: async ({ name }) => {
      if (!online) throw offlineError()
      calls.push("createMall")
      return { id: "mall-1", name }
    },
    openTrip: async ({ clientTripId }) => {
      if (!online) throw offlineError()
      calls.push(`openTrip:${clientTripId}`)
      return { id: "trip-1", status: "OPEN", currencyCode: "NGN" }
    },
    createPhotoIntent: async (photo) => {
      if (!online) throw offlineError()
      calls.push(`intent:${photo.localPhotoId}`)
      return { photoId: "photo-1" }
    },
    command: async ({
      command,
    }: { tripId: string; command: WireLineCommand }) => {
      if (!online) throw offlineError()
      calls.push(`command:${command.kind}`)
      const replay = commandIds.get(command.commandId)
      if (replay) return { line: replay }
      const current = lines.get(command.clientLineId)
      let next: ServerLine
      if (command.kind === "add") {
        next = current
          ? { ...current, quantity: current.quantity + command.quantity }
          : {
              clientLineId: command.clientLineId,
              quantity: command.quantity,
              unitPriceMinor: command.productId ? 685_000 : null,
              priceSource: command.productId ? "KNOWN" : "MISSING",
              removedAt: null,
              product: command.productId
                ? {
                    id: command.productId,
                    barcode: "6154000034572",
                    name: "Peak Milk",
                    photoId: null,
                    clientProductId: null,
                  }
                : {
                    id: "p-new",
                    barcode: command.newProduct?.barcode ?? null,
                    name: null,
                    photoId: command.newProduct?.photoId ?? null,
                    clientProductId:
                      command.newProduct?.clientProductId ?? null,
                  },
            }
      } else if (command.kind === "increment" && current) {
        next = { ...current, quantity: current.quantity + command.by }
      } else throw new Error("unexpected")
      lines.set(command.clientLineId, next)
      commandIds.set(command.commandId, next)
      return { line: next }
    },
    uploadPhoto: async ({ photoId }) => {
      if (!online) throw offlineError()
      uploads.push(photoId)
    },
  }
  return {
    ports,
    calls,
    lines,
    uploads,
    setOnline: (value: boolean) => {
      online = value
    },
  }
}

function harness(initial: ShoppingScopeState) {
  let state = initial
  return {
    read: () => state,
    write: (update: (current: ShoppingScopeState) => ShoppingScopeState) => {
      state = update(state)
    },
    get state() {
      return state
    },
  }
}

describe("offline replay", () => {
  test("nothing leaves the phone while offline, and nothing is lost", async () => {
    const server = fakeServer()
    const local = harness(offlineTrip())
    const outcome = await runShoppingSync({
      ...local,
      ports: server.ports,
      live: () => true,
      now: () => 0,
    })
    expect(outcome).toBe("offline")
    expect(local.state.queue).toHaveLength(5)
    // open trip + 3 line changes + 1 photo
    expect(pendingCount(local.state, "trip-local1")).toBe(5)
    expect(
      summarizeCart(local.state.trips["trip-local1"].lines).itemCount,
    ).toBe(4)
  })

  test("back online: mall, trip, lines and photo arrive once, in order", async () => {
    const server = fakeServer()
    const local = harness(offlineTrip())
    server.setOnline(true)
    const outcome = await runShoppingSync({
      ...local,
      ports: server.ports,
      live: () => true,
      now: () => 0,
    })
    expect(outcome).toBe("synced")
    expect(server.calls).toEqual([
      "createMall",
      "openTrip:trip-client1",
      "command:add",
      "command:increment",
      "intent:photo-local1",
      "command:add",
    ])
    expect(server.uploads).toEqual(["photo-1"])
    const state = local.state
    expect(state.queue).toHaveLength(0)
    expect(pendingCount(state)).toBe(0)
    expect(state.malls[0].serverMallId).toBe("mall-1")
    const trip = state.trips["trip-local1"]
    expect(trip.serverTripId).toBe("trip-1")
    // Server and phone agree on the cart.
    expect(server.lines.get("line-known1")?.quantity).toBe(3)
    expect(trip.lines[0].quantity).toBe(3)
    expect(trip.lines[1].product).toMatchObject({
      productId: "p-new",
      photoId: "photo-1",
      localPhotoId: "photo-local1",
    })
    expect(state.localProducts[0].productId).toBe("p-new")
  })

  test("a connection lost half way resumes without sending anything twice", async () => {
    const server = fakeServer()
    const local = harness(offlineTrip())
    server.setOnline(true)
    let sent = 0
    const flaky: ShoppingSyncPorts = {
      ...server.ports,
      command: async (input) => {
        sent += 1
        const result = await server.ports.command(input)
        // The answer to the second command never reaches the phone.
        if (sent === 2) throw new TypeError("Network request failed")
        return result
      },
    }
    expect(
      await runShoppingSync({
        ...local,
        ports: flaky,
        live: () => true,
        now: () => 0,
      }),
    ).toBe("offline")
    expect(local.state.queue.map((op) => op.opId)).toEqual(["op-4", "op-5"])
    expect(
      await runShoppingSync({
        ...local,
        ports: server.ports,
        live: () => true,
        now: () => 0,
      }),
    ).toBe("synced")
    // op-4 was replayed with the same command id: applied once on the server.
    expect(server.lines.get("line-known1")?.quantity).toBe(3)
    expect(local.state.trips["trip-local1"].lines[0].quantity).toBe(3)
  })

  test("a refused trip stops only that trip; a refused change is dropped with a notice", async () => {
    const server = fakeServer()
    server.setOnline(true)
    const refused = (code: string) =>
      Object.assign(new Error("This trip is no longer open for changes."), {
        data: { httpStatus: 409, shoppingErrorCode: code },
      })
    const local = harness(offlineTrip())
    const ports: ShoppingSyncPorts = {
      ...server.ports,
      command: async () => {
        throw refused("TRIP_NOT_OPEN")
      },
    }
    expect(
      await runShoppingSync({
        ...local,
        ports,
        live: () => true,
        now: () => 0,
      }),
    ).toBe("synced")
    expect(local.state.trips["trip-local1"].syncError).toBe(
      "This trip is no longer open for changes.",
    )
    expect(local.state.queue).toHaveLength(3)

    const other = harness(offlineTrip())
    const once: ShoppingSyncPorts = {
      ...server.ports,
      command: async (input) => {
        if (input.command.kind === "increment") {
          throw Object.assign(new Error("Cart line not found."), {
            data: { httpStatus: 404, shoppingErrorCode: "NOT_FOUND" },
          })
        }
        return server.ports.command(input)
      },
    }
    expect(
      await runShoppingSync({
        ...other,
        ports: once,
        live: () => true,
        now: () => 0,
      }),
    ).toBe("synced")
    expect(other.state.notices).toEqual(["Cart line not found."])
    expect(other.state.queue).toHaveLength(0)
  })

  test("a failed photo upload retries later with backoff and never blocks the lines", async () => {
    const server = fakeServer()
    server.setOnline(true)
    const local = harness(offlineTrip())
    const ports: ShoppingSyncPorts = {
      ...server.ports,
      uploadPhoto: async () => {
        throw new TypeError("Network request failed")
      },
    }
    expect(
      await runShoppingSync({
        ...local,
        ports,
        live: () => true,
        now: () => 1_000,
      }),
    ).toBe("offline")
    expect(local.state.queue).toHaveLength(0)
    const photo = local.state.photos["photo-local1"]
    expect(photo).toMatchObject({
      serverPhotoId: "photo-1",
      uploaded: false,
      attempts: 1,
      nextAttemptAt: 11_000,
    })
    // Not due yet: skipped.
    expect(
      await runShoppingSync({
        ...local,
        ports: server.ports,
        live: () => true,
        now: () => 5_000,
      }),
    ).toBe("synced")
    expect(server.uploads).toEqual([])
    expect(
      await runShoppingSync({
        ...local,
        ports: server.ports,
        live: () => true,
        now: () => 11_000,
      }),
    ).toBe("synced")
    expect(server.uploads).toEqual(["photo-1"])
  })

  test("a changed account or business stops the sync", async () => {
    const server = fakeServer()
    server.setOnline(true)
    const local = harness(offlineTrip())
    let calls = 0
    const outcome = await runShoppingSync({
      ...local,
      ports: server.ports,
      live: () => calls++ < 1,
      now: () => 0,
    })
    expect(outcome).toBe("retired")
    expect(local.state.queue).toHaveLength(5)
  })
})

test("classifySyncError", () => {
  expect(classifySyncError(new TypeError("Network request failed")).kind).toBe(
    "network",
  )
  expect(
    classifySyncError(
      Object.assign(new Error("x"), { data: { httpStatus: 503 } }),
    ).kind,
  ).toBe("server")
  expect(
    classifySyncError(
      Object.assign(new Error("x"), {
        data: { httpStatus: 412, shoppingErrorCode: "TRIP_NOT_OPEN" },
      }),
    ),
  ).toEqual({ kind: "refused", code: "TRIP_NOT_OPEN", message: "x" })
})

describe("recordShelfPrice", () => {
  const product = {
    productId: "prod-1",
    clientProductId: "client-1",
    barcode: "6151100000026",
    name: null,
    photoId: null,
    localPhotoId: null,
  }
  const now = Date.parse("2026-12-07T18:00:00Z")

  test("a typed shelf price shows on the next scan at that mall", () => {
    const state = offlineTrip()
    state.malls = state.malls.map((mall) => ({
      ...mall,
      serverMallId: "mall-1",
    }))
    state.catalogs = {
      "mall-1": {
        fetchedAt: 5,
        entries: [{ ...product, latestPrice: null }],
      },
    }
    const next = recordShelfPrice(state, "trip-local1", product, 2_000_00, now)
    expect(next.catalogs["mall-1"]?.entries).toEqual([
      {
        ...product,
        latestPrice: {
          priceMinor: 2_000_00,
          observedAt: "2026-12-07T18:00:00.000Z",
          source: "SHELF",
        },
      },
    ])
    expect(next.catalogs["mall-1"]?.fetchedAt).toBe(5)
  })

  test("a product the catalog read doesn't have yet is added to it", () => {
    const state = offlineTrip()
    state.malls = state.malls.map((mall) => ({
      ...mall,
      serverMallId: "mall-1",
    }))
    const next = recordShelfPrice(state, "trip-local1", product, 500, now)
    expect(next.catalogs["mall-1"]?.entries[0]?.latestPrice?.priceMinor).toBe(
      500,
    )
    expect(next.catalogs["mall-1"]?.fetchedAt).toBe(0)
  })

  test("a mall made offline keeps the price on the phone's own product", () => {
    const state = offlineTrip()
    state.localProducts = [{ ...product, latestPrice: null }]
    const next = recordShelfPrice(state, "trip-local1", product, 750, now)
    expect(next.catalogs).toEqual({})
    expect(next.localProducts[0]?.latestPrice?.priceMinor).toBe(750)
  })
})

describe("adoptOpenServerTrips", () => {
  const row = (
    over: Partial<Parameters<typeof adoptOpenServerTrips>[1][number]> = {},
  ) => ({
    id: "trip-srv1",
    status: "OPEN",
    shopperUserId: "user-1",
    currencyCode: "NGN",
    startedAt: "2026-12-07T17:31:00.000Z",
    mall: { id: "mall-srv1", name: "Shoprite Lekki" },
    ...over,
  })

  test("a trip left open on another phone becomes this phone's open trip", () => {
    const { state, adopted } = adoptOpenServerTrips(
      emptyScopeState(),
      [row()],
      "user-1",
    )
    expect(adopted).toBe(1)
    const trip = Object.values(state.trips)[0]
    expect(trip?.serverTripId).toBe("trip-srv1")
    expect(trip?.closed).toBe(false)
    expect(trip?.mallName).toBe("Shoprite Lekki")
    expect(trip?.startedAt).toBe(Date.parse("2026-12-07T17:31:00.000Z"))
    // Nothing to send: the server has it already.
    expect(state.queue).toHaveLength(0)
    expect(state.malls).toEqual([
      {
        localMallId: "srv-mall-srv1",
        serverMallId: "mall-srv1",
        name: "Shoprite Lekki",
        lastVisitedAt: null,
      },
    ])
  })

  test("someone else's trips, finished trips and trips already here are left alone", () => {
    const first = adoptOpenServerTrips(emptyScopeState(), [row()], "user-1")
    const again = adoptOpenServerTrips(
      first.state,
      [
        row(),
        row({ id: "trip-srv2", shopperUserId: "user-2" }),
        row({ id: "trip-srv3", status: "AWAITING_RECEIPT" }),
      ],
      "user-1",
    )
    expect(again.adopted).toBe(0)
    expect(again.state).toBe(first.state)
  })

  test("a mall this phone knows is reused", () => {
    const start = emptyScopeState()
    start.malls = [
      {
        localMallId: "mall-local1",
        serverMallId: "mall-srv1",
        name: "Shoprite Lekki",
        lastVisitedAt: null,
      },
    ]
    const { state } = adoptOpenServerTrips(start, [row()], "user-1")
    expect(state.malls).toHaveLength(1)
    expect(Object.values(state.trips)[0]?.localMallId).toBe("mall-local1")
  })
})
