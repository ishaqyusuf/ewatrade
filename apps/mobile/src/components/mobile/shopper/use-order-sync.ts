import { useTRPCClient } from "@/trpc/client"
import { useCallback, useEffect, useRef } from "react"
import { AppState } from "react-native"
import { create } from "zustand"
import {
  readLocalOrder,
  useShopperOrderStore,
  writeLocalOrder,
} from "./order-store"
import { type OrderSyncPorts, syncOrder } from "./order-sync"

type TrpcClient = ReturnType<typeof useTRPCClient>

/** Per order: what the last sync saw (not persisted). */
export const useOrderSyncStatus = create<{
  byOrder: Record<string, "syncing" | "offline" | "synced" | "failed">
}>(() => ({ byOrder: {} }))

function setStatus(
  clientOrderId: string,
  status: "syncing" | "offline" | "synced" | "failed",
) {
  useOrderSyncStatus.setState((state) => ({
    byOrder: { ...state.byOrder, [clientOrderId]: status },
  }))
}

export function orderSyncPorts(client: TrpcClient): OrderSyncPorts {
  return {
    create: async (input) => {
      const { order } = await client.shop.orders.create.mutate(input)
      return { id: order.id, status: order.status, till: order.till }
    },
    command: async (input) => {
      const { line } = await client.shop.orders.command.mutate(input)
      return { line }
    },
    detail: async (orderId) => {
      const { order, lines } = await client.shop.orders.detail.query({
        orderId,
      })
      return { order: { status: order.status, till: order.till }, lines }
    },
  }
}

const RETRY_MS = 8_000

/**
 * Keeps one order in step with the server while its screen is open: right
 * away, after every change on this phone, when the app comes back, and every
 * few seconds while offline. Returns `sync()` to run it now.
 */
export function useOrderSync(userId: string | null, clientOrderId: string) {
  const client = useTRPCClient()
  const running = useRef(false)
  const again = useRef(false)
  const queueLength = useShopperOrderStore((store) =>
    userId ? (store.byUser[userId]?.[clientOrderId]?.queue.length ?? 0) : 0,
  )
  const status = useOrderSyncStatus(
    (state) => state.byOrder[clientOrderId] ?? "synced",
  )

  const sync = useCallback(async () => {
    if (!userId) return
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    try {
      do {
        again.current = false
        setStatus(clientOrderId, "syncing")
        const result = await syncOrder(
          () => readLocalOrder(userId, clientOrderId),
          (update) => writeLocalOrder(userId, clientOrderId, update),
          orderSyncPorts(client),
        )
        setStatus(clientOrderId, result)
      } while (again.current)
    } finally {
      running.current = false
    }
  }, [client, clientOrderId, userId])

  // Each change queued on this phone goes out at once.
  useEffect(() => {
    if (queueLength > 0) void sync()
  }, [queueLength, sync])

  useEffect(() => {
    void sync()
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync()
    })
    return () => listener.remove()
  }, [sync])

  useEffect(() => {
    if (status !== "offline" && status !== "failed") return
    const timer = setInterval(() => void sync(), RETRY_MS)
    return () => clearInterval(timer)
  }, [status, sync])

  return { sync, status, waiting: queueLength }
}
