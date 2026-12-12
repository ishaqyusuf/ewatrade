# Catalog design review · 12 December 2026

## Refined 01 · Shopfront v3

The owner favored 01 and requested another design pass. Review
[Shopfront v3](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4-design-01?rev=4128ca3d-9852-4d22-bfbe-9890515b0db5&screen=index.html)
or [compare all three in Catalog v5](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4?rev=395363b3-c7f7-44f5-8a46-234a38271b02&screen=screen.html).
02 and 03 retain their earlier designs. The owner approved 01 v3 for implementation.
Workshop selection `caf5d090-b66f-40f3-a494-15ce12db828a` precedes the product edit.

### Product verification

Catalog v4 (2.0.0) uses merchant photos, text and theme, a manual cover carousel,
collection view and search controls, option-aware quantity pricing and a running
bag subtotal. The single-product order card retains its stock and channel rules.
Photo-light stores open in list view. No registry, publication or checkout change.

Local Chromium checked desktop grid/list and search, phone navigation and carousel,
320px long names and dark, single-item and no-photo stores. On stock-and-variants,
size 42 at ₦13,000 × 2 showed ₦26,000 in both the dialog and bag. Existing QA
artwork is synthetic. No sale submitted. Storefront TypeScript, Biome, 26 focused
tests and 342 owned-path source smoke tests passed. Dashboard web smoke stopped
at QA profile selection before checkout. No deployment.

### Design preview history

Codex took over after the Opus 5.5 high-effort run stopped before writing
because its subscription was unavailable. Workshop source is under
`work/ewatrade/storefront/template-library/catalog-atelier/shopfront-refinement`.
The cover retains the room photograph with a shorter crop, swipe navigation
and clearer text contrast. The product sheet calculates the selected quantity
and price. A persistent bag shows the running subtotal. Single-product shops
can add directly from the cover. Shops without photos use a price list.

Chromium checked 13 local sample states at 320px with no page overflow or
broken images. Verified the saved desktop and 390 × 844 previews. The first
two prices end at 762px in the phone view. Two bowls and one linen set
totalled ₦69,000. Additional checks covered simulated swipe events, filters,
search, removal, keyboard dismissal, mock requests, theme and size controls,
reset, switching designs and the archived three-way comparison. No real
checkout, messaging, account or provider actions were exercised.

## Earlier comparison · Catalog v4

Start the seven-template refresh with Catalog. The owner wants an international
visual standard with realistic merchandise and local details where appropriate.
Forma is a fictional Lagos homeware shop. All three designs use the same naira
prices and bundled Commerce Studio photographs, with attribution in the assets.

[Compare the three phone layouts](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4?rev=fd67a2bd-3072-49df-83e3-9c08c9425e23&screen=screen.html)
or [change the shop, theme and viewport](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4?rev=fd67a2bd-3072-49df-83e3-9c08c9425e23&screen=index.html).
The comparison is Catalog v4 in Workshop. The product pin remains `catalog-v4@2.0.0`.

| Exact Workshop revision | Focus |
| --- | --- |
| [01 Shopfront v2](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4-design-01?rev=5dfac286-0b99-470d-bbd4-5e7ebdccdcd8&screen=index.html) | Recommended. Show the room before the collection. |
| [02 Market Board v2](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4-design-02?rev=6c4ba06d-fb2b-4ab8-8496-6f988b6f4b17&screen=index.html) | Show prices and quick add immediately. |
| [03 Quiet Ledger v2](https://workshop.localhost/ewatrade/storefront/template-library/directions/catalog-v4-design-03?rev=61e92a1e-1102-4cf5-a968-850f43d600f6&screen=index.html) | Feature a single object above a compact index. |

Codex authored these after the Claude Opus 5.5 high-effort run stopped before
writing due to subscription availability. Workshop source lives under
`work/ewatrade/storefront/template-library/catalog-atelier`. The study continues
Shopfront v1 and reuses the store-shape study's catalog facts and fixtures.
Preserve earlier implementation receipts and shared customer flows.

Chromium checks covered desktop and phone, including 12 store states at 320px
per design, search, filters, bag totals, simulated requests and About navigation.
Verified the archived comparison, three numbered revisions, item-to-bag actions,
size, direction, state, theme, panel collapse/reopen and reset. The shared viewer
may retain the earlier screen label until refresh. Use the exact links above.

The later v3 selection above supersedes this initial review. These are local design previews. Real checkout, messaging, customer
accounts and review submission remain outside this design check. No deployment.
