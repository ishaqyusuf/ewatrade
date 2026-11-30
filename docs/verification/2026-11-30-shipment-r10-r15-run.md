# Shipment R10–R15 run — 30 November 2026

Status: **dashboard R10–R15 pass after five fixes; phone screens covered by the
mounted fixture only (no emulator).** Technical run on QA data; not T9 launch
credit. T9 reruns these cases later.

## Environment

- Business **Claude Web Test Farms** (QA, Growth plan), Main store, owner
  `claude-web-1018@ishaq.qa.test` signed in through the local email code
  (`/api/auth/login-code`, dev code). The in-app browser pane was signed in to
  another session's business, so the run used a private headless Playwright
  context against `https://ewatrade-dashboard.localhost`.
- QA-profile sessions (QA Quick Fill) got 403 on every Finance and Inventory
  read at the time of the run (another session had `qa-access.ts` open);
  normal sessions were fine. Not investigated here.
- Shared API on 3095 (`bun run --hot src/local.ts`, started 09:28) did not pick
  up the router change in `82a2b3c52`; it was not restarted because another
  session owns it. That fix is proven by its router test, not yet in the UI.
- Host load 500–850 (four booted iOS simulators from other sessions); the
  Android emulator was gone, so no phone run.

## Shipment entered (dashboard)

`QA R10-R15 mixed consignment`, Mile 12 Packaging Traders, `QA-R10-1130`,
expected 10 Dec. Freight **USD 35**. Rates CNY 221.80, USD 1,612.35.

| Line | Qty | Price | Goods (kobo) |
| --- | ---: | --- | ---: |
| Egg crates (empty) · Piece | 50 | CNY 2.10 | 2,328,900 |
| Poultry drinker 5L · Piece | 6 | USD 7.40 | 7,158,834 |
| Grower feed 25kg · Bag | 4 | NGN 13,250 | 5,300,000 |
| New product "Feeder tray 3kg" | 8 | CNY 9.90 | 1,756,656 |

## Results

| Case | Check | Result |
| --- | --- | --- |
| R10 | Draft keeps name/supplier/reference/expected date, list shows Draft "4 of 4 still to come"; stock unchanged (Egg crates 410 rev 2, Drinker 9 rev 2) | Pass |
| R11 | Lines, quantities, currencies, prices and the unmapped new product name survive save, by-hand edit, reopen and re-confirm | Pass |
| R12 | Save with no CNY rate refused ("Enter a rate for CNY."); rates stored per currency with source and date; goods ₦165,443.90 and freight ₦56,432.25 match hand calculation | Pass |
| R13 | By value: landed each ₦624.66 / ₦16,001.14 / ₦17,769.52 / ₦2,944.81 (largest remainder, to the kobo). By hand: unbalanced shares refused before saving (**bug 1**), balanced shares saved, landed each ₦565.78 / ₦16,931.39 / ₦17,000.00 / ₦2,999.85. Zero-value goods: unit test only | Pass |
| R14 | Arrival 1 (20 crates, 6 drinkers): bills 1,131,560 + 10,350,000, stock +20/+6, "Part arrived". Double-click sent one request. Over-quantity refused on save. Backdated arrival refused (**bug 2** wording). Arrival 2 (30 crates, 3 feed): 1,697,340 + 5,100,000, stock +30/+3. Close short with reason (**gap 1**): status Closed short, "2 of 4 won't arrive" (**bug 3**). Racing and duplicate arrivals: DB test | Pass |
| R15 | Drinker landed ₦16,931.39 → ₦17,250 needs a reason, change +₦1,911.66 (= 6 × 17,250 − 101,588.34); Reopen hidden after it. Prices ₦4,500 → ₦19,500 and ₦14,900 → ₦18,500 as revisioned price changes with the shipment reason. Earlier bills keep their cost: DB test | Pass |
| Cancel | New draft "QA cancel check" cancelled with a reason, no stock or bill | Pass |
| R10–R15 phone | No emulator (see environment). Mounted fixture runs the real mobile screens for arrivals, prices, mapping and cancel | Blocked (device) |
| Stale revision | Second tab confirmed first; first tab's Confirm refused 409 "This information changed. Refresh and try again."; reload, Reopen to edit, Confirm again | Pass |

## Fixes (committed by path)

1. `1ade03de6` By-hand freight shares that don't add up were sent and failed
   with "Something went wrong". Both apps now stop with "Share the last ₦X of
   freight before saving." / "The shares are ₦X more than the freight."
2. `82a2b3c52` Every shipment FinanceError/CatalogError refusal reached people
   as "Something went wrong. Please try again." (the public error only passes
   rule-rejected messages). Shipment procedures now pass the rule's words.
   The same masking affects all other `financeProcedure` routes (follow-up).
3. `03742c5cf` Backdated arrival said "A costed receipt cannot precede its
   latest valuation event." Now "This arrival is dated before the last stock
   change of an item in it. Pick a later arrival date."
4. `50ae1689b` No way to cancel a shipment or close it short (T1 `close` had no
   UI). Both apps add Cancel shipment / Close short with a reason; closed
   records show the reason. Not in the workshop: needs a design look.
5. `81a1c307e` Closed/cancelled records and list rows said "Still to come";
   now "Won't arrive".

Tests: `504bcccb6` DB case for stale revisions (update/confirm/adjust), edit
after confirm, reopen/re-confirm, by-hand override + value split, adjustment
after a partial arrival (earlier bill unchanged, pool value 4,420,000), racing
arrivals (one wins), duplicate arrival sent at once (recorded once), close
short then refuse; plus the backdated refusal. `62e986995` mounted Cancel on
both apps. Checks: DB integration 2/2 (63 assertions), utils shipments 16/16,
router 6/6, mounted steps 11/11, db/api/dashboard/mobile `tsc` clean for these
files, mobile ESLint, Biome on changed files.

## Deferred (owner decisions)

- **Freight on what never arrives.** On close short, freight and adjustments on
  unarrived lines are never billed (this run: ₦6,432.25 freight on the feeder
  trays and ₦3,750 of the last feed bag's freight). Expense it, spread it over
  what arrived, or bill the supplier? Accounting policy.
- **Free/zero-price lines.** A line with no goods value and no freight share has
  no landed cost and cannot be received ("has no landed cost to receive").
  Receive free samples at zero cost? Accounting policy.
- **New product created from the shipment.** The workshop says "Added to
  Catalog when you save"; today the product is added in Catalog and mapped at
  arrival. Creating it needs unit, category and price defaults: product
  decision.
- **Several freight charges / currencies per shipment** (T1 has one). Needs a
  per-charge split basis and a schema extension.
- **Close/Cancel design.** Implemented plainly without a workshop; owner
  should confirm wording and placement.

Data left in the QA business: shipment above (Closed short, two bills to Mile
12 Packaging Traders ₦182,789.00), "QA cancel check" (Cancelled), stock
Egg crates +50, Poultry drinker +6, Grower feed +3, new prices ₦19,500 and
₦18,500. Nothing deleted.
