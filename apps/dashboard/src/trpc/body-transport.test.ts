import { expect, test } from "bun:test"
import { isBodyTransportQuery } from "./body-transport"

test("only the listed private queries move their input into a POST body", () => {
  expect(
    isBodyTransportQuery({ path: "storefront.preview", type: "query" }),
  ).toBe(true)
  expect(
    isBodyTransportQuery({
      path: "catalog.aiImages.suggestions",
      type: "query",
    }),
  ).toBe(true)
  for (const op of [
    { path: "storefront.preview", type: "mutation" },
    { path: "storefront.previewSession", type: "mutation" },
    { path: "storefront.draft", type: "query" },
    { path: "catalog.listItemsPage", type: "query" },
    { path: "catalog.aiImages.state", type: "query" },
  ])
    expect(isBodyTransportQuery(op)).toBe(false)
})
