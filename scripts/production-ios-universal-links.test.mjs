import { describe, expect, test } from "bun:test"
import { onboardingAppAssociations } from "../apps/dashboard/src/lib/onboarding-app-association.ts"
import { createAppleAppSiteAssociation } from "../apps/storefront/src/lib/mobile-app-association.ts"
import {
  PRODUCTION_IOS_DASHBOARD_LINK,
  PRODUCTION_IOS_UNIVERSAL_LINK,
  validateProductionIosUniversalLinks,
} from "./production-ios-universal-links.mjs"

const validBody = JSON.stringify(
  createAppleAppSiteAssociation(PRODUCTION_IOS_UNIVERSAL_LINK.appID),
)

function check(overrides = {}) {
  return validateProductionIosUniversalLinks({
    status: 200,
    redirected: false,
    contentType: "application/json; charset=utf-8",
    body: validBody,
    ...overrides,
  })
}

describe("Production iOS Universal Link association", () => {
  test("requires a direct JSON response from the customer chat host", () => {
    expect(check()).toBeNull()
    expect(check({ status: 503 })).toBe(
      "PRODUCTION_IOS_UNIVERSAL_LINK_UNAVAILABLE",
    )
    expect(check({ status: 308 })).toBe(
      "PRODUCTION_IOS_UNIVERSAL_LINK_REDIRECT",
    )
    expect(check({ contentType: "text/html" })).toBe(
      "PRODUCTION_IOS_UNIVERSAL_LINK_CONTENT_TYPE",
    )
    expect(check({ body: "not JSON" })).toBe(
      "PRODUCTION_IOS_UNIVERSAL_LINK_INVALID_JSON",
    )
  })

  test("rejects another team, extra app or broader paths", () => {
    const app = JSON.parse(validBody).applinks.details[0]
    expect(
      check({
        body: JSON.stringify({
          applinks: {
            details: [{ ...app, appID: "ABCDE12345.com.ewatrade.app" }],
          },
        }),
      }),
    ).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
    expect(
      check({
        body: JSON.stringify({ applinks: { details: [app, app] } }),
      }),
    ).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
    expect(
      check({
        body: JSON.stringify({
          applinks: { details: [{ ...app, paths: ["/*"] }] },
        }),
      }),
    ).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
    expect(
      check({
        body: JSON.stringify({
          applinks: { details: [{ ...app, components: [{ "/": "/*" }] }] },
        }),
      }),
    ).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
    expect(
      check({
        body: JSON.stringify({
          applinks: { details: [app], defaults: { caseSensitive: false } },
        }),
      }),
    ).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
  })
})

test("Dashboard requires its own exact production association", () => {
  const expected = PRODUCTION_IOS_DASHBOARD_LINK
  const dashboard = onboardingAppAssociations({
    APP_ENV: "production",
    EWATRADE_APPLE_APP_SITE_ASSOCIATION_APP_IDS: expected.appID,
  }).apple
  const verify = (body, status = 200) =>
    validateProductionIosUniversalLinks(
      { status, contentType: "application/json", body },
      expected,
    )
  expect(verify(JSON.stringify(dashboard))).toBeNull()
  expect(verify(validBody)).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH")
  expect(verify("{}", 503)).toBe("PRODUCTION_IOS_UNIVERSAL_LINK_UNAVAILABLE")
  expect(check({ body: JSON.stringify(dashboard) })).toBe(
    "PRODUCTION_IOS_UNIVERSAL_LINK_APP_MISMATCH",
  )
})
