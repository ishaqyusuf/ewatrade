import { expect, test } from "bun:test"
import { eligible } from "./shared-review-access"
const now = new Date()
const base = {
  owner: "review",
  coverageOwner: "review",
  verified: true,
  items: 3,
  orders: 0,
  receipts: 0,
  name: "EwaTrade Review",
  slug: "ewatrade-review",
  members: ["review"],
  subscription: null,
  isActive: true,
  store: {
    provider: "APP_STORE",
    environment: "sandbox",
    status: "CANCELLED",
    currentPeriodEndsAt: new Date(0),
  },
}
test("only the isolated review owner with expired Apple sandbox coverage qualifies", () => {
  expect(eligible(base, now)).toBe(true)
  for (const override of [
    { orders: 1 },
    { receipts: 1 },
    { items: 0 },
    { name: "EwaTrade Review Demo" },
    { slug: "shop" },
    { verified: false },
    { members: ["review", "other"] },
    { coverageOwner: "other" },
    { subscription: {} },
    { store: null },
    { isActive: false },
    ...[
      { status: "ACTIVE" },
      { provider: "GOOGLE_PLAY" },
      { environment: "production" },
      { currentPeriodEndsAt: now },
    ].map((x) => ({ store: { ...base.store, ...x } })),
  ]) {
    expect(eligible({ ...base, ...override }, now)).toBe(false)
  }
})
