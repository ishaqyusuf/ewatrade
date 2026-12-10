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
| Android paid | Signed Play candidate to resolve; local emulator has `com.ewatrade.dev` | Play-installed signed Android acceptance is open in the store gate. |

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
Local browser smoke initially failed before any check; its receipt is failed and
runtime-unverified. The Portless API alias is held by the shared process; the
attempt to start a second API on 3295 left that process undisturbed. Its source
revision remains unverified. No register dispositions changed at this checkpoint.
