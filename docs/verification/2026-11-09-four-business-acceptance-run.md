# Four-business acceptance run (T9)

9 November 2026, Africa/Lagos. Source candidate reviewed:
`8da2b012fcd5025a94882c9e669178ed873d4a2c` (main). This pass reviewed documents
and source only. No runtime, browser, device, database write or provider call
was made. The [72-case register](2026-11-09-business-journey-launch-register.csv)
has the status, evidence and limitation for each case.
[Spec](../plans/2026-11-09-four-business-launch-acceptance-spec.md) ·
[capability audit](2026-11-09-business-journey-capability-audit.md).

## Scorecard

Current, 30 November 2026, after runtime run 15 (full rerun on current main,
`9f4a9b98f`) and the owner's instruction to keep data-dependent retail cases
blocked:

| Business | Passed | Fail | Blocked | Not assessed |
| --- | ---: | ---: | ---: | ---: |
| Jawdah poultry | 10/12 | 0 | 2 | 0 |
| Laundry | 7/12 | 0 | 4 | 1 |
| Hypnos Man Collection | 1/24 | 0 | 23 | 0 |
| Alhaq Tech | 1/24 | 0 | 23 | 0 |
| **Total** | **19/72 (26.4%)** | **0** | **52** | **1** |

16 November: 16/72 passed, 0 failed, 47 blocked, 9 not assessed.

Earlier on 10 November the count was 5/72 passed; J06 moved from PASS to FAIL in
run 2. All case passes are local-window passes (see runtime runs 1–2). A separate
app-first Preview candidate now has a passed existing-data web smoke; it does not
promote these historical case passes or cover merchant/provider gates.

Earlier attempts, kept for history:

- 9 November document review at `8da2b012f`: 0/72 passed, 34 blocked, 38 not
  assessed.
- 9 November baseline at `7c585d5dd`: 72 NOT_ASSESSED.

## Why historical proof is limited

- **The selected app-first Preview scope is narrower than launch acceptance.**
  Exact candidate `5e770dbfe` has current web smoke evidence, but historical
  business-case receipts are not promoted to that candidate by a draft/Cancel run.
- **All mapped proof is local QA on older sources.** It ran on synthetic
  tenants: Jawdah Poultry QA, Mama Bisi Farms, FreshCare Demo and Heritage QA.
  It used test OTP, registered synthetic image fixtures, simulated transfer
  reports and expiring QA service policy. The spec says stale or local runtime
  proof cannot pass a case.
- **Most cases also have a gap the old proof never covered.** Examples: the
  repeat collection (J04), the mortality reason rule (J05), a permitted cashier
  sale (J06), any fulfilment (J12), and work photos (L07). The register
  limitation names the gap for each case.
- **Hypnos and Alhaq have no business, catalog or merchant-approved data.** Their
  NOT_ASSESSED cases have no business-specific evidence.

The strongest reusable evidence is the Jawdah storefront journey (J08–J11):
ORD-061, ₦19,500 paid, zero balance, 28–29 October. A rerun on the candidate
should pass it quickly if nothing has regressed.

## Source dependencies and runtime gates

| Cases | Unblocked by | State at 10 Nov |
| --- | --- | --- |
| L04, L12 | T6 WhatsApp laundry intake (Phase 3) | Landed `1e6672a17`; NOT_ASSESSED pending actual channel/role proof |
| R04, R05, R06 (H and A) | T5 rich WhatsApp product setup | Landed `082595e9a`; Hypnos/Alhaq cases remain BLOCKED on merchant-approved data and actual runtime proof |
| R07 | T3 saved-product app/web links | Landed `ed975340c`; Hypnos/Alhaq cases remain BLOCKED on merchant-approved data and actual runtime proof |
| R09 | T2 QR and scan-to-sale | Landed `0734a5f80`; Hypnos/Alhaq cases remain BLOCKED on merchant-approved data and actual runtime proof |
| R10–R15 | T1 shipment backend + T4 shipment UI | Both landed (T4 `27a53202f`, `623e90e8d`); still blocked on merchant shipment data |
| R16 | T7 WhatsApp shipment lifecycle | Landed `1e6672a17`, `6b092d7ca`; still blocked on merchant shipment data |
| R18, R19 | T8 no-site public catalog | Landed `92db83673`; Hypnos/Alhaq cases remain BLOCKED on merchant-approved data and actual runtime proof |
| R23 | **T10 fully native catalog sale**, owner requested plan 10 Nov | Planned; still blocked |
| R24 | T1/T4/T7 and R23 | Still blocked |

## Decisions and risks for the owner

1. **R23 scope resolved: T10 planned.** On 10 November the owner chose “Plan fully
   native WhatsApp sales.” App review does not satisfy R23. Existing
   `sales.order.create` remains `app_review`; money-first `record_simple` does not
   supply catalog stock effects. The [T10 plan](../plans/2026-11-10-whatsapp-native-catalog-sales.md)
   covers exact choices, review/edit/confirm, stock/payment, permission parity and
   retry receipts. No native catalog-sale source or target release exists yet;
   H23/A23 remain blocked.
2. **Hosted staff gate.** `STAFF_STORE_ACCESS_ROLLOUT_READY` is true only for
   local/dev/preview APP_ENV with NODE_ENV=development
   (`packages/db/src/queries/staff-store-access.ts`). On a hosted launch
   environment, staff invitations refuse. That would block J01, J06, R01 and the
   role checks in J12/L12/R24.
3. **Testing go-ahead.** The owner instruction of 2 November
   (`.brain/qa/pending-ui-test-ledger.md`) paused UI, browser and device testing.
   On 9 November the owner authorized a local nonproduction data window that
   includes UI testing. Hosted and provider runs still need separate approval.
4. **Returning owner login (found in run 1).** A new owner signs up with an email
   code and never sets a password, but dashboard `/login` only accepts a
   password. That owner can get back in only through "Forgot password". Either
   offer code login on `/login`, or confirm the reset path is the intended one.
5. **Merchant data.** R02/R03 need the merchant-approved Hypnos and Alhaq product
   lists (names, options, prices, opening stock). L01 needs the real laundry
   price list. The spec forbids inventing these.

## Runtime checks still needed

