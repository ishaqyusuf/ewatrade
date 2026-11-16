import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { Prisma } from "@ewatrade/db"
import { recordBalance } from "@ewatrade/db/connected-banking"
import type {
  ConnectedBankingBalance,
  ConnectedBankingCredentials,
  ConnectedBankingProvider,
  ConnectedBankingProviderOptions,
  ConnectedBankingSourceIdentity,
} from "@ewatrade/payments/connected-banking"
import {
  BALANCE_COALESCE_MS,
  createConnectedBankingService,
} from "./connected-banking-service"

/**
 * Inert in-memory Prisma double: the real connected banking queries, vault
 * (local development key) and activity recorder run against it. No database,
 * no provider network.
 */
type Row = Record<string, unknown> & { id: string }
function memoryDb(roles: Record<string, string>) {
  const connections: Row[] = []
  const events: Row[] = []
  const outbox: unknown[] = []
  const setups: Array<Record<string, unknown>> = []
  let setupWrites = 0
  let transactions = 0
  const unique = (row: Row) => {
    for (const field of ["activeSlot", "activeSourceSlot"])
      if (
        row[field] &&
        connections.some(
          (other) => other.id !== row.id && other[field] === row[field],
        )
      )
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint", {
          code: "P2002",
          clientVersion: "test",
        })
  }
  const matches = (row: Row, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, value]) => {
      if (key === "AND" || key === "OR") {
        const clauses = value as Record<string, unknown>[]
        return key === "AND"
          ? clauses.every((clause) => matches(row, clause))
          : clauses.some((clause) => matches(row, clause))
      }
      if (key === "tenant") {
        const membership = (
          value as {
            users: { some: { userId: string; role: { in: string[] } } }
          }
        ).users.some
        const role = roles[`${String(row.tenantId)}:${membership.userId}`]
        return Boolean(role && membership.role.in.includes(role))
      }
      if (value && typeof value === "object" && !(value instanceof Date)) {
        const filter = value as {
          in?: unknown[]
          not?: unknown
          lte?: Date
          lt?: Date
        }
        if (filter.in) return filter.in.includes(row[key])
        if ("not" in filter) return row[key] !== filter.not
        const date = row[key]
        if (date instanceof Date && filter.lte) return date <= filter.lte
        if (date instanceof Date && filter.lt) return date < filter.lt
        return false
      }
      return row[key] === value
    })
  const tx = {
    $executeRaw: async () => 0,
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?")
      if (sql.includes('FROM "Membership" m')) {
        const role = roles[`${values[0]}:${values[1]}`]
        return role ? [{ role }] : []
      }
      if (sql.includes('SELECT "id" FROM "Tenant"')) return [{ id: values[0] }]
      if (sql.includes('FROM "Membership"')) {
        const role = roles[`${values[0]}:${values[1]}`]
        return role ? [{ id: `member-${values[1]}` }] : []
      }
      if (sql.includes('"activeSlot"='))
        return connections
          .filter((row) => row.activeSlot === values[0])
          .map((row) => ({ id: row.id }))
      return []
    },
    bankConnection: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const row = connections.find((candidate) => matches(candidate, where))
        return row ? { ...row } : null
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) =>
        connections
          .filter((row) => matches(row, where))
          .map((row) => ({ ...row })),
      create: async ({ data }: { data: Row }) => {
        const row: Row = {
          accountName: null,
          accountNumberSuffix: null,
          bankName: null,
          providerSourceFingerprint: null,
          activeSourceSlot: null,
          lastAvailableMinor: null,
          lastLedgerMinor: null,
          lastWithdrawableMinor: null,
          lastBalanceAt: null,
          lastVerifiedAt: null,
          disconnectedAt: null,
          disconnectedByUserId: null,
          createdAt: new Date(),
          ...data,
          updatedAt: new Date(),
        }
        unique(row)
        connections.push(row)
        return { id: row.id }
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const index = connections.findIndex((row) => row.id === where.id)
        const next = {
          ...(connections[index] as Row),
          ...data,
          updatedAt: new Date(),
        }
        unique(next)
        connections[index] = next
        return { ...next }
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Record<string, unknown>
        data: Record<string, unknown>
      }) => {
        let count = 0
        connections.forEach((row, index) => {
          if (!matches(row, where)) return
          connections[index] = { ...row, ...data, updatedAt: new Date() }
          count++
        })
        return { count }
      },
    },
    businessActivityEvent: {
      createMany: async ({ data }: { data: Row[] }) => {
        const fresh = data.filter(
          (row) =>
            !events.some(
              (event) => event.businessEventKey === row.businessEventKey,
            ),
        )
        events.push(
          ...fresh.map((row) => ({ ...row, id: `event-${events.length}` })),
        )
        return { count: fresh.length }
      },
      findUniqueOrThrow: async ({
        where,
      }: {
        where: { tenantId_businessEventKey: { businessEventKey: string } }
      }) =>
        events.find(
          (event) =>
            event.businessEventKey ===
            where.tenantId_businessEventKey.businessEventKey,
        ),
    },
    businessActivityOutbox: {
      create: async ({ data }: { data: unknown }) => outbox.push(data),
    },
    bankConnectionSetup: {
      findMany: async ({ where }: { where: { tenantId: string } }) =>
        setups.filter((row) => row.tenantId === where.tenantId),
      findUnique: async ({
        where,
      }: {
        where: { tenantId_provider: { tenantId: string; provider: string } }
      }) =>
        setups.find(
          (row) =>
            row.tenantId === where.tenantId_provider.tenantId &&
            row.provider === where.tenantId_provider.provider,
        ) ?? null,
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { tenantId_provider: { tenantId: string; provider: string } }
        create: Row
        update: Record<string, unknown>
      }) => {
        setupWrites++
        const index = setups.findIndex(
          (row) =>
            row.tenantId === where.tenantId_provider.tenantId &&
            row.provider === where.tenantId_provider.provider,
        )
        const now = new Date()
        if (index < 0) {
          const row = { ...create, updatedAt: now }
          setups.push(row)
          return row
        }
        setups[index] = { ...setups[index], ...update, updatedAt: now }
        return setups[index]
      },
    },
  }
  const db = {
    ...tx,
    $transaction: async (work: (client: typeof tx) => unknown) => {
      transactions++
      return work(tx)
    },
  }
  return {
    db,
    connections,
    events,
    setups,
    setupWrites: () => setupWrites,
    transactions: () => transactions,
  }
}

