import { expect, test } from "bun:test"
import type { PrismaClient } from "../../generated/prisma/client"
import { assertAccountStoreConversationTermsAccepted } from "./store-conversation-account-terms"

const publication = {
  version: "approved-v1",
  documentHash: "a".repeat(64),
  effectiveDate: "2026-10-01",
}

function fakeDb(acceptanceId: string | null) {
  const reads: unknown[] = []
  const db = {
    legalAcceptance: {
      findFirst: async (input: unknown) => {
        reads.push(input)
        return acceptanceId ? { id: acceptanceId } : null
      },
    },
  } as unknown as PrismaClient
  return { db, reads }
}

test("account posting pauses when Terms are not effective", async () => {
  const { db, reads } = fakeDb(null)
  await expect(
    assertAccountStoreConversationTermsAccepted(db, "user-1", null),
  ).rejects.toThrow("Messaging is paused")
  expect(reads).toHaveLength(0)
})

test("an account with no Terms acceptance at all cannot post", async () => {
  const { db, reads } = fakeDb(null)
  await expect(
    assertAccountStoreConversationTermsAccepted(db, "user-1", publication),
  ).rejects.toThrow(
    "Agree to the EwaTrade Terms before posting in this Store conversation.",
  )
  expect(reads).toEqual([
    {
      where: { userId: "user-1" },
      select: { id: true },
    },
  ])
})

test("any earlier Terms acceptance permits account posting under a newer version", async () => {
  const { db } = fakeDb("acceptance-of-older-version")
  await expect(
    assertAccountStoreConversationTermsAccepted(db, "user-1", publication),
  ).resolves.toBeUndefined()
})

test("explicit local and preview profiles skip Terms reads, including built preview", async () => {
  const { db, reads } = fakeDb(null)
  for (const env of [
    { DEV_PROFILE: "local" },
    { APP_ENV: "preview", NODE_ENV: "production" },
  ]) {
    await expect(
      assertAccountStoreConversationTermsAccepted(db, "user-1", null, env),
    ).resolves.toBeUndefined()
    await expect(
      assertAccountStoreConversationTermsAccepted(
        db,
        "user-1",
        publication,
        env,
      ),
    ).resolves.toBeUndefined()
  }
  expect(reads).toHaveLength(0)
  await expect(
    assertAccountStoreConversationTermsAccepted(db, "user-1", null, {
      APP_ENV: "production",
    }),
  ).rejects.toThrow("Messaging is paused")
  await expect(
    assertAccountStoreConversationTermsAccepted(db, "user-1", publication, {
      APP_ENV: "production",
    }),
  ).rejects.toThrow("Agree to the EwaTrade Terms")
})
