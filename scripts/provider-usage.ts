import { readFileSync } from "node:fs"
import { parseEnv } from "node:util"
import pg from "pg"
import { z } from "zod"

type Period = { from: string; to: string }
async function get(url: URL, key: string | undefined) {
  if (!key) throw Error("missing credential")
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${key}` },
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  })
  if (!res.ok) throw Error(`HTTP ${res.status}`)
  return res.json()
}
const page = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      taskIdentifier: z.string(),
      env: z.object({ name: z.literal("prod") }),
      createdAt: z.string(),
      costInCents: z.number().nonnegative(),
      baseCostInCents: z.number().nonnegative(),
      isFailed: z.boolean(),
    }),
  ),
  pagination: z.object({ next: z.string().nullish() }),
})

export async function runs(
  period: Period,
  read: (url: URL) => Promise<unknown>,
) {
  const from = Date.parse(period.from)
  const to = Date.parse(period.to)
  if (!(to > from)) throw Error("invalid window")
  const url = new URL("https://api.trigger.dev/api/v1/runs")
  url.searchParams.set("filter[createdAt][from]", String(from))
  url.searchParams.set("filter[createdAt][to]", String(to - 1))
  url.searchParams.set("page[size]", "100")
  const seen = new Set<string>()
  const failures = new Map<string, number>()
  let recentFailures = 0
  let compute = 0
  let base = 0
  let failed = 0
  for (let i = 0; i < 100; i++) {
    const result = page.parse(await read(url))
    for (const row of result.data) {
      const ts = Date.parse(row.createdAt)
      if (!(ts >= from && ts < to) || seen.has(row.id))
        throw Error("invalid page")
      seen.add(row.id)
      compute += row.costInCents
      base += row.baseCostInCents
      if (row.isFailed) {
        failed++
        if (ts >= to - 86400000) recentFailures++
        failures.set(
          row.taskIdentifier,
          (failures.get(row.taskIdentifier) ?? 0) + 1,
        )
      }
    }
    if (!result.pagination.next)
      return {
        runs: seen.size,
        failed,
        recentFailures,
        mostFailed: [...failures].sort((a, b) => b[1] - a[1]).slice(0, 5),
        computeUSD: compute / 100,
        baseUSD: base / 100,
      }
    url.searchParams.set("page[after]", result.pagination.next)
  }
  throw Error("pagination limit")
}

async function collect<T>(fn: () => Promise<T>) {
  try {
    return await fn()
  } catch (e) {
    return {
      unavailable:
        e instanceof Error && /^HTTP \d{3}$/.test(e.message)
          ? e.message
          : "incomplete",
    }
  }
}

async function ledger(period: Period, connectionString?: string) {
  if (
    !connectionString ||
    !/-pooler\..+\.neon\.tech$/.test(new URL(connectionString).hostname)
  )
    throw Error("profile")
  const pooled = new URL(connectionString)
  pooled.searchParams.set("sslmode", "verify-full")
  const db = new pg.Client({
    connectionString: pooled.href,
    connectionTimeoutMillis: 7000,
  })
  try {
    await db.connect()
    await db.query("BEGIN READ ONLY")
    await db.query("SET LOCAL statement_timeout=5000")
    const result = await db.query(
      `
   SELECT 'catalog images' AS source, count(*) AS events, count(*)-count("costMicros") AS unknown, sum("costMicros") AS micros FROM "CatalogAiProviderCost" WHERE "createdAt">=$1 AND "createdAt"<$2
   UNION ALL SELECT 'voice',count(*),count(*)-count("estimatedCostMicros"),sum("estimatedCostMicros") FROM "AssistantTranscriptionAttempt" WHERE "startedAt">=$1 AND "startedAt"<$2
   UNION ALL SELECT 'storefront email attempts',count(*),count(*),null FROM "StorefrontCustomerEmailSend" WHERE "createdAt">=$1 AND "createdAt"<$2
   UNION ALL SELECT 'assistant usage',count(*),count(*),null FROM "AssistantUsageEvent" WHERE "createdAt">=$1 AND "createdAt"<$2
  `,
      [period.from, period.to],
    )
    await db.query("ROLLBACK")
    return result.rows
  } finally {
    await db.end()
  }
}

export async function providerUsage(period: Period) {
  const env = parseEnv(
    readFileSync(new URL("../.env.production", import.meta.url), "utf8"),
  )
  const [trigger, deepseek, recordedUsage, sentryMobile] = await Promise.all([
    collect(async () => {
      if (
        !env.EWATRADE_TRIGGER_SECRET_KEY?.startsWith("tr_prod_") ||
        env.TRIGGER_PROJECT_ID !== "proj_ahtovhgtjjkctpakuwjz"
      )
        throw Error("profile")
      return runs(period, (url) => get(url, env.EWATRADE_TRIGGER_SECRET_KEY))
    }),
    collect(async () => {
      const response = await get(
        new URL("https://api.deepseek.com/user/balance"),
        env.EWATRADE_ASSISTANT_DEEPSEEK_API_KEY,
      )
      const usd = z
        .object({
          balance_infos: z.array(
            z.object({
              currency: z.string(),
              total_balance: z.string().min(1),
            }),
          ),
        })
        .parse(response)
        .balance_infos.find((v) => v.currency === "USD")
      return { balanceUSD: z.number().parse(Number(usd?.total_balance)) }
    }),
    collect(() => ledger(period, env.EWATRADE_DATABASE_URL)),
    collect(async () => {
      const project = z
        .object({ id: z.string().regex(/^\d+$/) })
        .parse(
          await get(
            new URL(
              "https://sentry.io/api/0/projects/cipron-concepts/ewatrade-mobile/",
            ),
            env.SENTRY_AUTH_TOKEN,
          ),
        )
      const url = new URL(
        "https://sentry.io/api/0/organizations/cipron-concepts/stats_v2/?field=sum(quantity)&groupBy=category&groupBy=outcome&interval=1d",
      )
      url.searchParams.set("project", project.id)
      url.searchParams.set("start", period.from)
      url.searchParams.set("end", period.to)
      const stats = z
        .object({
          groups: z.array(
            z.object({
              by: z.object({ category: z.string(), outcome: z.string() }),
              totals: z.object({ "sum(quantity)": z.number().nonnegative() }),
            }),
          ),
        })
        .parse(await get(url, env.SENTRY_AUTH_TOKEN))
      return {
        usage: stats.groups.map((g) => ({
          ...g.by,
          quantity: g.totals["sum(quantity)"],
        })),
      }
    }),
  ])
  return { trigger, deepseek, recordedUsage, sentryMobile }
}
