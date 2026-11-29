import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import {
  type StorefrontLifecycle,
  storefrontLifecycle,
} from "@ewatrade/storefront-contracts/lifecycle"
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useEffect, useMemo } from "react"
import {
  type RequestFilter,
  quantityText,
  requestFilterFor,
} from "./website-requests-model"

export type OrderRequestDetail = RouterOutputs["storefrontRequests"]["order"]
/** Lifecycle view shared by order() and service(). */
export type RequestLifecycleView =
  RouterOutputs["storefrontRequests"]["service"]
export type ServiceRequestItem =
  RouterOutputs["storefrontRequests"]["services"]["items"][number]

export type WebsiteRequestRow = {
  key: string
  /** Route id: the order request id, or the service request id. */
  id: string
  kind: "order" | "service"
  reference: string
  customerName: string
  summary: string
  totalMinor: number | null
  currencyCode: string
  lifecycle: StorefrontLifecycle
  createdAt: string
  filter: RequestFilter
}

/** Load up to this many pages per kind, so filters work on the phone. */
const MAX_PAGES = 4

const FRESH = { staleTime: 0, refetchOnMount: "always" as const }

/** Orders whose customer says "I have paid" and the business hasn't checked. */
export function usePendingPaymentReports(enabled = true) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const query = useQuery(
    trpc.businessBanking.pendingReports.queryOptions(
      { limit: 50 },
      { enabled: enabled && !offline, retry: false, ...FRESH },
    ),
  )
  const byOrder = useMemo(() => {
    const map = new Map<string, string>()
    for (const item of query.data?.items ?? [])
      if (!map.has(item.orderId)) map.set(item.orderId, item.id)
    return map
  }, [query.data])
  return { query, byOrder }
}

