import { expect, test } from "bun:test"
import { NextRequest } from "next/server"
import { middleware } from "./middleware"

function request(path: string, cookie?: string) {
  return new NextRequest(`https://ewatrade-dashboard.localhost${path}`, {
    headers: {
      host: "ewatrade-dashboard.localhost",
      ...(cookie ? { cookie } : {}),
    },
  })
}

test("dashboard login is public without redirecting to itself", () => {
  expect(middleware(request("/login")).headers.get("location")).toBeNull()
})

test("password recovery is public, private-cache-only, and limited to exact pages", () => {
  for (const path of ["/forgot-password", "/reset-password"]) {
    const response = middleware(request(path))
    expect(response.headers.get("location")).toBeNull()
    expect(response.headers.get("cache-control")).toContain("no-store")
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.get("x-robots-tag")).toContain("noindex")
    expect(
      middleware(request(`${path}/private`)).headers.get("location"),
    ).toContain("/login")
  }
})

test("exact public app-association paths are available without login", () => {
  for (const path of [
    "/.well-known/apple-app-site-association",
    "/.well-known/assetlinks.json",
  ])
    expect(middleware(request(path)).headers.get("location")).toBeNull()
  for (const path of [
    "/.well-known/private",
    "/.well-known/assetlinks.json/extra",
  ])
    expect(middleware(request(path)).headers.get("location")).not.toBeNull()
})

test("staff token onboarding is public without an existing session", () => {
  expect(
    middleware(request("/staff-onboarding?inviteToken=fixture")).headers.get(
      "location",
    ),
  ).toBeNull()
})

test("protected routes stay on dashboard sign-in and preserve the requested query", () => {
  const location = middleware(request("/inventory?view=stock")).headers.get(
    "location",
  )
  const url = new URL(location ?? "")
  expect(url.origin).toBe("https://ewatrade-dashboard.localhost")
  expect(url.pathname).toBe("/login")
  expect(url.searchParams.get("next")).toBe("/inventory?view=stock")
})

test("a present session reaches full server-side validation", () => {
  expect(
    middleware(
      request("/inventory", "better-auth.session_token=fixture"),
    ).headers.get("location"),
  ).toBeNull()
})

test("the versioned login logo and favicon can load without a session", () => {
  for (const path of [
    "/brand/lagoon-lockup-light.svg",
    "/brand/lagoon-lockup-dark.svg",
    "/brand/lagoon-favicon-light.svg",
    "/brand/lagoon-favicon-dark.svg",
    "/brand/lagoon-apple-touch-icon.png",
    "/brand/ewatrade-logo-precision-rise-v1.svg",
    "/brand/ewatrade-logo-precision-rise-v1-reverse.svg",
    "/brand/ewatrade-mark-precision-rise-v1.png",
    "/favicon.png",
  ]) {
    expect(middleware(request(path)).headers.get("location")).toBeNull()
  }
})

test("the public logo exception grants no access to other brand paths or writes", () => {
  for (const path of [
    "/brand/customer-receipt.png",
    "/brand/lagoon-lockup-light.svg/private",
    "/brand/ewatrade-logo-precision-rise-v1.svg/private",
    "/brand/ewatrade-logo-precision-rise-v2.svg",
  ]) {
    expect(middleware(request(path)).headers.get("location")).toContain(
      "/login",
    )
  }
  const post = new NextRequest(
    "https://ewatrade-dashboard.localhost/brand/ewatrade-logo-precision-rise-v1.svg",
    { method: "POST", headers: { host: "ewatrade-dashboard.localhost" } },
  )
  expect(middleware(post).headers.get("location")).toContain("/login")
})

test("signup and its exact fonts are public while neighboring routes stay protected", () => {
  for (const path of [
    "/signup?access_token=ea_fixture",
    "/shop-v3/cal-sans.woff2",
    "/shop-v3/inter-regular.ttf",
  ])
    expect(middleware(request(path)).headers.get("location")).toBeNull()
  for (const path of [
    "/signup/private",
    "/signup-other",
    "/shop-v3/private.ttf",
  ])
    expect(middleware(request(path)).headers.get("location")).toContain(
      "/login",
    )
})

