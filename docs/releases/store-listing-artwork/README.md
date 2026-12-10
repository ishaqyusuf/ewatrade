# EwaTrade store listing artwork

The opening proof uses the existing Precision Rise lockup and Cal Sans display
type in a light green composition. A single benefit leads each card. The crop
keeps the useful part of the real app large and leaves the interface pixels
unaltered apart from proportional resizing and the rounded outer crop.

## Opening proof

The review package contains three cards at each requested canvas size, full-size
PNGs, editable SVGs, an HTML gallery, a 135-pixel thumbnail sheet, a 306-pixel
layout sheet, the six original PNGs, and a receipt with hashes and crop
coordinates. The three 13-inch iPad compositions use iPhone references. The
frame is sized to accept native iPad content at the next pass.

Android is a Galaxy S24 Ultra running EwaTrade Dev in dark mode. iPhone is an
iPhone 15 Pro simulator running EwaTrade Dev in light mode. Both used the
synthetic Jawdah Poultry QA workspace and local API on 17–18 October 2026. The
dates, filenames, and source hashes are in `opening-cards.json`. Proof
headlines and captured UI are in English with NGN examples. Historical
observations include Home activity, a ₦5,500 checkout draft, and Layer feed
stock counted in bags. The app builds, plan coverage and country availability
for release require signed-candidate evidence.
[Historical device and fixture receipt](../../../.brain/qa/2026-10-17-mobile-phase1-acceptance.md)

Edit copy and capture crops in `opening-cards.json`. Edit layout, palette, type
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
| 5 | Manage jobs from intake to pickup | Open an existing demo service job showing status and pickup or due time. If pickup is unavailable, use “Manage jobs from intake to completion” and describe the observed state. | EwaTrade service job showing its status and scheduled pickup time. |
| 6 | See how your business is doing | Open the available Reports or Finance summary with actual demo sales and collections values. | EwaTrade business summary showing sales and collections for the selected period. |

Revise alt text from the exact export. For the separate Play feature graphic,
use a 1024 × 500 composition built from the approved identity, with the focal
point near center and room for store overlays and edge cropping. Approve the
composition and its alt text after the opening cards are reviewed.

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

The 29 September Apple receipt showed empty iPhone and iPad sets. The 20 October
receipt showed **Dynamic Island medium iPhone 0/10** and a separate **13-inch
iPad** tab. The Apple review owner encountered the sign-in gate on 10 December.
Current counts, media sets, locales, order and the selected build require
authenticated readback. The requested 1320 × 2868 proof is valid for Apple’s
large iPhone slot. Confirm the actual slot before export. Keep the requested
2064 × 2752 iPad deliverable if the selected binary supports iPad.
[Apple review checkpoint](../../verification/2026-12-10-ios-app-review.md)
· [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
· [Google Play preview asset requirements](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)
