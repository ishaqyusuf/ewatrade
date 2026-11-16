import { describe, expect, test } from "bun:test"

import {
  isConnectedBankingEnabledForTenant,
  isConnectedBankingLaunchApproved,
} from "./connected-banking-launch-gate"

const prod = {
  APP_ENV: "production",
  DEV_PROFILE: "prod",
  NODE_ENV: "production",
}

describe("connected banking launch gate", () => {
  test("on for local, dev and preview", () => {
    for (const APP_ENV of ["local", "dev", "preview"])
      expect(isConnectedBankingLaunchApproved({ APP_ENV })).toBe(true)
    expect(
      isConnectedBankingEnabledForTenant("t1", { APP_ENV: "preview" }),
    ).toBe(true)
  })

  test("off in production by default and without an allowlist", () => {
    expect(isConnectedBankingLaunchApproved(prod)).toBe(false)
    expect(
      isConnectedBankingLaunchApproved({
        ...prod,
        CONNECTED_BANKING_LAUNCH_APPROVED: "true",
      }),
    ).toBe(false)
  })

  test("a stray production signal closes a preview APP_ENV", () => {
    expect(
      isConnectedBankingLaunchApproved({
        APP_ENV: "preview",
        VERCEL_ENV: "production",
      }),
    ).toBe(false)
  })

  test("a production build on Vercel Preview requires matching Preview markers", () => {
    const preview = {
      APP_ENV: "preview",
      DEV_PROFILE: "preview",
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
    }
    expect(isConnectedBankingEnabledForTenant("t1", preview)).toBe(true)
    for (const overrides of [
      { APP_ENV: "dev" },
      { DEV_PROFILE: undefined },
      { DEV_PROFILE: "prod" },
      { VERCEL_ENV: undefined },
      { VERCEL_ENV: "production" },
    ])
      expect(
        isConnectedBankingEnabledForTenant("t1", { ...preview, ...overrides }),
      ).toBe(false)
  })

  test("approved production only admits allowlisted businesses", () => {
    const env = {
      ...prod,
      CONNECTED_BANKING_LAUNCH_APPROVED: "true",
      CONNECTED_BANKING_PILOT_TENANT_IDS: " t1 ,t2",
    }
    expect(isConnectedBankingEnabledForTenant("t1", env)).toBe(true)
    expect(isConnectedBankingEnabledForTenant("t3", env)).toBe(false)
    expect(isConnectedBankingEnabledForTenant("", env)).toBe(false)
  })

  test("unknown runtime stays off", () => {
    expect(isConnectedBankingLaunchApproved({})).toBe(false)
  })
})
