/** The Assistant's monthly allowance as the chat page reads it. */
type Allowance = {
  remainingTokens: number
  tokenLimit?: number
  resetsAt: string
}

/** Below this share of the monthly limit the page starts saying so. */
const LOW_SHARE = 0.1

/**
 * A plain line for the Assistant page, only when the allowance needs the
 * owner's attention: almost used or used up. Token counts stay internal.
 */
export function assistantAllowanceNotice(
  allowance: Allowance,
): { text: string; tone: "warn" | "muted" } | null {
  const resets = new Date(allowance.resetsAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })
  if (allowance.remainingTokens <= 0)
    return {
      text: `You’ve used this month’s Assistant allowance. It resets on ${resets}.`,
      tone: "warn",
    }
  if (
    allowance.tokenLimit &&
    allowance.remainingTokens < allowance.tokenLimit * LOW_SHARE
  )
    return {
      text: `This month’s Assistant allowance is almost used. It resets on ${resets}.`,
      tone: "muted",
    }
  return null
}
