# Kora Paper & Print listing demo

Use one fictional retail and print business across the six EwaTrade listing
cards. It has one Lagos store, English labels, NGN, and light mode. Use the
existing app screens and their normal controls. The business name comes
from the app’s workspace switcher. Keep the approved listing artwork around
the eventual captures.

## Catalog

| Item | Selling price | Starting stock |
| --- | ---: | ---: |
| A5 Notebook | ₦2,500 per piece | 26 pieces |
| Kraft Gift Bag | ₦650 per piece | 40 pieces |
| Desk Planner | ₦4,800 per piece | 18 pieces |
| Spiral Binding | ₦4,500 per job | Tracked service |

The two saved customer names are Tomi Adeyemi and Mira Nwosu. They are fictional
and have neither phone numbers nor email addresses. The counter sale uses the
existing walk-in customer option.

## What each screen should show

| Card | Existing screen | Standard content |
| --- | --- | --- |
| 1 | Owner Home | Kora Paper & Print, three recent orders, ₦23,650 in sales, ₦16,450 paid and ₦7,200 unpaid on the date the records were entered. For a later capture, use a fresh agreed demo date so Today stays accurate. |
| 2 | New sale | Draft basket with two A5 Notebooks and three Kraft Gift Bags. The total is ₦6,950. Leave this later capture draft unsaved. The existing completed sale already drives the stock and report figures. |
| 3 | Goods → A5 Notebook | 24 pieces on hand, zero reserved, one sale movement of −2 pieces from the opening 26. Show the movement through the normal stock view when it fits. |
| 4 | Orders → Tomi Adeyemi | Two Desk Planners and four Kraft Gift Bags. ₦12,200 total, ₦5,000 cash received, ₦7,200 due and Part paid. Keep the total, payment and balance visible together. |
| 5 | Service jobs → Spiral Binding | Mira Nwosu, one A4 portfolio, ₦4,500 paid and Ready for handoff. The seeded due commitment is 4:00 pm Lagos time the following day. Keep the approved “intake to completion” headline until the selected build shows the pickup flow. |
| 6 | More → Reports | In the period containing the three orders, Sales ₦23,650, Received ₦16,450 and Still owed ₦7,200. Use the operational Reports view. |

The sale totals reconcile across screens. The completed walk-in sale contributes
₦6,950 received, Tomi’s order contributes ₦5,000 received and ₦7,200 outstanding,
and the binding job contributes ₦4,500 received. The stock decrease belongs to
the completed walk-in sale.

The 10 December 2026 local fixture created **ORD-001** for the walk-in sale,
**ORD-002** for Tomi’s part-paid order and **ORD-003** for the binding job.
The binding job is due at **4:00 pm WAT on 11 December**.

## Local QA setup

From the repository root, run the existing verified local environment wrapper.
The default run rehearses the complete fixture and rolls back. Add `--apply`
to keep the new, isolated QA business. A later run checks the existing fixture
and refuses to replace another business. The script uses the canonical catalog,
order, payment, stock and service commands, plus a synthetic local owner.

```sh
node scripts/with-workspace-env.mjs APP_ENV=local DEV_PROFILE=local NODE_ENV=development \
  bun --env-file=/dev/null docs/releases/store-listing-artwork/seed-listing-demo.ts --apply
```

Use the QA business selector in a client connected to the local development API
and select the Kora Demo Owner. For release, recreate the same scenario through
normal controls in the approved synthetic reviewer workspace. The local
fixture’s credentials, dates and generated record numbers are specific to its
own environment.
