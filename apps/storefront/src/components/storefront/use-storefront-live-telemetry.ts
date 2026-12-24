"use client"

import { isStorefrontPublicRoute } from "@ewatrade/events/policy"
import { useStorefrontEvents } from "@ewatrade/events/storefront-client"
import type { StorefrontCommerceObservation } from "@ewatrade/storefront-runtime/commerce/provider"
import { useCallback, useEffect, useRef } from "react"

const HEARTBEAT_INTERVAL_MS = 60_000

const IDLE_MS = 5 * HEARTBEAT_INTERVAL_MS
type Visit = {
  visitorId: string
  cartGenerationId: string
  revision: number
  heartbeat: number
  active: number
}
function newVisit(now: number): Visit {
  return {
    visitorId: crypto.randomUUID(),
    cartGenerationId: crypto.randomUUID(),
    revision: 0,
    heartbeat: 0,
    active: now,
  }
}

function postLive(payload: Record<string, unknown>) {
  try {
    void fetch("/api/analytics/live", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Telemetry must never interrupt shopping.
  }
}

export function useStorefrontLiveTelemetry(
  scope: string,
  pathname: string,
  allowed: ReadonlySet<string>,
) {
  const events = useStorefrontEvents()

  const lastActivity = useRef(0)
  const stage = useRef<"browsing" | "in_cart" | "checking_out">("browsing")
  const pending = useRef<Record<string, unknown> | null>(null)
  const send = useCallback(
    (payload: Record<string, unknown>) => {
      if (
        process.env.NEXT_PUBLIC_LOGLY_STOREFRONT_LIVE_ENABLED !== "true" ||
        !events.canCollect() ||
        !isStorefrontPublicRoute(window.location.pathname)
      )
        return
      const key = `ewatrade.sf.live:${scope}:state`
      // Share only opaque counters across tabs. Skip telemetry when locking or storage is unavailable.
      try {
        void navigator.locks
          .request(key, () => {
            if (
              !events.canCollect() ||
              !isStorefrontPublicRoute(window.location.pathname)
            )
              return
            const now = Date.now()
            const heartbeat = payload.kind === "heartbeat"
            if (
              heartbeat &&
              (document.visibilityState !== "visible" ||
                now - lastActivity.current >= IDLE_MS)
            )
              return
            const raw = localStorage.getItem(key)
            let visit: Visit = raw ? JSON.parse(raw) : newVisit(now)
            if (
              !(
                visit?.active > now - IDLE_MS &&
                visit.active <= now &&
                Number.isSafeInteger(visit.revision) &&
                visit.revision >= 0 &&
                visit.revision < 1000000
              )
            )
              visit = newVisit(now)
            if (heartbeat && now - visit.heartbeat < HEARTBEAT_INTERVAL_MS)
              return
            visit.active = Math.max(visit.active, lastActivity.current)
            const { visitorId, cartGenerationId } = visit
            if (heartbeat) visit.heartbeat = now
            if (payload.kind === "cart") {
              if (
                payload.source === "stage" &&
                payload.stage === "in_cart" &&
                visit.revision === 0
              )
                return
              visit.revision++
            }
            if (payload.kind === "close") {
              visit.cartGenerationId = crypto.randomUUID()
              visit.revision = 0
            }
            localStorage.setItem(key, JSON.stringify(visit))
            postLive({
              ...payload,
              visitorId,
              cartGenerationId:
                heartbeat && stage.current === "browsing"
                  ? undefined
                  : cartGenerationId,
              revision: payload.kind === "cart" ? visit.revision : undefined,
            })
          })
          .catch(() => undefined)
      } catch {
        /* Storage may be disabled by the browser. */
      }
    },
    [scope, events],
  )
  useEffect(() => {
    if (
      !isStorefrontPublicRoute(pathname) ||
      process.env.NEXT_PUBLIC_LOGLY_STOREFRONT_LIVE_ENABLED !== "true"
    )
      return
    const beat = () => send({ kind: "heartbeat", stage: stage.current })
    const active = () => {
      if (document.visibilityState !== "visible") return
      const idle = Date.now() - lastActivity.current >= IDLE_MS
      lastActivity.current = Date.now()
      if (idle) beat()
    }
    lastActivity.current = Date.now()
    const unsubscribe = events.whenReady(() => {
      if (pending.current) send(pending.current)
      pending.current = null
      beat()
    })
    const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS)
    const inputs = ["pointerdown", "keydown", "scroll", "visibilitychange"]
    for (const name of inputs)
      document.addEventListener(name, active, { passive: true })
    return () => {
      unsubscribe()
      clearInterval(timer)
      for (const name of inputs) document.removeEventListener(name, active)
    }
  }, [events, pathname, send])
  return useCallback(
    (o: StorefrontCommerceObservation) => {
      if (!isStorefrontPublicRoute(window.location.pathname)) return
      if (o.type !== "cart_restored" && o.type !== "checkout_left") {
        const count = o.type === "cart_cleared" ? 0 : o.itemCount
        events.track(`storefront_${o.type}`, {
          item_count: count,
          ...(o.type === "checkout_failed" ? { status: o.status } : {}),
          ...(o.type === "cart_quantity_changed"
            ? { action: o.direction }
            : {}),
          ...(o.type === "order_request_submitted" ? { success: true } : {}),
        })
      }
      if (
        process.env.NEXT_PUBLIC_LOGLY_STOREFRONT_LIVE_ENABLED !== "true" ||
        o.type === "checkout_failed" ||
        o.type === "cart_opened"
      )
        return
      if (
        o.type === "order_request_submitted" ||
        o.type === "cart_cleared" ||
        !o.lines.length ||
        o.lines.length > 20 ||
        o.lines.some((l) => !allowed.has(l.offeringId))
      ) {
        stage.current = "browsing"
        pending.current = null
        send({
          kind: "close",
          reason:
            o.type === "order_request_submitted"
              ? "submitted"
              : o.type === "cart_cleared"
                ? "cleared"
                : "emptied",
        })
        return
      }
      const source = (
        {
          cart_restored: "restored",
          cart_item_added: "add",
          cart_quantity_changed: "edit",
          cart_item_removed: "remove",
          checkout_started: "stage",
          checkout_left: "stage",
        } as const
      )[o.type]
      stage.current =
        o.type === "checkout_started" ||
        (stage.current === "checking_out" && o.type !== "checkout_left")
          ? "checking_out"
          : "in_cart"
      const snapshot = {
        kind: "cart",
        stage: stage.current,
        source,
        lines: o.lines
          .slice(0, 20)
          .map(({ offeringId, quantity }) => ({ offeringId, quantity })),
      }
      pending.current = events.canCollect() ? null : snapshot
      if (!pending.current) send(snapshot)
    },
    [events, send, allowed],
  )
}