type Scenario = {
  identity?: Partial<ConnectedBankingSourceIdentity>
  verifyError?: Error
  onVerify?: () => void
  balance?: () => Promise<ConnectedBankingBalance>
  activity?: ConnectedBankingProvider["listTransactions"]
}
function bankingError(
  outcome: "UNAUTHORIZED" | "REJECTED" | "UNKNOWN",
  code: string = outcome,
) {
  return Object.assign(new Error(`provider said ${outcome} body=secret`), {
    name: "ConnectedBankingError",
    provider: "KUDA",
    outcome,
    operation: "verifySource",
    code,
  })
}

function harness(
  options: {
    roles?: Record<string, string>
    enabled?: boolean
    scenarios?: Record<string, Scenario>
  } = {},
) {
  const memory = memoryDb(
    options.roles ?? {
      "tenant-a:owner-a": "OWNER",
      "tenant-a:admin-a": "ADMIN",
      "tenant-a:manager-a": "MANAGER",
      "tenant-b:owner-b": "OWNER",
    },
  )
  let clock = new Date("2026-11-16T10:00:00Z")
  const calls: Array<{ method: string; apiKey: string; options: unknown }> = []
  const createProvider = (
    credentials: ConnectedBankingCredentials,
    providerOptions: ConnectedBankingProviderOptions,
  ): ConnectedBankingProvider => {
    const scenario = options.scenarios?.[credentials.apiKey] ?? {}
    const record = (method: string) =>
      calls.push({
        method,
        apiKey: credentials.apiKey,
        options: providerOptions,
      })
    const accountNumber =
      credentials.provider === "KUDA"
        ? credentials.mainAccountNumber
        : credentials.walletAccountNumber
    return {
      provider: credentials.provider,
      environment: providerOptions.environment,
      async verifySource() {
        record("verifySource")
        scenario.onVerify?.()
        if (scenario.verifyError) throw scenario.verifyError
        return {
          provider: credentials.provider,
          environment: providerOptions.environment,
          sourceKind:
            credentials.provider === "KUDA" ? "MAIN_ACCOUNT" : "WALLET",
          accountName: "Ada Stores Ltd",
          accountNumber,
          accountNumberSuffix: accountNumber.slice(-4),
          bankName:
            credentials.provider === "KUDA" ? "Kuda MFB" : "Moniepoint MFB",
          providerSourceId: `source-${accountNumber}`,
          currencyCode: "NGN",
          ...scenario.identity,
        }
      },
      async readBalance() {
        record("readBalance")
        if (scenario.balance) return scenario.balance()
        return {
          availableMinor: 1_250_000n,
          ledgerMinor: 1_300_000n,
          withdrawableMinor: 1_200_000n,
          currencyCode: "NGN",
          fetchedAt: clock,
        }
      },
      async listTransactions(input) {
        record("listTransactions")
        return (
          scenario.activity?.(input) ?? { transactions: [], nextCursor: null }
        )
      },
      listBanks: async () => [],
      nameEnquiry: async () => {
        throw new Error("unused")
      },
      submitTransfer: async () => {
        throw new Error("unused")
      },
      queryTransfer: async () => {
        throw new Error("unused")
      },
    }
  }
  const service = createConnectedBankingService({
    db: memory.db as never,
    createProvider,
    isEnabled: () => options.enabled ?? true,
    now: () => clock,
    providerTimeoutMs: 50,
  })
  return {
    ...memory,
    service,
    calls,
    advance: (ms: number) => {
      clock = new Date(clock.getTime() + ms)
    },
  }
}

