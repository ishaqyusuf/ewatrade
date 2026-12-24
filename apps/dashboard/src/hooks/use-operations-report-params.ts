import { type ReportRange, resolveReportRange } from "@/lib/report-range"
import { useQueryStates } from "nuqs"
import { createLoader, parseAsIsoDate, parseAsStringEnum } from "nuqs/server"

/** URL values stay "inventory", "service", and "storefront" so earlier links keep working. */
export const OPERATIONS_REPORT_TABS = [
  "inventory",
  "service",
  "storefront",
] as const

export type OperationsReportTab = (typeof OPERATIONS_REPORT_TABS)[number]

export function isOperationsReportTab(
  value: unknown,
): value is OperationsReportTab {
  return OPERATIONS_REPORT_TABS.some((tab) => tab === value)
}

const operationsReportParams = {
  from: parseAsIsoDate,
  operationsReportTab: parseAsStringEnum([...OPERATIONS_REPORT_TABS]),
  to: parseAsIsoDate,
}

/** `timeZone` is the business's: the default period ends with its today. */
export function useOperationsReportParams(timeZone = "UTC") {
  const [params, setParams] = useQueryStates(operationsReportParams)
  return {
    range: resolveReportRange(params, new Date(), timeZone),
    /** Dates and tabs are user navigation, so they create a history entry. */
    setRange: (
      range: ReportRange,
      startTransition?: (callback: () => void) => void,
    ) =>
      setParams(
        { from: range.from, to: range.to },
        { history: "push", startTransition },
      ),
    /** Opens a Right now panel; null closes it. */
    setTab: (tab: OperationsReportTab | null) =>
      setParams({ operationsReportTab: tab }, { history: "push" }),
    /** Nothing opens until asked: these snapshots don't follow the period. */
    tab: params.operationsReportTab,
  }
}

const loadOperationsReportState = createLoader(operationsReportParams)

export async function loadOperationsReportParams(
  searchParams: Parameters<typeof loadOperationsReportState>[0],
  timeZone = "UTC",
) {
  const params = await loadOperationsReportState(searchParams)
  return {
    range: resolveReportRange(params, new Date(), timeZone),
    tab: params.operationsReportTab,
  }
}
