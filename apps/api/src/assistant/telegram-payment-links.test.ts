import { expect, test } from "bun:test"
import { capabilityManifest } from "@ewatrade/assistant/capabilities/manifest"
import type {
  Capability,
  CapabilityRole,
} from "@ewatrade/assistant/capabilities/types"
import {
  linkedCapabilityEnabled,
  telegramNativeCapability,
} from "@ewatrade/assistant/channels/policy"
import { TRPCError } from "@trpc/server"
import { assertLinkedAssistantRead } from "./channel-read-policy"

/**
 * Workshop family 18 (payment links). With the per-capability release lists
 * removed (2026-11-19), the links follow their manifest stage and open with the
 * Telegram channel switch. The chat may create or read a link; it never confirms
 * that money arrived: staff confirm a payment report in signed-in EwaTrade
 * (businessBanking), which no assistant capability reaches.
 */

const paymentLinks = capabilityManifest.filter(({ id }) =>
  id.startsWith("sales.payment_links."),
)

test("payment links follow the Telegram channel switch and their manifest stage", () => {
  expect(paymentLinks.map(({ id }) => id)).toEqual([
    "sales.payment_links.read",
    "sales.payment_links.create",
  ])
  for (const capability of paymentLinks) {
    for (const value of [undefined, "", "false", "1"])
      expect(
        linkedCapabilityEnabled(capability, "telegram", {
          ASSISTANT_TELEGRAM_ENABLED: value,
        }),
      ).toBe(false)
    expect(
      linkedCapabilityEnabled(capability, "telegram", {
        ASSISTANT_TELEGRAM_ENABLED: "true",
      }),
    ).toBe(true)
    expect(
      linkedCapabilityEnabled(
        { ...capability, rollout: "planned" },
        "telegram",
        { ASSISTANT_TELEGRAM_ENABLED: "true" },
      ),
    ).toBe(false)
  }
})

test("Telegram reads still enforce each capability's roles", () => {
  const all: CapabilityRole[] = [
    "OWNER",
    "ADMIN",
    "MANAGER",
    "CASHIER",
    "OPERATOR",
  ]
  const environment = { ASSISTANT_TELEGRAM_ENABLED: "true" }
  const restricted: Capability[] = capabilityManifest.filter(
    (capability: Capability) =>
      capability.mode === "read" &&
      telegramNativeCapability(capability) &&
      capability.procedures.length > 0 &&
      (capability.whatsapp?.roles ?? capability.policy.roles).length <
        all.length,
  )
  expect(restricted.length).toBeGreaterThan(0)
  for (const capability of restricted) {
    const roles = capability.whatsapp?.roles ?? capability.policy.roles
    const input = {
      channel: "telegram" as const,
      capabilityId: capability.id,
      path: capability.procedures[0] ?? "",
      type: "query",
    }
    for (const role of all) {
      const read = () =>
        assertLinkedAssistantRead({ ...input, role }, environment)
      if (roles.includes(role)) expect(read().id).toBe(capability.id)
      else expect(read).toThrow(TRPCError)
    }
    expect(() =>
      assertLinkedAssistantRead(
        { ...input, role: roles[0] ?? "OWNER" },
        { ASSISTANT_TELEGRAM_ENABLED: "false" },
      ),
    ).toThrow(TRPCError)
  }
})

test("creating a link only creates the link; it never records money", () => {
  const create = paymentLinks.find(({ mode }) => mode === "write")
  expect(create).toMatchObject({
    action: "payment_links_create",
    effect: "record",
    receipt: "payment_links",
    procedures: ["businessBanking.createPaymentLink"],
  })
  // Telegram may only ever offer what WhatsApp offers natively.
  expect(create && telegramNativeCapability(create)).toBe(true)
})

test("no assistant capability can confirm a payment report or claim", () => {
  const banking = capabilityManifest.flatMap(({ procedures }) =>
    procedures.filter((procedure) => procedure.startsWith("businessBanking.")),
  )
  expect([...new Set(banking)].sort()).toEqual([
    "businessBanking.createPaymentLink",
    "businessBanking.linkCandidates",
  ])
  expect(
    capabilityManifest.filter(({ id }) =>
      /payment[_.]?(?:report|claim)|claim/i.test(id),
    ),
  ).toEqual([])
})
