# Marketing cold-load measurements, 3 December 2026

Baseline source was `b67d3774032b6b9e1ae634bb442ea5c067232d11` on the main checkout. The comparison changes the launch-v4 assistant, two older marketing experiences and the marketing account-deletion form. The marketing homepage still prerenders as static HTML. Contact retains its five-minute revalidation.

## Cold browser results

| Marketing route | Initial JS before → after (KiB gzip) | LCP before → after (ms, median) | Five LCP samples before / after (ms) |
| --- | ---: | ---: | --- |
| / | 487.2 → 366.0 | 108 → 124 | 164, 116, 108, 108, 100 / 128, 136, 112, 124, 124 |
| /contact | 489.1 → 367.8 | 48 → 56 | 56, 48, 44, 48, 52 / 72, 52, 64, 56, 52 |

Every measured marketing navigation returned HTTP 200. Each run on a given build and route returned the same byte total. The homepage fell from 498,901 to 374,762 bytes. Contact fell from 500,788 to 376,649 bytes, including framework prefetch traffic for its visible homepage link. Both saved 124,139 bytes. These five-load samples show higher median LCP on the shared machine.

Next.js 16.5.0, Turbopack, Node 25.4.0, macOS arm64. Marketing, storefront and dashboard used the checked-in workspace environment launcher with `DEV_PROFILE=local APP_ENV=production NODE_ENV=production NEXT_TELEMETRY_DISABLED=1` and the workspace Next binary, `build --turbopack` followed by `start -H 127.0.0.1 -p <port>`. The local profile supplied the development database target for route collection. Dashboard type checking used an 8 GiB Node heap. POS built and served directly with the same Next binary. No remote deployment or CDN was part of these measurements.

Each load started a new Playwright 1.61.1 headless Chromium 149.0.7827.55 process with a fresh persistent profile, 1365 × 768 viewport and device scale factor 1. Requests were limited to the measured origin, service workers blocked, and CPU and network unthrottled. A buffered Largest Contentful Paint observer installed before navigation supplied the final candidate 1.5 seconds after the window load event. No input preceded the measurements. Server and OS caches could be warm. Host load varied.

Initial JS is the sum of the byte lengths of gzip level 9 applied separately to the decoded body of every successful distinct external `.js` URL observed by the cutoff. One KiB is 1,024 bytes. The definition includes automatic prefetch within that window and excludes inline Flight/HTML, CSS, maps, headers and user-triggered chunks. It measures comparable payload size independently of local transport encoding.

## Other production builds

| Local surface and route | Port | Browser status | Cold JS (KiB gzip) | Median LCP (ms) |
| --- | ---: | ---: | ---: | ---: |
| Marketing / and /contact | 4741 | 200 | See comparison above | See comparison above |
| POS / | 4742 | 200 | 271.2 | 92 |
| Storefront / without published tenant authority | 4743 | 404 | 273.1 | 336 |
| Dashboard /login | 4744 | 200 | 399.4 | 72 |

The documented local QA storefront hostname also returned HTTP 404 in production mode. Its authority permits QA publications in development mode. The fallback measurement describes the unavailable-shop page. Published-tenant and authenticated-dashboard LCP remain unmeasured.

A separate manifest census summed distinct `rootMainFiles` and `entryJSFiles` with the same per-file gzip setting, before automatic browser prefetch. Dashboard assistant and conversation routes tied at 900.2 KiB, customer statement followed at 736.8 KiB, and finance refunds at 695.6 KiB. The storefront home, shop, services, account, checkout and about routes tied at 476.3 KiB. Marketing home and the experience-preview route tied at 487.2 KiB before and 366.0 KiB after. POS home was 271.2 KiB.

Next's production analyzer identified Next/React (445.0 KiB), libphonenumber-js (187.6 KiB), Base UI React (157.1 KiB), and Zod (110.9 KiB) in baseline marketing JS files matched by filename to the browser trace. These are sums of minified, uncompressed module parts. The largest observed marketing chunk was an 86.4 KiB gzip mixed instrumentation/Next chunk containing Sentry. Its analyzer filename differed, so its parts are excluded from the package totals. On the dashboard assistant route, 46 of 48 entry JS files matched the analyzer by name. Leading matched packages included Next (486.4 KiB), Base UI (228.5 KiB), Zod (171.1 KiB) and parse5 (122.4 KiB).

## Behavior and release checks

- The first assistant activation requested one new JS response. Pointer hover and keyboard focus each requested that response while the panel stayed closed. Enter opened the panel, Escape returned focus to its original trigger, and an unsent draft survived reopening with zero additional JS requests.
- The legacy preview rendered two editable lead forms. Operator preview rendered the configured signup CTA. The account-deletion test rendered the enabled form with its own tRPC provider and checked the email fallback. These checks submitted no form.
- The offline doctor passed. All four production builds completed. Marketing reported two existing Turbopack filesystem-tracing warnings through private media imports. The complete working-tree quick-check plan included an unrelated unmapped attachment. The owned-path quick check passed 288 tests with 1,857 assertions. The focused form, tracking and source-coverage checks passed eight tests with 588 assertions. The assistant workflow suites, both coverage inventories and the H02 impact gate passed locally.
- The canonical local dashboard smoke was retried after bringing its dashboard and API online on 4745 and 4746. The chooser offered 44 profiles. None matched the configured identity, business and role, including labels with an additional store name. The smoke stopped before login or sale creation. Its failed local receipt cannot qualify a release.
- Release preflight identified outstanding database, dashboard, marketing, API, jobs and mobile work. The checkout already contained 322 local-only commits and lacked 12 remote commits before this change. The normal dirty-checkout executor creates a linked worktree. The owner requires a task-only release in the current checkout. Preview and Production deployment remain pending.
