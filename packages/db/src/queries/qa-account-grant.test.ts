import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  QaAccessError,
  authorizeQaAccount,
  revokeQaAccountGrant,
  verifiedAccountQaDomain,
} from "./qa-access"

const env = {
  APP_ENV: "preview",
  QA_POLICY_URL: "https://oversight.example.test/api/qa-policy/v1/ewatrade",
  QA_POLICY_READ_KEY: "account-grant-policy-reader-at-least-32-chars",
  QA_ACCELERATOR_SECRET: "account-grant-server-signing-secret-32-chars",
}
const entry = {
  id: "57da5d46-6b28-44ef-8be7-d29eb6171f3f",
  email: "tester@example.com",
  qa: "example.qa.test",
  phone: "+2348000000000",
  accountId: "bound-user",
  active: true,
}
const routes = '{"example.qa.test":"tester@example.com"}'
const noIdentity = async () => null

const originalFetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = Object.assign(
    async () =>
      Response.json({
        projectId: "ewatrade",
        revision: 1,
        environments: { development: true, preview: true },
        entries: [entry],
      }),
    { preconnect: originalFetch.preconnect },
  ) as typeof fetch
})
afterAll(() => {
  globalThis.fetch = originalFetch
})

type Grant = {
  id: string
  credentialDigest: string
  expiresAt: Date
  qaDomain: string
  revokedAt: Date | null
  status: string
  testerIdentity: string
}

