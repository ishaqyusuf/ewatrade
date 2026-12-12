"use client"

import { IntentLink } from "@/components/dashboard/intent-link"
import { cn } from "@/utils"
import { usePathname } from "next/navigation"
import { useEffect, useRef } from "react"

type Item = { path: string; label: string }

export function SecondaryMenu({
  items,
  label,
}: {
  items: Item[]
  label: string
}) {
  const pathname = usePathname()
  const listRef = useRef<HTMLUListElement>(null)
  // Phones scroll the tabs sideways; bring the open tab into view so a late
  // tab (Finance › Refunds, Reports) isn't hidden off the right edge.
  useEffect(() => {
    const list = listRef.current
    const active = list?.querySelector<HTMLElement>(`a[href="${pathname}"]`)
    if (!list || !active || list.scrollWidth <= list.clientWidth) return
    const item = active.parentElement ?? active
    const left = item.offsetLeft // the list is the offset parent
    if (
      left < list.scrollLeft ||
      left + item.offsetWidth > list.scrollLeft + list.clientWidth
    )
      list.scrollLeft = Math.max(
        0,
        left - (list.clientWidth - item.offsetWidth) / 2,
      )
  }, [pathname])

  return (
    <nav aria-label={label} className="min-w-0 border-b border-border">
      <ul
        ref={listRef}
        className="relative flex gap-6 overflow-x-auto scrollbar-hide"
      >
        {items.map((item) => {
          const active = pathname === item.path
          return (
            <li key={item.path} className="shrink-0">
              <IntentLink
                href={item.path}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative inline-flex min-h-11 items-center text-sm text-muted-foreground transition-colors hover:text-foreground",
                  active &&
                    "font-semibold text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary",
                )}
              >
                {item.label}
              </IntentLink>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
