import { getSession } from "@/lib/session-store"
import { zustandStorage } from "@/store/mmkv"
import * as Crypto from "expo-crypto"
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { type LocalOrder, newLocalOrder } from "./order-model"

/**
 * In-store orders on this phone, per shopper (guest or account). An order is
 * created here first so scanning starts at once, even offline; the sync
 * sends it. Another account on this phone sees none of it.
 */
type ShopperOrderStore = {
  /** userId → clientOrderId → order */
  byUser: Record<string, Record<string, LocalOrder>>
  hasHydrated: boolean
}

export const useShopperOrderStore = create<ShopperOrderStore>()(
  persist((): ShopperOrderStore => ({ byUser: {}, hasHydrated: false }), {
    name: "shopper-orders-v1",
    storage: createJSONStorage(() => zustandStorage),
    partialize: (store) => ({ byUser: store.byUser }),
    onRehydrateStorage: () => () => {
      useShopperOrderStore.setState({ hasHydrated: true })
    },
  }),
)

export function shopperUserId() {
  return getSession()?.profile.id ?? null
}

/** Client ids the server accepts: `[A-Za-z0-9_-]{8,64}`. */
export function newShopperId() {
  return Crypto.randomUUID()
}

export function readLocalOrder(userId: string, clientOrderId: string) {
  return useShopperOrderStore.getState().byUser[userId]?.[clientOrderId]
}

export function writeLocalOrder(
  userId: string,
  clientOrderId: string,
  update: (order: LocalOrder) => LocalOrder,
) {
  useShopperOrderStore.setState((store) => {
    const orders = store.byUser[userId] ?? {}
    const current = orders[clientOrderId]
    if (!current) return store
    return {
      byUser: {
        ...store.byUser,
        [userId]: { ...orders, [clientOrderId]: update(current) },
      },
    }
  })
}

export function putLocalOrder(userId: string, order: LocalOrder) {
  useShopperOrderStore.setState((store) => ({
    byUser: {
      ...store.byUser,
      [userId]: {
        ...(store.byUser[userId] ?? {}),
        [order.clientOrderId]: order,
      },
    },
  }))
}

/** Starts an order on this phone (the sync creates it on the server). */
export function startLocalOrder(
  userId: string,
  input: { businessId: string; currencyCode: string },
) {
  const order = newLocalOrder({
    clientOrderId: newShopperId(),
    businessId: input.businessId,
    currencyCode: input.currencyCode,
    now: Date.now(),
  })
  putLocalOrder(userId, order)
  return order
}

/** Orders the server listed that this phone doesn't hold yet (another phone). */
export function adoptListedOrder(
  userId: string,
  listed: {
    id: string
    clientOrderId: string
    tenantId: string
    currencyCode: string
    status: LocalOrder["status"]
    till: LocalOrder["till"]
    createdAt: string | Date
  },
) {
  const existing = readLocalOrder(userId, listed.clientOrderId)
  if (existing) {
    if (existing.queue.length) return
    writeLocalOrder(userId, listed.clientOrderId, (order) => ({
      ...order,
      serverOrderId: listed.id,
      status: listed.status,
      till: listed.till,
    }))
    return
  }
  putLocalOrder(userId, {
    ...newLocalOrder({
      clientOrderId: listed.clientOrderId,
      businessId: listed.tenantId,
      currencyCode: listed.currencyCode,
      now:
        typeof listed.createdAt === "string"
          ? Date.parse(listed.createdAt)
          : listed.createdAt.getTime(),
    }),
    serverOrderId: listed.id,
    status: listed.status,
    till: listed.till,
  })
}

export function useLocalOrders(userId: string | null, businessId: string) {
  return useShopperOrderStore((store) =>
    userId ? (store.byUser[userId] ?? EMPTY) : EMPTY,
  )
}

const EMPTY: Record<string, LocalOrder> = {}

/** After a guest signs in to an existing account: its orders move with it. */
export function moveLocalOrders(fromUserId: string, toUserId: string) {
  if (fromUserId === toUserId) return
  useShopperOrderStore.setState((store) => {
    const moving = store.byUser[fromUserId]
    if (!moving) return store
    const { [fromUserId]: _moved, ...rest } = store.byUser
    return {
      byUser: { ...rest, [toUserId]: { ...(rest[toUserId] ?? {}), ...moving } },
    }
  })
}
