"use client"
import { Badge, Button, cn, toast } from "@ewatrade/ui"
import {
  Alert02Icon,
  BankIcon,
  Copy01Icon,
  InformationCircleIcon,
  LinkSquare02Icon,
  Tick02Icon,
  Wallet01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { type ReactNode, useEffect, useRef, useState } from "react"
import {
  type BankConnection,
  type BankProvider,
  PROVIDERS,
  type StatusTone,
  balanceView,
} from "./connected-banking-model"

/** Drawn provider mark: a lettered tile, never provider artwork. */
export function ProviderTile({
  provider,
  size = "md",
}: {
  provider: BankProvider
  size?: "md" | "lg"
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid shrink-0 place-items-center font-extrabold tracking-tight text-white dark:text-neutral-950",
        provider === "KUDA"
          ? "bg-violet-700 dark:bg-violet-300"
          : "bg-blue-700 dark:bg-blue-300",
        size === "lg"
          ? "size-11 rounded-xl text-[22px]"
          : "size-8 rounded-lg text-[17px]",
      )}
    >
      {provider === "KUDA" ? "k" : "m"}
    </span>
  )
}

export function KindBadge({ provider }: { provider: BankProvider }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        provider === "KUDA"
          ? "bg-violet-500/10 text-violet-700 dark:text-violet-300"
          : "bg-blue-500/10 text-blue-700 dark:text-blue-300",
      )}
    >
      <HugeiconsIcon
        icon={provider === "KUDA" ? BankIcon : Wallet01Icon}
        data-icon="inline-start"
        aria-hidden="true"
      />
      {PROVIDERS[provider].kind}
    </Badge>
  )
}

export function PreviewBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-4 border-primary/45 px-1.5 text-[10.5px] font-bold tracking-wide text-primary uppercase",
        className,
      )}
    >
      Preview
    </Badge>
  )
}

const toneClass: Record<StatusTone, string> = {
  ok: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  bad: "bg-destructive/10 text-destructive",
  muted: "bg-muted text-muted-foreground",
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string
  tone: StatusTone
}) {
  return (
    <Badge variant="secondary" className={toneClass[tone]}>
      {tone === "ok" ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
        />
      ) : null}
      {label}
    </Badge>
  )
}

/** Inline notice in the design's note style (info, warning or problem). */
export function Notice({
  tone = "info",
  icon,
  children,
  role,
}: {
  tone?: "info" | "warn" | "bad"
  icon?: typeof InformationCircleIcon
  children: ReactNode
  role?: "alert" | "status"
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex gap-2.5 rounded-xl border px-3 py-2.5 text-sm",
        tone === "info" && "border-border bg-muted/50",
        tone === "warn" &&
          "border-amber-500/30 bg-amber-500/5 text-amber-950 dark:text-amber-100",
        tone === "bad" && "border-destructive/30 bg-destructive/5",
      )}
    >
      <HugeiconsIcon
        icon={icon ?? (tone === "info" ? InformationCircleIcon : Alert02Icon)}
        className={cn(
          "mt-0.5 size-4 shrink-0",
          tone === "bad" && "text-destructive",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
          tone === "info" && "text-muted-foreground",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  )
}

/** A link that leaves EwaTrade, marked as such. */
export function ExternalLink({
  href,
  icon,
  children,
  className,
}: {
  href: string
  icon?: typeof InformationCircleIcon
  children: ReactNode
  className?: string
}) {
  return (
    <a
      href={href}
      target={href.startsWith("mailto:") ? undefined : "_blank"}
      rel="noopener noreferrer"
      className={cn(
        "inline-flex w-fit items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
    >
      {icon ? (
        <HugeiconsIcon icon={icon} className="size-4" aria-hidden="true" />
      ) : null}
      {children}
      {href.startsWith("mailto:") ? null : (
        <HugeiconsIcon
          icon={LinkSquare02Icon}
          className="size-3.5 opacity-70"
          aria-hidden="true"
        />
      )}
      {href.startsWith("mailto:") ? null : (
        <span className="sr-only">(opens in a new tab)</span>
      )}
    </a>
  )
}

/** Copies text, then says "Copied" for a moment. */
export function CopyButton({
  text,
  label,
  className,
}: {
  text: string
  label: string
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className={className}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true)
            if (timer.current) clearTimeout(timer.current)
            timer.current = setTimeout(() => setCopied(false), 1800)
          },
          () => toast.error("Copy didn't work. Select the text instead."),
        )
      }
    >
      <HugeiconsIcon
        icon={copied ? Tick02Icon : Copy01Icon}
        data-icon="inline-start"
        aria-hidden="true"
      />
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </Button>
  )
}

/** Label/value rows for account details and the success summary. */
export function DetailRows({
  rows,
}: {
  rows: Array<[label: string, value: ReactNode]>
}) {
  return (
    <dl className="grid divide-y divide-border rounded-xl border border-border text-sm">
      {rows.map(([label, value]) => (
        <div
          key={label}
          className="flex items-center justify-between gap-4 px-3 py-2"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right font-medium break-words">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** The provider balance block; never a recorded ledger total. */
export function BalanceBlock({
  connection,
  size = "md",
  refreshing = false,
}: {
  connection: BankConnection
  size?: "md" | "lg"
  refreshing?: boolean
}) {
  const balance = balanceView(connection)
  const p = PROVIDERS[connection.provider]
  return (
    <span className="grid min-w-0 gap-0.5">
      <small className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
        {balance.label}
      </small>
      <b
        className={cn(
          "font-semibold tabular-nums",
          size === "lg" ? "text-3xl" : "text-base",
          (balance.amount === null || balance.tone === "muted") &&
            "text-muted-foreground",
        )}
      >
        {refreshing
          ? "Refreshing…"
          : (balance.amount ??
            (connection.status === "CONNECTED" ? "Unavailable" : "—"))}
      </b>
      <em
        className={cn(
          "flex items-center gap-1 text-xs not-italic text-muted-foreground",
          balance.tone === "warn" && "text-amber-700 dark:text-amber-300",
        )}
      >
        {refreshing ? `Asking ${p.short}` : balance.note}
      </em>
    </span>
  )
}
