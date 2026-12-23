import { expect, test } from "bun:test"
import { domainJobsApproved } from "./domain-launch"

test("Trigger and API production spellings require explicit approval", () => {
  for (const DEV_PROFILE of ["production", "prod"]) {
    const env = { APP_ENV: "production", NODE_ENV: "production", DEV_PROFILE }
    expect(domainJobsApproved(env)).toBe(false)
    expect(
      domainJobsApproved({ ...env, WEBSITE_DOMAINS_LAUNCH_APPROVED: "false" }),
    ).toBe(false)
    expect(
      domainJobsApproved({ ...env, WEBSITE_DOMAINS_LAUNCH_APPROVED: "true" }),
    ).toBe(true)
  }
})
test("wrong and incomplete hosted profiles stay closed", () => {
  const env = {
    APP_ENV: "production",
    NODE_ENV: "production",
    DEV_PROFILE: "production",
    WEBSITE_DOMAINS_LAUNCH_APPROVED: "true",
  }
  for (const override of [
    { APP_ENV: "preview" },
    { DEV_PROFILE: "preview" },
    { NODE_ENV: "test" },
    { APP_ENV: undefined },
    { DEV_PROFILE: undefined },
    { NODE_ENV: undefined },
  ]) {
    expect(domainJobsApproved({ ...env, ...override })).toBe(false)
  }
})
