# Lagoon · Mobile design system

12 December 2026 · [Open direction 01](https://workshop.localhost/ewatrade/mobile/design-system/directions/01)
· [Workshop collection](https://workshop.localhost/ewatrade/mobile/design-system)

Codex authored one fresh direction at the owner's request. Version 1,
`b0e9e5e1-8956-4696-90fb-2c6d70b8adbd`, is available for review. No selection
or implementation. Green Till and [Mobile Production](https://workshop.localhost/ewatrade/mobile/production)
retain their histories. The local Workshop owns source and assets under
`work/ewatrade/mobile/design-system/lagoon/`.

## Try it

- Home places today's order value above an original Lagos waterfront. Tap the
  figure for paid, outstanding and units sold. The eye masks amounts on Home.
  Unpaid orders and low stock open filtered lists.
- Use **+ → New sale** to choose a buyer, add products and review a full,
  partial or unpaid sale. The local receipt, inventory, order list, customer
  history and Money all read from the same sample session.
- **More** opens Customers, Money, Assistant and workspace controls. Assistant
  answers three local question types. No model, merchant data or service calls.
- In **Preview → Screen**, open **Design system** and **Components** to try
  the primitives. Switch theme, size and text independently. State changes
  load a new sample workspace. Reset returns to the original trading day.

## Visual rules

Give each screen one leading amount or task. Keep transactions on a continuous
surface. Align amounts at the trailing edge and put payment state in words.
Use sheets for short choices, full screens for entry, and keep the primary
action above the bottom safe area. The waterfront returns on the receipt.

| Role | Light | Dark |
| --- | --- | --- |
| Surface | #FFFFFF | #101221 |
| Text | #151733 | #F7F7FF |
| Supporting | #646579 | #B5B7CE |
| Divider | #E8E8EE | #282B42 |
| Action | #344AE2 | #A4B3FF |
| Paid | #087859 | #63DFB8 |
| Part paid | #A25706 | #FFC078 |
| Unpaid | #BA3B2E | #FF948A |

[DM Sans](https://github.com/google/fonts/tree/main/ofl/dmsans) uses 48/52
display, 30/36 title, 21/26 section, 16/22 row and 14/20 supporting text.
[Phosphor](https://github.com/phosphor-icons/core) regular icons switch to
filled for the active tab. Both licenses ship with the preview. Inset 22,
compact 16, target 48, primary radius 18, sheet radius 28. Short transitions
use 210 ms ease-out and respect reduced motion. References included
[Apple design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
and [Android touch targets](https://developer.android.com/guide/topics/ui/accessibility/apps).

## Browser verification

Both catalog URLs returned 200. Headless Chromium exercised the archived
direction inside the Workshop sandbox. All 15 screens passed horizontal
overflow checks at 390 × 844 with standard text and 320 × 568 at 200%.
Checked dark mode, collapse and reopen, retained preferences, first sale,
offline checkout, reset, input escaping, Assistant and navigation.

Two units at ₦12,000 with ₦9,000 received left ₦15,000 due. Home moved from
₦284,000 to ₦308,000, outstanding from ₦37,500 to ₦52,500 and stock from
three to one. Invalid amounts and overpayment blocked review. No browser
errors in the final run.

This is an owner workflow sample. Payment entry uses whole naira. Offline
checkout is disabled in this study. Production permissions, fractional money,
offline replay, platform accessibility and device behavior remain outside
the browser evidence. No product code, API, database or release changes.
