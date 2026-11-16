import { describe, expect, test } from "bun:test"
import { createConnectedBankingProvider } from "./index"
import { KudaBusinessProvider } from "./kuda"
import { MonnifyProvider } from "./monnify"
import { koboFromNaira, nairaFromKobo } from "./provider-http"
import { ConnectedBankingError } from "./types"

const credentials = {
  provider: "MONNIFY" as const,
  apiKey: "MK_TEST_PRIVATEKEY01",
  secretKey: "monnify-private-secret-xyz",
  contractCode: "5867418298",
  walletAccountNumber: "8016722372",
}
const BASE = "https://monnify.test"

function mockFetch(
  handler: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>,
): typeof fetch {
  return Object.assign(handler, { preconnect: () => {} })
}
const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
  })
const success = (responseBody: unknown) =>
  json({
    requestSuccessful: true,
    responseMessage: "success",
    responseCode: "0",
    responseBody,
  })
const refused = (responseCode: string, status = 400) =>
  json(
    { requestSuccessful: false, responseMessage: "refused", responseCode },
    status,
  )
const loginOk = (expiresIn = 3600) =>
  success({ accessToken: "access-token-1", expiresIn })

type Call = { method: string; path: string; body?: string; auth: string }

function monnify(
  routes: Record<string, (call: Call) => Response | Promise<Response>>,
  options: {
    login?: () => Response
    now?: () => number
    environment?: "TEST" | "LIVE"
  } = {},
) {
  const calls: Call[] = []
  const fetch = mockFetch(async (url, init) => {
    expect(init?.redirect).toBe("error")
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    const parsed = new URL(String(url))
    const call = {
      method: String(init?.method),
      path: parsed.pathname + parsed.search,
      body: init?.body === undefined ? undefined : String(init.body),
      auth: (init?.headers as Record<string, string>).Authorization ?? "",
    }
    calls.push(call)
    if (parsed.pathname === "/api/v1/auth/login")
      return options.login?.() ?? loginOk()
    const handler = routes[`${call.method} ${parsed.pathname}`]
    if (!handler)
      throw new Error(`unexpected ${call.method} ${parsed.pathname}`)
    return handler(call)
  })
  const provider = new MonnifyProvider(credentials, {
    environment: options.environment ?? "TEST",
    baseUrl: BASE,
    fetch,
    timeoutMs: 1_000,
    now: options.now,
  })
  return {
    provider,
    calls,
    logins: () => calls.filter((c) => c.path === "/api/v1/auth/login").length,
  }
}

const WALLET_BALANCE = "GET /api/v2/disbursements/wallet-balance"
const walletBalance =
  (overrides: Record<string, unknown> = {}) =>
  () =>
    success({
      availableBalance: 24500.0,
      ledgerBalance: "25000.5",
      accountNumber: credentials.walletAccountNumber,
      currency: "NGN",
      ...overrides,
    })
const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected rejection")
    },
    (error: unknown) => error as ConnectedBankingError,
  )

describe("decimal naira conversion", () => {
  test.each([
    ["1234.5", BigInt(123450)],
    ["0.01", BigInt(1)],
    ["0.1", BigInt(10)],
    ["500.00", BigInt(50000)],
    ["130.0", BigInt(13000)],
    ["0", BigInt(0)],
    ["4919798101.36", BigInt(491979810136)],
    ["90071992547409.93", BigInt("9007199254740993")],
    ["123456789012345678.99", BigInt("12345678901234567899")],
    ["1.230", BigInt(123)],
    ["-5.25", -BigInt(525)],
  ])("%s naira is %p kobo", (naira, kobo) => {
    expect(koboFromNaira(naira)).toBe(kobo)
  })

  test.each(["1.234", "1e5", "", " ", "1.", ".5", "NaN", "0x10", "1,000.00"])(
    "refuses %p",
    (value) => {
      expect(() => koboFromNaira(value)).toThrow()
    },
  )

  test("refuses JS numbers so floats can never sneak in", () => {
    expect(() => koboFromNaira(0.1 as unknown as string)).toThrow()
  })

  test.each([
    [BigInt(1), "0.01"],
    [BigInt(123450), "1234.50"],
    [BigInt("9007199254740993"), "90071992547409.93"],
  ])("%p kobo renders as %s", (kobo, naira) => {
    expect(nairaFromKobo(kobo)).toBe(naira)
  })
})

