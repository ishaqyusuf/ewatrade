import { expect, test } from "bun:test"
import { health, period, report } from "./infrastructure-cost"

test("weights production errors by requests and distinguishes missing metrics", () => {
  const data = { a: { requests: 5, serverErrors: 1 }, b: { requests: 995 } }
  expect(health(data, [])).toMatchObject({
    errorRate: 0.001,
    alert: "review 5xx",
  })
  expect(health(data, ["serverErrors"]).errorRate).toBeNull()
  expect(health({ b: data.b }, []).alert).toBeNull()
})
const project = (name: string) => ({
  name,
  totals: { effectiveCost: 15, billedCost: 1 },
  services: [],
})
const input = {
  period: { from: "a", to: "b" },
  context: "ishaqyusufs-projects",
  pricingUnit: "USD",
  groupBy: {
    dimension: "project",
    data: [
      project("ewatrade-api"),
      project("other"),
      project("(unattributed)"),
    ],
  },
}
test("counts only attributed EwaTrade costs and keeps missing expenses unknown", () => {
  expect(report(input, 100)).toMatchObject({
    projectEffectiveUSD: 15,
    projectBilledUSD: 1,
    status: "incomplete",
    infraShare: null,
  })
  expect(report(input, 100, 0).status).toBe("review")
  expect(report(input, 200, 14).status).toBe("below target")
  expect(report(input, 200, 16).status).toBe("review")
  expect(() => report(input, 0, 1)).toThrow()
  expect(() => report({ ...input, pricingUnit: "EUR" })).toThrow()
  expect(() =>
    report({ ...input, groupBy: { dimension: "project", data: [] } }),
  ).toThrow()
})
test("covers 30 complete LA calendar days across daylight saving", () => {
  expect(period(new Date("2026-11-03T03:00Z"))).toEqual({
    from: "2026-10-03",
    to: "2026-11-01",
  })
})
