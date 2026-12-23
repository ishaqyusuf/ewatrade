import { task } from "@trigger.dev/sdk/v3"
import { checkRefundAccess } from "../handlers/domain-refund-access"

export const domainRefundAccess = task({
  id: "domains.refund-access",
  maxDuration: 30,
  retry: { maxAttempts: 1 },
  run: async () => checkRefundAccess(),
})
