# Storefront analytics for business owners

Revised 23 December 2026 · Written plan · 0/7 delivery phases accepted

**Owner selected [Design 01 · Daily overview v1](https://workshop.localhost/ewatrade/dashboard/web-app/reports/storefront-analytics/directions/01?rev=a5732b95-0417-47a1-82ce-db39a7b8e98b)** · [Gemini handoff](2026-12-23-storefront-analytics-gemini-handoff.md)

Workshop recorded the pick on 23 December 2026 under target event
`05a0bc56-8b77-417a-967d-53129eb28cc9`. Implementation remains pending.

Give owners one place to answer four questions. How many people visited today?
Who is shopping right now, in aggregate? What's in their carts? Which products
actually sold? Open **Reports → Storefront** from the business dashboard or a
shortcut in Online store. Keep operational Reports intact. Show the business name,
all-store scope, local time and last update. Default to Today.

## What exists

The October plan (`0622283e2`) described traffic. The December revision
(`4de0faef8`) added live carts and linked sales. This revision adds timestamped
cart actions, counts and coverage criteria. The source reviewed at
`c47bfccff` has no merchant storefront report or protected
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
| Products in carts | Show distinct catalog products, distinct offering lines and total quantity by selling unit. Count the same product once across the live set for unique products. Count each cart containing it once for product reach. Sum its quantities across eligible carts by compatible unit. |
| Shopping actions | Count accepted, deduplicated additions, edits, removals, manual clears, cart opens and checkout starts in each time bucket. A shopper can take many actions. Show when actions happened in business time and when the active cart last changed. |
| Products selling / units sold | Distinct catalog products sold and quantities of sale lines by product, variant and selling unit. Rank by units within comparable units, expose value and in-cart quantities separately. Keep incompatible measures separate. Use order-time labels for archived items. |
| Storefront orders / sales | Count qualifying linked orders once by order creation time. Exclude draft, cancelled and refunded orders per Reports. Use canonical order value by currency, independent of payment status. Product values use canonical line amounts. Explain delivery, discounts and rounding differences. Never mix POS sales, request subtotals, cart estimates or cash received into this measure. |
| Other activity | Secondary counts of page and item views, WhatsApp clicks, shares and request starts/submissions from existing scoped events. Clicks indicate intent. Browser-observed submissions can differ from accepted orders. |

Defer visitor-level paths, abandonment estimates and outreach, funnel percentages,
per-product browsing history, campaigns and per-store traffic until attribution
and permission rules support them. The event group identifies the whole business. No retrospective
cart history or invented per-product views. Do not infer lost revenue from
unsubmitted bags. Only report sales history with verified source links.

## What happens when a shopper adds an item

At 10:02 someone adds two small shirts. At 10:04 they add another small
shirt, then a large shirt at 10:05. The dashboard should show **three adds,
one active cart, one product, two lines and four pieces**. At 10:06 the
shopper changes the small quantity from three to one. That is one edit.
Two pieces remain. At 10:07 they remove the large shirt. One line and
one piece remain. At 10:08 they open checkout. The single cart moves into
the checkout subset. A successful request clears it without counting a
manual removal or a sale. Only a qualifying linked order contributes to sales.

After five minutes of inactivity the live view forgets the cart. Historical
action counts remain subject to Logly retention. A returning shopper's restored
bag can reappear with unknown add times. Restoration never creates new adds.
Use the first and last observed add times for each current line while it is
live. Keep these unchanged on quantity edits. Removing and re-adding starts a
new line lifetime. Display “first seen” if the original add was unobserved.
Historical charts answer **when shoppers added items** in aggregate.
Reconstructing an individual cart after expiry is outside this scope.

## Event contract

Keep the eight existing names. Verify each template's call sites against
the table. The storefront currently allows only `/`, `/about` and
`/service-request`. Add exact `/shop`, `/services` and `/checkout` support
in both storefront gates and the shared route sanitizer (`/shop` currently
becomes `/other`). Reject private paths before normalization, including
tokenized children of allowed paths. Never forward query strings, item
parameters, fragments, receipts, account screens or preview routes.

| Existing event | Meaning and limits |
| --- | --- |
| `site_visit` | First eligible observation per stored browser per UTC day, tagged new or returning. Use distinct browser keys across eligible events for local-day totals. |
| `page_view` | Eligible public navigation. Guard against duplicate policy refreshes and rerenders. |
| `storefront_item_viewed` | Opened detail. Deduplicate within a mounted route. Only product or service category survives. |
| `storefront_whatsapp_clicked` | Outbound click. Message delivery is unknown. |
| `storefront_request_started` / `storefront_request_submitted` | Existing request CTA and observed service-request success. Keep commerce submissions separate. |
| `storefront_link_shared` / `storefront_backlink_clicked` | Successful share or copy, and click on the EwaTrade attribution link. |

Proposed additions use the literal prefix `storefront_` shown below. Emit a
single event per successful transition, with the existing event ID, version,
UTC occurrence time and normalized route. Keep historical metadata minimal.
Allow only reviewed scalars such as `item_count` (post-change distinct eligible
products, omitted if uncertain) and fixed outcome codes. Suppress sensitive
actions at source. Require the same schema in the client, shared policy,
storefront server and collector. Reject out-of-bounds counts and unknown values.

| Proposed event | Exact trigger | Exclude |
| --- | --- | --- |
| `storefront_cart_opened` | Closed to visible, including an empty bag | Renders while open |
| `storefront_cart_item_added` | Successful add, including a merge into an existing offering | Rejected adds, hydration, tab sync |
| `storefront_cart_quantity_changed` | Explicit quantity edit with a real positive delta or decrease | Merge via Add, unchanged value, zero removal |
| `storefront_cart_item_removed` | Explicit removal, including quantity reduced to zero | Clearing all or completing a request |
| `storefront_cart_cleared` | Shopper explicitly empties a nonempty bag | Submit cleanup, expiry, removing the final line individually |
| `storefront_checkout_started` | First visible, nonempty checkout entry per attempt | Refresh, rerender, another tab observing that attempt |
| `storefront_checkout_failed` | Submitted attempt ends with a known rejection | Free text, network uncertainty, retries of that attempt |
| `storefront_order_request_submitted` | Browser observes accepted commerce request once per stable submission | Replayed response, service request, payment or sale |

On returning to shopping, keep the cart but leave checkout. A deliberate
new entry after leaving starts another attempt. Keep a short-lived dedupe
key for submit retries in the browser. Never expose submission IDs to Logly.
A timeout is an unknown outcome. Reconcile through the existing idempotent
request flow. Count accepted requests independently from persisted records.
Use server-side orders for sales and handle later cancellations and refunds at
read time. Never derive a conversion rate by dividing unrelated event totals.

## Live and commerce contracts

- Keep Logly for historical traffic. Use a separate, short-lived EwaTrade
  presence store for active browsers and carts. Never send bag contents to
  Logly. Derive business and published site on the server using the existing
  storefront resolver. Respect the same collection controls, privacy preferences
  and QA exclusions. Require a privacy review before capture, including
  suppression of sensitive catalog lines and small-group disclosure risks.
- Send presence heartbeats from visible, recently used pages at most once per
  minute per browser and business, coalescing tabs. Stop when hidden or idle.
  Send changed state promptly on add, edit, remove or checkout. Coalesce rapid
  snapshots separately from individual historical events. Deduplicate
  retries, ignore older revisions and clear on empty bag or successful request.
  Enforce five-minute expiry even on disconnect. Expire tombstones after the
  replay window. Discard malformed, stale or cross-tenant input and rate-limit
  writes. Validate item ownership, quantities and price estimates server-side.
  Cap payloads and label partial results. Never block shopping on telemetry.
- Use a shared expiring store across instances. Decide the implementation and
  cost before adding infrastructure. Key by resolved business, site and opaque
  cart generation. Use server time for freshness and an increasing revision
  across tabs. A heartbeat cannot overwrite lines or advance last-change time.
  A terminal update closes that generation. A delayed write cannot reopen it.
  Never use an in-process map for production or write every heartbeat into
  the order database. Verify physical deletion separately from read expiry.
- Send only an allowlisted projection to a same-origin storefront handler.
  Resolve offerings in one bounded lookup against the current published
  catalog. Derive product, option, eligible labels, unit and price there.
  Reuse decimal quantity rules, integer minor units and currency separation.
  Never serialize a whole bag, checkout draft, preferred date or form.
  Suppress sensitive lines before transmission and rendering. Exclude them
  from derived counts and label partial totals without revealing the reason.
  If safe classification is unavailable, disable detail capture.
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

## Implementation phases

Use the existing LSA IDs for commits and evidence. LSA-01 gates all product
work. LSA-02, 03 and 04 can proceed independently against the agreed contracts.
Verify the full read path before accepting LSA-05. LSA-06 covers integration.
Keep LSA-07 separate from implementation. Workshop uses simulated data.

### LSA-01 · Confirm scope for Daily overview

- [x] Record the owner's choice of 01 · Daily overview, revision
  `a5732b95-0417-47a1-82ce-db39a7b8e98b`.
- [ ] Review cart timestamps, unit breakdowns and action trends against that
  revision. For a missing interaction, revise the same Workshop design and
  obtain a selection before implementing it.
- [ ] Confirm business-wide OWNER/ADMIN access, five-minute live window,
  sensitive-product rules, retention, time comparisons, linked-order sales,
  and the boundary between action history and short-lived cart details.
- [ ] Inventory public route and template coverage, storefront requests and
  other order paths. Check current Logly project readiness and group-scoped
  reads with authorized read-only evidence. Record unknowns explicitly.
  Agree on the expiring store, maximum payload, write rate and cost budget.

**Exit** — Record the design, metric dictionary, approved privacy rules,
contracts and explicit implementation authorization. Escalate missing decisions.

### LSA-02 · Measure traffic and shopping actions

- [ ] Share the public route policy, audit existing eight events and add the
  eight actions above behind an independent switch. Emit from shared commerce
  operations and checkout outcomes. Ensure a failed analytics call never
  changes shopping state. Deduplicate by event ID on retries before aggregation.
- [ ] Verify the Logly contract below the EwaTrade read boundary. If the
  required scope is unavailable, document the Logly-side work separately.
  Keep traffic unavailable until it passes. Sales and live work can continue.
- [ ] Implement protected `storefrontAnalytics.summary` with event totals,
  distinct visitors, business-time series, comparable windows, coverage dates
  and freshness. Use hourly buckets for Today and daily buckets for ranges.
  Keep prior counts independent when new events begin partway through a range.

**Exit** — Test every allowed route and event, denial paths and duplicate
delivery. Two merchants sharing a project see only their own counts, including
trends and prior periods. No customer, item or cart identifier reaches Logly.

### LSA-03 · Reconcile storefront orders and product sales

- [ ] Implement protected `storefrontAnalytics.sales`. Share date and access
  checks with summary. Group accepted commerce requests by submission time.
  Resolve linked commercial orders by business and store, counting each once
  by creation time. Requests and orders can fall in different periods.
- [ ] Aggregate order totals separately from lines to prevent join inflation.
  Include top products, option and unit detail, quantities, line values,
  currencies, distinct product count and order count. Use a stable cursor and
  correct full-set totals. Flag gaps in historical source links.

**Exit** — Reconcile against known eligible orders and lines. Cover multiple
stores, duplicate submission, later confirmation, edited quantities, discounts,
partial payments, cancelled/refunded orders, archived products and unrelated POS.

### LSA-04 · Show live visitors and carts

- [ ] Add a separately controlled same-origin presence writer and an expiring
  store. Project successful bag mutations from the same hooks as LSA-02.
  Keep activity, last change and line-add times separate. Enforce visibility,
  consent, origin, host, site, version, rate, replay and expiry rules.
- [ ] Implement protected `storefrontAnalytics.live` for visitors, active carts,
  checkout subset, product totals, cart pages and detail. Return a server
  as-of time and expiry. Recheck scope for every detail or cursor request.
  Keep live data out of shared caches, permanent histories and exports.

**Exit** — Replay the shirt example above. Also test a fractional unit,
rejected 21st line, two tabs, memory-only cart, restored bag, out-of-order
delivery, sensitive goods, expiry, a successful submission and a failed one.
Verify two server instances agree. Expiry never generates a sale or abandonment.

### LSA-05 · Build Reports → Storefront

- [ ] Preserve Design 01's first screen with the sales strip, traffic trend
  and live carts together. Keep the existing report shell and add
  the Online store shortcut. Keep sales, service and inventory reports intact.
  Label business-wide scope even when an individual store is selected.
- [ ] Connect independent traffic, live and sales panels. Include anonymous
  cart inspection with last addition, quantities and estimated subtotal,
  product performance, action trends, dates, comparison windows and freshness.
  Keep live counts separate from historical action counts.
- [ ] Cover unpublished, setup, empty, partial, stale, retry and denied states.
  Clear sensitive detail immediately on expiry, loss of access or scope change.
  Verify keyboard navigation, readable chart alternatives and mobile layout.

**Exit** — Owner/admin can explain what changed, what is in carts now and
what actually sold. Losing one source leaves the others usable. Switching
business never flashes another merchant's data.

### LSA-06 · Validate the end-to-end result

- [ ] Run the focused checks below and attach a receipt per source, including
  contract versions, role matrix, denied data flows, isolated failure results,
  query counts and costs. Compare the public client, collector and report
  against one deterministic timeline with retries and a business-day boundary.
- [ ] Verify build dependencies, assistant coverage and impact, update Brain
  and record the exact candidate, selected design and outstanding hosted gates.

**Exit** — Record local acceptance and limitations. A simulated report or local
smoke cannot establish customer traffic, provider delivery or release approval.

### LSA-07 · Release only with separate owner authorization

- [ ] Check in-flight work and use project release tools directly from the
  originating conversation while CI/CD routing is paused. Verify the same
  candidate in Preview with production collection disabled. Preserve the last
  known good candidate and apply existing release gates.
- [ ] With explicit target approval, enable in stages. Verify eligible
  production ingest and business-scoped aggregates, then presence expiry and
  linked sales, then expose the report to the agreed audience. Observe existing
  activity only. Record first verified coverage, normalized route volume,
  CPU per 1,000 requests, latency, errors, stale panels and provider cost.
- [ ] On scope leakage disable affected reads and writes immediately, purge
  affected live state and investigate. For load or delivery regressions,
  disable the affected panel, polling, presence writes or new event capture
  independently. Revert the candidate if necessary. Preserve orders and bags.

**Exit** — Record target-specific evidence, rollback controls and owner
acceptance. No hosted work is authorized by this document.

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
