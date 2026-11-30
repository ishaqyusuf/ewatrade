import { expect, test } from "bun:test"
import { sendExpoPushMessages } from "../push/expo-push"
import {
  businessAlertPath,
  businessAlertTypes,
  presentBusinessAlert,
  stockThresholdCrossed,
} from "./business-alerts"
import { businessEventTypes } from "./contracts"
import {
  hasBusinessEventHandler,
  presentBusinessEventPayload,
} from "./registry"

test("every business alert is a recorded business event with a handler", () => {
  for (const type of businessAlertTypes) {
    expect(businessEventTypes).toContain(type)
    expect(hasBusinessEventHandler(type)).toBe(true)
  }
})

test("pushes deep-link to the website request screen", () => {
  const request = {
    requestId: "req_1",
    reference: "WR-12",
    customerLabel: "Ada",
    itemSummary: "Red dress",
  }
  expect(businessAlertPath("order.storefront_requested", request)).toBe(
    "/website-requests/req_1",
  )
  expect(businessAlertPath("service.storefront_requested", request)).toBe(
    "/website-requests/req_1?kind=service",
  )
  expect(
    businessAlertPath("customer.storefront_replied", {
      requestKind: "service",
      requestId: "svc",
      reference: "SR-1",
      customerLabel: null,
    }),
  ).toBe("/website-requests/svc?kind=service")
  const paid = {
    requestId: "req_1",
    orderId: "order_1",
    orderNumber: "ORD-1",
    reportId: "rep",
    customerLabel: "Ada",
    amount: { minor: "250000", currencyCode: "NGN" },
  }
  expect(businessAlertPath("payment.storefront_reported", paid)).toBe(
    "/website-requests/req_1",
  )
  expect(
    businessAlertPath("payment.storefront_reported", {
      ...paid,
      requestId: null,
    }),
  ).toBe("/order/order_1")
  expect(
    businessAlertPath("inventory.low_stock", {
      catalogItemId: "item",
      itemName: "Rice",
      quantity: 2,
      lowStockLevel: 5,
    }),
  ).toBe("/catalog-item/item")
})

test("alert copy is short and phone-first", () => {
  expect(
    presentBusinessAlert("order.storefront_requested", {
      requestId: "r",
      reference: "WR-12",
      customerLabel: "Ada",
      itemSummary: "Red dress",
    }),
  ).toEqual({ title: "New order request WR-12", body: "Ada: Red dress" })
  expect(
    presentBusinessAlert("payment.storefront_reported", {
      requestId: null,
      orderId: "o",
      orderNumber: "ORD-1",
      reportId: "rep",
      customerLabel: null,
      amount: { minor: "250000", currencyCode: "NGN" },
    }).body,
  ).toBe("NGN 2,500.00 for ORD-1. Check before you confirm.")
  const view = presentBusinessEventPayload(
    "inventory.out_of_stock",
    { catalogItemId: "item", itemName: "Rice", quantity: 0, lowStockLevel: 5 },
    "System",
  )
  expect(view.summary).toBe("Rice is out of stock")
  expect(view.target).toEqual({ kind: "catalog_item", id: "item" })
})

test("stock alerts fire only on a downward crossing", () => {
  expect(stockThresholdCrossed({ before: 6, after: 5, lowStockLevel: 5 })).toBe(
    "inventory.low_stock",
  )
  expect(
    stockThresholdCrossed({ before: 5, after: 4, lowStockLevel: 5 }),
  ).toBeNull()
  expect(stockThresholdCrossed({ before: 2, after: 0, lowStockLevel: 5 })).toBe(
    "inventory.out_of_stock",
  )
  expect(
    stockThresholdCrossed({ before: 0, after: -1, lowStockLevel: 5 }),
  ).toBeNull()
  expect(
    stockThresholdCrossed({ before: 3, after: 9, lowStockLevel: 5 }),
  ).toBeNull()
  expect(
    stockThresholdCrossed({ before: 10, after: 2, lowStockLevel: null }),
  ).toBeNull()
  expect(
    stockThresholdCrossed({ before: 10, after: 0, lowStockLevel: null }),
  ).toBe("inventory.out_of_stock")
})

test("expo push reports unregistered tokens and skips malformed ones", async () => {
  const bodies: unknown[] = []
  const fakeFetch = (async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(String(init.body)))
    return new Response(
      JSON.stringify({
        data: [
          { status: "ok", id: "t1" },
          { status: "error", details: { error: "DeviceNotRegistered" } },
        ],
      }),
    )
  }) as unknown as typeof fetch
  const result = await sendExpoPushMessages(
    [
      { to: "ExponentPushToken[aaaaaaaaaa]", title: "a", body: "b" },
      { to: "ExponentPushToken[bbbbbbbbbb]", title: "a", body: "b" },
      { to: "not-a-token", title: "a", body: "b" },
    ],
    { fetch: fakeFetch },
  )
  expect(result).toEqual({
    sent: 1,
    failed: 2,
    unregisteredTokens: ["ExponentPushToken[bbbbbbbbbb]"],
    outcomes: ["sent", "unregistered", "failed"],
  })
  expect((bodies[0] as unknown[]).length).toBe(2)
})

test("reminders read as still waiting and open the same request", () => {
  const payload = {
    requestKind: "order" as const,
    requestId: "req_1",
    reference: "R-123",
    customerLabel: "Ada",
  }
  expect(presentBusinessAlert("request.storefront_reminder", payload)).toEqual({
    title: "Still waiting: order request R-123",
    body: "Ada is waiting for your reply.",
  })
  expect(businessAlertPath("request.storefront_reminder", payload)).toBe(
    "/website-requests/req_1",
  )
  expect(
    businessAlertPath("request.storefront_reminder", {
      ...payload,
      requestKind: "service",
    }),
  ).toBe("/website-requests/req_1?kind=service")
  expect(
    presentBusinessEventPayload(
      "request.storefront_reminder",
      payload,
      "System",
    ).subject,
  ).toEqual({
    kind: "storefront_order_request",
    id: "req_1",
    label: "R-123",
  })
})
