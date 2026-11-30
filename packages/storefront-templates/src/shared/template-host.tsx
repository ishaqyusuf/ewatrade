"use client"

import { useStorefrontEvents } from "@ewatrade/events/storefront-client"
import {
  StorefrontRuntimeProvider,
  useStorefrontAction,
} from "@ewatrade/storefront-runtime/react"
import type { StorefrontClientSnapshot } from "@ewatrade/storefront-runtime/server"
import type { ReactNode } from "react"
import { useEffect, useRef, useState } from "react"
import {
  type StorefrontAction,
  storefrontActionResultSchema,
} from "../../../storefront-contracts/src/actions"

/** Host route retains scope and authority; the templates request typed navigation only. */
export function TemplateHost({
  snapshot,
  children,
}: { snapshot: StorefrontClientSnapshot; children: ReactNode }) {
  return (
    <StorefrontRuntimeProvider
      snapshot={snapshot}
      onAction={async (action) => {
        const response = await fetch("/api/storefront/action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action),
          cache: "no-store",
        })
        if (!response.ok)
          return {
            status: "unavailable",
            message: "This action is unavailable. Please try again.",
          }
        return storefrontActionResultSchema.parse(await response.json())
      }}
    >
      {children}
    </StorefrontRuntimeProvider>
  )
}

export function useNavigation() {
  const events = useStorefrontEvents()
  const action = useStorefrontAction()
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const run = async (input: StorefrontAction) => {
    if (busy) return
    setBusy(true)
    try {
      const result = await action.run(input)
      if (!alive.current) return
      if (result.status === "navigate") {
        if (input.type === "whatsappEnquiry")
          events.track("storefront_whatsapp_clicked")
        if (input.type === "openServiceRequest")
          events.track("storefront_request_started")
        const url = new URL(result.href, window.location.origin)
        if (url.protocol !== "https:" && url.protocol !== "http:")
          throw new Error("Unsupported destination")
        window.location.assign(url.href)
      } else setNotice(result.message)
    } catch {
      if (alive.current)
        setNotice("This action couldn't be opened. Please try again.")
    } finally {
      if (alive.current) setBusy(false)
    }
  }
  return { ...action, run, notice, busy }
}
