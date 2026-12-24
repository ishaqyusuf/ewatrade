# EwaTrade pricing and capacity plan · 23 December 2026

Decision for new monthly list prices in Nigeria. This document supersedes November reference prices for planning new offers. Dated provider records still describe their original products. Each milestone requires its own checks. A completed source change gives no permission to activate products, charge customers or release.

## M0 · Shared catalogue and customer protection · Engineering · now

- [x] Set the monthly NGN reference once in `packages/utils/src/subscription-pricing.ts`. Consume it in owner billing, regional web pricing, DB and mobile plan labels, marketing and public assistant answers. Use integer kobo. Keep paid plan IDs and display names stable until all channels can change together.
- [x] Accept the two historical Pro reference amounts for reconciliation only. Keep Starter and Growth purchasable with a valid older catalogue. Hide new Pro checkout until a current product exists. Reject duplicate IDs, ambiguous entries, mixed regional prices and malformed products. Keep stored quotes, receipt checks and entitlements intact.
- [x] Check exact price and limit parity, regional pricing, provider selection, checkout refusal, assistant answers and rendered marketing copy. Record the local verification scope and remaining launch gates. No changes to existing subscriptions, store products, credentials or production flags.

| Owner plan today | Proposed label | Old monthly | New monthly | Annual candidate |
|---|---|---:|---:|---:|
| Free | Free | ₦0 | ₦0 | — |
| Starter | Shop | ₦5,000 | ₦5,000 | ₦50,000 |
| Growth | Business | ₦15,000 | ₦15,000 | ₦150,000 |
| Pro | Scale | ₦30,000 | ₦35,000 | ₦350,000 |

### Revised launch model

Subscriptions fund ordinary storefront traffic. Merchants keep their direct sales. Grow revenue from optional services and measured usage. Existing merchant-owned payment connections remain commission-free regardless of plan. Preserve current access until M3.

| Workstream | Start when | Evidence needed to move forward |
|---|---|---|
| M0 · Catalogue | Now | Local checks below |
| M1 · Channel rollout | Before publishing | Matched provider totals, protected renewals, owner release approval |
| M2 · Cost monitoring | In parallel with M1 | Thirty days reconciled to invoices |
| M3 · Entitlements | First 30 paying owners and M2 | Second-month renewal, cost and upgrade data |
| M4 · Annual and add-ons | Positive unit economics | Opt-in pilot and refund checks |
| M5 · Managed collections | Separate merchant demand and approval | Settlement and reversal reconciliation |
| M6 · Infrastructure | At each scale threshold or earlier on pressure | Measured headroom and rollback drill |

M0 verified locally with 123 focused tests and a browser check of the pricing section and Pro details. Provider calls were mocked. Channel activation remains open.

### What a customer gets

Keep the left value now. Arrows show proposed changes requiring M3. One owner pays once. Business slots belong to the owner. Existing operational limits apply within each enrolled business.

| Allowance | Free | Starter | Growth | Pro |
|---|---:|---:|---:|---:|
| Businesses | 1 | 1 | 3 | 10 → 5 |
| Products | 10 → 20 | 100 → 200 | 1,000 | Unlimited |
| Staff | 0 | 2 → 3 | 10 | 50 → 30 |
| Monthly orders | 50 | Unlimited | Unlimited | Unlimited |
| Report history, days | 30 | 30 → 180 | 180 → 365 | 730 → Unlimited |
| Offline devices | 1 | 1 | 5 | 20 |
| Proposed AI replies/month | 30 | 250 | 1,000 | 2,500 |
| Proposed generated images/month | 3 | 10 | 30 | 75 |
| Proposed storage | TBD | 1 GB | 5 GB | 20 GB |

Free covers sales, balances, orders and a limited public catalogue. Paid plans show the full catalogue. Starter adds invoices, finance, expenses, suppliers, staff roles, files, advanced reports and reminder emails. Growth adds eligible customer messaging and priority support. Pro adds capacity and dedicated support. Device limits do not imply offline availability in every client. Keep the existing assistant token, image and WhatsApp controls independent. Proposed usage units have no billing effect today.

