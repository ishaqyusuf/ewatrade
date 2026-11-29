import { expect, test } from "bun:test"
import { resolveSavedRecordLink } from "./saved-record-link"

const dash = "https://dash.ewatrade.com"

test("verified dashboard links open the exact Catalog item", () => {
  expect(
    resolveSavedRecordLink(`${dash}/open/catalog-item/cmh0abc_12-x`, dash),
  ).toBe("/catalog-item/cmh0abc_12-x")
  expect(
    resolveSavedRecordLink(
      "https://example.com/setup/open/catalog-item/item1/",
      "https://example.com/setup",
    ),
  ).toBe("/catalog-item/item1")
  expect(resolveSavedRecordLink("/open/catalog-item/item1?x=1")).toBe(
    "/catalog-item/item1",
  )
  expect(resolveSavedRecordLink("ewatrade-dev://open/catalog-item/item1")).toBe(
    "/catalog-item/item1",
  )
})

test("other hosts, paths, schemes and odd identities never route", () => {
  for (const link of [
    "https://evil.example/open/catalog-item/item1",
    `${dash}/sales?catalogDetail=item1`,
    `${dash}/open/catalog-item/item1/edit`,
    `${dash}/open/catalog-item/..%2Fsecret`,
    `${dash}/open/catalog-item/a%E0%A4%A`,
    "http://dash.ewatrade.com/open/catalog-item/item1",
    "ewatrade://r/open/catalog-item/item1",
    "javascript:alert(1)",
    "open/catalog-item/item1",
  ])
    expect(resolveSavedRecordLink(link, dash)).toBeNull()
  expect(resolveSavedRecordLink(`${dash}/open/catalog-item/item1`)).toBeNull()
})

test("receipt approval links open the native approval screen", () => {
  expect(
    resolveSavedRecordLink(`${dash}/open/receipt-approval/cmh0abc_12-x`, dash),
  ).toBe("/receipt-approval/cmh0abc_12-x")
  expect(resolveSavedRecordLink("ewatrade://open/receipt-approval/req1/")).toBe(
    "/receipt-approval/req1",
  )
  for (const link of [
    `${dash}/receipt-approval/req1`,
    `${dash}/open/receipt-approval/req1/decline`,
    `${dash}/open/receipt-approval/..%2Fsecret`,
    "https://evil.example/open/receipt-approval/req1",
  ])
    expect(resolveSavedRecordLink(link, dash)).toBeNull()
})

test("website request links open the request screen", () => {
  expect(
    resolveSavedRecordLink("ewatrade-dev://open/website-request/cmx1j0s8z"),
  ).toBe("/website-requests/cmx1j0s8z")
  expect(resolveSavedRecordLink("/open/website-request/bad id")).toBeNull()
})