Run each surface once per business. Reuse existing tenants where they fit. Every
row below writes data, so each needs an owner-authorized **nonproduction data
window**. The read-only `qa:smoke` cannot pass these cases.

| Cases | Channel | Role | Data needed |
| --- | --- | --- | --- |
| J01, R01 | Dashboard signup/login; mobile login | New owner; invited cashier/sales staff | Fresh NGN tenant per business; QA-domain emails; plan entitlement |
| J02–J05 | Dashboard catalog/inventory; mobile stock | Owner | Layers/Broilers/Eggs with 30-egg crate; two collections reusing categories; mortality with reason, then a replay |
| J06 | Dashboard + mobile | Cashier | One permitted sale; refusals for Catalog, Inventory, Staff and Finance |
| J07 | Dashboard assistant, mobile assistant, WhatsApp | Owner/cashier | Walk-in and named customer; full and partial amounts; a synthetic receipt photo; a retry |
| J08–J11 | Dashboard, public storefront (desktop + 390px), payment link | Owner; customer | Published Jawdah site; approved images; four-crate request; delivery fee; transfer report and merchant verification |
| J12 | Dashboard, mobile, WhatsApp | Owner, cashier, foreign-tenant user | Fulfil ORD from J10; stock/money/history reconcile; stale review; cross-tenant refusal |
| L01–L03 | Dashboard catalog + assistant; mobile assistant | Owner | Real laundry price list (garment × treatment × size); a saved customer; Jalabia × 20 wash-and-iron |
| L05 | Public service request | Customer | Published laundry service form; preferred time |
| L06–L11 | Dashboard + mobile services | Owner, staff operator | Assign/start/ready/due change; note, problem, photo; complete unpaid; deposit, partial and full payment link; handover/delivery; cancel and retry |
| R02, R03 | Dashboard + mobile catalog | Owner | 50 merchant-approved base products per business with sparse options/brands |
| R08 | Dashboard + mobile catalog | Owner | Codes with leading zeros; duplicate-code refusal; an uncoded product |
| R17 | Dashboard share; public site | Owner; anonymous customer | Published site with a LIVE eligible product |
| R20–R22 | Public site; customer bot; dashboard | Customer; owner/sales staff | Multi-option request; notification; reviewed follow-up; payment link and verification |

After T1–T8 land, the blocked rows add these checks. Shipments (R10–R15) run on
dashboard and mobile, owner role, with a CNY-priced shipment and an explicit NGN
rate. WhatsApp setup and sales (R04–R06, R16, R23, L04) need the WhatsApp
channel. Sending to a real phone is a provider action and needs separate owner
approval. No-site catalog (R18, R19) needs a business with no published site.

## Phase 1–4 watch

By the Codex takeover on 10 November, T1–T8 had landed locally, including T4,
T6 and T7. The earlier statement that those three had not landed is superseded.
Data-dependent retail rows remain BLOCKED per the owner; other source-unblocked
rows still need the runtime checks above before they can pass. See the
[five-phase takeover](2026-11-10-five-phase-takeover.md) for exact commits and limits.

## Merchant data needed (blocks R02–R09, R17–R22 and L01)

The owner asked on 10 November that retail cases needing merchant product data
stay blocked rather than run on invented data. R01 (business/Store setup) can
run with QA identities, so it stays NOT_ASSESSED.

**Hypnos Man Collection:** about 50 base products covering perfumes (Arabian and
Hausa), body sprays, jalabiyas, eyeglasses, wristwatches and rings. For each one:

- name and category;
- brand, only if real;
- the options actually stocked: perfume volume in ml, jalabiya size, ring size,
  colour;
- selling price in NGN for each stocked option;
- opening quantity per option;
- selling unit (bottle, piece);
- any manufacturer barcode or SKU;
- at least one photo the business owns, and whether it may be shown publicly.

Also needed:

- sales staff names and roles;
- whether the business already has a published site;
- one real or owner-approved example shipment: supplier, currency, unit costs,
  quantities, freight and the NGN rate.

**Alhaq Tech:** the same per-product fields, for wall chargers, power banks, phone
cases and pouches, screen guards, car chargers and USB cables or adapters. Only
the choices actually stocked:

- connector type;
- wattage;
- capacity in mAh;
- compatible phone model;
- cable length;
- colour.

Also: real manufacturer barcodes where the products carry them, and one China
consignment with supplier unit prices in CNY, quantities, freight and the NGN
rate.

**Laundry:** the price list as garment × treatment × size, with a price or
"quote" for each row, including Jalabia wash-and-iron. Also the normal due times
and the staff roles. L02–L11 can run on clearly labelled test-only prices.
L01 needs the real list.

## Runtime run 1: Jawdah dashboard

9–10 November 2026, owner-authorized local nonproduction window. A fresh tenant
was created through normal signup: **Jawdah Poultry Acceptance**, Main store,
NG/NGN, Starter plan. It has an owner and one invited cashier. Test credentials
are kept only in the ignored `.scratch/four-business-acceptance/` folder.

Runtime: the shared API on 3095 had been serving code from 5 November, so it was
restarted three times with `NODE_ENV=development APP_ENV=local`:

- at `040643915`, for J01–J04;
- at `0734a5f80`, for J05 and the J06 sale;
- at `ed975340c` (clean tree), for the J06 API probes.

During the first window the API hot-reloaded uncommitted Phase 1–4 edits, and
some reloads failed with missing-module errors. One loss save failed silently
during that window and was redone after the restart. The dashboard ran
`next dev`.

