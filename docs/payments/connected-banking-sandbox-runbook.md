# Kuda and Monnify sandbox acceptance

Testing is paused at the owner's request. Use this runbook after the owner
resumes verification and the provider credentials are available.

## What the sandbox needs

| Provider | Access and data |
| --- | --- |
| Kuda | Business API Test Mode key, the business email, and the Test Mode main account number. The account needs transaction history for ownership verification. Arrange a supported test recipient and obtain the account-specific test fee or ceiling evidence. Kuda's joint UAT is a later go-live step. |
| Monnify | Sandbox API key, secret key, contract code, and the disbursement wallet account number. Confirm the wallet has test funds, disbursements are enabled, and the person approving can receive the provider OTP if required. Use a supported test recipient. |

[Kuda Business API testing and go-live](https://business-support.kuda.com/en/articles/17245261-kuda-business-api-testing-and-going-live) · [Monnify single transfers](https://developers.monnify.com/docs/disbursements/single-transfers)

## EwaTrade setup

1. Pick one isolated, named test workspace with an Owner and a current Admin
   for permission cases. Use a regular workspace in the local development or
   Preview target. EwaTrade's QA-classified workspace and QA sessions
   intentionally cannot make provider calls. Use a regular personal session
   for credentials, payout approval and provider authorization.
2. Use an API and dashboard from the same candidate. For Vercel Preview,
   `APP_ENV`, `DEV_PROFILE` and `VERCEL_ENV` each identify `preview`.
   The API accepts provider TEST credentials in the test runtime. Configure
   the dedicated `CONNECTED_BANKING_VAULT_KEY_ID`, 32-byte base64
   `CONNECTED_BANKING_VAULT_KEY` and 32-byte base64
   `CONNECTED_BANKING_FINGERPRINT_KEY` there through the approved secret
   path. Use the existing Trigger configuration with its API address and
   internal service key pointed at the same environment.
3. Put just the named workspace in `CONNECTED_BANKING_PILOT_TENANT_IDS`.
   Connect through Dashboard Bank Accounts, or Settings → General for a
   banking-only workspace. Enter credentials and Monnify
   OTPs directly in the protected form. Keep them out of notes, tickets,
   screenshots and chat.
4. For each provider, use `<PROVIDER>:TEST:payment_confirmation` for
   verified collections and `<PROVIDER>:TEST:payouts` for transfers in
   `CONNECTED_BANKING_APPROVED_CAPABILITIES`. Monnify OTP in EwaTrade also
   needs `MONNIFY:TEST:payout_provider_authorization`. Enable only the
   approved test operations for that workspace.
5. For payout approval, set `CONNECTED_BANKING_PAYOUT_APPROVED_TARIFFS`
   to an audited test fee rule for the exact connection version and recipient
   bank. A rule contains `tenantId`, `connectionId`, `connectionVersion`,
   `provider`, `environment`, `bankCode`, `minimumAmountMinor`,
   `maximumAmountMinor`, `maximumFeeMinor`, `expiresAt` and `evidenceId`.
   Monetary values are whole kobo strings. Use the provider's tested figure
   or approved ceiling. The owner opens the business payout control after
   reviewing the bounds.

## Evidence to capture after testing resumes

| Sequence | Evidence |
| --- | --- |
| Connection and activity | Verified and masked identity, correct balance, credit and debit from outside EwaTrade, stable amount/date/reference, paging, key replacement and disabled access. |
| Order and service payments | Exact partial and full examples, pending recovery, duplicate consumption refusal, and an unchanged order for wrong amount, stale scope or ambiguous evidence. For Monnify sandbox, use the authoritative status check. |
| Interrupted setup and checkout | Interrupt a connection before verification and retry the exact source. Confirm the pending row has no submitted credential envelope. Simulate a lost Monnify checkout response and resolve its original merchant reference through the status check without a second initialization. |
| Payout and recovery | Review and personal approval of the exact amount, one provider submission, booked debit, reconciliation after a missed response, and terminal status after reopening. Include Monnify OTP and a verified return when available. |
| Expiry and reconnection | Confirm an expired, unclaimed approval displays as stopped. Reconnect the same verified source, open the prior payout details and verify the historical view does not reauthorize the earlier approval or OTP. |
| Finance | Linked canonical posting and bank date, opted-in fee evidence, one correction for the exact credit, and the banking-only outcome held for review. Preserve otherwise unmatched bank activity. |
| External debit matching | Match one stable external debit to an existing posted payment from the saved dashboard or native feed. Capture explicit choice between same-amount candidates, match persistence after reload, review after a return or relink, and refusal to reuse the debit or payment through CSV or payout reconciliation. Verify the Finance journal is unchanged. |
| Access and follow-up | Wrong workspace/role/session refusal, stop and disconnect, and the native and assistant handoffs relevant to the same candidate. Verify alerts only if enabled for the designated test audience. |

Collect only sanitized references, amount in kobo, timestamps, statuses,
source/account suffix, and the candidate and environment. See the
[adapter assumptions](connected-banking-adapter-notes.md#unverified-until-kbp-01--cbp-01-sandbox-evidence)
for the provider payloads that still need evidence. Report each provider's
results separately.

Kuda's configured Transactions callback uses the exact TEST connection and
version with a unique username and password. Monnify documents that sandbox
callbacks omit its signature, so use status and statement checks for sandbox
acceptance. The signed callback and Monnify Live static egress/IP allowlist
belong to the separately approved live pilot. [Kuda webhook setup](https://business-support.kuda.com/en/articles/17245267-handling-kuda-business-api-webhooks) · [Monnify webhook signatures](https://developers.monnify.com/docs/webhooks)

Preview has no automatic Trigger cadence. It uses the immediate dispatch,
the existing delayed observation and the on-demand status and statement
controls. The standard Production cadence can recover a recent submitted
payout after the initial observation.