function only<T>(rows: T[]): T {
  const [row] = rows
  if (!row) throw new Error("Expected a row")
  return row
}

const owner = { tenantId: "tenant-a", actorUserId: "owner-a", role: "OWNER" }
const admin = { tenantId: "tenant-a", actorUserId: "admin-a", role: "ADMIN" }
const manager = {
  tenantId: "tenant-a",
  actorUserId: "manager-a",
  role: "MANAGER",
}
const otherOwner = {
  tenantId: "tenant-b",
  actorUserId: "owner-b",
  role: "OWNER",
}
const kuda = (apiKey = "kuda-key-good", mainAccountNumber = "2001234567") => ({
  provider: "KUDA" as const,
  environment: "TEST" as const,
  credentials: {
    provider: "KUDA" as const,
    email: "owner@example.test",
    apiKey,
    mainAccountNumber,
  },
})

const saved: Record<string, string | undefined> = {}
beforeAll(() => {
  for (const name of [
    "APP_ENV",
    "CONNECTED_BANKING_VAULT_KEY",
    "CONNECTED_BANKING_VAULT_KEY_ID",
    "CONNECTED_BANKING_FINGERPRINT_KEY",
  ]) {
    saved[name] = process.env[name]
    delete process.env[name]
  }
  process.env.APP_ENV = "local"
})
afterAll(() => {
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
})

