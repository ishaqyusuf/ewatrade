import { expect, test } from "bun:test"
import { capabilityManifest } from "../capabilities/manifest"
import type { Capability } from "../capabilities/types"
import {
  assistantWhatsAppPilotTenantIds,
  assistantWhatsAppUserAllowed,
  isAssistantWhatsAppPilotTenant,
  linkedCapabilityEnabled,
  stagedNativeReviewActions,
  telegramChannelEnabled,
  telegramWebReviewDraftEnabled,
  whatsAppCapabilityEnabled,
  whatsAppCapabilityPolicyStamp,
  whatsAppChannelPolicy,
  whatsAppWebReviewDraftEnabled,
} from "./policy"
const search: Capability | undefined = capabilityManifest.find(
  (capability) => capability.id === "search.records",
)
if (!search) throw Error("Search required")
const local = { APP_ENV: "local", ASSISTANT_WHATSAPP_READS_ENABLED: "true" }

test("the linked payout tool prepares a draft for app review under the WhatsApp write gate", () => {
  const payout = capabilityManifest.find(
    (entry) => entry.id === "finance.connected_payout.draft",
  )
  if (!payout) throw Error("Payout draft capability required")
  expect(payout.mode).toBe("draft")
  expect(payout.whatsapp?.mode).toBe("app_review")
  expect(whatsAppCapabilityEnabled(payout, local)).toBe(false)
  expect(
    whatsAppCapabilityEnabled(payout, {
      ...local,
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    }),
  ).toBe(true)
})

test("Preview pilot release stays finite without opening Production or bypassing pilot enrollment", () => {
  const product = capabilityManifest.find(
    (c) => c.id === "catalog.product.create",
  )
  if (!product) throw Error("Product capability required")
  const preview = {
    APP_ENV: "preview",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "pilot",
    ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
  }
  expect(whatsAppCapabilityEnabled(product, preview)).toBe(true)
  expect(whatsAppWebReviewDraftEnabled(product, preview)).toBe(true)
  expect(
    whatsAppCapabilityEnabled(product, { ...preview, APP_ENV: "production" }),
  ).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled(product, {
      ...preview,
      APP_ENV: "production",
    }),
  ).toBe(false)
  expect(
    whatsAppCapabilityEnabled(product, {
      ...preview,
      ASSISTANT_WHATSAPP_ROLLOUT_MODE: "",
    }),
  ).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled(product, {
      ...preview,
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "false",
    }),
  ).toBe(false)
  expect(assistantWhatsAppUserAllowed("qa-actor", ["qa-actor"], preview)).toBe(
    true,
  )
  expect(assistantWhatsAppUserAllowed("other", ["qa-actor"], preview)).toBe(
    false,
  )
  expect(
    isAssistantWhatsAppPilotTenant("qa-tenant", {
      ...preview,
      ASSISTANT_WHATSAPP_PILOT_TENANT_IDS: "qa-tenant",
    }),
  ).toBe(true)
  expect(
    isAssistantWhatsAppPilotTenant("other", {
      ...preview,
      ASSISTANT_WHATSAPP_PILOT_TENANT_IDS: "qa-tenant",
    }),
  ).toBe(false)
  expect(whatsAppCapabilityPolicyStamp([product], preview)).not.toEqual(
    whatsAppCapabilityPolicyStamp([product], {
      ...preview,
      ASSISTANT_WHATSAPP_ROLLOUT_MODE: "",
    }),
  )
})