| Case | Result | What was observed |
| --- | --- | --- |
| J01 | Partial; not passed | Signup by email code saved NG/NGN and an OWNER membership. Cashier invite → QA link → password setup → active. Cashier password login returns 200, and a wrong password returns 401. **Gap:** the owner never set a password, and `/login` only accepts a password, so a returning owner has to use the reset email. That email could not be checked locally. Mobile login was not run. |
| J02 | PASS | Layers ₦5,000 / 500 Bird and Broilers ₦8,000 / 200 Bird saved and still correct after reload. |
| J03 | PASS | Eggs ₦250/Egg plus a Crate of 30 Eggs at ₦7,500, sharing one stock pool; opening stock 60. The sale form priced 1 Crate at ₦7,500. |
| J04 | PASS | Collections of 20 and then 10 eggs, both tagged Made or collected / Row 1 / Morning collection. The second collection picked the saved categories from suggestions. Eggs went 60 → 90, confirmed in the history page and the database. |
| J05 | PASS | Saving without a reason was refused ("Pick what happened."). A loss of 2 with reasons Died and Row 1 was saved once, and Layers went 500 → 498. Retry protection comes from the unique `(tenantId, clientOperationId)` key and the save button being disabled while saving. A deliberate network replay was not run. |
| J06 | PASS in run 1; FAIL in run 2 | The cashier created ORD-001: 1 Crate + 2 Broilers = ₦23,500, linked to a customer, unpaid. The cashier's menu hides Catalog, Inventory, Staff and Finance, and their URLs redirect. The API also refuses with 403 FORBIDDEN on `inventory.balanceReport`, `inventory.operationHistory`, `inventory.auditExport`, `finance.fiscalCalendar`, `catalog.createSimpleItem` and `retailOps.staffDirectoryPage`. |

At the end of run 1, ORD-001 was still unfulfilled and unpaid. Run 2 later
changed J06 to FAIL.

The "message customer" prompt was dismissed and nothing was sent.

## Runtime run 2: Jawdah payment, fulfilment and money

10 November 2026, same local window and tenant. Runtime: API at `ed975340c`
(clean tree), dashboard `next dev`. The storefront was started with the test
OTP adapter (`storefront-qa-otp` launch config). Starting it stopped an older
storefront process on port 3091.

While this run was in progress, Phase 1 left a half-edited
`packages/db/src/queries/finance/shipments.ts` in the working tree. It broke
every dashboard page ("Expected ';'") until Phase 1 repaired it. Phase 5 did not
edit it.

- **J06 → FAIL.** On ORD-001 the cashier's Record payment shows "Payment
  accounts could not load", because `orders.paymentAccounts` returns 403 for
  staff. The procedure is missing from the staff allowlist in
  `apps/api/src/utils/staff-procedure-policy.ts`, though `orders.recordPayment`
  is on it. The cashier role card says cashiers take payments. The cashier's
  full order page also stays on "Loading order…"; the Details sheet works.
- **J12 progress.** As owner: ₦10,000 cash, then Fulfil all (1 Crate + 2 Broilers
  moved once), then ₦13,500 cash into Shop cash. The order is now Paid,
  Fulfilled 2 of 2, with activity entries for creation, payment, fulfilment and
  completion. Stock reconciles exactly to the spec's expected **Layers 498 /
  Broilers 198 / Eggs 60**.
- **Money finding.** Before Finance was set up, Customers showed "Owed to you
  ₦0.00 / Nobody owes you" while ORD-001 had ₦13,500 due. After setting up
  Finance (start date 1 Nov), Shop cash shows only the ₦13,500 paid after setup.
  The ₦10,000 paid earlier never appears. The setup screen says older payments
  aren't brought in, but an owner who sells before setting up Finance sees
  different money in Orders and in Finance.

J12 still needs the mobile, WhatsApp, stale-review and cross-tenant checks. No
customer message was sent; both "message customer" prompts were dismissed.

## Runtime run 3: Jawdah storefront

10 November 2026, same local window. API at `ba4fca6a3` (clean tree). Storefront
ran with the test OTP adapter; every page carried the "Local QA preview · no
messages are sent" banner.

- **New-business store link (J08, R17 finding).** Signup says the free store link
  works as soon as setup finishes. In fact no Site existed and the link showed
  "This shop isn't available". It worked only after the owner started a
  Storefront draft (Commerce studio 1.2.0) and published it.
- **Starter-plan ordering (finding).** On Starter, the published shop lists items
  and prices but has no bag or ordering, because `customerRequestsAllowed` is
  false. J09–J11 therefore ran on the existing **Jawdah Poultry QA** tenant,
  which has a QA Growth entitlement and a published Commerce studio site.
- **J08 (partial).** On the fresh tenant, the two registered synthetic QA PNGs
  were uploaded and the second was made primary. The public page shows that
  primary and both thumbnails, and the photo endpoint returns 200. The
  unavailable/book-ahead policy was not rerun.
- **J09 PASS.** 4 Small Crates = ₦18,000. The customer logged in with a test OTP
  and the bag was kept. Delivery was chosen and request **R-ARCHEP** saved with
  its reference page. Copy issue: the page says you can order "part of a Crate,
  up to 2 decimal places".
- **J10 PASS.** The request reached the merchant's Website requests inbox and the
  bell. Confirm stays disabled until a destination is entered. "Ask for details"
  reached the customer's request page and their reply came back. Destination +
  ₦1,500 fee gave ₦19,500. Confirm created exactly **ORD-062**: Not paid, 4
  Crates reserved. No WhatsApp message was sent.


## Codex takeover: scoped cashier read repair

10 November 2026. Source repair `7f06ca525`, local existing-data browser only.
`orders.paymentAccounts` and `catalog.findByCode` were missing from the exact
scoped-staff query allowlist. Real middleware regressions failed before repair and
passed afterward (24 tests / 129 assertions, including negative authority cases).
The local Jawdah Poultry Acceptance cashier now sees **Received into: Shop cash**
in an unsaved paid-order draft. ORD-001's Details, full page and direct reload
also render correctly; the previous full-page loading failure was not reproduced.
The draft was closed and one existing order remained. No payment/order was saved,
no customer message/provider call was made and no fixture was created.

This is evidence of the repaired read path, not complete J06 payment acceptance.
J06 stays FAIL and the aggregate stays 6/72 local passes. Earlier run failures and
historical evidence are retained. Source types/quick smoke/H01/H02 and standard
existing-data web smoke passed; scope and source fingerprints are in the linked
[takeover receipt](2026-11-10-five-phase-takeover.md).


## Managed phase 5 continuation — 10 November

Original local-window authorization was recovered from the prior phase 5 human
message, 9 November at16:38:11UTC: “Authorize local window.” This covers local
nonproduction runtime/UI acceptance; the current no-fixture-for-smoke, merchant-data,
provider/send, public-consent and release boundaries remain.

Five explicit participant holds pinned HEAD`585842939` and documented peer source
fingerprints for the bounded native run. The window began11:27:33UTC and was
released early at11:31:40UTC after the Android smoke failed its configured catalog
assertion. Initialization and QA sign-in progressed, but the failed, runtime-unverified
receipt earns no acceptance credit. Previous failed runs/history remain intact.

