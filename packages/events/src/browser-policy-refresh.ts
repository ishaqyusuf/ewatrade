/** Expiry revokes permission locally. Only a visible visit or activity can renew it. */
export function watchBrowserPolicy(
  refresh: () => void,
  invalidate: () => void,
  page: EventTarget & { readonly hidden: boolean } = document,
  host: EventTarget & {
    setTimeout(callback: () => void, ms: number): number
    clearTimeout(id?: number): void
  } = window,
) {
  let expiresAt = 0
  let expiry: number | undefined
  let pending: number | undefined
  function pause() {
    host.clearTimeout(expiry)
    host.clearTimeout(pending)
    pending = undefined
    expiresAt = 0
    invalidate()
  }
  function request() {
    pause()
    if (page.hidden) return
    // Merge focus, visibility and navigation from the same browser turn.
    pending = host.setTimeout(() => {
      pending = undefined
      if (page.hidden) return
      expiresAt = Date.now() + 60_000
      expiry = host.setTimeout(pause, 60_000)
      refresh()
    }, 0)
  }
  function activity() {
    if (pending === undefined && Date.now() >= expiresAt) request()
  }
  page.addEventListener("visibilitychange", request)
  page.addEventListener("pointerdown", activity, true)
  page.addEventListener("keydown", activity, true)
  host.addEventListener("focus", request)
  request()
  return {
    request,
    destroy() {
      pause()
      page.removeEventListener("visibilitychange", request)
      page.removeEventListener("pointerdown", activity, true)
      page.removeEventListener("keydown", activity, true)
      host.removeEventListener("focus", request)
    },
  }
}
