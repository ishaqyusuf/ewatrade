import { expect, test } from "bun:test"
import { capabilityManifest } from "@ewatrade/assistant/capabilities/manifest"
import {
  ASSISTANT_CLIENT_SCHEMA,
  ASSISTANT_CLIENT_SCHEMA_HEADER,
  readGeneralSnapshot,
} from "@ewatrade/assistant/general/snapshot"
import {
  generalMessagesForClient,
  legacyMobileCanParseDraft,
} from "./general-client-compat"
import type { GeneralContext } from "./general-context"
import {
  legacyMobileClient,
  supportsGeneralCapability,
} from "./general-context"
import { projectGeneralProposalHistory } from "./general-proposal-history"

const session = { user: { id: "user" }, session: { id: "session" } }
const client = (headers: Record<string, string>) =>
  ({
    session,
    tenantContext: {},
    requestHeaders: new Headers(headers),
  }) as unknown as GeneralContext
const oldMobile = client({ "x-trpc-source": "mobile" })
const newMobile = client({
  "x-trpc-source": "mobile",
  [ASSISTANT_CLIENT_SCHEMA_HEADER]: ASSISTANT_CLIENT_SCHEMA,
})
const dashboard = client({ "x-assistant-client": "dashboard" })
const capability = (id: string) => {
  const found = capabilityManifest.find((entry) => entry.id === id)
  if (!found) throw Error(`Missing ${id}`)
  return found
}

test("only an installed mobile build without the 18 Nov chat shape is legacy", () => {
  expect(legacyMobileClient(oldMobile)).toBe(true)
  expect(legacyMobileClient(newMobile)).toBe(false)
  expect(legacyMobileClient(dashboard)).toBe(false)
  // Server tests and internal callers send no client source.
  expect(legacyMobileClient(client({}))).toBe(false)
  for (const id of [
    "finance.money_account.create",
    "finance.payment_out.record_simple",
    "finance.money_account_transactions.read",
  ]) {
    expect(supportsGeneralCapability(oldMobile, capability(id))).toBe(false)
    expect(supportsGeneralCapability(newMobile, capability(id))).toBe(true)
    expect(supportsGeneralCapability(dashboard, capability(id))).toBe(true)
  }
  // Older actions stay available to the older app.
  expect(
    supportsGeneralCapability(
      oldMobile,
      capability("finance.transfer.record_simple"),
    ),
  ).toBe(true)
})

const answer = {
  id: "answer_1",
  title: "Main bank",
  value: "₦1,230,000.00",
  scope: "Main",
  asOf: "2026-11-18T10:00:00.000Z",
  detail: "Balance and the latest 5 transactions.",
  accountActivity: { unknownToOldApps: true },
}
const question = {
  type: "data-channel-question",
  data: { draft: {}, choices: [] },
}
const textPart = { type: "text", text: "Here are the latest transactions." }
const answerPart = { type: "data-general-answer", data: answer }
// Stored parts are untyped JSON; legacy reads may reshape them.
const messages: { id: string; role: "assistant"; parts: unknown[] }[] = [
  {
    id: "m1",
    role: "assistant",
    parts: [textPart, answerPart, question],
  },
]

test("chat reads drop channel controls for every app and new answer cards for old apps", () => {
  const current = generalMessagesForClient(messages, { legacyMobile: false })
  expect(current[0]?.parts).toEqual([textPart, answerPart])
  const legacy = generalMessagesForClient(messages, { legacyMobile: true })
  const { accountActivity: _, ...older } = answer
  expect(legacy[0]?.parts).toEqual([
    textPart,
    { type: "data-general-answer", data: older },
  ])
  // The old answer still parses with today's schema too (the field is optional).
  expect(
    readGeneralSnapshot({
      conversation: { id: "c1", title: null },
      messages: legacy,
      proposals: [],
      activeRunId: null,
      allowance: {
        remainingRequests: 1,
        remainingTokens: 1,
        resetsAt: "2026-12-01T00:00:00.000Z",
      },
      businessName: "Shop",
      storeName: "Main",
      currencyCode: "NGN",
    }),
  ).not.toBeNull()
})

test("an old app sees drafts with S2–S5 fields as unavailable, not a broken chat", async () => {
  const move = {
    action: "money_transfer_simple",
    attachmentIds: [],
    amountMinor: 1_000_000,
  }
  expect(legacyMobileCanParseDraft(move)).toBe(true)
  expect(legacyMobileCanParseDraft({ ...move, summaryPrompt: "ask" })).toBe(
    false,
  )
  const rows = [
    {
      id: "p1",
      action: "money_transfer_simple",
      actionVersion: 1,
      status: "PENDING" as const,
      payload: { ...move, summaryPrompt: "ask" },
      executedResult: null,
    },
  ]
  const history = await projectGeneralProposalHistory(rows, {
    supports: () => true,
    parses: legacyMobileCanParseDraft,
    read: async () => {
      throw Error("Not readable by this client")
    },
  })
  expect(history.proposals).toEqual([])
  expect(history.unavailableProposals).toEqual([
    { id: "p1", status: "PENDING", reason: "client_unavailable" },
  ])
})
