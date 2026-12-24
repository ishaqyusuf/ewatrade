"use client"

import {
  reportCountFormat as countFormat,
  formatReportMoney,
} from "@/components/reports/report-metrics"
import { useReportTimeZone } from "@/components/reports/report-time-zone"
import { useTRPC } from "@/trpc/client"
import { Button, buttonVariants, cn } from "@ewatrade/ui"
import {
  businessDayKey,
  businessDayStart,
  shiftDayKey,
} from "@ewatrade/utils/business-day"
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Calendar03Icon,
  HelpCircleIcon,
  PackageOpenIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  ShoppingBag01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"

type PeriodPreset = "today" | "7d" | "30d"
type ScreenView =
  | { kind: "overview" }
  | { kind: "carts" }
  | { kind: "cart"; cartHandle: string; label: string }
  | { kind: "product"; catalogItemId: string }
  | { kind: "help" }

function computePeriodWindow(
  preset: PeriodPreset,
  timeZone: string,
  now: Date,
) {
  const todayKey = businessDayKey(now, timeZone)
  const todayStart = businessDayStart(todayKey, timeZone)
  if (preset === "today") {
    const before =
      now.getTime() > todayStart.getTime()
        ? now
        : new Date(todayStart.getTime() + 60_000)
    return {
      from: todayStart.toISOString(),
      before: before.toISOString(),
      granularity: "hour" as const,
      label: "Today",
      comparisonLabel: `${todayKey} vs yesterday · Through ${new Intl.DateTimeFormat(
        "en-GB",
        { hour: "numeric", minute: "2-digit", timeZone },
      ).format(before)}`,
    }
  }
  const days = preset === "7d" ? 7 : 30
  const startKey = shiftDayKey(todayKey, -days)
  const from = businessDayStart(startKey, timeZone)
  const before = todayStart
  const prevStartKey = shiftDayKey(startKey, -days)
  const prevEndKey = shiftDayKey(startKey, -1)
  const endKey = shiftDayKey(todayKey, -1)
  return {
    from: from.toISOString(),
    before: before.toISOString(),
    granularity: "day" as const,
    label: preset === "7d" ? "Last 7 days" : "Last 30 days",
    comparisonLabel: `${startKey}–${endKey} vs ${prevStartKey}–${prevEndKey}`,
  }
}

function formatDeltaText(current: number, previous: number): string {
  if (previous <= 0) return "No comparison"
  const pct = Math.round(((current - previous) / previous) * 100)
  if (pct === 0) return "No change"
  return pct > 0 ? `Up ${pct}%` : `Down ${Math.abs(pct)}%`
}

function formatRelativeAge(iso: string, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 1000))
  if (diffSec < 15) return "Just now"
  if (diffSec < 60) return `${diffSec} sec ago`
  const mins = Math.floor(diffSec / 60)
  return `${mins} min ago`
}

function formatClockTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    }).format(new Date(iso))
  } catch {
    return iso.slice(11, 16)
  }
}

function formatUnitsList(
  units: Array<{ unitLabel: string; quantity: string }>,
): string {
  if (!units.length) return "0"
  return units.map((u) => `${u.quantity} ${u.unitLabel}`).join(" · ")
}

