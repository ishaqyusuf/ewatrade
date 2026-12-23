import { domainPaystackKey, sharedDomainPaystack } from "@ewatrade/domains"
import { domainJobsApproved } from "../domain-launch"

type Environment = Record<string, string | undefined>

// Shared billing credentials belong to the API. Workers must never fall back
// to them, even if a future environment sync supplies both credentials.
export function refundWorkerKey(env: Environment = process.env) {
  if (!sharedDomainPaystack(env)) return domainPaystackKey(env)
  if (env.PAYSTACK_SUBSCRIPTION_SECRET_KEY?.trim()) return null
  const key = domainPaystackKey(env)
  return key?.startsWith("rk_") ? key : null
}

// Manual credential check only. No request arguments come from task payloads.
// Discard the body immediately so refund information never enters task output.
export async function checkRefundAccess(
  env: Environment = process.env,
  request: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const salesApproved = domainJobsApproved(env)
  const key = refundWorkerKey(env)
  if (
    !sharedDomainPaystack(env) ||
    env.APP_ENV !== "production" ||
    env.NODE_ENV !== "production" ||
    !["production", "prod"].includes(env.DEV_PROFILE ?? "") ||
    !key?.startsWith("rk_live_")
  )
    return { salesApproved, result: "configuration-rejected" }
  try {
    const response = await request("https://api.paystack.co/refund?perPage=1", {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    })
    await response.body?.cancel()
    return {
      salesApproved,
      result:
        response.status === 200 &&
        response.headers.get("content-type")?.includes("application/json")
          ? "read-accepted"
          : "read-unconfirmed",
      status: response.status,
    }
  } catch {
    return { salesApproved, result: "unreachable" }
  }
}
