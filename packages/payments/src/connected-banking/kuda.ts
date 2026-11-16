/**
 * Kuda Business API adapter (KBP-05). Server-only transport for one merchant's
 * Kuda Business main account. Every call is a POST to the environment base URL
 * with `{ serviceType, requestRef, data }` and a bearer token from
 * `/Account/GetToken`. Amounts are kobo. Writes are never retried.
 * Desk research: docs/payments/connected-banking-adapter-notes.md.
 */
import {
  DEFAULT_TIMEOUT_MS,
  type Json,
  ZERO,
  auditStatus,
  clampPageSize,
  decodeCursor,
  encodeCursor,
  fail,
  field,
  isAccountNumber,
  isAmbiguousStatus,
  isBankCode,
  isTrue,
  koboFromKobo,
  object,
  optionalText,
  parseExactJson,
  providerDate,
  readReference,
  send,
  text,
  validateWindow,
} from "./provider-http"
import {
  type ConnectedBankingBalance,
  type ConnectedBankingBank,
  type ConnectedBankingEnvironment,
  ConnectedBankingError,
  type ConnectedBankingNameEnquiry,
  type ConnectedBankingProvider,
  type ConnectedBankingProviderOptions,
  type ConnectedBankingSourceIdentity,
  type ConnectedBankingTransaction,
  type ConnectedBankingTransactionPage,
  type ConnectedBankingTransferInput,
  type ConnectedBankingTransferQueryHint,
  type ConnectedBankingTransferResult,
  type ConnectedBankingTransferStatus,
  type KudaCredentials,
  accountNumberSuffix,
} from "./types"

export const KUDA_BASE_URLS: Record<ConnectedBankingEnvironment, string> = {
  TEST: "https://kuda-openapi-uat.kudabank.com/v2.1",
  LIVE: "https://kuda-openapi.kuda.com/v2.1",
}
/** Published Kuda bank code, used only to choose which TSQ route to try first. */
export const KUDA_BANK_CODE = "999129"
const KUDA_BANK_NAME = "Kuda Microfinance Bank"
/** Kuda returns zone-less timestamps; read them as Lagos time (WAT). */
const KUDA_OFFSET = "+01:00"
/** Used when the token carries no `exp` claim. */
const DEFAULT_TOKEN_TTL_MS = 10 * 60_000
const TOKEN_SKEW_MS = 60_000

type CallOptions = { write?: boolean; requestRef?: string }

const code = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? String(value)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "")
    : ""
const has = (codes: readonly string[], ...values: string[]) =>
  values.some((value) => value && codes.includes(value))

const AUTH_MESSAGE =
  /invalid (api ?key|credential|token)|unauthori[sz]ed|expired token/i

/** Submission codes that mean nothing moved (docs: response codes page). */
const SUBMIT_REJECTED = [
  "51",
  "insufficientbalance",
  "modelvalidationerror",
  "formaterror",
  "invalidamount",
  "nocheckaccount",
  "transactionpermission",
  "transactionnotpermitted",
  "securityviolation",
  "exceedscashlimit",
  "exceedswithdrawallimit",
  "pndontier0accounts",
  "cutoffinprogress",
]
const SUBMIT_PENDING = ["00", "2", "01", "pending", "processing"]

/** TRANSACTION_STATUS_QUERY codes (docs: response codes, TSQ tables). */
const TSQ_STATUS: Record<string, ConnectedBankingTransferStatus> = {
  "00": "SUCCEEDED",
  "2": "SUCCEEDED",
  successful: "SUCCEEDED",
  "-4": "REVERSED",
  k01: "REVERSED",
  failedandreversed: "REVERSED",
  transactionreversed: "REVERSED",
  "-2": "PENDING",
  failedandreversalpending: "PENDING",
  "-1": "FAILED",
  debitfailed: "FAILED",
  k06: "FAILED",
  failed: "FAILED",
  "01": "PENDING",
  pending: "PENDING",
  processing: "PENDING",
  manualconfirmationrequired: "PENDING",
  "91": "PENDING",
  k91: "PENDING",
  requesttimeout: "PENDING",
}
const TSQ_NOT_FOUND = ["-5", "k25", "25", "recordnotfound", "norecordfound"]