export function useWebsiteRequestList() {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const client = useTRPCClient()
  // The request routers take a strict { filter, cursor } input, so pages are
  // fetched by hand rather than with tRPC's infinite helpers (which add
  // `direction`). Keys stay under each procedure's path for invalidation.
  const orders = useInfiniteQuery({
    queryKey: [...trpc.storefrontRequests.orders.queryKey(), "pages"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.storefrontRequests.orders.query({
        filter: "all",
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !offline,
    retry: false,
    ...FRESH,
  })
  const services = useInfiniteQuery({
    queryKey: [...trpc.storefrontRequests.services.queryKey(), "pages"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.storefrontRequests.services.query({
        filter: "all",
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !offline,
    retry: false,
    ...FRESH,
  })
  const reports = usePendingPaymentReports()

  // Fill the first few pages so a filter isn't empty just because its
  // requests sit on page two.
  useEffect(() => {
    if (
      orders.hasNextPage &&
      !orders.isFetchingNextPage &&
      (orders.data?.pages.length ?? 0) < MAX_PAGES
    )
      void orders.fetchNextPage()
  }, [orders])
  useEffect(() => {
    if (
      services.hasNextPage &&
      !services.isFetchingNextPage &&
      (services.data?.pages.length ?? 0) < MAX_PAGES
    )
      void services.fetchNextPage()
  }, [services])

  const rows = useMemo(() => {
    const list: WebsiteRequestRow[] = []
    for (const item of orders.data?.pages.flatMap((page) => page.items) ?? []) {
      const order = item.confirmedOrder
      // The list has no link or ready facts; a claim waiting to be checked
      // comes from the payment reports. The detail screen has the full view.
      const lifecycle = storefrontLifecycle({
        requestStatus: item.status,
        order,
        link: null,
        reportStatus:
          order && reports.byOrder.has(order.id) ? "SUBMITTED" : null,
        readyAt:
          order?.status === "READY_FOR_PICKUP" ||
          order?.status === "OUT_FOR_DELIVERY"
            ? item.createdAt
            : null,
        cancelledAt: null,
      })
      list.push({
        key: `order:${item.id}`,
        id: item.id,
        kind: "order",
        reference: item.reference,
        customerName: item.customerName,
        summary: `${item.lineCount} ${item.lineCount === 1 ? "item" : "items"} · ${item.fulfilment === "DELIVERY" ? "Delivery" : "Pickup"}`,
        totalMinor: order?.totalMinor ?? item.observedSubtotalMinor,
        currencyCode: item.currencyCode,
        lifecycle,
        createdAt: new Date(item.createdAt).toISOString(),
        filter: requestFilterFor(lifecycle),
      })
    }
    for (const item of services.data?.pages.flatMap((page) => page.items) ??
      []) {
      const request = item.serviceRequest
      const first = request.lines[0]
      const name = first?.offering.catalogItem.name ?? "Service"
      const more = request.lines.length - 1
      const lifecycle = storefrontLifecycle({
        requestStatus: request.status,
        quoteStatus: item.quote?.status ?? null,
        order: null,
        link: null,
        reportStatus: null,
        readyAt: null,
        cancelledAt: null,
      })
      list.push({
        key: `service:${request.id}`,
        id: request.id,
        kind: "service",
        reference: item.reference,
        customerName: request.customerName,
        summary: `${name}${first && Number(first.requestedQuantity) > 1 ? ` × ${quantityText(String(first.requestedQuantity))}` : ""}${more > 0 ? ` + ${more} more` : ""} · Service`,
        totalMinor: item.quote?.totalMinor ?? null,
        currencyCode:
          item.quote?.currencyCode ?? first?.offering.currencyCode ?? "NGN",
        lifecycle,
        createdAt: new Date(item.createdAt).toISOString(),
        filter: requestFilterFor(lifecycle),
      })
    }
    return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }, [orders.data, services.data, reports.byOrder])

  const refetch = () =>
    Promise.all([orders.refetch(), services.refetch(), reports.query.refetch()])

  return {
    rows,
    offline,
    pending: orders.isPending,
    // A role without service access still sees its website orders.
    error: orders.isError ? orders.error : null,
    refreshing:
      (orders.isRefetching && !orders.isFetchingNextPage) ||
      (services.isRefetching && !services.isFetchingNextPage),
    loadingMore: orders.isFetchingNextPage || services.isFetchingNextPage,
    canLoadMore:
      (orders.hasNextPage || services.hasNextPage) &&
      !orders.isFetchingNextPage &&
      !services.isFetchingNextPage,
    loadMore: () => {
      if (orders.hasNextPage) void orders.fetchNextPage()
      if (services.hasNextPage) void services.fetchNextPage()
    },
    refetch,
  }
}

export type WebsiteRequestDetail =
  | { kind: "order"; order: OrderRequestDetail }
  | {
      kind: "service"
      service: ServiceRequestItem
      view: RequestLifecycleView | undefined
    }

/**
 * One request by route id. Without `kind` it tries the order first, then the
 * service requests (deep links from alerts may not say which).
 */
export function useWebsiteRequest(id: string, kind?: string) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const tryOrder = kind !== "service"
  const order = useQuery(
    trpc.storefrontRequests.order.queryOptions(
      { requestId: id },
      { enabled: !offline && Boolean(id) && tryOrder, retry: false, ...FRESH },
    ),
  )
  const orderMissing =
    !tryOrder ||
    (order.isError &&
      (order.error as { data?: { code?: string } } | null)?.data?.code ===
        "NOT_FOUND")
  const service = useQuery({
    queryKey: [...trpc.storefrontRequests.services.queryKey(), "find", id],
    enabled: !offline && Boolean(id) && orderMissing && kind !== "order",
    retry: false,
    ...FRESH,
    queryFn: async () => {
      let cursor: string | undefined
      for (let page = 0; page < 20; page++) {
        const result = await client.storefrontRequests.services.query({
          filter: "all",
          ...(cursor ? { cursor } : {}),
        })
        const found = result.items.find(
          (item) => item.serviceRequest.id === id || item.id === id,
        )
        if (found) return found
        if (!result.nextCursor) break
        cursor = result.nextCursor
      }
      return null
    },
  })
  const serviceRequestId = service.data?.serviceRequest.id
  const view = useQuery(
    trpc.storefrontRequests.service.queryOptions(
      { requestId: serviceRequestId ?? "" },
      {
        enabled: !offline && Boolean(serviceRequestId),
        retry: false,
        ...FRESH,
      },
    ),
  )
  const detail: WebsiteRequestDetail | null = order.data
    ? { kind: "order", order: order.data }
    : service.data
      ? { kind: "service", service: service.data, view: view.data }
      : null
  const pending =
    !offline &&
    (tryOrder && order.isPending
      ? true
      : orderMissing && kind !== "order" && service.isPending)
  const error =
    !detail && !pending
      ? orderMissing
        ? (service.error ?? (service.data === null ? "missing" : null))
        : order.error
      : null
  return {
    detail,
    pending,
    error,
    offline,
    refetch: () =>
      Promise.all([order.refetch(), service.refetch(), view.refetch()]),
  }
}

/** Refresh every website request view after a change. */
export function useRefreshWebsiteRequests() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries(trpc.storefrontRequests.pathFilter()),
      queryClient.invalidateQueries(trpc.storefront.status.pathFilter()),
      queryClient.invalidateQueries(
        trpc.businessBanking.pendingReports.pathFilter(),
      ),
    ])
}
