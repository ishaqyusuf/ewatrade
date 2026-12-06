# Ewatrade Mobile Design Notes

## Purpose

`apps/mobile` is the Expo starter for Ewatrade's small-business sales and inventory workflows. It should feel fast, calm, and operational: clear cards, strong status cues, thumb-friendly controls, and dense-but-readable information for repeated phone use.

## Current System

- App: `apps/mobile`
- Router: Expo Router under `src/app`
- Tokens: edit `src/lib/brand-theme.ts`, `src/lib/theme-palette.ts` and
  `src/lib/green-till-theme.ts`; `themeColorVars()` feeds them to every className
  token at runtime. `src/styles/global.css` holds matching fallbacks, and
  `src/lib/theme-palette.test.ts` fails if the two drift.
- Styling: NativeWind class names with React Native styles only when needed
- Icons: `@hugeicons/react-native` through `src/components/ui/icon.tsx`
- Common primitives: `Pressable`, `Button`, `Text`, `View`, inputs, switches, tabs, alerts

## Direction

- Use the saved Smart Sales & Order Management mobile reference as inspiration for onboarding, sales status, analytics cards, and quick actions.
- Keep owner-provided source boards in the repository-root `.design/` folder. The internal Design 01 routes load those tracked files through `@design/*`, while emulator review captures live under `.design/qa/`.
- Adapt the visual direction toward inventory custody, sales reps, orders, low-stock alerts, and closeout readiness.
- Keep API/auth placeholders honest until production mobile auth and Retail Ops tRPC procedures are implemented.

## Mobile UI Redesign Foundation

- Use the downloaded mobile UI redesign references in `.scratch/wayfinder-mobile-ui-redesign/assets/reference-pins/` as visual inspiration, translated into an operational Retail Ops app rather than copied literally.
- Prefer a light-first system with a complete dark-mode counterpart: bright app surfaces in light mode, matte black canvas and charcoal cards in dark mode.
- Use deep teal as the primary action and brand role, near-black for floating/navigation structure, green for success or online states, and amber for money, warning, pending, or attention states.
- Keep screens compact and task-focused with rounded cards, pill filters, status chips, timeline rows, haptic actions, and floating bottom sheets.
- Treat input-heavy surfaces as keyboard-safe by default. Reuse `MobileScreen`, `Modal`, `BottomSheetKeyboardAwareScrollView`, `FormField`, and `Input` rather than introducing one-off keyboard behavior.
- Preserve NativeWind discipline: choose `className` or `style` per native element and avoid unnecessary mixing.
- Shared foundation primitives for redesign work live under `src/components/mobile`: `ActionButton`, `EmptyState`, `FormField`, `OtpInput`, `QuantityStepper`, `StatusBadge`, `StatusBanner`, and `TimelineRow`.
- Design 01 commerce previews include navigable Orders, Customers, Customer overview, and Order overview screens. These routes use static typed preview data until the owner approves promotion into production mobile surfaces.

## Green Till (2026 redesign)

The visual system chosen from the mobile quality workshop. Source of truth:
`workshop/work/ewatrade/archive/mobile-quality-workshop/DESIGN-SYSTEM.md` (local, in the sibling Workshop project) and the Brain batch
board (`.brain/tasks/green-till-batch-board.md`).

