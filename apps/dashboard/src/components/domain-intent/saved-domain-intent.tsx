"use client"

import { useTRPC } from "@/trpc/client"
import { Button } from "@ewatrade/ui"
import { useQuery } from "@tanstack/react-query"
import { intentListState } from "./model"

const TONE = {
  ok: "bg-success text-success-foreground",
  warn: "bg-warning text-warning-foreground",
  info: "bg-info text-info-foreground",
  bad: "bg-danger text-danger-foreground",
  muted: "bg-muted text-muted-foreground",
} as const

/**
 * The business's saved domain (from the marketing site or "Save it and check
 * later") until it is paid: "Waiting for check" or "Ready to pay", with Pay.
 */
export function SavedDomainIntent({
  onPay,
}: {
  onPay: (intentId: string) => void
}) {
  const trpc = useTRPC()
  const current = useQuery({
    ...trpc.domainIntent.current.queryOptions(undefined),
    retry: false,
  })
  const intent = current.data
  if (!intent || intent.status === "PAID" || intent.status === "CANCELLED")
    return null
  const state = intentListState(intent)
  return (
    <li className="flex min-h-[72px] items-center gap-3 px-4 py-3 sm:px-5">
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate font-medium">{intent.domain}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span
            className={`rounded-[var(--ui-radius-control)] px-2 py-0.5 text-xs font-medium ${TONE[state.tone]}`}
          >
            {state.label}
          </span>
          {intent.status === "UNCHECKED"
            ? "We’ll check it before you pay"
            : intent.payLaterAt
              ? "Saved for later"
              : "Not paid yet"}
        </span>
      </span>
      {state.canPay ? (
        <Button size="sm" onClick={() => onPay(intent.id)}>
          Pay
        </Button>
      ) : null}
    </li>
  )
}
