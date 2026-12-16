import { expect, test } from "bun:test"
import {
  type QaProfile,
  filterQaProfiles,
  formatQaCount,
  groupQaProfiles,
  qaBusinessNameIdentifiers,
  qaBusinessSummary,
  qaProfileDisplayName,
  qaProfileKey,
  qaProfileLabel,
} from "./qa-profiles"

const profile: QaProfile = {
  business: { id: "b1", name: "Same name", slug: "business-one" },
  identity: { id: "u1", name: "Amina", email: "amina@qa.example.test" },
  store: { id: "s1", name: "Main Store" },
  membership: { role: "OWNER" },
  profileReference: "one",
  counts: { catalogItems: 4, services: 2, orders: 10 },
}
const branch = {
  ...profile,
  store: { id: "s2", name: "Branch" },
  profileReference: "two",
  counts: { catalogItems: 4, services: 2, orders: 3 },
}
const another = {
  ...profile,
  business: { id: "b2", name: "Same name" },
  profileReference: "three",
}

test("business IDs group profiles without merging names or summing shared counts", () => {
  const groups = groupQaProfiles([profile, branch, another])
  expect(groups.map((g) => g.profiles.map((p) => p.profileReference))).toEqual([
    ["one", "two"],
    ["three"],
  ])
  expect(groups[0]?.profiles[0]?.counts?.catalogItems).toBe(4)
  expect(groups[0]?.profiles.map((p) => p.counts?.orders)).toEqual([10, 3])
})

test("only separate same-name businesses get distinct short identifiers", () => {
  const names = qaBusinessNameIdentifiers([
    { id: "fixture-71a2", name: "Same name" },
    { id: "fixture-71a2", name: "Same name" },
    { id: "fixture-c84f", name: " same Name " },
    { id: "fixture-53d6", name: "Another business" },
  ])
  expect([...names]).toEqual([
    ["fixture-71a2", "71A2"],
    ["fixture-c84f", "C84F"],
  ])
  expect(
    qaBusinessNameIdentifiers([profile.business, branch.business]).size,
  ).toBe(0)
})

test("matching ID suffixes get longer identifiers", () => {
  const names = qaBusinessNameIdentifiers([
    { id: "fixture-a71a2", name: "Same name" },
    { id: "fixture-b71a2", name: "Same name" },
  ])
  expect([...names.values()]).toEqual(["A71A2", "B71A2"])
})
test("search covers identity, Store, slug and role and keeps only matching profiles", () => {
  for (const query of [" AMINA ", "qa.example", "business-one", "owner"])
    expect(filterQaProfiles([profile, branch], query)).toHaveLength(2)
  expect(filterQaProfiles([profile, branch], "branch")).toEqual([branch])
  expect(filterQaProfiles([profile], "absent")).toEqual([])
})
test("refreshing an opaque reference preserves selected identity, Store and role", () => {
  expect(qaProfileKey({ ...profile, profileReference: "renewed" })).toBe(
    qaProfileKey(profile),
  )
  expect(qaProfileKey(branch)).not.toBe(qaProfileKey(profile))
  expect(
    qaProfileKey({ ...profile, identity: { ...profile.identity, id: "u2" } }),
  ).not.toBe(qaProfileKey(profile))
  expect(qaProfileLabel(profile)).toBe(
    "amina@qa.example.test · Same name · Main Store · OWNER",
  )
})
test("zero stays zero; missing, failed and invalid counts never become zero", () => {
  expect(formatQaCount(0)).toBe("0")
  expect(formatQaCount(1234)).toBe("1,234")
  for (const value of [null, undefined, -1, Number.NaN, 1.5])
    expect(formatQaCount(value)).toBe("—")
})

test("visible person fallback does not show QA emails", () => {
  expect(qaProfileDisplayName(profile)).toBe("Amina")
  expect(
    qaProfileDisplayName({
      ...profile,
      identity: { ...profile.identity, name: profile.identity.email },
    }),
  ).toBe("Tester u1")
})

test("QA business summaries count each Store once and preserve missing metadata", () => {
  const owner = {
    ...profile,
    business: { ...profile.business, type: "MERCHANT" },
  }
  expect(
    qaBusinessSummary([
      owner,
      { ...owner, profileReference: "cashier" },
      branch,
    ]),
  ).toEqual({ orders: 13, items: 4, services: 2, type: "Merchant" })
  expect(qaBusinessSummary([{ ...profile, counts: undefined }])).toEqual({
    orders: null,
    items: null,
    services: null,
    type: null,
  })
  expect(
    qaBusinessSummary([owner, { ...branch, counts: undefined }]).orders,
  ).toBeNull()
})
