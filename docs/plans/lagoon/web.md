# Lagoon on the web

12 December 2026 · One design direction per surface. Review only.

| Workshop | Direction 01 · revision | Review scope |
| --- | --- | --- |
| [Marketing](https://workshop.localhost/ewatrade/marketing/lagoon/directions/01) | `51f64f8c-921f-4287-8907-e30a1f851546` | Follow one shop from sale to payment, stock and closing |
| [Dashboard](https://workshop.localhost/ewatrade/dashboard/web-app/overview/lagoon/directions/01) | `24653012-e7ce-4a66-9df9-1f4f024357fa` | Owner overview, daily operations and representative secondary destinations |
| [Mobile](https://workshop.localhost/ewatrade/mobile/design-system/directions/01) | `b0e9e5e1-8956-4696-90fb-2c6d70b8adbd` | [Source inventory, components and cases](README.md) |

Use the local Workshop catalog for review. From the Workshop root, the web sources
live in `work/ewatrade/marketing/lagoon` and
`work/ewatrade/dashboard/web-app/areas/02-overview/lagoon`. The dashboard study
and [page index](https://workshop.localhost/ewatrade/dashboard/web-app)
are recorded in that dashboard repository at `7351071`.
The web download includes both static studies with their own DESIGN.md and
PRODUCT.md. Open each src/index.html. All records are examples, held in memory.
Refresh to reset. No product API or external services are involved.

## Visual decisions

Carry the mobile day and night colors, DM Sans, Phosphor icons, product drawings
and receipt hierarchy across surfaces. The Lagos horizon marks the opening of the
story. Use it on mobile Home and the marketing hero. Fraunces italic belongs to
marketing headlines. Give the owner one uninterrupted ledger and an adjacent list
of work. Show payment states with words as well as color. Move the work list above
history at narrow widths. Keep the sales curve supplementary to the printed totals.

## Review in order

1. Follow a sale on the marketing page. Order #1088 belongs to Adeola Bello.
   Two body oils at ₦18,500 and one shea butter at ₦12,000 total ₦49,000.
   The paid transfer leaves a zero balance. Twelve bottles remain in stock.
2. Try the Assistant prompts, service and closing examples, monthly plan
   disclosures, FAQs and local signup preview. Keep marketing-offers.ts, current
   navigation, auth and analytics as the implementation authorities. Replace
   sample product captures and check availability copy against the release.
3. On the dashboard, inspect the recent order and compare the same receipt.
   The eight confirmed orders total ₦284,000. Cash of ₦89,500 and transfers of
   ₦157,000 leave ₦37,500 due. Job #318 has its own deposit and balance.
4. Collect #1087 by transfer and enter one body oil order paid in cash. Expect
   nine orders, ₦302,500 sales, ₦289,500 received, ₦13,000 due on #1086 and
   eleven bottles left. Filter Sales by Part paid to find the outstanding order.
5. Receive six hibiscus serums and mark #318 ready. Two products should still
   be low. The pickup preparation task should disappear. Use the business menu
   to reset, compare Owner, Cashier and Member or try Opening, Loading and Error.
   Use ⌘K or Ctrl+K to find a page or sample record.

## Scope of evidence

The saved browser previews passed the marketing interactions, owner workflow,
role changes, search, filters, theme and navigation checks. Local 320px and
390px checks covered marketing navigation and the compact order and stock flow.
The role switch illustrates visibility only. Retain server guards, business time
zone, feature flags, all onboarding and setup branches, money precision and
existing confirmation rules. Follow ADR-0064 and apps/dashboard/src/lib/navigation.ts.
Dashboard secondary views establish patterns. Detailed replacements for every
secondary workflow require their own review. No production implementation,
selection, real transaction, upload or release is included.
