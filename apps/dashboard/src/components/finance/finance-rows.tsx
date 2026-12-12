"use client"
import { cn } from "@/utils"
import type { ReactNode } from "react"

/**
 * Finance lists on phones and the Overview panels: one tappable row per
 * record, name and a short line on the left, the amount (and a status) on the
 * right. Whole row opens the record.
 */
export function FinanceRowList({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "min-w-0 divide-y divide-border border-y border-border",
        className,
      )}
    >
      {children}
    </ul>
  )
}

export function FinanceRow({
  title,
  subtitle,
  amount,
  aside,
  onOpen,
  inset = false,
}: {
  title: ReactNode
  subtitle?: ReactNode
  amount?: ReactNode
  /** A status pill under (phones) or beside (wider) the amount. */
  aside?: ReactNode
  onOpen?: () => void
  /** Indent a row that belongs to the row above it. */
  inset?: boolean
}) {
  const body = (
    <>
      <span className={cn("grid min-w-0 gap-0.5 text-left", inset && "pl-3")}>
        <span className={cn("truncate", inset ? "font-normal" : "font-medium")}>
          {title}
        </span>
        {subtitle ? (
          <span className="truncate text-sm text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
      {amount || aside ? (
        <span className="flex max-w-[55%] min-w-0 shrink-0 flex-col items-end gap-1 text-right sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-x-3">
          {amount ? (
            <span className="min-w-0 font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
              {amount}
            </span>
          ) : null}
          {aside}
        </span>
      ) : null}
    </>
  )
  const row = "flex min-h-14 w-full items-center justify-between gap-3 py-3.5"
  return (
    <li className="min-w-0">
      {onOpen ? (
        <button
          type="button"
          className={cn(
            row,
            "transition-colors hover:bg-[var(--hover)] focus-visible:bg-[var(--hover)]",
          )}
          onClick={onOpen}
        >
          {body}
        </button>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  )
}
