# EwaTrade end-to-end usability

Started 10 December 2026 (Africa/Lagos). Case criteria and recorded dispositions
come from the [four-business spec](../plans/2026-11-09-four-business-launch-acceptance-spec.md),
[register](2026-11-09-business-journey-launch-register.csv) and
[previous runs](2026-11-09-four-business-acceptance-run.md). This is the current
execution checklist. A case stays open until its required surfaces and money or
permission outcomes are proven on the applicable candidate.

## Candidates and evidence

| Target | Identity at start | Acceptance scope |
| --- | --- | --- |
| Current checkout and remote `main` | `b05a87fe747ac97c208e1db41316122968bbe79f` | Source baseline for new local evidence. Existing local API on port 3095 responds, but its process revision is unverified. |
| Preview release tags | `46575c6e53370de93b1707bac0f41c29f448746a` for API, dashboard, DB, jobs, marketing, mobile and storefront | Local and remote tag values match. Tags alone identify release baselines, not tenant features, signed artifacts, or a matching deployed smoke receipt. |
| Production release tags | `528a53e344b98427df3dd9375ca17648aac4bfd6` for API, dashboard and marketing; `41684891d1ace61b7668287a23b996e8c75390a9` for DB and jobs | [Published API readback](2026-12-01-api-query-audit/README.md) covers `528a53e34`. No Production tag for storefront or mobile was returned. |
| iOS paid | TestFlight `1.0.0 (10)`, source `2d4424b1525c4aa05e6ced39ce888e31d7f8140e`, EAS build `50f69a74-5dae-4d0a-b481-9ad6164146f4`, Production API | The [10 December readback](2026-12-10-ios-app-review.md) confirms the listed signed production build and links the original successful Sandbox purchase and Restore. The [store gate](../releases/store-release-gate.json) still has combined current signed-path acceptance open. Apple sign-in is needed to confirm the App Review submission's selected build. |
| Android paid | Play `com.ewatrade.app` `1.0.0 (37)`, source `a7f98a409fad658c6b1c44f59465f62ae9a74daa`, EAS `29be911e-c5c8-4d3a-82e8-e2663a79e0f9`, Play artifact `4860257435869896443` | [Play review checkpoint](2026-12-10-google-play-review.md) confirms artifact and test-track status. The connected Samsung has Play-installed build 33. Build 37 must reach a licensed tester before clean sign-in and paid purchase/Restore can count. |
| Android Preview | Internal `com.ewatrade.preview` `1.0.0 (39)`, source `46575c6e53370de93b1707bac0f41c29f448746a`, EAS `da5a7d1d-46d8-483a-b80b-5a3d3f8bd1d2` | EAS finished 9 December. `apksigner verify` passed, APK SHA-256 `457df5085a872fc4a9247d6d663333c5d80ac7bb6818dcfbb38633404b8a44e8`. Installed separately on the Android emulator. |

## 1. Retail and service operations

- [ ] **Jawdah, 10/12 historical passes.** Reuse J01–J06 and J08–J11 at their proven scope. Trace J07 and J12 through current money-first, cashier and reconciliation paths. Include payment replay, stock, receipt and dependent WhatsApp evidence.
- [ ] **Laundry, 7/12 historical passes.** Retain the L11 cancellation/refund rerun and cleanup. Close L03 with a native save, durable receipt and exact-once replay. L01 needs a merchant-approved price list for actual prices. Resolve the remaining work for L04 (WhatsApp), L09 (customer notification and scoped payment link) and L12 (cross-channel reconciliation with refusal checks).
- [ ] **Target acceptance.** Tie the corresponding local and provider evidence to an explicit release candidate. The register starts at 19/72 passes, 52 blocked and one unassessed. It contains historical local proof.

## 2. Customer and support

- [ ] **Request and manual transfer.** Start with J09–J11 and L05/L07/L09/L10. Use the existing storefront and QA accounts to prove request and review, pending evidence before merchant confirmation, exact amount after it, safe customer status and receipt, and fulfilment or handover once. Check staff scope, stale links and duplicates.
- [ ] **Recovery, deletion and support.** Exercise dashboard recovery, public support links and account deletion intake. Reuse the disposable privacy workflow for reviewer/fulfilment boundaries and cleanup. Record each public and authenticated surface actually exercised.
- [ ] **Signed paid mobile.** Check purchase and restore on each applicable signed candidate using an approved sandbox. Resolve the exact Play build/install and TestFlight tester/device path before testing. Keep source, simulator and signed proof distinct.

## 3. Wider usability