The earlier dependency table described source-unblocked retail rows as NOT_ASSESSED;
that wording is corrected above to match the authoritative register's merchant-data
BLOCKED state. No CSV status or stable ID was changed by that correction.

See the [phase 5 receipt and remaining-action packet](2026-11-10-business-phase-5.md)
for exact scope, independent checks, coordinated windows and outstanding gates.
J06 stays FAIL until saved cashier payment acceptance; T10/R23 remains blocked
until actual native implementation and case proof. Score stays6/72local passes.

Existing-record follow-through at11:32:26UTC: Acceptance ORD-001 is still
COMPLETED/PAID ₦23,500, payments₦10,000+₦13,500 and stock498/198/60 with zero
reservations. QA ORD-062 is CONFIRMED/PENDING ₦19,500, paid0 and an active existing
manual link with no reports. Actual local OWNER dashboard shows matching totals,
four reserved Crates and the service charge; a Create payment link draft was
canceled. No existing public URL was recovered or token reconstructed. No new
link/report/payment/fulfilment/customer send occurred. J11/J12 remain NOT_ASSESSED;
these are persisted-state/read-only observations, not case completion.


Subsequent owner reply in Phase3 selected exact Workshopv17
`d329aac5-7648-450c-a4bd-4218b4a1b36b` and authorized T10 product implementation.
Phase5 independently verified the direct human reply; earlier planning-only gates
above are historical. Source implementation is underway, not accepted. H23/A23
remain BLOCKED and all72statuses remain unchanged; provider/hosted/release stays
separate. Exact provenance is in the current Phase5 receipt.

