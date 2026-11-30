import { describe, expect, test } from "bun:test"
import type { QaPolicyEntry } from "./qa-policy"
import {
  QaTenantClassificationError,
  qaTenantClassificationData,
  resolveNewTenantQaSourceDomain,
} from "./qa-tenant-classification"

const entry: QaPolicyEntry = {
  id: "57da5d46-6b28-44ef-8be7-d29eb6171f3f",
  qa: "sample.qa.test",
  email: "tester@example.com",
  phone: "+2348000000000",
  accountId: "user-bound",
  active: true,
}

function policy(input: {
  email?: string | null
  phone?: string | null
  userId?: string | null
}) {
  const domain = input.email?.split("@")[1]
  if (
    domain === entry.qa ||
    input.phone === entry.phone ||
    input.userId === entry.accountId
  )
    return Promise.resolve(entry)
  if (domain?.endsWith(".test"))
    return Promise.reject(new Error("not configured"))
  return Promise.resolve(null)
}

async function failure(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    return error instanceof QaTenantClassificationError ? error.code : error
  }
  return null
}

describe("resolveNewTenantQaSourceDomain", () => {
  test("an ordinary identity creates a live business", async () => {
    expect(
      await resolveNewTenantQaSourceDomain(
        {
          email: "owner@example.com",
          phone: "+2348099999999",
          phoneVerified: true,
        },
        policy,
      ),
    ).toBeNull()
  })

  test("exact QA email domain, verified phone or bound account make it QA", async () => {
    for (const input of [
      { email: "Owner@SAMPLE.qa.test", phoneVerified: false },
      { email: "owner@example.com", phone: entry.phone, phoneVerified: true },
      {
        email: "owner@example.com",
        phoneVerified: false,
        userId: "user-bound",
      },
    ])
      expect(await resolveNewTenantQaSourceDomain(input, policy)).toBe(
        "sample.qa.test",
      )
  })

  test("an unverified QA phone under another email is refused, not made live", async () => {
    expect(
      await failure(
        resolveNewTenantQaSourceDomain(
          {
            email: "owner@example.com",
            phone: entry.phone,
            phoneVerified: false,
          },
          policy,
        ),
      ),
    ).toBe("qa_phone_reserved")
  })

  test("unconfigured QA domains and policy outages fail closed", async () => {
    expect(
      await failure(
        resolveNewTenantQaSourceDomain(
          { email: "owner@unknown.test", phoneVerified: false },
          policy,
        ),
      ),
    ).toBe("qa_identity_unavailable")
  })
})

test("web and mobile write identical classification columns", () => {
  const now = new Date("2026-11-30T00:00:00Z")
  expect(qaTenantClassificationData("sample.qa.test", now)).toEqual({
    dataClassification: "QA",
    qaSourceDomain: "sample.qa.test",
    qaMarkedAt: now,
  })
  expect(qaTenantClassificationData(null, now)).toEqual({
    dataClassification: "LIVE",
    qaSourceDomain: null,
    qaMarkedAt: null,
  })
})