function decodeTokenExpiry(token: string): number | null {
  try {
    const payload = JSON.parse(
      Buffer.from(token.split(".")[1] ?? "", "base64url").toString(),
    )
    return typeof payload?.exp === "number" ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

export class KudaBusinessProvider implements ConnectedBankingProvider {
  readonly provider = "KUDA" as const
  readonly environment: ConnectedBankingEnvironment
  readonly #email: string
  readonly #apiKey: string
  readonly #account: string
  readonly #fetch: typeof fetch
  readonly #timeoutMs: number
  readonly #retryUnauthorizedRead: boolean
  readonly #baseUrl: string
  readonly #now: () => number
  #token: { value: string; expiresAt: number } | null = null
  #pendingToken: Promise<string> | null = null

  constructor(
    credentials: KudaCredentials,
    options: ConnectedBankingProviderOptions,
  ) {
    const email = credentials.email?.trim() ?? ""
    const apiKey = credentials.apiKey?.trim() ?? ""
    const account = credentials.mainAccountNumber?.trim() ?? ""
    if (
      credentials.provider !== "KUDA" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !apiKey ||
      !isAccountNumber(account)
    )
      fail("KUDA", "UNAUTHORIZED", "configure", "INVALID_CREDENTIALS_FORMAT")
    this.#email = email
    this.#apiKey = apiKey
    this.#account = account
    this.environment = options.environment
    this.#fetch = options.fetch ?? fetch
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.#retryUnauthorizedRead = options.retryUnauthorizedRead ?? true
    this.#baseUrl = (
      options.baseUrl ?? KUDA_BASE_URLS[options.environment]
    ).replace(/\/$/, "")
    this.#now = options.now ?? Date.now
  }

  async #accessToken(): Promise<string> {
    if (this.#token && this.#token.expiresAt > this.#now())
      return this.#token.value
    this.#pendingToken ??= this.#exchangeToken().finally(() => {
      this.#pendingToken = null
    })
    return this.#pendingToken
  }

  async #exchangeToken(): Promise<string> {
    const response = await send({
      fetch: this.#fetch,
      url: `${this.#baseUrl}/Account/GetToken`,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.#email, apiKey: this.#apiKey }),
      timeoutMs: this.#timeoutMs,
    })
    if (!response) return fail("KUDA", "UNKNOWN", "token")
    if ([400, 401, 403].includes(response.status))
      return fail("KUDA", "UNAUTHORIZED", "token")
    if (response.status < 200 || response.status > 299)
      return fail(
        "KUDA",
        isAmbiguousStatus(response.status) ? "UNKNOWN" : "REJECTED",
        "token",
      )
    // Documented as a raw JWT string; tolerate a JSON-quoted string or envelope.
    let token = response.text.trim()
    if (token.startsWith('"') || token.startsWith("{")) {
      try {
        const parsed: unknown = JSON.parse(token)
        if (typeof parsed === "string") token = parsed
        else {
          const envelope = object(parsed)
          const data = field(envelope, "data")
          if (typeof data === "string") token = data
          else if (
            field(envelope, "status") === false &&
            AUTH_MESSAGE.test(String(field(envelope, "message") ?? ""))
          )
            return fail("KUDA", "UNAUTHORIZED", "token")
          else return fail("KUDA", "UNKNOWN", "token")
        }
      } catch (error) {
        if (error instanceof ConnectedBankingError) throw error
        return fail("KUDA", "UNKNOWN", "token")
      }
    }
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token))
      return fail("KUDA", "UNKNOWN", "token")
    const now = this.#now()
    const exp = decodeTokenExpiry(token)
    const expiresAt = (exp ?? now + DEFAULT_TOKEN_TTL_MS) - TOKEN_SKEW_MS
    this.#token = expiresAt > now ? { value: token, expiresAt } : null
    return token
  }

  /** One service call. Reads refresh a rejected token once; writes never repeat. */
  async #call(
    serviceType: string,
    data: Json,
    options: CallOptions = {},
  ): Promise<Json> {
    const operation = serviceType.toLowerCase()
    const requestRef = options.requestRef ?? readReference("ewr")
    for (let attempt = 0; ; attempt++) {
      const token = await this.#accessToken()
      const response = await send({
        fetch: this.#fetch,
        url: this.#baseUrl,
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ serviceType, requestRef, data }),
        timeoutMs: this.#timeoutMs,
      })
      if (!response) return fail("KUDA", "UNKNOWN", operation)
      if (response.status === 401 || response.status === 403) {
        this.#token = null
        if (!options.write && this.#retryUnauthorizedRead && attempt === 0)
          continue
        return fail("KUDA", "UNAUTHORIZED", operation)
      }
      if (isAmbiguousStatus(response.status))
        return fail("KUDA", "UNKNOWN", operation)
      if (response.status < 200 || response.status > 299)
        return fail("KUDA", "REJECTED", operation)
      try {
        return object(parseExactJson(response.text))
      } catch {
        return fail("KUDA", "UNKNOWN", operation)
      }
    }
  }

  /** Reads: a `status: false` envelope is a definitive refusal. */
  async #read<T>(
    serviceType: string,
    data: Json,
    parse: (data: unknown, envelope: Json) => T,
  ): Promise<T> {
    const operation = serviceType.toLowerCase()
    const envelope = await this.#call(serviceType, data)
    if (!isTrue(field(envelope, "status")))
      return fail(
        "KUDA",
        AUTH_MESSAGE.test(String(field(envelope, "message") ?? ""))
          ? "UNAUTHORIZED"
          : "REJECTED",
        operation,
      )
    try {
      return parse(field(envelope, "data"), envelope)
    } catch {
      return fail("KUDA", "UNKNOWN", operation)
    }
  }

  async verifySource(): Promise<ConnectedBankingSourceIdentity> {
    // Balance proves the key reads money; history ties the key to the stated
    // account number. Name enquiry alone cannot prove that the key owns it.
    const [, owner, banks] = await Promise.all([
      this.readBalance(),
      this.#read(
        "ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS",
        { pageNumber: "1", pageSize: "1" },
        (data) => {
          const rows = field(object(data), "postingsHistory")
          if (!Array.isArray(rows)) throw new Error("Missing history")
          return rows.length
            ? text(field(object(rows[0]), "accountNumber"))
            : null
        },
      ),
      this.listBanks(),
    ])
    if (owner === null)
      return fail(
        "KUDA",
        "REJECTED",
        "verify_source",
        "SOURCE_OWNERSHIP_UNPROVEN",
      )
    if (owner !== this.#account)
      return fail(
        "KUDA",
        "REJECTED",
        "verify_source",
        "SOURCE_ACCOUNT_MISMATCH",
      )
    const bankCodes = new Set(
      banks
        .filter(
          ({ code, name }) =>
            isBankCode(code) &&
            /^kuda(?: (?:microfinance bank|mfb|bank))?(?: (?:ltd|limited)\.?)?$/i.test(
              name.replace(/\s+/g, " "),
            ),
        )
        .map(({ code }) => code),
    )
    const [bankCode] = bankCodes
    if (bankCodes.size !== 1 || !bankCode)
      return fail("KUDA", "UNKNOWN", "verify_source")
    const enquiry = await this.nameEnquiry({
      bankCode,
      accountNumber: this.#account,
    })
    return {
      provider: "KUDA",
      environment: this.environment,
      sourceKind: "MAIN_ACCOUNT",
      accountName: enquiry.accountName,
      accountNumber: this.#account,
      accountNumberSuffix: accountNumberSuffix(this.#account),
      bankName: KUDA_BANK_NAME,
      providerSourceId: this.#account,
      currencyCode: "NGN",
    }
  }

  readBalance(): Promise<ConnectedBankingBalance> {
    return this.#read("ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE", {}, (data) => {
      const row = object(data)
      return {
        availableMinor: koboFromKobo(field(row, "availableBalance")),
        ledgerMinor: koboFromKobo(field(row, "ledgerBalance")),
        withdrawableMinor: koboFromKobo(field(row, "withdrawableBalance")),
        currencyCode: "NGN",
        fetchedAt: new Date(this.#now()),
      }
    })
  }

  async listTransactions(input: {
    from: Date
    to: Date
    cursor: string | null
    pageSize: number
  }): Promise<ConnectedBankingTransactionPage> {
    validateWindow(input.from, input.to)
    const size = clampPageSize(input.pageSize)
    const query = { from: input.from.getTime(), to: input.to.getTime(), size }
    const page = decodeCursor(input.cursor, query, 1)
    const day = (date: Date) =>
      new Date(date.getTime() + 3_600_000).toISOString().slice(0, 10)
    return this.#read(
      "ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS",
      {
        pageNumber: String(page),
        pageSize: String(size),
        startDate: day(input.from),
        endDate: day(input.to),
      },
      (data) => {
        const body = object(data)
        const rows = field(body, "postingsHistory")
        if (!Array.isArray(rows) || rows.length > size)
          throw new Error("Invalid history page")
        const total = field(body, "totalRecordInStore")
        const more =
          typeof total === "string" && /^\d+$/.test(total)
            ? page * size < Number(total)
            : rows.length === size
        return {
          transactions: rows
            .map((row) => this.#transaction(object(row)))
            .filter(
              (row) =>
                row.occurredAt.getTime() >= query.from &&
                row.occurredAt.getTime() <= query.to,
            ),
          nextCursor:
            more && rows.length > 0
              ? encodeCursor({ ...query, page: page + 1 })
              : null,
        }
      },
    )
  }

  #transaction(row: Json): ConnectedBankingTransaction {
    if (field(row, "accountNumber") !== this.#account)
      throw new Error("Transaction account mismatch")
    const amountMinor = koboFromKobo(field(row, "amount"))
    if (amountMinor <= ZERO) throw new Error("Invalid transaction amount")
    const opening = field(row, "openingBalance")
    const after = field(row, "balanceAfter")
    const balanceAfterMinor = after == null ? null : koboFromKobo(after)
    const entry = String(field(row, "entryCode") ?? "").toUpperCase()
    let direction: ConnectedBankingTransaction["direction"]
    if (entry.startsWith("C")) direction = "CREDIT"
    else if (entry.startsWith("D")) direction = "DEBIT"
    else if (opening != null && balanceAfterMinor !== null) {
      const delta = balanceAfterMinor - koboFromKobo(opening)
      if (delta === amountMinor) direction = "CREDIT"
      else if (delta === -amountMinor) direction = "DEBIT"
      else throw new Error("Unknown transaction direction")
    } else throw new Error("Unknown transaction direction")
    const referenceNumber = optionalText(field(row, "referenceNumber"))
    const instrument = optionalText(field(row, "instrumentNumber"))
    const id =
      referenceNumber ?? (instrument ? `instrument:${instrument}` : null)
    if (!id) throw new Error("Missing transaction identity")
    return {
      providerTransactionId: id,
      direction,
      amountMinor,
      currencyCode: "NGN",
      occurredAt: providerDate(field(row, "realDate"), KUDA_OFFSET),
      narration: optionalText(field(row, "narration")),
      counterpartyName:
        direction === "CREDIT"
          ? optionalText(field(row, "senderName"))
          : (optionalText(field(row, "recipientName")) ??
            optionalText(field(row, "beneficiaryName"))),
      counterpartyAccountSuffix: null,
      reference: instrument,
      balanceAfterMinor,
    }
  }

  /** Check the exact posting reference supplied for the order. */
  findOrderCredit(
    reference: string,
  ): Promise<ConnectedBankingTransaction | null> {
    if (!/^[A-Za-z0-9|_:-]{1,100}$/.test(reference))
      throw new Error("Enter a valid Kuda posting reference.")
    return this.#read(
      "ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS",
      { pageNumber: "1", pageSize: "2", referenceNumber: reference },
      (data) => {
        const history = object(data)
        const rows = field(history, "postingsHistory")
        if (!Array.isArray(rows)) throw new Error("Missing history")
        if (rows.length === 0) return null
        const row = object(rows[0])
        const total = field(history, "totalRecordInStore")
        if (
          rows.length !== 1 ||
          (total != null && total !== "1") ||
          field(row, "referenceNumber") !== reference
        )
          throw new Error("Posting reference is not unique")
        const posting = this.#transaction(row)
        return posting.direction === "CREDIT" ? posting : null
      },
    )
  }

  listBanks(): Promise<ConnectedBankingBank[]> {
    return this.#read("BANK_LIST", {}, (data) => {
      const banks = field(object(data), "banks")
      if (!Array.isArray(banks)) throw new Error("Invalid bank list")
      return banks.map((item) => {
        const row = object(item)
        return {
          code: text(field(row, "bankCode")),
          name: text(field(row, "bankName")),
        }
      })
    })
  }

  nameEnquiry(input: {
    bankCode: string
    accountNumber: string
  }): Promise<ConnectedBankingNameEnquiry> {
    if (!isAccountNumber(input.accountNumber) || !isBankCode(input.bankCode))
      throw new Error("Enter a Nigerian bank and ten-digit account number.")
    return this.#read(
      "NAME_ENQUIRY",
      {
        beneficiaryAccountNumber: input.accountNumber,
        beneficiaryBankCode: input.bankCode,
      },
      (data) => {
        const row = object(data)
        const returnedAccount = field(row, "beneficiaryAccountNumber")
        const returnedBank = field(row, "beneficiaryBankCode")
        if (
          (returnedAccount != null &&
            returnedAccount !== input.accountNumber) ||
          (returnedBank != null && returnedBank !== input.bankCode)
        )
          throw new Error("Name enquiry mismatch")
        const session = optionalText(field(row, "sessionID"))
        return {
          bankCode: input.bankCode,
          accountNumber: input.accountNumber,
          accountName: text(field(row, "beneficiaryName")),
          lookupReference:
            session && session.toUpperCase() !== "NA" ? session : null,
        }
      },
    )
  }

  async submitTransfer(
    input: ConnectedBankingTransferInput,
  ): Promise<ConnectedBankingTransferResult> {
    const accountName = input.accountName.trim()
    const narration = input.narration.trim()
    if (
      !/^[A-Za-z0-9_-]{8,50}$/.test(input.reference) ||
      typeof input.amountMinor !== "bigint" ||
      input.amountMinor <= ZERO ||
      !isAccountNumber(input.accountNumber) ||
      !isBankCode(input.bankCode) ||
      !accountName ||
      accountName.length > 100 ||
      !narration ||
      narration.length > 100
    )
      throw new Error("Invalid transfer amount, recipient or reference.")
    const envelope = await this.#call(
      "SINGLE_FUND_TRANSFER",
      {
        beneficiaryAccount: input.accountNumber,
        beneficiaryBankCode: input.bankCode,
        beneficiaryName: accountName,
        clientAccountNumber: this.#account,
        amount: input.amountMinor.toString(),
        narration,
        ...(input.lookupReference
          ? { nameEnquirySessionID: input.lookupReference }
          : {}),
      },
      { write: true, requestRef: input.reference },
    )
    const responseCode = code(field(envelope, "responseCode"))
    const message = code(field(envelope, "message"))
    const echoed = optionalText(field(envelope, "requestReference"))
    if (echoed !== null && echoed !== input.reference)
      return fail(
        "KUDA",
        "UNKNOWN",
        "single_fund_transfer",
        "RESPONSE_MISMATCH",
      )
    if (has(SUBMIT_REJECTED, responseCode, message))
      return fail(
        "KUDA",
        "REJECTED",
        "single_fund_transfer",
        has(["51", "insufficientbalance"], responseCode, message)
          ? "INSUFFICIENT_FUNDS"
          : "PROVIDER_REFUSED",
      )
    if (has(["k26"], responseCode))
      return fail(
        "KUDA",
        "UNKNOWN",
        "single_fund_transfer",
        "DUPLICATE_REFERENCE",
      )
    // "00" is debit accepted, not beneficiary credit: confirm with the TSQ.
    if (isTrue(field(envelope, "status")) && has(SUBMIT_PENDING, responseCode))
      return {
        reference: input.reference,
        providerReference: optionalText(
          field(envelope, "transactionReference"),
        ),
        status: "PENDING",
        amountMinor: input.amountMinor,
        feeMinor: null,
        providerStatus: auditStatus(responseCode || "accepted"),
      }
    return fail("KUDA", "UNKNOWN", "single_fund_transfer")
  }

  async queryTransfer(
    reference: string,
    hint?: ConnectedBankingTransferQueryHint,
  ): Promise<ConnectedBankingTransferResult> {
    if (!/^[A-Za-z0-9_-]{8,50}$/.test(reference))
      throw new Error("Enter a valid transfer reference.")
    const thirdPartyFirst = hint?.bankCode !== KUDA_BANK_CODE
    // Bank codes can vary by environment. Only "not found" permits trying
    // the other read route with the same original transfer reference.
    for (const thirdParty of [thirdPartyFirst, !thirdPartyFirst]) {
      const result = await this.#statusQuery(reference, thirdParty)
      if (result) return result
    }
    return fail(
      "KUDA",
      "UNKNOWN",
      "transaction_status_query",
      "RECORD_NOT_FOUND",
    )
  }

  /** Returns null for Kuda's (non-definitive) record-not-found answer. */
  async #statusQuery(
    reference: string,
    isThirdPartyBankTransfer: boolean,
  ): Promise<ConnectedBankingTransferResult | null> {
    const envelope = await this.#call("TRANSACTION_STATUS_QUERY", {
      isThirdPartyBankTransfer,
      transactionRequestReference: reference,
    })
    const data = field(envelope, "data")
    const inner =
      data && typeof data === "object" && !Array.isArray(data)
        ? (data as Json)
        : {}
    const responseCode = code(
      field(envelope, "responseCode") ?? field(inner, "responseCode"),
    )
    const message = code(field(envelope, "message"))
    if (has(TSQ_NOT_FOUND, responseCode, message)) return null
    const status = TSQ_STATUS[responseCode]
    if (
      !status ||
      (status === "SUCCEEDED" && !isTrue(field(envelope, "status")))
    )
      return fail("KUDA", "UNKNOWN", "transaction_status_query")
    // A bank session ID is distinct from the transfer reference returned at
    // submission. Passing it here would make one payout's own IDs conflict.
    const transactionReference = optionalText(
      field(envelope, "transactionReference") ??
        field(inner, "transactionReference"),
    )
    return {
      reference,
      providerReference:
        transactionReference && transactionReference.toUpperCase() !== "NA"
          ? transactionReference
          : null,
      status,
      amountMinor: null,
      feeMinor: null,
      providerStatus: auditStatus(responseCode),
    }
  }
}
