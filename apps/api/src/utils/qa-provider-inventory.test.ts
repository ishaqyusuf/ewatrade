import { describe, expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join, relative } from "node:path"
import { qaLiveEffectForProcedure } from "./qa-provider-operation"

/**
 * Every API procedure whose name suggests a provider effect (money, WhatsApp,
 * Telegram, checkout, refund, notify/send) must either be classified by the
 * QA provider boundary or carry a reviewed reason here. A new procedure that
 * fits the pattern fails this test until someone decides which it is, so QA
 * data cannot quietly reach a live provider.
 */
type Review =
  | { kind: "classified"; path: string }
  | { kind: "guarded_in"; file: string; reason: string }
  | { kind: "no_provider_effect"; reason: string }

const ledgerOnly: Review = {
  kind: "no_provider_effect",
  reason: "Records money movement in the ledger; no provider call.",
}
const readOnly: Review = {
  kind: "no_provider_effect",
  reason: "Read-only query.",
}
const ownLink: Review = {
  kind: "no_provider_effect",
  reason:
    "Links or unlinks the signed-in person's own assistant chat; no customer message.",
}
const routedEmail: Review = {
  kind: "guarded_in",
  file: "packages/email/src/index.ts",
  reason: "Platform email to the account; .test addresses are QA-routed.",
}

const REVIEWED: Record<string, Review> = {
  "account-privacy.ts:sendOutcomeNotice": routedEmail,
  "assistant-channels.ts:confirmTelegramLink": ownLink,
  "assistant-channels.ts:confirmWhatsAppLink": ownLink,
  "assistant-channels.ts:createTelegramLink": ownLink,
  "assistant-channels.ts:createWhatsAppLink": ownLink,
  "assistant-channels.ts:rejectTelegramLink": ownLink,
  "assistant-channels.ts:revokeTelegram": ownLink,
  "assistant-channels.ts:revokeWhatsApp": ownLink,
  "assistant-channels.ts:selectWhatsAppScope": ownLink,
  "assistant-channels.ts:telegramAvailability": readOnly,
  "assistant-channels.ts:telegramConnections": readOnly,
  "assistant-channels.ts:telegramLink": readOnly,
  "assistant-channels.ts:whatsAppBusinesses": readOnly,
  "assistant-channels.ts:whatsAppChats": readOnly,
  "assistant-channels.ts:whatsAppConnections": readOnly,
  "assistant-channels.ts:whatsAppLink": readOnly,
  "assistant-channels.ts:whatsAppStores": readOnly,
  "business-banking.ts:reportPaymentWithRefund": {
    kind: "no_provider_effect",
    reason: "Payer reports a manual transfer; nothing is sent to a bank.",
  },
  "customer-ledger.ts:cancelRefund": ledgerOnly,
  "customer-ledger.ts:completeRefund": ledgerOnly,
  "customer-ledger.ts:refundRequestDetail": readOnly,
  "customer-ledger.ts:refundRequests": readOnly,
  "customer-ledger.ts:refundUnusedCredit": ledgerOnly,
  "customer-ledger.ts:requestRefund": ledgerOnly,
  "customer-ledger.ts:requestRefundDetails": ledgerOnly,
  "customer-ledger.ts:reserveRefund": ledgerOnly,
  "domains.ts:createCheckout": {
    kind: "classified",
    path: "domains.createCheckout",
  },
  "order-money.ts:refund": ledgerOnly,
  "prescription-access.ts:createCheckout": {
    kind: "guarded_in",
    file: "packages/payments/src/prescription-checkout-handoff.ts",
    reason: "Customer checkout handoff evaluates the QA provider policy.",
  },
  "prescriptions.ts:connectWhatsAppManually": {
    kind: "classified",
    path: "prescriptions.connectWhatsAppManually",
  },
  "prescriptions.ts:refund": {
    kind: "classified",
    path: "prescriptions.refund",
  },
  "prescriptions.ts:retestWhatsAppConnection": {
    kind: "classified",
    path: "prescriptions.retestWhatsAppConnection",
  },
  "prescriptions.ts:selectWhatsAppEmbeddedSignupNumber": {
    kind: "classified",
    path: "prescriptions.selectWhatsAppEmbeddedSignupNumber",
  },
  "prescriptions.ts:suspendWhatsAppStoreBinding": {
    kind: "classified",
    path: "prescriptions.suspendWhatsAppStoreBinding",
  },
  "prescriptions.ts:updateWhatsAppConnectionLifecycle": {
    kind: "classified",
    path: "prescriptions.updateWhatsAppConnectionLifecycle",
  },
  "prescriptions.ts:whatsappConnections": readOnly,
  "prescriptions.ts:whatsappEmbeddedSignupSession": {
    kind: "classified",
    path: "prescriptions.whatsappEmbeddedSignupSession",
  },
  "prescriptions.ts:whatsappEmbeddedSignupUrl": {
    kind: "classified",
    path: "prescriptions.whatsappEmbeddedSignupUrl",
  },
  "retail-ops-subscriptions.ts:createSubscriptionCheckoutIntent": {
    kind: "classified",
    path: "retailOpsSubscriptions.createSubscriptionCheckoutIntent",
  },
  "service-commerce/channels.ts:saveCustomerWhatsAppConnection": {
    kind: "classified",
    path: "serviceCommerce.saveCustomerWhatsAppConnection",
  },
  "service-commerce/customer-conversations.ts:accountIssueStoreConversationWhatsAppBridge":
    {
      kind: "no_provider_effect",
      reason:
        "Customer-initiated bridge link on a public store; QA hosts are refused publicly.",
    },
  "service-commerce/customer-conversations.ts:accountSendStoreConversationText":
    {
      kind: "no_provider_effect",
      reason:
        "Customer writes to the store's inbox; no outbound provider send.",
    },
  "service-commerce/customer-conversations.ts:mobileIssueStoreConversationWhatsAppBridge":
    {
      kind: "no_provider_effect",
      reason:
        "Customer-initiated bridge link on a public store; QA hosts are refused publicly.",
    },
  "service-commerce/customer-conversations.ts:mobileSendStoreConversationText":
    {
      kind: "no_provider_effect",
      reason:
        "Customer writes to the store's inbox; no outbound provider send.",
    },
  "service-commerce/intake.ts:submitWhatsAppIntake": {
    kind: "no_provider_effect",
    reason: "Inbound WhatsApp intake from the internal webhook.",
  },
  "store-subscriptions.ts:prepareRefundReviewResponse": {
    kind: "no_provider_effect",
    reason: "Platform admin prepares a store refund review; no provider call.",
  },
  "store-subscriptions.ts:refundReviewQueue": readOnly,
  "store-subscriptions.ts:submitRefundReviewResponse": {
    kind: "no_provider_effect",
    reason:
      "Platform-admin store review response; store subscriptions are not QA test plans.",
  },
  "storefront-requests.ts:notifyByEmail": {
    kind: "guarded_in",
    file: "apps/api/src/trpc/routers/storefront-requests.ts",
    reason: "QA businesses only email routed QA addresses.",
  },
}

