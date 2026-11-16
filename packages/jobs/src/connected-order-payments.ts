import { triggerTaskOnce } from "./trigger"

export const CONNECTED_PAYMENT_RECOVERY_JOB =
  "banking.connected-payment.recover"

export type ConnectedPaymentRecoveryJob = {
  tenantId: string
  attemptId: string
}

/** One delayed observation for an existing attempt. Its checkout is never recreated. */
export function enqueueConnectedPaymentRecovery(
  payload: ConnectedPaymentRecoveryJob,
) {
  return triggerTaskOnce(CONNECTED_PAYMENT_RECOVERY_JOB, payload, {
    idempotencyKey: `connected-bank-payment-recovery:${payload.tenantId}:${payload.attemptId}`,
    idempotencyKeyTTL: "1h",
    delay: new Date(Date.now() + 120_000),
  })
}
