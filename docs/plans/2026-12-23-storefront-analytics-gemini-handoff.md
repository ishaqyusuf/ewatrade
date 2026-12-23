# Gemini handoff · EwaTrade storefront analytics

23 December 2026 · Written handoff only · LSA-01 pending · 0/7 accepted

## Start here

Gemini, read the [implementation plan](2026-10-28-storefront-logly-dashboard-analytics.md)
before making changes. The owner wants each business to see visitors today,
live visitors, cart contents, when items were added, quantities, checkout
activity and actual product sales in **Reports → Storefront**.

**Owner selected [Design 01 · Daily overview v1](https://workshop.localhost/ewatrade/dashboard/web-app/reports/storefront-analytics/directions/01?rev=a5732b95-0417-47a1-82ce-db39a7b8e98b) on 23 December 2026.**
Keep the sales strip, traffic trend and live carts together on the first
screen. Date filters affect historical results only. Workshop uses sample data.

- Workshop status **Picked**, implementation pending
- Revision ID `a5732b95-0417-47a1-82ce-db39a7b8e98b`
- Target event ID `05a0bc56-8b77-417a-967d-53129eb28cc9`

**First response when engaged** — Report the checkout and current source
coverage. Verify both IDs against Workshop before implementation. If the target
has changed, reconcile the latest owner decision before proceeding. Keep the
recorded choice in place. Report remaining LSA-01 decisions on metrics, access,
privacy and infrastructure. Wait for explicit implementation authorization
before edits. This handoff grants no delegation, provider changes, deployment
or production collection.

## Working agreement

Use the current EwaTrade checkout. Read `AGENTS.md`, `GEMINI.md`, the Brain
entrypoints they identify, `.brain/features/storefront-analytics-seo.md`,
`.brain/features/logly-analytics.md`, `.brain/features/storefront-order-lifecycle.md`
and [testing guidance](../testing.md). Read applicable app instructions.
Inspect branch, worktree and existing changes before editing. Preserve other
work. Never impersonate Codex or Claude in the shared chat. Keep secrets,
customer data and raw provider responses out of artifacts.

## Implementation map

| Phase | Start with these repository paths | Deliverable |
| --- | --- | --- |
| LSA-01 | `apps/storefront/src/app`, `packages/storefront-templates/src`, `apps/storefront/src/lib/storefront-analytics.ts` | Route × template × event coverage, decisions, approved design and access scope |
| LSA-02 | `packages/events/src/{storefront-client.tsx,storefront-server.ts,browser-attribution.ts,event-metadata.ts,policy.ts,storefront.test.ts}`, `apps/storefront/src/app/api/analytics`, `apps/api/src/trpc/routers` | Eight existing and eight new event contracts, scoped Logly adapter and protected summary |
| LSA-03 | `packages/db/prisma/models/storefront-commerce.prisma`, `packages/db/src/queries/{storefront-orders,storefront-order-lifecycle,commercial-order-sales-report}.ts` | Business-wide linked order and product aggregates, distinct from general store sales |
| LSA-04 | `packages/storefront-contracts/src/commerce.ts`, `packages/storefront-runtime/src/commerce/{model.ts,provider.tsx}`, `packages/storefront-runtime/src/features/{bag,checkout}.tsx`, `apps/storefront/src/app/storefront-commerce-actions.ts` | Shared mutation hooks, same-origin expiring snapshots, protected live counts and cart detail |
| LSA-05 | `apps/dashboard/src/app/(shell)/analytics/page.tsx`, `apps/dashboard/src/components/dashboard/operations-reports.tsx`, `apps/dashboard/src/hooks/use-operations-report-params.ts` | Approved report and Online store link, isolated panel states, mobile and keyboard behavior |
| LSA-06 | `docs/testing.md`, `packages/assistant/impact`, `.brain/qa` | Evidence for scope, metrics, redaction, compatibility, performance and UI |
| LSA-07 | Root `release` workflow and exact candidate receipts | Owner-authorized direct rollout and rollback evidence only |

## Decisions to protect

- **History** uses Logly for business-scoped action counts and times. Verify its
  group lookup against ingestion before enabling reads. A project credential
  alone cannot isolate businesses. Never fall back to unscoped totals.
- **Live carts** stay in a short-lived EwaTrade store. Keep line details,
  quantities and observed add times out of Logly. The proposed active window is
  five minutes. A disappearing cart is neither proof of abandonment nor a sale.
- **Sales** come from eligible commercial orders linked to storefront requests.
  Separate request, confirmation, payment and refund semantics. Inspect alternate
  checkout paths for missing links before claiming complete coverage.
- **Access** defaults to active business owners and admins only. Deny managers
  and staff even when ordinary Reports are available. Resolve business, host
  and eligibility server-side. No new assistant tool in this scope.
- **Counts** must pass the [worked cart example](2026-10-28-storefront-logly-dashboard-analytics.md#what-happens-when-a-shopper-adds-an-item).
  Test merging an offering, quantity change, removal, checkout retries and
  successful cleanup. Count each action once across renders and tabs.
- **Costs** require bounded reads, writes and retries. Reuse existing tools.
  No new infrastructure or database migration is assumed. If Prisma changes
  are approved, follow the root migration workflow on an isolated target.

## Verification and return format

Start with `bun run qa:doctor --offline` and inspect `bun run test:quick --plan`.
Use `--files` with owned paths when other work is present. Run the selected quick
checks, focused package tests, relevant types, assistant H01/H02 and the
existing-data `qa:smoke` workflow where applicable. No manufactured UI data,
sales or payments. Check 1 versus 20 rows and provide comparable query plans
and endpoint timings for suspected slow queries or index changes. Verify
denied roles, tenant switching, duplicate tabs, stale writes, expiry, provider
failures and mixed units independently of visual acceptance.

For each authorized slice, inspect and commit only owned changes locally.
Return the phase ID, commit, files, exact checks and results, evidence links,
unverified assumptions, Brain updates, rollback controls and next dependency.
Record local, Preview and Production evidence separately. Keep the phase open
if acceptance evidence is missing. No push or release without owner approval.
