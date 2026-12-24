import { expect, test } from "bun:test"
import { runs } from "./provider-usage"
const period = { from: "2026-11-24T08:00:00Z", to: "2026-12-24T08:00:00Z" }
const row = {
  id: "a",
  taskIdentifier: "maintenance",
  env: { name: "prod" },
  isFailed: true,
  costInCents: 3,
  baseCostInCents: 1,
  createdAt: period.from,
}
test("keeps costs separate, follows cursors and counts recent failures", async () => {
  const result = await runs(period, async (url) => {
    expect(url.searchParams.get("filter[createdAt][to]")).toBe(
      String(Date.parse(period.to) - 1),
    )
    return url.searchParams.has("page[after]")
      ? {
          data: [{ ...row, id: "b", createdAt: "2026-12-24T07:59Z" }],
          pagination: {},
        }
      : { data: [row], pagination: { next: "cursor" } }
  })
  expect(result).toEqual({
    runs: 2,
    failed: 2,
    recentFailures: 1,
    mostFailed: [["maintenance", 2]],
    computeUSD: 0.06,
    baseUSD: 0.02,
  })
})
test("refuses incomplete summaries, duplicate IDs, wrong environments and out-of-window rows", async () => {
  for (const data of [
    [row, row],
    [{ ...row, createdAt: period.to }],
    [{ ...row, env: { name: "dev" } }],
    [{ ...row, costInCents: null }],
  ]) {
    await expect(
      runs(period, async () => ({ data, pagination: {} })),
    ).rejects.toThrow()
  }
})
