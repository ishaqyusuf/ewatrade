import { describe, expect, test } from "bun:test"
import { ConnectedBankingDomainError } from "@ewatrade/db/connected-banking"
import { dashboardProcedure } from "@ewatrade/events/dashboard-workflows"
import { isAssistantEventProcedure } from "../../assistant/analytics"
import type { ConnectedBankingService } from "../../banking/connected-banking-service"
import { qaLiveEffectForProcedure } from "../../utils/qa-provider-operation"
import { staffProcedureAction } from "../../utils/staff-procedure-policy"
import { createCallerFactory, createTRPCRouter } from "../init"
import { createConnectedBankingRouter } from "./connected-banking"

const calls: Array<{ method: string; args: unknown[] }> = []
const fakeService = new Proxy(
  {},
  {
    get:
      (_, method: string) =>
      async (...args: unknown[]) => {
        calls.push({ method, args })
        if (method === "disconnect")
          throw new ConnectedBankingDomainError(
            "FORBIDDEN",
            "Only the business owner can change bank connections.",
          )
        return { method }
      },
  },
) as ConnectedBankingService

function caller(enabled: boolean, role = "OWNER", dataClassification = "LIVE") {
  const router = createTRPCRouter({
    connectedBanking: createConnectedBankingRouter(
      () => fakeService,
      () => enabled,
    ),
  })
  return createCallerFactory(router)({
    db: {
      session: {
        findUnique: async () => null,
        findFirst: async () => ({ id: "inert" }),
      },
      accountPrivacyRequest: { findUnique: async () => null },
      qaAccessAuditEvent: { create: async () => ({}) },
    },
    requestHeaders: new Headers(),
    requestId: "inert-connected-banking",
    session: {
      session: { id: "inert", token: "inert" },
      user: { id: "owner-a" },
    },
    tenantContext: {
      tenant: {
        id: "tenant-a",
        qaPurgeStartedAt: null,
        dataClassification,
      },
      membership: { id: "member-a", role },
    },
  } as never).connectedBanking
}

const kudaConnect = {
  provider: "KUDA" as const,
  environment: "TEST" as const,
  credentials: {
    provider: "KUDA" as const,
    email: "owner@example.test",
    apiKey: "kuda-private-key",
    mainAccountNumber: "2001234567",
  },
}
const paths = [
  "connectedBanking.availability",
  "connectedBanking.connections",
  "connectedBanking.setupProgress",
  "connectedBanking.saveSetupStep",
  "connectedBanking.markNotEligible",
  "connectedBanking.clearNotEligible",
  "connectedBanking.connect",
  "connectedBanking.replaceCredentials",
  "connectedBanking.disconnect",
  "connectedBanking.refreshBalance",
  "connectedBanking.listTransactions",
]

describe("connectedBanking router", () => {
  test("availability reports the gate and both providers", async () => {
    expect(await caller(true).availability()).toEqual({
      enabled: true,
      environment: "TEST",
      providers: ["KUDA", "MONNIFY"],
    })
    expect(await caller(false).availability()).toEqual({
      enabled: false,
      environment: "TEST",
      providers: ["KUDA", "MONNIFY"],
    })
  })

  test("every other procedure is NOT_FOUND while the gate is off", async () => {
    calls.length = 0
    const off = caller(false)
    const attempts = [
      () => off.connections({ includeDisconnected: false }),
      () => off.setupProgress(),
      () =>
        off.saveSetupStep({ provider: "KUDA", step: "tier3", completed: true }),
      () =>
        off.markNotEligible({ provider: "KUDA", reason: "No Full Business" }),
      () => off.clearNotEligible({ provider: "KUDA" }),
      () => off.connect(kudaConnect),
      () => off.replaceCredentials({ connectionId: "c", ...kudaConnect }),
      () => off.disconnect({ connectionId: "c" }),
      () => off.refreshBalance({ connectionId: "c" }),
      () => off.listTransactions({ connectionId: "c", connectionVersion: 1 }),
    ]
    for (const attempt of attempts)
      await expect(attempt()).rejects.toMatchObject({ code: "NOT_FOUND" })
    expect(calls).toEqual([])
  })

  test("activity requires a connection version and QA cannot call the provider", async () => {
    const input = { connectionId: "c", connectionVersion: 1 }
    calls.length = 0
    await expect(
      caller(true, "OWNER", "QA").listTransactions(input),
    ).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    })
    await expect(
      caller(true).listTransactions({
        ...input,
        connectionVersion: 0,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    expect(calls).toHaveLength(0)
    await caller(true, "ADMIN").listTransactions(input)
    expect(calls[0]).toEqual({
      method: "listTransactions",
      args: [
        { tenantId: "tenant-a", actorUserId: "owner-a", role: "ADMIN" },
        input,
      ],
    })
  })

  test("inputs validate step keys and provider-matched credentials", async () => {
    const on = caller(true)
    await expect(
      on.saveSetupStep({
        provider: "KUDA",
        step: "ip_allowlisted",
        completed: true,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(
      on.connect({ ...kudaConnect, provider: "MONNIFY" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(
      on.connect({
        ...kudaConnect,
        credentials: { ...kudaConnect.credentials, extra: "x" } as never,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    calls.length = 0
    await on.connect(kudaConnect)
    expect(calls[0]).toMatchObject({
      method: "connect",
      args: [
        { tenantId: "tenant-a", actorUserId: "owner-a", role: "OWNER" },
        kudaConnect,
      ],
    })
  })

  test("domain refusals map to safe tRPC errors", async () => {
    const error = await caller(true, "ADMIN")
      .disconnect({ connectionId: "c" })
      .catch((caught: unknown) => caught)
    expect(error).toMatchObject({
      code: "FORBIDDEN",
      message: "Only the business owner can change bank connections.",
    })
  })

  test("credential inputs never reach analytics, assistant capture or scoped staff", () => {
    for (const path of paths) {
      expect(dashboardProcedure(path)).toBeNull()
      expect(isAssistantEventProcedure(path)).toBe(false)
      expect(staffProcedureAction(path, "mutation")).toBeNull()
    }
    expect(qaLiveEffectForProcedure("connectedBanking.connect")).toBe("payment")
    expect(
      qaLiveEffectForProcedure("connectedBanking.replaceCredentials"),
    ).toBe("payment")
    expect(qaLiveEffectForProcedure("connectedBanking.refreshBalance")).toBe(
      "payment",
    )
    expect(qaLiveEffectForProcedure("connectedBanking.disconnect")).toBeNull()
  })
})
