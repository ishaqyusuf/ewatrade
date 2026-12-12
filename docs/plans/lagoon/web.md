# Lagoon on the web

12 December 2026 · One design direction per surface. This page describes Workshop studies. See [implementation](implementation.md) for the product.

| Workshop | Direction 01 · revision | Review scope |
| --- | --- | --- |
| [Marketing](https://workshop.localhost/ewatrade/marketing/lagoon/directions/01) | `51f64f8c-921f-4287-8907-e30a1f851546` | Find a domain, explore the store, ask in chat and follow a sale |
| [Dashboard](https://workshop.localhost/ewatrade/dashboard/web-app/overview/lagoon/directions/01) | `24653012-e7ce-4a66-9df9-1f4f024357fa` | Owner overview, daily operations and representative secondary destinations |
| [Mobile](https://workshop.localhost/ewatrade/mobile/design-system/directions/01) | `b0e9e5e1-8956-4696-90fb-2c6d70b8adbd` | [Source inventory, components and cases](README.md) |

Use the local Workshop catalog for review. From the Workshop root, the web sources
live in `work/ewatrade/marketing/lagoon` and
`work/ewatrade/dashboard/web-app/areas/02-overview/lagoon`. The dashboard study
and [page index](https://workshop.localhost/ewatrade/dashboard/web-app)
are recorded in that dashboard repository at `a725465`.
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

## Start at the marketing hero

1. Try **Ada Fabrics.com**. The typed ending wins. Switch to **.com.ng**
   and compare first-year and renewal amounts. Search runs after a typing
   pause or immediately with Enter or Search. The store address updates as
   you type. Follow **Explore the store** and return to the search. The
   address stays selected. The shop takes the entered name and uses Orí
   Botanics sample products.
2. Try **Get started** with both a new and an existing business. Confirm
   that each signup or sign-in preview carries the chosen address. Use
   **Change domain** to return. The separate **Start free** action skips
   the domain purchase.
3. Search for `taken` or `premium` to see the suggested name. Use `offline`
   to try the unchecked path, `error` for a failed lookup and `limited` for
   a throttled lookup. Try an unsupported ending for validation.
   All outcomes are local examples. A search never reserves a real name.
4. In **Online store**, change quantities, preview the bag or choose a
   fragrance service. In **WhatsApp & Telegram**, switch channel, inspect
   balances or try **Record a sale → Edit → Two → Confirm**. Try a follow-up,
   retry and cancel. Follow the review link in the confirmation section.
   These conversations are independent examples and leave totals unchanged.

Preserve the December 5 domain flow in apps/marketing/src/components/domains
when implementing. Keep launch and signup gates, server pricing, availability
rechecks, retry handling, intent handoff and the analytics exclusion for typed
addresses. Use the existing channel and account authorization boundaries.
The Free plan's Assistant access differs from WhatsApp customer messaging.

The [marketing checksums](marketing.sha256) pin this in-place design update.
From the unpacked marketing directory, run `shasum -a 256 -c ../marketing.sha256`.
The saved Workshop passed these interactions in Chromium, including Enter and
in-page navigation. Local 320px and 390px checks covered domain signup,
a service request and a Telegram sample sale.

## Follow the sale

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

## Try the owner workflows

Use the main navigation for these linked examples. Reset the preview first.

1. **Catalog → Add item** opens a short Goods or Service choice. Add a product
   with an image, selling unit, a size and stock. Expand the pack, category,
   description and identifier sections. Inspect the saved row, then edit it.
   Check that changing today's price leaves old order lines unchanged.
   Try a quoted service with a package. Image selection and AI setup use
   samples. Receiving stock remains a separate inventory task.
2. **Customers → Add customer** accepts a name and optional contact details.
   Try a bad phone number, then clear it. As owner, choose **They owe me**,
   enter ₦15,000 and find the saved contact by name. Review the starting
   balance, statement and reminder. No customer receives a message.
3. **Assistant** can answer a question about sales and a follow-up about
   balances. Start a new conversation, edit a proposed sale to two Baobab
   body oils and inspect the ₦37,000 order before confirming. Cancel it
   and return to the earlier thread. Attachments, voice and responses are
   examples. Preserve the real review and authorization steps.

## Before replacing a page

**Workflows** is a review aid for the owner. The [page map](dashboard.json)
links all 73 page entries to source, including redirects and restricted routes.
Each study has Ready, Loading, Empty, Error and Access denied examples.
`studyFields` lists only the sample controls. `guidedExample` points to
selected deeper interactions in the main navigation. A study can use different
sample data from the owner flow. Keep the directory and state picker out of
production.

For each page read the route, nested components, controller and access gates.
Record every field, default, condition, validation, action, dialog, return path
and success or recovery outcome. Compare against the existing product and the
exact selected design. Preserve all fields and behaviors. Resolve unmatched
states in Workshop before replacing them. Use the existing controllers for
real pricing, stock, permissions, files, chat and payments. Require screenshots
and an exercised flow for each changed state before marking the batch complete.

From the EwaTrade root run
`python3 -B docs/plans/lagoon/verify.py --dashboard path/to/dashboard --marketing path/to/marketing`
using the unpacked study folders. Compare same-size captures with
`node docs/plans/lagoon/compare.cjs path/to/reference path/to/candidate`
using the dashboard or marketing folder from visual-references.zip.
These checks flag drift. They cannot establish interaction parity.

## Scope of evidence

The saved browser previews passed the marketing interactions, owner workflow,
role changes, search, filters, theme and navigation checks. Local 320px and
390px checks covered marketing navigation and the compact order and stock flow.
The saved dashboard and a 390px local view each passed 365 render checks for
missing text and overflow, plus the guided creation and Assistant examples.
The role switch illustrates visibility only. Retain server guards, business time
zone, feature flags, all onboarding and setup branches, money precision and
existing confirmation rules. Follow ADR-0064 and apps/dashboard/src/lib/navigation.ts.
Dashboard secondary views establish patterns. Detailed replacements for every
secondary workflow require their own review. No production implementation,
selection, real transaction, upload or release is included.
