import { describe, expect, test } from "bun:test"
import { KudaBusinessProvider } from "./kuda"
import { ConnectedBankingError } from "./types"

const credentials = {
  provider: "KUDA" as const,
  email: "owner@example.test",
  apiKey: "kuda-secret-api-key-123",
  mainAccountNumber: "3020806687",
}
const BASE = "https://kuda.test/v2.1"

function mockFetch(
  handler: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>,
): typeof fetch {
  return Object.assign(handler, { preconnect: () => {} })
}
const jwt = (expSeconds?: number) =>
  [
    "eyJhbGciOiJIUzI1NiJ9",
    Buffer.from(
      JSON.stringify(
        expSeconds === undefined ? { sub: "t" } : { exp: expSeconds },
      ),
    ).toString("base64url"),
    "c2lnbmF0dXJl",
  ].join(".")
const ok = (data: unknown, extra: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      status: true,
      message: "Request successful.",
      data,
      ...extra,
    }),
  )
const raw = (body: string, status = 200) => new Response(body, { status })

type Call = {
  url: string
  serviceType?: string
  requestRef?: string
  data?: Record<string, unknown>
  auth?: string
}

/** Routes Kuda calls by serviceType; GetToken returns a fresh JWT. */
function kuda(
  services: Record<string, (call: Call) => Response | Promise<Response>>,
  options: { token?: () => Response; now?: () => number } = {},
) {
  const calls: Call[] = []
  const fetch = mockFetch(async (url, init) => {
    expect(init?.redirect).toBe("error")
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    const auth = (init?.headers as Record<string, string>).Authorization
    if (String(url).endsWith("/Account/GetToken")) {
      calls.push({ url: String(url) })
      return options.token?.() ?? raw(jwt(Math.floor(Date.now() / 1000) + 3600))
    }
    const body = JSON.parse(String(init?.body))
    const call = { url: String(url), ...body, auth }
    calls.push(call)
    const handler = services[body.serviceType]
    if (!handler) throw new Error(`unexpected ${body.serviceType}`)
    return handler(call)
  })
  const provider = new KudaBusinessProvider(credentials, {
    environment: "TEST",
    baseUrl: BASE,
    fetch,
    timeoutMs: 1_000,
    now: options.now,
  })
  return {
    provider,
    calls,
    tokenCalls: () => calls.filter((c) => !c.serviceType).length,
  }
}

const balance = () =>
  ok({
    ledgerBalance: 800000,
    availableBalance: 750000.0,
    withdrawableBalance: 700000,
  })
const posting = (overrides: Record<string, unknown> = {}) => ({
  entryCode: "C340-04",
  referenceNumber: "231115297705",
  accountNumber: credentials.mainAccountNumber,
  realDate: "2023-11-11T09:57:41.5166667",
  amount: 5180000,
  openingBalance: 490000,
  balanceAfter: 5670000,
  narration: "Inflow",
  instrumentNumber: "ITR-15ce4b23",
  senderName: "Aisha Yusuf",
  ...overrides,
})
const history = (rows: unknown[], total?: number) =>
  ok({
    postingsHistory: rows,
    statusCode: "k00",
    ...(total === undefined ? {} : { totalRecordInStore: total }),
  })
const enquiry = (call: Call) =>
  ok({
    beneficiaryAccountNumber: call.data?.beneficiaryAccountNumber,
    beneficiaryName: "Funmi Group",
    beneficiaryBankCode: call.data?.beneficiaryBankCode,
    sessionID: "NA",
  })
const uatBankList = () =>
  ok({ banks: [{ bankCode: "123456", bankName: "Kuda Microfinance Bank" }] })

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error("expected rejection")
    },
    (error: unknown) => error as ConnectedBankingError,
  )

