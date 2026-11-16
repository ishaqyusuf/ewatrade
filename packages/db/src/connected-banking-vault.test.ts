import { describe, expect, test } from "bun:test"
import { randomBytes } from "node:crypto"
import {
  type ConnectedBankingVaultCredentials,
  assertConnectedBankingVaultConfigured,
  connectedBankingSourceFingerprint,
  openConnectedBankingCredentials,
  sealConnectedBankingCredentials,
} from "./connected-banking-vault"

const key = () => randomBytes(32).toString("base64")
const config = {
  NODE_ENV: "production",
  APP_ENV: "production",
  CONNECTED_BANKING_VAULT_KEY_ID: "vault-v2",
  CONNECTED_BANKING_VAULT_KEY: key(),
  CONNECTED_BANKING_FINGERPRINT_KEY: key(),
} as NodeJS.ProcessEnv
const kuda: ConnectedBankingVaultCredentials = {
  provider: "KUDA",
  email: "owner@example.test",
  apiKey: "kuda-private-api-key-123",
  mainAccountNumber: "2001234567",
}
const monnify: ConnectedBankingVaultCredentials = {
  provider: "MONNIFY",
  apiKey: "MK_TEST_private",
  secretKey: "monnify-private-secret",
  contractCode: "1234567890",
  walletAccountNumber: "8012345678",
}
const binding = {
  tenantId: "tenant-a",
  provider: "KUDA" as const,
  environment: "TEST" as const,
  connectionId: "connection-a",
  connectionVersion: 3,
}

