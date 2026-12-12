# Ewatrade Mobile Design Notes

## Purpose

`apps/mobile` is the Expo app for Ewatrade's small-business sales and inventory workflows. It should feel fast, calm, and operational: flat ledgers, strong status cues, thumb-friendly controls, and dense-but-readable information for repeated phone use.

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

## Lagoon 01

Use [the handoff](../../docs/plans/lagoon/README.md) for layout and case
references. The live palette in `brand-theme.ts` and native sizes in
`design-foundation.ts` govern both day and night. Use the bundled DM Sans
faces. Put the horizon on Home and the access stage. Give amounts and names
room in flat rows with text status and dividers. Group actions by task.
Use real loading, empty, retry, permission and offline states.

Existing Green Till import paths and tone names are compatibility contracts
for shared components. They resolve to Lagoon. Use primary and its paired
foreground for the main action. Keep printed QR codes high contrast and use
the camera palette on the live viewfinder in both themes.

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

### Native type and interaction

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