### Visits and fees

Ordinary storefront traffic is included. A customer browsing 12 products, loading 40 photos and placing an order pays no visit fee. The merchant pays no sales commission. Apply the same rule to dashboard, mobile, storefront, cash, transfers, payment proofs, manual approvals, matching, assistant actions and fulfillment. Subscription payments buy EwaTrade access.

Only consider 0.5% for a future, explicitly enabled managed collection service under M5. A ₦20,000 sale costs ₦0 in platform commission today. A qualifying managed collection would cost ₦100 before any separate processor charges. Never apply 35%.

## Next implementation milestones

### M1 · Release new offers · Billing and operations · before publishing prices

- [x] 24 December · Marketing released from the previous public source 861a309b6 with only the marketing and utils pricing files from d547fa7cd. Direct Preview dpl_72n1ZxYNfiSrHNMjEqhcXrjSzwnh and staged Production dpl_EG6Sj5c7YuyUDbwhHaWn4bMXu1dK returned all three prices. Both public hosts verified after promotion. Rollback dpl_4TV1AgLERGDvK5HU5svLvEQRNt6M. Production homepage prerendered. Verification was specific to the marketing page. No dashboard or mobile release.

**23 December provider readback**

- [x] Google Play Nigeria monthly plans active at ₦5,000, ₦15,000 and ₦35,000. Changed only Nigeria on `com.ewatrade.owner.pro.monthly` via Play Console. Confirmed new subscribers only and read all three prices back via Android Publisher. Do not migrate legacy cohorts. The November CSV is historical.
- [x] Paystack merchant 2096714. Live Nigeria new Pro `PLN_om5c6agedxbfy7o` at ₦35,000 monthly with no public page. Retain `PLN_gdijfla5o5kmych` at ₦30,000. Production now contains both generations. Legacy provider inventory reconciliation remains open.
- [x] Test Mode new Africa `PLN_pw9keicwpcqbi2d` and international `PLN_9b555zlljlxdj8a` verified at ₦35,000 and ₦42,000. Local sandbox catalogue includes both generations. Checkout stays disabled locally. Live international sales remain off.
- [x] Production database read-only inventory found no production owner purchases or subscriptions, tenant subscriptions or checkout sessions. One expired cancelled Apple sandbox record. Provider-side or in-flight purchases still require reconciliation.
- [x] 23 December 2026 · App Store Connect, EwaTrade Owner Plans. Updated the Nigerian starting price on Pro Monthly (6832031107) from ₦30,000 to ₦35,000. Compared all 175 territories at confirmation. The other 174 were unchanged. Reloaded and verified ₦35,000, then checked Growth (6832035627) ₦15,000 and Starter (6832036267) ₦5,000. No subscriber migration or release action. November CSV remains historical. Device checkout validation remains open.
- [x] 24 December 2026 · Preview and Production API d547fa7cd. Retained six Preview and three Production rows, appended the new Pro offers in each region already enabled. Chrome confirmed Paystack Test Mode NGN 35,000. Production authenticated billing returned NGN 5,000, 15,000 and 35,000. No charge or migration. Live international sales remain off.

- [ ] Inventory active, pending and renewing subscriptions by channel and old product ID. Snapshot configuration privately. Preserve the agreed price for existing subscribers and outstanding checkouts. Show renewal terms from the actual subscription. Keep reference labels separate from localized quotes.
- [ ] With owner authorization, provision separate Paystack Pro plan codes for ₦35,000 in supported Africa and ₦42,000 elsewhere. Keep historical ₦30,000 and ₦36,000 IDs configured. Check currency, country, interval, amount, environment and account. Leave USD disabled pending settlement approval. Refresh native price schedules and terms separately with grandfathering and store review.
- [ ] Verify in sandbox and Preview with explicit test authorization. Cover old and new checkout completion, late subscription binding, retries, duplicate callbacks, renewals, cancellation, refunds and owner coverage. Confirm one verified receipt grants access once. Check each channel's displayed total against checkout. Require Preview evidence and owner approval for direct release.
- [ ] Deploy a compatible API before adding the new codes. Switch sales and public copy together after acceptance. If a price differs or reconciliation fails, pause new checkout, preserve callbacks and both product mappings, restore prior public copy and investigate. Never roll back to an old parser against a mixed catalogue. Retire old IDs only after all obligations and late events clear.