describe("connected banking service", () => {
  test("connect seals credentials, verifies outside the transaction and returns a masked connection", async () => {
    const h = harness()
    const result = await h.service.connect(owner, kuda())
    expect(result.outcome).toBe("CONNECTED")
    if (result.outcome !== "CONNECTED") return
    expect(result.connection).toMatchObject({
      provider: "KUDA",
      environment: "TEST",
      status: "CONNECTED",
      sourceKind: "MAIN_ACCOUNT",
      connectionVersion: 1,
      accountName: "Ada Stores Ltd",
      accountNumberSuffix: "4567",
      bankName: "Kuda MFB",
      balance: { state: "UNAVAILABLE", availableMinor: null },
      readiness: { balance: true, payouts: false },
    })
    const serialized = JSON.stringify(result)
    expect(serialized).not.toContain("kuda-key-good")
    expect(serialized).not.toContain("2001234567")
    expect(serialized).not.toContain("Envelope")
    const row = only(h.connections)
    expect(row.credentialEnvelope).toMatch(/^v1\./)
    expect(String(row.credentialEnvelope)).not.toContain("kuda-key-good")
    expect(row.activeSlot).toBe("tenant-a:KUDA:TEST")
    expect(row.activeSourceSlot).toMatch(/^[a-f0-9]{64}$/)
    expect(h.calls.map((call) => call.method)).toEqual(["verifySource"])
    // begin (one short tx) and complete (one short tx); provider call between.
    expect(h.transactions()).toBe(2)
    expect(
      h.events.map((event) => (event.payload as { action: string }).action),
    ).toEqual(["started", "connected"])
    expect(JSON.stringify(h.events)).not.toContain("kuda-key-good")
    expect(JSON.stringify(h.events)).not.toContain("source-2001234567")
  })

  test("rejected credentials leave a FAILED attempt with a safe code and no stored secret", async () => {
    const h = harness({
      scenarios: {
        "kuda-key-revoked": { verifyError: bankingError("UNAUTHORIZED") },
      },
    })
    const result = await h.service.connect(owner, kuda("kuda-key-revoked"))
    expect(result).toEqual({
      outcome: "FAILED",
      code: "UNAUTHORIZED",
      message:
        "The provider did not accept these credentials. Check them and try again.",
      connectionId: only(h.connections).id,
    })
    expect(h.connections[0]).toMatchObject({
      status: "FAILED",
      credentialEnvelope: null,
      credentialKeyId: null,
      lastErrorCode: "UNAUTHORIZED",
    })
    expect(JSON.stringify(h.events)).not.toContain("body=secret")
    // A retry reuses the failed row with a new version.
    const retry = await h.service.connect(owner, kuda())
    expect(retry.outcome).toBe("CONNECTED")
    expect(h.connections).toHaveLength(1)
    expect(only(h.connections).connectionVersion).toBe(2)
  })

  test("adapter safe codes are persisted and explained without provider payloads", async () => {
    const h = harness({
      scenarios: {
        "kuda-key-new-account": {
          verifyError: bankingError("REJECTED", "SOURCE_OWNERSHIP_UNPROVEN"),
        },
        "kuda-key-down": { verifyError: bankingError("UNKNOWN") },
      },
    })
    const unproven = await h.service.connect(
      owner,
      kuda("kuda-key-new-account"),
    )
    expect(unproven).toMatchObject({
      outcome: "FAILED",
      code: "SOURCE_OWNERSHIP_UNPROVEN",
    })
    expect(only(h.connections).lastErrorCode).toBe("SOURCE_OWNERSHIP_UNPROVEN")
    expect(JSON.stringify(unproven)).not.toContain("body=secret")
    expect(await h.service.connect(owner, kuda("kuda-key-down"))).toMatchObject(
      {
        outcome: "FAILED",
        code: "PROVIDER_UNAVAILABLE",
      },
    )
  })

  test("revoked ownership during verification clears the pending credentials", async () => {
    const roles: Record<string, string> = { "tenant-a:owner-a": "OWNER" }
    const h = harness({
      roles,
      scenarios: {
        "kuda-key-good": {
          onVerify: () => {
            Reflect.deleteProperty(roles, "tenant-a:owner-a")
          },
        },
      },
    })

    expect(await h.service.connect(owner, kuda())).toMatchObject({
      outcome: "FAILED",
      code: "FORBIDDEN",
    })
    expect(only(h.connections)).toMatchObject({
      status: "FAILED",
      credentialEnvelope: null,
      credentialKeyId: null,
      activeSourceSlot: null,
    })
    expect(h.events).toHaveLength(2)
    expect(h.events[1]).toMatchObject({
      actorKind: "system",
      sourceAction: "verification_failed",
    })
  })

  test("a source already connected to another business is refused", async () => {
    const h = harness()
    expect(
      (await h.service.connect(otherOwner, kuda("other-key"))).outcome,
    ).toBe("CONNECTED")
    const result = await h.service.connect(owner, kuda())
    expect(result).toMatchObject({
      outcome: "FAILED",
      code: "SOURCE_ALREADY_CONNECTED",
    })
    const mine = only(
      h.connections.filter((row) => row.tenantId === "tenant-a"),
    )
    expect(mine).toMatchObject({
      status: "FAILED",
      activeSourceSlot: null,
      credentialEnvelope: null,
    })
  })

  test("an environment or account mismatch is refused", async () => {
    const h = harness({
      scenarios: {
        "live-key": { identity: { environment: "LIVE" } },
        "other-account-key": { identity: { accountNumber: "2009999999" } },
      },
    })
    expect(await h.service.connect(owner, kuda("live-key"))).toMatchObject({
      outcome: "FAILED",
      code: "ENVIRONMENT_MISMATCH",
    })
    expect(
      await h.service.connect(owner, kuda("other-account-key")),
    ).toMatchObject({ outcome: "FAILED", code: "SOURCE_MISMATCH" })
  })

  test("Monnify connects its wallet in the same vault and refuses a wrong wallet", async () => {
    const h = harness({
      scenarios: {
        MK_TEST_wrong: { identity: { accountNumber: "8099999999" } },
      },
    })
    const monnify = (apiKey: string) => ({
      provider: "MONNIFY" as const,
      environment: "TEST" as const,
      credentials: {
        provider: "MONNIFY" as const,
        apiKey,
        secretKey: "monnify-secret-1",
        contractCode: "1234567890",
        walletAccountNumber: "8012345678",
      },
    })
    expect(
      await h.service.connect(owner, monnify("MK_TEST_wrong")),
    ).toMatchObject({
      outcome: "FAILED",
      code: "SOURCE_MISMATCH",
    })
    const ok = await h.service.connect(owner, monnify("MK_TEST_right"))
    expect(ok).toMatchObject({
      outcome: "CONNECTED",
      connection: {
        provider: "MONNIFY",
        sourceKind: "WALLET",
        accountNumberSuffix: "5678",
      },
    })
  })

  test("only the owner connects, replaces or disconnects; a second connect must replace", async () => {
    const h = harness()
    await expect(h.service.connect(admin, kuda())).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    await expect(h.service.connect(manager, kuda())).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    // A stale request role cannot outrun the locked membership read.
    await expect(
      h.service.connect({ ...manager, role: "OWNER" }, kuda()),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    await expect(h.service.connect(owner, kuda())).rejects.toMatchObject({
      code: "CONNECTION_EXISTS",
    })
    await expect(
      h.service.disconnect(admin, { connectionId: first.connection.id }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(h.calls).toHaveLength(1)
  })

  test("replace bumps the version, invalidates the old envelope and keeps the verified source", async () => {
    const h = harness({
      scenarios: {
        "kuda-key-other": { identity: { providerSourceId: "source-x" } },
      },
    })
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    const oldEnvelope = only(h.connections).credentialEnvelope
    const replaced = await h.service.replaceCredentials(owner, {
      connectionId: first.connection.id,
      ...kuda("kuda-key-rotated"),
    })
    expect(replaced).toMatchObject({
      outcome: "CONNECTED",
      connection: { connectionVersion: 2 },
    })
    expect(only(h.connections).credentialEnvelope).not.toBe(oldEnvelope)
    const otherSource = await h.service.replaceCredentials(owner, {
      connectionId: first.connection.id,
      ...kuda("kuda-key-other"),
    })
    expect(otherSource).toMatchObject({
      outcome: "FAILED",
      code: "SOURCE_MISMATCH",
    })
  })

  test("late refresh results cannot overwrite a newer balance outcome", async () => {
    const h = harness()
    const result = await h.service.connect(owner, kuda())
    if (result.outcome !== "CONNECTED") throw new Error("expected connection")
    const scope = {
      tenantId: owner.tenantId,
      connectionId: result.connection.id,
      connectionVersion: result.connection.connectionVersion,
    }
    const newer = new Date("2026-11-16T10:02:00Z")
    const older = new Date("2026-11-16T10:01:00Z")
    const writeBalance = (fetchedAt: Date, availableMinor: bigint) =>
      recordBalance(h.db as never, {
        ...scope,
        result: {
          ok: true,
          fetchedAt,
          availableMinor,
          ledgerMinor: null,
          withdrawableMinor: null,
        },
      })

    expect(await writeBalance(newer, 500n)).toEqual({ recorded: true })
    expect(await writeBalance(older, 250n)).toEqual({ recorded: false })
    expect(
      await recordBalance(h.db as never, {
        ...scope,
        result: { ok: false, code: "PROVIDER_UNAVAILABLE", at: older },
      }),
    ).toEqual({ recorded: false })
    expect(only(h.connections)).toMatchObject({
      lastAvailableMinor: 500n,
      lastBalanceAt: newer,
      lastErrorAt: null,
    })
  })

  test("disconnect drops credentials, releases both slots and keeps the row", async () => {
    const h = harness()
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    const view = await h.service.disconnect(owner, {
      connectionId: first.connection.id,
    })
    expect(view).toMatchObject({ status: "DISCONNECTED", connectionVersion: 2 })
    expect(h.connections[0]).toMatchObject({
      credentialEnvelope: null,
      credentialKeyId: null,
      activeSlot: null,
      activeSourceSlot: null,
      disconnectedByUserId: "owner-a",
    })
    expect(await h.service.listConnections(owner)).toEqual([])
    expect(
      await h.service.listConnections(owner, { includeDisconnected: true }),
    ).toHaveLength(1)
    // The source can now be connected again, even by another business.
    expect(
      (await h.service.connect(otherOwner, kuda("other-key"))).outcome,
    ).toBe("CONNECTED")
  })

  test("balance refresh coalesces within 30 seconds and shares one in-flight read", async () => {
    const h = harness()
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    const input = { connectionId: first.connection.id }
    const [one, two] = await Promise.all([
      h.service.refreshBalance(admin, input),
      h.service.refreshBalance(owner, input),
    ])
    expect(one.refreshed).toBe(true)
    expect(two.refreshed).toBe(true)
    expect(one.connection.balance).toMatchObject({
      state: "FRESH",
      availableMinor: "1250000",
      ledgerMinor: "1300000",
      withdrawableMinor: "1200000",
    })
    h.advance(BALANCE_COALESCE_MS - 1)
    const cached = await h.service.refreshBalance(owner, input)
    expect(cached.refreshed).toBe(false)
    expect(cached.connection.balance.availableMinor).toBe("1250000")
    expect(
      h.calls.filter((call) => call.method === "readBalance"),
    ).toHaveLength(1)
    h.advance(2)
    expect((await h.service.refreshBalance(owner, input)).refreshed).toBe(true)
    expect(
      h.calls.filter((call) => call.method === "readBalance"),
    ).toHaveLength(2)
    await expect(
      h.service.refreshBalance(manager, input),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
  })

  test("a provider outage keeps the last verified balance and marks it stale", async () => {
    let down = false
    const h = harness({
      scenarios: {
        "kuda-key-good": {
          balance: async () => {
            if (down) throw bankingError("UNKNOWN")
            return {
              availableMinor: 500n,
              ledgerMinor: null,
              withdrawableMinor: null,
              currencyCode: "NGN",
              fetchedAt: new Date("2026-11-16T10:00:00Z"),
            }
          },
        },
      },
    })
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    const input = { connectionId: first.connection.id }
    await h.service.refreshBalance(owner, input)
    down = true
    h.advance(BALANCE_COALESCE_MS + 1)
    const stale = await h.service.refreshBalance(owner, input)
    expect(stale.refreshed).toBe(false)
    expect(stale.connection).toMatchObject({
      status: "CONNECTED",
      lastErrorCode: "PROVIDER_UNAVAILABLE",
      balance: { state: "STALE", availableMinor: "500" },
    })
    // A recent failure is also coalesced instead of hammering the provider.
    const again = await h.service.refreshBalance(owner, input)
    expect(again.refreshed).toBe(false)
    expect(
      h.calls.filter((call) => call.method === "readBalance"),
    ).toHaveLength(2)
  })

  test("a hung provider times out without a balance and without a ledger substitute", async () => {
    const h = harness({
      scenarios: {
        "kuda-key-good": { balance: () => new Promise(() => {}) },
      },
    })
    const first = await h.service.connect(owner, kuda())
    if (first.outcome !== "CONNECTED") throw new Error("expected connection")
    const result = await h.service.refreshBalance(owner, {
      connectionId: first.connection.id,
    })
    expect(result.connection).toMatchObject({
      lastErrorCode: "PROVIDER_TIMEOUT",
      balance: { state: "UNAVAILABLE", availableMinor: null },
    })
  })

  test("activity scopes and expires page tokens and projects only a bounded provider window", async () => {
    type ReadInput = Parameters<ConnectedBankingProvider["listTransactions"]>[0]
    const inputs: ReadInput[] = []
    const h = harness({
      scenarios: {
        "kuda-key-good": {
          activity: async (input) => {
            inputs.push(input)
            const transaction = {
              providerTransactionId: "private-transaction-id",
              direction: "CREDIT" as const,
              amountMinor: 19_001n,
              currencyCode: "NGN" as const,
              occurredAt: input.to,
              narration: "Transfer\n2001234567",
              counterpartyName: "Private counterparty",
              counterpartyAccountSuffix: "4567",
              reference: "private-transfer-reference",
              balanceAfterMinor: null,
            }
            return {
              transactions: [
                transaction,
                {
                  ...transaction,
                  occurredAt: new Date(input.from.getTime() - 1),
                },
              ],
              nextCursor: input.cursor ? null : "provider-page-two",
            }
          },
        },
      },
    })
    const result = await h.service.connect(owner, kuda())
    if (result.outcome !== "CONNECTED") throw new Error("expected connection")
    const input = {
      connectionId: result.connection.id,
      connectionVersion: result.connection.connectionVersion,
    }
    await expect(
      h.service.listTransactions(manager, input),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    })
    await expect(
      h.service.listTransactions(otherOwner, input),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    })
    const first = await h.service.listTransactions(admin, input)
    if (first.status !== "AVAILABLE" || !first.nextCursor)
      throw new Error("expected a continuation")
    expect(first.transactions).toEqual([
      {
        id: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        direction: "CREDIT",
        amountMinor: "19001",
        occurredAt: new Date("2026-11-16T10:00:00Z"),
        narration: "Transfer ••••",
      },
    ])
    expect(inputs).toEqual([
      {
        pageSize: 25,
        cursor: null,
        from: new Date("2026-10-17T10:00:00Z"),
        to: new Date("2026-11-16T10:00:00Z"),
      },
    ])
    const continuation = { ...input, cursor: first.nextCursor }
    await expect(
      h.service.listTransactions(otherOwner, continuation),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    })
    await expect(
      h.service.listTransactions(owner, {
        ...continuation,
        connectionVersion: input.connectionVersion + 1,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(
      h.service.listTransactions(owner, {
        ...continuation,
        cursor: `x${continuation.cursor}`,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    h.advance(30_000)
    expect(await h.service.listTransactions(owner, continuation)).toMatchObject(
      {
        status: "AVAILABLE",
        nextCursor: null,
      },
    )
    expect(inputs[1]).toMatchObject({
      ...inputs[0],
      cursor: "provider-page-two",
    })
    h.advance(15 * 60_000)
    await expect(
      h.service.listTransactions(owner, continuation),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
    })
    expect(inputs).toHaveLength(2)
  })

  test("activity withholds pages when membership changes during the provider read", async () => {
    const started = Promise.withResolvers<void>()
    const finish = Promise.withResolvers<void>()
    const roles: Record<string, string> = {
      "tenant-a:owner-a": "OWNER",
      "tenant-a:admin-a": "ADMIN",
    }
    const h = harness({
      roles,
      scenarios: {
        "kuda-key-good": {
          activity: async () => {
            started.resolve()
            await finish.promise
            return { transactions: [], nextCursor: null }
          },
        },
      },
    })
    const outcome = await h.service.connect(owner, kuda())
    if (outcome.outcome !== "CONNECTED") throw new Error("expected connection")
    const input = {
      connectionId: outcome.connection.id,
      connectionVersion: outcome.connection.connectionVersion,
    }
    const read = h.service.listTransactions(admin, input)
    await started.promise
    try {
      expect(await h.service.listTransactions(owner, input)).toEqual({
        status: "BUSY",
      })
    } finally {
      roles["tenant-a:admin-a"] = "MANAGER"
      finish.resolve()
    }
    await expect(read).rejects.toMatchObject({ code: "NOT_FOUND" })
    expect(h.calls.map(({ method }) => method)).toEqual([
      "verifySource",
      "listTransactions",
    ])
  })

  test("guided setup saves validated step keys idempotently and tracks eligibility", async () => {
    const h = harness()
    const initial = await h.service.setupProgress(admin)
    expect(initial.map((item) => [item.provider, item.steps])).toEqual([
      [
        "KUDA",
        [
          "registered",
          "tier3",
          "web_login",
          "api_access_requested",
          "api_key_generated",
        ],
      ],
      [
        "MONNIFY",
        [
          "registered",
          "compliance_approved",
          "disbursement_enabled",
          "api_keys_copied",
          "ip_allowlisted",
        ],
      ],
    ])
    await h.service.saveSetupStep(admin, {
      provider: "KUDA",
      step: "web_login",
      completed: true,
    })
    const saved = await h.service.saveSetupStep(owner, {
      provider: "KUDA",
      step: "registered",
      completed: true,
    })
    expect(saved.completedSteps).toEqual(["registered", "web_login"])
    const writes = h.setupWrites()
    await h.service.saveSetupStep(owner, {
      provider: "KUDA",
      step: "registered",
      completed: true,
    })
    expect(h.setupWrites()).toBe(writes)
    await expect(
      h.service.saveSetupStep(owner, {
        provider: "KUDA",
        step: "ip_allowlisted",
        completed: true,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    await expect(
      h.service.markNotEligible(admin, {
        provider: "KUDA",
        reason: "Tier 1 only",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    const marked = await h.service.markNotEligible(owner, {
      provider: "KUDA",
      reason: "  Tier 1\n account only ",
    })
    expect(marked).toMatchObject({
      notEligibleReason: "Tier 1 account only",
      completedSteps: ["registered", "web_login"],
    })
    expect(marked.notEligibleAt).toBeInstanceOf(Date)
    const cleared = await h.service.clearNotEligible(owner, {
      provider: "KUDA",
    })
    expect(cleared).toMatchObject({
      notEligibleReason: null,
      notEligibleAt: null,
    })
    await expect(
      h.service.markNotEligible(owner, {
        provider: "KUDA",
        reason: "x".repeat(501),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
  })

  test("the launch gate hides every operation", async () => {
    const h = harness({ enabled: false })
    await expect(h.service.listConnections(owner)).rejects.toMatchObject({
      code: "NOT_FOUND",
    })
    await expect(h.service.connect(owner, kuda())).rejects.toMatchObject({
      code: "NOT_FOUND",
    })
    expect(h.calls).toHaveLength(0)
    expect(h.connections).toHaveLength(0)
  })
})
