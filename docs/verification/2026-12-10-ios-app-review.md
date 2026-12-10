# iOS App Review — 10 December 2026

## Submission and Apple’s finding

App Store Connect’s [version history](https://appstoreconnect.apple.com/apps/6815837585/distribution/activity/ios/versions) records the original submission on 30 November at 13:51 WAT. Apple entered In Review on 2 December at 10:29 WAT and Rejected at 11:50 WAT. The owner submitted it again at 14:05 WAT, after the 11:51 WAT issue notice. On 10 December, the [same submission ID `459f94c5-fb5e-4ad9-b2b4-23578ae5821c`](https://appstoreconnect.apple.com/apps/6815837585/distribution/reviewsubmissions/details/459f94c5-fb5e-4ad9-b2b4-23578ae5821c) shows **Waiting for Review**, and these five items each show the same status.

| Type | Item |
| --- | --- |
| App version | iOS 1.0.0, build **1.0.0 (10)** |
| Subscription group | EwaTrade Owner Plans |
| Subscription | EwaTrade Starter Monthly |
| Subscription | EwaTrade Growth Monthly |
| Subscription | EwaTrade Pro Monthly |

Apple’s 2 December App Version message, headed **App Review Guideline Issue**, gives the following issue and remedy. It identifies the app version and names the three subscriptions as examples. The message gives no guideline number, review device, or OS.

> This is an automated message. The review of this submission cannot proceed. See below for more information.
>
> The submission offers auto-renewable subscriptions, such as EwaTrade Pro Monthly, EwaTrade Growth Monthly, EwaTrade Starter Monthly, but does not include a functional link to the Terms of Use (EULA) in the app metadata that appears on the app's App Store product page.
>
> If you are using the [standard Apple Terms of Use (EULA)](https://www.apple.com/legal/internet-services/itunes/dev/stdeula/), include a link to the Terms of Use in the App Description for every localization. If you are using a custom EULA, [add it in App Store Connect](https://developer.apple.com/help/app-store-connect/manage-app-information/provide-a-custom-license-agreement).

## Correction verified

The current [iOS 1.0.0 product page metadata](https://appstoreconnect.apple.com/apps/6815837585/distribution/ios/version/inflight) displays English (U.S.) as the available localization. Its saved Description includes `Terms of Use (EULA): https://www.apple.com/legal/internet-services/itunes/dev/stdeula/` in the subscriptions section. The exact URL returned HTTP 200 and the Apple Licensed Application End User License Agreement. [App Information](https://appstoreconnect.apple.com/apps/6815837585/distribution/info) shows English (U.S.) as primary and Apple’s Standard License Agreement selected. The version retains manual release.

Apple’s finding concerns store metadata. The owner’s existing correction is visible on the version currently awaiting review with build 10 and the original five items. The affected path is the Description and its link, verified against the selected version record and live Apple URL. A new binary, reviewer login change, subscription product change, or repeat submission is unnecessary for this finding. Apple’s review of the corrected submission is pending.

If Apple asks for confirmation, the owner can use this reply.

> Hello App Review, the English (U.S.) App Description for EwaTrade iOS 1.0.0 now includes a working link to Apple’s Standard Terms of Use (EULA) in the subscriptions section: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/. The current submission `459f94c5-fb5e-4ad9-b2b4-23578ae5821c` includes build 1.0.0 (10), the EwaTrade Owner Plans group and its Starter, Growth and Pro monthly subscriptions. Thank you for continuing the review.

## Signed candidate and release gate

- The submission links to Apple build ID `75d31ddf-d530-4cfc-8532-7036d9c7c20a`. Expo’s read-only exact build lookup confirms the `testflight-production` store build `50f69a74-5dae-4d0a-b481-9ad6164146f4`, finished 8 November at 18:51 WAT, from source `2d4424b1525c4aa05e6ced39ce888e31d7f8140e`. The [signing receipt](2026-11-08-production-testflight-paid-candidate.md) covers the same artifact.
- The [November purchase and Restore receipt](2026-11-08-apple-purchase-verification.md) documents a Starter Sandbox purchase, business enrollment and one Restore on this build using the dedicated reviewer workspace. Starter survived refresh and Restore, and the original purchase and coverage remained unique. That test remains historical. The metadata correction required no fresh device transaction. Before any future initial purchase run, check current reviewer eligibility and the previous transaction chain. [Owner binding assessment](2026-11-09-app-review-owner-binding-assessment.md)
- The separate [iOS release checklist](../releases/ios-1.0.0-release-checklist.md) and [release gate](../releases/store-release-gate.json) still require `ios.signedPathAcceptance`. The current review finding does not establish chat, age restriction or full native lifecycle acceptance.

## Listing assets on the selected version

The English (U.S.) version record has four screenshots in each required slot. The dimensions below are from the opened Media Manager previews.

| Required set | Dimensions | Saved order |
| --- | --- | --- |
| [iPhone Dynamic Island medium](https://appstoreconnect.apple.com/apps/6815837585/distribution/ios/version/inflight/media-manager/iphone) | 1206 × 2622 | `iphone-01-home.png`, `iphone-02-orders.png`, `iphone-03-catalog.png`, `iphone-05-tools.png` |
| [13-inch iPad](https://appstoreconnect.apple.com/apps/6815837585/distribution/ios/version/inflight/media-manager/ipad) | 2064 × 2752 | `ipad-01-home.png`, `ipad-02-orders.png`, `ipad-03-catalog.png`, `ipad-04-more.png` |

Both required slots are populated at accepted sizes. The December message names the EULA only. Build 10’s source enables iPad support. Media Manager associates the sets with the version but exposes no capture-build provenance. Use the native iPhone medium slot observed here when preparing a replacement for the required slot. The artwork proof’s 1320 × 2868 is an optional large iPhone size. The separate artwork process owns content and capture approval. [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
