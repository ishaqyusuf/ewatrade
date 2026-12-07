"use client"

import { FilterPills } from "@/components/inventory/filter-pills"
import { ScrollableContent } from "@/components/scrollable-content"
import { useTRPC } from "@/trpc/client"
import {
  Alert,
  AlertDescription,
  Button,
  SelectControl,
  Sheet,
  Spinner,
  cn,
} from "@ewatrade/ui"
import {
  ArrowLeft01Icon,
  CheckmarkCircle02Icon,
  StarIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import Link from "next/link"
import {
  parseAsInteger,
  parseAsString,
  parseAsStringLiteral,
  useQueryState,
} from "nuqs"
import {
  type ReviewFilter,
  type ReviewListItem,
  errorMessage,
  reviewAgo,
} from "./review-model"
import { ReviewSheetView, ReviewStatusBadge } from "./review-sheet"
import { ReviewStars } from "./review-stars"

const filters = ["all", "to_answer", "hidden"] as const
const FRESH = {
  staleTime: 0,
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: "always" as const,
  retry: false,
}

/**
 * Reviews across all products (pick reviews-01): a list with All / To answer /
 * Hidden, product and stars filters; a review opens in the right sheet at
 * `?review=`, so the new-review alert can link straight to it.
 */
export function ProductReviewsPage({
  showStoreLink,
}: {
  showStoreLink: boolean
}) {
  const trpc = useTRPC()
  const [filter, setFilter] = useQueryState(
    "show",
    parseAsStringLiteral(filters).withDefault("all"),
  )
  const [item, setItem] = useQueryState("item", parseAsString)
  const [stars, setStars] = useQueryState("stars", parseAsInteger)
  const [selected, setSelected] = useQueryState("review", parseAsString)
  const overview = useQuery({
    ...trpc.productReviews.overview.queryOptions(),
    ...FRESH,
  })
  const input = {
    filter: filter as ReviewFilter,
    catalogItemId: item,
    stars: stars && stars >= 1 && stars <= 5 ? stars : null,
  }
  const list = useInfiniteQuery({
    ...trpc.productReviews.list.infiniteQueryOptions(input, {
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
    ...FRESH,
  })
  const pages = list.data?.pages ?? []
  const reviews = pages.flatMap((page) => page.reviews)
  const counts = pages[0]?.counts
  const data = overview.data
  const noneYet = data && data.count === 0 && data.hidden === 0
  const filtered = Boolean(item || input.stars || filter !== "all")
  return (
    <ScrollableContent>
      <div className="mx-auto grid w-full max-w-3xl min-w-0 gap-4 pt-4 pb-24 sm:pb-10 md:pt-6">
        <header className="grid gap-1">
          {showStoreLink ? (
            <Link
              href="/storefront"
              className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <HugeiconsIcon
                icon={ArrowLeft01Icon}
                className="size-4"
                aria-hidden="true"
              />
              Online store
            </Link>
          ) : null}
          <h1 className="text-2xl">Reviews</h1>
          {data && data.average !== null ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <ReviewStars value={data.average} />
              <span className="font-medium">{data.average.toFixed(1)}</span>
              <span className="text-muted-foreground">
                average from {data.count} review{data.count === 1 ? "" : "s"}{" "}
                across {data.items.length} product
                {data.items.length === 1 ? "" : "s"}
                {data.hidden ? ` · ${data.hidden} hidden` : ""}
              </span>
            </p>
          ) : null}
        </header>
        {noneYet ? (
          <Empty
            title="No reviews yet"
            body="Customers who bought from you can review what they bought. New reviews show here."
          />
        ) : (
          <>
            <div className="grid gap-3 md:flex md:items-center md:justify-between">
              <FilterPills
                label="Show"
                value={filter}
                onChange={(value) => {
                  void setFilter(value === "all" ? null : value)
                }}
                options={[
                  {
                    id: "all",
                    label: `All${counts ? ` · ${counts.all}` : ""}`,
                  },
                  {
                    id: "to_answer",
                    label: `To answer${counts ? ` · ${counts.toAnswer}` : ""}`,
                  },
                  {
                    id: "hidden",
                    label: `Hidden${counts ? ` · ${counts.hidden}` : ""}`,
                  },
                ]}
              />
              <div className="grid grid-cols-2 gap-2 md:flex">
                <SelectControl
                  aria-label="Product"
                  className="md:w-48"
                  value={item ?? ""}
                  onValueChange={(value) => void setItem(value || null)}
                  options={[
                    { value: "", label: "All products" },
                    ...(data?.items ?? []).map((row) => ({
                      value: row.catalogItemId,
                      label: row.name,
                    })),
                  ]}
                />
                <SelectControl
                  aria-label="Stars"
                  className="md:w-36"
                  value={String(input.stars ?? "")}
                  onValueChange={(value) =>
                    void setStars(value ? Number(value) : null)
                  }
                  options={[
                    { value: "", label: "Any stars" },
                    ...[5, 4, 3, 2, 1].map((n) => ({
                      value: String(n),
                      label: `${n} star${n > 1 ? "s" : ""}`,
                    })),
                  ]}
                />
              </div>
            </div>
            {list.isError ? (
              <Alert variant="destructive">
                <AlertDescription>{errorMessage(list.error)}</AlertDescription>
              </Alert>
            ) : list.isPending ? (
              <div className="flex justify-center py-10">
                <Spinner />
              </div>
            ) : reviews.length ? (
              <>
                <ul
                  aria-label="Reviews"
                  className="divide-y divide-border overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"
                >
                  {reviews.map((review) => (
                    <ReviewRow
                      key={review.id}
                      review={review}
                      active={review.id === selected}
                      onOpen={() => void setSelected(review.id)}
                    />
                  ))}
                </ul>
                {list.hasNextPage ? (
                  <div className="flex items-center gap-3">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={list.isFetchingNextPage}
                      onClick={() => void list.fetchNextPage()}
                    >
                      Show more
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      Showing {reviews.length}
                      {counts && !filtered ? ` of ${counts.all}` : ""}
                    </span>
                  </div>
                ) : null}
              </>
            ) : (
              <Empty
                title="Nothing here"
                body={
                  filter === "to_answer"
                    ? "Every low rating has a reply."
                    : "No reviews match. Try All."
                }
                action={
                  filtered ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        void setFilter(null)
                        void setItem(null)
                        void setStars(null)
                      }}
                    >
                      Show all
                    </Button>
                  ) : null
                }
              />
            )}
          </>
        )}
      </div>
      <Sheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) void setSelected(null)
        }}
      >
        {selected ? (
          <ReviewSheetView key={selected} reviewId={selected} />
        ) : null}
      </Sheet>
    </ScrollableContent>
  )
}

