import { expect, test } from "bun:test"
import {
  sharedCatalogAvailability,
  sharedTransactionAvailability,
} from "./shared-document-policy"

test("only supported images can enter Catalog with edit access", () => {
  expect(sharedCatalogAvailability("application/pdf", true)).toBe(
    "Available for images only",
  )
  expect(sharedCatalogAvailability("application/pdf", false)).toBe(
    "Available for images only",
  )
  for (const format of ["image/png", "image/jpeg", "image/webp"] as const) {
    expect(sharedCatalogAvailability(format, true)).toBeNull()
    expect(sharedCatalogAvailability(format, false)).toBe(
      "Catalog editing access required",
    )
  }
})

test("transaction receipts respect the Expense upload ceiling and the Finance role", () => {
  expect(sharedTransactionAvailability(10_000_000, true)).toBeNull()
  expect(sharedTransactionAvailability(10_000_001, true)).toBe(
    "Choose a file up to 10 MB",
  )
  expect(sharedTransactionAvailability(1024, false)).toBe(
    "Owner or admin access required",
  )
})
