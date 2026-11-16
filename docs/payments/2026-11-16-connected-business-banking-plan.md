# Connected business banking with Kuda and Monnify

Scope extension, 16 November 2026. EwaTrade will support both providers through
the same Bank Accounts and payment workflows. This plan adds Monnify and the
shared provider choice to the [Kuda plan](2026-11-16-kuda-business-payouts-plan.md).
The existing Kuda ticket IDs stay in place. The tickets below define the
additional Monnify, shared interface and launch work.

## What each connection can do

| Merchant action | Kuda Business | Monnify |
| --- | --- | --- |
| Connect an existing account | Connect the merchant's approved Full Kuda Business main account using credentials generated in Kuda. [Kuda API setup](https://business-support.kuda.com/en/articles/17245257-how-to-generate-your-api-key) | Connect the merchant's Monnify integration and approved settlement/disbursement wallet. Use the merchant's own API credentials and contract. An existing Moniepoint Business account or POS alone does not establish a Monnify connection. [Monnify go-live guide](https://developers.monnify.com/docs/live) |
| Confirm an order or service payment | Verify a matching credit to the connected Kuda account, then apply it to the order. [Account history API](https://business-support.kuda.com/en/articles/15363781-reading-balances-transactions-and-statements) | Initialize a collection against the order and show its dedicated transfer details or checkout. Query the Monnify payment reference to confirm receipt. Merchant settlement is a later, separate event. [Checkout API](https://developers.monnify.com/docs/collections/one-time-payments/checkout-api) · [Verification](https://developers.monnify.com/docs/collections/manage-payments/verify-transactions) · [Webhooks](https://developers.monnify.com/docs/webhooks) |
| See actual balance and activity | Read the main account's available balance and paginated credits and debits. [Balance and transactions](https://business-support.kuda.com/en/articles/15363781-reading-balances-transactions-and-statements) | Read the connected disbursement wallet's available balance and wallet statement, including credits and debits. Read collection and settlement records separately when needed for reconciliation. [Wallet balance and transfers](https://developers.monnify.com/docs/disbursements/single-transfers) · [Wallet statement](https://developers.monnify.com/docs/wallets/wallet-statement) |
| Pay a supplier or other eligible recipient | Submit from the same Kuda Business main account after approval. [Kuda transfers](https://business-support.kuda.com/en/articles/15363775-making-a-transfer-with-the-kuda-business-api) | Submit from the connected Monnify wallet. Respect the merchant's Monnify approval settings and any pending provider authorization. [Monnify transfers](https://developers.monnify.com/docs/disbursements/single-transfers) |

For a Monnify merchant who wants all four actions, verify the collection
contract, settlement destination and spendable wallet together. If the
merchant settles collections to a separate bank account, receiving a customer
payment does not increase their Monnify wallet balance. Show where collections
settle and the source that actually funds payouts. Treat direct connection to
an existing Moniepoint Business balance as a separate provider capability
requiring evidence before it can be offered.

## Bank Accounts experience

1. On **Bank Accounts**, show an entry point for businesses to connect a
   provider. **Create bank account** opens a chooser with **Kuda Business**
   and **Monnify**. Keep the existing manual bank option separately reachable.
2. Each provider offers **Connect existing account** and **Get set up**.
   The setup button opens official provider onboarding with a return path to
   EwaTrade. The connection button guides an authorized owner through the
   provider's developer settings and the protected, provider-specific form.
   Use the same workflow for an empty account list and for adding another
   account later.
3. A connected row shows the provider, account holder or wallet identity,
   masked details, available balance with last updated time, and actual
   supported actions. If the provider is unavailable, show the last verified
   value as stale or show unavailable. A manual ledger total never replaces
   a missing provider balance.
4. The connected account detail provides **Confirm payment**, **Refresh
   balance**, **View transactions** and **Send payout** where enabled. The
   same payment choice appears on eligible orders and services. Both providers
   use **Checking payment**, a verified final result and one order posting.
   Keep the source identity visible in the transfer review and history.
5. Connect, replace or disconnect keys through owner-authorized settings.
   Keep the manual account flow distinct, including its existing manual
   confirmation. Connecting or disconnecting does not create accounting
   entries or lose old receipts. Dashboard, mobile and assistant route
   through the same canonical connection, confirmation and payout commands.

### How Moniepoint POS fits

Monnify is a payment gateway for online and offline collections. Its
optionally enabled Offline Pay-ins flow lets a customer pay cash at a
Moniepoint agent, who uses a POS terminal or web app to process that
collection. Moniepoint's separate POS API handles terminal payments and
transaction notifications. A POS card or terminal-transfer sale is not
automatically a Monnify checkout collection. Verify any terminal integration
against its own transaction reference and merchant scope. Make it a separate
pilot if pursued. [Monnify Offline Pay-ins](https://developers.monnify.com/docs/collections/one-time-payments/offline-payins) · [Moniepoint POS API](https://docs.pos.moniepoint.com/)

## Additional implementation tickets

### CBP-01 — Confirm the Monnify merchant-owned flow

**Dependencies:** None. Can run alongside KBP-01.

- Prove an eligible merchant's own Monnify key, secret, contract and intended
  wallet operate together. Verify feature enablement, allowed intermediaries,
  bank versus wallet settlement, available balance, history, payouts,
  provider-side approval, amount/fee units, IP allowlist and callback behavior.
- **Acceptance.** Record separate evidence for the four merchant actions,
  the exact settlement/payout funding model, and any conditions for sandbox
  and live. No shared EwaTrade wallet across merchants. No real funds needed
  for the initial evidence packet.

### CBP-02 — Design the provider chooser and account page

**Dependencies:** KBP-02, CBP-01 evidence for labels and capability states.

- Extend the existing Finance banking Workshop and use the selected revision
  for KBP-03 and KBP-12. Cover both providers from the same account page, their
  guided setup and existing connection actions, manual accounts, and empty,
  pending, connected, stale and paused states. Preserve the exact WhatsApp
  case lifecycle wherever an affected flow is proposed.
- **Acceptance.** Record the exact owner-selected revision and show both
  provider paths with the bank account versus wallet distinction and no
  assumption that either option is already available.

### CBP-03 — Add Monnify to the vault and connection service

**Dependencies:** CBP-01, KBP-04.

- Keep merchant secrets server-side and bind the connection, contract,
  wallet identifier and environment to the authenticated tenant. Reuse the
  existing Kuda plan's connection, rotation and disconnect protections.
  Expose per-provider readiness for payment confirmation, balance, activity
  and payouts. Reverify scope and capability before any money operation.
- **Acceptance.** A wrong contract or wallet, another merchant's connection,
  disabled capability, replaced key or test/live mismatch fails safely.
  The API and diagnostics expose no credentials.

### CBP-04 — Confirm Monnify order and service payments

**Dependencies:** CBP-03 and the canonical order verification contract in KBP-11.

- Bind a Monnify collection reference to the exact order, account and
  expected amount. Verify receipt with the Monnify API. Reject mismatched,
  reused or ambiguous references. Authenticate production callbacks with
  the documented signature. Use scoped API verification for sandbox
  notifications where signatures are absent.
- **Acceptance.** Both providers use the same checking and final-result
  experience. A gateway redirect, duplicate event, wrong contract, old
  reference or settlement-only event cannot mark an order paid. A valid
  collection posts and consumes evidence once. [Webhook authentication](https://developers.monnify.com/docs/webhooks)

### CBP-05 — Read and reconcile the Monnify wallet

**Dependencies:** CBP-03 and the balance/activity contracts in KBP-09 and KBP-10.

- Read the provider wallet balance and paginated statement. Present
  collections, pending settlement and wallet entries with their own source
  identity. Reuse shared freshness, bounded sync, deduplication, matching
  and recovery controls. Avoid double counting a collection and its wallet
  settlement.
- **Acceptance.** The balance matches provider readback, transaction
  history recovers after a missed callback, and direct bank settlement is
  never shown as a wallet credit. Manual postings cannot change the
  provider balance.

### CBP-06 — Submit payouts from the Monnify wallet

**Dependencies:** CBP-01, CBP-03, CBP-05 and the approval, dispatch and settlement
contracts in KBP-06 through KBP-08.

- Use the same EwaTrade recipient review, identity confirmation, payout
  intent, stable reference and accounting commands. Keep Monnify
  authorization and status mapping inside its adapter. If it requires an
  additional approval, expose that state and use its approved continuation.
  Do not bypass provider controls to make the two experiences look identical.
- **Acceptance.** Prove the wallet funds the transfer, the provider approval
  state survives reload, and success, pending, failure and reversal settle
  once. Monnify's approved fixed egress/allowlist must be proven on the
  intended runtime before live payouts.

### CBP-07 — Deliver the shared Bank Accounts experience and pilot both providers

**Dependencies:** CBP-02 through CBP-06 and the dashboard, mobile and assistant
contracts in KBP-12 through KBP-15 for the applicable surfaces.

- Implement the Bank Accounts entry point, chooser, **Connect existing
  account** and **Get set up** actions, shared detail actions, and
  capability-aware checkout/review flows. Use scope-derived tenant ownership,
  the shared assistant confirmations and an environment/merchant allowlist.
- **Acceptance.** For each provider, show evidence of setup, existing
  connection, a verified order/service payment, provider balance, refreshed
  activity, authorized payout and recovery. Verify manual accounts remain
  usable and one merchant cannot use another's credentials or funds.
  Provider and live pilot actions require the applicable existing approvals.

### CBP-08 — Add the public marketing teaser after verification

**Dependencies:** CBP-07 and release evidence covering every published claim.

- Reserve a small feature block in the existing public marketing
  experience. Keep it unpublished until the relevant release is built and
  confirmed for its intended audience. Preserve the page's prerendering.
  Do not add banking calls or merchant data to the public page.
- **Draft copy for release review.** **Connect your business account.**
  Connect Kuda Business or Monnify to confirm customer payments, see your
  available balance and recent transactions, and send payouts from
  EwaTrade. Use this wording only when both named providers and all listed
  capabilities are confirmed on the release being advertised. Otherwise
  omit the unverified provider or claim.
- **CTA.** **See how it works** jumps to a short public explainer. A signed-in
  merchant uses **Connect an account** in Bank Accounts. Public visitors
  never land on an unverified provider setup path.
- **Acceptance.** Review exact copy against per-provider release evidence
  and approved audience. A private pilot does not qualify for a public
  availability claim. Verify links, build output and the marketing gate.

All eight CBP tickets start open. This plan expands the Kuda program without
granting implementation credit to existing roadmap leaves. Verify against
the [project test and release workflow](../testing.md) as the tickets are
implemented.
