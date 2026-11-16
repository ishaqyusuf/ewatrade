import { prisma } from "@ewatrade/db/client"
import {
  expireConnectedPayoutApprovals,
  listConnectedPayoutObservationRecovery,
} from "@ewatrade/db/connected-bank-payouts"
import {
  connectedBankingPilotTenantIds,
  isConnectedBankingLaunchApproved,
} from "@ewatrade/db/connected-banking-launch-gate"
import { enqueueConnectedPayoutObservationRecovery } from "../connected-bank-payouts"

export async function runConnectedPayoutObservationRecovery() {
  const live = process.env.APP_ENV === "production"
  // Trigger's production profile spells the API's "prod" profile in full.
  const env =
    live && process.env.DEV_PROFILE === "production"
      ? { ...process.env, DEV_PROFILE: "prod" }
      : process.env
  const tenantIds = connectedBankingPilotTenantIds(env)
  if (!tenantIds.length || !isConnectedBankingLaunchApproved(env))
    return { queued: 0, expired: 0 }
  const scope = {
    tenantIds,
    environment: live ? ("LIVE" as const) : ("TEST" as const),
    now: new Date(),
  }
  const [candidates, expired] = await Promise.all([
    listConnectedPayoutObservationRecovery(prisma, scope),
    expireConnectedPayoutApprovals(prisma, scope),
  ])
  const enqueued = await Promise.allSettled(
    candidates.map((payout) =>
      enqueueConnectedPayoutObservationRecovery(
        { payoutId: payout.id, tenantId: payout.tenantId },
        payout.lastReconciliationAt,
      ),
    ),
  )
  return {
    expired,
    queued: enqueued.filter(
      (result) => result.status === "fulfilled" && result.value,
    ).length,
  }
}
