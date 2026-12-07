import {
  isShoppingOffline,
  shoppingErrorCode,
} from "@/components/mobile/shopping/shopping-errors"
import {
  type LocalOrder,
  type ServerOrderLine,
  type ShopOrderStatus,
  type WireOrderCommand,
  acceptCommand,
  adoptServerLines,
} from "./order-model"

/** The `shop.orders.*` calls the sync needs (adapt the tRPC client). */
export type OrderSyncPorts = {
  create(input: { businessId: string; clientOrderId: string }): Promise<{
    id: string
    status: ShopOrderStatus
    till: { token: string; qrValue: string } | null
  }>
  command(input: {
    orderId: string
    command: WireOrderCommand
  }): Promise<{ line: ServerOrderLine }>
  detail(orderId: string): Promise<{
    order: {
      status: ShopOrderStatus
      till: { token: string; qrValue: string } | null
    }
    lines: ServerOrderLine[]
  }>
}

export type OrderSyncResult = "synced" | "offline" | "failed"

/** What a failed call means for the queue. */
export function classifyOrderError(
  error: unknown,
): "offline" | "closed" | "drop" | "retry" {
  if (isShoppingOffline(error)) return "offline"
  switch (shoppingErrorCode(error)) {
    case "ORDER_NOT_OPEN":
      return "closed"
    case "ITEM_NOT_FOUND":
    case "NOT_FOUND":
    case "INVALID_INPUT":
      return "drop"
    default:
      return "retry"
  }
}

/**
 * Sends one order's queue in order: creates the order if the server hasn't
 * got it, then each line command (replays are safe: command ids are stable),
 * then adopts the server's lines and status. Stops at the first connection
 * problem and keeps the rest queued.
 */
export async function syncOrder(
  read: () => LocalOrder | undefined,
  write: (update: (order: LocalOrder) => LocalOrder) => void,
  ports: OrderSyncPorts,
): Promise<OrderSyncResult> {
  let order = read()
  if (!order) return "synced"
  try {
    if (!order.serverOrderId) {
      const created = await ports.create({
        businessId: order.businessId,
        clientOrderId: order.clientOrderId,
      })
      write((current) => ({
        ...current,
        serverOrderId: created.id,
        status: created.status,
        till: created.till,
      }))
    }
  } catch (error) {
    return classifyOrderError(error) === "offline" ? "offline" : "failed"
  }
  for (;;) {
    order = read()
    if (!order?.serverOrderId) return "failed"
    const next = order.queue[0]
    if (!next) break
    const orderId = order.serverOrderId
    try {
      const { line } = await ports.command({ orderId, command: next })
      write((current) => acceptCommand(current, next.commandId, line))
    } catch (error) {
      const kind = classifyOrderError(error)
      if (kind === "offline") return "offline"
      if (kind === "retry") return "failed"
      if (kind === "closed") {
        // Submitted or cancelled elsewhere: nothing more can change.
        write((current) => ({ ...current, queue: [] }))
        break
      }
      // This command can't apply (e.g. the item left the catalog): drop it
      // and let the server's lines say what stands.
      write((current) => ({
        ...current,
        queue: current.queue.filter(
          (item) => item.commandId !== next.commandId,
        ),
      }))
    }
  }
  order = read()
  if (!order?.serverOrderId) return "failed"
  try {
    const detail = await ports.detail(order.serverOrderId)
    write((current) => ({
      ...adoptServerLines(current, detail.lines),
      status: detail.order.status,
      till: detail.order.till,
    }))
    return "synced"
  } catch (error) {
    return classifyOrderError(error) === "offline" ? "offline" : "failed"
  }
}