export function ReviewRow({
  review,
  active = false,
  showProduct = true,
  onOpen,
}: {
  review: ReviewListItem
  active?: boolean
  showProduct?: boolean
  onOpen: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--hover)] focus-visible:-outline-offset-[3px] sm:px-5",
          active && "bg-[var(--hover)]",
          review.hidden && "text-muted-foreground",
        )}
      >
        {showProduct ? (
          <span
            aria-hidden="true"
            className="mt-0.5 size-10 shrink-0 overflow-hidden rounded-[var(--ui-radius-control)] bg-muted bg-cover bg-center"
            style={
              review.itemImageUrl
                ? {
                    backgroundImage: `url(${JSON.stringify(review.itemImageUrl)})`,
                  }
                : undefined
            }
          />
        ) : null}
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex min-w-0 items-center gap-2">
            <ReviewStars value={review.rating} size="sm" />
            <span className="truncate text-sm text-muted-foreground">
              {showProduct
                ? `${review.itemName} · ${review.optionName}`
                : review.optionName}
            </span>
          </span>
          <span className="line-clamp-2 text-sm">
            {review.title ? (
              <span className="font-medium">{review.title} </span>
            ) : null}
            {review.excerpt}
          </span>
          <span className="text-xs text-muted-foreground">
            {review.reviewer} · {reviewAgo(review.createdAt)}
          </span>
        </span>
        <span className="flex shrink-0 items-center">
          {review.replied && !review.hidden ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <HugeiconsIcon
                icon={CheckmarkCircle02Icon}
                className="size-3.5"
                aria-hidden="true"
              />
              Replied
            </span>
          ) : (
            <ReviewStatusBadge
              hidden={review.hidden}
              toAnswer={review.toAnswer}
            />
          )}
        </span>
      </button>
    </li>
  )
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string
  body: string
  action?: React.ReactNode
}) {
  return (
    <div className="grid justify-items-center gap-2 rounded-[var(--ui-radius-surface)] border border-border bg-card px-6 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <HugeiconsIcon icon={StarIcon} className="size-5" aria-hidden="true" />
      </span>
      <h2 className="font-medium">{title}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{body}</p>
      {action}
    </div>
  )
}
