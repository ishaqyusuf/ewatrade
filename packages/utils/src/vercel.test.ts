import { afterEach, describe, expect, it, mock } from "bun:test"
import { provisionTenantVercelDomains } from "./vercel"

const originalFetch = globalThis.fetch
const originalWarn = console.warn
const originalEnv = {
  VERCEL_API_TOKEN: process.env.VERCEL_API_TOKEN,
  VERCEL_POS_PROJECT_ID: process.env.VERCEL_POS_PROJECT_ID,
  VERCEL_STOREFRONT_PROJECT_ID: process.env.VERCEL_STOREFRONT_PROJECT_ID,
}

function setVercelEnv(values: Partial<typeof originalEnv>) {
  for (const key of Object.keys(originalEnv) as Array<
    keyof typeof originalEnv
  >) {
    const value = values[key]

    if (value === undefined) {
      delete process.env[key]
      continue
    }

    process.env[key] = value
  }
}

describe("Vercel tenant domain provisioning", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch
    console.warn = originalWarn
    setVercelEnv(originalEnv)
  })

  it("provisions only configured surface project domains", async () => {
    const fetchMock = mock(
      (
        _input: Parameters<typeof fetch>[0],
        _init?: Parameters<typeof fetch>[1],
      ) => Promise.resolve(new Response(null, { status: 200 })),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch
    setVercelEnv({
      VERCEL_API_TOKEN: "vcp_test_token",
      VERCEL_STOREFRONT_PROJECT_ID: "prj_storefront",
      VERCEL_POS_PROJECT_ID: "",
    })

    await provisionTenantVercelDomains({
      storefrontDomain: "demo.ewatrade.com",
      posDomain: "demo-pos.ewatrade.com",
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const firstCall = fetchMock.mock.calls[0]

    expect(firstCall?.[0]).toBe(
      "https://api.vercel.com/v10/projects/prj_storefront/domains",
    )
    expect(firstCall?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ name: "demo.ewatrade.com" }),
    })
  })

  it("skips provisioning when the Vercel token is absent", async () => {
    const fetchMock = mock(
      (
        _input: Parameters<typeof fetch>[0],
        _init?: Parameters<typeof fetch>[1],
      ) => Promise.resolve(new Response(null, { status: 200 })),
    )
    const warnMock = mock(() => undefined)
    globalThis.fetch = fetchMock as unknown as typeof fetch
    console.warn = warnMock as typeof console.warn
    setVercelEnv({
      VERCEL_STOREFRONT_PROJECT_ID: "prj_storefront",
      VERCEL_POS_PROJECT_ID: "",
    })

    await provisionTenantVercelDomains({
      storefrontDomain: "demo.ewatrade.com",
      posDomain: "demo-pos.ewatrade.com",
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(warnMock).toHaveBeenCalledTimes(1)
  })
})

describe("Preview Storefront host attachment", () => {
  const keys = [
    "VERCEL_API_TOKEN",
    "VERCEL_STOREFRONT_PREVIEW_PROJECT_ID",
    "VERCEL_STOREFRONT_PREVIEW_ALIAS",
    "VERCEL_TEAM_ID",
  ] as const
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]))
  afterEach(() => {
    globalThis.fetch = originalFetch
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  })

  it("adds the project domain, then aliases it to the stable alias build", async () => {
    process.env.VERCEL_API_TOKEN = "token"
    process.env.VERCEL_STOREFRONT_PREVIEW_PROJECT_ID = "prj_preview"
    process.env.VERCEL_STOREFRONT_PREVIEW_ALIAS = "sf-preview.vercel.app"
    process.env.VERCEL_TEAM_ID = "team_1"
    const calls: string[] = []
    globalThis.fetch = mock((input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      calls.push(url)
      if (url.includes("/domains"))
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: { code: "domain_already_in_use" } }),
            { status: 409 },
          ),
        )
      if (url.includes("/v13/deployments/"))
        return Promise.resolve(new Response(JSON.stringify({ id: "dpl_1" })))
      return Promise.resolve(new Response("{}"))
    }) as unknown as typeof fetch

    const { attachPreviewStorefrontHost } = await import("./vercel")
    expect(await attachPreviewStorefrontHost("shop-qa.ewatrade.com")).toEqual({
      ok: true,
    })
    expect(calls).toEqual([
      "https://api.vercel.com/v10/projects/prj_preview/domains?teamId=team_1",
      "https://api.vercel.com/v13/deployments/sf-preview.vercel.app?teamId=team_1",
      "https://api.vercel.com/v2/deployments/dpl_1/aliases?teamId=team_1",
    ])
  })

  it("issues a certificate and retries when the new host has none", async () => {
    process.env.VERCEL_API_TOKEN = "token"
    process.env.VERCEL_STOREFRONT_PREVIEW_PROJECT_ID = "prj_preview"
    process.env.VERCEL_STOREFRONT_PREVIEW_ALIAS = "sf-preview.vercel.app"
    process.env.VERCEL_TEAM_ID = "team_1"
    const calls: string[] = []
    let aliasAttempts = 0
    globalThis.fetch = mock((input: Parameters<typeof fetch>[0]) => {
      const url = String(input)
      calls.push(url)
      if (url.includes("/v13/deployments/"))
        return Promise.resolve(new Response(JSON.stringify({ id: "dpl_1" })))
      if (url.includes("/aliases") && aliasAttempts++ === 0)
        return Promise.resolve(
          new Response(
            JSON.stringify({
              error: {
                message:
                  "The domain you are trying to associate is missing a SSL certificate",
              },
            }),
            { status: 400 },
          ),
        )
      return Promise.resolve(new Response("{}"))
    }) as unknown as typeof fetch

    const { attachPreviewStorefrontHost } = await import("./vercel")
    expect(await attachPreviewStorefrontHost("shop-qa.ewatrade.com")).toEqual({
      ok: true,
    })
    expect(calls).toEqual([
      "https://api.vercel.com/v10/projects/prj_preview/domains?teamId=team_1",
      "https://api.vercel.com/v13/deployments/sf-preview.vercel.app?teamId=team_1",
      "https://api.vercel.com/v2/deployments/dpl_1/aliases?teamId=team_1",
      "https://api.vercel.com/v8/certs?teamId=team_1",
      "https://api.vercel.com/v2/deployments/dpl_1/aliases?teamId=team_1",
    ])
  })

  it("does nothing without Preview settings", async () => {
    for (const key of keys) delete process.env[key]
    const fetchMock = mock(() => Promise.resolve(new Response("{}")))
    globalThis.fetch = fetchMock as unknown as typeof fetch
    const { attachPreviewStorefrontHost } = await import("./vercel")
    expect((await attachPreviewStorefrontHost("shop-qa.ewatrade.com")).ok).toBe(
      false,
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
