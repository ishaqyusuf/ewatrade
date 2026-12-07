import { zustandStorage } from "@/store/mmkv"
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

/** One product option in the shopper's online cart at one shop. */
export type CartLine = {
  itemId: string
  offeringId: string
  name: string
  /** The option's own name when the product has several. */
  optionName: string | null
  /** Price when added; the cart re-checks it with `shop.online.check`. */
  priceMinor: number
  quantity: number
  photoUrl: string | null
}

type Cart = { lines: CartLine[] }

/** Most lines the storefront takes in one order request. */
export const MAX_CART_LINES = 20

type OnlineCartStore = {
  /** `${userId}:${businessId}` → cart */
  carts: Record<string, Cart>
}

export const useOnlineCartStore = create<OnlineCartStore>()(
  persist(() => ({ carts: {} }), {
    name: "shopper-online-cart-v1",
    storage: createJSONStorage(() => zustandStorage),
  }),
)

export function cartKey(userId: string, businessId: string) {
  return `${userId}:${businessId}`
}

const EMPTY: CartLine[] = []

export function useCartLines(userId: string | null, businessId: string) {
  return useOnlineCartStore((store) =>
    userId ? (store.carts[cartKey(userId, businessId)]?.lines ?? EMPTY) : EMPTY,
  )
}

export function cartCount(lines: readonly CartLine[]) {
  return lines.reduce((sum, line) => sum + line.quantity, 0)
}

export function cartTotal(lines: readonly CartLine[]) {
  return lines.reduce((sum, line) => sum + line.priceMinor * line.quantity, 0)
}

function update(key: string, change: (lines: CartLine[]) => CartLine[]) {
  useOnlineCartStore.setState((store) => ({
    carts: {
      ...store.carts,
      [key]: { lines: change(store.carts[key]?.lines ?? []) },
    },
  }))
}

/**
 * Adds `quantity` of an option (grows its line when already in the cart).
 * False when the cart is full.
 */
export function addToCart(
  key: string,
  line: Omit<CartLine, "quantity">,
  quantity = 1,
) {
  const lines = useOnlineCartStore.getState().carts[key]?.lines ?? []
  const existing = lines.find((item) => item.offeringId === line.offeringId)
  if (!existing && lines.length >= MAX_CART_LINES) return false
  update(key, (current) =>
    existing
      ? current.map((item) =>
          item.offeringId === line.offeringId
            ? {
                ...item,
                ...line,
                quantity: Math.min(999, item.quantity + quantity),
              }
            : item,
        )
      : [...current, { ...line, quantity: Math.min(999, quantity) }],
  )
  return true
}

export function setCartQuantity(
  key: string,
  offeringId: string,
  quantity: number,
) {
  update(key, (lines) =>
    lines.map((line) =>
      line.offeringId === offeringId
        ? { ...line, quantity: Math.max(1, Math.min(999, quantity)) }
        : line,
    ),
  )
}

/** Removes a line; returns it (and its place) for undo. */
export function removeFromCart(key: string, offeringId: string) {
  const lines = useOnlineCartStore.getState().carts[key]?.lines ?? []
  const index = lines.findIndex((line) => line.offeringId === offeringId)
  const removed = lines[index]
  update(key, (current) =>
    current.filter((line) => line.offeringId !== offeringId),
  )
  return removed ? { line: removed, index } : null
}

export function restoreCartLine(key: string, line: CartLine, index: number) {
  update(key, (lines) => {
    if (lines.some((item) => item.offeringId === line.offeringId)) return lines
    const next = [...lines]
    next.splice(Math.min(index, next.length), 0, line)
    return next
  })
}

/** Updates prices the server reported (cart check). */
export function repriceCart(
  key: string,
  prices: ReadonlyArray<{ offeringId: string; priceMinor: number | null }>,
) {
  const byOffering = new Map(
    prices.map((price) => [price.offeringId, price.priceMinor]),
  )
  update(key, (lines) =>
    lines.map((line) => {
      const price = byOffering.get(line.offeringId)
      return typeof price === "number" && price !== line.priceMinor
        ? { ...line, priceMinor: price }
        : line
    }),
  )
}

export function clearCart(key: string) {
  update(key, () => [])
}

/** After a guest signs in to an existing account: its carts move with it. */
export function moveCarts(fromUserId: string, toUserId: string) {
  if (fromUserId === toUserId) return
  useOnlineCartStore.setState((store) => {
    const carts: Record<string, Cart> = {}
    for (const [key, cart] of Object.entries(store.carts)) {
      if (!key.startsWith(`${fromUserId}:`)) {
        carts[key] = carts[key] ?? cart
        continue
      }
      const target = `${toUserId}:${key.slice(fromUserId.length + 1)}`
      if (!store.carts[target]?.lines.length) carts[target] = cart
    }
    return { carts }
  })
}
