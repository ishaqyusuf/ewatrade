# EwaTrade store listing artwork

The opening proof uses the existing Precision Rise lockup and Cal Sans display
type in a light green composition. A single benefit leads each card. The crop
keeps the useful part of the real app large and leaves the interface pixels
unaltered apart from proportional resizing and the rounded outer crop.

The gallery now uses the 03 Close-up treatment picked in the
[Workshop](https://workshop.localhost/ewatrade/marketing/store-listing) on
11 December 2026. A handset with the full screen sits on a brand-green band, and
a close-up cropped from the same capture lies over the detail it enlarges.
`gallery-cards.json` holds each close-up rectangle and `lensBottomAt`, the
capture row the close-up's bottom edge lines up with. When signed captures
replace these, verify every close-up rectangle and both of its edges: the
receipt's `coveredRows` should fall in gaps between rows, and the renderer
warns when they do not. The iPad cards use the ipad-01 Bleed layout picked in
the Workshop, where the iPad runs off the bottom of the card at a gap between
rows and the renderer also warns when that bleed cuts a row.

## Full gallery proof

The owner approved the opening treatment and requested light mode everywhere
on 10 December. The review package contains six cards each at 1080 × 1920
Android and 1320 × 2868 iPhone, six 2064 × 2752 iPad layout studies, an
additional six iPhone medium proofs at 1206 × 2622 for Apple’s observed
required slot, and a 1024 × 500 Play feature graphic. It includes full-size
PNGs, editable SVGs, original app references, a thumbnail sheet, readable
boards, and a receipt with hashes and crop coordinates.

All current proof cards show real light-mode app screens from **Kora Paper &
Print**, the synthetic local Development workspace. There are six iPhone and
six native 13-inch iPad source captures. The Android layouts use the iPhone
captures as labeled design references. The sale artwork shows the ordinary
checkout review, where the Quick Fill control is absent. It shows the basket
and total before confirmation. The original app pixels are kept inside the
editable SVGs, and each source file is included in the review package.

The gallery leads with the full-size PNGs. The thumbnail grid is a separate
storefront-scale check. The raster exporter resamples the source crop once
at the size used in the final PNG. Open each full-resolution PNG to inspect
small app text.

The release set needs fresh native captures from the selected signed candidates,
with release entitlement and locale evidence.
[Kora capture content and QA fixture](demo-records.md)

Edit copy and capture crops in `gallery-cards.json`. Edit layout, palette, type
size and placement in `render-proof.mjs`. Its named SVG layers preserve the
backdrop, wordmark, headline outlines, and app capture separately. From the
repository root, use the existing Bun dependencies to recreate the package.

```sh
bun docs/releases/store-listing-artwork/render-proof.mjs /path/to/output /path/to/package/raw
```

The third argument is optional in the original checkout while the local
capture folders are present. The renderer verifies the source hashes and PNG
dimensions, color depth and opacity.

## Capture and release handoff

Use one synthetic owner workspace on each selected signed build. The
[Kora Paper & Print demo records](demo-records.md) define the same basket,
stock movement, part-paid order, service job and period totals across all
six images.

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

## Upload receipt — 10 December 2026

The new `play-feature-graphic.png` was uploaded to the default English (US)
Google Play listing and saved as a draft. The editor showed the new filename
and 1024 × 500 dimensions after a reload. It still listed the six original
phone screenshots in the same order. The uploaded file is an opaque RGB PNG
with SHA-256 `b1a5d2c46a7230ea3bc4abc4b8626c477ca5c0540f14fc21952bfd3802bf2ef5`.
The Play asset details exposed title and tags but no alt text field. The
graphic's alt text is recorded above. The listing draft awaits review
submission. [Google Play draft editor](https://play.google.com/console/u/0/developers/9017957593475991384/app/4972793687190568960/store-listings/default/edit)

| Screenshot set | Candidate observed | Remaining dependency |
| --- | --- | --- |
| Android phone | Play-installed `com.ewatrade.app` 1.0.0 (37) on the Samsung Galaxy S24 Ultra. | The app opened to sign-in. The Kora dataset is on the local Development backend. Capture needs an authenticated Kora workspace with verified role, plan and records on the candidate's backend. |
| iPhone | `com.ewatrade.app` 1.0.0 (10) is installed on the paired iPhone 15 Pro Max. | iPhone Mirroring requires the Mac login. Capture needs access to the signed app and the populated Kora workspace. |
| 13-inch iPad | Xcode listed the 13-inch iPads as simulators. The paired physical iPad mini was unavailable. | Capture needs a 13-inch iPad running the signed build with access to the same populated Kora workspace. |

App Store Connect showed build 10 Waiting for Review. Apple locks screenshot
uploads and edits in that state. The existing version and its asset sets
remain in review. [App Store Connect version](https://appstoreconnect.apple.com/apps/6815837585/distribution/ios/version/inflight)
· [Apple review status rules](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-submission-statuses/)

### Signed setup follow-up

The owner approved recreating the Kora sample records on the signed app. The
Samsung disconnected after launching build 37. A fresh, separate Google Play
emulator installed the exact Play universal APK whose SHA-256 matches the
[review receipt](../../verification/2026-12-10-google-play-review.md#decision-candidate-and-reuse).
Launching it redirected to Google Play sign-in, so that install produced no
usable EwaTrade captures. Use the Play-installed build on the Samsung or a
separate device already signed into the approved Play testing account.

Production delivered the operator's sign-in emails. The two verification
attempts returned `BAD_REQUEST` without opening a session. Production runtime
logs confirmed both failures. Dashboard email-code sign-in uses the same API
and reported its request limit. No Production Kora workspace or sample
records were created, and there were no screenshot uploads. Apple still
showed Waiting for Review on the subsequent check.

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
