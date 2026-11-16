/**
 * Monnify adapter (CBP-03). Server-only transport for one merchant's own
 * Monnify disbursement wallet. Monnify amounts are decimal naira; they are
 * converted to and from integer kobo by exact string arithmetic only.
 * Writes are never retried. Desk research:
 * docs/payments/connected-banking-adapter-notes.md.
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
  koboFromNaira,
  nairaFromKobo,
  object,
  optionalText,
  parseExactJson,
  providerDate,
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
  type ConnectedBankingTransferResult,
  type ConnectedBankingTransferStatus,
  type MonnifyCredentials,
  accountNumberSuffix,
} from "./types"

export const MONNIFY_BASE_URLS: Record<ConnectedBankingEnvironment, string> = {
  TEST: "https://sandbox.monnify.com",
  LIVE: "https://api.monnify.com",
}
const TOKEN_SKEW_MS = 60_000
const COLLECTION_REFERENCE = /^[A-Za-z0-9_-]{8,100}$/
const TRANSACTION_REFERENCE = /^[A-Za-z0-9|_:-]{1,160}$/

export type MonnifyOrderCollection = { transactionReference: string } & (
  | { status: "PENDING" | "FAILED" | "EXPIRED" | "REVERSED" }
  | {
      status: "PAID" | "PARTIALLY_PAID" | "OVERPAID"
      amountMinor: bigint
      paidAt: Date
    }
)

/** Single-transfer states (docs: single transfers, status reference). */
const TRANSFER_STATUS: Record<string, ConnectedBankingTransferStatus> = {
  PENDING: "PENDING",
  AWAITING_PROCESSING: "PENDING",
  IN_PROGRESS: "PENDING",
  PENDING_AUTHORIZATION: "AWAITING_PROVIDER_AUTHORIZATION",
  OTP_EMAIL_DISPATCH_FAILED: "AWAITING_PROVIDER_AUTHORIZATION",
  SUCCESS: "SUCCEEDED",
  COMPLETED: "SUCCEEDED",
  REVERSED: "REVERSED",
  FAILED: "FAILED",
  EXPIRED: "FAILED",
}

type Request = {
  operation: string
  method: "GET" | "POST"
  path: string
  body?: string
  write?: boolean
  /** Returned as null instead of failing (documented "not found"). */
  notFound?: boolean
}

export class MonnifyProvider implements ConnectedBankingProvider {
  readonly provider = "MONNIFY" as const
  readonly environment: ConnectedBankingEnvironment
  readonly #basic: string
  readonly #wallet: string
  readonly #contractCode: string
  readonly #fetch: typeof fetch
  readonly #timeoutMs: number
  readonly #retryUnauthorizedRead: boolean
  readonly #baseUrl: string
  readonly #now: () => number
  #token: { value: string; expiresAt: number } | null = null
  #pendingToken: Promise<string> | null = null

