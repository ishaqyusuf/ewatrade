import { createHmac } from "node:crypto"

// A hint only. Oversight re-reads the paid, live order with its own credentials.
// No local retry: hourly reconciliation owns recovery after any missed hint.
export async function notifyDomainPaid(orderId: string) {
  const secret = process.env.DOMAIN_OPERATIONS_READ_KEY?.trim()
  if (process.env.VERCEL_ENV !== "production" || !secret || secret.length < 32)
    return

  try {
    const timestamp = String(Date.now())
    const signature = createHmac("sha256", secret)
      .update(["domain-paid-v1", "ewatrade", timestamp, orderId].join("\n"))
      .digest("hex")
    const response = await fetch(
      "https://oversight.ishaqyusuf.com/api/domain-alerts",
      {
        method: "POST",
        headers: {
          "x-domain-project": "ewatrade",
          "x-domain-order": orderId,
          "x-domain-timestamp": timestamp,
          "x-domain-signature": signature,
        },
        redirect: "error",
        signal: AbortSignal.timeout(2500),
      },
    )
    if (response.status === 202) return
  } catch {
    // Advisory delivery never changes payment or registration status.
  }
  console.warn("Domain alert deferred to hourly recovery")
}
