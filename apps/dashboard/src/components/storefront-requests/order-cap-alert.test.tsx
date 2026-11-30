import { expect, test } from "bun:test"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { OrderCapAlert } from "./order-cap-alert"

const html = renderToStaticMarkup(
  createElement(OrderCapAlert, {
    cap: {
      limit: 50,
      planName: "Free",
      resetsAt: new Date("2026-12-01T00:00:00.000Z"),
      used: 50,
    },
  }),
)

test("says the plan's monthly orders are used and when they reset", () => {
  expect(html).toContain("Website orders paused this month")
  expect(html).toContain("Free includes 50 orders a month")
  expect(html).toContain("until 1 December")
})

test("See plans is an outlined button, not an underlined description link", () => {
  const description = html.match(
    /<div data-slot="alert-description"[^>]*>(.*?)<\/div>/s,
  )?.[1]
  expect(description).toBeDefined()
  expect(description).not.toContain("See plans")
  const link = html.match(/<a [^>]*href="\/settings\/billing"[^>]*>/)?.[0]
  expect(link).toBeDefined()
  expect(link).toContain("border-border")
  expect(link).not.toContain("border-transparent")
})