### M2 · Measure costs and traffic · Engineering and finance · before growth campaigns

- [x] 24 December 2026 · API webhook rollout. Applied only the two handlers and regression test from `33d62cf32` to the live `d547fa7cd` source. Preview `dpl_EpfkvCefGHFJsAHwH2gCP9SomfyK` and Production `dpl_ER3UMztRCznwhYpPXcEPwHsfXYf5` matched the candidate source. Runtime setting names matched the prior deployments (143 and 174). Production uses the saved Paystack mapping. Values are protected and the owner dashboard required login, so authenticated pricing was not rechecked. Rollback target `dpl_UZghNdZVCgPeeKEBoydc9jkxZ3Cw` supports legacy receipts.
- [x] Nine focused tests passed with 87 assertions. On Preview, staged Production and api.ewatrade.com, health and liveness returned 200, unsigned domain and shared billing Paystack callbacks returned 401, and an empty Apple object returned 400. These checks cover rejection paths only. No payment, signed delivery or full dashboard smoke. Monitor new 5xx separately from earlier releases.

- [x] The daily 10:15 local device check reads [Resend Usage](https://resend.com/settings/usage) for team `ewatrade` in signed-in Chrome. Read the rendered Transactional counters and expand Monthly limit. On 24 December 2026 the Free plan showed 3 of 3,000 monthly (3 sent, 0 received) and 0 of 100 daily. Keep team totals separate from storefront activity. Alert at 80% of either quota or projected exhaustion before a known reset. Compare readings within one period. A missing session or unreadable counter means unknown usage. The daily snapshot can miss a later same-day spike. No email sent or API access expanded.

- [x] Sentry mobile usage is grouped by category and outcome using two read-only calls. An empty usage response does not establish a zero invoice. Check each provider independently when a reading is unavailable.

- [x] 24 December · Daily 10:15 device check now runs `bun --env-file=/dev/null scripts/infrastructure-cost.ts --providers`. Keep the plain command for Vercel only. Provider mode reads the local production profile, queries Trigger.dev by creation time for the same 30 days (100 pages maximum, 100 runs each), reads DeepSeek balance and runs one aggregate read-only query on pooled Neon with a five-second statement timeout. The database read may wake a suspended compute. A missing source stays unknown. Exit 2 can mean a valid report with an alert.
- [x] The same scheduled check reads the [Neon console](https://console.neon.tech/app/projects/dark-scene-17205889/branches/br-quiet-union-b7m230zk) via the signed-in browser. Verify the billing start and plan each time. On 24 December the Free project showed 59.13 CU-hours since December 1, 68.7 MB storage, 4.25 MB history and 113.3 MB transfer. Track the daily increase against the remaining allowance. Report missing access and never reuse a stale reading as current.
- [x] Keep Trigger compute and base charges separate from invoice totals. DeepSeek is a balance. Catalog and voice amounts are recorded micro-unit sums with missing costs counted separately. Assistant and storefront email activity are partial usage indicators. The Resend key allows sends only. Check account usage in an authenticated dashboard. Do not send a test email or change credentials. Shared subscriptions, charges outside application records and FX still require reconciliation. Avoid adding a vendor to the numerator twice.

- [x] Run `bun --env-file=/dev/null scripts/infrastructure-cost.ts`. Daily device-only Codex check at 10:15 local time. Requires signed-in Vercel CLI. One usage query and six production metric queries, each limited to 45 seconds. No application requests or database reads. Project costs include preview, builds and production. Runtime metrics cover production only. Missing project metric fields are unreported. Inspect missing queries before interpreting zeros. Exit 2 signals missing metrics, a 5xx alert or the cost target reached.
- [x] Baseline from 23 Nov through 22 Dec 2026, Pacific billing days. Six EwaTrade projects, $8.6786 effective and $0.1440 billed. Excludes unattributed team charges. Build CPU led five projects. For the 24 hours ending 23 Dec 20:00 UTC, 21 of 3,121 requests returned 5xx (0.673%). API 8/344, storefront 8/346 and dashboard 5/850. Investigate by normalized route and deployment before campaigns. Function p95 includes cold starts and downstream time.
- [ ] Reconcile invoices. Supply realized subscription revenue as EWA_REVENUE_USD and all additional infrastructure including allocated shared costs as EWA_OTHER_INFRA_USD in the process environment for the same window. Use an agreed FX basis. Without both inputs the 15% ratio is unknown. No tenant allocations from project metrics. Local Production profile confirmed a pooled Neon endpoint. Hosted connection settings, backups and restore testing remain open.

- [ ] Reuse `packages/events/src/browser-attribution.ts` and accepted storefront events. Report distinct observed visitor-days per store for each business-local month, labeled as estimates. The current daily signal cannot count separate same-day visits. If session reporting is needed, start a visit on the first eligible page view after 30 minutes idle per store and anonymous browser. Count once across pages and tabs, attribute to the start month and deduplicate retries. Test midnight, multiple stores, repeat tabs and missing consent. Respect privacy signals. Exclude previews, staff tests and known bots. Never bill from these counts.
- [ ] Aggregate daily reads separately from session analytics. Track normalized route, environment, release, invocations, CPU/1,000 requests, egress, cache hit rate, slow queries, pool wait, latency, errors, storage, transformations, jobs, AI and messaging costs. Keep identifiers and request content out of telemetry. Reconcile totals to invoices. Split per owner and per active business using access-controlled accounting records.
- [ ] Confirm production DB plan, pooled connections, backups, restore drill and compute headroom. Model 0.25 CU continuously for 30 days as 180 CU-hours. Compare with the actual allowance. Bound retries and move slow jobs off checkout. Alert on abnormal traffic and rate-limit abuse separately from sales. No storefront suspension at a visit count.
- [ ] Exit with a 30-day cost report and load baseline. Target infrastructure below 15% of subscription revenue at scale. Investigate high-cost tenants before pricing overages. Disable new instrumentation if it affects latency or privacy.

Use [the storefront analytics plan](../plans/2026-10-28-storefront-logly-dashboard-analytics.md) for merchant reporting. Unique visitors are distinct across the selected interval. Never sum daily uniques to report monthly unique visitors. Keep visitor-days internal. Use `scripts/assistant-usage-report.ts` for authorized AI aggregates and `scripts/performance/launch-contract.json` as the baseline workload. At 100 mixed owners the monthly infrastructure target is below ₦135,000. At 500 it is below ₦675,000. At 1,000 it is below ₦1,350,000. Compare with realized recurring revenue for grandfathered, discounted and localized subscriptions.

### M3 · Validate packages · Product and engineering · after first 30 paying owners and M2

- [ ] Review conversion, churn, support time, gross margin and allowance usage by tier. Test Shop, Business and Scale wording. Pilot higher Free and Starter limits first. Decide whether to retain 10 businesses and 50 staff on Pro. Preserve existing allowances if a lower tier version launches. Never delete data on downgrade.
- [ ] Define allowance scope, reset timezone, refunds, retries and usage warnings before enabling quotas. Start AI and storage in shadow mode. Measure reply cost by model and size. Count one successful output once. Keep merchant AI separate from customer messages. Show remaining usage and an explicit opt-in top-up quote. Keep core sales available when AI runs out.
- [ ] Validate branded receipts on Free, reconciliation and customer messaging on Business, consolidated reports and branch transfers on Scale. Enforce permissions and limits server-side before updating copy. Verify web, mobile, assistant and offline replay at each boundary, including multi-business access. Revert by offer version while retaining records.

- [ ] Pilot connected-bank verification on Growth and Pro. Test business isolation, manual fallback on outages and no duplicate matching. Preserve manual payment confirmation for everyone. Count AI proof review against AI usage only. Confirm any premium restrictions before migration.
- [ ] Pilot separate paid AI, WhatsApp and storage packs after measuring unit costs. Define when messages count and how failed sends are credited. Alert at 80% and 100%. Require explicit approval for a priced top-up. Preserve read access to existing files and keep storefront visits outside these counters.

### M4 · Annual billing and services · Commercial and billing · after M3 economics hold

- [ ] Test 10 months' price for 12 months, annual Business domain credit with a defined cap and renewal terms, ₦5,000/month per extra business, assisted setup at ₦35,000–₦50,000 including month one and migration from ₦15,000. Check domain cost plus 20% and ₦1,000 against actual provider costs. Quote optional services separately.
- [ ] Approve margins and cancellation rules. Verify prorating, one-time credits, renewal notices, refunds and no duplicate first month in sandbox. Start with a small opt-in cohort. Pause new enrollment if reconciliation differs.

### M5 · Optional managed payments · Payments and finance · only after demand and approval

- [ ] Confirm provider capability, merchant agreement, fee disclosure, cap, tax, refund and dispute handling. Bind opt-in to the merchant and collection ID. Never infer eligibility from who created or completed the order.
- [ ] Accrue once on verified successful collection using integer minor units and a unique provider transaction. Reverse proportionately on verified refunds. Reconcile settlement against the ledger. Test duplicates, split payments, failures, chargebacks and all zero-fee paths. Require separate launch approval. Disable new collection fees independently of reconciliation.

## M6 · Capacity reviews · Infrastructure · earlier on measured pressure

Planning scenario in 30-day months. Paid owner mix 70% Starter, 25% Growth, 5% Pro yields ₦9,000 per owner. Assume 1.35 active storefronts per owner, 1,000 visits/store, five dynamic requests/visit and a 20× peak. Peak requests/s = visits × 5 × 20 ÷ 2,592,000, rounded up. Add free traffic, assets and background jobs separately. Gross monthly subscription revenue excludes discounts, processor deductions, taxes and churn.

| Paid owners | All Starter | Mixed | All Growth | All Pro | Visits | Peak req/s | Review |
|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | ₦500k | ₦900k | ₦1.5m | ₦3.5m | 135k | 6 | Pool, restore, cost and CDN baseline |
| 500 | ₦2.5m | ₦4.5m | ₦7.5m | ₦17.5m | 675k | 27 | Hot routes, queries, queue isolation |
| 1,000 | ₦5m | ₦9m | ₦15m | ₦35m | 1.35m | 53 | Public page caching and burst capacity |
| 5,000 | ₦25m | ₦45m | ₦75m | ₦175m | 6.75m | 261 | Repeated reads, replicas, job throughput |
| 10,000 | ₦50m | ₦90m | ₦150m | ₦350m | 13.5m | 521 | Partition hot tables, failure isolation |
| 50,000 | ₦250m | ₦450m | ₦750m | ₦1.75bn | 67.5m | 2,605 | Tenant sharding feasibility and recovery |

- [ ] At each review replay representative, authorized non-production traffic at 25, 50, 100, 250, 500 requests/s and extend above the modeled peak as needed. Include a single viral shop. Aim for p95 cached pages under 200 ms, API under 500 ms, checkout before providers under 1 s, errors under 0.1% and public image cache hits above 90%. Record saturation, slow plans, pool wait, cost and last safe load. Revert changes that regress correctness or latency.
- [ ] Keep Blob, three WebP sizes, CDN and managed scaling. Compare Cloudinary on the same image set only if measured egress, transformation costs or missing features justify migration. Test dual reads and retain original URLs. For public page caching verify host authority, tenant, locale, release, TTL, invalidation on publish, unpublish and domain reassignment. Keep sessions, payments, previews and private data uncached. Recheck stock and price at checkout.
- [ ] Optimize bounded queries and indexes with comparable execution plans first. Consider Redis for repeated reads, replicas for stale-tolerant reports with primary reads after writes, and a separate load balancer only when multiple origins need traffic control. Partition before sharding. Require sustained primary saturation after tuning, tenant routing tests, reversible backfill and a restore drill before moving a tenant.
