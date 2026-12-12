import type { ReactNode } from "react"

export function MetricCard({
  label,
  value,
  money,
  hint,
}: { label: string; value: ReactNode; money?: boolean; hint?: ReactNode }) {
  return (
    <dl className="flex min-w-0 flex-col gap-1 border-t border-border py-5">
      <dt className="text-sm font-normal text-muted-foreground">{label}</dt>
      <dd
        data-summary-money={money || undefined}
        className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere] tabular-nums"
      >
        {value}
      </dd>
      {hint ? <dd className="text-sm text-muted-foreground">{hint}</dd> : null}
    </dl>
  )
}
