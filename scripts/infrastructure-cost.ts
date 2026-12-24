import { execFileSync } from "node:child_process"
import { z } from "zod"
import { providerUsage } from "./provider-usage"

const scope = "ishaqyusufs-projects"
const cost = z.object({ effectiveCost: z.number(), billedCost: z.number() })
const usage = z.object({
  context: z.literal(scope),
  pricingUnit: z.literal("USD"),
  period: z.object({ from: z.string(), to: z.string() }),
  groupBy: z.object({
    dimension: z.literal("project"),
    data: z.array(
      z.object({
        name: z.string(),
        totals: cost,
        services: z.array(cost.extend({ name: z.string() })),
      }),
    ),
  }),
})

export function report(input: unknown, revenueUSD?: number, otherUSD?: number) {
  const data = usage.parse(input)
  const rows = data.groupBy.data.filter((p) => p.name.startsWith("ewatrade-"))
  if (!rows.length || new Set(rows.map((p) => p.name)).size !== rows.length)
    throw Error("Missing or duplicate EwaTrade projects")
  const total = rows.reduce((a, p) => a + p.totals.effectiveCost, 0)
  const billed = rows.reduce((a, p) => a + p.totals.billedCost, 0)
  if (revenueUSD !== undefined) z.number().positive().parse(revenueUSD)
  if (otherUSD !== undefined) z.number().nonnegative().parse(otherUSD)
  const ratio =
    revenueUSD === undefined || otherUSD === undefined
      ? null
      : (total + otherUSD) / revenueUSD
  return {
    period: data.period,
    projectEffectiveUSD: total,
    projectBilledUSD: billed,
    otherUSD: otherUSD ?? null,
    revenueUSD: revenueUSD ?? null,
    infraShare: ratio,
    status:
      ratio === null ? "incomplete" : ratio >= 0.15 ? "review" : "below target",
    projects: rows.map((p) => ({
      name: p.name,
      ...p.totals,
      drivers: p.services
        .sort((a, b) => b.effectiveCost - a.effectiveCost)
        .slice(0, 4),
    })),
  }
}

export function period(now: Date) {
  const day = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Los_Angeles",
  }).format(now)
  const prior = (days: number) =>
    new Date(Date.parse(day) - days * 86400000).toISOString().slice(0, 10)
  return { from: prior(30), to: prior(1) }
}

function vercel(...args: string[]) {
  return JSON.parse(
    execFileSync("vercel", [...args, "--scope", scope, "--format", "json"], {
      encoding: "utf8",
      timeout: 45000,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    }),
  )
}
const metrics = [
  ["requests", "request.count", "sum"],
  ["egressBytes", "request.fdt_out_bytes", "sum"],
  ["invocations", "function_invocation.count", "sum"],
  ["activeCpuMs", "function_invocation.function_cpu_time_ms", "sum"],
  ["durationP95Ms", "function_invocation.function_duration_ms", "p95"],
  ["serverErrors", "request.count", "sum", " and http_status ge 500"],
] as const

function production(now: Date) {
  const end = Math.floor(now.getTime() / 3600000) * 3600000
  const since = new Date(end - 86400000).toISOString()
  const until = new Date(end - 1).toISOString()
  const projects: Record<string, Record<string, number | null>> = {}
  const missing: string[] = []
  for (const [label, id, agg, extra] of metrics) {
    try {
      const r = vercel(
        "metrics",
        `vercel.${id}`,
        "--all",
        "--filter",
        `startswith(project_name, 'ewatrade-') and environment eq 'production'${extra ?? ""}`,
        "--group-by",
        "project_name",
        "--since",
        since,
        "--until",
        until,
        "-g",
        "1h",
        "--limit",
        "50",
        "-a",
        agg,
      )
      const key = `vercel_${id.replaceAll(".", "_")}_${agg}`
      if (!Array.isArray(r.summary) || r.summary.length >= 50)
        throw Error("invalid summary")
      for (const row of r.summary) {
        if (
          !row.project_name?.startsWith("ewatrade-") ||
          !Number.isFinite(row[key])
        )
          throw Error("invalid metric")
        projects[row.project_name] = {
          ...projects[row.project_name],
          [label]: row[key],
        }
      }
    } catch {
      missing.push(label)
    }
  }
  for (const row of Object.values(projects))
    row.cpuMsPer1000Requests =
      row.requests && row.activeCpuMs != null
        ? (row.activeCpuMs * 1000) / row.requests
        : null
  return { since, until, projects, missing, ...health(projects, missing) }
}

export function health(
  projects: Record<string, Record<string, number | null>>,
  missing: string[],
) {
  const rows = Object.values(projects)
  const requests = rows.reduce((n, p) => n + (p.requests ?? 0), 0)
  const errors = rows.reduce((n, p) => n + (p.serverErrors ?? 0), 0)
  if (
    !requests ||
    missing.includes("requests") ||
    missing.includes("serverErrors")
  )
    return { errorRate: null, alert: "missing data" }
  const errorRate = errors / requests
  return {
    requests,
    errors,
    errorRate,
    alert: errorRate >= 0.001 ? "review 5xx" : null,
  }
}

if (import.meta.main) {
  const now = new Date()
  const { from, to } = period(now)
  const amount = (name: string) =>
    process.env[name]?.trim() ? Number(process.env[name]) : undefined
  const costs = report(
    vercel("usage", "--group-by", "project", "--from", from, "--to", to),
    amount("EWA_REVENUE_USD"),
    amount("EWA_OTHER_INFRA_USD"),
  )
  const runtime = production(now)
  const providers = process.argv.includes("--providers")
    ? await providerUsage(costs.period)
    : null
  console.log(JSON.stringify({ costs, runtime, providers }, null, 2))
  if (
    runtime.missing.length ||
    runtime.alert ||
    (providers && Object.values(providers).some((v) => "unavailable" in v)) ||
    !Object.keys(runtime.projects).length ||
    costs.status === "review"
  )
    process.exitCode = 2
}
