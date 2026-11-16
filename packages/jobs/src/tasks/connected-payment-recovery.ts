import { task } from "@trigger.dev/sdk/v3"
import {
  CONNECTED_PAYMENT_RECOVERY_JOB,
  type ConnectedPaymentRecoveryJob,
} from "../connected-order-payments"
import {
  assistantWorkerHeaders,
  connectedPaymentRecoveryWorkerEndpoint,
} from "../handlers/assistant-worker-endpoint"

export const connectedPaymentRecovery = task({
  id: CONNECTED_PAYMENT_RECOVERY_JOB,
  maxDuration: 60,
  queue: { name: "connected-bank-payment", concurrencyLimit: 2 },
  retry: { maxAttempts: 1 },
  async run(payload: ConnectedPaymentRecoveryJob) {
    if (
      typeof payload?.tenantId !== "string" ||
      !payload.tenantId.trim() ||
      payload.tenantId.length > 128 ||
      typeof payload.attemptId !== "string" ||
      !payload.attemptId.trim() ||
      payload.attemptId.length > 128 ||
      Object.keys(payload).length !== 2
    )
      return { accepted: false }

    const endpoint = connectedPaymentRecoveryWorkerEndpoint()
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: assistantWorkerHeaders(endpoint),
      body: JSON.stringify({
        tenantId: payload.tenantId,
        attemptId: payload.attemptId,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(45_000),
    })
    if (response.body) await response.body.cancel()
    if (response.status >= 500)
      throw new Error("Bank payment recovery service unavailable.")
    return { accepted: response.ok }
  },
})