test("only the deployment's own Vercel Preview host reaches dashboard auth", () => {
  const priorEnv = process.env.VERCEL_ENV
  const priorUrl = process.env.VERCEL_URL
  const host = "ewatrade-dashboard-fixture.vercel.app"
  try {
    process.env.VERCEL_ENV = "preview"
    process.env.VERCEL_URL = host
    const req = (hostname: string, path: string) =>
      new NextRequest(`https://${hostname}${path}`, {
        headers: { host: hostname },
      })
    expect(middleware(req(host, "/login")).headers.get("location")).toBeNull()
    expect(middleware(req(host, "/inventory")).headers.get("location")).toBe(
      `https://${host}/login?next=%2Finventory`,
    )
    expect(
      middleware(req("unrelated.vercel.app", "/login")).headers.get("location"),
    ).not.toBeNull()
    process.env.VERCEL_ENV = "production"
    expect(
      middleware(req(host, "/login")).headers.get("location"),
    ).not.toBeNull()
  } finally {
    if (priorEnv === undefined)
      Reflect.deleteProperty(process.env, "VERCEL_ENV")
    else process.env.VERCEL_ENV = priorEnv
    if (priorUrl === undefined)
      Reflect.deleteProperty(process.env, "VERCEL_URL")
    else process.env.VERCEL_URL = priorUrl
  }
})

test.each([
  "/assistant-review?token=private-locator",
  "/r/AAAAAAAAAAAAAAAAAAAAAA",
])(
  "disposable review and sign-in return keep %s private without opening access",
  (path) => {
    const denied = middleware(request(path))
    const login = new URL(denied.headers.get("location") ?? "")
    expect(login.pathname).toBe("/login")
    expect(login.searchParams.get("next")).toBe(path)
    for (const response of [
      denied,
      middleware(request(path, "better-auth.session_token=fixture")),
      middleware(request(`${login.pathname}${login.search}`)),
    ]) {
      expect(response.headers.get("cache-control")).toBe(
        "private, no-store, max-age=0",
      )
      expect(response.headers.get("referrer-policy")).toBe("no-referrer")
      expect(response.headers.get("x-robots-tag")).toBe(
        "noindex, nofollow, noarchive",
      )
    }
  },
)

test("only the exact embedded signup route is public and restricted to the configured marketing frame", () => {
  const response = middleware(request("/signup/chat"))
  expect(response.headers.get("location")).toBeNull()
  expect(response.headers.get("content-security-policy")).toContain(
    "frame-ancestors 'self'",
  )
  expect(response.headers.get("content-security-policy")).not.toContain("*")
  expect(response.headers.get("referrer-policy")).toBe("no-referrer")
  expect(
    middleware(request("/signup/chat/private")).headers.get("location"),
  ).toContain("/login")
})

test("only an exact short payment code and its image are public, with payment privacy", () => {
  const code = "AbCdEfGhIjKlMnOpQr_-12"
  for (const path of [`/p/${code}`, `/p/${code}/image`, "/pay/signed.token"]) {
    const response = middleware(request(path))
    expect(response.headers.get("location")).toBeNull()
    expect(response.headers.get("cache-control")).toBe(
      "private, no-store, max-age=0",
    )
    expect(response.headers.get("referrer-policy")).toBe("no-referrer")
    expect(response.headers.get("x-robots-tag")).toBe(
      "noindex, nofollow, noarchive",
    )
  }
  for (const path of [
    "/p",
    "/p/short",
    `/p/${code}x`,
    `/p/${code.slice(1)}.`,
    `/p/${code}/private`,
    `/p/${code}/image/extra`,
  ])
    expect(middleware(request(path)).headers.get("location")).toContain(
      "/login",
    )
})

test("the configured payment-link host serves only public payment paths", () => {
  const prior = process.env.PAYMENT_LINK_PUBLIC_ORIGIN
  const code = "AbCdEfGhIjKlMnOpQr_-12"
  const req = (hostname: string, path: string) =>
    new NextRequest(`https://${hostname}${path}`, {
      headers: { host: hostname },
    })
  const sentToMarketing = (hostname: string, path: string) => {
    const location = middleware(req(hostname, path)).headers.get("location")
    expect(location).not.toBeNull()
    const url = new URL(location ?? "")
    expect(url.host).not.toBe(hostname)
    expect(url.pathname).toBe("/")
  }
  try {
    process.env.PAYMENT_LINK_PUBLIC_ORIGIN = "https://app.ewatrade.com"
    for (const path of [`/p/${code}`, `/p/${code}/image`, "/pay/v1.token"]) {
      const response = middleware(req("app.ewatrade.com", path))
      expect(response.headers.get("location")).toBeNull()
      expect(response.headers.get("x-robots-tag")).toBe(
        "noindex, nofollow, noarchive",
      )
      // That host names no tenant.
      expect(
        response.headers.get("x-middleware-request-x-tenant-slug"),
      ).toBeNull()
    }
    // Other paths on that host, and other hosts, keep the normal host rules.
    for (const [hostname, path] of [
      ["app.ewatrade.com", "/assistant"],
      ["app.ewatrade.com", "/login"],
      ["app.ewatrade.com", "/p/short"],
      ["evil.example", `/p/${code}`],
      ["app.ewatrade.com.evil.example", `/p/${code}`],
    ] as const)
      sentToMarketing(hostname, path)
    // A malformed configured origin opens nothing.
    for (const origin of [
      "http://app.ewatrade.com",
      "https://app.ewatrade.com/pay",
      "https://user@app.ewatrade.com",
      "app.ewatrade.com",
    ]) {
      process.env.PAYMENT_LINK_PUBLIC_ORIGIN = origin
      sentToMarketing("app.ewatrade.com", `/p/${code}`)
    }
  } finally {
    if (prior === undefined)
      Reflect.deleteProperty(process.env, "PAYMENT_LINK_PUBLIC_ORIGIN")
    else process.env.PAYMENT_LINK_PUBLIC_ORIGIN = prior
  }
})

