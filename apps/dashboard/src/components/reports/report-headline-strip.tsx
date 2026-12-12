import { cn } from "@ewatrade/ui"
import type { ReactNode } from "react"

export type ReportHeadline = {
  label: string
  value: ReactNode
  detail?: ReactNode
  /** Greys out a zero so non-zero figures stand out. */
  muted?: boolean
  /** Money uses the smaller compact-summary value size on phones. */
  money?: boolean
}

// Sheets keep two columns even on a wide desktop. Retain the dashboard's
// mobile summary semantics while removing the individual card borders.
function stripLayout(count: number, compact = false) {
  return cn(
    "grid min-w-0 grid-cols-2 gap-4 border-y! border-solid! border-border! py-5 [&>*]:rounded-none! [&>*]:border-0! [&>*]:p-0!",
    !compact && count === 3 && "md:grid-cols-3",
    !compact && count >= 4 && "xl:grid-cols-4",
  )
}

export function ReportHeadlineStrip({
  compact,
  items,
  label,
}: {
  compact?: boolean
  items: ReportHeadline[]
  label: string
}) {
  return (
    <dl
      aria-label={label}
      data-summary-grid
      className={stripLayout(items.length, compact)}
    >
      {items.map((item) => (
        <div className="grid min-w-0 content-start gap-1" key={item.label}>
          <dt className="text-sm text-muted-foreground">{item.label}</dt>
          <dd
            data-summary-money={item.money || undefined}
            className={cn(
              "font-semibold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere] md:text-xl",
              item.money ? "text-lg" : "text-xl",
              item.muted && "text-muted-foreground",
            )}
          >
            {item.value}
          </dd>
          {item.detail ? (
            <dd data-summary-detail className="text-xs text-muted-foreground">
              {item.detail}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  )
}

export function ReportHeadlineStripSkeleton({ count }: { count: number }) {
  return (
    <div
      aria-hidden="true"
      data-summary-grid
      data-summary-skeleton
      className={stripLayout(count)}
    >
      {Array.from({ length: count }, (_, index) => (
        <div
          className="h-[4.75rem] md:h-16"
          key={`headline-skeleton-${index + 1}`}
        >
          <div className="h-full animate-pulse bg-muted" />
        </div>
      ))}
    </div>
  )
}
