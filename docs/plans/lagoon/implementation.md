# Lagoon implementation

12 December 2026. Replace the presentation in place. Preserve the controls
that govern real business availability, authorization, privacy and payments.
No parallel design builds or rollout switch. Keep implementation local until
the full redesign goes through the existing CI/CD review.

## Marketing

[Workshop 01](https://workshop.localhost/ewatrade/marketing/lagoon/directions/01)
is the visual source. The four old homepage renderers and the authenticated
design preview selector are retired. Remove any stale experience selector and
preview token from deployment configuration at release. No code reads them.

- The route calculates the existing legal and domains gates and passes only
  public data and links to the UI. The shared public layout covers contact,
  support, deletion and policy pages. Preserve publication decisions and
  the separate verified deletion flow. Auth remains owned by the dashboard.
- The search controller on home and /domains calls the existing tRPC endpoint
  after a 750 ms pause or explicit submission. One search covers both endings.
  Reject stale responses. The checking stages are local UI updates. Only an
  explicit business choice can create an intent. Do not log names or tokens.
- The store, channel transcripts and working day illustrate one shop.
  No real chat, stock move or financial mutation comes from these examples.
  The separately labelled public Assistant still loads its panel on demand.
  Its signup and chat actions use the existing contracts.
- Self-hosted DM Sans and Fraunces, static light and dark WebP horizons and
  local glyphs avoid drawing the skyline on the main thread. Preserve the
  license files. Keep the real plan catalog and approved contact destinations.
- For visual review open / at desktop and phone widths. Try a typed suffix,
  check pricing and both business choices, inspect product and service demos,
  switch to Telegram, edit a sample order and review the walkthrough and FAQ.
  Check /domains directly and test the withheld and published policy branches.

## Mobile

The selected [mobile direction](https://workshop.localhost/ewatrade/mobile/design-system/directions/01)
runs through existing Expo routes and shared components. See
[the case map](README.md) and [native conventions](../../../apps/mobile/DESIGN.md).
The shipped names of older component families remain import contracts. Every
theme uses Lagoon. Bundled fonts and horizon art avoid an opening network call.

- Shared inputs and sheets retain keyboard, validation, permission and payment
  behavior. Existing screens own their controllers and navigation.
- Shopping uses the shared floating search footer. Wait 300 ms after edits,
  cancel obsolete work and fetch subsequent pages on demand. Keep results
  virtualized. No new API procedure, database read or background schedule.
- Use the existing demo QA owner for inspection. Local iOS captures show
  Home, Orders, Goods and More. Source checks cover the form inventory,
  mounted sale editors, large text, palette, actions and catalog. This sample
  cannot certify every mapped state or platform. Signed store captures, device
  compatibility, provider acceptance and release checks remain separate.

## Dashboard

The selected [owner workspace](https://workshop.localhost/ewatrade/dashboard/web-app/overview/lagoon/directions/01)
replaces the dashboard theme and shell. The account, store selector, pinned
navigation, search, command menu, notification counts and quick actions keep
their permission gates. Dashboard typography and colors also apply to login,
signup, setup, Settings and business management. Customer storefront templates
and the document and receipt formats have their own design authorities.

- Desktop opens with the full 236px rail. A saved collapse wins. Tablet uses
  the existing rail and phones keep the menu sheet. Secondary navigation and
  Settings use the shared intent link, which warms on focus, touch or hover.
  Table settings only save after editing, with the existing 300 ms debounce,
  retry and server-side user and tenant scope check. A read-only visit sends
  no preference action, including during development effect replay.
- Catalog opens an anchored Goods or Service menu on desktop and the native
  sheet on narrow screens. The full editors retain units, variants, stock,
  categories, photos, pricing and job options where applicable. Stock correction
  remains an inventory action. Add customer stays accessible independently of
  the balance filter. Assistant preserves threads, uploads and explicit reviews.
- Signup and store setup use the current Free storefront allowance. The setup
  draft retains its existing internal plan identifiers. A plan choice alone
  cannot buy a subscription or activate paid features.
- Owner and admin Overview shows paid and outstanding amounts on orders
  created today in the business time zone. Payments against older orders stay
  in Sales. Exclude drafts, cancellations and refunds from the breakdown,
  cap applied payments per order and recognize legacy paid orders without
  payment records. Hide the breakdown on a currency mismatch. The chart
  omits unreconciled data, mixed currency, empty days and single time points.
- For owners and admins with Inventory access and products, one separate
  server read per Overview render counts active sellable stock lines in the
  selected store. It streams independently of the ledger and returns at most
  three rows, lowest available quantity first. Deduct reservations, count
  zero or negative as out, and use the saved main-unit level for positive
  shared stock. Packaged stock can be out. No automatic Inventory prefetch.
  An unavailable read never reports zero alerts.
- Up to five sales can use the detail ledger cached within the request.
  Busier days use quarter-hour totals in the same SQL statement as the summary.
  Earlier days share one group. At most 100 samples cover a 25-hour business
  day. Existing tenant, store, creator, date and status predicates still apply.
  No new endpoint, cache, job, polling or index. No account or customer fields
  go into the series.

### Local evidence on 12 December

- Marketing and dashboard builds passed locally with TypeScript. Eligible
  public marketing pages prerendered with QA disabled. The final Settings link
  and setup copy were checked in the running app after the dashboard build.
- Scoped source smoke passed for marketing (342), mobile (233) and dashboard
  (342). These sets overlap. Unrelated chat coordination and attachment files
  were excluded. Focused editor, permissions, stream and SQL tests supplement
  the smoke. The local web QA flow loaded an existing catalog, checked a draft
  amount and cancelled. The local QA label needed its store qualifier and the
  item had to be one visible in the current list. No fixture or submitted sale.
- On a disposable 45,000-order PGlite sample, six warm EXPLAIN ANALYZE runs per
  case gave median execution times of 2.49 → 3.81 ms for the owner and
  0.75 → 1.26 ms for a scoped cashier. Both plans used the existing composite
  tenant/store/creator/time index with bitmap heap access. Matched totals
  were unchanged. The extra grouping buys a bounded chart without a second
  round trip. These local timings exclude network and live database load.
- For the payment addition on 45,000 orders and 40,000 payment rows, median
  local PGlite EXPLAIN ANALYZE execution over six warm runs was 3.74 → 5.52 ms
  for owners and 1.28 → 1.30 ms for scoped cashiers. The local owner query
  call took 3.77 → 4.76 ms in separate runs. The order scope index and the
  payment order ID index cover the filters. Existing totals and chart samples
  matched. No live endpoint latency was measured.
- Native app visual review used a QA iPhone simulator. Metro also bundled for
  Android. Manual visual review on physical devices is optional. A mobile
  release requires matching Android Preview smoke, which can use an emulator.
  Native build signing, compatibility, listing images, live provider checks and
  CI gates are separate from dashboard implementation. Do not promote a local receipt. Use the CI/CD thread for
  a single coordinated release request once ready. Roll back through the
  previously accepted artifacts if needed.
