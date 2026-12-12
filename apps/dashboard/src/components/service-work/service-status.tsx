import { cn } from "@ewatrade/ui"
import { type JobStep, type WorkJob, jobGate } from "./service-utils"

const COLORS = {
  queued: "bg-muted-foreground",
  in_progress: "bg-info-foreground",
  partially_ready: "bg-primary",
  blocked: "bg-warning-foreground",
  ready_for_handoff: "bg-highlight-foreground",
  completed: "bg-success-foreground",
  cancelled: "bg-danger-foreground",
  all: "bg-foreground/60",
  open: "bg-info-foreground",
} as const

export function ServiceStatusDot({ status }: { status: keyof typeof COLORS }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-[7px] shrink-0 rounded-full",
        COLORS[status],
      )}
    />
  )
}

/** Current truth comes from the server; choosing an item runs an existing command. */
type StatusChoice = {
  value: WorkJob["summary"]
  label: string
  enabled: boolean
  step: JobStep | "start" | "ready" | null
}

export function serviceStatusChoices(job: WorkJob): StatusChoice[] {
  const open = job.summary !== "completed" && job.summary !== "cancelled"
  const gated = Boolean(jobGate(job))
  return [
    { value: "queued", label: "Not started", enabled: false, step: null },
    {
      value: "in_progress",
      label: "In progress",
      enabled:
        open &&
        !gated &&
        job.lines.some((line) => ["QUEUED", "BLOCKED"].includes(line.status)),
      step: job.summary === "blocked" ? "resume" : "start",
    },
    ...(job.summary === "partially_ready"
      ? [
          {
            value: "partially_ready" as const,
            label: "Partly ready",
            enabled: false,
            step: null,
          },
        ]
      : []),
    {
      value: "blocked",
      label: "Stuck",
      enabled:
        open &&
        !gated &&
        job.lines.some((line) =>
          ["QUEUED", "IN_PROGRESS"].includes(line.status),
        ),
      step: "stuck",
    },
    {
      value: "ready_for_handoff",
      label: "Ready for customer",
      enabled:
        open &&
        !gated &&
        job.lines.some((line) =>
          ["QUEUED", "IN_PROGRESS"].includes(line.status),
        ),
      step: "ready",
    },
    // Work completion records fulfillment; payment remains an independent action.
    {
      value: "completed",
      label: "Completed",
      enabled: open && !gated,
      step: "complete",
    },
    ...(job.summary === "cancelled"
      ? [
          {
            value: "cancelled" as const,
            label: "Cancelled",
            enabled: false,
            step: null,
          },
        ]
      : []),
  ]
}
