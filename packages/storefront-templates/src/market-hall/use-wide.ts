"use client"

import { useEffect, useRef, useState } from "react"

/** Vertical collection tabs only when the storefront container is wide enough for the aside. */
export function useWide<T extends HTMLElement>(minWidth: number) {
  const ref = useRef<T>(null)
  const [wide, setWide] = useState(false)
  useEffect(() => {
    const element = ref.current
    const target = element?.closest<HTMLElement>(".cv-site") ?? element
    if (!target) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWide(entry.contentRect.width >= minWidth)
    })
    observer.observe(target)
    return () => observer.disconnect()
  }, [minWidth])
  return [ref, wide] as const
}