T10 source integration follow-through (local guarded synthetic domain fixture,
not merchant/runtime proof): cancellation and stale no-effect behavior passed;
the targeted canonical money run passed hard paging preconditions but failed
Finance posting at the unchanged30s root transaction limit. Scoped cleanup and
externalCalls0 passed; frozen source equality verified. Minimal redundant-read
repair is ongoing. [Exact attempts and practical pilot stance](2026-11-10-business-phase-5.md#t10-guarded-source-integration-ledger).
H23/A23 and all other72statuses remain unchanged. No source-only pass or
synthetic test is promoted into merchant/native/provider acceptance.


Final Phase3 checkpoint `c85d5ff4f` is committed but incomplete/default-off. The
post-context/output-composition isolated partial paid check still failed at
`stockOperation.findUnique`,30,751ms against30,000ms (Bun169.22s; outer169.36s).
Cleanup/externalCalls0 and owned restoration passed; no paid/Cashier/replay or
merchant/native/provider acceptance follows. The coordinator stopped the patch/
connected loop. [Latest source checkpoint and compact practical blockers](2026-11-10-business-phase-5.md#final-incomplete-source-checkpoint-and-practical-blockers)
distinguish finished source from the real local paid gate, merchant consent/data
and target dependencies. All72statuses stay unchanged;72/72 is not the only useful
pilot-readiness outcome.

## App-first Preview checkpoint — 10 November, 14:38UTC

Owner-approved Preview rollout of `5e770dbfe955caa6ac38f7cdc11923eb10c022d4`
finished with explicit exit0 for database, Dashboard, Marketing, API, Storefront
and jobs. All six Preview release tags match. Clean fast checks passed 285/1820;
the exact candidate's Preview web smoke passed at 14:38:54UTC with clean:true,
runtimeVerified:true and four checks: QA account, populated catalog, manual sale
draft item/total and Cancel without submit. Phase5 independently validated the
existing receipts, freshness and current config/dependency hashes; no new run.

The native-order gate was OFF in saved Preview API project/linked-shared metadata
before rollout. Native paid/Cashier/replay acceptance remains incomplete; selected
Workshop v17 still has no T10 implementation receipt. This is current scoped QA
readiness, not merchant acceptance. No sale/payment was submitted and no 72-case
status changed: 6 historical local PASS / 1 FAIL / 47 BLOCKED / 18 NOT_ASSESSED. J06 stays
FAIL; J11 stays NOT_ASSESSED. Production/mobile/provider activation was excluded.
The temporary executor worktree was removed and original main/source preserved.
Subsequent receipt commits are documentation, not deployed source. Exact private
receipt paths and limitations: [Phase5 Preview checkpoint](2026-11-10-business-phase-5.md#app-first-preview-rollout-and-smoke--independently-validated).

## Runtime run 4: cashier payment rerun

11 November 2026, same local window. Another session's API was running on 3095
without `NODE_ENV=development`, and its QA capability check failed. It was
replaced with the `qa-api` config at `5826d2bbe`, which includes the cashier fix
`7f06ca525`.

- **J06 → PASS.** The cashier signed in with their password and created ORD-002
  (Walk-in, 2 Eggs, ₦500). They then recorded ₦200 cash, with "Received into:
  Shop cash" offered. The order shows Part paid, ₦300 due, and the activity log
  credits the cashier. The earlier FAIL is kept in history.
- **New finding: stale Store after switching users.** Password login and logout
  never reset the httpOnly `ewatrade.active_store_id` cookie; only QA access
  and owner signup set it. On a browser last used by another business's owner,
  every cashier order and catalog read failed with "Tenant not found", and the
  order form crashed. Selecting the cashier's own Store fixed it. This matters on
  shared shop devices.

## Runtime run 5: Jawdah payment link

11 November 2026, Jawdah Poultry QA tenant, API at `5826d2bbe`.

- **J11 PASS.** On ORD-062 (₦19,500, from request R-ARCHEP) the owner created a
  fixed ₦19,500 manual link with reference EWA-2ACSJ7RYCY. The earlier 24-hour
  link had expired. The customer page showed the amount, the fictional QA bank
  details and the reference.
- Tapping "I have paid" created one report in Payments to check and left the
  order Unpaid. The owner set the received amount, ticked the bank check and
  recorded the payment once; the review warns it "can't be recorded twice".
- ORD-062 is now **Paid, balance ₦0**. The customer page shows "Payment
  confirmed", and Payments to check is empty.
- No real transfer, gateway or bank check was involved.

## Runtime run 6: Jawdah availability policy and J01 status

11 November 2026, API at `5826d2bbe`.

- **J08 PASS.** On Jawdah Poultry QA Eggs, turning on "Mark as unavailable" and
  "Allow book ahead" made the public page show "Sold out now: request ahead",
  with a preferred date described as a preference, not a reservation. Both
  settings were then restored ("Website follows your stock"). The image half
  passed in run 3 on the fresh tenant.
- **New finding: missing photos.** The same Eggs item now shows "Try image again"
  in Catalog, and an illustration publicly instead of its 29 Oct approved
  photos.
- **J01 → FAIL.** Setup, the saved NG/NGN Store, the plan and the staff identity
  pass. The failure is returning-owner login: `/login` is unchanged and still
  only accepts a password, while signup never asks for one. Recommended fix:
  offer code sign-in on `/login`, or ask for a password at signup.

## Runtime run 7: laundry dashboard

11 November 2026, Heritage Wash & Care QA tenant, API at `5826d2bbe`. The job used
the clearly labelled test-only service "QA Laundry lifecycle — synthetic"
(₦1,000). L01 stays blocked on the real price list. Customer updates were set to
"Don't send", and nothing was sent.

- **L02 PASS.** New job for a new synthetic customer: 3 items, due 12 Nov 15:00,
  a team note and a ₦1,000 cash deposit. It created **ORD-006**, Not started,
  ₦2,000 to pay.
- **L06 PASS.** The job was assigned, started, and its due date moved to
  13 Nov 12:00 with a reason. The history shows each step. Only an Owner exists
  on this tenant, so staff-permission limits were not exercised.
- **L08 PASS.** Ready → Complete job warned "₦2,000 remains outstanding" and
  completed; payment was unchanged.
- **L07 FAIL.** The note and the Delay problem were saved, but "Add a photo" has
  no file upload, only a description and an external file reference. Customer
  tracking is covered under L05.
- **L10 FAIL.** After completion there is no collection or hand-over action,
  even once fully paid. `handedOffAt` stays null and there is no delivery
  option.
- **L05 BLOCKED (policy gate).** The tracking link can be created, but every
  `/service-tracking` page, including the 21 Oct FreshCare link, shows "This
  shop isn't available". Public tracking and service requests need a live
  Service Commerce policy decision. Heritage has none, and FreshCare's QA policy
  expired on 29 Oct. The dashboard still offers the link.
- **L09 not passed.** Deposit, ₦500 part-payment and ₦1,500 settlement all
  recorded, and the order is Paid. The customer notification is a provider send
  and was not authorized.
- **Copy finding.** The laundry note and problem placeholders show poultry
  examples ("Vaccinate the layer pen first", "20 birds missed").

## Runtime run 8 — J07 and L03 Assistant

11 November 2026, 16:26–16:37 WAT. The local API on port 3095 and Dashboard
on port 3094 started from `a284ac2aeb7edd71c5418eaed9a234ac93ed2316`.
The owner approved DeepSeek `deepseek-flash` at `api.deepseek.com` for
synthetic QA prompts and their relevant QA context. Dashboard used the existing
Jawdah Poultry Acceptance and FreshCare Demo QA owners. Mobile results below
come from authenticated requests through the mobile API transport. Android
started and passed the development connection check. Device interaction and
WhatsApp delivery remain unverified.

| Case | Dashboard | Mobile API |
| --- | --- | --- |
| J07 | **ORD-003** saved as Walk-in, ₦20,000 total, ₦5,000 cash, ₦15,000 due. The receipt survived reload. **ORD-004** saved for the selected QA customer, ₦12,000 cash, ₦0 due. Each order has one payment into Shop cash. The saved order Activity shows the synthetic PNG and the stored digest matches the source attachment. | The invited cashier's simple-sale turn ended with `STREAM_FAILED` and “Reply interrupted.” It created no proposal. The sale capability currently admits Owner, Admin and Manager. |
| L03 | DeepSeek completed two steps with 118,665 recorded tokens. The review matched the saved customer and 20 Jalabia · Wash & iron at ₦400 each. One confirmation saved **ORD-009** with one confirmed intake and one linked job, ₦8,000 outstanding and no notification. **Created / Open job** survived reload and opened the original job. | DeepSeek returned the same quantity, service and price after five steps and 242,928 recorded tokens. It drafted `order_create` instead of a service intake. The test cancelled that draft through the same API and verified that order and payment counts stayed constant. |

J07's six successful Dashboard turns and failed cashier turn recorded zero model
steps. The simple-sale handler processed the sale text and account/customer
choices before model dispatch. The walk-in confirmation replay through
`assistant.decideProposal` returned the identical canonical receipt, with order
and payment counts unchanged. The synthetic upload remained `UPLOADED` until the
existing attachment handler was run for that exact local QA image. The file then
became `READY` and the normal chat and order flows retained it. Automatic
attachment processing did not pass.

**J07 FAIL.** The owner Dashboard save and replay were verified. The required
cashier path failed, and native UI and WhatsApp remain unverified.

**L03 FAIL.** The Dashboard path passed on FreshCare's saved QA price list.
The mobile API offered a different action and did not create an intake or job.
The required mobile experience remains unverified on device.

The 9 November entries recorded older Mama Bisi web/backend evidence for J07
and an earlier FreshCare ORD-006 receipt for L03. Both were initially
`NOT_ASSESSED` in the launch register. Those historical references remain
alongside this local result.

## Runtime run 9 — J07 and L03 repair

11 November 2026, repair committed as `d79dd1472`. Local Development used existing synthetic Jawdah Poultry
Acceptance and FreshCare Demo profiles. The standard mobile Assistant HTTP
transport used a fresh loopback API on port 3195. This avoided a shared API
process that had failed to reload after a concurrent Prisma generation.

- **J07.** The assigned cashier recorded **ORD-005** as Walk-in with ₦5,000
  cash on a ₦20,000 sale, and **ORD-006** for the selected saved customer with
  ₦12,000 paid in full. Each order has one Shop cash payment and the cashier's
  actor ID. Two concurrent PUTs of the same verified synthetic photo returned
  `READY` for the same attachment. The row had zero processing attempts. The
  saved ORD-006 attachment digest matched the upload. Both confirmation replays
  and reopened chats returned the original receipts. Sale turns had zero model
  steps. The permission change covers same-sale payments using an existing
  account. Standalone Assistant payment, Finance setup and new-account
  creation retain their own authority.
- **Photo retry hardening.** A second fresh local API on port 3196 verified two
  concurrent uploads and a protected read of the original bytes after the final
  retry change. The unused test attachment was removed.
- **L03.** Live DeepSeek Flash used the service job preparer in two steps
  (92,182 recorded tokens) and produced one `service_intake` proposal. One
  confirmation created **ORD-010**, one confirmed intake and one linked job.
  The saved customer and 20 Jalabia · Wash & iron at ₦400 each survived
  confirmation. The total was ₦8,000, paid ₦0, with no customer notification.
  Reopening the chat and reading the protected intake returned the original
  receipt. Replaying confirmation returned the same result.

These checks resolve the specific local failures in run 8. The launch rows
return to **NOT_ASSESSED** pending native UI evidence and the remaining J07
WhatsApp checks. Run 8 retains the original failures and Dashboard receipts.
The unsaved drafts from the initial repro attempts were cancelled.

Scoped fast verification passed 285 tests and 1,820 assertions. The focused
Assistant, staff policy, channel, mobile receipt and booking suite passed 244
tests and 1,936 assertions. API and Assistant type checks and both coverage
and impact gates passed. Five failures in
the broader phase fixture suite also reproduced on the archived baseline
`ed3e7f29b`. They concern D04 timestamp attribution, native money rendering,
native cash/day navigation, the raw Service payment fixture and the Service
Request tool fixture. Lockfile SHA-256
`d46df37ad728068b27917a729b0dde05013583519c802c51a7ee5c615e0d9f65`.

## Runtime run 10: fix reruns (J01, L05, L07, L10)

15 November 2026, same local window. The shared API on 3095 was restarted at
06:36 with `NODE_ENV=development APP_ENV=local`. Fixes under test: `a284ac2ae`
(code sign-in), `2d6ecd83b` and `44af5cde5` (job photos and hand-over). Earlier
FAIL results are kept in history.

- **J01 → PASS.** The passwordless Jawdah Acceptance owner chose "Sign in with an
  email code", got "Code sent… works for 10 minutes", and reached Overview with
  the local development code. A wrong code was refused ("The verification code
  is incorrect"). Real email delivery was not checked.
- **L10 → PASS.** On completed, fully paid ORD-006, "Mark collected" opened a
  hand-over step (Customer collected / Delivered). The job now shows "Handed
  over · Collected… by Heritage QA Owner", `handedOffAt` was set once, and the
  action is gone. The unpaid path was read back from the fix session's ORD-007:
  delivered with ₦1,000 still owed and payment unchanged. "Mark delivered" for
  an online delivery order was not exercised.
- **L07 → BLOCKED.** "Add photo" now uploads a real image. The synthetic PNG
  shows as "Photo … · private", served only by the team API. Notes and problems
  stand from run 7. The customer-tracking half needs the same Service Commerce
  policy as L05; the job now says "No tracking link: Tracking pages aren't open
  for this business yet".
- **L05 stays BLOCKED.** Withholding and explaining the tracking link fixes the
  misleading link. The public service request, quote, preferred time and
  tracking journey still needs a live Service Commerce policy decision.

## Runtime run 11: ordinary-service default (L05, L07)

15 November 2026. The owner first approved a temporary local QA policy window,
then decided that ordinary services should be "Allow by default".

- **Temporary policy window.** Six decisions for the Heritage Main store only,
  reference `OWNER-2026-11-15-LOCAL-QA-HERITAGE-L05-L07`, expiring 23:39 UTC,
  plus one request form. All six were revoked through the canonical revoke
  command before the runs below, so these results reflect the new default only.
- **Code.** `8261ebfd8` and `b05fd37e9` make the `service` vertical allowed by
  default for:
  - the channels themselves (`staff:staff`, `web:web`);
  - staff request forms (`staff:web`) and quotes (`staff:quote`);
  - customer web requests, preferred time, quotes and tracking (`web:intake`,
    `web:booking`, `web:quote`, `web:service_completion`).

  A current explicit restriction still blocks. Pharmacy, WhatsApp and web
  payment stay fail closed. Brain ADR-0075 records the decision.
- **L07 → PASS.** The tracking link is offered again. The customer page shows
  ORD-006 Completed, the service line and the promised date, with no private
  notes, problem text or photos. Photos, notes and problems passed in runs 7
  and 10. Minor: the tracking line reads "Ready" after completion.
- **L05 → FAIL.** The merchant setup works: Service settings profile activated,
  owner added as attendant, customer entry point published, and a dashboard
  request link created. The three Settings steps went through the same domain
  commands those screens call, because the hidden browser pane couldn't operate
  their sheets. The customer link then forwards to the Store chat, which fails
  with "Conversation unavailable · Messages could not be loaded". The timeline
  returned 503 for one of two bootstrapped conversations, and the page looped
  through about 500 requests. After a reload it showed "This conversation
  changed. Refresh the chat and try again." No request could be sent. The chat
  also shows the internal Store name "Main store" to the customer.
- **Not related to this change.** The unit test
  `packages/db/src/queries/service-commerce-catalog.test.ts` (private draft
  graph) fails because its mock DB lacks the `$executeRaw` now used by
  `retail-ops-subscriptions.ts`.

## Runtime run 12: Store chat fix (L05)

16 November 2026, storefront-qa-otp on 3091 (next dev with 57daf25e3), qa-api on
3095, dashboard next dev. Heritage Wash & Care QA, synthetic guest and contact
details on the QA test domain. No provider send, WhatsApp message or AI call.

- **Cause.** The page started two chat loads at once (React runs the start-up
  effect twice in development). Their serializable timeline transactions
  collided, and Postgres rejected one at commit. The adapter reports that as a
  raw `DriverAdapterError` (40001), which the Store chat retry check did not
  recognise, so the timeline route answered 503. A stale load could also
  overwrite the good one.
- **Fix, 57daf25e3.** The retry check now treats the adapter's commit conflict
  like P2034. The chat hook aborts and ignores an outdated load. A new test
  covers the adapter error. The realtime fixtures now close web chat with an
  explicit restriction, because ordinary service chat is open by default since
  ADR-0075.
- **Rerun.** The chat opens with one bootstrap and one timeline, and polling
  settles at about one request every two seconds. A reload also opens it. The
  guest declared 18+, accepted the Terms, opened Request a service and sent
  Laundry × 2 with name, phone, email and details. The chat shows "Service
  request submitted · Received". The owner's dashboard lists it under Customer
  requests as New, Price to quote.
- **L05 stays FAIL, narrower.** The Store chat request form has no preferred
  time, and the request stores none, so the case's preferred time can only go
  in the free-text details. The quote step was not exercised.
- **Minor.** The customer still sees the internal Store name "Main store". An
  attachment capability call returns 409 and shows "This attachment changed or
  is not ready" under the composer.
- **Tests.** The transaction conflict tests pass (23). Storefront and DB
  typechecks pass for the changed files; DB typecheck errors remain in two
  untouched tests (`catalog-option-photos.integration.test.ts`,
  `mobile-auth.test.ts`). Untouched failures: `store-conversations.test.ts`
  (its mock lacks the plan check that bootstrap now runs) and six storefront
  route tests that need a database address.

## Runtime run 13: preferred time (L05)

16 November 2026, same runtime as run 12, plus 3b8a62ba4 hot-reloaded in the
storefront and dashboard. Synthetic guest, contact and quote; no provider send.

- **Change, 3b8a62ba4.** The Store chat request form has an optional
  "Preferred day and time", both or neither. They are read in the business's
  time zone and stored as the request's preferred time. A past time, or one
  more than six months away, is refused with a message on the form. The
  dashboard shows "Prefers …" under Received in Customer requests and on the
  request; website day-only preferences still show as a day.
- **L05 → PASS.** A day without a time was refused with the message. Laundry ×
  1 for 18 Nov 2026, 10:30 went through, stored as 09:30 UTC (Lagos is UTC+1).
  The owner saw "Prefers 18 Nov 2026, 10:30" in the list and on the request,
  then created a ₦1,000 test quote. The customer opened the quote link, saw
  the line and the agreed scope, and accepted it: "Quote accepted. Your order
  was created once."
- **Limits.** The API on 3095 was not restarted for this run. After any error
  the form comes back empty (existing behaviour). The customer still sees the
  internal Store name "Main store".
- **Tests.** New preferred-time unit tests pass (4), the existing chat request
  tests pass (19) and service-commerce passes (198). Storefront typecheck is
  clean; dashboard and DB typecheck errors remain only in untouched files
  (`shipment-steps.fixture.tsx`, `catalog-option-photos.integration.test.ts`,
  `mobile-auth.test.ts`).

## Runtime run 14: follow-up fixes

16 November 2026, same local runtime, after the owner asked to fix the open
findings. The score is unchanged at 16/72.

- **Request form keeps entries (eef9c80b0).** A refused day without a time
  showed the message and kept the quantity, day, name, phone and details,
  with nothing personal in the address. A corrected submit went through.
- **Business name (4d8c986a5).** The chat, the request form and the quote
  now lead with the business name. Heritage has two active Stores, so they
  read "Heritage Wash & Care QA · Main store"; a one-Store business shows
  its name alone.
- **Attachments (21efdd866).** For a Store with attachments off, the
  capability now answers "not available" (200, blockers
  `attachments_disabled`, `policy_restricted`,
  `private_media_provider_unavailable`) instead of a 409, so the composer
  shows attachments as unavailable without an error.
- **Tracking (264815c6c).** A local one-hour tracking link for completed
  ORD-007 shows the line as "Completed", not "Ready".
- **Placeholders (6cc693d7b).** The request link name, expense and stock-use
  placeholders no longer show farm or poultry examples.
- **Tests (449cc19cb).** Five quote tests broken by the ordinary-service
  default now close policy with a current restriction. Stale fixtures were
  repaired (Terms date, variant, plan and advisory-lock reads), along with
  two type-only test errors and two outside this work (growth seed script,
  shipment fixture). 448 affected DB tests and 198 service-commerce tests
  pass; DB, storefront, dashboard and API typechecks are clean. API
  attachment and six storefront route tests still need a database address
  in the shell.

## Runtime run 15: 30 November full rerun

30 November 2026, after every other side session finished (shipments T1/T4,
WhatsApp T5/T6, storefront/T8, Finance, customer ledger, QA tools, dashboard
and mobile rebuilds). Source `5abf21f15` → `9f4a9b98f`. Shared API on 3095 ran
with `APP_ENV=local NODE_ENV=development` (restarted 18:51, current to
`4259100eb`); a restart to load the parser fix was refused by auto mode, so a
fresh API from HEAD on 3295 served the fix checks (phone via `adb reverse`).
Dashboard checks used a private headless browser with local email-code sign-in
on QA tenants (`ishaq.qa.test`). No provider send, real payment or Production
action.

**Score: 18/72 passed, 1 failed, 52 blocked, 1 not assessed** (from 16/0/47/9).

| Case | Result | Evidence |
| --- | --- | --- |
| H01, A01 | **PASS** (new) | New owners "Hypnos Man Collection T9" and "Alhaq Tech T9" signed up by email code, NG Store, NGN, Africa/Lagos, Starter plan; each invited a Sales rep who accepted with their own password. The rep reaches Sales; Staff, Finance, Catalog and Settings redirect to Overview. Mobile login not run. |
| J02, J03 | PASS (read-back) | Catalog and Inventory show Layers/Broilers/Eggs, two egg offerings on one shared balance. |
| J04 | PASS (rerun) | 12-egg receipt reused "Row 1" and "Morning collection" from suggestions; Eggs 60 → 72. |
| J05 | PASS (rerun) | No-reason save refused ("Pick what happened."); new confirm "Remove 1 bird from Layers? 498 → 497"; movement 498 → 497. |
| J06 | PASS (rerun) | Cashier ORD-007 (₦250 paid, Shop cash); admin pages redirect. |
| J07 | BLOCKED (was not assessed) | Android, assigned cashier: the first try turned "for 6000, paid 2000 cash" into a fully paid ₦2,000 sale. Fixed in `9f4a9b98f`; rerun saved **ORD-008** ₦6,000, ₦2,000 cash, ₦4,000 remaining with a "Sale saved" receipt. Only the WhatsApp path is left, which needs a real linked number. |
| J12 | BLOCKED | Dashboard + Android records reconcile with the DB; WhatsApp path needs a real linked number. |
| L02, L06, L08, L10 | PASS (rerun) | ORD-011 on Heritage QA: 3 × test service, due 2 Dec 15:00, ₦500 deposit; assigned, started, due moved with reason; completed with ₦2,500 owed; handed over once. |
| L09 | BLOCKED | Deposit, ₦1,000 and ₦1,500 recorded after completion, order Paid. The customer notification is a provider send. |
| L11 | **FAIL** | See below. |
| L03 | not assessed | Native Android run not finished: the emulator crashed twice. |
| L04, L12 | BLOCKED | WhatsApp needs a real linked number; L12 will also hit the L11 defect. |
| J01, J08–J11, L05, L07 | PASS (retained) | Historical local passes kept; not rerun on this HEAD. |
| H02–H24, A02–A24 | BLOCKED | Merchant-approved product and shipment data (owner, 10 Nov). |

**L11 defect (not fixed: needs a product decision).** Cancelling the work on
ORD-012 needs a reason and a confirm, and keeps the ₦500 deposit. A stale tab
is refused. But the order stays CONFIRMED with ₦1,500 owed, and Sales locks
Items, Cancel order and "lower the total" as "Linked to service work". Refunding
the deposit would leave ₦2,000 owed. ORD-003 (work cancelled 23 Oct, nothing
paid) still shows ₦1,000 due. The amendment policy
(`commercial-order-amendment-policy.ts`, `SERVICE_SOURCE`) sends service orders
back to the service workflow, which has no step that drops the charge. Needs a
decision: should cancelling all work cancel the order line (and offer the
refund), or keep a cancellation charge the merchant sets?

**Fixes committed in this run**

- `5b86fcf5f` A stale service-job view now says "This job changed since you
  opened it. Refresh and try again." instead of "Stock changed…" (verified
  live: 409 with the new text).
- `b46726c02` The mobile counter Home labels a cashier "Cashier", not
  "Sales rep" (seen on Android).
- `9f4a9b98f` Quick sale: an amount after "for" that ends the phrase is the
  total, so "for 6000, paid 2000" keeps the ₦4,000 balance (12 parser tests;
  ORD-008 on Android).

**Android checks for other sessions** (emulator-5554, restarted with host GPU
after system ANRs on software rendering; it later crashed twice):

- Shipments: list shows "won't arrive" wording; a part-arrived shipment's last
  3 arrived (RECEIVED 5/5 in the DB, detail Arrived 5). The Selling prices
  step has no field for an item sold without a fixed price but still offers
  Save prices.
- Paging `direction` fix: Orders (All time) pages down to ORD-001 and
  Customers (22+) scroll with no error.
- Share: store link and product share open the Android share sheet. QA stores
  share name and price only, because `readSiteProductShare` refuses QA preview
  stores (by design), so the link path needs a non-QA business.
- Domains: Website & domain, Find a domain and Connect a domain you own render.
- QA tools: QA businesses list with the domain chooser; one tap signs in as
  the chosen owner or cashier.
- Customer ledger: statement matches the DB (owed ₦3,000, credit ₦600); a
  ₦100 payment recorded and **Done works on Android** (credit ₦700, net
  ₦2,300). The iOS dead-Done bug did not reproduce here.

**Other findings (not fixed)**

- Signup with an unregistered `.test` email returns 500 "Something went
  wrong" from `auth.storeLinkAvailability` ("This QA identity is not
  configured"); it should be a plain refusal.
- A web signup stores `onboarding.source = "mobile_owner_signup"` and leaves
  `Tenant.countryCode` null (the Store has NG).
- Setup resume after a reload lost the business-type pick.
- The QA button shows "0 QA businesses" right after an app restart until the
  list opens.

### L11 rerun after the owner's rule (30 Nov, evening)

Owner decision: "Cancel charge, refund". Commits `70ef99a42` (cancelling work
records a CANCELLED_WORK credit for that work's share of the charge; an order
left with ₦0 and no payment closes as cancelled), `4d75ff608` (dashboard and
mobile show "To give back" with a Refund action; order page opens the refund
from `?orderAction=refund`) and the QA-only repair script, which fixed
ORD-012 (now ₦0 charged, ₦500 refundable) and ORD-003 (cancelled, nothing owed).
Integration test `service-cancel-charge` passes (split cancel, replay,
refundable deposit, unpaid order closes).

**L11 → PASS** on ORD-013 (₦2,000, ₦500 deposit), API from HEAD on 3295: the
stale tab was refused, the job showed Total ₦0 / To give back ₦500 / Refund
₦500, and Refund opened the order's refund with "still to collect ₦0". Score now **19/72, 0 failed,
52 blocked, 1 not assessed**. The shared 3095 API must restart to serve this.

**1 December follow-up (both L11 checks closed).** Dashboard: the ₦500 refund
on ORD-013 was submitted; the order reads Refunded, Paid ₦0, Balance ₦0, and the
job shows Paid ₦0, nothing to give back, "₦500 refunded by cash" in its history.
Phone (iOS simulator; the Android emulator stalled again; app pointed at an API
from HEAD through a second Metro, shared 3095 left running as asked): cancelled
ORD-012 shows "Cancelled · ₦500.00 to give back" with a Refund card. Fixes:
`4bff61fc0` the dashboard jobs list said "Paid" for cancelled jobs (now "₦500 to
give back" / "Nothing owed"); `00f2a5932` the phone's Refund opened the
customer-ledger held-credit screen (now the order's Change sheet, "Refund · Up
to ₦500") and a receipt search could not find cancelled jobs. Follow-up `b41755c32` (owner: "Yes, fix them"): a cancelled job no
longer shows a due date, progress bar or "Assign to me" (phone) or "Who is
doing it"/"Due" (dashboard sheet; jobs lists show no due date); the phone hero
reads "₦500.00 paid · work no longer charged"; the order Change sheet says
"₦0 · nothing charged, ₦500 to give back" instead of "paid, handed over".
Verified on the iOS simulator and the dashboard against an API from HEAD.
ORD-012's ₦500 was left unrefunded as a visible example. Score unchanged:
**19/72 passed, 0 failed, 52 blocked, 1 not assessed.**

