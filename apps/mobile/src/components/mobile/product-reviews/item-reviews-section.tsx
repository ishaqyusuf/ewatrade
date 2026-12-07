import { ListCard, SectionHeader } from "@/components/mobile/green-till/kit"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useColors } from "@/hooks/use-color"
import { cn } from "@/lib/utils"
import { useRouter } from "expo-router"
import { ReviewListRow, ReviewStars } from "./product-review-parts"
import { averageText, reviewCountText } from "./product-reviews-model"
import { useItemReviewSummary } from "./use-product-reviews"

/**
 * Catalog item Reviews section: the average, the star bars, the average by
 * option bought (lowest marked) and the latest reviews. Hidden for staff who
 * can't read reviews and while offline.
 */
export function ItemReviewsSection({
  catalogItemId,
}: { catalogItemId: string }) {
  const router = useRouter()
  const colors = useColors()
  const query = useItemReviewSummary(catalogItemId, Boolean(catalogItemId))
  const data = query.data
  if (!data) return null
  const { summary, options, latest, counts } = data
  const lowest = options.find((option) => option.lowest)
  const seeAll = () =>
    router.push({
      pathname: "/product-reviews",
      params: { item: catalogItemId },
    })
  return (
    <View testID="item-reviews-section">
      <SectionHeader
        actionLabel={counts.all > 0 ? `See all ${counts.all}` : undefined}
        onAction={counts.all > 0 ? seeAll : undefined}
        title="Reviews"
      />
      {summary.count === 0 && counts.all === 0 ? (
        <View className="rounded-[20px] bg-card p-3.5 shadow-sm">
          <Text className="text-sm [-rn-line-height:20] text-muted-foreground">
            No reviews yet. When someone who bought this reviews it, it shows
            here.
          </Text>
        </View>
      ) : (
        <View className="gap-3.5">
          {summary.count > 0 ? (
            <View className="gap-3 rounded-[20px] bg-card p-3.5 shadow-sm">
              <View className="flex-row gap-4">
                <View className="items-start gap-0.5">
                  <Text className="text-[28px] font-extrabold tabular-nums [-rn-line-height:34] text-foreground">
                    {averageText(summary.average)}
                  </Text>
                  <ReviewStars rating={summary.average ?? 0} size="sm" />
                  <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
                    {reviewCountText(summary.count)}
                  </Text>
                </View>
                <View className="min-w-0 flex-1 justify-center gap-1">
                  {[5, 4, 3, 2, 1].map((star) => {
                    const count = summary.stars[star - 1] ?? 0
                    const share = summary.count ? count / summary.count : 0
                    return (
                      <View
                        accessibilityLabel={`${star} stars: ${count}`}
                        className="flex-row items-center gap-2"
                        key={star}
                      >
                        <Text className="w-3 text-xs tabular-nums text-muted-foreground">
                          {star}
                        </Text>
                        <View className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <View
                            style={{
                              backgroundColor: colors.foreground,
                              borderRadius: 999,
                              height: "100%",
                              width: `${Math.round(share * 100)}%`,
                            }}
                          />
                        </View>
                        <Text className="w-6 text-right text-xs tabular-nums text-muted-foreground">
                          {count}
                        </Text>
                      </View>
                    )
                  })}
                </View>
              </View>
              {options.length > 1 ? (
                <View className="gap-2">
                  <Text className="text-xs font-bold [-rn-line-height:20] text-foreground">
                    By option bought
                    <Text className="font-normal text-muted-foreground">
                      {" "}
                      · average
                    </Text>
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {options.map((option) => (
                      <View
                        accessibilityLabel={`${option.optionName}: ${averageText(option.average)} from ${reviewCountText(option.count)}`}
                        className={cn(
                          "min-w-[64px] items-center rounded-[14px] px-3 py-1.5",
                          option.lowest ? "bg-tint-amber" : "bg-muted",
                        )}
                        key={option.optionName}
                      >
                        <Text
                          className="text-xs text-muted-foreground"
                          numberOfLines={1}
                        >
                          {option.optionName}
                        </Text>
                        <Text className="text-base font-extrabold tabular-nums text-foreground">
                          {averageText(option.average)}
                        </Text>
                        <Text className="text-xs tabular-nums text-muted-foreground">
                          {option.count}
                        </Text>
                      </View>
                    ))}
                  </View>
                  {lowest ? (
                    <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
                      {lowest.optionName} is lowest:{" "}
                      {reviewCountText(lowest.count)},{" "}
                      {averageText(lowest.average)} average.
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
          {latest.length > 0 ? (
            <ListCard>
              {latest.map((review) => (
                <ReviewListRow
                  key={review.id}
                  onPress={() =>
                    router.push({
                      pathname: "/product-reviews/[id]",
                      params: { id: review.id },
                    })
                  }
                  review={review}
                  showItem={false}
                />
              ))}
            </ListCard>
          ) : null}
        </View>
      )}
    </View>
  )
}
