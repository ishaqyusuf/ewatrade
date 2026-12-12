"use client"

import { useSyncExternalStore } from "react"

const phone = "(width < 40rem)"
function subscribe(listener: () => void) {
  const query = window.matchMedia(phone)
  query.addEventListener("change", listener)
  return () => query.removeEventListener("change", listener)
}

// Keep page actions in the sticky header, clear of every row and its menu.
export function usePhoneActionHost() {
  const compact = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(phone).matches,
    () => false,
  )
  return compact ? document.getElementById("phone-page-actions") : null
}
