# Service concierge review · 13 December 2026

[Compare three directions](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-concierge?rev=a4169604-fb47-4636-a19d-1266f743504f&screen=index.html) in the Factory template library.
Service concierge v6 continues the implemented v5 Home and About screens
(`2e72dbdf-1db0-48d4-8bdf-7dfd2f174ca7`). Product remains
`service-concierge@2.0.0`. The owner selected **01 Waveform v1** before implementation.
Workshop event `ddfee111-999d-4b60-9d89-27bf38c870a7`. No deployment.

- [01 Waveform](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-concierge-design-01?rev=52e1c9a6-ba50-44cb-9301-b5128518152f&screen=index.html) keeps service prices beside the active quote on desktop. Recommended for comparing options.
- [02 B-side](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-concierge-design-02?rev=910fe36d-d9fd-470b-9dae-becbf5d7d3a7&screen=index.html) pairs a record sleeve with a compact service menu and an inline quote.
- [03 Proof](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-concierge-design-03?rev=5761cb9a-09fc-4c08-987c-8610e02476a7&screen=index.html) uses a dark gallery of abstract tiles to select services.

Source lives in Workshop under `work/ewatrade/storefront/template-library/concierge-studies`.
Codex authored these studies after Claude Opus 5.5 at high effort failed
authentication before producing any work. Both sample businesses are fictional.
Artwork uses local SVG geometry. The studies use the project's shadcn RadioGroup,
Input, ToggleGroup, Combobox, Button, Dialog and Accordion. Option prices stay
separate. The preview stops at a simulated request or enquiry.

## Checks

- Offline QA doctor passed. Verified the Workshop comparison and three archived
  links in Chromium. Changed service in each comparison column and checked a
  multiple-option mixing quote in each individual direction.
- At 320 px, checked all three designs with recording and print studios, six
  options, one service, services only and an empty catalog. Checked search
  recovery, disabling a quote with no selections, carrying two options into
  a request, searching for an unpriced option, item details, product enquiries
  and About FAQ. No messages, bookings, orders or payments sent.
- Checked the archived preview controls for direction, state, theme, compact
  size, collapse, reopen and reset. The compact size persisted across directions.

## Implemented locally · 13 December 2026

The existing service list now shares a column with search. Sort and availability
controls expand from a shadcn button and retain the catalog GET query.
The quote card shows each short-list option price inline. Searchable lists
and unavailable selections retain the summary. Existing request eligibility,
per-service choices and the public form handoff stay in the runtime.
Merchant media takes priority over the abstract waveform. A product-only
catalog shows the shelf without a service prompt. About keeps merchant facts
and the FAQ. No registry, database, API or publication changes.

- Chromium passed 96 strict Home and About checks on 12 existing catalog
  examples. Verified service and product navigation labels after refinement.
- Checked selection memory, disabling the action after clearing, details,
  unavailable pricing, product-only search and filters at 320 px, and FAQ.
  Verified the search and sort parameters and intercepted the selected
  service and offering IDs locally. No request or payment submitted.
- Storefront TypeScript and Biome passed. All 195 template and commerce
  tests and 343 source smoke tests passed. Smoke scope was limited to owned
  paths to exclude concurrent work. No unknown mappings.
- Dashboard web smoke passed through draft cancellation with existing local
  data. Runtime identity unverified. This is not release evidence.
