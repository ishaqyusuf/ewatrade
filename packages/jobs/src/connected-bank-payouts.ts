import { triggerTaskOnce } from "./trigger"

export const CONNECTED_PAYOUT_DISPATCH_JOB = "banking.connected-payout.dispatch"
export const CONNECTED_PAYOUT_OBSERVATION_JOB =
  "banking.connected-payout.observe"

export type ConnectedPayoutJob = { tenantId: string; payoutId: string }

export function enqueueConnectedPayout(payload: ConnectedPayoutJob) {
  return triggerTaskOnce(CONNECTED_PAYOUT_DISPATCH_JOB, payload, {
    idempotencyKey: `connected-bank-payout:${payload.tenantId}:${payload.payoutId}`,
    idempotencyKeyTTL: "10m",
  })
}

export function enqueueConnectedPayoutObservation(payload: ConnectedPayoutJob) {
  return triggerTaskOnce(CONNECTED_PAYOUT_OBSERVATION_JOB, payload, {
    idempotencyKey: `connected-bank-payout-observe:${payload.tenantId}:${payload.payoutId}`,
    idempotencyKeyTTL: "10m",
    delay: new Date(Date.now() + 120_000),
  })
}
