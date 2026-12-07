import { ActionButton } from "@/components/mobile/action-button"
import { EmptyState } from "@/components/mobile/empty-state"
import { DetailSkeleton } from "@/components/mobile/loading-skeletons"
import { QueryRefreshControl } from "@/components/mobile/query-refresh-control"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Text } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, ScrollView } from "react-native"
import {
  HiddenBanner,
  ReadOnlyNote,
  ReplyCard,
  ReviewCard,
  ReviewStatus,
} from "./product-review-parts"
import {
  type ReviewAction,
  orderLine,
  reviewErrorText,
} from "./product-reviews-model"
import { useReview, useReviewMutations } from "./use-product-reviews"

/** One review: product and order, the words, the reply, Reply and Hide. */
export function ProductReviewScreen({ reviewId }: { reviewId: string }) {
  const router = useRouter()
  const query = useReview(reviewId)
  const mutations = useReviewMutations()
  const [problem, setProblem] = useState<string | null>(null)

  if (query.offline)
    return (
      <View className="px-[18px] pt-4">
        <EmptyState
          icon="WifiOff"
          message="Connect to the internet to see this review."
          title="You’re offline"
        />
      </View>
    )
  if (query.isPending)
    return (
      <View className="px-[18px] pt-4">
        <DetailSkeleton label="Loading review" />
      </View>
    )
  if (!query.data)
    return (
      <View className="gap-3 px-[18px] pt-4">
        <EmptyState
          icon="TriangleAlert"
          message={reviewErrorText(query.error, "Couldn’t load this review.")}
          title="Something went wrong"
        />
        <ActionButton variant="outline" onPress={() => void query.refetch()}>
          Try again
        </ActionButton>
      </View>
    )

  const { review, canManage, businessName } = query.data
  const busy = mutations.removeReply.isPending || mutations.unhide.isPending
  const order = orderLine(review)
  const open = (action: ReviewAction) =>
    router.push({
      pathname: "/product-reviews/action",
      params: { id: review.id, action },
    })
  const fail = (error: unknown) => setProblem(reviewErrorText(error))
  const removeReply = () =>
    Alert.alert(
      "Remove your reply?",
      "It comes off your store. The review stays.",
      [
        { text: "Keep reply", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => {
            setProblem(null)
            mutations.removeReply.mutate(
              { reviewId: review.id, expectedRevision: review.revision },
              {
                onSuccess: () => Toast.show("Reply removed from your store"),
                onError: fail,
              },
            )
          },
        },
      ],
    )
  const showAgain = () => {
    setProblem(null)
    mutations.unhide.mutate(
      { reviewId: review.id, expectedRevision: review.revision },
      {
        onSuccess: () => Toast.show("Review is back on your store"),
        onError: fail,
      },
    )
  }

  return (
    <ScrollView
      contentContainerClassName="gap-4 px-[18px] pb-14 pt-2"
      refreshControl={<QueryRefreshControl />}
      testID="product-review-screen"
    >
      <View className="flex-row items-center gap-3">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text className="text-base font-bold [-rn-line-height:22] text-foreground">
            {review.itemName}
          </Text>
          <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
            {[review.optionName, order].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <ReviewStatus
          review={{
            hidden: Boolean(review.hidden),
            toAnswer: review.toAnswer,
            replied: Boolean(review.reply),
          }}
        />
      </View>
      {review.hidden ? (
        <HiddenBanner
          busy={busy}
          canManage={canManage}
          hidden={review.hidden}
          onShow={showAgain}
          reviewer={review.reviewer}
        />
      ) : null}
      <ReviewCard review={review} />
      {review.reply && !review.hidden ? (
        <ReplyCard
          businessName={businessName}
          busy={busy}
          canManage={canManage}
          onEdit={() => open("reply")}
          onRemove={removeReply}
          reply={review.reply}
        />
      ) : null}
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      {!canManage ? (
        <ReadOnlyNote />
      ) : review.hidden ? null : (
        <View className="gap-3 pt-2">
          {review.reply ? null : (
            <ActionButton
              disabled={busy}
              icon="MessageCircle"
              onPress={() => open("reply")}
              testID="review-reply-open"
            >
              Reply
            </ActionButton>
          )}
          <ActionButton
            disabled={busy}
            icon="EyeOff"
            onPress={() => open("hide")}
            testID="review-hide-open"
            variant="outline"
          >
            Hide review
          </ActionButton>
        </View>
      )}
    </ScrollView>
  )
}
