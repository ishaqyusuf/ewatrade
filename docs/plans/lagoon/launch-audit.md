# Lagoon launch audit · 12 December 2026

## Local follow-up · 12 December 2026

**Keep the listing in draft until release checks pass.** Google Play confirmed
the English (US) draft save. Reload showed Lagoon-feature.png (1024 × 500)
and Lagoon-01.png through Lagoon-06.png (1080 × 1920) in that order.
The icon stayed unchanged. These replace the earlier Workshop renders.
The local gallery uses six screenshots each from Android, iPhone and iPad.
Both iPhone sizes share one source set. No submission, Apple upload or
deployment occurred.

- **Money and stock** · 4f94dd0a1 guards each mixed-currency period separately.
  Catalog uses active-store on-hand less reserved and withholds ambiguous counts.
  Alert links scope Inventory to the active store and preserve the saved preference.
- **Business day** · 026342bfc and a39ef0010 use the existing tenant context
  for timezone, recalculate date windows on resume and midnight, and fall back
  to device time for older or invalid responses.
- **Interaction** · f896a1f54 preserves the requested domain ending through Enter
  and makes alternatives explicit. Narrow dashboard actions moved to the header.
  Orders and More have space to scroll clear of the dock. 8d5e5d1db and
  1d8a2247f update checks, sign-in navigation and singular report labels.
- **Store images** · Kora Paper & Print development data. The walk-in checkout
  is an unsubmitted ₦3,150 draft. Order 002 shows ₦5,000 paid and ₦7,200 due.
  Ready and handed over remain distinct. The month report labels receipts
  separately from sales and explains payments on earlier orders.

Local web smoke passed using existing records. Checked desktop and narrow
dashboard routes, assistant dismissal, draft cancellation and a simulated
taken-domain response. Native Android and iOS used development builds.
Focused tests passed and the scoped source smoke passed 343 checks.
Concurrent storefront work and an unrelated unmapped PDF were excluded.
Mobile full typecheck hit the heap limit. Changed-file diagnostics passed.
The complete Maestro suite was not rerun.

Before launch, verify matching Preview web and Android smoke, signed billing
(the emulator could not initialize billing), staff permissions and provider
responses. Check persisted editor actions in an authorized test environment.
Do not infer production readiness from local screenshots.

## Original audit · historical findings before corrections

This review covers the local implementation through
e9338e3ae. No application changes or releases were made during the audit.

### Initial Google Play draft

The [EwaTrade English (US) listing](https://play.google.com/console/u/0/developers/9017957593475991384/app/4972793687190568960/store-listings/default/edit)
confirmed the save. Reload showed feature.png (1024 × 500) and six 1080 × 1920
phone images, 01.png through 06.png, in order. The existing icon remains.
All seven local inputs matched the Lagoon package receipt by SHA-256.
The gallery uses Workshop renders of synthetic Orí Botanics activity.
The upload supersedes the earlier keep-existing-images instruction for the
Play draft only. No review submission, Apple change or deployment occurred.

### Original issues

1. **Separate currencies.** In packages/db/src/queries/dashboard-overview.ts
   the payment breakdown guards mixed currencies while the daily and monthly
   totals sum all orders. overview-metrics.tsx formats both as store currency.
   Test a foreign order today and another earlier in the month. Each period
   should show separate totals or explicitly withhold a combined amount.
2. **Correct Catalog availability.** packages/db/src/queries/catalog-directory.ts
   takes the first stock source by creation time. The phone collection labels
   its on-hand quantity as “left”. Use available quantities after reservations,
   scoped to store and sellable balances. Avoid adding unlike units or variants.
3. **Keep stock links scoped.** Overview links pass a filter and optionally a
   name. Inventory honors its saved all-store preference before filtering.
   Reproduced with groupInventoryStores and filterInventory. A store with 2
   units at a threshold of 3 produces one result. Combining a second store
   with 10 units produces 12 and zero results. Open the selected store from
   the alert without overwriting the user's normal Inventory preference.
4. **Align business days.** Mobile green-till-home-model.ts and orders-screen.tsx
   use device midnight. Dashboard uses business time. Test different zones
   and a screen kept open through midnight. Refresh date bounds on resume.
5. **Match the listing to the app.** Recheck all six images on Android.
   Card 02 should match actual checkout actions. Card 05 should distinguish
   Ready from Handed over. Card 06 says “Received on today’s sales” but
   report-periods.ts includes payments received today on older orders.
   Verify with a prior-day order paid today. Match Home's actual attention
   rows and navigation labels on card 01. Preserve the artwork direction.

### Original interaction follow-up

- When a requested domain is taken, the reducer automatically selects an
  available alternative. Replace the generic availability notice with the
  requested and suggested names. Check Enter, blur and signup handoff.
- Recheck floating controls over phone Catalog and Orders rows. Verify each
  obscured action remains reachable by scroll and keyboard.
- Recheck Goods and Service editor submission, customer creation and Assistant
  responses with authorized QA data. Prior evidence shows form entry and
  draft cancellation. It does not establish persisted edits or provider replies.

### Initial evidence and limits

Reviewed implemented source and prior QA captures, including phone marketing,
dashboard editors and iOS Home, Orders and Goods. The marketing WhatsApp and
Telegram examples are simulations. Live domain intent, provider latency,
staff sessions, full native traversal and release acceptance remain unverified.
54 focused tests passed across domain search state, inventory view and grouping,
catalog directory, mobile report periods and Home. These document current
behavior, including automatic fallback. The broad source plan included an
unrelated unmapped PDF and concurrent storefront work. No full-suite claim.
After fixes, retest affected paths and use the matching Preview web and Android
checks through the coordinated release process.