describe("connected banking credential vault", () => {
  test("seals each provider's credentials into opaque envelopes and opens them exactly", () => {
    const one = sealConnectedBankingCredentials(kuda, binding, config)
    const two = sealConnectedBankingCredentials(kuda, binding, config)
    expect(one.keyId).toBe("vault-v2")
    expect(one.envelope).not.toBe(two.envelope)
    expect(one.envelope).not.toContain("private")
    expect(one.envelope).not.toContain("owner")
    expect(
      openConnectedBankingCredentials(one.envelope, one.keyId, binding, config),
    ).toEqual(kuda)
    const wallet = { ...binding, provider: "MONNIFY" as const }
    const sealed = sealConnectedBankingCredentials(monnify, wallet, config)
    expect(
      openConnectedBankingCredentials(
        sealed.envelope,
        sealed.keyId,
        wallet,
        config,
      ),
    ).toEqual(monnify)
  })

  test("another tenant, provider, environment, connection, version or key id cannot open it", () => {
    const sealed = sealConnectedBankingCredentials(kuda, binding, config)
    for (const changed of [
      { ...binding, tenantId: "tenant-b" },
      { ...binding, provider: "MONNIFY" as const },
      { ...binding, environment: "LIVE" as const },
      { ...binding, connectionId: "connection-b" },
      { ...binding, connectionVersion: 4 },
    ])
      expect(() =>
        openConnectedBankingCredentials(
          sealed.envelope,
          sealed.keyId,
          changed,
          config,
        ),
      ).toThrow("Connected banking credentials are unavailable.")
    expect(() =>
      openConnectedBankingCredentials(
        sealed.envelope,
        "vault-v1",
        binding,
        config,
      ),
    ).toThrow("Connected banking credentials are unavailable.")
  })

  test("a retired key still opens old envelopes while the active key seals new ones", () => {
    const retiredKey = key()
    const old = sealConnectedBankingCredentials(kuda, binding, {
      ...config,
      CONNECTED_BANKING_VAULT_KEY_ID: "vault-v1",
      CONNECTED_BANKING_VAULT_KEY: retiredKey,
    })
    const rotated = {
      ...config,
      CONNECTED_BANKING_VAULT_DECRYPTION_KEYS: JSON.stringify({
        "vault-v1": retiredKey,
      }),
    }
    expect(old.keyId).toBe("vault-v1")
    expect(
      openConnectedBankingCredentials(
        old.envelope,
        old.keyId,
        binding,
        rotated,
      ),
    ).toEqual(kuda)
    expect(sealConnectedBankingCredentials(kuda, binding, rotated).keyId).toBe(
      "vault-v2",
    )
    // Without the retired key the old envelope fails closed.
    expect(() =>
      openConnectedBankingCredentials(old.envelope, old.keyId, binding, config),
    ).toThrow("Connected banking credentials are unavailable.")
    expect(() =>
      assertConnectedBankingVaultConfigured({
        ...config,
        CONNECTED_BANKING_VAULT_DECRYPTION_KEYS: JSON.stringify({
          "vault-v2": retiredKey,
        }),
      }),
    ).toThrow("keyring is invalid")
  })

  test("rejects malformed, truncated or tampered envelopes", () => {
    const sealed = sealConnectedBankingCredentials(kuda, binding, config)
    const [version, iv, tag, body] = sealed.envelope.split(".") as [
      string,
      string,
      string,
      string,
    ]
    const flipped = `${body.slice(0, -2)}${body.endsWith("AA") ? "AB" : "AA"}`
    for (const envelope of [
      "",
      "v1",
      `v2.${iv}.${tag}.${body}`,
      `${version}.${iv}.${tag}`,
      `${version}.${iv}.${tag}.${body}.extra`,
      `${version}.${iv}=.${tag}.${body}`,
      `${version}.${iv}.${tag.slice(2)}.${body}`,
      `${version}.${iv}.${tag}.${flipped}`,
      "x".repeat(9_000),
    ])
      expect(() =>
        openConnectedBankingCredentials(
          envelope,
          sealed.keyId,
          binding,
          config,
        ),
      ).toThrow("Connected banking credentials are unavailable.")
  })

  test("credentials for another provider are refused at sealing", () => {
    expect(() =>
      sealConnectedBankingCredentials(monnify, binding, config),
    ).toThrow("Credentials do not match the connection provider.")
  })

  test("production and preview fail closed without keys; local work uses a dev key", () => {
    for (const runtime of [
      { NODE_ENV: "production", APP_ENV: "production" },
      { NODE_ENV: "production", APP_ENV: "preview", VERCEL_ENV: "preview" },
      { APP_ENV: "local", VERCEL_ENV: "production" },
      { NODE_ENV: "development" },
    ] as NodeJS.ProcessEnv[]) {
      expect(() => assertConnectedBankingVaultConfigured(runtime)).toThrow(
        "not configured",
      )
      expect(() =>
        sealConnectedBankingCredentials(kuda, binding, runtime),
      ).toThrow("not configured")
    }
    // A production key id cannot impersonate the local development key.
    expect(() =>
      assertConnectedBankingVaultConfigured({
        ...config,
        CONNECTED_BANKING_VAULT_KEY_ID: "local-dev",
      }),
    ).toThrow("identifier is not configured")
    const local = { APP_ENV: "local", NODE_ENV: "development" }
    const sealed = sealConnectedBankingCredentials(kuda, binding, local)
    expect(sealed.keyId).toBe("local-dev")
    expect(
      openConnectedBankingCredentials(
        sealed.envelope,
        sealed.keyId,
        binding,
        local,
      ),
    ).toEqual(kuda)
    // A local-key envelope never opens in production.
    expect(() =>
      openConnectedBankingCredentials(
        sealed.envelope,
        sealed.keyId,
        binding,
        config,
      ),
    ).toThrow("Connected banking credentials are unavailable.")
  })

  test("source fingerprints are keyed, scoped and never contain the raw id", () => {
    const source = {
      provider: "KUDA" as const,
      environment: "LIVE" as const,
      providerSourceId: "2001234567",
    }
    const one = connectedBankingSourceFingerprint(source, config)
    expect(one).toMatch(/^[a-f0-9]{64}$/)
    expect(one).not.toContain("2001234567")
    expect(connectedBankingSourceFingerprint(source, config)).toBe(one)
    expect(
      connectedBankingSourceFingerprint(
        { ...source, environment: "TEST" },
        config,
      ),
    ).not.toBe(one)
    expect(
      connectedBankingSourceFingerprint(source, {
        ...config,
        CONNECTED_BANKING_FINGERPRINT_KEY: key(),
      }),
    ).not.toBe(one)
    expect(() =>
      connectedBankingSourceFingerprint(source, {
        NODE_ENV: "production",
        APP_ENV: "production",
      }),
    ).toThrow("fingerprint key is not configured")
  })
})
