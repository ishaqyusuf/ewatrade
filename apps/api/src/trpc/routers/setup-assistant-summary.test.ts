import { expect, test } from "bun:test"
import { type TRPCContext, createCallerFactory } from "../init"
import { setupAssistantRouter } from "./setup-assistant"

function caller(role: string, conversation: unknown, draft: unknown = null) {
  const reads: string[] = []
  const db = {
    assistantConversation: {
      findFirst: async () => {
        reads.push("conversation")
        return conversation
      },
    },
    setupDraft: {
      findUniqueOrThrow: async () => {
        reads.push("draft")
        return draft
      },
    },
    assistantMessage: {
      findMany: async () => {
        reads.push("messages")
        return []
      },
    },
  }
  const ctx = {
    db,
    requestId: "setup-summary-test",
    session: { session: { id: "s", token: "t" }, user: { id: "owner" } },
    tenantContext: {
      tenant: { id: "tenant-a", currencyCode: "NGN", dataClassification: "QA" },
      membership: { id: "m", role },
      activeStore: { id: "store-a", currencyCode: "NGN" },
      stores: [{ id: "store-a" }],
    },
  }
  return {
    reads,
    summary: () =>
      createCallerFactory(setupAssistantRouter)(
        ctx as unknown as TRPCContext,
      ).summary(),
  }
}

test("staff get no setup summary and read nothing", async () => {
  const f = caller("CASHIER", null)
  expect(await f.summary()).toEqual({ enabled: false })
  expect(f.reads).toEqual([])
})

test("no setup yet: enabled with an empty follow-up, no draft read", async () => {
  const f = caller("OWNER", null)
  const result = await f.summary()
  expect(result).toMatchObject({ enabled: true, conversation: null })
  expect(f.reads).toEqual(["conversation"])
})

test("a setup reads its draft once and never its messages", async () => {
  const f = caller(
    "ADMIN",
    { id: "c1", status: "ACTIVE", setupDraft: { id: "d1" } },
    {
      id: "d1",
      revision: 1,
      areas: null,
      entities: [
        { state: "COMMITTED", payload: {}, errorCode: null },
        { state: "PROPOSED", payload: {}, errorCode: null },
      ],
    },
  )
  const result = await f.summary()
  expect(result).toMatchObject({
    enabled: true,
    conversation: { id: "c1", status: "ACTIVE" },
    followUp: { committed: 1 },
  })
  expect(f.reads).toEqual(["conversation", "draft"])
})