test("web review drafts never enroll native execution or bypass hosted rollout and write gates", () => {
  const action = capabilityManifest.find(
    (capability: Capability) =>
      capability.mode === "write" &&
      capability.whatsapp?.mode === "app_review" &&
      capability.clients.includes("dashboard") &&
      capability.rollout !== "planned",
  )
  if (!action) throw Error("Existing app review action required")
  const source = { APP_ENV: "local", ASSISTANT_WHATSAPP_WRITES_ENABLED: "true" }
  expect(whatsAppWebReviewDraftEnabled(action, source)).toBe(true)
  expect(whatsAppCapabilityEnabled(action, source)).toBe(false)
  expect(whatsAppWebReviewDraftEnabled(action, {})).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled(action, {
      ...source,
      NODE_ENV: "production",
    }),
  ).toBe(false)
  const hosted = {
    APP_ENV: "production",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
  }
  expect(whatsAppWebReviewDraftEnabled(action, hosted)).toBe(true)
  expect(whatsAppCapabilityEnabled(action, hosted)).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled(action, {
      ...hosted,
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "false",
    }),
  ).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled(action, {
      ...hosted,
      ASSISTANT_WHATSAPP_ROLLOUT_MODE: "pilot",
    }),
  ).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled({ ...action, rollout: "planned" }, source),
  ).toBe(false)
  expect(
    whatsAppWebReviewDraftEnabled({ ...action, clients: ["mobile"] }, source),
  ).toBe(false)
  expect(whatsAppWebReviewDraftEnabled(search, source)).toBe(false)
})
test("Tenant enrollment is separate, explicit, bounded and empty by default", () => {
  expect(assistantWhatsAppPilotTenantIds({})).toEqual([])
  expect(
    isAssistantWhatsAppPilotTenant("tenant", {
      ASSISTANT_WHATSAPP_PILOT_USER_IDS: "tenant",
    }),
  ).toBe(false)
  const env = {
    ASSISTANT_WHATSAPP_PILOT_TENANT_IDS: ` tenant-a,tenant-a, tenant-b, ,${"x".repeat(129)}`,
  }
  expect(assistantWhatsAppPilotTenantIds(env)).toEqual(["tenant-a", "tenant-b"])
  expect(isAssistantWhatsAppPilotTenant("tenant-a", env)).toBe(true)
  expect(isAssistantWhatsAppPilotTenant("other", env)).toBe(false)
  expect(isAssistantWhatsAppPilotTenant("", env)).toBe(false)
})
test("WhatsApp source needs explicit native support, local nonproduction runtime and a current gate", () => {
  expect(whatsAppCapabilityEnabled(search, local)).toBe(true)
  for (const env of [
    {},
    { APP_ENV: "production", ASSISTANT_WHATSAPP_READS_ENABLED: "true" },
    { ...local, NODE_ENV: "production" },
    { ...local, ASSISTANT_WHATSAPP_READS_ENABLED: "false" },
  ])
    expect(whatsAppCapabilityEnabled(search, env)).toBe(false)
  for (const change of [
    { clients: ["dashboard"] as const },
    { whatsapp: undefined },
    { whatsapp: { mode: "app_review", rollout: "enabled" } as const },
    { rollout: "planned" as const },
    { whatsapp: { mode: "native", rollout: "planned" } as const },
  ])
    expect(whatsAppCapabilityEnabled({ ...search, ...change }, local)).toBe(
      false,
    )
  expect(
    whatsAppCapabilityEnabled(
      { ...search, whatsapp: { mode: "native", rollout: "pilot" } },
      { APP_ENV: "production", ASSISTANT_WHATSAPP_READS_ENABLED: "true" },
    ),
  ).toBe(true)
})
test("default channel gates are closed and source compatibility never grants write support", () => {
  expect(whatsAppChannelPolicy({})).toMatchObject({
    reads: false,
    writes: false,
    media: false,
  })
  const write = capabilityManifest.find(
    (capability) => capability.id === "sales.order.create",
  )
  if (!write) throw Error("Write required")
  expect(
    whatsAppCapabilityEnabled(write, {
      ...local,
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    }),
  ).toBe(false)
})
test("policy evidence changes for gate/rollout changes but ignores documentation edits", () => {
  const original = whatsAppCapabilityPolicyStamp([search], local)
  expect(
    whatsAppCapabilityPolicyStamp(
      [{ ...search, tests: [], examples: [] }],
      local,
    ),
  ).toEqual(original)
  expect(
    whatsAppCapabilityPolicyStamp([search], {
      ...local,
      ASSISTANT_WHATSAPP_READS_ENABLED: "false",
    }),
  ).not.toEqual(original)
  expect(
    whatsAppCapabilityPolicyStamp(
      [{ ...search, whatsapp: { mode: "native", rollout: "planned" } }],
      local,
    ),
  ).not.toEqual(original)
})

test("unknown rollout metadata fails closed even when transpilation does not enforce types", () => {
  const malformed: Capability = {
    ...search,
    whatsapp: JSON.parse('{"mode":"native","rollout":"future"}'),
  }
  expect(
    whatsAppCapabilityEnabled(malformed, {
      APP_ENV: "production",
      ASSISTANT_WHATSAPP_READS_ENABLED: "true",
    }),
  ).toBe(false)
})

