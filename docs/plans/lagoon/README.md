# Lagoon mobile implementation handoff

[Open Workshop](https://workshop.localhost/ewatrade/mobile/design-system/directions/01) ·
[Tokens](tokens.json) · [Implementation map](mobile.json) · [Verification](verify.py)

12 December 2026. Design delivered for review. The native app is unchanged.
Before applying the design, record the owner's exact Workshop choice.
Revision `b0e9e5e1-8956-4696-90fb-2c6d70b8adbd` is updated in place.
The SHA-256 values in the map pin this handoff to specific bytes.

## Start here

1. Read the current controller, permission guards, route and platform variants.
   Run the lookup below. Match by stable inventory ID or L number, never by
   array offset. Fetch the source component behind a route even when it redirects.
2. In Workshop use **Area → Screen → Case**. Start with the mapped Core flows
   view where present. Use the L view for additional branches. Use **Zoom → Fit**
   to fit the current device without changing layout. Use 100% for measurements.
   **Design system** holds the live foundations, inputs and pattern index.
3. Start with the shared primitives named in the map and their existing controller
   callbacks. For a form also resolve every field kind below. Implement in React
   Native with shared themes and the existing Expo navigation contract. Keep the
   old appearance available for rollback. Do not ship the HTML or sample data.
4. Stop on an unmapped visual decision, incompatible controller or changed
   reference. Record source, state, screenshot and smallest unanswered question.
   Resolve in this Workshop before implementation. Do not invent a new control,
   colour, panel, illustration, icon, shadow or spacing value.
5. Save evidence for each batch against the picked target. Only record implementation
   after feature parity and native review. Never infer release from a design pick.

```sh
python3 -B docs/plans/lagoon/verify.py
python3 -B docs/plans/lagoon/verify.py 'order/[orderId]'
python3 -B docs/plans/lagoon/verify.py L500 --bundle ../workshop/work/ewatrade/mobile/design-system/lagoon
```

The map covers 93 route entries, 44 task routes, 117 sheet references, four
additional views and seven technical router files at source 0b55be61c. Some
entries are launchers, redirects or QA views. L178 is a type reference. Reuse
the indicated primitive for 34 alias entries. Never create a new route for a
sheet caller or a QA entry in a production menu. L300, L302 and L500–577 are
additional workflow views. L600–605 are shared studies. L700–724 are store proofs.

## Fixed visual decisions

| Element | Contract |
| --- | --- |
| Type | Bundle the licensed DM Sans variable face. Map the weight axis. Scale text with the OS. Use tabular figures for scanning and a single display value. Apply the body scale to essential data. Only tab captions use the small bounded size. |
| Canvas | White or midnight. Edge-to-edge sections, inset hairlines and open space. Reserve elevation for transient overlays. No tile grid, nested panels or isolated metric cards. |
| Artwork | Use the two provided 1170 × 990 plates on Home, top aligned at the system bar. Keep type above the bridge. Move the scene down as text grows. Use a shoreline crop on receipts and restrained artwork on entry screens. No decorative art in financial or data entry tasks. |
| Identity | Keep EwaTrade's wordmark for the brand. The radial sign is a sample workspace mark. Use tenant artwork or a stable, contrasting initial. Use the bag for walk-in orders. |
| Icons | Use the bundled Phosphor references, regular strokes, filled active navigation. Map through the native icon wrapper. Preserve text labels and hit areas. |
| Home and tabs | One active tab. Centre Create opens a sheet. No navigation stack reset on a cancelled choice. Reflect server scope, business switching, privacy masking, cache time and incomplete totals. |
| Lists | Align title and status with the trailing value. Use 43 unit avatars or 56 unit product thumbnails. Stack secondary content at 150% text or insufficient width. Preserve pagination, selection, filters, empty and retry states. |
| Search | Reuse BottomSearchFooter, FloatingSearchFab and FloatingSearchField. Forms use SearchFooterScope, SearchFooterField and SearchFooterSpacer. Use the existing sheet keyboard owner and scroll fade. L005 shows the interaction. |
| Forms | FullScreenForm owns scroll and focus. FormField for text, email, telephone, password, numeric and multiline. MoneyField handles currency precision. OtpInput handles code entry. Switch handles toggles. Preserve drafts, announced errors and the first invalid focus target. |
| Sheets | Short choices or review only. Keep close, backdrop, back and focus return. Move any typing into the full-screen editor. Use the existing sheet and keyboard adapters and real safe insets. |
| Payments | Separate order value, paid and outstanding. Keep actual minor units, locale, fractional item rules and account eligibility. Show payment method, destination and review before commit. Preserve pending, rejected, duplicate and uncertain outcomes. Never infer paid from a transfer claim. |
| Accessibility | Status includes words. Support platform text size, contrast, screen readers, reduced motion, focus, safe areas and keyboard dismissal. Preserve semantics when a row wraps. Do not truncate amounts or accessible labels. |
| Motion | Press feedback and directional transitions follow tokens.json. Reuse native haptics and back gestures. Reduced motion removes spatial animation. No decorative loops. |

## Suggested batch order and gates

| Batch | Review examples | Required parity checks |
| --- | --- | --- |
| Foundation | Design system, Components, L600–605 | tokens, fonts, icon mapping, tabs, search, sheets, input, keyboard, compact and large type |
| Access and Home | L000–005, L011–015, L069, L214–222, L250 | signed out, invited, manager, cashier, rep, access denied, lock, first sale, cached and partial |
| Sell and fulfil | Core sale → checkout → receipt, L120–128, L237–249, L567–569 | stock bounds, customer, deposits, eligibility, refunds, reservation, fulfilment and retry identity |
| Inventory and services | L006–010, L054, L075–085, L180–186, L205–206, L251–252, L500–507 | units, images, stock movement, approvals, job history, blocked work, payment and closeout |
| Money and staff | L016–025, L090–096, L223–236 | scoped ledger, accounts, reconciliation, expenses, counts, permissions, stale changes and reporting |
| Store and shopping | L028–068, L078–080, L146, L191–202, L239, L247 | guest identity, age, handoff, QR, offline scans, pricing, receipts, returns, reviews, customer versus business context |
| Conversations and utilities | L070–074, L086–089, L097–102, L139–145, L177, L187–190 | private attachments, link boundaries, setup, guarded previews, confirmation, conversation roles, updates |

Use the map to enumerate every relevant subflow, caller and alias in each batch.
The examples are starting points. Composer replies, identity, scans, payments,
provider connections, recovery and file operations are simulations. The
shared states are visual stress tests, never a new authorization policy.
Keep all real controller branches, including ones outside the sample state list.
Do not copy the whole-naira or offline checkout restrictions from the core demo.

## Interaction review before a batch

* In **Design system → Motion & feedback** inspect entry, sheet dismissal,
  first use, loading, retry and success. The 14 pt leading strip and 72 pt
  back or 64 pt downward thresholds describe the browser preview. Preserve
  platform navigation, screen reader alternatives and unsaved draft checks.
  Use the existing pressable for optional feedback. Give one selection tick,
  one success cue after confirmation or one error on failed submission.
  Skip passive changes and disabled controls. Never block on haptics.
* In the core examples add goods and a service, find a customer by contact,
  try a duplicate, then take an Assistant sale draft to checkout. Confirm the
  screen, values and return destination at each step. Check the actual
  controller for missing variations, server errors and permission branches.
* For each replacement list the old fields, conditions, actions, nested
  overlays and exit paths alongside the proposed reference. Mark anything
  missing for design review. Mapped entries alone cannot clear this check.

## Evidence and store handoff

The local preview passed 3,245 standard layout renders at 390 × 844 and
729 default and named renders at 320 × 568 with 200% text. The sweep checks
render errors, undefined content and horizontal overflow. It includes aliases
and shared states. Sample interactions covered partial payment, switching cases,
search, consent, confirmation, reset, theme, size, panel, Fit and 125% zoom.
This is browser evidence. Native traversal, device fidelity, production permissions
and release checks remain part of the implementation and release process.

The 25 store outputs use the light Orí Botanics sample. See **Store artwork**
in Workshop. Keep the existing listings. Replace proof captures with actual
signed device captures, recheck headline claims, locale, entitlements, crop
edges and hash receipt before upload. Follow the existing
[listing process](../../releases/store-listing-artwork/README.md).

## Visual checks

Unpack visual-references.zip. From the project root run
`node docs/plans/lagoon/compare.cjs path/to/mobile path/to/candidate/mobile`
with matching filenames. The script uses pngjs (tested on 5.0.0). It compares
decoded pixels, reports missing captures, size changes and the bounds of any
difference, and leaves both sets untouched. Keep a fixed device, scale, data
and motion setting. Review native font and inset differences by eye.
The 18 mobile captures are browser samples. Add matched native captures of
every affected state before signing off a batch. Never overwrite a reference
to resolve a failed comparison.
