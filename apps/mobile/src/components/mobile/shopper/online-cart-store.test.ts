import { beforeEach, expect, mock, test } from "bun:test"

mock.module("@/store/mmkv", () => {
  const values = new Map<string, string>()
  return {
    zustandStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    },
  }
})

const cart = await import("./online-cart-store")

const milk = {
  itemId: "item-milk",
  offeringId: "offer-milk",
  name: "Milk",
  optionName: null,
  priceMinor: 150_00,
  photoUrl: null,
}
const key = cart.cartKey("guest-1", "shop-1")
const lines = (forKey = key) =>
  cart.useOnlineCartStore.getState().carts[forKey]?.lines ?? []

beforeEach(() => cart.useOnlineCartStore.setState({ carts: {} }))

test("adding the same option again grows its line", () => {
  cart.addToCart(key, milk)
  cart.addToCart(key, milk, 2)
  expect(lines()).toHaveLength(1)
  expect(lines()[0]?.quantity).toBe(3)
  expect(cart.cartCount(lines())).toBe(3)
  expect(cart.cartTotal(lines())).toBe(450_00)
})

test("a full cart refuses a new line but still grows existing ones", () => {
  for (let index = 0; index < cart.MAX_CART_LINES; index++)
    cart.addToCart(key, { ...milk, offeringId: `offer-${index}` })
  expect(cart.addToCart(key, { ...milk, offeringId: "one-more" })).toBe(false)
  expect(cart.addToCart(key, { ...milk, offeringId: "offer-0" })).toBe(true)
  expect(lines()).toHaveLength(cart.MAX_CART_LINES)
})

test("remove gives the line back for undo, in its place", () => {
  cart.addToCart(key, milk)
  cart.addToCart(key, { ...milk, offeringId: "offer-bread", name: "Bread" })
  const removed = cart.removeFromCart(key, "offer-milk")
  expect(lines().map((line) => line.offeringId)).toEqual(["offer-bread"])
  if (!removed) throw new Error("expected the removed line")
  cart.restoreCartLine(key, removed.line, removed.index)
  expect(lines().map((line) => line.offeringId)).toEqual([
    "offer-milk",
    "offer-bread",
  ])
})

test("quantity stays between 1 and 999; reprice takes the server's price", () => {
  cart.addToCart(key, milk)
  cart.setCartQuantity(key, "offer-milk", 0)
  expect(lines()[0]?.quantity).toBe(1)
  cart.setCartQuantity(key, "offer-milk", 5000)
  expect(lines()[0]?.quantity).toBe(999)
  cart.repriceCart(key, [{ offeringId: "offer-milk", priceMinor: 175_00 }])
  expect(lines()[0]?.priceMinor).toBe(175_00)
  cart.repriceCart(key, [{ offeringId: "offer-milk", priceMinor: null }])
  expect(lines()[0]?.priceMinor).toBe(175_00)
})

test("a guest's carts move to the account it signs in to", () => {
  cart.addToCart(key, milk)
  const accountKey = cart.cartKey("account-9", "shop-1")
  cart.moveCarts("guest-1", "account-9")
  expect(lines(key)).toEqual([])
  expect(lines(accountKey)[0]?.offeringId).toBe("offer-milk")
})