describe("Monnify adapter", () => {
  test("logs in with Basic apiKey:secretKey and caches the token for expiresIn", async () => {
    let now = 1_800_000_000_000
    const { provider, calls, logins } = monnify(
      { [WALLET_BALANCE]: walletBalance() },
      { now: () => now, login: () => loginOk(600) },
    )
    await provider.readBalance()
    await provider.readBalance()
    expect(logins()).toBe(1)
    expect(calls[0]?.auth).toBe(
      `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.secretKey}`).toString("base64")}`,
    )
    expect(calls[1]?.auth).toBe("Bearer access-token-1")
    now += 540_001
    await provider.readBalance()
    expect(logins()).toBe(2)
  })

  test("a rejected token is refreshed once for reads", async () => {
    let first = true
    const { provider, logins } = monnify({
      [WALLET_BALANCE]: () => {
        if (!first) return walletBalance()()
        first = false
        return json("", 401)
      },
    })
    expect((await provider.readBalance()).availableMinor).toBe(BigInt(2450000))
    expect(logins()).toBe(2)
  })

  test("the factory picks the adapter from the credentials", () => {
    const options = {
      environment: "TEST" as const,
      fetch: mockFetch(async () => json("")),
    }
    expect(createConnectedBankingProvider(credentials, options)).toBeInstanceOf(
      MonnifyProvider,
    )
    expect(
      createConnectedBankingProvider(
        {
          provider: "KUDA",
          email: "a@b.test",
          apiKey: "k-123",
          mainAccountNumber: "3020806687",
        },
        options,
      ),
    ).toBeInstanceOf(KudaBusinessProvider)
  })

  test("reads the wallet balance as exact kobo", async () => {
    const { provider, calls } = monnify({ [WALLET_BALANCE]: walletBalance() })
    expect(await provider.readBalance()).toMatchObject({
      availableMinor: BigInt(2450000),
      ledgerMinor: BigInt(2500050),
      withdrawableMinor: null,
      currencyCode: "NGN",
    })
    expect(calls[1]?.path).toBe(
      "/api/v2/disbursements/wallet-balance?accountNumber=8016722372",
    )
  })

  test("verifies the wallet with one balance read and returns a WALLET identity", async () => {
    const { provider, calls } = monnify({ [WALLET_BALANCE]: walletBalance() })
    expect(await provider.verifySource()).toEqual({
      provider: "MONNIFY",
      environment: "TEST",
      sourceKind: "WALLET",
      accountName: "Monnify wallet",
      accountNumber: "8016722372",
      accountNumberSuffix: "2372",
      bankName: "Monnify",
      providerSourceId: "8016722372",
      currencyCode: "NGN",
    })
    expect(calls).toHaveLength(2)
  })

  test("a wallet these credentials do not own is REJECTED", async () => {
    const { provider } = monnify({ [WALLET_BALANCE]: () => refused("99", 400) })
    expect(await rejection(provider.verifySource())).toMatchObject({
      outcome: "UNKNOWN",
    })
    const other = monnify({ [WALLET_BALANCE]: () => refused("D01", 400) })
    expect(await rejection(other.provider.verifySource())).toMatchObject({
      outcome: "REJECTED",
      code: "WALLET_NOT_OWNED",
    })
  })

  test("a balance echoing another wallet is UNKNOWN", async () => {
    const { provider } = monnify({
      [WALLET_BALANCE]: walletBalance({ accountNumber: "1111111111" }),
    })
    expect(await rejection(provider.verifySource())).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test("an unallowlisted server IP is a stable REJECTED code", async () => {
    for (const status of [400, 403]) {
      const { provider, calls } = monnify({
        [WALLET_BALANCE]: () => refused("D06", status),
      })
      expect(await rejection(provider.verifySource())).toMatchObject({
        outcome: "REJECTED",
        code: "IP_NOT_ALLOWLISTED",
      })
      expect(calls).toHaveLength(2)
    }
  })

  test("invalid credentials are UNAUTHORIZED and never leak into errors", async () => {
    const { provider } = monnify(
      {},
      {
        login: () =>
          json(
            { requestSuccessful: false, responseCode: 99, responseMessage: "" },
            401,
          ),
      },
    )
    const error = await rejection(provider.verifySource())
    expect(error).toBeInstanceOf(ConnectedBankingError)
    expect(error).toMatchObject({
      outcome: "UNAUTHORIZED",
      provider: "MONNIFY",
    })
    const exposed = `${String(error)} ${error.stack} ${JSON.stringify(error)}`
    for (const secret of [
      credentials.apiKey,
      credentials.secretKey,
      credentials.contractCode,
    ])
      expect(exposed).not.toContain(secret)
  })

  test("refuses keys for the other environment before any call", () => {
    let called = false
    const fetch = mockFetch(async () => {
      called = true
      return json("")
    })
    expect(
      () => new MonnifyProvider(credentials, { environment: "LIVE", fetch }),
    ).toThrow(ConnectedBankingError)
    expect(called).toBe(false)
  })

  test("outages, timeouts and unreadable bodies are UNKNOWN", async () => {
    const outage = monnify({ [WALLET_BALANCE]: () => json("", 502) })
    expect(await rejection(outage.provider.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
    const garbage = monnify({ [WALLET_BALANCE]: () => json("not json") })
    expect(await rejection(garbage.provider.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
    const slow = new MonnifyProvider(credentials, {
      environment: "TEST",
      baseUrl: BASE,
      timeoutMs: 5,
      fetch: mockFetch(
        (_url, init) =>
          new Promise((_resolve, reject) =>
            init?.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason),
            ),
          ),
      ),
    })
    expect(await rejection(slow.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test("validates the account name lookup against the input", async () => {
    const route = "GET /api/v2/disbursements/account/validate"
    const good = monnify({
      [route]: () =>
        success({
          accountNumber: "0123456789",
          accountName: "AISHA YUSUF",
          bankCode: "058",
        }),
    })
    expect(
      await good.provider.nameEnquiry({
        bankCode: "058",
        accountNumber: "0123456789",
      }),
    ).toEqual({
      bankCode: "058",
      accountNumber: "0123456789",
      accountName: "AISHA YUSUF",
      lookupReference: null,
    })
    const bad = monnify({
      [route]: () =>
        success({
          accountNumber: "0123456780",
          accountName: "X",
          bankCode: "058",
        }),
    })
    expect(
      await rejection(
        bad.provider.nameEnquiry({
          bankCode: "058",
          accountNumber: "0123456789",
        }),
      ),
    ).toMatchObject({ outcome: "UNKNOWN" })
  })

  test("lists banks", async () => {
    const { provider } = monnify({
      "GET /api/v1/banks": () =>
        success([
          { name: "Access bank", code: "044", ussdTemplate: null },
          { name: "Kuda Microfinance Bank", code: "50211" },
        ]),
    })
    expect(await provider.listBanks()).toEqual([
      { code: "044", name: "Access bank" },
      { code: "50211", name: "Kuda Microfinance Bank" },
    ])
  })

  const transfer = {
    reference: "po20261116m1",
    amountMinor: BigInt(123450),
    bankCode: "058",
    accountNumber: "0123456789",
    accountName: "John Doe",
    narration: "Payment for services",
    lookupReference: null,
  }
  const SINGLE = "POST /api/v2/disbursements/single"
  const transferBody = (overrides: Record<string, unknown> = {}) =>
    `{"requestSuccessful":true,"responseMessage":"success","responseCode":"0","responseBody":${JSON.stringify(
      {
        reference: transfer.reference,
        status: "PENDING_AUTHORIZATION",
        totalFee: "10.75",
        destinationAccountNumber: "0123456789",
        destinationBankCode: "058",
        ...overrides,
      },
    ).replace(/^\{/, '{"amount":1234.50,')}}`

  test("submits the exact decimal amount from the wallet and maps OTP to provider authorization", async () => {
    const { provider, calls } = monnify({
      [SINGLE]: () => json(transferBody()),
    })
    expect(await provider.submitTransfer(transfer)).toEqual({
      reference: transfer.reference,
      providerReference: null,
      status: "AWAITING_PROVIDER_AUTHORIZATION",
      amountMinor: BigInt(123450),
      feeMinor: BigInt(1075),
      providerStatus: "PENDING_AUTHORIZATION",
    })
    const body =
      calls.find((c) => c.method === "POST" && c.path.includes("single"))
        ?.body ?? ""
    expect(body).toStartWith('{"amount":1234.50,')
    expect(JSON.parse(body)).toEqual({
      amount: 1234.5,
      reference: transfer.reference,
      narration: transfer.narration,
      destinationBankCode: "058",
      destinationAccountNumber: "0123456789",
      destinationAccountName: "John Doe",
      currency: "NGN",
      sourceAccountNumber: credentials.walletAccountNumber,
      async: true,
    })
  })

  test("a returned amount different from the request is UNKNOWN", async () => {
    const { provider } = monnify({
      [SINGLE]: () =>
        json(transferBody().replace('"amount":1234.50', '"amount":1234.51')),
    })
    expect(await rejection(provider.submitTransfer(transfer))).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test.each([
    ["D04", 400, "REJECTED", "INSUFFICIENT_FUNDS"],
    ["D05", 400, "UNKNOWN", "DUPLICATE_REFERENCE"],
    ["D07", 400, "REJECTED", "DUPLICATE_WINDOW"],
    ["D06", 400, "REJECTED", "IP_NOT_ALLOWLISTED"],
    ["99", 400, "UNKNOWN", "UNKNOWN"],
    ["X42", 200, "UNKNOWN", "UNKNOWN"],
    ["X42", 422, "REJECTED", "REJECTED"],
  ])(
    "maps transfer refusal %s (HTTP %d) to %s",
    async (code, status, outcome, errorCode) => {
      const { provider, calls } = monnify({
        [SINGLE]: () => refused(code, status),
      })
      expect(await rejection(provider.submitTransfer(transfer))).toMatchObject({
        outcome,
        code: errorCode,
      })
      expect(calls.filter((c) => c.path.includes("single"))).toHaveLength(1)
    },
  )

  test("never retries a write after a rejected token or network failure", async () => {
    const rejected = monnify({ [SINGLE]: () => json("", 401) })
    expect(
      await rejection(rejected.provider.submitTransfer(transfer)),
    ).toMatchObject({
      outcome: "UNAUTHORIZED",
    })
    expect(
      rejected.calls.filter((c) => c.path.includes("single")),
    ).toHaveLength(1)
    const broken = monnify({
      [SINGLE]: () => {
        throw new Error("ECONNRESET private payload")
      },
    })
    const error = await rejection(broken.provider.submitTransfer(transfer))
    expect(error).toMatchObject({ outcome: "UNKNOWN" })
    expect(String(error)).not.toContain("private")
    expect(broken.calls.filter((c) => c.path.includes("single"))).toHaveLength(
      1,
    )
  })

  const SUMMARY = "GET /api/v2/disbursements/single/summary"
  test.each([
    ["PENDING", "PENDING"],
    ["AWAITING_PROCESSING", "PENDING"],
    ["IN_PROGRESS", "PENDING"],
    ["PENDING_AUTHORIZATION", "AWAITING_PROVIDER_AUTHORIZATION"],
    ["OTP_EMAIL_DISPATCH_FAILED", "AWAITING_PROVIDER_AUTHORIZATION"],
    ["SUCCESS", "SUCCEEDED"],
    ["COMPLETED", "SUCCEEDED"],
    ["REVERSED", "REVERSED"],
    ["FAILED", "FAILED"],
    ["EXPIRED", "FAILED"],
  ])("maps transfer status %s to %s", async (providerStatus, status) => {
    const { provider, calls } = monnify({
      [SUMMARY]: () =>
        success({
          amount: 200,
          reference: transfer.reference,
          fee: 35,
          status: providerStatus,
          transactionReference: "MFDS20220731033133AABQGN",
          sourceAccountNumber: credentials.walletAccountNumber,
          currency: "NGN",
        }),
    })
    expect(await provider.queryTransfer(transfer.reference)).toEqual({
      reference: transfer.reference,
      providerReference: "MFDS20220731033133AABQGN",
      status: status as never,
      amountMinor: BigInt(20000),
      feeMinor: BigInt(3500),
      providerStatus,
    })
    expect(calls[1]?.path).toBe(
      `/api/v2/disbursements/single/summary?reference=${transfer.reference}`,
    )
  })

  test("documented not-found is NOT_FOUND; unknown status or wrong wallet is UNKNOWN", async () => {
    const missing = monnify({ [SUMMARY]: () => refused("D02", 404) })
    expect(
      await missing.provider.queryTransfer(transfer.reference),
    ).toMatchObject({
      status: "NOT_FOUND",
      amountMinor: null,
    })
    const strange = monnify({
      [SUMMARY]: () =>
        success({
          amount: 1,
          reference: transfer.reference,
          status: "MYSTERY",
        }),
    })
    expect(
      await rejection(strange.provider.queryTransfer(transfer.reference)),
    ).toMatchObject({
      outcome: "UNKNOWN",
    })
    const otherWallet = monnify({
      [SUMMARY]: () =>
        success({
          amount: 1,
          reference: transfer.reference,
          status: "SUCCESS",
          sourceAccountNumber: "1111111111",
        }),
    })
    expect(
      await rejection(otherWallet.provider.queryTransfer(transfer.reference)),
    ).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test("pages the wallet statement and keeps only posted entries", async () => {
    const from = new Date("2023-12-08T23:00:00Z")
    const to = new Date("2023-12-13T09:06:05Z")
    const STATEMENT = `GET /api/v1/disbursements/wallet/${credentials.walletAccountNumber}/statement`
    const entry = (ref: string, overrides: Record<string, unknown> = {}) => ({
      walletTransactionReference: ref,
      monnifyTransactionReference: `M_${ref}`,
      availableBalanceBefore: 630.0,
      availableBalanceAfter: 500.0,
      amount: 130.0,
      transactionDate: "2023-12-13T08:54:06.000+0000",
      transactionType: "DEBIT",
      narration: "Payout",
      status: "COMPLETED",
      ...overrides,
    })
    const { provider, calls } = monnify({
      [STATEMENT]: (call) =>
        call.path.includes("pageNo=0")
          ? success({
              content: [entry("A"), entry("B", { status: "FAILED" })],
              last: false,
            })
          : success({
              content: [
                entry("C", { transactionType: "CREDIT", amount: "0.01" }),
                entry("D", { transactionDate: "2023-12-13T09:06:05.001+0000" }),
              ],
              last: true,
            }),
    })
    const first = await provider.listTransactions({
      from,
      to,
      cursor: null,
      pageSize: 2,
    })
    expect(first.transactions).toEqual([
      {
        providerTransactionId: "A",
        direction: "DEBIT",
        amountMinor: BigInt(13000),
        currencyCode: "NGN",
        occurredAt: new Date("2023-12-13T08:54:06.000Z"),
        narration: "Payout",
        counterpartyName: null,
        counterpartyAccountSuffix: null,
        reference: "M_A",
        balanceAfterMinor: BigInt(50000),
      },
    ])
    expect(calls[1]?.path).toBe(
      `/api/v1/disbursements/wallet/8016722372/statement?startDate=${from.getTime()}&endDate=${to.getTime()}&enableTimeFilter=true&pageNo=0&pageSize=2`,
    )
    const second = await provider.listTransactions({
      from,
      to,
      cursor: first.nextCursor,
      pageSize: 2,
    })
    expect(
      second.transactions.map((t) => [t.direction, t.amountMinor]),
    ).toEqual([["CREDIT", BigInt(1)]])
    expect(second.nextCursor).toBeNull()
  })
})
