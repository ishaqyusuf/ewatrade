# API database query audit · 1 December 2026

The optimized API is live on Production at `528a53e344b98427df3dd9375ca17648aac4bfd6`. Commit `b6d443119d29df817efc6ab5167c1018e59bb81a` in the shared checkout batches the service-inbox lookups and aggregates payment totals in PostgreSQL. All three affected authenticated QA endpoints returned matching response bodies. [Production commit](https://github.com/ishaqyusuf/ewatrade/commit/528a53e344b98427df3dd9375ca17648aac4bfd6).

## Route coverage

The inventory describes the current project checkout at the query fix. The release candidate sits on an older Production base. Counts include mounted paths and shared dispatch entries, so adding them does not give a count of distinct public URLs.

| Surface | Coverage |
| --- | --- |
| Canonical tRPC API | 910 resolver registrations, including 904 present in the Production build configuration and six restricted to local/QA |
| Canonical Hono API | 95 HTTP method/path pairs and 15 middleware or dispatch registrations |
| Standalone Oversight API | 28 HTTP method/path pairs and six middleware or dispatch registrations. Some handlers also mount on the canonical API |
| Dashboard, Marketing, Storefront and POS | 114 explicit Next.js method exports across 95 route files, including 13 QA-only files. Also 13 configured rewrites |
| Better Auth | 32 method/path pairs across 30 SDK endpoints behind the Hono dispatcher |
| Local voice gateway | Three method/path pairs. The gateway uses memory and local HTTP |
| Shared traces | 27 rows including the tRPC context, procedure guards and three Next.js middleware entries |

Start at the method or procedure in [routes.tsv](routes.tsv). Combine the handler with its shared paths and matching ordered Hono middleware. The entry nodes link to [helpers.tsv](helpers.tsv), which gives possible callees, direct query sites and indirect calls. Look up the site IDs in [query-sites.tsv](query-sites.tsv) for source locations, filters, order keys, projected relation candidates and literal SQL relations. Better Auth rows identify the installed SDK entry and its adapter operations. Next.js rewrites name the canonical API destination.

The 1,243 inventory rows come from runtime router registrations, TypeScript exports and static forwarding configuration. The source trace follows imported workspace functions, composed handlers, middleware, Prisma calls, SQL and relation projections. It records 8,112 helper nodes and 6,359 possible query sites. Alternative branches and injected dependency objects can contribute multiple candidate paths. Twenty-four tRPC resolvers have no statically located handler query. Their context and guards can still perform reads.

The [indirect call inventory](indirect-calls.tsv) lists 1,129 callback, injection and provider locations. These include value transformations and external I/O. At least one appears in 449 tRPC handler traces. [Source bindings](indirect-bindings.tsv) link 794 of those locations to 2,024 possible implementations via typed object properties, call arguments and defaults. The remaining 335 have no such source binding. This is full registration coverage with partial resolution of dynamic dispatch. Only the three changed endpoints below have observed whole-request SQL counts. Relation fields are projected candidates, and one Prisma call can compile to several joins or statements.

## Authenticated endpoint measurements

| tRPC query | Response size | SQL calls before → after | Median time before → after |
| --- | ---: | ---: | ---: |
| `storefrontRequests.services` | 2 visible requests | 8 → 6 | 1,208.2 → 1,069.2 ms |
| `orders.paymentTotals` | 39 qualifying payments | 6 → 5 | 1,015.7 → 834.9 ms |
| `orders.payments` | 20 displayed payments | 8 → 7 | 1,236.9 → 1,123.8 ms |

Each sample called the full Hono HTTP handler in-process using the existing QA Owner profile for that route. Request authentication, scope resolution, SQL, serialization and response parsing are included. Each variant used a warm-up and five timed requests from the same machine against the guarded remote Neon Development database. Client-to-Vercel transit, Production load and cold starts are outside these measurements. Body fingerprints matched for all three routes. The baseline profile-revocation call omitted the required contract version after samples were saved. The temporary authorization had a configured expiry. The corrected diagnostic revoked its own grant.

## PostgreSQL execution plans

PostgreSQL 17.12 executed the SQL produced by the application's Prisma adapter using `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` in a read-only transaction. The recordings retain one plan per distinct SQL text for each workload, including actual rows, loops, cache blocks, scan and sort types. Identical statement shapes with differing binds are counted in the workload but planned once. Samples used the same inputs and existing QA business rows. Parameter values, credentials and customer data are excluded. [Plan trees, statement counts and individual timings](measurements.json).

| Repository operation | SQL calls | Median elapsed | PostgreSQL execution, one sample per distinct shape |
| --- | ---: | ---: | --- |
| Inbox, 1 visible request | 3 → 2 | 602.1 → 406.7 ms | Page 0.630 → 0.620 ms. Old quote and order 0.175 and 0.097 ms. New batch 0.215 ms |
| Inbox, 6 visible requests with 4 accepted | 11 → 2 | 615.1 → 422.2 ms | Page 0.556 → 0.529 ms. Old single quote and order 0.133 and 0.095 ms. New batch 0.514 ms |
| Payment totals, 39 payments, 1 currency | 2 → 1 | 400.4 → 200.5 ms | Currency discovery 0.101 ms and method aggregate 0.402 ms → single aggregate 0.155 ms |
| Payment totals, 7 matching payments with store, creator, date, method and text criteria | 3 → 2 | 600.8 → 399.8 ms | Actor resolution 0.086 → 0.088 ms. Old discovery and aggregate 0.120 and 0.275 ms. New aggregate 0.193 ms |

The inbox reads its already-authorized page and loads quote summaries for the displayed IDs. It preserves cursor ordering and skips the second statement on an empty page. Before the change each row incurred a quote lookup and each accepted quote incurred another lookup for the order. A focused test covers empty, single-row and 50-row pages. Joined relations retain the latest non-draft quote version, tenant-scoped accepted order, open payment link and latest eligible report.

The payment query filters orders and payments before grouping on order currency and payment method. The list and totals share the resolved actor and order scope. Read-only synthetic PostgreSQL relations containing 1, 4 and 12 currencies exercised the generated SQL and produced equal results with 2, 5 and 13 baseline calls versus one each after the change. This scaling check is separate from the existing-data timings. Nine inbox and 18 payment comparisons ran at repeatable-read isolation, including cursor continuation, empty tenant/store scope, creator filters, method combinations, date boundaries and literal wildcard search. The finance and visibility tests cover additional role refusals.

## Scans and indexes

The [database index inventory](indexes.tsv) records the installed indexes and cumulative scan statistics for 441 public QA tables. Cumulative tuple counts include all workloads. This database did not expose `pg_stat_statements` for per-query attribution.

| Read shape | Observation and decision |
| --- | --- |
| Inbox pagination | 6 of 9 context rows matched. The table occupied one heap page in the plan. A tenant/created-time/ID index could serve a much larger directory. This fixture offers no meaningful proof of a gain. Existing quote source and quote-version composite keys support the batch lookups |
| Payment totals | The unfiltered tenant report used a hash join on 139 payments and 178 orders, with 5 and 12 shared buffer hits and zero reads at those scans. The filters retained 39 payments and 63 orders. Broad aggregation over these small inputs favors sequential reads |
| Readiness account count | Exact count, 10 rows, one shared block, 0.046 ms. Keep the sequential scan |
| QA selection expiry | The largest QA relation held over 52,000 estimated rows. The read equivalent of an authorization/expiry cleanup used the existing composite index, returning 768 rows in 16.813 ms. The cleanup mutation itself was not executed |
| Service-commerce policy audit by tenant/store/time | A foreign-key screen of tables above 1,000 estimated rows found `storeId` without a leading standalone index here. The report used the existing tenant/store/time bitmap index, yielding 40 candidates and 16 matches in 1.843 ms. This predicate does not justify a second store index |

The performance change adds zero indexes and requires no migration. New indexes would consume disk and add maintenance on writes. A larger isolated dataset or a live slow-query sample would be needed to justify one of the speculative indexes above.

## Other query growth worth isolating

The source scan flagged 245 query locations inside a loop or callback. Some are retry paths, transaction steps or fixed-size input processing. The following have identifiable data-dependent work.

| Path | Why it remains open |
| --- | --- |
| Staff stock scope checks | Per-balance-source authorization can perform one lookup per submitted ID. A batch change must preserve missing-ID handling, refusals and transaction/locking behavior |
| `finance.registerPurchase` | Up to 10 input lines each resolve a balance and unit inside a money transaction. Representative posting, rollback and concurrency acceptance need disposable data |
| Account privacy ownership handover | Peer-owner counts can repeat per membership. These decisions guard account closure and require transaction-level parity |
| `catalog.attentionSummary` | The exact summary can visit an entire eligible catalog in chunks of 500. Work scales with catalog size even though reads are batched |

The configured disposable write-performance target expired on 13 October. No mutation was profiled on a shared database. The read results above cannot establish write-path performance or Production percentiles.

## Validation and release

- Offline QA doctor passed. Fast source checks scoped to this change passed 288 tests with 1,856 assertions. Five focused files passed 50 tests with 415 assertions. The isolated release candidate passed the same fast and focused checks. DB and API TypeScript checks, the mobile payments source contract, the assistant impact check and 199 assistant/channel tests passed on the audited checkout.
- The approved independent checkout starts at the API revision verified in Production, `a7f98a409fad658c6b1c44f59465f62ae9a74daa`. Candidate commit `10d2294658fe6cbfcbce3c28e6c00641c2f9d207` contains the ten query-change files. Commit `e544bf21` refreshes the required source inventories for existing procedures and commit `528a53e3` updates six assistant test fixtures to match the deployed interfaces. The tests retain their existing assertions, including refusals and fresh-authority checks. The release checkout excludes the shared local branch's other work.
- Vercel reported deployment `dpl_FyX3kvDgDgnLrEnSVirc3UMEkAu1` ready on the Production API alias at the base revision. Three existing Production probes returned JSON and HTTP 200, covering health, auth session and legal publication. These probes do not exercise the authenticated staff inbox.
- The configured Production database has 161 migration ledger entries versus 196 migrations in the pinned checkout. The recorded checksums matched, with no incomplete ledger entries. Direct catalog comparison of 17 relevant tables found five service-context fields absent. Both versions of the inbox query select two of them, `readyAt` and `cancelledAt`. A full read-only Prisma diff of the candidate against Production also found one enum, three table alterations, four new tables, ten indexes and six foreign keys. A general schema push would include independent feature changes.
- The Production base already failed its [GitHub assistant gate](https://github.com/ishaqyusuf/ewatrade/actions/runs/46427472435). Both candidate inventory checks and H02 impact passed after the release-only corrections. Six phase-regression failures reproduced using the base source. All 271 assistant tests passed after the test fixture updates, with 1,869 assertions.
- Shared Preview initially pointed to `15e0754f`. Another release moved it to `b6d443119` before the authorized replacement. At preflight, all seven Preview component tags pointed to that earlier checkout. Preview database metadata confirmed both columns already exist there. The owner approved replacing shared Preview and approved a scoped Production database push for just the two inbox columns. The reviewed scoped Prisma diff contains one additive statement and no changes to other tables or indexes.
- The release tool deployed candidate `528a53e3` to Preview. Its browser smoke passed at 20:02:03 UTC on 1 December after reusing the repository's installed Chromium. The first smoke attempt in the isolated checkout could not launch its browser. The passing receipt verified the API and Dashboard artifacts, QA sign-in, exact account selection, a populated catalog and the sale-draft total. The draft was cancelled. Separate authenticated Preview requests returned HTTP 200 with the expected shape for all three changed procedures (0 service requests, 3 qualifying payments and 3 displayed payments for this profile).
- Before Production rollout, the API, Dashboard and Marketing aliases all resolved to the same base commit `a7f98a40`. A second Prisma diff reproduced the exact approved SQL, SHA-256 `72fef5df840d3c855a3de6681496627ade9de8f87868b72330c90f5cbe3f9cb2`. The guarded scoped push completed in 11.69 seconds. Both nullable timestamps were present and selectable afterward. Prisma returned an empty scoped post-diff. The ledger still had 161 entries with zero unfinished. Three other service-context columns remain absent, and the broader migration retains its previous ledger state.

### Production verification

The root release tool deployed the Preview-tested candidate from the clean isolated checkout. Remote `main` and the three selected Production release tags all resolve to `528a53e344b98427df3dd9375ca17648aac4bfd6`. The release readiness check and the [GitHub assistant gates](https://github.com/ishaqyusuf/ewatrade/actions/runs/46733476827) passed. The planner reported environment-key warnings relative to older component tags. The candidate introduced no environment keys and this release made no environment changes.

| Verified Production alias | Vercel deployment ID | State |
| --- | --- | --- |
| `api.ewatrade.com` | `dpl_5HWTCd9T44FNEMCcdHDCWaAjXwH3` | READY at candidate |
| `dashboard.ewatrade.com` | `dpl_EpkYMiLapu38BuT6oaiPKsFMLgrW` | READY at candidate |
| `www.ewatrade.com` | `dpl_GvuBqxsqtN4bPcjdUtRf37dfPT3g` | READY at candidate |

Fresh Production requests returned HTTP 200 with the expected JSON at `/health`, `/api/auth/get-session` and `/api/trpc/auth.legalPublication`. Anonymous requests to each of the three optimized protected routes returned the expected HTTP 401 and `UNAUTHORIZED`. Authenticated behavior was checked in Preview using its existing QA account. The release output did not provide per-route Production invocation counts, CPU per 1,000 requests or latency percentiles. The reported latency figures above are QA measurements.