export function StorefrontAnalyticsReport({
  businessName,
}: {
  businessName: string
}) {
  const timeZone = useReportTimeZone()
  const trpc = useTRPC()
  const [salesPages, setSalesPages] = useState<string[]>([])
  const [cartPages, setCartPages] = useState<string[]>([])
  const [preset, setPreset] = useState<PeriodPreset>("today")
  const [sort, setSort] = useState<"units" | "value">("units")
  const [cartStage, setCartStage] = useState<
    "all" | "checking_out" | "in_cart"
  >("all")
  const [view, setView] = useState<ScreenView>({ kind: "overview" })
  const [paused, setPaused] = useState(false)
  const [pageVisible, setPageVisible] = useState(true)
  const [anchorNow, setAnchorNow] = useState(() => new Date())

  useEffect(() => {
    const onVisibility = () =>
      setPageVisible(document.visibilityState === "visible")
    onVisibility()
    document.addEventListener("visibilitychange", onVisibility)
    return () => document.removeEventListener("visibilitychange", onVisibility)
  }, [])

  const periodWindow = useMemo(
    () => computePeriodWindow(preset, timeZone, anchorNow),
    [preset, timeZone, anchorNow],
  )
  const todayWindow = useMemo(
    () => computePeriodWindow("today", timeZone, anchorNow),
    [timeZone, anchorNow],
  )

  const trafficQuery = useQuery(
    trpc.storefrontAnalytics.summary.queryOptions(
      {
        from: periodWindow.from,
        before: periodWindow.before,
        granularity: periodWindow.granularity,
      },
      { retry: false },
    ),
  )

  const todayTrafficQuery = useQuery(
    trpc.storefrontAnalytics.summary.queryOptions(
      {
        from: todayWindow.from,
        before: todayWindow.before,
        granularity: "hour",
      },
      { enabled: preset !== "today", retry: false },
    ),
  )

  const salesQuery = useQuery(
    trpc.storefrontAnalytics.sales.queryOptions(
      {
        from: periodWindow.from,
        before: periodWindow.before,
        granularity: periodWindow.granularity,
        sort,
        cursor: salesPages.at(-1),
      },
      { retry: false },
    ),
  )

  const livePollingEnabled =
    pageVisible &&
    !paused &&
    (view.kind === "overview" || view.kind === "carts")

  const liveQuery = useQuery(
    trpc.storefrontAnalytics.live.queryOptions(
      {
        cursor: view.kind === "carts" ? cartPages.at(-1) : undefined,
        stage: view.kind === "carts" ? cartStage : "all",
        catalogItemId: view.kind === "product" ? view.catalogItemId : undefined,
      },
      {
        retry: false,
        refetchInterval: livePollingEnabled ? 30_000 : false,
      },
    ),
  )

  const cartDetailQuery = useQuery(
    trpc.storefrontAnalytics.liveCart.queryOptions(
      { cartHandle: view.kind === "cart" ? view.cartHandle : "cart_000000" },
      { enabled: view.kind === "cart", retry: false },
    ),
  )

  const traffic = trafficQuery.data
  const sales = salesQuery.data
  const live = liveQuery.data
  const liveAvailable =
    !liveQuery.isError &&
    (live?.status === "available" || live?.status === "empty")
  const liveLabel = liveQuery.isLoading
    ? "Checking"
    : liveQuery.isError || live?.status === "unavailable"
      ? "Unavailable"
      : !liveAvailable
        ? "Live off"
        : paused
          ? "Paused"
          : "Live now"
  const nowMs = Date.now()

  const noStorefront =
    traffic?.status === "no_storefront" || live?.status === "no_storefront"

  const inCartByProduct = useMemo(() => {
    const map = new Map<
      string,
      Array<{ unitLabel: string; quantity: string }>
    >()
    if (live && (live.status === "available" || live.status === "empty")) {
      for (const item of live.productsInCarts) {
        map.set(item.catalogItemId, item.unitsByUnit)
      }
    }
    return map
  }, [live])

  const primaryCurrency = sales?.totals.currencies[0]
  const visitorsCount =
    traffic && (traffic.status === "available" || traffic.status === "empty")
      ? traffic.totals.visitors
      : null
  const prevVisitorsCount =
    traffic && (traffic.status === "available" || traffic.status === "empty")
      ? traffic.totals.previousVisitors
      : 0

  const todayVisitorsCount =
    preset === "today"
      ? visitorsCount
      : todayTrafficQuery.data &&
          (todayTrafficQuery.data.status === "available" ||
            todayTrafficQuery.data.status === "empty")
        ? todayTrafficQuery.data.totals.visitors
        : null

  const refreshAll = () => {
    setAnchorNow(new Date())
    setCartPages([])
    setSalesPages([])
    void liveQuery.refetch()
  }

  function pages(
    history: string[],
    update: (items: string[]) => void,
    next?: string | null,
  ) {
    if (!history.length && !next) return null
    return (
      <div className="flex items-center justify-end gap-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!history.length}
          onClick={() => update(history.slice(0, -1))}
        >
          Previous
        </Button>
        <span>Page {history.length + 1}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!next || history.includes(next)}
          onClick={() => {
            if (next) update([...history, next])
          }}
        >
          Next
        </Button>
      </div>
    )
  }
  // Sub-view: How counts work
  if (view.kind === "help") {
    return (
      <div className="grid max-w-3xl gap-6">
        <Button
          className="w-fit"
          onClick={() => setView({ kind: "overview" })}
          size="sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon
            aria-hidden="true"
            data-icon="inline-start"
            icon={ArrowLeft01Icon}
          />
          Back to report
        </Button>
        <div className="grid gap-1">
          <h2 className="text-xl font-semibold tracking-tight">
            How counts work
          </h2>
          <p className="text-sm text-muted-foreground">
            Privacy preferences (DNT/GPC), blocked storage, and network limits
            can lower browser visitor counts.
          </p>
        </div>
        <dl className="grid gap-4 border-t border-border pt-4">
          {[
            [
              "Visitors",
              "Each eligible browser counts once per selected period across all public storefront pages. Never summed from daily buckets.",
            ],
            [
              "Live visitors",
              "Distinct browsers active on a visible storefront within the last 5 minutes. Updates every 30 seconds while this report is open.",
            ],
            [
              "Active carts",
              "Includes carts in checkout. Empty, submitted, and inactive carts drop out automatically after 5 minutes. Prices are estimates, and disappearing carts are not counted as sales or abandonments.",
            ],
            [
              "Storefront orders",
              "Confirmed website order requests linked to eligible commercial orders across all stores. Draft, cancelled, and refunded orders are excluded. Order value includes unpaid sales.",
            ],
            [
              "Products & units",
              "Each product counts once. Units sold and in-cart quantities stay separated by compatible selling unit.",
            ],
          ].map(([term, desc]) => (
            <div key={term} className="grid gap-1">
              <dt className="font-medium">{term}</dt>
              <dd className="text-sm text-muted-foreground">{desc}</dd>
            </div>
          ))}
        </dl>
      </div>
    )
  }

  // Sub-view: Cart detail
  if (view.kind === "cart") {
    const detail = cartDetailQuery.data
    return (
      <div className="grid max-w-3xl gap-5">
        <Button
          className="w-fit"
          onClick={() => setView({ kind: "carts" })}
          size="sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon
            aria-hidden="true"
            data-icon="inline-start"
            icon={ArrowLeft01Icon}
          />
          Back to active carts
        </Button>
        {cartDetailQuery.isLoading ? (
          <div className="h-48 animate-pulse rounded-[var(--ui-radius-surface)] bg-muted" />
        ) : !detail ? (
          <div className="rounded-[var(--ui-radius-surface)] border border-border p-6 text-sm text-muted-foreground">
            This cart is no longer active or has expired after 5 minutes of
            inactivity.
          </div>
        ) : (
          <div className="grid gap-5 rounded-[var(--ui-radius-surface)] border border-border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">
                  {view.label}
                </h2>
                <p className="text-sm text-muted-foreground">
                  Last active {formatRelativeAge(detail.lastActiveAt, nowMs)} ·
                  Last changed {formatClockTime(detail.lastChangedAt, timeZone)}
                </p>
              </div>
              <span
                className={cn(
                  "rounded-full px-2.5 py-1 text-xs font-medium",
                  detail.stage === "checking_out"
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {detail.stage === "checking_out" ? "Checking out" : "In cart"}
              </span>
            </div>
            <ul className="divide-y divide-border border-y border-border">
              {detail.lines.map((line) => (
                <li
                  key={line.offeringId}
                  className="flex flex-wrap items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{line.itemName}</p>
                    <p className="text-xs text-muted-foreground">
                      {[line.optionName, `${line.quantity} ${line.unitLabel}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {line.firstAddedAt
                        ? line.lastAddedAt &&
                          line.lastAddedAt !== line.firstAddedAt
                          ? `Added ${formatClockTime(line.firstAddedAt, timeZone)} · Last added ${formatClockTime(line.lastAddedAt, timeZone)}`
                          : `Added ${formatClockTime(line.firstAddedAt, timeZone)}`
                        : `First seen ${formatClockTime(line.firstSeenAt, timeZone)}`}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-medium">
                      {line.lineTotalMinor !== null
                        ? formatReportMoney(
                            line.lineTotalMinor,
                            line.currencyCode,
                          )
                        : "Price on request"}
                    </p>
                    {line.unitPriceMinor !== null ? (
                      <p className="text-xs text-muted-foreground">
                        {line.quantity} ×{" "}
                        {formatReportMoney(
                          line.unitPriceMinor,
                          line.currencyCode,
                        )}
                      </p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between">
              <span className="font-semibold">Estimated subtotal</span>
              <span className="text-lg font-semibold tabular-nums">
                {detail.estimatedSubtotalMinor !== null
                  ? formatReportMoney(
                      detail.estimatedSubtotalMinor,
                      detail.currencyCode,
                    )
                  : "Partial estimate"}
              </span>
            </div>
            {detail.hasSuppressedLines ? (
              <p className="text-xs text-muted-foreground">
                Partial cart total: some items are omitted from live detail.
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              Items may change before checkout. This cart hasn&apos;t been
              submitted as an order.
            </p>
          </div>
        )}
      </div>
    )
  }

  // Sub-view: Active carts list
  if (view.kind === "carts") {
    const activeCarts =
      live && (live.status === "available" || live.status === "empty")
        ? live.carts.items
        : []
    return (
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            onClick={() => setView({ kind: "overview" })}
            size="sm"
            type="button"
            variant="ghost"
          >
            <HugeiconsIcon
              aria-hidden="true"
              data-icon="inline-start"
              icon={ArrowLeft01Icon}
            />
            Back to report
          </Button>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              {liveAvailable && !paused ? "Live · Last 5 min" : liveLabel}
            </span>
            <Button
              aria-label={paused ? "Resume live updates" : "Pause live updates"}
              disabled={!liveAvailable && !paused}
              onClick={() => setPaused((p) => !p)}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <HugeiconsIcon
                aria-hidden="true"
                icon={paused ? PlayIcon : PauseIcon}
              />
            </Button>
            <Button
              aria-label="Refresh live counts"
              onClick={() => void liveQuery.refetch()}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <HugeiconsIcon aria-hidden="true" icon={RefreshIcon} />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              Active carts
            </h2>
            <p className="text-sm text-muted-foreground">
              {live && (live.status === "available" || live.status === "empty")
                ? `${countFormat.format(live.activeCartsCount)} carts · ${countFormat.format(live.distinctProductsInCarts)} products`
                : "Last 5 minutes"}
            </p>
          </div>
          <fieldset
            aria-label="Filter by stage"
            className="flex items-center gap-1.5 border-0 p-0"
          >
            {(
              [
                ["all", "All"],
                ["checking_out", "Checking out"],
                ["in_cart", "In cart"],
              ] as const
            ).map(([stageKey, label]) => (
              <Button
                aria-pressed={cartStage === stageKey}
                key={stageKey}
                onClick={() => {
                  setCartPages([])
                  setCartStage(stageKey)
                }}
                size="sm"
                type="button"
                variant={cartStage === stageKey ? "default" : "outline"}
              >
                {label}
              </Button>
            ))}
          </fieldset>
        </div>

        {live?.status === "unavailable" || liveQuery.isError ? (
          <div className="grid gap-3 rounded-[var(--ui-radius-surface)] border border-border p-5">
            <p className="font-medium">Live shopping unavailable</p>
            <p className="text-sm text-muted-foreground">
              We couldn&apos;t update active visitor and cart activity. Sales
              are still available.
            </p>
            <Button
              className="w-fit"
              onClick={() => void liveQuery.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Try again
            </Button>
          </div>
        ) : activeCarts.length === 0 ? (
          <div className="rounded-[var(--ui-radius-surface)] border border-border p-6 text-sm text-muted-foreground">
            No one has items in their cart right now.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-[var(--ui-radius-surface)] border border-border bg-card">
            {activeCarts.map((cart, idx) => {
              const label = `Cart ${String(idx + 1).padStart(2, "0")}`
              return (
                <button
                  className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
                  key={cart.cartHandle}
                  onClick={() =>
                    setView({
                      kind: "cart",
                      cartHandle: cart.cartHandle,
                      label,
                    })
                  }
                  type="button"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                      <HugeiconsIcon
                        aria-hidden="true"
                        className="size-4"
                        icon={ShoppingBag01Icon}
                      />
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium">{label}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {cart.previewItemName}
                        {cart.extraLineCount > 0
                          ? ` + ${cart.extraLineCount} more`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-sm tabular-nums">
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-medium",
                        cart.stage === "checking_out"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {cart.stage === "checking_out"
                        ? "Checking out"
                        : "In cart"}
                    </span>
                    <span className="font-medium">
                      {cart.estimatedSubtotalMinor !== null
                        ? formatReportMoney(
                            cart.estimatedSubtotalMinor,
                            cart.currencyCode,
                          )
                        : "Partial"}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {formatRelativeAge(cart.lastActiveAt, nowMs)}
                    </span>
                    <HugeiconsIcon
                      aria-hidden="true"
                      className="size-4 text-muted-foreground"
                      icon={ArrowRight01Icon}
                    />
                  </div>
                </button>
              )
            })}
          </div>
        )}
        {pages(
          cartPages,
          setCartPages,
          live && (live.status === "available" || live.status === "empty")
            ? live.carts.nextCursor
            : null,
        )}
      </div>
    )
  }

  // Sub-view: Product detail
  if (view.kind === "product") {
    const product = sales?.products.items.find(
      (item) => item.catalogItemId === view.catalogItemId,
    )
    const matchingCarts =
      live && (live.status === "available" || live.status === "empty")
        ? live.carts.items
        : []
    const liveUnits = inCartByProduct.get(view.catalogItemId) ?? []
    return (
      <div className="grid max-w-3xl gap-5">
        <Button
          className="w-fit"
          onClick={() => setView({ kind: "overview" })}
          size="sm"
          type="button"
          variant="ghost"
        >
          <HugeiconsIcon
            aria-hidden="true"
            data-icon="inline-start"
            icon={ArrowLeft01Icon}
          />
          Back to report
        </Button>
        {!product ? (
          <div className="rounded-[var(--ui-radius-surface)] border border-border p-6 text-sm text-muted-foreground">
            Product summary unavailable for this period.
          </div>
        ) : (
          <>
            <div className="grid gap-1">
              <h2 className="text-xl font-semibold tracking-tight">
                {product.name}
              </h2>
              <p className="text-sm text-muted-foreground">
                {[product.variantName, periodWindow.label]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">Units sold</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {product.quantity} {product.unitLabel}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {countFormat.format(product.orderCount)} orders
                </p>
              </div>
              <div className="rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">Sales value</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {formatReportMoney(
                    product.lineValueMinor,
                    product.currencyCode,
                  )}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {formatDeltaText(
                    product.lineValueMinor,
                    product.previousLineValueMinor,
                  )}
                </p>
              </div>
              <div className="rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
                <p className="text-xs text-muted-foreground">In carts now</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {liveUnits.length ? formatUnitsList(liveUnits) : "0"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Last 5 minutes
                </p>
              </div>
            </div>
            <div className="grid gap-2">
              <h3 className="font-semibold">Carts with this product</h3>
              {matchingCarts.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No active carts currently contain this product.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-[var(--ui-radius-surface)] border border-border bg-card">
                  {matchingCarts.map((cart, idx) => (
                    <button
                      className="flex w-full items-center justify-between p-3 text-left text-sm hover:bg-muted/50"
                      key={cart.cartHandle}
                      onClick={() =>
                        setView({
                          kind: "cart",
                          cartHandle: cart.cartHandle,
                          label: `Cart ${String(idx + 1).padStart(2, "0")}`,
                        })
                      }
                      type="button"
                    >
                      <span className="font-medium">
                        Cart {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="text-muted-foreground">
                        {formatRelativeAge(cart.lastActiveAt, nowMs)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    )
  }

  // Primary view: Design 01 · Daily overview
  return (
    <div className="grid min-w-0 gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Storefront analytics
          </h1>
          <p className="text-sm text-muted-foreground">
            {businessName} · All stores · {timeZone}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm">
            <HugeiconsIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
              icon={Calendar03Icon}
            />
            <select
              aria-label="Reporting period"
              className="bg-transparent text-sm font-medium focus:outline-none"
              onChange={(e) => {
                setSalesPages([])
                setPreset(e.target.value as PeriodPreset)
              }}
              value={preset}
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
            </select>
          </div>
          <Button
            aria-label="How counts work"
            onClick={() => setView({ kind: "help" })}
            size="icon-sm"
            type="button"
            variant="outline"
          >
            <HugeiconsIcon aria-hidden="true" icon={HelpCircleIcon} />
          </Button>
        </div>
      </div>

      {/* Period comparison line + independent Visitors today */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{periodWindow.comparisonLabel}</span>
        {preset !== "today" ? (
          <span className="font-medium text-foreground tabular-nums">
            Visitors today ·{" "}
            {todayVisitorsCount !== null
              ? countFormat.format(todayVisitorsCount)
              : "—"}
          </span>
        ) : null}
      </div>

      {/* No published storefront setup guidance */}
      {noStorefront ? (
        <section className="grid gap-3 rounded-[var(--ui-radius-surface)] border border-border bg-card p-6">
          <div className="flex items-center gap-2 font-semibold">
            <HugeiconsIcon
              aria-hidden="true"
              className="size-5 text-muted-foreground"
              icon={PackageOpenIcon}
            />
            Publish your online store to track visitors and live carts
          </div>
          <p className="text-sm text-muted-foreground">
            Storefront traffic and live cart activity appear here once your
            business has a published online store.
          </p>
          <Link
            className={buttonVariants({ className: "w-fit", size: "sm" })}
            href="/storefront"
          >
            Open Online store
          </Link>
        </section>
      ) : null}

      {/* Sales strip (4 headline metrics) */}
      <section
        aria-label="Period totals"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="grid gap-1 rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
          <span className="text-xs text-muted-foreground">
            {preset === "today" ? "Visitors today" : "Visitors"}
          </span>
          <strong className="text-2xl font-semibold tabular-nums">
            {trafficQuery.isLoading
              ? "…"
              : visitorsCount !== null
                ? countFormat.format(visitorsCount)
                : "—"}
          </strong>
          <span className="text-xs text-muted-foreground">
            {traffic?.status === "not_configured"
              ? "Not configured"
              : traffic?.status === "collection_disabled"
                ? "Collection off"
                : traffic?.status === "unavailable" || trafficQuery.isError
                  ? "Unavailable"
                  : visitorsCount !== null
                    ? formatDeltaText(visitorsCount, prevVisitorsCount)
                    : "—"}
          </span>
        </div>

        <div className="grid gap-1 rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
          <span className="text-xs text-muted-foreground">
            Storefront orders
          </span>
          <strong className="text-2xl font-semibold tabular-nums">
            {salesQuery.isLoading
              ? "…"
              : sales
                ? countFormat.format(sales.totals.orderCount)
                : "—"}
          </strong>
          <span className="text-xs text-muted-foreground">
            {sales
              ? formatDeltaText(
                  sales.totals.orderCount,
                  sales.totals.previousOrderCount,
                )
              : "Unavailable"}
          </span>
        </div>

        <div className="grid gap-1 rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
          <span className="text-xs text-muted-foreground">Units sold</span>
          <strong className="text-2xl font-semibold tabular-nums">
            {salesQuery.isLoading
              ? "…"
              : sales
                ? formatUnitsList(sales.totals.unitsByUnit)
                : "—"}
          </strong>
          <span className="text-xs text-muted-foreground">
            {sales
              ? `${countFormat.format(sales.totals.distinctProductsSold)} products`
              : "Unavailable"}
          </span>
        </div>

        <div className="grid gap-1 rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
          <span className="text-xs text-muted-foreground">Order value</span>
          <strong className="text-2xl font-semibold tabular-nums">
            {salesQuery.isLoading
              ? "…"
              : primaryCurrency
                ? formatReportMoney(
                    primaryCurrency.orderValueMinor,
                    primaryCurrency.currencyCode,
                  )
                : sales
                  ? "0"
                  : "—"}
          </strong>
          <span className="text-xs text-muted-foreground">
            {primaryCurrency
              ? formatDeltaText(
                  primaryCurrency.orderValueMinor,
                  primaryCurrency.previousOrderValueMinor,
                )
              : "No comparison"}
          </span>
        </div>
      </section>

      {/* First-screen 2-column grid: Traffic trend + Live carts panel */}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-start">
        {/* Traffic trend panel */}
        <section className="grid gap-4 rounded-[var(--ui-radius-surface)] border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight">
                Visitors over time
              </h2>
              <p className="text-xs text-muted-foreground">
                Cumulative distinct browsers
              </p>
            </div>
            {traffic &&
            (traffic.status === "available" || traffic.status === "empty") ? (
              <span className="text-xs text-muted-foreground">
                Fetched {formatClockTime(traffic.freshness.fetchedAt, timeZone)}
              </span>
            ) : null}
          </div>

          {trafficQuery.isLoading ? (
            <div className="h-48 animate-pulse rounded-md bg-muted" />
          ) : traffic?.status === "not_configured" ? (
            <div className="grid gap-1 rounded-md border border-dashed border-border p-5 text-sm">
              <p className="font-medium">Traffic reporting not configured</p>
              <p className="text-muted-foreground">
                Connect the scoped Logly storefront read credential to load
                visitor and shopping-action trends. Sales and live carts remain
                available.
              </p>
            </div>
          ) : traffic?.status === "collection_disabled" ? (
            <div className="grid gap-1 rounded-md border border-dashed border-border p-5 text-sm">
              <p className="font-medium">Traffic collection is off</p>
              <p className="text-muted-foreground">
                Storefront visitor tracking is disabled for this environment or
                workspace classification.
              </p>
            </div>
          ) : traffic?.status === "unavailable" || trafficQuery.isError ? (
            <div className="grid gap-3 rounded-md border border-border p-5 text-sm">
              <p className="font-medium">Traffic unavailable</p>
              <p className="text-muted-foreground">
                We couldn&apos;t update traffic for this period. Sales and live
                carts are still available.
              </p>
              <Button
                className="w-fit"
                onClick={() => void trafficQuery.refetch()}
                size="sm"
                type="button"
                variant="outline"
              >
                Try again
              </Button>
            </div>
          ) : traffic?.status !== "available" || !traffic.series.length ? (
            <div className="grid gap-1 rounded-md border border-dashed border-border p-5 text-sm">
              <p className="font-medium">No visits during this period</p>
              <p className="text-muted-foreground">
                Try a different date range or check back later.
              </p>
            </div>
          ) : (
            <TrafficTrendChart
              periodLabel={periodWindow.label}
              series={traffic.series}
              timeZone={timeZone}
              totals={traffic.totals}
            />
          )}
        </section>

        {/* Live visitors & carts panel */}
        <section className="grid gap-4 rounded-[var(--ui-radius-surface)] border border-border bg-muted/30 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
                  paused || !liveAvailable
                    ? "bg-muted text-muted-foreground"
                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                )}
              >
                {liveLabel}
              </span>
              <Button
                aria-label={
                  paused ? "Resume live updates" : "Pause live updates"
                }
                disabled={!liveAvailable && !paused}
                onClick={() => setPaused((p) => !p)}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon
                  aria-hidden="true"
                  icon={paused ? PlayIcon : PauseIcon}
                />
              </Button>
              <Button
                aria-label="Refresh live counts"
                onClick={refreshAll}
                size="icon-sm"
                type="button"
                variant="ghost"
              >
                <HugeiconsIcon aria-hidden="true" icon={RefreshIcon} />
              </Button>
            </div>
            {live &&
            (live.status === "available" || live.status === "empty") ? (
              <output className="text-xs text-muted-foreground">
                Updated {formatClockTime(live.asOf, timeZone)}
              </output>
            ) : null}
          </div>

          {liveQuery.isLoading ? (
            <div className="h-36 animate-pulse rounded-md bg-muted" />
          ) : live?.status === "unavailable" || liveQuery.isError ? (
            <div className="grid gap-2 text-sm">
              <p className="font-medium">Live shopping unavailable</p>
              <p className="text-muted-foreground">
                We couldn&apos;t update visitor and cart activity. Sales are
                still available.
              </p>
              <Button
                className="w-fit"
                onClick={() => void liveQuery.refetch()}
                size="sm"
                type="button"
                variant="outline"
              >
                Try again
              </Button>
            </div>
          ) : live?.status === "not_configured" ||
            live?.status === "collection_disabled" ? (
            <p className="text-sm text-muted-foreground">
              Live tracking is off for this workspace.
            </p>
          ) : live?.status === "no_storefront" ? (
            <p className="text-sm text-muted-foreground">
              No published storefront yet.
            </p>
          ) : (
            <>
              <div>
                <div className="flex items-baseline gap-2">
                  <strong className="text-3xl font-semibold tabular-nums">
                    {countFormat.format(live?.liveVisitors ?? 0)}
                  </strong>
                  <span className="text-sm font-medium">live visitors</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Active in the last 5 minutes
                </p>
              </div>

              {(live?.liveVisitors ?? 0) > 0 ? (
                <div
                  aria-hidden="true"
                  className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
                >
                  <span
                    className="bg-primary"
                    style={{ flex: live?.browsingCount ?? 0 }}
                  />
                  <span
                    className="bg-emerald-500"
                    style={{ flex: live?.inCartCount ?? 0 }}
                  />
                  <span
                    className="bg-amber-500"
                    style={{ flex: live?.checkingOutCount ?? 0 }}
                  />
                </div>
              ) : null}

              <div className="grid gap-2 text-sm tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-primary" />
                    Browsing
                  </span>
                  <span className="font-medium">
                    {countFormat.format(live?.browsingCount ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-emerald-500" />
                    In cart
                  </span>
                  <span className="font-medium">
                    {countFormat.format(live?.inCartCount ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-amber-500" />
                    Checking out
                  </span>
                  <span className="font-medium">
                    {countFormat.format(live?.checkingOutCount ?? 0)}
                  </span>
                </div>
              </div>

              {(live?.activeCartsCount ?? 0) > 0 ? (
                <Button
                  className="w-full justify-between"
                  onClick={() => setView({ kind: "carts" })}
                  type="button"
                >
                  <span>
                    View {countFormat.format(live?.activeCartsCount ?? 0)}{" "}
                    active {live?.activeCartsCount === 1 ? "cart" : "carts"}
                  </span>
                  <HugeiconsIcon aria-hidden="true" icon={ArrowRight01Icon} />
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No active carts right now.
                </p>
              )}
            </>
          )}
        </section>
      </div>

      {/* Products selling */}
      <section className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">
              Products selling
            </h2>
            <p className="text-sm text-muted-foreground">
              {sales
                ? `${countFormat.format(sales.totals.distinctProductsSold)} products · ${formatUnitsList(sales.totals.unitsByUnit)} sold · ${periodWindow.label}`
                : periodWindow.label}
            </p>
          </div>
          {sales && sales.products.items.length > 0 ? (
            <select
              aria-label="Sort products"
              className="rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              onChange={(e) => {
                setSalesPages([])
                setSort(e.target.value as "units" | "value")
              }}
              value={sort}
            >
              <option value="units">Most units sold</option>
              <option value="value">Highest value</option>
            </select>
          ) : null}
        </div>

        {salesQuery.isLoading ? (
          <div className="h-44 animate-pulse rounded-[var(--ui-radius-surface)] bg-muted" />
        ) : salesQuery.isError ? (
          <div className="grid gap-2 rounded-[var(--ui-radius-surface)] border border-border p-5 text-sm">
            <p className="font-medium">Product sales unavailable</p>
            <Button
              className="w-fit"
              onClick={() => void salesQuery.refetch()}
              size="sm"
              type="button"
              variant="outline"
            >
              Try again
            </Button>
          </div>
        ) : !sales || sales.products.items.length === 0 ? (
          <div className="rounded-[var(--ui-radius-surface)] border border-border p-6 text-sm text-muted-foreground">
            No confirmed storefront product sales in this period yet.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-[var(--ui-radius-surface)] border border-border bg-card">
            {sales.products.items.map((item) => {
              const liveUnits = inCartByProduct.get(item.catalogItemId) ?? []
              return (
                <button
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring sm:grid-cols-[minmax(0,1fr)_120px_120px_120px_auto]"
                  key={item.key}
                  onClick={() =>
                    setView({
                      kind: "product",
                      catalogItemId: item.catalogItemId,
                    })
                  }
                  type="button"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{item.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {item.variantName ?? item.unitLabel}
                    </p>
                  </div>
                  <div className="hidden text-right text-sm tabular-nums sm:block">
                    <span className="block text-[11px] text-muted-foreground">
                      In carts
                    </span>
                    {liveUnits.length ? formatUnitsList(liveUnits) : "—"}
                  </div>
                  <div className="text-right text-sm tabular-nums">
                    <span className="block text-[11px] text-muted-foreground">
                      Sold
                    </span>
                    <span className="font-medium">
                      {item.quantity} {item.unitLabel}
                    </span>
                  </div>
                  <div className="hidden text-right text-sm tabular-nums sm:block">
                    <span className="block text-[11px] text-muted-foreground">
                      Value
                    </span>
                    <span className="font-medium">
                      {formatReportMoney(
                        item.lineValueMinor,
                        item.currencyCode,
                      )}
                    </span>
                  </div>
                  <HugeiconsIcon
                    aria-hidden="true"
                    className="size-4 text-muted-foreground"
                    icon={ArrowRight01Icon}
                  />
                </button>
              )
            })}
          </div>
        )}
        {pages(salesPages, setSalesPages, sales?.products.nextCursor)}
        {sales?.partial && (
          <output>
            This period exceeds the order limit. Select a shorter period for
            complete totals.
          </output>
        )}
        {sales?.sourceNote ? (
          <p className="text-xs text-muted-foreground">{sales.sourceNote}</p>
        ) : null}
      </section>
    </div>
  )
}

function TrafficTrendChart({
  series,
  totals,
  periodLabel,
  timeZone,
}: {
  series: Array<{
    bucket: string
    visitors: number
    previousVisitors: number
    cumulativeVisitors: number
    previousCumulativeVisitors: number
    cartAdds: number
    cartEdits: number
    cartRemovals: number
    checkoutStarts: number
  }>
  totals: {
    visitors: number
    previousVisitors: number
    events: {
      cartAdds: number
      cartEdits: number
      cartRemovals: number
      checkoutStarts: number
      whatsappClicks: number
      linkShares: number
    }
  }
  periodLabel: string
  timeZone: string
}) {
  const maxVal = Math.max(
    1,
    ...series.map((s) =>
      Math.max(s.cumulativeVisitors, s.previousCumulativeVisitors),
    ),
  )
  const points = (pick: (s: (typeof series)[number]) => number) =>
    series
      .map((entry, idx) => {
        const x = series.length === 1 ? 300 : (600 * idx) / (series.length - 1)
        const y = 160 - (145 * pick(entry)) / maxVal
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(" ")

  const formatBucket = (bucket: string) => {
    const d = new Date(bucket)
    if (Number.isNaN(d.getTime())) return bucket
    return formatClockTime(bucket, timeZone)
  }

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-primary" />
          {periodLabel} · {countFormat.format(totals.visitors)}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-muted-foreground" />
          Previous · {countFormat.format(totals.previousVisitors)}
        </span>
      </div>

      <svg
        aria-label={`Cumulative traffic reached ${countFormat.format(totals.visitors)} visitors, compared with ${countFormat.format(totals.previousVisitors)} previously. Full values in table below.`}
        className="h-44 w-full"
        preserveAspectRatio="none"
        role="img"
        viewBox="0 0 600 170"
      >
        {[20, 65, 110, 160].map((y) => (
          <line
            key={y}
            stroke="currentColor"
            strokeOpacity="0.12"
            x1="0"
            x2="600"
            y1={y}
            y2={y}
          />
        ))}
        <polyline
          fill="none"
          points={points((s) => s.previousCumulativeVisitors)}
          stroke="currentColor"
          strokeDasharray="5 5"
          strokeOpacity="0.45"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          fill="none"
          points={points((s) => s.cumulativeVisitors)}
          stroke="var(--primary)"
          strokeLinejoin="round"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
      </svg>

      {/* Secondary shopping action counts */}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
        <span>Cart adds: {countFormat.format(totals.events.cartAdds)}</span>
        <span>Edits: {countFormat.format(totals.events.cartEdits)}</span>
        <span>Removals: {countFormat.format(totals.events.cartRemovals)}</span>
        <span>
          Checkouts started: {countFormat.format(totals.events.checkoutStarts)}
        </span>
        <span>
          WhatsApp clicks: {countFormat.format(totals.events.whatsappClicks)}
        </span>
      </div>

      <details className="text-xs">
        <summary className="cursor-pointer font-medium text-muted-foreground hover:text-foreground">
          View traffic &amp; cart action data
        </summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left tabular-nums">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Bucket</th>
                <th className="py-1.5 pr-3 font-medium">Visitors</th>
                <th className="py-1.5 pr-3 font-medium">Previous</th>
                <th className="py-1.5 pr-3 font-medium">Adds</th>
                <th className="py-1.5 font-medium">Checkouts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {series.map((row) => (
                <tr key={row.bucket}>
                  <td className="py-1.5 pr-3">{formatBucket(row.bucket)}</td>
                  <td className="py-1.5 pr-3">
                    {countFormat.format(row.cumulativeVisitors)}
                  </td>
                  <td className="py-1.5 pr-3">
                    {countFormat.format(row.previousCumulativeVisitors)}
                  </td>
                  <td className="py-1.5 pr-3">
                    {countFormat.format(row.cartAdds)}
                  </td>
                  <td className="py-1.5">
                    {countFormat.format(row.checkoutStarts)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
