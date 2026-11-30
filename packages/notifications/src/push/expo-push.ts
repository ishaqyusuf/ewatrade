/**
 * Minimal Expo push client. Sends one batch to the Expo push service and
 * reports which tokens the service says are no longer registered so the
 * caller can disable them. Receipts are not polled (no extra scheduled work).
 */
export type ExpoPushMessage = {
  to: string
  title: string
  body: string
  data?: Record<string, unknown>
  sound?: "default" | null
  channelId?: string
  priority?: "default" | "normal" | "high"
}

export type ExpoPushResult = {
  sent: number
  failed: number
  unregisteredTokens: string[]
  /** One outcome per input message, in input order. */
  outcomes: ExpoPushOutcome[]
}
export type ExpoPushOutcome = "sent" | "failed" | "unregistered"

type Ticket =
  | { status: "ok"; id: string }
  | {
      status: "error"
      message?: string
      details?: { error?: string }
    }

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
const BATCH = 100

export function isExpoPushToken(token: string) {
  return /^Expo(nent)?PushToken\[[^\]]{8,}\]$/.test(token)
}

export async function sendExpoPushMessages(
  messages: ExpoPushMessage[],
  options: {
    fetch?: typeof fetch
    accessToken?: string | null
    timeoutMs?: number
  } = {},
): Promise<ExpoPushResult> {
  const send = options.fetch ?? fetch
  const outcomes: ExpoPushOutcome[] = messages.map(() => "failed")
  const valid = messages
    .map((message, index) => ({ message, index }))
    .filter(({ message }) => isExpoPushToken(message.to))
  const result: ExpoPushResult = {
    sent: 0,
    failed: messages.length - valid.length,
    unregisteredTokens: [],
    outcomes,
  }
  for (let start = 0; start < valid.length; start += BATCH) {
    const entries = valid.slice(start, start + BATCH)
    const batch = entries.map((entry) => entry.message)
    let tickets: Ticket[] = []
    try {
      const response = await send(EXPO_PUSH_URL, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          ...(options.accessToken
            ? { authorization: `Bearer ${options.accessToken}` }
            : {}),
        },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
      })
      if (!response.ok) {
        result.failed += batch.length
        continue
      }
      const json = (await response.json()) as { data?: Ticket[] }
      tickets = Array.isArray(json.data) ? json.data : []
    } catch {
      result.failed += batch.length
      continue
    }
    entries.forEach(({ message, index: inputIndex }, index) => {
      const ticket = tickets[index]
      if (ticket?.status === "ok") {
        result.sent++
        outcomes[inputIndex] = "sent"
        return
      }
      result.failed++
      if (
        ticket?.status === "error" &&
        ticket.details?.error === "DeviceNotRegistered"
      ) {
        result.unregisteredTokens.push(message.to)
        outcomes[inputIndex] = "unregistered"
      }
    })
  }
  return result
}