test("dedicated payment login keeps return proof private and grants no other host paths", () => {
  const prior = process.env.PAYMENT_LINK_PUBLIC_ORIGIN
  process.env.PAYMENT_LINK_PUBLIC_ORIGIN = "https://pay.ewatrade.com"
  try {
    for (const next of ["/p/AbCdEfGhIjKlMnOpQr_-12", "/pay/v1.signed-token"]) {
      const path = `/login?next=${encodeURIComponent(next)}`
      for (const host of ["pay.ewatrade.com", "ewatrade-dashboard.localhost"]) {
        const response = middleware(
          new NextRequest(`https://${host}${path}`, { headers: { host } }),
        )
        expect(response.headers.get("location")).toBeNull()
        expect(response.headers.get("cache-control")).toBe(
          "private, no-store, max-age=0",
        )
        expect(response.headers.get("referrer-policy")).toBe("no-referrer")
        expect(response.headers.get("x-robots-tag")).toBe(
          "noindex, nofollow, noarchive",
        )
        if (host === "pay.ewatrade.com")
          expect(
            response.headers.get("x-middleware-request-x-tenant-slug"),
          ).toBeNull()
      }
    }
    for (const path of [
      "/login",
      "/login?next=%2Finventory",
      "/login?next=%2Fpay%2Ftoken%2Fprivate",
    ])
      expect(
        middleware(
          new NextRequest(`https://pay.ewatrade.com${path}`, {
            headers: { host: "pay.ewatrade.com" },
          }),
        ).headers.get("location"),
      ).not.toBeNull()
  } finally {
    if (prior === undefined)
      Reflect.deleteProperty(process.env, "PAYMENT_LINK_PUBLIC_ORIGIN")
    else process.env.PAYMENT_LINK_PUBLIC_ORIGIN = prior
  }
})

test("read scheduling requires browser document metadata and overwrites caller hints", () => {
  const documentLoad = {
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
  }
  // Next's adapter strips raw rsc before middleware; absence proves nothing.
  for (const [method, kindHeaders, expected] of [
    ["GET", documentLoad, "document"],
    ["GET", { ...documentLoad, rsc: "1" }, "navigation"],
    [
      "GET",
      { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" },
      "navigation",
    ],
    ["GET", { ...documentLoad, "sec-purpose": "prefetch" }, "navigation"],
    ["GET", {}, "navigation"],
    ["POST", documentLoad, "navigation"],
    ["HEAD", documentLoad, "navigation"],
  ] as const) {
    const response = middleware(
      new NextRequest("https://ewatrade-dashboard.localhost/finance", {
        method,
        headers: {
          host: "ewatrade-dashboard.localhost",
          cookie: "better-auth.session_token=fixture",
          "x-ewatrade-request-kind":
            expected === "document" ? "navigation" : "document",
          ...kindHeaders,
        },
      }),
    )
    expect(response.headers.get("location")).toBeNull()
    expect(
      response.headers.get("x-middleware-request-x-ewatrade-request-kind"),
    ).toBe(expected)
    expect(response.headers.get("x-middleware-request-x-pathname")).toBe(
      "/finance",
    )
  }
  const denied = middleware(
    new NextRequest("https://ewatrade-dashboard.localhost/finance", {
      headers: {
        host: "ewatrade-dashboard.localhost",
        "x-ewatrade-request-kind": "document",
      },
    }),
  )
  expect(denied.headers.get("location")).toContain("/login")
  expect(
    denied.headers.get("x-middleware-request-x-ewatrade-request-kind"),
  ).toBeNull()
})
