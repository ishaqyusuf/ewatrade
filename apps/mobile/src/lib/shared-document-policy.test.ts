import { expect, test } from "bun:test"
import {
  formatSharedDocumentSize,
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

test("file sizes use decimal units so the Expense limit reads consistently", () => {
  expect(formatSharedDocumentSize(286)).toBe("1 KB")
  expect(formatSharedDocumentSize(107_501)).toBe("108 KB")
  expect(formatSharedDocumentSize(10_000_000)).toBe("10.0 MB")
  // Just over the limit must not round down to "10.0 MB".
  expect(formatSharedDocumentSize(10_000_001)).toBe("10.1 MB")
  expect(formatSharedDocumentSize(10_200_653)).toBe("10.3 MB")
})