test("only explicit server public rollout opens enrollment; pilot remains exact and closed", () => {
  for (const env of [
    {},
    { ASSISTANT_WHATSAPP_ROLLOUT_MODE: "enabled" },
    { ASSISTANT_WHATSAPP_ROLLOUT_MODE: "PUBLIC" },
  ]) {
    expect(assistantWhatsAppUserAllowed("registered", [], env)).toBe(false)
    expect(isAssistantWhatsAppPilotTenant("business", env)).toBe(false)
    expect(assistantWhatsAppUserAllowed("pilot", ["pilot"], env)).toBe(true)
    expect(assistantWhatsAppUserAllowed("pilot", ["superpilot"], env)).toBe(
      false,
    )
  }
  const env = { ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public" }
  expect(assistantWhatsAppUserAllowed("registered", [], env)).toBe(true)
  expect(isAssistantWhatsAppPilotTenant("business", env)).toBe(true)
  for (const invalid of ["", " ", "x".repeat(129)]) {
    expect(assistantWhatsAppUserAllowed(invalid, [], env)).toBe(false)
    expect(isAssistantWhatsAppPilotTenant(invalid, env)).toBe(false)
  }
  expect(whatsAppChannelPolicy(env)).toMatchObject({
    reads: false,
    writes: false,
    media: false,
  })
})

test("hosted public rollout opens native source capabilities by their manifest stage", () => {
  const hosted = {
    APP_ENV: "production",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
    ASSISTANT_WHATSAPP_READS_ENABLED: "true",
    ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
  }
  expect(whatsAppCapabilityEnabled(search, hosted)).toBe(true)
  expect(
    whatsAppCapabilityEnabled(search, {
      ...hosted,
      ASSISTANT_WHATSAPP_READS_ENABLED: "false",
    }),
  ).toBe(false)
  expect(
    whatsAppCapabilityEnabled(search, {
      ...hosted,
      ASSISTANT_WHATSAPP_ROLLOUT_MODE: "pilot",
    }),
  ).toBe(false)
  for (const changed of [
    { ...search, rollout: "planned" as const },
    {
      ...search,
      whatsapp: { mode: "app_review" as const, rollout: "source" as const },
    },
    {
      ...search,
      whatsapp: { mode: "native" as const, rollout: "planned" as const },
    },
  ])
    expect(whatsAppCapabilityEnabled(changed, hosted)).toBe(false)
  expect(whatsAppCapabilityPolicyStamp([search], hosted)).not.toEqual(
    whatsAppCapabilityPolicyStamp([search], {
      ...hosted,
      ASSISTANT_WHATSAPP_ROLLOUT_MODE: "pilot",
    }),
  )
})

test("hosted native source writes still require the write gate", () => {
  const write = capabilityManifest.find(
    (capability: Capability) =>
      capability.mode === "write" &&
      capability.whatsapp?.mode === "native" &&
      capability.whatsapp.rollout === "source" &&
      capability.rollout !== "planned",
  )
  if (!write) throw new Error("Native source write required")
  const hosted = {
    APP_ENV: "production",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
    ASSISTANT_WHATSAPP_READS_ENABLED: "true",
  }
  expect(whatsAppCapabilityEnabled(write, hosted)).toBe(false)
  expect(
    whatsAppCapabilityEnabled(write, {
      ...hosted,
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    }),
  ).toBe(true)
})

test("newer native reviews stay on web review in hosted releases until explicitly named", () => {
  const payment: Capability | undefined = capabilityManifest.find(
    (capability: Capability) =>
      capability.mode === "write" && capability.action === "payment_record",
  )
  if (!payment) throw Error("payment_record capability required")
  const hosted = {
    APP_ENV: "production",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
  }
  expect(whatsAppWebReviewDraftEnabled(payment, hosted)).toBe(true)
  expect(whatsAppCapabilityEnabled(payment, hosted)).toBe(false)
  expect(
    whatsAppCapabilityEnabled(payment, {
      ...hosted,
      ASSISTANT_WHATSAPP_NATIVE_REVIEW_ACTIONS: "stock_receive, payment_record",
    }),
  ).toBe(payment.whatsapp?.mode === "native")
  expect(
    whatsAppCapabilityEnabled(payment, {
      APP_ENV: "local",
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    }),
  ).toBe(false)
  expect(
    whatsAppCapabilityEnabled(payment, {
      APP_ENV: "local",
      ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
      ASSISTANT_WHATSAPP_NATIVE_REVIEW_ACTIONS: "payment_record",
    }),
  ).toBe(payment.whatsapp?.mode === "native")
})

test("Telegram opens compatible reads and writes by manifest stage, independently of WhatsApp configuration", () => {
  const sale = capabilityManifest.find(
    (entry) => entry.id === "sales.order.record_simple",
  )
  const stagedOrder = capabilityManifest.find(
    (entry) => entry.id === "sales.order.create",
  )
  if (!sale || !stagedOrder) throw Error("Sale capabilities required")
  const config = { ASSISTANT_TELEGRAM_ENABLED: "true" }
  expect(linkedCapabilityEnabled(search, "telegram", config)).toBe(true)
  expect(linkedCapabilityEnabled(sale, "telegram", config)).toBe(true)
  // Staged native reviews never confirm in Telegram chat.
  expect(linkedCapabilityEnabled(stagedOrder, "telegram", config)).toBe(false)
  expect(telegramWebReviewDraftEnabled(stagedOrder, config)).toBe(true)
  expect(linkedCapabilityEnabled(sale, "whatsapp", config)).toBe(false)
})

test("Telegram stays off unless ASSISTANT_TELEGRAM_ENABLED is exactly true", () => {
  const sale = capabilityManifest.find(
    (entry) => entry.id === "sales.order.record_simple",
  )
  if (!sale) throw Error("Sale capability required")
  for (const value of [undefined, "", "false", "TRUE", "1", " true"]) {
    const env = { ASSISTANT_TELEGRAM_ENABLED: value }
    expect(telegramChannelEnabled(env)).toBe(false)
    expect(linkedCapabilityEnabled(search, "telegram", env)).toBe(false)
    expect(linkedCapabilityEnabled(sale, "telegram", env)).toBe(false)
    expect(telegramWebReviewDraftEnabled(sale, env)).toBe(false)
  }
})

test("source capabilities are on once their channel is enabled", () => {
  const source: Capability[] = capabilityManifest.filter(
    (entry: Capability) =>
      entry.mode === "read" &&
      entry.rollout === "source" &&
      entry.whatsapp?.mode === "native" &&
      entry.whatsapp.rollout === "source",
  )
  expect(source.length).toBeGreaterThan(0)
  const hosted = {
    APP_ENV: "production",
    NODE_ENV: "production",
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
    ASSISTANT_WHATSAPP_READS_ENABLED: "true",
    ASSISTANT_TELEGRAM_ENABLED: "true",
  }
  for (const capability of source) {
    expect(linkedCapabilityEnabled(capability, "whatsapp", hosted)).toBe(true)
    expect(linkedCapabilityEnabled(capability, "telegram", hosted)).toBe(true)
  }
})

test("planned capabilities stay off on WhatsApp and Telegram in every hosted environment", () => {
  const planned: Capability[] = capabilityManifest.filter(
    (entry: Capability) => entry.rollout === "planned",
  )
  const aheadOfApp = planned.filter((entry) => entry.whatsapp?.aheadOfApp)
  expect(aheadOfApp.map(({ id }) => id).sort()).toEqual([
    "finance.shipment.cost",
    "finance.shipment.create",
    "finance.shipment.receive",
    "finance.shipments.read",
    "services.intake.options.read",
    "services.work.assign",
    "services.work.context.read",
    "services.work.review",
    "services.work.transition",
  ])
  const open = {
    ASSISTANT_WHATSAPP_ROLLOUT_MODE: "public",
    ASSISTANT_WHATSAPP_READS_ENABLED: "true",
    ASSISTANT_WHATSAPP_WRITES_ENABLED: "true",
    ASSISTANT_WHATSAPP_NATIVE_REVIEW_ACTIONS: stagedNativeReviewActions.join(),
    ASSISTANT_TELEGRAM_ENABLED: "true",
  }
  for (const appEnv of ["production", "preview"])
    for (const capability of planned) {
      const env = {
        ...open,
        APP_ENV: appEnv,
        NODE_ENV: "production",
        ...(appEnv === "preview"
          ? { ASSISTANT_WHATSAPP_ROLLOUT_MODE: "pilot" }
          : {}),
      }
      expect(linkedCapabilityEnabled(capability, "whatsapp", env)).toBe(false)
      expect(linkedCapabilityEnabled(capability, "telegram", env)).toBe(false)
      expect(whatsAppWebReviewDraftEnabled(capability, env)).toBe(false)
      expect(telegramWebReviewDraftEnabled(capability, env)).toBe(false)
    }
  // Local source development can still try WhatsApp-first work.
  const read = aheadOfApp.find((entry) => entry.mode === "read")
  if (!read) throw Error("Ahead-of-app read required")
  expect(
    linkedCapabilityEnabled(read, "whatsapp", { ...open, APP_ENV: "local" }),
  ).toBe(true)
})
