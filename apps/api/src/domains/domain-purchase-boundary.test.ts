import { expect, test } from "bun:test"

// Isolate the mocked auth boundary and the production-only launch flag.
test("registered domain routes enforce website-only purchases", () => {
  const fixture = new URL(
    "./fixtures/domain-purchase-boundary.fixture.ts",
    import.meta.url,
  ).pathname
  const result = Bun.spawnSync(
    [process.execPath, "--no-env-file", "test", fixture],
    {
      cwd: new URL("../../../../", import.meta.url).pathname,
      env: {
        PATH: process.env.PATH,
        APP_ENV: "production",
        DEV_PROFILE: "prod",
        NODE_ENV: "production",
        WEBSITE_DOMAINS_LAUNCH_APPROVED: "true",
        EWATRADE_DATABASE_URL: "postgresql://127.0.0.1:1/offline",
      },
      timeout: 25000,
    },
  )
  if (result.exitCode !== 0)
    throw Error(result.stderr.toString() || result.stdout.toString())
  expect(result.exitCode).toBe(0)
}, 30000)
