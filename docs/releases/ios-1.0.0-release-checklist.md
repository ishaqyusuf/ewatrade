# iOS 1.0.0 (10) — owner checks before clicking Release

Gate: `bun scripts/check-teen-release-readiness.mjs --platform ios`, evidence in
`docs/releases/store-release-gate.json`. Items 1–3 pass (30 Nov 2026). Release is
MANUAL in App Store Connect, so nothing goes live until you click Release.

## App Review status on 10 December

Apple flagged the missing App Store Description EULA link on 2 December. The
corrected English (U.S.) Description now links to Apple’s Standard EULA. The
resubmitted build 1.0.0 (10), subscription group and three monthly products are
all **Waiting for Review**. Complete the signed-path gate below before release.
[App Review and listing evidence](../verification/2026-12-10-ios-app-review.md)

## Item 4 — App Store age rating

Done 30 Nov: override to **13+** saved (calculated 4+), matching the Terms'
minimum account age of 13. Free-form Store chat and live AI stay 18+ on the
server. Recorded as passed in the gate file (`ios.platformClassification`).

## Item 5 — TestFlight run on build 1.0.0 (10)

Install TestFlight from the App Store on an iPhone signed in with the Apple ID
of the App Store Connect Account Holder (the only tester in the internal
group). Open TestFlight → EwaTrade → Install. Purchases inside a TestFlight build
are free test purchases on your own Apple ID; no Sandbox account is needed, and
subscriptions renew quickly. This build talks to the Production API.

1. Install 1.0.0 (10) from TestFlight. Confirm the version in More → About.
2. Sign in with your owner account. Home loads with your business.
3. Chat, 18+ account: open a Store conversation as a customer account that
   declared 18+. Send a text. It is delivered and staff can reply.
4. Chat, blocked paths: in a browser private window, open the same Store chat as
   a Guest. Free-form text is refused with "Free-form Store chat is available
   to signed-in accounts declaring age 18 or older…". No attach button appears.
5. Purchase: More → Plan & billing → Starter monthly → Subscribe. The Sandbox
   sheet shows $3.99/month. Confirm. The plan shows Starter within a minute.
6. Restore: delete and reinstall the app (or sign out and in), then Plan &
   billing → Restore purchases. Starter comes back.
7. Cancel: Settings → Apple Account → Subscriptions (Sandbox) → cancel Starter.

Report: pass/fail per step, plus a screenshot of steps 5 and 6. A fail on any
step keeps the gate closed.

The [November receipt](../verification/2026-11-08-apple-purchase-verification.md)
records Starter purchase and Restore for this same signed build. Reuse it for
that verified run. Before testing a new purchase, confirm the designated
reviewer’s current Sandbox eligibility and prior purchase binding.
