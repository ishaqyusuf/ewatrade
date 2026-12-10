# EwaTrade store listing artwork

The opening proof uses the existing Precision Rise lockup and Cal Sans display
type in a light green composition. A single benefit leads each card. The crop
keeps the useful part of the real app large and leaves the interface pixels
unaltered apart from proportional resizing and the rounded outer crop.

## Full gallery proof

The owner approved the opening treatment and requested light mode everywhere
on 10 December. The review package contains six cards each at 1080 × 1920
Android and 1320 × 2868 iPhone, six 2064 × 2752 iPad layout studies, an
additional six iPhone medium proofs at 1206 × 2622 for Apple’s observed
required slot, and a 1024 × 500 Play feature graphic. It includes full-size
PNGs, editable SVGs, original app references, a thumbnail sheet, readable
boards, and a receipt with hashes and crop coordinates.

All app references are light mode. The gallery captions and receipt identify
the actual source device for each image. Several cards use references from a
different handset, and all iPad layout studies use handset references.
The crops use QA-only app activity in English with NGN examples. The Android
Preview Home has recent synthetic orders and no sales on the day of capture.
The final opening capture should show an active day. The synthetic QA screens
in this gallery are for local design review. The release set needs fresh
native captures from the selected signed candidates, with release entitlement
and locale evidence.
[Historical device and fixture receipt](../../../.brain/qa/2026-10-17-mobile-phase1-acceptance.md)

Edit copy and capture crops in `gallery-cards.json`. Edit layout, palette, type
size and placement in `render-proof.mjs`. Its named SVG layers preserve the
backdrop, wordmark, headline outlines, and app capture separately. From the
repository root, use the existing Bun dependencies to recreate the package.

```sh
bun docs/releases/store-listing-artwork/render-proof.mjs /path/to/output /path/to/package/raw
```

The third argument is optional in the original checkout while the historical
capture folders are present. The renderer verifies the source hashes and PNG
dimensions, color depth and opacity.

## Capture and release handoff

Use one approved synthetic owner workspace on the selected signed build for each
platform. A combined retail and service demo could use **Kora Paper & Print**
with A5 Notebooks and Kraft Gift Bags. Two ₦2,500 notebooks and three ₦650 bags
total ₦6,950. A demo payment of ₦4,000 on that amount leaves ₦2,950 outstanding.
Use the balances, quantities and timestamps shown by the app when capturing.

| Order | Headline | Capture and review | Draft Play alt text |
| --- | --- | --- | --- |
| 1 | Run your business from your phone | Owner Home with an active demo day, workspace name and sales activity. | EwaTrade Home for a demo business, showing today’s sales, order activity and shortcuts. |
| 2 | Record a sale at the counter | Start a catalog sale. Show the item names, quantities and naira total. Use a draft screen. | EwaTrade New sale for a demo business, showing catalog items, quantities and the naira total. |
| 3 | Know what’s in stock | Open the same product’s stock detail. Show on-hand quantity, unit, and one recent movement if present. | EwaTrade stock detail for a demo product, showing its on-hand quantity, unit and recent movement. |
| 4 | Track orders and payments | Open an existing demo order with a visible status, amount paid and balance due. | EwaTrade order detail showing the order status, recorded payment and outstanding balance. |
| 5 | Manage jobs from intake to completion | Open an existing demo service job showing status and its next step. Use “Manage jobs from intake to pickup” when the selected signed capture clearly shows pickup. | EwaTrade service job showing progress stages, assignment and queued work. |
| 6 | See how your business is doing | Open the operational Reports summary with demo Sales, Received and Still owed. The Orders sales summary is a reasonable proof reference. | EwaTrade sales summary showing sales and open balances for the selected period. |

Revise the draft Play alt text from the exact export. The 1024 × 500 Play
feature graphic centers the existing brand lockup and tagline with room for
store overlays and edge cropping. Draft alt text is “ẸwáTrade logo with the
tagline Come. Trade. Together. on a light green background.”

### Candidate evidence to record

- Record each raw filename and SHA-256, device model and OS, app ID, display
  version, build number, installed signing or delivery evidence, app runtime or
  update ID, workspace role, entitlement and plan. Tie each final export to
  that record and to the exact review candidate.
- Confirm the store listing locale and launch territories. Use a matching
  English app locale and an NGN demo workspace for the English artwork. Record
  the currency and actual app locale separately.
- Confirm the shown flows under the intended entitlement. Add an explicit paid
  feature label where applicable. Keep store-facing claims limited to the
  evidenced capability and capture.
- Capture in portrait with the app in a stable state. Keep consistent appearance
  and text size within each gallery. Inspect for real names and contact details,
  recording overlays, clipped amounts and UI work that is still loading.
- Verify every final crop against the raw screen, full-size PNG and storefront
  thumbnail. Retain the exact six-image order, final alt text and source evidence
  for each gallery.

## Current store inventory

The 10 December Play review read back the default English (US) listing. Its six
phone screenshots are Home, Quick Sale, Product Details, Business Tools, Sale
Customer, then Product Setup (`01, 04, 03, 06, 05, 02`). The matching local
files pass the v32 manifest hashes. The existing feature graphic is archived as
`play-feature-graphic-v1.png`. The review package includes a copy of the local
files and their order.
[10 December Play readback](../../verification/2026-12-10-google-play-review.md)
· [Historical Play asset provenance](../../../.brain/launch/android-v32-native-qa-2026-10-12.md)
· [Play default listing](https://play.google.com/console/u/0/developers/9017957593475991384/app/4972793687190568960/store-listings/0)

The authenticated Apple review on 10 December confirmed **four iPhone medium
screenshots at 1206 × 2622** and **four 13-inch iPad screenshots at 2064 ×
2752** in English (US), with TestFlight 1.0.0 (10) selected for the review.
Apple exposes the existing file order and dimensions, with no capture-build
provenance. The 1320 × 2868 iPhone proofs are an additional supported size.
Lead with the observed medium slot when preparing the signed replacement.
[Apple review checkpoint](../../verification/2026-12-10-ios-app-review.md)
· [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
· [Google Play preview asset requirements](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)

## Financial Reports disclosure

The October Android reference shows a prominent amber “Partial financial
records” notice. In the current source the header shows “Recorded entries
only” and a “Partial records” pill, with an expandable “What’s missing from
this report” row. The November Workshop selected report tabs and kept that
qualification. It is meaningful because the financial totals reflect posted
entries while coverage of order sales, stock costs and starting balances is
incomplete. The gallery uses an operational order-sales summary, which shows
sales activity without suggesting a complete accounting statement.

A tighter mobile treatment would use one quiet “Recorded entries only”
caption directly under the headline amount and a “What’s missing?” disclosure
for the three plain-language coverage gaps. Preserve the disclosure, accounting
semantics, snapshot links and any genuine error or imbalance notices.
[Native screen](../../../apps/mobile/src/components/mobile/finance-reports/finance-reports-screen.tsx)
· [Finance reporting history](../../../.brain/features/finance-reporting.md)
· [November Workshop and implementation](../../../.brain/tasks/2026-11-30-ui-quality-audit.md)
