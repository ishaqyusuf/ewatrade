/**
 * Pure rules for business alert pushes: what a tapped notification should do,
 * what the app icon badge shows, and how this phone stops alerts on sign-out.
 * No Expo imports so the rules stay unit-testable.
 */

export type AlertPushOpen = {
  /** In-app path to open, or null when the push carries none. */
  url: string | null
  /** Receipt to mark read once the right business is active. */
  receiptId: string | null
  /** Business to switch to first; null when it is already active. */
  switchTo: string | null
}

function text(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : null
}

/**
 * Decide how to open a tapped alert. A push for another business switches to
 * that business before opening its link, so the request never opens in the
 * wrong workspace.
 */
export function planAlertPushOpen(
  data: unknown,
  activeBusinessId: string | null | undefined,
): AlertPushOpen | null {
  if (!data || typeof data !== "object") return null
  const record = data as Record<string, unknown>
  const rawUrl = text(record.url)
  const url = rawUrl?.startsWith("/") ? rawUrl : null
  const receiptId = text(record.receiptId)
  const tenantId = text(record.tenantId)
  if (!url && !receiptId) return null
  return {
    url,
    receiptId,
    switchTo: tenantId && tenantId !== activeBusinessId ? tenantId : null,
  }
}

/**
 * Badge to show for the active business's unread count. Null means leave the
 * badge alone (count not loaded yet, e.g. offline at startup).
 */
export function alertBadgeCount(
  enabled: boolean,
  unreadCount: number | null | undefined,
): number | null {
  if (!enabled) return 0
  if (typeof unreadCount !== "number" || !Number.isFinite(unreadCount))
    return null
  return Math.max(0, Math.floor(unreadCount))
}

type PushAlertSession = {
  /** Stops pushes to this phone for the signed-in member. */
  unregister?: () => Promise<unknown>
  clearBadge: () => Promise<unknown>
}

let current: PushAlertSession | null = null

/** The push hook binds this phone's cleanup; returns an unbind function. */
export function bindPushAlertSession(session: PushAlertSession) {
  current = session
  return () => {
    if (current === session) current = null
  }
}

export const PUSH_SIGN_OUT_TIMEOUT_MS = 1500

/**
 * Run before the session is cleared: unregister this phone (best effort,
 * bounded so sign-out never hangs) and clear the badge. Pass
 * `unregister: false` when the token is already rejected.
 */
export async function endPushAlertSession({
  unregister = true,
  timeoutMs = PUSH_SIGN_OUT_TIMEOUT_MS,
}: { unregister?: boolean; timeoutMs?: number } = {}) {
  const session = current
  current = null
  if (!session) return
  void session.clearBadge().catch(() => null)
  if (!unregister || !session.unregister) return
  await Promise.race([
    session.unregister().catch(() => null),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ])
}
