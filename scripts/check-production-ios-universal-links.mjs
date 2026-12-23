import {
  PRODUCTION_IOS_DASHBOARD_LINK,
  PRODUCTION_IOS_UNIVERSAL_LINK,
  validateProductionIosUniversalLinks,
} from "./production-ios-universal-links.mjs"

for (const expected of [
  PRODUCTION_IOS_UNIVERSAL_LINK,
  PRODUCTION_IOS_DASHBOARD_LINK,
]) {
  const host = new URL(expected.url).host
  try {
    const response = await fetch(expected.url, {
      headers: { Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    })
    const failure = validateProductionIosUniversalLinks(
      {
        status: response.status,
        redirected: response.redirected,
        contentType: response.headers.get("content-type"),
        body: await response.text(),
      },
      expected,
    )
    if (failure) throw new Error(failure)
    console.log(`Production iOS Universal Link association passed for ${host}.`)
  } catch (error) {
    console.error(
      `Production iOS Universal Link association failed for ${host}`,
      error instanceof Error ? error.message : "UNKNOWN_ERROR",
    )
    process.exitCode = 1
  }
}
