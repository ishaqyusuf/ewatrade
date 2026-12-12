# Lagoon launch audit · 12 December 2026

**Hold public submission.** This review covers the local implementation through
e9338e3ae. No application changes or releases were made during the audit.

## Google Play draft

The [EwaTrade English (US) listing](https://play.google.com/console/u/0/developers/9017957593475991384/app/4972793687190568960/store-listings/default/edit)
confirmed the save. Reload showed feature.png (1024 × 500) and six 1080 × 1920
phone images, 01.png through 06.png, in order. The existing icon remains.
All seven local inputs matched the Lagoon package receipt by SHA-256.
The gallery uses Workshop renders of synthetic Orí Botanics activity.
The upload supersedes the earlier keep-existing-images instruction for the
Play draft only. No review submission, Apple change or deployment occurred.

## Fix before launch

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

## Interaction follow-up

- When a requested domain is taken, the reducer automatically selects an
  available alternative. Replace the generic availability notice with the
  requested and suggested names. Check Enter, blur and signup handoff.
- Recheck floating controls over phone Catalog and Orders rows. Verify each
  obscured action remains reachable by scroll and keyboard.
- Recheck Goods and Service editor submission, customer creation and Assistant
  responses with authorized QA data. Prior evidence shows form entry and
  draft cancellation. It does not establish persisted edits or provider replies.

## Evidence and limits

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