describe("Kuda Business adapter", () => {
  test("caches the access token until shortly before its JWT expiry", async () => {
    let now = 1_800_000_000_000
    const { provider, tokenCalls } = kuda(
      { ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance },
      { now: () => now, token: () => raw(jwt(now / 1000 + 600)) },
    )
    await provider.readBalance()
    await provider.readBalance()
    expect(tokenCalls()).toBe(1)
    now += 540_001 // inside the 60s skew before exp
    await provider.readBalance()
    expect(tokenCalls()).toBe(2)
  })

  test("uses a bounded default lifetime when the token has no exp claim", async () => {
    let now = 1_800_000_000_000
    const { provider, tokenCalls } = kuda(
      { ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance },
      { now: () => now, token: () => raw(jwt()) },
    )
    await provider.readBalance()
    now += 8 * 60_000
    await provider.readBalance()
    expect(tokenCalls()).toBe(1)
    now += 2 * 60_000
    await provider.readBalance()
    expect(tokenCalls()).toBe(2)
  })

  test("reads balances as exact kobo bigints", async () => {
    const { provider, calls } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance,
    })
    expect(await provider.readBalance()).toMatchObject({
      availableMinor: BigInt(750000),
      ledgerMinor: BigInt(800000),
      withdrawableMinor: BigInt(700000),
      currencyCode: "NGN",
    })
    expect(calls[1]).toMatchObject({ url: BASE, data: {} })
    expect(calls[1]?.auth).toStartWith("Bearer ")
  })

  test("refuses a balance with a sub-kobo fraction (unit mismatch) as UNKNOWN", async () => {
    const { provider } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: () =>
        ok({
          ledgerBalance: 6267.82,
          availableBalance: 6267.82,
          withdrawableBalance: 1,
        }),
    })
    expect(await rejection(provider.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test("verifies the main account with reads only and one token exchange", async () => {
    const { provider, calls, tokenCalls } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance,
      ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: () => history([posting()]),
      BANK_LIST: uatBankList,
      NAME_ENQUIRY: enquiry,
    })
    expect(await provider.verifySource()).toEqual({
      provider: "KUDA",
      environment: "TEST",
      sourceKind: "MAIN_ACCOUNT",
      accountName: "Funmi Group",
      accountNumber: "3020806687",
      accountNumberSuffix: "6687",
      bankName: "Kuda Microfinance Bank",
      providerSourceId: "3020806687",
      currencyCode: "NGN",
    })
    expect(tokenCalls()).toBe(1)
    expect(
      calls
        .map((c) => c.serviceType)
        .filter(Boolean)
        .sort(),
    ).toEqual([
      "ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS",
      "ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE",
      "BANK_LIST",
      "NAME_ENQUIRY",
    ])
    expect(calls.find((c) => c.serviceType === "NAME_ENQUIRY")?.data).toEqual({
      beneficiaryAccountNumber: "3020806687",
      beneficiaryBankCode: "123456",
    })
  })

  test("refuses a stated account number the key does not operate", async () => {
    const { provider } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance,
      ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: () =>
        history([posting({ accountNumber: "2111155641" })]),
      BANK_LIST: uatBankList,
    })
    expect(await rejection(provider.verifySource())).toMatchObject({
      outcome: "REJECTED",
      code: "SOURCE_ACCOUNT_MISMATCH",
    })
  })

  test("fails closed when ownership cannot be proven from history", async () => {
    const { provider } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: balance,
      ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: () => history([]),
      BANK_LIST: uatBankList,
    })
    expect(await rejection(provider.verifySource())).toMatchObject({
      outcome: "REJECTED",
      code: "SOURCE_OWNERSHIP_UNPROVEN",
    })
  })

  test("invalid credentials are UNAUTHORIZED and never leak into errors", async () => {
    const { provider } = kuda(
      {},
      { token: () => raw("Invalid credentials", 401) },
    )
    const error = await rejection(provider.verifySource())
    expect(error).toBeInstanceOf(ConnectedBankingError)
    expect(error).toMatchObject({ outcome: "UNAUTHORIZED", provider: "KUDA" })
    const exposed = `${String(error)} ${error.stack} ${JSON.stringify(error)}`
    expect(exposed).not.toContain(credentials.apiKey)
    expect(exposed).not.toContain(credentials.email)
  })

  test("refuses malformed credentials before any network call", () => {
    expect(
      () =>
        new KudaBusinessProvider(
          { ...credentials, mainAccountNumber: "12" },
          { environment: "TEST", fetch: mockFetch(async () => raw("")) },
        ),
    ).toThrow(ConnectedBankingError)
  })

  test("provider outages, timeouts and bad bodies are UNKNOWN", async () => {
    const outage = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: () => raw("down", 503),
    })
    expect(await rejection(outage.provider.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
    const garbage = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: () => raw("<html>"),
    })
    expect(await rejection(garbage.provider.readBalance())).toMatchObject({
      outcome: "UNKNOWN",
    })
    const slow = new KudaBusinessProvider(credentials, {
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

  test("a rejected token is refreshed once for reads", async () => {
    let first = true
    const { provider, tokenCalls } = kuda({
      ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE: () => {
        if (first) {
          first = false
          return raw("", 401)
        }
        return balance()
      },
    })
    expect((await provider.readBalance()).availableMinor).toBe(BigInt(750000))
    expect(tokenCalls()).toBe(2)
  })

  test("name enquiry refuses a response for a different account as UNKNOWN", async () => {
    const { provider } = kuda({
      NAME_ENQUIRY: () =>
        ok({
          beneficiaryAccountNumber: "0000000000",
          beneficiaryName: "Other",
          sessionID: "S1",
        }),
    })
    expect(
      await rejection(
        provider.nameEnquiry({ bankCode: "058", accountNumber: "0123456789" }),
      ),
    ).toMatchObject({ outcome: "UNKNOWN" })
  })

  const transfer = {
    reference: "po20261116a1",
    amountMinor: BigInt(500000),
    bankCode: "058",
    accountNumber: "0123456789",
    accountName: "AISHA YUSUF",
    narration: "Supplier payment",
    lookupReference: "090405240319",
  }

  test("submits once with the stable reference and kobo string amount", async () => {
    const { provider, calls } = kuda({
      SINGLE_FUND_TRANSFER: () =>
        raw(
          JSON.stringify({
            RequestReference: transfer.reference,
            TransactionReference: "xqwerttyy",
            ResponseCode: "00",
            Status: true,
            Message: "Transaction Successful.",
            Data: null,
          }),
        ),
    })
    expect(await provider.submitTransfer(transfer)).toEqual({
      reference: transfer.reference,
      providerReference: "xqwerttyy",
      status: "PENDING",
      amountMinor: BigInt(500000),
      feeMinor: null,
      providerStatus: "00",
    })
    const call = calls.find((c) => c.serviceType === "SINGLE_FUND_TRANSFER")
    expect(call?.requestRef).toBe(transfer.reference)
    expect(call?.data).toEqual({
      beneficiaryAccount: "0123456789",
      beneficiaryBankCode: "058",
      beneficiaryName: "AISHA YUSUF",
      clientAccountNumber: credentials.mainAccountNumber,
      amount: "500000",
      narration: "Supplier payment",
      nameEnquirySessionID: "090405240319",
    })
  })

  test.each([
    [{ responseCode: "k26", status: false }, "UNKNOWN", "DUPLICATE_REFERENCE"],
    [{ responseCode: "k91", status: false }, "UNKNOWN", "UNKNOWN"],
    [{ responseCode: "-2", status: false }, "UNKNOWN", "UNKNOWN"],
    [{ responseCode: "51", status: false }, "REJECTED", "INSUFFICIENT_FUNDS"],
    [
      { message: "InsufficientBalance", status: false },
      "REJECTED",
      "INSUFFICIENT_FUNDS",
    ],
    [
      { responseCode: "ModelValidationError", status: false },
      "REJECTED",
      "PROVIDER_REFUSED",
    ],
    [
      { responseCode: "00", status: true, requestReference: "someoneelse1" },
      "UNKNOWN",
      "RESPONSE_MISMATCH",
    ],
  ])("maps transfer response %j to %s", async (response, outcome, code) => {
    const { provider, calls } = kuda({
      SINGLE_FUND_TRANSFER: () =>
        raw(JSON.stringify({ data: null, ...response })),
    })
    expect(await rejection(provider.submitTransfer(transfer))).toMatchObject({
      outcome,
      code,
    })
    expect(
      calls.filter((c) => c.serviceType === "SINGLE_FUND_TRANSFER"),
    ).toHaveLength(1)
  })

  test("never retries a write, even on a rejected token or network failure", async () => {
    const rejected = kuda({ SINGLE_FUND_TRANSFER: () => raw("", 401) })
    expect(
      await rejection(rejected.provider.submitTransfer(transfer)),
    ).toMatchObject({
      outcome: "UNAUTHORIZED",
    })
    expect(rejected.calls.filter((c) => c.serviceType)).toHaveLength(1)
    const broken = kuda({
      SINGLE_FUND_TRANSFER: () => {
        throw new Error("socket hang up with private data")
      },
    })
    const error = await rejection(broken.provider.submitTransfer(transfer))
    expect(error).toMatchObject({ outcome: "UNKNOWN" })
    expect(String(error)).not.toContain("private")
    expect(broken.calls.filter((c) => c.serviceType)).toHaveLength(1)
  })

  test.each([
    ["00", true, "SUCCEEDED"],
    ["-4", false, "REVERSED"],
    ["k01", false, "REVERSED"],
    ["-2", false, "PENDING"],
    ["-1", false, "FAILED"],
    ["k06", false, "FAILED"],
    ["01", true, "PENDING"],
    ["k91", false, "PENDING"],
    ["ManualConfirmationRequired", false, "PENDING"],
  ])(
    "maps status query code %s to %s",
    async (responseCode, status, expected) => {
      const { provider, calls } = kuda({
        TRANSACTION_STATUS_QUERY: () =>
          raw(
            JSON.stringify({
              responseCode,
              sessionID: "240319490045",
              status,
              message: "x",
              Data: null,
            }),
          ),
      })
      expect(
        await provider.queryTransfer("po20261116a1", { bankCode: "058" }),
      ).toEqual({
        reference: "po20261116a1",
        providerReference: null,
        status: expected as never,
        amountMinor: null,
        feeMinor: null,
        providerStatus: responseCode.toLowerCase(),
      })
      expect(calls.find((c) => c.serviceType)?.data).toEqual({
        isThirdPartyBankTransfer: true,
        transactionRequestReference: "po20261116a1",
      })
    },
  )

  test("a success code without a successful envelope is UNKNOWN", async () => {
    const { provider } = kuda({
      TRANSACTION_STATUS_QUERY: () =>
        raw(JSON.stringify({ responseCode: "00", status: false })),
    })
    expect(
      await rejection(
        provider.queryTransfer("po20261116a1", { bankCode: "058" }),
      ),
    ).toMatchObject({
      outcome: "UNKNOWN",
    })
  })

  test("record-not-found is not treated as definitive", async () => {
    const { provider, calls } = kuda({
      TRANSACTION_STATUS_QUERY: () =>
        raw(JSON.stringify({ responseCode: "k25", status: false })),
    })
    expect(
      await rejection(provider.queryTransfer("po20261116a1")),
    ).toMatchObject({
      outcome: "UNKNOWN",
      code: "RECORD_NOT_FOUND",
    })
    expect(
      calls
        .filter((c) => c.serviceType)
        .map((c) => c.data?.isThirdPartyBankTransfer),
    ).toEqual([true, false])
  })

  test("pages history with an opaque cursor and exact kobo amounts", async () => {
    const from = new Date("2023-11-01T00:00:00Z")
    const to = new Date("2023-11-30T23:59:59Z")
    const { provider, calls } = kuda({
      ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: (call) =>
        call.data?.pageNumber === "1"
          ? history(
              [
                posting(),
                posting({
                  entryCode: "D",
                  referenceNumber: "240426434577",
                  amount: "10000.00",
                  openingBalance: 5670000,
                  balanceAfter: 5660000,
                  recipientName: "Supplier Ltd",
                }),
              ],
              3,
            )
          : history([posting({ entryCode: "", referenceNumber: "3" })], 3),
    })
    const first = await provider.listTransactions({
      from,
      to,
      cursor: null,
      pageSize: 2,
    })
    expect(
      first.transactions.map((t) => [
        t.providerTransactionId,
        t.direction,
        t.amountMinor,
      ]),
    ).toEqual([
      ["231115297705", "CREDIT", BigInt(5180000)],
      ["240426434577", "DEBIT", BigInt(10000)],
    ])
    expect(first.transactions[0]?.occurredAt.toISOString()).toBe(
      "2023-11-11T08:57:41.516Z",
    )
    expect(first.transactions[1]?.counterpartyName).toBe("Supplier Ltd")
    expect(first.nextCursor).not.toBeNull()
    expect(calls.find((c) => c.serviceType)?.data).toEqual({
      pageNumber: "1",
      pageSize: "2",
      startDate: "2023-11-01",
      endDate: "2023-12-01",
    })
    const second = await provider.listTransactions({
      from,
      to,
      cursor: first.nextCursor,
      pageSize: 2,
    })
    expect(second.transactions[0]?.direction).toBe("CREDIT")
    expect(second.nextCursor).toBeNull()
    await expect(
      provider.listTransactions({
        from,
        to: new Date(),
        cursor: first.nextCursor,
        pageSize: 2,
      }),
    ).rejects.toThrow("different query")
  })

  test("bounds the page size", async () => {
    const { provider, calls } = kuda({
      ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: () => history([]),
    })
    await provider.listTransactions({
      from: new Date("2023-11-01T00:00:00Z"),
      to: new Date("2023-11-02T00:00:00Z"),
      cursor: null,
      pageSize: 10_000,
    })
    expect(calls.find((c) => c.serviceType)?.data?.pageSize).toBe("100")
  })

  test.each(["2111155641", undefined])(
    "refuses a history page containing a posting for account %s",
    async (accountNumber) => {
      const { provider } = kuda({
        ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS: () =>
          history([posting(), posting({ accountNumber })]),
      })
      const result = provider.listTransactions({
        from: new Date("2023-11-01T00:00:00Z"),
        to: new Date("2023-11-30T23:59:59Z"),
        cursor: null,
        pageSize: 2,
      })
      expect(await rejection(result)).toMatchObject({ outcome: "UNKNOWN" })
    },
  )
})
