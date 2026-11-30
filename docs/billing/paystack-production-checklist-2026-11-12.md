# Paystack website subscriptions — Production checklist (12 November 2026)

## Done (code and Preview)

- 39b13b611 Nigerian businesses bill as NG without a hand-made country entry; QA
  businesses can pay in Test Mode only; back from Paystack the page checks the
  payment and applies the plan to the business by itself.
- 79505bbc5 Plan and billing shows the terms step before paying.
- 6b37d7322 QA businesses skip the terms step in Test Mode only.
- 34c3be596 QA Test Mode payer uses `qa-<account>@example.com` (Paystack rejects `.test`).
- bf762c00f Draft Terms wording: `web-subscription-terms-draft-2026-11-12.md`.
- Preview API (branch preview): `OWNER_BILLING_ENABLED=true`,
  `STORE_BILLING_ENVIRONMENT=sandbox`, `WEB_BILLING_RECONCILIATION_ENABLED=true`,
  `WEB_BILLING_ENABLED=true`, `PAYSTACK_QA_SUBSCRIPTIONS_TEST_ADAPTER_ENABLED=true`.
- Preview: Bola Pilot (QA owner of Bola Laundry Pilot) → Upgrade to Growth opens a
  real Paystack Test Mode checkout for NGN 15,000.

## Owner actions (only you can do these)

1. Done 17 Nov: Paystack approved company compliance for ZEROES AND ONE TECH HUB
   NIG LIMITED, merchant 2096714. 18 Nov: the dashboard is in Live mode and shows
   "Pre-Approved" (can accept real payments; further reviews may follow).
2. Done 18 Nov: Live monthly NGN plans, unlimited payments, Nigeria only
   (outside-Nigeria checkout stays off, so no international plans yet):
   - Starter 5,000 — `PLN_bmk6fqkq7yuj2yq` (4536045)
   - Growth 15,000 — `PLN_eze519j5hcgktia` (4536046)
   - Pro 30,000 — `PLN_gdijfla5o5kmych` (4536047)
3. Open (18 Nov): Paystack Live has no `sk_live_` key; the account uses restricted
   keys, managed in the new dashboard (Developers → API configuration → Live).
   A restricted key "EwaTrade API web subscriptions (Production)" was set up with
   Transactions read+write and Plans read, expiry 12 months (rotate before
   17 Nov 2027). Paystack asks for the owner's password to create it.
   - Copy the key into Vercel → ewatrade-api → Production as
     `PAYSTACK_SUBSCRIPTION_SECRET_KEY`. Never paste it in chat.
   - Same page: generate the Live webhook signing secret (`whsec_…`) and add it as
     `PAYSTACK_SUBSCRIPTION_WEBHOOK_SECRET`. Without a secret key, Paystack signs
     events only with `Paystack-Signature` (e0cdae0d6 verifies it).
   - If subscription lookups fail with a permission error, widen the key's
     Plans scope in the same page.
4. Done 18 Nov: Live webhook URL saved:
   `https://api.ewatrade.com/api/billing/webhooks/paystack`.
   (Test Mode webhook: `https://preview-api.ewatrade.com/api/billing/webhooks/paystack`.)
5. Done 12 Nov: Terms approved and published (c45752c5c).

6. Resolved 12 Nov: every business starts on Free. There are no real businesses
   on the old free-Starter fallback, so no migration, grace period or notice.
   Test and QA businesses stay as they are.

## Agent steps after the owner actions

1. Done: Terms published as `2026-11-12-web-subscriptions-1` (c45752c5c).
2. Done 18 Nov: Production `WEB_BILLING_PRODUCTS` holds the three Live NG plans
   (readable, validated by `webBillingProducts`). After the live key exists, set
   on ewatrade-api:
   `WEB_BILLING_ENVIRONMENT=production`,
   `WEB_BILLING_RETURN_URL=https://dash.ewatrade.com/settings/billing`,
   `WEB_BILLING_RECONCILIATION_ENABLED=true`, `WEB_BILLING_ENABLED=true`,
   `WEB_BILLING_RELEASE_APPROVED=true` — confirm with the owner right before.
   Leave `PAYSTACK_INTERNATIONAL_ENABLED`, `PAYSTACK_USD_ENABLED` and the QA
   adapter off. Native Apple/Google billing stays deferred.
3. Curated squash onto origin/main (confirm before push). The billing code and
   Terms are already there; e0cdae0d6 (restricted keys + Paystack-Signature) is
   not, so squash it onto origin/main first. Then run `bun release --production --mobile skip` from `../ewatrade-release`.
4. Check Production shows the plans and opens a real Paystack checkout. The
   owner makes the first real payment.

## Go-live record — 18 November 2026

- Owner created the Live restricted key (expires 17 Nov 2027) and added it and the
  Live webhook signing secret (`whsec_…`) to ewatrade-api Production as sensitive
  values. Paystack's new dashboard also lists a legacy Live secret key; keep it until
  Live events are confirmed to carry `Paystack-Signature`.
- 96193ea5d (restricted keys + Paystack-Signature, squash of e0cdae0d6) pushed to
  origin/main.
- Production switches set and read back: `WEB_BILLING_ENABLED`,
  `WEB_BILLING_RECONCILIATION_ENABLED`, `WEB_BILLING_RELEASE_APPROVED`,
  `OWNER_BILLING_ENABLED` = true, `STORE_BILLING_ENVIRONMENT=production`.
  International, USD and the QA adapter stay false.
- Preview released at 96193ea5d; candidate web smoke passed. Production released
  dashboard, marketing, api and jobs at 96193ea5d; API health passed.
- The push-triggered API build predated the switches, so the API was redeployed
  (ewatrade-hopm9ue6s). An unsigned webhook now returns 401 instead of 503.
- First checkout attempt, as the App Store review account (the only Production
  tenant): "Continue to Paystack" returned a 500. Its Starter plan is an Apple
  sandbox subscription, and checkout correctly refuses a web payment while a
  store plan is active, but the refusal was an untyped error. dd27ed16b (squash
  of 7a82e624f) makes it a clear precondition and shows the message in place of
  the Upgrade buttons. Preview (smoke passed) and Production released at
  dd27ed16b, together with d258f9254 (WhatsApp) already on origin/main.
  Verified in Production: the review account sees "Your plan is billed through
  the App Store…" and no Upgrade buttons.
- Open: a real payment needs an owner with no store subscription. Sign up with
  the owner's own email, open Plan and billing, check Starter/Growth/Pro, make
  the first payment, then confirm the Live webhook was delivered (Paystack →
  Developers → Webhooks → Event history) and the plan applied.


## 30 November 2026 — blocker found before the first payment

- The API Paystack client still required an `sk_live_` key, while configuration
  accepted the Live restricted key. In Production every checkout, return check
  and webhook lookup would have failed. Fixed in 71e3f36e4 with an API flow test
  (Test Mode and restricted Live key); return steps tested in 46c9f8308.
- Not yet on origin/main or Production. Next: owner approves a curated squash of
  both onto origin/main and `bun release --production --mobile skip` from
  `../ewatrade-release`; then the first real payment and the Live webhook check
  above.
