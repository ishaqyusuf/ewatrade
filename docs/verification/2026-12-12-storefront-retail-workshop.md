# Retail Editorial design review · 12 December 2026

## Image-ready layouts · Quiet editorial v6

[Compare 04–06](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial?rev=34cd4a24-d9c0-4a74-8daf-ce268197a446&screen=screen.html). These are interactive Workshop studies.
Folio v2 remains unchanged at `fb1c3559-3974-4bf5-81ea-21a21e7d380c`.
The owner chose 05 Atelier v1, revision `95a12eb1-e4ae-45e5-a2e2-831f30baa00c`.
Workshop recorded selection `d3086865-3bac-40bc-9b55-6554be716cb1` before implementation.
No deployment.

- [04 Cinema](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-04?rev=762b323f-c775-4bfe-a20b-e96fa36a58dc&screen=index.html) opens with a full-width collection cover.
- [05 Atelier](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-05?rev=95a12eb1-e4ae-45e5-a2e2-831f30baa00c&screen=index.html) keeps Folio’s typography and pairs two shoppable spaces. Recommended for a curated collection.
- [06 Gallery](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-06?rev=fd9b7db1-de3d-401f-8f58-94aa5602b609&screen=index.html) opens directly on products, filters and prices.

Choose Image spaces in an individual preview to switch between tonal CSS
placeholders, plain blocks and no image spaces. No pictures or external
image requests are needed. The simulated storefront uses the same Senne
merchandise and ordering flow throughout. Source lives in Workshop under
`work/ewatrade/storefront/template-library/retail-studies/image-ready`.
Codex took over when the requested Opus 5.5 high-effort run lacked subscription access.

Verified desktop and phone layouts in Chromium. Checked 13 store states per
direction at 320px for page overflow and image elements. Tested search, filters,
About, detail expansion, sizes, bag removal and simulated requests. Two medium
and one large jacket totalled ₦372,000. Verified the archived comparison and
each saved preview, including image modes, compact sizing, theme, store switch,
panel collapse and reopen, reset and adding an item. No order or message sent.

### Product implementation and checks

Retail Editorial 2.0.0 uses Atelier. Up to six slots pair items in catalog
order. A custom cover takes the first slot. One item stands alone and a
hidden collection never contributes featured items. The paired links and
the grid open the same detail dialog. Missing photos use tonal CSS and item
initials. Merchants retain control of their media and copy. The image display
switches in Workshop are review tools only.

Atelier and Catalog Shopfront v3 use the project's shadcn components from
`@ewatrade/ui`, including Button, InputGroup, SelectControl, DateControl,
Accordion and Catalog's RadioGroup. Links retain their destinations. Search
and filters start collapsed at seven items, as in Shopfront v3. Filtered or
paginated views retain access to the controls. No new endpoints or publication
changes.

Local Chromium checks covered featured links, the shared dialog, grid and list
views, search focus, both carousels, image enlargement, a small order card and
service selection. Both templates submitted the selected sort, availability
and search values to the form handler. Each bag showed ₦26,000 for two size
42 items at ₦13,000. Six 320px Catalog checks reported only a target-size
warning for the visually hidden inputs inside the service radios. Clicking the
full service label selected its radio and changed the request button.

The strict Atelier screenshot run checked 96 pages across 12 existing synthetic
businesses, Home and About, at four widths. No findings. Retail Editorial has no
pinned pixel baselines. Storefront TypeScript, Biome, 186 template and commerce
tests and 343 owned-path source tests passed. Concurrent edits were excluded
from the source smoke. Dashboard web smoke passed locally with a temporary
configuration using the same QA identity, role and business, its current
store label and a visible in-stock item at the displayed price. The saved
profile label and item were stale. The test cancelled the draft before
submission. Runtime identity was unverified, so this is local evidence only. No order, payment or message was sent.

## Earlier text layouts · Quiet editorial v5

[Compare all three](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial?rev=7b5f102b-3a94-4f9c-89c7-25cc4a4c8da9&screen=screen.html) in the Factory template library.
Quiet editorial v5 continues retail-editorial v3, implemented revision
`db2d86a5-4c52-4a51-99ca-2fbee785b042`. Earlier previews remain in history.

Storefront previews may use neutral placeholders to show where merchant images
will appear. Avoid sample photos like the earlier campaign shots and any
depictions of people or other living things. This preference applies only to
preview content. Merchants remain free to upload their own images.
The current previews contain no image assets.

- [01 Poster](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-01?rev=feefd998-f408-4816-855f-a85b472bd447&screen=index.html) pairs oversized typography with solid colour.
- [02 Folio](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-02?rev=fb1c3559-3974-4bf5-81ea-21a21e7d380c&screen=index.html) pairs two pieces with material details, finish swatches and prices. Recommended for boutiques.
- [03 Index](https://workshop.localhost/ewatrade/storefront/template-library/directions/retail-editorial-design-03?rev=663d2525-f5b2-4457-ac57-bc0c23087940&screen=index.html) opens on the price list with filters and direct product actions.

Senne is a fictional label. The three previews share prices, stock, search,
filters, sizes, About, bag and simulated request flow. Source under
`work/ewatrade/storefront/template-library/retail-studies/type-edition`.
Codex authored the study after Opus 5.5 high effort stopped on subscription access.

Chromium checked desktop and mobile. All 13 states per direction at 320px had
no images or horizontal page overflow. Two M jackets and one L jacket totalled
₦372,000 across separate size lines. Tested removal, simulated request, search,
filters and About. Verified the archived comparison, each preview, compact size,
dark theme, single-product state, collapse and reopen, reset and adding a size.
No selection, product change, deployment, real order, payment or message.
