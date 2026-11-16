import { task } from "@trigger.dev/sdk/v3"
import {
  CONNECTED_PAYOUT_DISPATCH_JOB,
  CONNECTED_PAYOUT_OBSERVATION_JOB,
  type ConnectedPayoutJob,
} from "../connected-bank-payouts"
import {
  assistantWorkerHeaders,
  connectedPayoutWorkerEndpoint,
} from "../handlers/assistant-worker-endpoint"

async function callPayoutApi(
  payload: ConnectedPayoutJob,
  operation: "dispatch" | "observe",
) {
  if (
    typeof payload?.tenantId !== "string" ||
    !payload.tenantId.trim() ||
    payload.tenantId.length > 128 ||
    typeof payload.payoutId !== "string" ||
    !payload.payoutId.trim() ||
    payload.payoutId.length > 128 ||
    Object.keys(payload).length !== 2
  )
    return { accepted: false }

  const endpoint = connectedPayoutWorkerEndpoint(operation)
  const response = await fetch(endpoint.url, {
    method: "POST",
    headers: assistantWorkerHeaders(endpoint),
    body: JSON.stringify({
      tenantId: payload.tenantId,
      payoutId: payload.payoutId,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(45_000),
  })
  if (response.body) await response.body.cancel()
  if (response.status >= 500)
    throw new Error("Bank payout execution service unavailable.")
  return { accepted: response.ok }
}

export const connectedPayoutDispatch = task({
  id: CONNECTED_PAYOUT_DISPATCH_JOB,
  maxDuration: 60,
  queue: { name: "connected-bank-payout", concurrencyLimit: 2 },
  retry: { maxAttempts: 2 },
  run: (payload: ConnectedPayoutJob) => callPayoutApi(payload, "dispatch"),
})

export const connectedPayoutObservation = task({
  id: CONNECTED_PAYOUT_OBSERVATION_JOB,
  maxDuration: 60,
  queue: { name: "connected-bank-payout", concurrencyLimit: 2 },
  retry: { maxAttempts: 1 },
  run: (payload: ConnectedPayoutJob) => callPayoutApi(payload, "observe"),
})
