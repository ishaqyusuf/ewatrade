# Request desk review · 12 December 2026

[Compare all three](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-desk?rev=705a40cc-cd60-4c77-a6ea-cba71b987f0e&screen=index.html) in the Factory template library.
Request desk v4 continues the implemented v3 Home and About screens
(`7e94bbf8-f64f-4e1d-9154-f50313c4bb6c`). The product remains on
`service-desk@2.0.0`. The owner selected 01 Swatchbook before implementation. No deployment.

- [01 Swatchbook](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-desk-design-01?rev=842ac979-8d9a-4b47-bc0e-761b01bd131c&screen=index.html) keeps the price and selected option alongside the directory on desktop. Recommended for an easy comparison.
- [02 Rate sheet](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-desk-design-02?rev=b4b2f235-8702-4aa5-ba40-d7a08b7aec33&screen=index.html) fits more services into a compact price list.
- [03 Editions](https://workshop.localhost/ewatrade/storefront/template-library/directions/service-desk-design-03?rev=4bf12bf2-d993-4165-8f31-4e2eb05abf6d&screen=index.html) leads with abstract print samples in a gallery.

Workshop source lives under `work/ewatrade/storefront/template-library/request-desk-studies`.
The React previews bundle the project's shadcn Button, Input, SelectControl,
Dialog and Accordion components. Samples are local SVG and CSS. The print
studio and laundry are fictional. Requests, sharing and WhatsApp stop at a
simulated handoff. No data sent. Codex took over after Opus 5.5 at high effort
reported unavailable subscription access before writing any files.

Local Chromium checks covered search, categories, clearing a miss, About,
FAQ, changing an option, listed prices and simulated requests on desktop.
At 320px all three passed for print, laundry, quote only, one service and
empty states. Verified the archived comparison, a poster request in each
saved direction, and switching direction, theme, laundry, compact size,
panel collapse and reopen, and reset. Offline QA doctor passed.

## Implemented locally · 12 December 2026

The Factory selection for `service-desk-design-01` v1 is revision
`842ac979-8d9a-4b47-bc0e-761b01bd131c`, event
`c37165c7-05f9-4432-a913-53456892eb33`. It applies to Request desk 2.0.0.
The fan uses merchant initials. Merchant logos, selected covers, service
photos and illustrations take precedence over the abstract defaults.

On desktop, the first service appears beside the list without recording a
view. Opening a service selects its own options and price. Compact canvases
use a shadcn dialog. The existing service request action opens the business's
intake, with no second form or booking confirmation. Search and sort reuse
the shared shadcn listing controls. No new API or data contract.

- Strict local Home and About checks on the services-only fixture passed at
  320, 390, 768 and 1280px. No pinned pixel baseline for this template.
- Chromium checked selection, search focus, a missing price, keyboard access,
  the option picker, mobile close and focus return. Intercepted request
  actions contained the selected service and offering IDs. No requests sent.
  The fixture has one option per service.
- 190 template and commerce tests and 343 owned-path source smoke tests passed.
  Storefront TypeScript, Biome and offline QA doctor passed.
- Local web QA smoke passed through draft cancellation using the current
  existing profile label and catalog item in a temporary config. Runtime
  identity unverified. No sale, payment, publication or release.
