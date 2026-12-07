import { ActionButton } from "@/components/mobile/action-button"
import { ClassicOrdersFilterRow } from "@/components/mobile/appearances/classic/orders-screen"
import { EmptyState } from "@/components/mobile/empty-state"
import { ListCard, RowDivider } from "@/components/mobile/green-till/kit"
import { ListSkeleton } from "@/components/mobile/loading-skeletons"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { Icon } from "@/components/ui/icon"
import { Modal, useModal } from "@/components/ui/modal"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"
import { BottomSheetScrollView } from "@gorhom/bottom-sheet"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ScrollView } from "react-native"
import { ReviewListRow, ReviewStars } from "./product-review-parts"
import {
  REVIEW_FILTERS,
  REVIEW_FILTER_LABELS,
  type ReviewFilter,
  averageText,
  reviewCountText,
  reviewErrorText,
} from "./product-reviews-model"
import { useReviewList, useReviewOverview } from "./use-product-reviews"

const EMPTY: Record<ReviewFilter, string> = {
  all: "Customers who bought from you can review what they bought. New reviews show here.",
  to_answer: "No 1 or 2 star reviews are waiting for a reply.",
  hidden: "Reviews you hide from your store show here.",
}

/** Reviews of the business's products: answer low ratings, hide bad ones. */
export function ProductReviewsScreen({
  initialFilter,
  initialItemId,
}: {
  initialFilter?: ReviewFilter
  initialItemId?: string
}) {
  const router = useRouter()
  const [filter, setFilter] = useState<ReviewFilter>(initialFilter ?? "all")
  const [itemId, setItemId] = useState<string | null>(initialItemId ?? null)
  const overview = useReviewOverview()
  const list = useReviewList({ filter, catalogItemId: itemId })
  const productSheet = useModal()
  const items = overview.data?.items ?? []
  const itemName = itemId
    ? (items.find((item) => item.catalogItemId === itemId)?.name ??
      list.reviews[0]?.itemName ??
      "This product")
    : "All products"
  const counts = list.counts
  const labels = Object.fromEntries(
    REVIEW_FILTERS.map((value) => {
      const count =
        value === "all"
          ? counts?.all
          : value === "to_answer"
            ? counts?.toAnswer
            : counts?.hidden
      return [
        value,
        count
          ? `${REVIEW_FILTER_LABELS[value]} ${count}`
          : REVIEW_FILTER_LABELS[value],
      ]
    }),
  ) as Record<ReviewFilter, string>
  const summary = overview.data
  const noReviewsAtAll = summary && summary.count === 0 && summary.hidden === 0

  return (
    <>
      <ScrollView
        contentContainerClassName="gap-4 px-[18px] pb-12 pt-2"
        refreshControl={<QueryRefreshControl />}
        testID="product-reviews-screen"
      >
        {list.offline ? (
          <EmptyState
            icon="WifiOff"
            message="Connect to the internet to see reviews."
            title="You’re offline"
          />
        ) : noReviewsAtAll ? (
          <EmptyState icon="Star" message={EMPTY.all} title="No reviews yet" />
        ) : (
          <>
            {summary && summary.count > 0 ? (
              <View className="flex-row flex-wrap items-center gap-2">
                <ReviewStars rating={summary.average ?? 0} />
                <Text className="text-base font-extrabold text-foreground">
                  {averageText(summary.average)}
                </Text>
                <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
                  from {reviewCountText(summary.count)} · {items.length}{" "}
                  {items.length === 1 ? "product" : "products"}
                </Text>
              </View>
            ) : null}
            <ClassicOrdersFilterRow
              active={filter}
              labels={labels}
              onChange={setFilter}
              values={REVIEW_FILTERS}
            />
            <Pressable
              accessibilityHint="Opens the product choices."
              accessibilityLabel={`Product, ${itemName}`}
              accessibilityRole="button"
              className="min-h-[44px] flex-row items-center gap-2 self-start rounded-full bg-card px-4 shadow-sm"
              haptic
              onPress={() => productSheet.present()}
              testID="reviews-product-filter"
            >
              <Text className="text-sm font-bold text-foreground">
                {itemName}
              </Text>
              <Icon
                className="size-[16px] text-muted-foreground"
                name="ChevronDown"
              />
            </Pressable>
            {list.pending ? (
              <ListSkeleton count={4} label="Loading reviews" />
            ) : list.error ? (
              <View className="gap-3">
                <EmptyState
                  icon="TriangleAlert"
                  message={reviewErrorText(
                    list.error,
                    "Couldn’t load reviews.",
                  )}
                  title="Something went wrong"
                />
                <ActionButton
                  variant="outline"
                  onPress={() => void list.refetch()}
                >
                  Try again
                </ActionButton>
              </View>
            ) : list.reviews.length === 0 ? (
              <EmptyState
                icon="Star"
                message={itemId ? "No reviews match." : EMPTY[filter]}
                title="Nothing here"
              />
            ) : (
              <ListCard>
                {list.reviews.map((review) => (
                  <ReviewListRow
                    key={review.id}
                    onPress={() =>
                      router.push({
                        pathname: "/product-reviews/[id]",
                        params: { id: review.id },
                      })
                    }
                    review={review}
                    showItem={!itemId}
                  />
                ))}
              </ListCard>
            )}
            {list.canLoadMore && list.reviews.length > 0 ? (
              <ActionButton variant="outline" onPress={list.loadMore}>
                Show more
              </ActionButton>
            ) : list.loadingMore ? (
              <Text className="text-center text-sm text-muted-foreground">
                Loading more reviews…
              </Text>
            ) : null}
          </>
        )}
      </ScrollView>
      <Modal enableDynamicSizing ref={productSheet.ref} title="Product">
        <BottomSheetScrollView>
          <View
            accessibilityLabel="Product"
            accessibilityRole="radiogroup"
            className="mx-4 mb-6 overflow-hidden rounded-[20px] bg-background"
          >
            {[
              { catalogItemId: null, name: "All products", count: null },
              ...items,
            ].map((item, index) => {
              const selected = item.catalogItemId === itemId
              return (
                <Pressable
                  accessibilityLabel={item.name}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  className="min-h-14 flex-row items-center gap-3 px-3.5 py-3"
                  haptic
                  key={item.catalogItemId ?? "all"}
                  onPress={() => {
                    setItemId(item.catalogItemId)
                    productSheet.dismiss()
                  }}
                >
                  {index > 0 ? <RowDivider position="top" /> : null}
                  <Text
                    className={cn(
                      "min-w-0 flex-1 text-base font-bold",
                      selected ? "text-primary" : "text-foreground",
                    )}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  {item.count ? (
                    <Text className="text-xs text-muted-foreground">
                      {item.count}
                    </Text>
                  ) : null}
                  <View className="size-6 items-center justify-center">
                    {selected ? (
                      <Icon className="size-[20px] text-primary" name="Check" />
                    ) : null}
                  </View>
                </Pressable>
              )
            })}
          </View>
        </BottomSheetScrollView>
      </Modal>
    </>
  )
}
