"use client"
import { useCatalogItemParams } from "@/hooks/use-catalog-item-params"
import { useSetupAssistantParams } from "@/hooks/use-setup-assistant-params"
import { useTRPC } from "@/trpc/client"
import { readPollInterval } from "@/trpc/query-read-errors"
import { cn } from "@ewatrade/ui"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import type { ReactNode } from "react"
import { assistantAllowanceNotice } from "./assistant-allowance"
import type { GeneralPendingReview } from "./general-chat"

type SetupArea = {
  area: string
  label: string
  status: "DONE" | "SKIPPED" | "STARTED" | "OPEN"
}

function QuietLink({
  onClick,
  warn = false,
  children,
}: {
  onClick: () => void
  warn?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 max-w-full items-center rounded-lg px-2 text-[13px] [overflow-wrap:anywhere] hover:bg-muted",
        warn
          ? "font-medium text-amber-700 dark:text-amber-400"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  )
}

/**
 * What is waiting, as quiet links under the composer: drafts to review,
 * product chat, setup and the monthly allowance.
 */
export function AssistantLinks({
  pending,
  onReview,
  className,
}: {
  pending: GeneralPendingReview[]
  onReview: (pending: GeneralPendingReview) => void
  className?: string
}) {
  const trpc = useTRPC()
  const products = useQuery(
    trpc.productAssistant.capabilities.queryOptions(undefined, {
      staleTime: 0,
      refetchInterval: (query) => readPollInterval(query.state.error, 30_000),
    }),
  )
  const setup = useQuery(trpc.setupAssistant.summary.queryOptions())
  const allowance = useQuery(
    trpc.assistant.allowance.queryOptions(undefined, {
      retry: false,
      refetchInterval: (query) => readPollInterval(query.state.error, 30_000),
    }),
  )
  const { setParams } = useCatalogItemParams()
  const { setSetupOpen } = useSetupAssistantParams()
  const openProduct = (conversation: string | null) =>
    void setParams({
      catalogItem: "create",
      catalogCreateKind: "product",
      catalogCreateMode: "chat",
      catalogConversation: conversation,
    })
  const productData = products.data?.enabled ? products.data : null
  const draft = productData?.drafts[0]
  const setupData = setup.data?.enabled ? setup.data : null
  const areas: SetupArea[] =
    setupData && "areas" in setupData ? (setupData.areas as SetupArea[]) : []
  const done = areas.filter(
    (area) => area.status === "DONE" || area.status === "SKIPPED",
  ).length
  const general = allowance.data
  const notice = general ? assistantAllowanceNotice(general) : null
  const first = pending[0]

  return (
    <div className={cn("flex flex-col items-center gap-1", className)}>
      <div className="flex max-w-full flex-wrap items-center justify-center gap-x-1">
        <Link
          href="/account/whatsapp"
          className="inline-flex min-h-9 max-w-full items-center rounded-lg px-2 text-[13px] [overflow-wrap:anywhere] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          WhatsApp assistant
        </Link>
        {first ? (
          <QuietLink warn onClick={() => onReview(first)}>
            {pending.length} draft{pending.length > 1 ? "s" : ""} need
            {pending.length > 1 ? "" : "s"} review →
          </QuietLink>
        ) : null}
        {productData ? (
          <QuietLink onClick={() => openProduct(null)}>
            Add item with AI
          </QuietLink>
        ) : null}
        {draft ? (
          <QuietLink onClick={() => openProduct(draft.id)}>
            Continue “{draft.title ?? "item"}” draft
          </QuietLink>
        ) : null}
        {setupData && areas.length ? (
          <QuietLink onClick={() => void setSetupOpen(true)}>
            {done === areas.length
              ? "Add more with AI"
              : `Finish setup · ${done} of ${areas.length} done`}
          </QuietLink>
        ) : null}
      </div>
      {notice ? (
        <p
          className={cn(
            "text-sm",
            notice.tone === "warn"
              ? "text-amber-700 dark:text-amber-400"
              : "text-muted-foreground",
          )}
        >
          {notice.text}
        </p>
      ) : null}
    </div>
  )
}
