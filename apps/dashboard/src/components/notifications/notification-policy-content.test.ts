import { describe, expect, it } from "bun:test"
import { hasConfigurableAlerts } from "./notification-policy-content"

describe("hasConfigurableAlerts", () => {
  it("is false while every alert type is planned, so Settings shows one card", () => {
    expect(hasConfigurableAlerts([])).toBe(false)
    expect(
      hasConfigurableAlerts([
        { availability: "planned" },
        { availability: "planned" },
      ]),
    ).toBe(false)
  })

  it("is true once any type is recorded or legacy", () => {
    expect(
      hasConfigurableAlerts([
        { availability: "planned" },
        { availability: "recorded" },
      ]),
    ).toBe(true)
  })
})
