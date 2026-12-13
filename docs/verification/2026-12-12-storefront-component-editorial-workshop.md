# Component editorial review · 12 December 2026

[Compare all three](https://workshop.localhost/ewatrade/storefront/template-library/directions/component-editorial?rev=98374e27-48fb-4749-b17b-166c73305f3e&screen=index.html) in the Factory library.
Component editorial v4 continues the implemented v3 Home and About screens
(`39a759e6-c69a-428c-9c76-71d82642a2a0`). The owner chose **01 Assembly v1** for
`component-editorial@2.0.0`. Workshop recorded selection event
`7bf07210-0f20-46d3-831e-b7a59ec1423b` before implementation. No deployment.

- [01 Assembly](https://workshop.localhost/ewatrade/storefront/template-library/directions/component-editorial-design-01?rev=95165ed6-3919-45d9-a139-e0dd4b525f86&screen=index.html) pairs a shoppable cover with a four-column collection on desktop. Recommended for showing a lead item while keeping browsing easy.
- [02 Typecase](https://workshop.localhost/ewatrade/storefront/template-library/directions/component-editorial-design-02?rev=1400987c-ae27-469e-a934-8a19dd0c55c9&screen=index.html) gives the first screen to browsing, with a category index beside three large product tiles per row on desktop.
- [03 Orbit](https://workshop.localhost/ewatrade/storefront/template-library/directions/component-editorial-design-03?rev=d8c2ec1a-0ca4-47b8-ae67-f6df78841ecc&screen=index.html) puts a single item in the spotlight above a compact price list.

Source lives under `work/ewatrade/storefront/template-library/component-studies`
in Workshop. The designs share local sample data, procedural canvas shapes,
and the project’s shadcn Button, ToggleGroup, SelectControl, Input, Field,
Dialog and Accordion. Merchants can supply their own images. The samples
contain no photography. Shop actions stay local. The review stops before
order submission, messages, appointments and payments.

Codex authored these studies after Claude Opus 5.5 at high effort returned a
subscription access error before producing any design work.

## Checks

- Offline QA doctor passed. Verified the restored shared Workshop viewer,
  the archived comparison and all three direction links in Chromium.
- Checked Home and About, search, clearing a miss, category filtering,
  price sorting, changing the featured item, product details and FAQ.
- All three archived options passed size selection, adding two large items,
  the ₦112,000 subtotal, review, decrement to ₦56,000 and removal.
- At 320px, checked all three layouts with homeware, stationery, mixed
  product and service, enquiry only, one product and empty catalogs.
  Checked simulated enquiry and service handoffs. Verified saved preview
  controls for direction, shop, theme, compact size, panel collapse and reset.

## Product verification · 13 December 2026

Assembly shares Atelier’s selection and focus handling between the cover
and collection. The existing storefront supplies shadcn controls, listing
URLs, item details, quantity and bag. Eight static WebP shapes derived from
the approved Workshop solids replace initials in the cover, grid and product
dialog. Merchant artwork takes precedence. A merchant cover adds a first slide.
The bag badge counts distinct lines, consistent with the shared bag sheet.

- Strict local Chromium checks passed for all 96 Home and About combinations
  across 12 existing catalogs and four widths from 320 to 1280 px.
- Verified mobile feature navigation, matching item, focus return on Escape,
  search focus, two units at ₦4,500, ₦9,000 subtotal, decrement and removal.
  On desktop, inspected search and sort form submissions before navigation
  and selected size 42 at ₦13,000. No order, message or payment submitted.
- Storefront TypeScript and Biome passed. All 193 storefront template and
  commerce tests passed. All 343 source smoke tests passed with scope limited
  to owned paths to exclude concurrent work. No unknown mappings.
- Existing-data local web QA passed through draft cancellation. Runtime
  identity was unverified. This result does not qualify for release.
