# Storefront analytics for business owners

Revised 23 December 2026 · Decision pending · [Review three designs in Workshop](https://workshop.localhost/ewatrade/dashboard/web-app/reports/storefront-analytics)

Give owners one place to answer four questions. How many people visited today?
Who is shopping right now, in aggregate? What's in their carts? Which products
actually sold? Open **Reports → Storefront** from the business dashboard or a
shortcut in Online store. Keep operational Reports intact. Show the business name,
all-store scope, local time and last update. Default to Today.

## What exists

The October plan (commit `0622283e2`) described a traffic report. The checked
EwaTrade source at `adb6e0961` has no merchant storefront report or protected
`storefrontAnalytics.summary` read. No live capture or deployment is assumed.

| Source | Reuse | Gap |
| --- | --- | --- |
| `apps/dashboard/src/app/(shell)/analytics/page.tsx` and OperationsReports | Business timezone, date control, headline strip, charts, isolated errors | Sales, inventory and service reads today. Add an independent business-wide report with narrower permissions. |
| `packages/events/src/storefront-server.ts` and storefront analytics handlers | Live-site attribution, privacy and QA exclusions, views, clicks and request signals | Item IDs stripped. Verify deployed coverage and tenant-filtered Logly reads. No presence or cart event in the allowed set. |
| `packages/storefront-runtime/src/commerce/provider.tsx` and checkout | Successful changes to the browser bag and checkout state | No merchant live cart feed. Observe changes centrally across template families. |
| `packages/db/prisma/models/storefront-commerce.prisma` and `packages/db/src/queries/commercial-order-sales-report.ts` | StorefrontOrderRequest.confirmedOrderId links to a CommercialOrder. Sales exclusions and business dates exist. | Aggregate the linked sales and their canonical product lines across eligible stores. Never substitute the selected store's entire sales report. |

## First release and definitions

Use the tenant timezone with the same UTC fallback as Reports. Show Today,
7 days, 30 days and a custom range up to 90 local dates. Today compares midnight
through the last update with the same elapsed local time yesterday. For 7 and
30 days use complete days ending yesterday and the immediately preceding equal
window. Label both windows. Keep **Live now** and **Visitors today** independent
of historical filters. Visitors are estimates of distinct browsers, never a
count of identified people.

| What the merchant sees | Calculation and behavior |
| --- | --- |
| Visitors today / in range | Count distinct eligible, non-null browser keys for this business across the whole interval. Never sum daily or hourly uniques. Trend shows cumulative unique visitors within each window. Include a readable data table. |
| Live visitors | Distinct browsers active on a visible public storefront in the preceding five minutes. Show the window and update time. Deduplicate tabs. Exclude previews, QA, known bots and owner previews. |
| Active carts / checking out | Latest nonempty, unsubmitted bag per scoped cart active in the same five minutes. Checkout is a subset. Show anonymous cart numbers, age, stage, product, option, quantity and estimated subtotal. No names, contact, addresses, notes or links to visitor histories. Counts and estimates expire. |
| Products selling / units sold | Distinct catalog products sold and quantities of sale lines by product, variant and selling unit. Rank by units within comparable units, expose value and in-cart quantities separately. Keep incompatible measures separate. Use order-time labels for archived items. |
| Storefront orders / sales | Count qualifying linked orders once by order creation time. Exclude draft, cancelled and refunded orders per Reports. Use canonical order value by currency, independent of payment status. Product values use canonical line amounts. Explain delivery, discounts and rounding differences. Never mix POS sales, request subtotals, cart estimates or cash received into this measure. |
| Other activity | Secondary counts of page and item views, WhatsApp clicks, shares and request starts/submissions from existing scoped events. Clicks indicate intent. Browser-observed submissions can differ from accepted orders. |

Defer visitor-level paths, abandoned-cart outreach, funnel percentages,
campaigns and per-store traffic until attribution and permission rules support
them. The current event group identifies the whole business. No retrospective
cart history or invented per-product views. Do not infer lost revenue from
unsubmitted bags. Only report sales history with verified source links.

## Live and commerce contracts

- Keep Logly for historical traffic. Use a separate, short-lived EwaTrade
  presence store for active browsers and carts. Never send bag contents to
  Logly. Derive business and published site on the server using the existing
  storefront resolver. Respect the same collection controls, privacy preferences
  and QA exclusions. Require a privacy review before capture, including
  suppression of sensitive catalog lines and small-group disclosure risks.
- Send activity from visible, recently used pages at most once per minute per
  browser and business, coalescing tabs. Stop when hidden or idle. Coalesce
  add, edit, remove and checkout changes into versioned snapshots. Deduplicate
  retries, ignore older revisions and clear on empty bag or successful request.
  Enforce five-minute expiry even on disconnect. Expire tombstones after the
  replay window. Discard malformed, stale or cross-tenant input and rate-limit
  writes. Validate item ownership, quantities and price estimates server-side.
  Cap payloads and label partial results. Never block shopping on telemetry.
- Proposed protected reads are `summary` for traffic, `sales` for products
  and orders, and `live` for presence, limited cart summaries and item totals.
  Authorize each. Use rotating, business-scoped cart handles with no durable
  customer linkage. Return at most 20 carts or products per page, stable cursor
  and tie-break order, up to 20 lines per detail page. Compute totals over the
  full authorized set. No raw visitor keys in responses or logs.
- Poll live only while the report is visible, every 30 seconds, one in flight
  with pause, manual refresh and bounded backoff. Show stale time on failure,
  drop expired carts, stop on permission loss. Never report an outage as zero.
  A reporting outage must leave the other panels usable. Show an explicit
  starting date if tracking began within a window. Show setup guidance when
  unpublished, and a quiet state for verified zero activity.
- Trace middleware, membership, tenant, site, joins and nested loaders. Use
  grouped reads and batch product metadata. Verify constant DB calls at 1 and
  20 rows. Check existing tenant/store/status/date and order-link indexes
  against actual business-wide predicates. For slow reads or proposed indexes
  compare EXPLAIN ANALYZE and endpoint timings on representative data before
  and after, identical parameters. Record write/storage cost, retained scans,
  polling load and accuracy. Profile writes only on disposable data.

## Read architecture and isolation

Historical traffic flow: authenticated Dashboard → protected EwaTrade tRPC query → reusable
server-only Logly reporting adapter → Logly aggregate API → safe report DTO.
Routes remain thin. Reuse the existing reporting components, date controls,
URL-state conventions and error boundaries rather than a second analytics app.

### EwaTrade authority

- Propose `storefrontAnalytics.summary` with strict input `{ from, before }`;
  both are ISO instants. Server resolves timezone and fixed project. Reject
  unknown fields and invalid, reversed or greater-than-90-day ranges.
- Permit current active business OWNER/ADMIN only in v1, using fresh existing
  tenant/membership authority. Regular or scoped staff remain denied until a
  separately reviewed permission grants business-wide traffic visibility.
- Resolve Tenant from the authenticated server context. Never accept a caller's
  Tenant, project, business/group key, host, endpoint, arbitrary events or filters
  as authority. Validate membership before cache lookup and return.
- Resolve current storefront reporting availability from existing Site/plan/QA
  policy. QA must not query production analytics. A missing current published
  storefront yields an explicit `no_storefront` state in v1; historical reporting
  after unpublication is deferred. Reporting cannot initialize or publish a Site.
- Fix upstream project to `ewatrade-storefront`; use a distinct server-only
  project **read** credential, provisionally `LOGLY_STOREFRONT_READ_KEY`.
  Do not reuse the ingest key or global Logly operator key. Reuse the configured,
  server-controlled collector base URL; never take an upstream URL from input.
- Keep credentials, pseudonymous group keys, visitor references and upstream raw
  responses out of browser payloads, logs, errors and model inputs.

### Logly API work needed before UI wiring

The existing `GET /v1/dashboard/event-summary` applies `groupType`/`groupKey`
through shared SQL conditions. However, `/overview` does not apply those context
filters, and `/funnel` also lacks group scope. Do not use either as a fallback
for this business report. A project read key authorizes the project; it does not
independently enforce an EwaTrade membership or business boundary.

There are two distinct identity transformations:

1. Storefront produces `grp_` + HMAC-SHA256 using `LOGLY_IDENTITY_SECRET` over
   `JSON.stringify(["ewatrade-storefront", tenantId, "business", tenantId])`.
2. Logly ingestion hashes that incoming key again with its own secret over
   `JSON.stringify(["group", internalProjectId, "business", incomingGroupKey])`.

Existing filters match the **stored** key. Sending the EwaTrade `grp_…` directly
as `groupKey` cannot reliably select those rows. Do not scan `/groups`, match
business display names, share Logly's hashing secret or add a dedicated business
database column to work around this.

Verify current Logly support first. If missing, add a generic aggregate endpoint, provisionally
`POST /v1/dashboard/group-summary`, authenticated by a project read credential.
This is a non-mutating read using a JSON body so group references stay out of URLs:

- Required: fixed authorized project, `groupType`, `groupInputKey`, `start`,
  `before`, `timezone`. EwaTrade constructs all scope fields server-side.
  `groupInputKey` means the original incoming group reference; never overload
  existing stored-key semantics. Redact it from request/body logs and return
  no group or visitor identity. EwaTrade's browser sends only its date range.
- Logly resolves the authorized internal project and performs its own group
  hashing with the same implementation as ingestion. A missing/invalid group
  refuses the request; zero matching rows returns a scoped empty aggregate.
  Never omit the group condition or return demo data on missing database/config.
- Bound the dates, timezone allowlist, event names and response cardinality.
  Apply the same project/group/time/event scope to **every** count, trend,
  category/route breakdown and previous-period query at the database boundary.
- Return aggregate event counts, whole-window distinct visitor count, daily
  buckets, permitted breakdowns and equivalent previous-period aggregates.
  Calculate timezone buckets in SQL; UTC daily totals cannot be shifted later
  into correct local calendar-day totals. No arbitrary SQL or raw event pages.
- Use half-open `[start, before)` intervals for current and previous periods.
  Existing event queries use inclusive `end`; do not silently reuse that
  behavior for adjacent comparison windows.
- Include source mode and capture/ingestion freshness fields only where actually
  supported. Explicitly distinguish unavailable metadata from a genuine null
  last-event timestamp. No event exists does not prove collection is healthy.
- Check query plans for group predicates and period aggregates using existing
  indexes first. Add a migration only if measured query evidence requires one;
  historical traffic needs no mirror in EwaTrade.

These are proposed additions, not claims about currently available API fields.
Recheck the target Logly version and contract at implementation time. Extract
EwaTrade's existing group-reference derivation into a shared server-only helper
with compatibility fixtures so ingest and read cannot drift. Preserve the exact
existing digest; do not use the Dashboard project's attribution helper instead.
Identity-secret rotation changes group history: preserve the existing secret
for v1, or design a bounded version-aware union with correct deduplication before
rotation. Never respond to a mismatch by broadening the query scope.

## Dashboard behavior and reliability

- Add a Storefront report section/tab at `/analytics` while retaining existing
  URLs and reports. Load its data only for an eligible owner or admin who opens it.
  Changing business cancels old requests, clears prior results and shows the new
  business's loading state. Old responses must never populate the new context.
- Keep private historical cache entries scoped to project, Tenant/group identity version,
  timezone and exact range, with a proposed 60-second TTL. Browser query keys
  include authenticated business/context lifetime and range. Recheck authority
  even on a cache hit; clear data on logout, business switch or lost membership.
- For historical data use no interval polling. Query on opening/range change and explicit Refresh,
  with request deduplication, bounded upstream timeout and no unbounded retry.
  Avoid duplicating the collector's previous-period work in the browser.
- Return a discriminated DTO: `available`, `empty`, `not_configured`,
  `collection_disabled`, `no_storefront`, `unavailable`. Authentication and
  permission failures remain ordinary protected-query errors, never zero data.
  Non-available states have no fabricated numeric totals. Label timestamps as
  report fetched time versus latest observed event; neither proves ingest health.
- Upstream timeout/429/5xx or invalid JSON gives an isolated retryable report
  state; operational reports and storefront browsing continue working. Do not
  serve another business's cache or convert failure to a successful zero.
- Explain that DNT/GPC, blocked storage/network, disabled collection, retention
  and browser-only observations can reduce counts. Show known collection start
  and coverage only if backed by provider/release evidence; no invented history.
  A zero previous denominator displays “No comparison”, not infinity.

## Delivery sequence after review

| ID | Deliverable | Acceptance |
| --- | --- | --- |
| LSA-01 | Owner reviews Workshop, metric rules, access and privacy. Record the chosen revision only after explicit selection. | Confirm live window, cart detail, business-wide visibility and sales basis. Review real collection configuration read-only. |
| LSA-02 | Verify or extend Logly group-scoped reads and add the protected traffic adapter. | Ingest/read identity fixtures, business isolation, exact periods, partial coverage and provider failures pass. |
| LSA-03 | Add canonical storefront order and product aggregates. | Reconcile totals with eligible linked orders. Repeated requests, voids, refunds, mixed units/currencies and POS orders tested. |
| LSA-04 | Instrument bag and visibility changes behind a separate flag. Build expiring live reads. | Test duplicate tabs, expiry, late updates, clear, submit, back navigation, privacy refusal, offline recovery and load. |
| LSA-05 | Implement the approved responsive report and Online store shortcut. | Independent panels, dates, comparisons, accessible charts, cart and product detail, retry and business switch work on real authorized data. |
| LSA-06 | Verify contracts, performance, permissions and merchant flows. Update assistant coverage and Brain. | Record query counts, plan evidence where needed, browser and source checks, and limits. No invented traffic. |
| LSA-07 | Separately authorized CI/CD rollout and observation. | Verify existing eligible traffic and orders end to end. Disable reads, presence writes and collection independently for rollback. |

LSA-02 through LSA-04 can proceed independently after LSA-01. The workshop
uses simulated data only. No option is selected and no implementation, provider
configuration or deployment is authorized by this plan.

## Focused verification and release criteria

- **Isolation:** two businesses and two projects; an owner of A gets no B data,
  counts or breakdown labels. Forged extra scope fields, revoked membership,
  staff, anonymous and QA requests fail before production provider access.
- **Correct aggregates:** data exceeding one event page, duplicate event IDs,
  missing visitor keys, repeated visitors across days, empty groups, tenant-local day
  boundaries, adjacent periods and zero denominators. Assert exact totals and
  distinct counts without reading a page and summing it.
- **Identity compatibility:** original capture reference → Logly stored digest →
  read scope matches. Wrong project, secret/version or group never falls back to
  unscoped data; different business names cannot affect identity.
- **Lifecycle and resilience:** retained requests/cache during business/account
  switches, logout and permission loss; timeout/429/5xx/malformed response;
  disabled/unconfigured collection; invalid/oversized date ranges. No credentials
  or private identifiers in browser/network DTOs or diagnostic output.
- **Repository checks:** follow `docs/testing.md`: offline doctor, inspect
  `test:quick --plan`, scoped fast source checks, relevant events/API/Dashboard
  types and assistant H01/H02. New canonical query needs a reviewed assistant
  impact record. Logly runs its corresponding focused query/auth/contract checks.
- **UI:** one representative authorized existing-data Dashboard session with
  date change, empty/error and business-switch/back behavior; use existing
  `qa:smoke` workflow. No sales/payments, merchant fixtures, extra theme/device
  matrix or deployment to repair a failed test. Ordinary QA data is excluded from
  collection, so QA smoke cannot prove live ingestion; use an injected read
  boundary locally and record that limitation explicitly.
- **Hosted:** only after separate rollout authorization, prove actual existing
  eligible-business events appear in the intended project and exact scoped
  report. Preview keeps existing collection refusal; verify Preview with safe
  isolated read fixtures, never by weakening that gate. A hosted collection-off
  or no-traffic result remains an honest unavailable/empty result, not acceptance.

Operational rollback disables the report read feature/credential without
changing storefront commerce or deleting history. Rollout configuration should
separately control reporting reads and collection; report reads must not turn on
tracking. Pricing/retention/credential privileges and actual target readiness are
implementation-time facts to inspect, not assumptions made by this plan.

## Assistant and Brain impact

Assistant access is **planned**: the future canonical read is
`storefrontAnalytics.summary`, with the same fresh OWNER/ADMIN business scope.
V1 ships a Dashboard report only; no new model tool or WhatsApp response is
authorized by this plan. At implementation, classify the procedure explicitly in
assistant coverage and record why conversational access is deferred. Never expose
Logly keys, visitor-level data or a broader read endpoint to the model.

The original October verification receipt is preserved in Git at `0622283e2`.