function fakeDb(input: {
  session?: Partial<{
    expiresAt: Date
    qaAuthorizationId: string | null
    token: string
    user: {
      email: string
      emailVerified: boolean
      phone: string | null
      phoneVerifiedAt: Date | null
    }
  }> | null
}) {
  const grants = new Map<string, Grant>()
  const audits: Array<{ eventType: string; outcome: string }> = []
  let authorizations = 0
  const session =
    input.session === null
      ? null
      : {
          expiresAt: new Date(Date.now() + 3_600_000),
          qaAuthorizationId: null,
          token: "ordinary-session-token",
          user: {
            email: "owner@example.qa.test",
            emailVerified: true,
            phone: null,
            phoneVerifiedAt: null,
          },
          ...input.session,
        }
  const db = {
    session: {
      findFirst: async () => session,
      deleteMany: async () => ({ count: 0 }),
    },
    qaTesterGrant: {
      findUnique: async ({
        where,
      }: { where: { credentialDigest?: string; id?: string } }) =>
        where.id
          ? ([...grants.values()].find((g) => g.id === where.id) ?? null)
          : (grants.get(where.credentialDigest ?? "") ?? null),
      create: async ({
        data,
      }: { data: Omit<Grant, "id" | "status" | "revokedAt"> }) => {
        const grant = {
          ...data,
          id: `grant-${grants.size + 1}`,
          revokedAt: null,
          status: "ACTIVE",
        }
        grants.set(data.credentialDigest, grant)
        return grant
      },
      update: async ({
        where,
        data,
      }: { where: { id: string }; data: Partial<Grant> }) => {
        const grant = [...grants.values()].find((g) => g.id === where.id)
        if (!grant) throw new Error("missing grant")
        Object.assign(grant, data)
        return grant
      },
    },
    qaClientAuthorization: {
      upsert: async ({ create }: { create: { expiresAt: Date } }) => {
        authorizations++
        return { id: `authorization-${authorizations}`, ...create }
      },
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    qaAccessAuditEvent: {
      create: async ({
        data,
      }: { data: { eventType: string; outcome: string } }) => {
        audits.push(data)
        return data
      },
    },
    $transaction: async (operations: unknown[]) => Promise.all(operations),
  }
  return {
    audits,
    authorizationCount: () => authorizations,
    db: db as unknown as Parameters<typeof authorizeQaAccount>[0],
    grants,
  }
}

const request = {
  clientId: "dashboard-client-123",
  clientPlatform: "mobile" as const,
  sessionId: "session-1",
  userId: "user-1",
}

async function category(promise: Promise<unknown>) {
  try {
    await promise
  } catch (error) {
    if (error instanceof QaAccessError) return error.category
    throw error
  }
  return null
}

describe("account QA grant from a verified ordinary login", () => {
  test("a verified QA email gets an expiring authorization for its own domain", async () => {
    const state = fakeDb({})
    const result = await authorizeQaAccount(state.db, request, env, noIdentity)
    expect(result.token.length).toBeGreaterThan(32)
    expect(result.authorization.qaDomain).toBe("example.qa.test")
    expect(result.authorization.testerIdentity).toMatch(
      /^account:[0-9a-f]{24}$/,
    )
    expect(state.audits.at(-1)).toMatchObject({
      eventType: "account_login",
      outcome: "success",
    })
  })

  test("logging in again reuses the one account grant", async () => {
    const state = fakeDb({})
    await authorizeQaAccount(state.db, request, env, noIdentity)
    await authorizeQaAccount(state.db, request, env, noIdentity)
    expect(state.grants.size).toBe(1)
    expect(state.authorizationCount()).toBe(2)
  })

  test("an expired grant renews; a revoked grant stays revoked", async () => {
    const state = fakeDb({})
    await authorizeQaAccount(state.db, request, env, noIdentity)
    const grant = [...state.grants.values()][0] as Grant
    grant.expiresAt = new Date(Date.now() - 1000)
    await authorizeQaAccount(state.db, request, env, noIdentity)
    expect(grant.expiresAt.getTime()).toBeGreaterThan(Date.now())

    const revoked = await revokeQaAccountGrant(state.db, {
      qaDomain: "example.qa.test",
      secret: env.QA_ACCELERATOR_SECRET,
      userId: request.userId,
    })
    expect(revoked).toEqual({ revoked: true })
    expect(
      await category(authorizeQaAccount(state.db, request, env, noIdentity)),
    ).toBe("authorization_required")
    expect(state.grants.size).toBe(1)
    expect(state.audits.at(-1)).toMatchObject({ outcome: "revoked" })
  })

  test.each([
    [
      "unverified email",
      {
        user: {
          email: "owner@example.qa.test",
          emailVerified: false,
          phone: null,
          phoneVerifiedAt: null,
        },
      },
    ],
    [
      "ordinary email",
      {
        user: {
          email: "owner@example.com",
          emailVerified: true,
          phone: null,
          phoneVerifiedAt: null,
        },
      },
    ],
    [
      "unconfigured QA domain",
      {
        user: {
          email: "owner@other.qa.test",
          emailVerified: true,
          phone: null,
          phoneVerifiedAt: null,
        },
      },
    ],
    ["switched QA profile session", { token: "qas_profile-session" }],
    ["derived authorization session", { qaAuthorizationId: "authorization-x" }],
    ["expired session", { expiresAt: new Date(Date.now() - 1000) }],
  ])("refuses %s", async (_label, session) => {
    const state = fakeDb({ session })
    expect(
      await category(authorizeQaAccount(state.db, request, env, noIdentity)),
    ).toBe("authorization_required")
    expect(state.grants.size).toBe(0)
  })

  test("Production and missing secrets are unavailable before any read", async () => {
    for (const environment of [
      { ...env, APP_ENV: "production" },
      { ...env, QA_ACCELERATOR_SECRET: "" },
    ]) {
      const state = fakeDb({ session: null })
      expect(
        await category(
          authorizeQaAccount(state.db, request, environment, noIdentity),
        ),
      ).toBe("unavailable")
    }
  })
})

describe("verifiedAccountQaDomain", () => {
  const base = {
    domainRoutes: routes,
    email: "owner@example.com",
    emailVerified: true,
    phone: entry.phone,
    phoneVerifiedAt: null as Date | null,
    userId: "user-1",
  }
  const policy = async (input: {
    phone?: string | null
    userId?: string | null
  }) =>
    input.phone === entry.phone || input.userId === entry.accountId
      ? entry
      : null

  test("a verified phone or a bound account proves the QA identity", async () => {
    expect(
      await verifiedAccountQaDomain(
        { ...base, phoneVerifiedAt: new Date() },
        policy,
      ),
    ).toBe("example.qa.test")
    expect(
      await verifiedAccountQaDomain({ ...base, userId: "bound-user" }, policy),
    ).toBe("example.qa.test")
  })

  test("an unverified phone proves nothing", async () => {
    expect(await verifiedAccountQaDomain(base, policy)).toBeNull()
  })

  test("a policy outage grants nothing", async () => {
    expect(
      await verifiedAccountQaDomain(
        { ...base, phoneVerifiedAt: new Date() },
        async () => {
          throw new Error("policy unavailable")
        },
      ),
    ).toBeNull()
  })
})