  constructor(
    credentials: MonnifyCredentials,
    options: ConnectedBankingProviderOptions,
  ) {
    const apiKey = credentials.apiKey?.trim() ?? ""
    const secretKey = credentials.secretKey?.trim() ?? ""
    const wallet = credentials.walletAccountNumber?.trim() ?? ""
    const contractCode = credentials.contractCode?.trim() ?? ""
    if (
      credentials.provider !== "MONNIFY" ||
      !apiKey ||
      !secretKey ||
      apiKey.includes(":") ||
      !/^[A-Za-z0-9_-]{4,64}$/.test(contractCode) ||
      !isAccountNumber(wallet)
    )
      fail("MONNIFY", "UNAUTHORIZED", "configure", "INVALID_CREDENTIALS_FORMAT")
    // Monnify keys carry their environment (public sandbox keys are MK_TEST_).
    if (
      (options.environment === "LIVE" && /^MK_TEST_/i.test(apiKey)) ||
      (options.environment === "TEST" && /^MK_PROD_/i.test(apiKey))
    )
      fail("MONNIFY", "REJECTED", "configure", "ENVIRONMENT_MISMATCH")
    this.#basic = Buffer.from(`${apiKey}:${secretKey}`).toString("base64")
    this.#wallet = wallet
    this.#contractCode = contractCode
    this.environment = options.environment
    this.#fetch = options.fetch ?? fetch
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.#retryUnauthorizedRead = options.retryUnauthorizedRead !== false
    this.#baseUrl = (
      options.baseUrl ?? MONNIFY_BASE_URLS[options.environment]
    ).replace(/\/$/, "")
    this.#now = options.now ?? Date.now
  }

  async #accessToken(): Promise<string> {
    if (this.#token && this.#token.expiresAt > this.#now())
      return this.#token.value
    this.#pendingToken ??= this.#login().finally(() => {
      this.#pendingToken = null
    })
    return this.#pendingToken
  }

  async #login(): Promise<string> {
    const response = await send({
      fetch: this.#fetch,
      url: `${this.#baseUrl}/api/v1/auth/login`,
      method: "POST",
      headers: { Authorization: `Basic ${this.#basic}` },
      timeoutMs: this.#timeoutMs,
    })
    if (!response) return fail("MONNIFY", "UNKNOWN", "login")
    if ([400, 401, 403].includes(response.status))
      return fail("MONNIFY", "UNAUTHORIZED", "login")
    if (isAmbiguousStatus(response.status))
      return fail("MONNIFY", "UNKNOWN", "login")
    let envelope: Json
    try {
      envelope = object(parseExactJson(response.text))
    } catch {
      return fail("MONNIFY", "UNKNOWN", "login")
    }
    if (response.status > 299 || !isTrue(envelope.requestSuccessful))
      return fail("MONNIFY", "UNAUTHORIZED", "login")
    try {
      const body = object(envelope.responseBody)
      const token = text(body.accessToken)
      const seconds = text(body.expiresIn)
      if (!/^\d{1,7}$/.test(seconds)) throw new Error("Invalid expiry")
      const now = this.#now()
      const expiresAt = now + Number(seconds) * 1000 - TOKEN_SKEW_MS
      this.#token = expiresAt > now ? { value: token, expiresAt } : null
      return token
    } catch {
      return fail("MONNIFY", "UNKNOWN", "login")
    }
  }

  /** One API call. Reads refresh a rejected token once; writes never repeat. */
  async #request(request: Request): Promise<unknown> {
    const { operation } = request
    for (let attempt = 0; ; attempt++) {
      const token = await this.#accessToken()
      const response = await send({
        fetch: this.#fetch,
        url: `${this.#baseUrl}${request.path}`,
        method: request.method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(request.body === undefined
            ? {}
            : { "Content-Type": "application/json" }),
        },
        body: request.body,
        timeoutMs: this.#timeoutMs,
      })
      if (!response) return fail("MONNIFY", "UNKNOWN", operation)
      let envelope: Json | null = null
      try {
        envelope = object(parseExactJson(response.text))
      } catch {
        envelope = null
      }
      const responseCode = String(envelope?.responseCode ?? "").toUpperCase()
      if (responseCode === "D06")
        return fail("MONNIFY", "REJECTED", operation, "IP_NOT_ALLOWLISTED")
      if (response.status === 401 || response.status === 403) {
        this.#token = null
        if (!request.write && this.#retryUnauthorizedRead && attempt === 0)
          continue
        return fail("MONNIFY", "UNAUTHORIZED", operation)
      }
      if (
        isAmbiguousStatus(response.status) ||
        (!envelope && response.status >= 200 && response.status <= 299)
      )
        return fail("MONNIFY", "UNKNOWN", operation)
      if (
        request.notFound &&
        (response.status === 404 || responseCode === "D02")
      )
        return null
      if (
        response.status >= 200 &&
        response.status <= 299 &&
        envelope &&
        isTrue(envelope.requestSuccessful)
      )
        return envelope.responseBody
      return this.#refusal(request, response.status, responseCode)
    }
  }

  /** Maps a refused call. Write refusals are definitive only when documented. */
  #refusal(request: Request, status: number, responseCode: string): never {
    const { operation } = request
    if (responseCode === "99") return fail("MONNIFY", "UNKNOWN", operation)
    if (!request.write) return fail("MONNIFY", "REJECTED", operation)
    if (responseCode === "D04")
      return fail("MONNIFY", "REJECTED", operation, "INSUFFICIENT_FUNDS")
    if (responseCode === "D05")
      return fail("MONNIFY", "UNKNOWN", operation, "DUPLICATE_REFERENCE")
    if (responseCode === "D07")
      return fail("MONNIFY", "REJECTED", operation, "DUPLICATE_WINDOW")
    if (["D01", "D03"].includes(responseCode))
      return fail("MONNIFY", "REJECTED", operation, "PROVIDER_REFUSED")
    // An HTTP 4xx refusal happened before processing; a 2xx refusal is unclear.
    return fail("MONNIFY", status >= 400 ? "REJECTED" : "UNKNOWN", operation)
  }

  async #parse<T>(request: Request, parse: (body: unknown) => T): Promise<T> {
    const body = await this.#request(request)
    try {
      return parse(body)
    } catch {
      return fail("MONNIFY", "UNKNOWN", request.operation)
    }
  }

  #balanceRequest(operation: string): Request {
    return {
      operation,
      method: "GET",
      path: `/api/v2/disbursements/wallet-balance?${new URLSearchParams({ accountNumber: this.#wallet })}`,
    }
  }

  #balance(body: unknown): ConnectedBankingBalance {
    const row = object(body)
    if (row.accountNumber != null && row.accountNumber !== this.#wallet)
      throw new Error("Wallet mismatch")
    if (row.currency != null && row.currency !== "NGN")
      throw new Error("Unexpected currency")
    return {
      availableMinor: koboFromNaira(row.availableBalance),
      ledgerMinor: koboFromNaira(row.ledgerBalance),
      withdrawableMinor: null,
      currencyCode: "NGN",
      fetchedAt: new Date(this.#now()),
    }
  }

  async verifySource(): Promise<ConnectedBankingSourceIdentity> {
    // Wallet verification relies on Monnify scoping this balance read to the
    // credentials. This does not verify the merchant's collection contract.
    try {
      await this.#parse(this.#balanceRequest("verify_source"), (body) =>
        this.#balance(body),
      )
    } catch (error) {
      if (
        error instanceof ConnectedBankingError &&
        error.outcome === "REJECTED" &&
        error.code === "REJECTED"
      )
        return fail("MONNIFY", "REJECTED", "verify_source", "WALLET_NOT_OWNED")
      throw error
    }
    return {
      provider: "MONNIFY",
      environment: this.environment,
      sourceKind: "WALLET",
      accountName: "Monnify wallet",
      accountNumber: this.#wallet,
      accountNumberSuffix: accountNumberSuffix(this.#wallet),
      bankName: "Monnify",
      providerSourceId: this.#wallet,
      currencyCode: "NGN",
    }
  }

  readBalance(): Promise<ConnectedBankingBalance> {
    return this.#parse(this.#balanceRequest("wallet_balance"), (body) =>
      this.#balance(body),
    )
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
    const page = decodeCursor(input.cursor, query, 0)
    const params = new URLSearchParams({
      startDate: String(query.from),
      endDate: String(query.to),
      enableTimeFilter: "true",
      pageNo: String(page),
      pageSize: String(size),
    })
    return this.#parse(
      {
        operation: "wallet_statement",
        method: "GET",
        path: `/api/v1/disbursements/wallet/${this.#wallet}/statement?${params}`,
      },
      (body) => {
        const row = object(body)
        const content = row.content
        if (!Array.isArray(content) || content.length > size)
          throw new Error("Invalid statement page")
        if (typeof row.last !== "boolean") throw new Error("Missing last flag")
        return {
          transactions: content
            .map((item) => object(item))
            // Only posted entries move the wallet balance.
            .filter(
              (item) =>
                item.status == null ||
                item.status === "COMPLETED" ||
                item.status === "SUCCESS",
            )
            .map((item) => this.#transaction(item))
            // Monnify's time filter operates on hour boundaries.
            .filter(
              (item) =>
                item.occurredAt.getTime() >= query.from &&
                item.occurredAt.getTime() <= query.to,
            ),
          nextCursor:
            row.last || content.length === 0
              ? null
              : encodeCursor({ ...query, page: page + 1 }),
        }
      },
    )
  }

  #transaction(row: Json): ConnectedBankingTransaction {
    const type = row.transactionType
    if (type !== "CREDIT" && type !== "DEBIT")
      throw new Error("Unknown transaction direction")
    const amountMinor = koboFromNaira(row.amount)
    if (amountMinor <= ZERO) throw new Error("Invalid transaction amount")
    return {
      providerTransactionId: text(row.walletTransactionReference),
      direction: type,
      amountMinor,
      currencyCode: "NGN",
      occurredAt: providerDate(row.transactionDate, "Z"),
      narration: optionalText(row.narration),
      counterpartyName: null,
      counterpartyAccountSuffix: null,
      reference: optionalText(row.monnifyTransactionReference),
      balanceAfterMinor:
        row.availableBalanceAfter == null
          ? null
          : koboFromNaira(row.availableBalanceAfter),
    }
  }

  listBanks(): Promise<ConnectedBankingBank[]> {
    return this.#parse(
      { operation: "banks", method: "GET", path: "/api/v1/banks" },
      (body) => {
        if (!Array.isArray(body)) throw new Error("Invalid bank list")
        return body.map((item) => {
          const row = object(item)
          return { code: text(row.code), name: text(row.name) }
        })
      },
    )
  }

  nameEnquiry(input: {
    bankCode: string
    accountNumber: string
  }): Promise<ConnectedBankingNameEnquiry> {
    if (!isAccountNumber(input.accountNumber) || !isBankCode(input.bankCode))
      throw new Error("Enter a Nigerian bank and ten-digit account number.")
    const params = new URLSearchParams({
      accountNumber: input.accountNumber,
      bankCode: input.bankCode,
    })
    return this.#parse(
      {
        operation: "account_validate",
        method: "GET",
        path: `/api/v2/disbursements/account/validate?${params}`,
      },
      (body) => {
        const row = object(body)
        if (
          row.accountNumber !== input.accountNumber ||
          (row.bankCode != null && row.bankCode !== input.bankCode)
        )
          throw new Error("Account validation mismatch")
        return {
          bankCode: input.bankCode,
          accountNumber: input.accountNumber,
          accountName: text(row.accountName),
          lookupReference: null,
        }
      },
    )
  }

  #transferResult(
    body: unknown,
    reference: string,
    expected?: ConnectedBankingTransferInput,
  ): ConnectedBankingTransferResult {
    const row = object(body)
    const providerStatus = text(row.status).toUpperCase()
    const status = TRANSFER_STATUS[providerStatus]
    if (!status) throw new Error("Unknown transfer status")
    const amountMinor = koboFromNaira(row.amount)
    const fee = row.totalFee ?? row.fee
    if (
      row.reference !== reference ||
      (row.currency != null && row.currency !== "NGN") ||
      (row.sourceAccountNumber != null &&
        row.sourceAccountNumber !== this.#wallet) ||
      (expected &&
        (amountMinor !== expected.amountMinor ||
          (row.destinationAccountNumber != null &&
            row.destinationAccountNumber !== expected.accountNumber) ||
          (row.destinationBankCode != null &&
            row.destinationBankCode !== expected.bankCode)))
    )
      throw new Error("Transfer mismatch")
    return {
      reference,
      providerReference: optionalText(row.transactionReference),
      status,
      amountMinor,
      feeMinor: fee == null ? null : koboFromNaira(fee),
      providerStatus: auditStatus(providerStatus),
    }
  }

  submitTransfer(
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
    // `amount` is spliced in as an exact decimal literal, never a float.
    const fields = JSON.stringify({
      reference: input.reference,
      narration,
      destinationBankCode: input.bankCode,
      destinationAccountNumber: input.accountNumber,
      destinationAccountName: accountName,
      currency: "NGN",
      sourceAccountNumber: this.#wallet,
      async: true,
    })
    const body = `{"amount":${nairaFromKobo(input.amountMinor)},${fields.slice(1)}`
    return this.#parse(
      {
        operation: "single_transfer",
        method: "POST",
        path: "/api/v2/disbursements/single",
        body,
        write: true,
      },
      (data) => this.#transferResult(data, input.reference, input),
    )
  }

  /** Authorizes the already-submitted transfer identified by its original reference. */
  authorizeTransfer(input: {
    reference: string
    authorizationCode: string
    amountMinor: bigint
    bankCode: string
    accountSuffix: string
  }): Promise<ConnectedBankingTransferResult> {
    if (
      !/^[A-Za-z0-9_-]{8,50}$/.test(input.reference) ||
      !/^\d{6}$/.test(input.authorizationCode) ||
      input.amountMinor <= ZERO ||
      !isBankCode(input.bankCode) ||
      !/^\d{4}$/.test(input.accountSuffix)
    )
      throw new Error("Invalid transfer authorization details.")
    return this.#parse(
      {
        operation: "single_transfer_authorization",
        method: "POST",
        path: "/api/v2/disbursements/single/validate-otp",
        body: JSON.stringify({
          reference: input.reference,
          authorizationCode: input.authorizationCode,
        }),
        write: true,
      },
      (data) => {
        const result = this.#transferResult(data, input.reference)
        const row = object(data)
        if (
          result.amountMinor !== input.amountMinor ||
          (row.destinationAccountNumber != null &&
            (typeof row.destinationAccountNumber !== "string" ||
              !isAccountNumber(row.destinationAccountNumber) ||
              !row.destinationAccountNumber.endsWith(input.accountSuffix))) ||
          (row.destinationBankCode != null &&
            row.destinationBankCode !== input.bankCode)
        )
          throw new Error("Transfer authorization mismatch")
        return result
      },
    )
  }

  initializeOrderCollection(input: {
    paymentReference: string
    amountMinor: bigint
    customerEmail: string
    customerName: string | null
    redirectUrl: string
  }): Promise<{ transactionReference: string; checkoutUrl: string }> {
    const redirect = new URL(input.redirectUrl)
    if (
      !COLLECTION_REFERENCE.test(input.paymentReference) ||
      input.amountMinor <= ZERO ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.customerEmail) ||
      input.customerEmail.length > 254 ||
      redirect.protocol !== "https:" ||
      redirect.username ||
      redirect.password
    )
      throw new Error("Invalid Monnify checkout details.")
    const fields = JSON.stringify({
      customerEmail: input.customerEmail,
      ...(input.customerName ? { customerName: input.customerName } : {}),
      paymentReference: input.paymentReference,
      paymentDescription: "Order payment",
      currencyCode: "NGN",
      contractCode: this.#contractCode,
      redirectUrl: redirect.href,
      paymentMethods: ["ACCOUNT_TRANSFER"],
    })
    return this.#parse(
      {
        operation: "initialize_order_collection",
        method: "POST",
        path: "/api/v1/merchant/transactions/init-transaction",
        body: `{"amount":${nairaFromKobo(input.amountMinor)},${fields.slice(1)}`,
        write: true,
      },
      (data) => {
        const row = object(data)
        const transactionReference = text(row.transactionReference)
        const checkout = new URL(text(row.checkoutUrl))
        const host =
          this.environment === "TEST"
            ? "sandbox.sdk.monnify.com"
            : "sdk.monnify.com"
        if (
          row.paymentReference !== input.paymentReference ||
          (row.amount != null &&
            koboFromNaira(row.amount) !== input.amountMinor) ||
          (row.contractCode != null &&
            row.contractCode !== this.#contractCode) ||
          !TRANSACTION_REFERENCE.test(transactionReference) ||
          checkout.origin !== `https://${host}` ||
          checkout.username ||
          checkout.password ||
          decodeURIComponent(checkout.pathname) !==
            `/checkout/${transactionReference}`
        )
          throw new Error("Monnify checkout did not match the request.")
        return { transactionReference, checkoutUrl: checkout.href }
      },
    )
  }

  queryOrderCollection(input: {
    paymentReference: string
    transactionReference?: string
  }): Promise<MonnifyOrderCollection> {
    if (
      !COLLECTION_REFERENCE.test(input.paymentReference) ||
      (input.transactionReference !== undefined &&
        !TRANSACTION_REFERENCE.test(input.transactionReference))
    )
      throw new Error("Invalid Monnify collection reference.")
    return this.#parse(
      {
        operation: "query_order_collection",
        method: "GET",
        path: `/api/v2/merchant/transactions/query?${new URLSearchParams({
          paymentReference: input.paymentReference,
        })}`,
      },
      (data) => {
        const row = object(data)
        const transactionReference = text(row.transactionReference)
        if (
          row.paymentReference !== input.paymentReference ||
          !TRANSACTION_REFERENCE.test(transactionReference) ||
          (input.transactionReference !== undefined &&
            transactionReference !== input.transactionReference) ||
          (row.contractCode != null && row.contractCode !== this.#contractCode)
        )
          throw new Error("Monnify collection identity changed.")
        const status = row.paymentStatus
        if (
          status === "PENDING" ||
          status === "FAILED" ||
          status === "EXPIRED" ||
          status === "REVERSED"
        )
          return { status, transactionReference }
        if (
          (status !== "PAID" &&
            status !== "PARTIALLY_PAID" &&
            status !== "OVERPAID") ||
          row.currencyCode !== "NGN" ||
          row.paymentMethod !== "ACCOUNT_TRANSFER"
        )
          throw new Error("Unexpected Monnify collection status.")
        return {
          status,
          transactionReference,
          amountMinor: koboFromNaira(row.amountPaid),
          paidAt: providerDate(row.paidOn, "+00:00"),
        }
      },
    )
  }

  async queryTransfer(
    reference: string,
  ): Promise<ConnectedBankingTransferResult> {
    if (!/^[A-Za-z0-9_-]{8,50}$/.test(reference))
      throw new Error("Enter a valid transfer reference.")
    const request: Request = {
      operation: "single_transfer_status",
      method: "GET",
      path: `/api/v2/disbursements/single/summary?${new URLSearchParams({ reference })}`,
      notFound: true,
    }
    const body = await this.#request(request)
    if (body === null)
      return {
        reference,
        providerReference: null,
        status: "NOT_FOUND",
        amountMinor: null,
        feeMinor: null,
        providerStatus: "NOT_FOUND",
      }
    try {
      return this.#transferResult(body, reference)
    } catch {
      return fail("MONNIFY", "UNKNOWN", request.operation)
    }
  }
}
