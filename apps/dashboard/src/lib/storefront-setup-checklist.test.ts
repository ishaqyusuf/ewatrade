import { expect, test } from "bun:test"
import {
  type StorefrontSetupFacts,
  storefrontSetupChecklist,
} from "./storefront-setup-checklist"

const ready: StorefrontSetupFacts = {
  products: 3,
  services: 2,
  whatsApp: true,
  serviceForm: true,
  financeAvailable: true,
  bankDetails: true,
  storeId: "store_1",
}
const keys = (facts: Partial<StorefrontSetupFacts>) =>
  storefrontSetupChecklist({ ...ready, ...facts }).map((item) => item.key)

test("a store ready to take requests has nothing left to do", () => {
  expect(keys({})).toEqual([])
})

test("a missing WhatsApp number links to that store's contact", () => {
  const [item] = storefrontSetupChecklist({ ...ready, whatsApp: false })
  expect(item?.title).toBe("Add a WhatsApp number so customers can reach you")
  expect(item?.href).toBe("/settings/stores?storeDetail=store_1")
})

test("each missing step shows in order", () => {
  expect(
    keys({
      products: 0,
      services: 0,
      whatsApp: false,
      bankDetails: false,
    }),
  ).toEqual(["items", "whatsapp"])
  expect(keys({ serviceForm: false, bankDetails: false })).toEqual([
    "service_form",
    "bank_details",
  ])
})

test("service and bank steps only apply to what the store sells and its plan", () => {
  expect(keys({ services: 0, serviceForm: false })).toEqual([])
  expect(keys({ products: 0, bankDetails: false })).toEqual([])
  expect(keys({ financeAvailable: false, bankDetails: false })).toEqual([])
})
