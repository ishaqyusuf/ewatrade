# Connected banking adapter notes (desk research)

**Status:** desk research from public provider documentation, read on
2026-11-16. This is **not** live or sandbox evidence. Nothing here was
exercised against Kuda or Monnify. KBP-01 and CBP-01 own the evidence packets.

Code: `packages/payments/src/connected-banking/` (`kuda.ts`, `monnify.ts`,
`webhooks.ts`, shared `provider-http.ts`), imported server-side from
`@ewatrade/payments/connected-banking`.

Shared adapter rules: 20s default timeout per request, `redirect: "error"`,
no logging, writes never retried, numbers parsed from the raw JSON text (no
float rounding), responses validated against inputs. Network failure, timeout,
unreadable body, HTTP 5xx/408/409/425/429 or a response mismatch is `UNKNOWN`.
HTTP 401/403 is `UNAUTHORIZED` (reads refresh the token once first; writes do
not). Other refusals are `REJECTED` unless a write refusal is ambiguous.

## Kuda Business API

Sources:
- Kuda Business API documentation (authoritative, linked from docs.kuda.com):
  https://kuda.notion.site/kuda-business-api-documentation, especially
  [Get Your API Key & Access Token](https://kuda.notion.site/Get-Your-API-Key-Access-Token-540fa935af55428db38050097043f919)
  and [Account Information](https://kuda.notion.site/Account-Information-cfd903dbdf1a465495c29a513113ebec)
- docs.kuda.com reference (account transactions, response codes, environments, going live):
  https://docs.kuda.com/doc-api/account-transactions,
  https://docs.kuda.com/docs/get-started/response-codes,
  https://docs.kuda.com/docs/get-started/environments,
  https://docs.kuda.com/docs/going-live
- Help centre: [request format](https://business-support.kuda.com/en/articles/15363773-kuda-business-api-request-format-and-environments),
  [authenticate](https://business-support.kuda.com/en/articles/15363774-how-to-authenticate-kuda-business-api-requests),
  [transfer](https://business-support.kuda.com/en/articles/15363775-making-a-transfer-with-the-kuda-business-api),
  [status query](https://business-support.kuda.com/en/articles/15363780-checking-transaction-status-and-recovering-pending-payments),
  [balances and transactions](https://business-support.kuda.com/en/articles/15363781-reading-balances-transactions-and-statements),
  [webhooks](https://business-support.kuda.com/en/articles/17245267-handling-kuda-business-api-webhooks),
  [testing and going live](https://business-support.kuda.com/en/articles/17245261-kuda-business-api-testing-and-going-live)

Base URLs: TEST `https://kuda-openapi-uat.kudabank.com/v2.1`, LIVE
`https://kuda-openapi.kuda.com/v2.1`. Every service is a `POST` to the base URL
with `{ serviceType, requestRef, data }` and `Authorization: Bearer <token>`.
Envelope: `status` (boolean), `message`, `data` (casing varies, read
case-insensitively). Amounts are **kobo**.

Auth: `POST {base}/Account/GetToken` with `{ email, apiKey }` returns a raw JWT
string. The lifetime is not documented ("expire after a set period"). The
adapter caches it until the JWT `exp` claim minus 60s, or 9 minutes when there
is no `exp`. Token endpoint 400/401/403 is `UNAUTHORIZED`.

Credentials: email + API key + **main account number** (added to
`KudaCredentials`). `SINGLE_FUND_TRANSFER` needs `clientAccountNumber`, and no
documented read returns the account number from the key.

| Operation | serviceType | Mapping |
| --- | --- | --- |
| Balance | `ADMIN_RETRIEVE_MAIN_ACCOUNT_BALANCE` | `availableBalance`/`ledgerBalance`/`withdrawableBalance` kobo |
| History | `ADMIN_MAIN_ACCOUNT_FILTERED_TRANSACTIONS` (`pageNumber`, `pageSize` strings, `startDate`/`endDate` `YYYY-MM-DD`) | `postingsHistory[]`: id `referenceNumber` (else `instrument:<instrumentNumber>`), `amount`, `balanceAfter`, `realDate`, `narration`, `instrumentNumber` as reference; direction from `entryCode` C/D, else balance delta; `totalRecordInStore` drives the next page |
| Banks | `BANK_LIST` | `data.banks[]` `bankCode`, `bankName` |
| Name enquiry | `NAME_ENQUIRY` (`beneficiaryAccountNumber`, `beneficiaryBankCode`) | `beneficiaryName`; `sessionID` (unless `NA`) becomes `lookupReference` |
| Transfer | `SINGLE_FUND_TRANSFER` (`beneficiaryAccount`, `beneficiaryBankCode`, `beneficiaryName`, `clientAccountNumber`, `amount` kobo string, `narration`, `nameEnquirySessionID`) | `requestRef` = EwaTrade reference; `transactionReference` is the provider reference |
| Status | `TRANSACTION_STATUS_QUERY` (`isThirdPartyBankTransfer`, `transactionRequestReference`) | `responseCode` (table below); no amount is returned |

verifySource (reads only): balance, a
one-row history read whose `accountNumber` must equal the stated main account
(`SOURCE_ACCOUNT_MISMATCH`; empty history fails closed as
`SOURCE_OWNERSHIP_UNPROVEN`), and the active environment's bank list. A
unique Kuda bank code from that list is used to look up the main account
name. The name lookup does not replace account ownership evidence.

Transfer submission: `00`/`2`/`01`/Pending/Processing returns `PENDING` (00
means debit accepted; beneficiary credit is confirmed by the status query).
`51`/InsufficientBalance is `REJECTED INSUFFICIENT_FUNDS`; documented
validation/permission/limit codes are `REJECTED PROVIDER_REFUSED`; `k26` is
`UNKNOWN DUPLICATE_REFERENCE`; `91`/`k91`, negative codes and anything else
are `UNKNOWN` (status-query before any retry, at least 2 minutes after submit).

Status query: `00`/`2` with `status: true` SUCCEEDED; `-4`, `k01` REVERSED;
`-1`, `k06` FAILED; `-2` (failed, reversal pending), `01`, Pending,
Processing, ManualConfirmationRequired, `91`/`k91` PENDING; `-5`/`k25`/`25`
RecordNotFound is **not** definitive per the help centre and is
`UNKNOWN RECORD_NOT_FOUND`. The bank-code hint chooses the first status
route. On not-found only, the adapter tries the other route using the same
original request reference. A returned `transactionReference` can match
the transfer reference from submission. The bank's session ID does not
occupy that field, so the two identifiers cannot conflict.

Webhooks: no signature. Custom headers `username` (plain) and `password`
(Base64 of the password only; not HTTP Basic), configured in Business API >
Settings > Webhooks. `verifyKudaWebhookCredentials` compares both in constant
time. Respond 200 within 10s; treat as a refresh hint.

## Monnify

Sources:
- [Single transfers](https://developers.monnify.com/docs/disbursements/single-transfers)
  (MFA/OTP, status reference, error codes, wallet balance)
- [Wallet statement](https://developers.monnify.com/docs/wallets/wallet-statement)
- [Webhooks](https://developers.monnify.com/docs/webhooks)
- [Webhook event types](https://developers.monnify.com/docs/webhooks/event-types)
- [API reference](https://developers.monnify.com/api) and its OpenAPI file
  https://developers.monnify.com/collection/monnify-collection.yml
  (`/api/v1/auth/login`, `/api/v1/banks`,
  `/api/v2/disbursements/account/validate`, `/api/v2/disbursements/wallet-balance`,
  `/api/v2/disbursements/single`, `/api/v2/disbursements/single/summary`)

Base URLs: TEST `https://sandbox.monnify.com`, LIVE `https://api.monnify.com`.
Envelope: `requestSuccessful`, `responseMessage`, `responseCode`,
`responseBody`. Amounts are **decimal naira** (JSON numbers or strings);
converted to kobo by exact decimal parsing, sent as an exact two-decimal JSON
literal. More than two non-zero decimals is refused as `UNKNOWN`.

Auth: `POST /api/v1/auth/login` with `Authorization: Basic base64(apiKey:secretKey)`
returns `accessToken` and `expiresIn` (seconds; example 3600). Cached for
`expiresIn` minus 60s. Login 400/401/403 or `requestSuccessful: false` is
`UNAUTHORIZED`. `MK_TEST_` keys used with LIVE (or `MK_PROD_` with TEST) are
refused before any call as `ENVIRONMENT_MISMATCH`.

| Operation | Endpoint | Mapping |
| --- | --- | --- |
| Balance / verify | `GET /api/v2/disbursements/wallet-balance?accountNumber=` | `availableBalance`, `ledgerBalance`; echoed `accountNumber` must match |
| Statement | `GET /api/v1/disbursements/wallet/{accountNumber}/statement?startDate&endDate` (epoch ms) `&enableTimeFilter=true&pageNo` (0-based) `&pageSize` | `content[]`: id `walletTransactionReference`, `transactionType` CREDIT/DEBIT, `amount`, `availableBalanceAfter`, `transactionDate` (`+0000`), `monnifyTransactionReference`; only `COMPLETED`/`SUCCESS`/no-status rows; `last` drives the next page |
| Banks | `GET /api/v1/banks` | `name`, `code` |
| Name enquiry | `GET /api/v2/disbursements/account/validate?accountNumber&bankCode` | `accountName`; echoed number/bank must match |
| Transfer | `POST /api/v2/disbursements/single` (`amount`, `reference`, `narration`, `destinationBankCode`, `destinationAccountNumber`, `destinationAccountName`, `currency`, `sourceAccountNumber` = wallet, `async: true`) | echoed reference, amount, destination must match; `totalFee` to kobo |
| Authorize submitted transfer | `POST /api/v2/disbursements/single/validate-otp` | same reference plus the six-digit authorization code; exact amount and matching destination echoes when present |
| Status | `GET /api/v2/disbursements/single/summary?reference=` | 404 or `D02` is `NOT_FOUND` (documented "Transfer not found"); `sourceAccountNumber` must be the wallet |

verifySource: one wallet-balance read for the stated wallet. A non-auth
refusal is `REJECTED WALLET_NOT_OWNED`. Identity uses `accountName`
"Monnify wallet" and `bankName` "Monnify" because no documented read returns
the main wallet's name or bank.

Status mapping: PENDING, AWAITING_PROCESSING, IN_PROGRESS → PENDING;
PENDING_AUTHORIZATION, OTP_EMAIL_DISPATCH_FAILED →
AWAITING_PROVIDER_AUTHORIZATION; SUCCESS, COMPLETED → SUCCEEDED; REVERSED →
REVERSED; FAILED, EXPIRED → FAILED; anything else `UNKNOWN`.

Write refusals: `D04` REJECTED INSUFFICIENT_FUNDS, `D05` UNKNOWN
DUPLICATE_REFERENCE (the stable reference was already used), `D07` REJECTED
DUPLICATE_WINDOW, `D01`/`D03` REJECTED, `D06` REJECTED IP_NOT_ALLOWLISTED (any
call), `99` UNKNOWN; other HTTP 4xx REJECTED, other 2xx refusals UNKNOWN.

Webhooks: `monnify-signature` = hex HMAC-SHA512 of the raw body with the client
secret (the secret key). Production only; sandbox notifications are unsigned.
Monnify also asks for allowlisting its webhook IP `35.242.133.146`.
`verifyMonnifyWebhookSignature` is tested against Monnify's published sample.
Monnify has separate Transaction Completion and Disbursement webhook settings.
EwaTrade's live disbursement URL appends `/disbursement` to the collection
webhook URL. A signed success, failure or reversal identifies an existing
payout on that exact connection version and prompts an authoritative status
read. Sandbox payouts use status checks and the existing recovery jobs.

Go-live: disbursements must be enabled on the merchant's Monnify account; live
disbursements only come from allowlisted static IPs (`D06` otherwise); MFA/OTP
is on by default in sandbox and live. The original approver enters the code
sent to the registered Monnify email on dashboard or mobile. The server
rechecks the saved payout and may forward the code once through the
separately gated authorization action. When Monnify cannot send the OTP,
operators use Monnify's provider flow to recover and check the same payout.

## Unverified until KBP-01 / CBP-01 sandbox evidence

Kuda:
- Token lifetime and whether the JWT carries `exp`; GetToken failure shape.
- Response casing and whether failures arrive as HTTP 200 with `status: false`
  or as HTTP 4xx; where `responseCode` appears for transfers and TSQ.
- Whether the named response codes (InsufficientBalance, etc.) arrive in
  `responseCode` or `message`.
- That history amounts and balances are integer kobo (docs mix `10000.00` and
  `6267.82` totals); a non-integer kobo value fails safely as `UNKNOWN`.
- History `accountNumber` is the owner's main account (ownership proof), and
  `entryCode` C/D gives direction; `referenceNumber` is stable and unique.
- `realDate` is Lagos time (zone-less); `startDate`/`endDate` inclusivity.
- Kuda's bank-list name and code in each environment. The published
  `999129` code only gives a first choice for the status route.
- `nameEnquirySessionID` required/accepted for intra-Kuda transfers.
- TSQ not-found semantics, reversal codes, and `isThirdPartyBankTransfer` need.
- Exact relationship among the submit/TSQ `transactionReference` and the
  statement posting/reference and instrument identifiers.
- Fees/VAT disclosure on transfers (adapter reports `feeMinor: null`).

Monnify:
- That wallet-balance refuses a wallet number the keys do not own, and that
  the contract code is bound to the wallet (no read tying them is documented;
  the adapter validates the contract code format only).
- `expiresIn` units (seconds), MK_PROD_ live key prefix.
- Error HTTP statuses for D-codes; `async: true` response shape.
- Sandbox OTP delivery and authorization for the same reference, including
  failure and expiry, plus the subsequent status transition.
- Wallet statement status values, transaction references, payout fee and
  reversal rows, and whether pending settlement appears.
- Main wallet account name/bank for display.
- Hosted checkout, exact collection reference/status and separation of
  collection from wallet or bank settlement.
