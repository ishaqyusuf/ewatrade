import { describe, expect, test } from "bun:test"
import { catalogItemShareMessage } from "./catalog-item-share"

describe("catalogItemShareMessage", () => {
  const base = {
    name: "Leather Loafers",
    prices: ["Size 42: ₦18,500"],
    storeId: "s1",
  }

  test("adds the public link for the same Store", () => {
    const out = catalogItemShareMessage({
      ...base,
      read: {
        status: "available",
        url: "https://ewatrade.com/b/jawdah/p/i1",
        title: "x",
        storeId: "s1",
      },
    })
    expect(out.url).toBe("https://ewatrade.com/b/jawdah/p/i1")
    expect(out.message).toBe(
      "Leather Loafers\nSize 42: ₦18,500\n\nhttps://ewatrade.com/b/jawdah/p/i1",
    )
  })

  test("drops a link read for another Store", () => {
    const out = catalogItemShareMessage({
      ...base,
      read: {
        status: "available",
        url: "https://ewatrade.com/b/x/p/i1",
        title: "x",
        storeId: "s2",
      },
    })
    expect(out.url).toBeNull()
    expect(out.message).toBe("Leather Loafers\nSize 42: ₦18,500")
  })

  test("shares text only when the product is not public or the read failed", () => {
    expect(
      catalogItemShareMessage({
        ...base,
        read: { status: "unavailable", reason: "no" },
      }).url,
    ).toBeNull()
    expect(catalogItemShareMessage({ ...base, read: null }).message).toBe(
      "Leather Loafers\nSize 42: ₦18,500",
    )
  })

  test("refuses a non-https link", () => {
    expect(
      catalogItemShareMessage({
        ...base,
        read: {
          status: "available",
          url: "javascript:alert(1)",
          title: "x",
          storeId: "s1",
        },
      }).url,
    ).toBeNull()
  })
})

test("no Store scope means no link", () => {
  expect(
    catalogItemShareMessage({
      name: "A",
      prices: [],
      read: {
        status: "available",
        url: "https://ewatrade.com/b/x/p/1",
        title: "x",
        storeId: "s1",
      },
    }).url,
  ).toBeNull()
})
