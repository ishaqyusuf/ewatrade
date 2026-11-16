import type { Capability } from "@ewatrade/assistant/capabilities/types"
import { whatsAppAheadOfApp } from "@ewatrade/assistant/channels/policy"
import { commercePreparationEnabled } from "./preparation-observability"

/** Every shipped capability is on; planned ones are not built yet, except in a channel released ahead of the app. */
export function generalCapabilityEnabled(
  capability: Capability,
  channel?: "whatsapp" | "telegram",
) {
  if (
    capability.id === "finance.connected_payout.draft" &&
    process.env.CONNECTED_BANKING_ASSISTANT_DRAFTS_ENABLED !== "true"
  )
    return false
  if (
    !commercePreparationEnabled() &&
    [
      "catalog.categories.suggest",
      "catalog.categories.attributes",
      "sales.order.prepare",
      "services.job.prepare",
    ].includes(capability.id)
  )
    return false
  return (
    capability.rollout !== "planned" ||
    (channel === "whatsapp" && whatsAppAheadOfApp(capability))
  )
}