- [ ] **WhatsApp rich catalog, sales and service intake.** Tie the existing design selections and changed flows to stable case versions, source/adapter evidence, and the approved linked-number acceptance path.
- [ ] **Shipment and landed cost.** Start at [R10–R15 run](2026-11-30-shipment-r10-r15-run.md). Check named shipment, partial/final receipts, stock quantities, FX/freight allocations, duplicate handling and Finance handoff for recent changes.
- [ ] **Connected banking.** Start at the [sandbox runbook](../payments/connected-banking-sandbox-runbook.md). Verify authoritative collection matching, exact amount, payout/review/settlement and duplicates where supported. Capture missing TEST credentials, callback binding or execution approval at the affected case.
- [ ] **Paid domains.** Use the 9 December local bench evidence in the domain-first signup Brain feature. Check changes since the bench, then pin real sandbox credentials and DNS/hosting requirements for release proof.
- [ ] **Self-service, scanner and customer links.** Trace the current shop code, web/native scan, order handoff and pickup paths on supported surfaces. Verify public product and business links under listing consent alongside the sale scanner. Extend Hypnos/Alhaq where existing QA data is representative. H02–H24 and A02–A24 need approved merchant data for real-business acceptance.

## Verification boundary

Use the [root QA workflow](../testing.md). Keep `qa:smoke` on existing data
and read-only. Run financial and account writes only against isolated,
synthetic QA identities with test adapters and cleanup evidence. Signed build
verification is in scope. Deployment, store submission, live provider sends,
and service activation have their separate approval boundaries.

## First verification checkpoint

| Check | Result | Scope |
| --- | --- | --- |
| Cashier and Laundry receipt contracts | 57 tests, 323 assertions | Corrected a stale test that predated `d79dd1472`: cashier can review a partial cash sale using an existing account; cashier and Manager still fail Finance account creation. Tests cover exact-Store grants, standalone payment refusal, durable receipt replay, stale and foreign scope, and one-time fulfilment. No production behavior changed. |
| Customer request and manual transfer contracts | 20 tests, 83 assertions | Exact public and merchant scopes, explicit bank review, expired links and canonical request retry. Source-level, no customer payment posted. |
| Recovery and deletion | Recovery 8 tests, public intake 3, office notice authority 2, disposable Development deletion 1 | Recovery exercised real SDK/adapter behavior with inert persistence and mail. Intake and notice use fake delivery. Guarded Development fixture verified login revocation, domain and analytics outcomes, isolation and refusal to complete without provider evidence; its exact fixture users and tenant were cleaned up. |
| Shipment, scanning, shopper sync and listing | 52 tests, 163 assertions | Source proofs of landed-cost arithmetic and remainders, safe router refusals, scan normalization, offline sync and owner opt-in. Physical camera and till checkout are still open. |
| Banking adapters, payout gate and domain intent | 150 tests, 791 assertions | Stubbed provider/admission proof, no sandbox transaction. Domain checkout recheck, stale attempt and retry rules are covered. |
| Scoped fast checks | 339 tests, 1,996 assertions; Biome and QA-tooling types pass | Scoped to the owned test and this checklist because the checkout contains concurrent edits and an unmapped attachment. |

The 10 December local QA doctor passed for Dashboard, API DB and QA capability.
Local browser smoke first found two stale config values. The exact QA profile name
now includes the Store, and the configured variant label was no longer the Catalog
item name. Using the same QA owner and the existing Quail Eggs item, smoke reached
all four steps (₦80 draft, cancelled without submission). The runner flagged a
concurrent checkout change and correctly discarded that receipt. The shared API's
revision remains unverified. No register dispositions changed at this checkpoint.

## Second verification checkpoint

- Local source returned HTTP 500 for `auth.storeLinkAvailability` with an
  unregistered reserved test email domain. A fresh API from the current source
  on local port 3295 returned HTTP 400 `RULE_REJECTED` with an actionable email
  message. Router HTTP coverage and the QA-policy suite passed (18 and 5 tests).
  The refusal uses the existing QA policy and makes no DB call. Accepted domains
  retain the same one rate-bucket upsert and two bounded candidate lookups; query
  count, filters and results are unchanged there. Policy outages still fail closed.
- Two disposable Development manual-bank tests passed (28 assertions). A submitted
  ₦50 report left the ₦100 order unpaid and created zero payments. Concurrent
  review from two SQL sessions produced one ₦50 payment and a replay. Races across
  different orders verified one consumption for an identical artifact and NIBSS
  transfer identity. The first fixture leaked due to an activity-event foreign key.
  Both fixture teardowns now clear their own activity rows; the exact leaked tenant
  and user were removed with zero-row readback before the passing rerun.
- The disposable cancellation test separately passed removal of the charge once,
  refundable deposit and closing the unpaid order. Live customer transfer review
  and handover on one linked browser journey remain open.
- Chromium checked the local and Production public Support email and deletion links.
  Local offers the email fallback; Production shows its verification form. Neither
  form generated mail. The local dashboard recovery request UI reached the generic
  result with a browser-intercepted request. Verification of the missing-token link
  in the browser remains open; the recovery contract tests cover missing, expired
  and already-used tokens and concurrent consumption.
- Scanner, guided assistant setup, catalog review and public listing checks passed
  40 tests/236 assertions, including the mounted sale scanner's cancelled lookup
  and duplicate guard cases. Current shop web/mobile histories cover shopper-to-QR.
  The H6 cashier scan, item verification and canonical checkout remain unshipped in
  source; the current cashier-side implementation stops at a repository lookup.