const GUARD_MARKERS = [
  "evaluateQaProviderPolicy",
  "assertQaProviderAllowed",
  "evaluateQaCustomerEmail",
  "getQaPolicyEnvironment",
]
const PROVIDER_NAME =
  /(whatsapp|paystack|payout|sms|refund|checkout|telegram|disburse|broadcast|send|notify)/i
const PROCEDURE = /^\s+([a-zA-Z]+):\s*[a-zA-Z]*[pP]rocedure\b/gm

const repoRoot = join(import.meta.dir, "../../../..")
const routersDir = join(import.meta.dir, "../trpc/routers")

function routerFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return routerFiles(path)
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
      ? [path]
      : []
  })
}

function providerNamedProcedures() {
  const found: string[] = []
  for (const file of routerFiles(routersDir)) {
    const source = readFileSync(file, "utf8")
    for (const match of source.matchAll(PROCEDURE)) {
      const name = match[1] ?? ""
      if (PROVIDER_NAME.test(name))
        found.push(`${relative(routersDir, file)}:${name}`)
    }
  }
  return [...new Set(found)].sort()
}

describe("QA provider procedure inventory", () => {
  const found = providerNamedProcedures()

  test("every provider-named procedure has a reviewed QA decision", () => {
    expect(found.filter((key) => !REVIEWED[key])).toEqual([])
  })

  test("classified procedures are blocked for QA data by the boundary", () => {
    for (const [key, review] of Object.entries(REVIEWED))
      if (review.kind === "classified")
        expect([key, qaLiveEffectForProcedure(review.path)]).not.toEqual([
          key,
          null,
        ])
  })

  test("service-guarded procedures still call a QA guard", () => {
    for (const [key, review] of Object.entries(REVIEWED)) {
      if (review.kind !== "guarded_in") continue
      const source = readFileSync(join(repoRoot, review.file), "utf8")
      expect([
        key,
        GUARD_MARKERS.some((marker) => source.includes(marker)),
      ]).toEqual([key, true])
    }
  })
})
