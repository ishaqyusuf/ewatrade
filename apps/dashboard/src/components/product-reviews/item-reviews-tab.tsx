"use client"

import { useTRPC } from "@/trpc/client"
import { Alert, AlertDescription, Badge, Button, Spinner } from "@ewatrade/ui"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { Empty, ReviewRow } from "./product-reviews-page"
import { errorMessage } from "./review-model"
import { ReviewStars } from "./review-stars"

/**
 * The catalog item's Reviews tab (pick reviews-01): average, star bars, the
 * average by option bought with the lowest marked, and the latest reviews. A
 * review opens as a view inside the item sheet with Back to the item.
 */
export function ItemReviewsTab({
  itemId,
  itemName,
  onOpenReview,
}: {
  itemId: string
  itemName: string
  onOpenReview: (reviewId: string) => void
}) {
  const trpc = useTRPC()
  const query = useQuery({
    ...trpc.productReviews.itemSummary.queryOptions({ catalogItemId: itemId }),
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  })
  if (query.isPending)
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    )
  if (query.isError)
    return (
      <Alert variant="destructive">
        <AlertDescription>{errorMessage(query.error)}</AlertDescription>
      </Alert>
    )
  const { summary, options, latest, counts } = query.data
  if (!counts.all)
    return (
      <Empty
        title="No reviews yet"
        body={`When someone who bought ${itemName} reviews it, it shows here.`}
      />
    )
  const most = Math.max(1, ...summary.stars)
  return (
    <div className="grid gap-6">
      {summary.average !== null ? (
        <section
          aria-label="Rating"
          className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-8"
        >
          <div className="grid justify-items-start gap-1">
            <span className="text-4xl leading-none">
              {summary.average.toFixed(1)}
            </span>
            <ReviewStars value={summary.average} />
            <span className="text-sm text-muted-foreground">
              {summary.count} review{summary.count === 1 ? "" : "s"}
              {counts.hidden ? ` · ${counts.hidden} hidden` : ""}
            </span>
          </div>
          <ul aria-label="Reviews by stars" className="grid gap-1.5">
            {[5, 4, 3, 2, 1].map((star) => {
              const count = summary.stars[star - 1] ?? 0
              return (
                <li
                  key={star}
                  className="grid grid-cols-[1.5rem_1fr_2rem] items-center gap-2 text-sm"
                  aria-label={`${star} stars: ${count}`}
                >
                  <span className="text-muted-foreground">{star}★</span>
                  <span className="h-2 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full bg-foreground"
                      style={{ width: `${(count / most) * 100}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums text-muted-foreground">
                    {count}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}
      {options.length > 1 ? (
        <section aria-labelledby="reviews-by-option" className="grid gap-2">
          <h3 id="reviews-by-option" className="text-sm font-medium">
            By option bought
          </h3>
          <table className="w-full text-sm">
            <thead className="text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-2 text-left font-normal">Option</th>
                <th className="py-2 text-right font-normal">Reviews</th>
                <th className="py-2 text-right font-normal">Average</th>
              </tr>
            </thead>
            <tbody>
              {options.map((row) => (
                <tr
                  key={row.optionName}
                  className="border-b border-border last:border-0"
                >
                  <td className="py-2">{row.optionName}</td>
                  <td className="py-2 text-right tabular-nums">{row.count}</td>
                  <td className="py-2 text-right tabular-nums">
                    {row.lowest ? (
                      <Badge className="mr-2 bg-warning text-warning-foreground">
                        Lowest
                      </Badge>
                    ) : null}
                    {row.average.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      <section aria-labelledby="reviews-latest" className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 id="reviews-latest" className="text-sm font-medium">
            Latest
          </h3>
          <Button
            size="sm"
            variant="ghost"
            render={
              <Link href={`/reviews?item=${encodeURIComponent(itemId)}`} />
            }
          >
            All {counts.all} on the Reviews page
          </Button>
        </div>
        <ul className="divide-y divide-border overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card">
          {latest.map((review) => (
            <ReviewRow
              key={review.id}
              review={review}
              showProduct={false}
              onOpen={() => onOpenReview(review.id)}
            />
          ))}
        </ul>
      </section>
    </div>
  )
}