- **Tokens** (`src/lib/green-till-theme.ts`, mirrored in `src/styles/global.css`): hero gradient,
  `gold` (same value as the dock's centre accent), `ink`, and five tint pairs
  (`tint-mint`, `tint-amber`, `tint-sky`, `tint-lilac`, `tint-rose`, each with
  `-foreground`). Mint means paid/done, amber owed/offline, rose risk/low stock, sky
  logistics/info, lilac people.
- **Components** (`src/components/mobile/green-till/`):
  - `HeroCard` (hero-card.tsx): the one answer per screen.
  - In kit.tsx: `SectionHeader`, `QuickActionRow`, `AttentionRail`, `ListCard` +
    `RecordRow`, `StatusPill`, `SetupSteps`, `GhostPreview`, `NudgeCard`,
    `ToggleRow`.
  - Auth: `auth-screen.tsx`, `auth-stage.tsx`, `auth-list.tsx`.
- **Restyled shared pieces**: `StatusBanner` (tinted, optional `linkLabel`),
  `ActionButton` `tone="gold" | "cream" | "soft"`, `Switch` (visible off track).
- **Rules**: never mix `className` and inline `style` on one element; money and counts
  use tabular numbers; honest numbers (skeletons, "—" with a reason, "as of" times,
  "Waiting to sync"). Guard: `scripts/check-green-till-kit.mjs`.

### Green Till standard scale (use these, nothing in between)

- **Spacing:** screen gutter 18; 16 between blocks (shell gap); section header 22
  above / 10 below; 14 between stacked cards; card padding 14 (hero 18); row
  vertical padding 12 (min height 62 with avatar); chip gap 8.
- **Radius:** hero 26, list cards 20, tiles and nudges 18, inputs 14, chips full.
- **Type (native size/weight):** hero amount 36/800; hero or screen title
  22–23/800; header business name 17/800; section header 16/800; primary row
  information16/700; body16/400; supporting labels, metadata, dates, tile labels,
  helpers and pills14 with20line height. Body copy uses22line height. Money and
  counts use tabular numbers. Owner direction,27October2026 restores the14px
  supporting scale and supersedes the19October16px minimum.
- **Type tokens:** `src/styles/global.css` owns `text-xs`/`text-sm` =14/20 and
  `text-base` =16/22; primary shared record titles/amounts use the body scale.
  Hierarchy uses size, weight, colour and larger headings. Font tokens use explicit
  native units: NativeWind's 14-unit `rem` must not silently shrink typography.
  Keep spacing/rem settings independent. Explicit native text styles follow
  the same minimum; use larger primary text where the information needs it.
  Let pills fit their text and preserve system text scaling. Receipt-paper/PDF
  typography uses its own physical document scale, not screen-label sizes.
- **Controls:** primary buttons 50 tall (64 at large text); quick tiles 54; icon
  buttons 38 with hit slop to 44+; minimum touch target 44.

## Search component ownership — 18 October 2026

Every mobile search uses Global Search's exact floating `BottomSearchFooter` /
`FloatingSearchField`. Reuse the implementation, including its raised pill,
search/clear icons, gutters and keyboard behavior. Do not recreate it with
`FormField` or a custom search bar. `SearchFooterField` declares an embedded
form's search; the nearest `SearchFooterScope` places the same footer at its
viewport edge. Add `SearchFooterSpacer` to that viewport's scroll content.
Sheets retain one keyboard owner; their adapters render the same footer in
sheet/relative mode. Existing tab search launchers expand into this footer.
Superseded presentation (6 December 2026): the footer rests as the
bottom-left search FAB described below.

## Bottom-left search FAB and scroll fade — 6 December 2026

Owner reference recording, 6 December 2026. `BottomSearchFooter` now rests as
a round search FAB at the bottom left (`FloatingSearchFab`). Pressing it grows
the circle from the left edge into the full search field above the keyboard;
a round close button takes the right FAB's place, and any `ListCreateFab`
steps aside while the field is open (`useFloatingSearchOpen`). Close clears the
query and folds the field back; so does leaving an empty field. A screen that is
only a search passes `collapsible={false}`. Step actions share the row
(`layout="inline"`) or sit above it. A right FAB sits on the search FAB's centre
line, with no footer offset. `TabSearchBubble` is the same FAB lifted above the
tab bar.

All floating bottom chrome dims to 32% while the focused list scrolls and
returns 240 ms after it rests (`src/lib/floating-scroll-fade.ts`). An open
field never dims. `useBottomSearchScroll` and `useBottomDockScroll` report
scroll for every list wired to them; any other list with floating chrome passes
`onScroll={noteFloatingScroll}` with `scrollEventThrottle={16}`. The search FAB
and FABs no longer slide away on scroll. The tab bar keeps its Glide sink.

Owner direction, 6 December 2026: a screen's primary create action is the
bottom-right `ListCreateFab`, not a pinned full-width bar or a top-of-list
button. Shipments (New shipment), Suppliers (Add supplier) and Spending (Record
expense) moved to it; Spending keeps its first-use hero button and shows the
FAB only once records exist. Empty states point to "+". `autoFocus` on the
search FAB waits for the row's width and the screen's opening transition
(450 ms) before focusing, since Android ignores focus sent earlier.

Owner instruction: shared-component reuse does not require repeated per-screen,
large-text or device testing. This migration receives source review only after
implementation; prior shared Search-screen verification is reused.

## Motion

Screen changes and content motion follow T3 Code's mobile app (`pingdotgg/t3code`, `apps/mobile`): native transitions for screens, short Reanimated fades for content, and the system Reduce Motion setting respected everywhere.

- Screen transitions stay on the native stack. Do not add JS stack interpolators or shared-element transitions. Choose the animation through the presets in `src/lib/screen-transitions.ts` instead of per-screen `animation` values:
  - `push` (stack default): iOS-style slide on Android; iOS keeps its native push and swipe-back.
  - `fullScreenModal`: full-screen workflow routes slide up to open and down to close on both platforms. They stay in the native navigation stack so they can push child routes. On iOS, the downward dismissal gesture starts at the top so it does not take over body scrolling.
  - Native full-screen forms and the first retained editor also slide vertically; child editors slide horizontally inside the stack. Bottom sheets travel only to their existing detent while the scrim follows the sheet. Reduce Motion replaces large slides with fades or skips sheet motion.
  - `gate`: cross-fade for entry, auth and shell routes reached by `Redirect`, `router.replace` or a `Stack.Protected` guard flip (index, login, sign-up, verify-email, onboarding, staff onboarding, no-access, dashboard, admin tabs, customer shell, sales-rep home).
- Admin bottom tabs (Home, Orders, Catalog, More) switch through `tabTransitions` (230ms ease-in-out, modelled on the owner's reference recording of 17 October 2026): the tab being left slides 240dp away in tab order and fades out by 70% of the way, while the tab being opened fades in where it is. Moving back reverses the direction. The dock stays still, and tabs switch instantly when Reduce Motion is on. Other screens do not use it yet.
- The bottom dock (Glide, chosen 12 October 2026 from `workshop/work/ewatrade/archive/mobile-bottom-dock-workshop/`): a soft highlight springs to the pressed tab, and on scroll down the dock sinks, shrinks slightly and fades. It returns only on scroll up, never on reaching the bottom. Motion lives in `src/lib/dock-motion.ts`; Reduce Motion places both instantly.
- Content motion lives in `src/components/ui/motion.tsx` with timing in `src/lib/content-motion.ts`:
  - `RevealItem` + `useFirstReveal(ready)`: a list's first page drifts up and fades in with a capped stagger. Rows mounted later by scrolling or pagination appear without motion.
  - `MotionView`: fades in content that replaces a loading state. Pass `animate={false}` when the data was already cached as the screen opened, so it rides the native push without an extra fade.
  - No exit motion: content leaves with its native screen transition.
- Wrapping adds an `Animated.View`. Do not wrap a root that relies on negative margins (Android drops touches outside the parent's bounds) or one that needs `flex-1`, unless you pass `fill`.

## Loading states

Owner direction L3, 8 October 2026 (concept board: `.brain/artifacts/mobile-screen-transitions-2026-10-07/loading-receipt-concepts.html`). Keep each screen's real chrome visible while it loads (title, filters, labels, tile captions), and draw only the incoming data as placeholders shaped like the real content.

- Use `ListSkeleton` (variants `order`, `item`, `person`, `ledger`), `DetailSkeleton` and `HomeSkeleton` from `src/components/mobile/loading-skeletons.tsx`. For a single figure use `Skeleton` inside `SkeletonGroup` from `src/components/ui/skeleton.tsx`, as metric tiles do with their `loading` prop.
- Every group passes a `label` ("Loading orders"); screen readers hear that instead of the shapes.
- One shared sweep per group, coloured by the theme's `skeleton` and `skeletonHighlight` tokens. It stops under Reduce Motion.
- Do not use a centred "Loading…" card, a spinner banner or plain "Loading…" text for screen content. Small inline progress (an action button's own spinner, "Loading more…" under a paginated list) is fine.

## Receipts

- The receipt screen is a paper preview on a soft canvas (pages swipe sideways, with dots), plus one toolbar: a PDF / Image switch and icon buttons for Save and Share.
- On Android 10+, Save writes straight to `Download/EwaTrade` through the local `DownloadSaver` module, without a folder prompt. Older Android falls back to the system folder picker; iOS uses the share sheet.
- Files are named from the order: `ORD-012 Receipt - Business.pdf`, or `ORD-013 & ORD-012 Receipts - Business.pdf` for groups.
- The receipt document, shared with the dashboard, leads with the business, a PAID / UNPAID tag and the amount due, then the ledger, and ends with a small "Made with ẸwáTrade" footer.
- Show people the fix, not raw native errors: a missing native module asks them to update the app.
