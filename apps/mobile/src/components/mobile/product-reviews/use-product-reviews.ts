import { useOperationalModeStore } from "@/store/operationalModeStore"
import { useTRPC, useTRPCClient } from "@/trpc/client"
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useCallback } from "react"
import type { ReviewFilter } from "./product-reviews-model"

const FRESH = { staleTime: 0, refetchOnMount: "always" as const }

/** Every product review query: lists, the review, item summaries, overview. */
export function useRefreshReviews() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useCallback(
    () =>
      queryClient.invalidateQueries({
        queryKey: trpc.productReviews.pathKey(),
      }),
    [queryClient, trpc],
  )
}

export function useReviewOverview({ enabled = true } = {}) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  return useQuery(
    trpc.productReviews.overview.queryOptions(undefined, {
      enabled: enabled && !offline,
      retry: false,
      ...FRESH,
    }),
  )
}

export function useReviewList(input: {
  filter: ReviewFilter
  catalogItemId?: string | null
}) {
  const trpc = useTRPC()
  const client = useTRPCClient()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const base = {
    filter: input.filter,
    ...(input.catalogItemId ? { catalogItemId: input.catalogItemId } : {}),
  }
  // The list takes a strict input, so pages are fetched by hand rather than
  // with tRPC's infinite helpers. The key stays under the procedure's path.
  const query = useInfiniteQuery({
    queryKey: [...trpc.productReviews.list.queryKey(base), "pages"],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.productReviews.list.query({
        ...base,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: !offline,
    retry: false,
    ...FRESH,
  })
  const pages = query.data?.pages ?? []
  return {
    offline,
    pending: query.isPending && !offline,
    error: query.error,
    refetch: query.refetch,
    reviews: pages.flatMap((page) => page.reviews),
    counts: pages[0]?.counts,
    canManage: pages[0]?.canManage ?? false,
    canLoadMore: query.hasNextPage && !query.isFetchingNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMore: () => void query.fetchNextPage(),
  }
}

export function useReview(reviewId: string) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  const query = useQuery(
    trpc.productReviews.get.queryOptions(
      { reviewId },
      { enabled: Boolean(reviewId) && !offline, retry: false, ...FRESH },
    ),
  )
  return { ...query, offline }
}

export function useItemReviewSummary(catalogItemId: string, enabled: boolean) {
  const trpc = useTRPC()
  const offline = useOperationalModeStore((state) => state.isOfflineMode)
  return useQuery(
    trpc.productReviews.itemSummary.queryOptions(
      { catalogItemId },
      { enabled: enabled && !offline, retry: false, ...FRESH },
    ),
  )
}

/**
 * Reply, remove reply, hide and show again. Every write names the revision it
 * saw; on a conflict the latest review is loaded so the person can check it.
 */
export function useReviewMutations() {
  const trpc = useTRPC()
  const refresh = useRefreshReviews()
  // Settled covers conflicts too: the latest review loads either way.
  const options = { onSettled: () => void refresh() }
  return {
    reply: useMutation(trpc.productReviews.reply.mutationOptions(options)),
    removeReply: useMutation(
      trpc.productReviews.removeReply.mutationOptions(options),
    ),
    hide: useMutation(trpc.productReviews.hide.mutationOptions(options)),
    unhide: useMutation(trpc.productReviews.unhide.mutationOptions(options)),
  }
}
