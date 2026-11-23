# Mobile shared document intake

**Status** · 23 November 2026. Direction 01 selected and implemented in source (`9e3647429`). Native builds passed. Android Files handed off an image and a two-page PDF, and the iPhone Photos extension staged an image. Authenticated device acceptance is pending because the local QA policy is unavailable.

[Open the selected Action list direction](https://workshop.localhost/ewatrade/mobile/shared-document-preview/directions/01?rev=4ac1953d-cfea-4555-99aa-4a6b25089199).

## Merchant flow

1. Share a single image or PDF from the system share menu and choose EwaTrade. On Android the receiver opens the app once it has safely staged the file. On iPhone the Share extension stages it and tells the user to open EwaTrade to finish. The app resumes after sign-in, workspace selection and app unlock. [Android Sharesheet](https://developer.android.com/training/sharing/receive) · [Apple extension lifecycle](https://developer.apple.com/library/archive/documentation/General/Conceptual/ExtensibilityPG/ExtensionOverview.html)
2. **Shared document** shows the local file, name and type. Images fit the viewport and can be enlarged. PDFs support page navigation and enlargement. **Use as** opens automatically. Close the sheet to inspect the full preview, then tap **Use as** to reopen it. Back from a destination returns to the same file and page. Closing the preview shows the existing discard confirmation when there's work to lose.
3. Choose a use and review the destination. The existing destination's save or confirmation applies the change. Navigating, dismissing the sheet, cancelling a form, and viewing a file have no upload or record side effects.

| Use as | Supported files | Destination |
| --- | --- | --- |
| Catalog image | Supported images | Choose an editable Catalog item or start a draft through the existing Catalog flow. Open **Images** with the photo ready for review. On a PDF keep the row visible and disabled with **Available for images only**. |
| Order payment receipt | Supported images and PDFs | Choose an order in the authorized Store, then attach to an eligible payment or review a new manual **Record payment** entry with the receipt. An attachment to an existing payment leaves the recorded amount and balance intact. |
| Record transaction | Supported images and PDFs | Choose the Finance transaction type, then open the corresponding review form with the file. Reuse the existing Expense and Money account forms where they cover the selected type. The saved evidence must remain linked to that specific transaction. |

The first implementation supports **Expense** through its existing private receipt flow. A confirmed expense has its own stable command identity. The saved expense keeps the receipt upload available and shows when safety review is pending. The order flow links to an exact payment through Notes & photos. When a new payment has posted and its file upload fails, the retry attaches to that payment. Transfers, Payment in and Payment out still need a private evidence binding before they can appear in this picker.

## Implementation sequence

### 1. Native receiving and staging

- Use Halaalvest's `baa50d54` and `24c14786` as the reference for the Android receiving activity, iOS Share extension and Expo module. EwaTrade runs Expo SDK 54. Add a variant-aware config plugin with an extension bundle ID and App Group derived from the actual iOS app ID, including the isolated TestFlight profile. On Android accept a single granted `content://` stream from `ACTION_SEND` with image or PDF MIME filters. Leave the outbound Expo Sharing flow alone.
- Initially accept JPG, PNG, WebP and PDF. Validate byte signatures, length and decodeability, apply a native streaming ceiling no larger than 10 MiB, cap image decode dimensions and PDF page rendering, and apply each destination's stricter policy before selection or upload. The current public order receipt limit is 4 MiB, the expense receipt limit is 10,000,000 bytes, and the Catalog photo limit is 10 MiB. Treat unsupported files, invalid or encrypted PDFs, revoked URI access, oversized input and multiple items as recoverable errors with a clear retry instruction.
- Store randomized identifiers and validated metadata with the app-private copy, excluded from device backup. Transfer ownership only after the app has copied the file successfully. Use atomic writes and an idempotent claim so repeat foreground events don't reopen the same share. Keep a small FIFO of pending shares and expire abandoned files after 24 hours. Purge staged bytes on explicit discard or completed save, and clear session-owned drafts on sign-out. URLs and telemetry may carry opaque IDs and coarse status codes. Keep names, paths, bytes and extracted receipt details out of telemetry.

### 2. Protected preview and routing

- Present a thin Expo Router screen after the existing auth, tenant/Store selection and `AppLockGate` are ready. The root foreground bridge reads only the native inbox and pushes a local route. The selected use is a form handoff scoped to the session generation, tenant and Store. A business switch while in preview requires explicit reselection and invalidates the earlier target.
- Use `MobileScreen` or the existing task-screen chrome, the shared `Modal` and backdrop, and `expo-image` for images. Render PDF pages locally from the staged file using bounded native rendering. Reuse the existing receipt screen's page layout where possible. Its current server-generated pages belong to outbound Order receipts and should not receive inbound files. Handle one imported file per preview. Release thumbnails after the screen closes.
- Use current capability checks for each action and recheck them before saving. Disable unavailable rows with the relevant reason, including incompatible file type and destination size. Use the shared `BottomSearchFooter` if a destination needs search. Keep existing drafts isolated and preserve the staged file on Back or retry. Allow local preview offline and let the existing destinations enforce their online requirements.

### 3. Reuse destination authority and close attachment gaps

- **Catalog:** adapt the local image source into `useCatalogImageDraft` and `CatalogImagesEditor`. Reuse the draft normalization and upload rules, including explicit item selection and current edit permissions. The saved Images editor currently autosaves, so keep the shared photo in temporary review until the merchant confirms adding it. Require an explicit Catalog choice before an image can enter the publishing pipeline.
- **Order payment receipt:** reuse the `OrderPaymentSheet` and canonical `orders.recordPayment` path for new manual payments. The current command has no merchant receipt attachment input. Reuse the private receipt/media transport where it fits and add the narrow authorized binding needed for the exact payment. Leave the public payer claim and approval flow intact. Derive the Store and payment authority on the server, validate and scan media under the existing safety policy, and use a stable command ID for retries. Verify attachment to an existing payment and new-payment confirmation separately. If a binding fails, recover the same operation and show its actual upload and posting status before offering retry.
- **Record transaction:** reuse `finance.expenseReceipts` for an eligible Expense. Audit `finance.recordMoney` and the current payment-in and payment-out commands for private evidence support before exposing the related choices. Where a command lacks receipt binding, add it within that owning Finance flow using its existing idempotency, book scope and review policy. Ship a type only when its posted record can retain and retrieve the evidence. Recording a receipt does not initiate a bank transfer or verify bank settlement.
- The system share inbox is mobile form-only. Existing assistant commands retain their current authority. Scope a separate review if the implementation changes any canonical commands, and update assistant coverage and impact evidence as required. No OCR is needed for the first release. If attachment support changes the API or schema, document the contract and run the repository's existing migration and verification workflow in local development.

### 4. Acceptance and release gates

- Run focused tests for MIME/size limits, expired and replayed handoffs, concurrent arrivals, failed copy/upload recovery, sign-in and locked-app resume, drafts, workspace and Store boundaries, direct navigation to a disabled action, private file access and idempotent financial confirmation. Validate that a PDF cannot enter Catalog by route, form or API input. Cover image and PDF delivery to both financial destinations.
- Build both native targets and test on Android and iPhone from Files and Photos, with the app cold, foregrounded and signed out or locked as applicable. Verify EwaTrade's Share target, PDF paging, disabled Catalog state, cancel/back behavior, app resume and Preview build identities. Use existing-data `qa:smoke` per `docs/testing.md` for connected checks. Use synthetic local files for handoff verification and isolated source/integration tests for financial mutations.
- Adoption requires a new native build on both platforms. Record the accepted Workshop revision before product changes, the native build used for verified implementation, and Preview and Production release evidence through the existing gates.

## Local verification

- Android Development APK and iOS Preview simulator build compiled. Android Files opened EwaTrade and staged the sample files byte for byte while signed out. The iOS Share extension showed **Document ready** and the instruction to open EwaTrade. The signed-in preview and destination forms still need device acceptance.
- Scoped source smoke passed 287 tests. The focused policy, Order authorization and Finance retry checks passed 29 tests. The local development Prisma migration applied and `db:push --local` reported parity. Assistant impact passed. Full mobile and API typing still report diagnostics outside the change, and the existing coverage snapshot has unrelated QA procedure drift.
