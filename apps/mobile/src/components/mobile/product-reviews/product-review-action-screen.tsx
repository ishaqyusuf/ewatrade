import { ActionButton } from "@/components/mobile/action-button"
import { EmptyState } from "@/components/mobile/empty-state"
import { FinanceFormBody } from "@/components/mobile/finance/finance-form-body"
import { RowDivider, SectionHeader } from "@/components/mobile/green-till/kit"
import { DetailSkeleton } from "@/components/mobile/loading-skeletons"
import { InfoNote } from "@/components/mobile/payment-links/payment-link-parts"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { Textarea } from "@/components/ui/textarea"
import { Toast } from "@/components/ui/toast"
import { View } from "@/components/ui/view"
import { cn } from "@/lib/utils"
import { useRouter } from "expo-router"
import { useState } from "react"
import { ReviewStars } from "./product-review-parts"
import {
  HIDE_NOTE_MAX,
  HIDE_REASONS,
  HIDE_REASON_LABELS,
  type HideReason,
  REPLY_MAX,
  type ReviewAction,
  type ReviewDetail,
  hideProblem,
  replyProblem,
  reviewErrorText,
} from "./product-reviews-model"
import { useReview, useReviewMutations } from "./use-product-reviews"

export function reviewActionTitle(action: ReviewAction, editing: boolean) {
  if (action === "hide") return "Hide review"
  return editing ? "Edit reply" : "Reply"
}

/** Full-screen Reply and Hide forms, opened from the Review screen. */
export function ProductReviewActionScreen({
  action,
  reviewId,
}: {
  action: ReviewAction
  reviewId: string
}) {
  const query = useReview(reviewId)
  if (!query.data)
    return (
      <View className="gap-3 px-[18px] pt-4">
        {query.isPending && !query.offline ? (
          <DetailSkeleton label="Loading review" rows={2} />
        ) : (
          <EmptyState
            icon={query.offline ? "WifiOff" : "TriangleAlert"}
            message={
              query.offline
                ? "Connect to the internet to answer this review."
                : reviewErrorText(query.error, "Couldn’t load this review.")
            }
            title={query.offline ? "You’re offline" : "Something went wrong"}
          />
        )}
      </View>
    )
  const { review, canManage, businessName } = query.data
  if (!canManage)
    return (
      <View className="px-[18px] pt-4">
        <EmptyState
          icon="Lock"
          message="Only the business owner or an admin can reply to or hide reviews."
          title="Not available"
        />
      </View>
    )
  return action === "hide" ? (
    <HideForm review={review} />
  ) : (
    <ReplyForm businessName={businessName} review={review} />
  )
}

function Quote({
  review,
  withName,
}: { review: ReviewDetail; withName?: boolean }) {
  const words = [review.title, review.body].filter(Boolean).join(" ")
  return (
    <View className="flex-row items-start gap-2.5 rounded-2xl bg-muted px-3.5 py-3">
      <ReviewStars rating={review.rating} size="sm" />
      <Text
        className="min-w-0 flex-1 text-sm [-rn-line-height:20] text-foreground"
        numberOfLines={3}
      >
        {withName ? `${review.reviewer}: ` : ""}
        {words || "No written review."}
      </Text>
    </View>
  )
}

function ReplyForm({
  businessName,
  review,
}: {
  businessName: string
  review: ReviewDetail
}) {
  const router = useRouter()
  const { reply } = useReviewMutations()
  const editing = Boolean(review.reply)
  const [text, setText] = useState(review.reply?.text ?? "")
  const [problem, setProblem] = useState<string | null>(null)
  const firstName = review.reviewer.split(" ")[0] ?? review.reviewer
  const submit = () => {
    const check = replyProblem(text)
    if (check) return setProblem(check)
    if (reply.isPending) return
    setProblem(null)
    reply.mutate(
      {
        reviewId: review.id,
        expectedRevision: review.revision,
        reply: text.trim(),
      },
      {
        onSuccess: () => {
          Toast.show(editing ? "Reply saved" : "Reply posted on your store")
          if (router.canGoBack()) router.back()
        },
        onError: (error) => setProblem(reviewErrorText(error)),
      },
    )
  }
  return (
    <FinanceFormBody>
      <View className="pt-2">
        <Quote review={review} />
      </View>
      <View className="gap-2">
        <Text className="text-sm font-bold text-foreground">Your reply</Text>
        <Textarea
          accessibilityLabel="Your reply"
          autoFocus
          className="min-h-36 rounded-2xl border-0 bg-card px-3.5 py-3 text-base"
          maxLength={REPLY_MAX}
          numberOfLines={6}
          onChangeText={(value) => {
            setText(value)
            setProblem(null)
          }}
          placeholder={`Thank ${firstName}, or say what you’ll do about it`}
          testID="review-reply-text"
          value={text}
        />
        <View className="flex-row justify-between gap-3">
          <Text className="min-w-0 flex-1 text-xs [-rn-line-height:20] text-muted-foreground">
            Shown under the review on your store as “Reply from {businessName}”.
          </Text>
          <Text className="text-xs tabular-nums text-muted-foreground">
            {text.length}/{REPLY_MAX}
          </Text>
        </View>
      </View>
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        icon="MessageCircle"
        isLoading={reply.isPending}
        loadingLabel="Saving…"
        onPress={submit}
        testID="review-reply-submit"
      >
        {editing ? "Save reply" : "Post reply"}
      </ActionButton>
    </FinanceFormBody>
  )
}

function HideForm({ review }: { review: ReviewDetail }) {
  const router = useRouter()
  const { hide } = useReviewMutations()
  const [reason, setReason] = useState<HideReason | null>(null)
  const [note, setNote] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const submit = () => {
    const check = hideProblem(reason, note)
    if (check || !reason) return setProblem(check)
    if (hide.isPending) return
    setProblem(null)
    hide.mutate(
      {
        reviewId: review.id,
        expectedRevision: review.revision,
        reason,
        note: reason === "OTHER" ? note.trim() : null,
      },
      {
        onSuccess: () => {
          Toast.show("Review hidden from your store")
          if (router.canGoBack()) router.back()
        },
        onError: (error) => setProblem(reviewErrorText(error)),
      },
    )
  }
  return (
    <FinanceFormBody>
      <View className="pt-2">
        <Quote review={review} withName />
      </View>
      <View>
        <SectionHeader title="Why are you hiding it?" />
        <View
          accessibilityLabel="Why are you hiding it?"
          accessibilityRole="radiogroup"
          className="overflow-hidden rounded-[20px] bg-card shadow-sm"
        >
          {HIDE_REASONS.map((value, index) => {
            const selected = value === reason
            return (
              <Pressable
                accessibilityLabel={HIDE_REASON_LABELS[value]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                className="min-h-14 flex-row items-center gap-3 px-3.5 py-3"
                haptic
                key={value}
                onPress={() => {
                  setReason(value)
                  setProblem(null)
                }}
                testID={`hide-reason-${value}`}
              >
                {index > 0 ? <RowDivider position="top" /> : null}
                <Text className="min-w-0 flex-1 text-base text-foreground">
                  {HIDE_REASON_LABELS[value]}
                </Text>
                <View
                  className={cn(
                    "size-[22px] items-center justify-center rounded-full border-2",
                    selected ? "border-primary bg-primary" : "border-border",
                  )}
                >
                  {selected ? (
                    <Icon
                      className="size-[12px] text-primary-foreground"
                      name="Check"
                    />
                  ) : null}
                </View>
              </Pressable>
            )
          })}
        </View>
      </View>
      {reason === "OTHER" ? (
        <View className="gap-2">
          <Text className="text-sm font-bold text-foreground">Say why</Text>
          <Textarea
            accessibilityLabel="Say why"
            className="min-h-20 rounded-2xl border-0 bg-card px-3.5 py-3 text-base"
            maxLength={HIDE_NOTE_MAX}
            numberOfLines={3}
            onChangeText={(value) => {
              setNote(value)
              setProblem(null)
            }}
            placeholder={`Shown to ${review.reviewer}`}
            testID="hide-note"
            value={note}
          />
        </View>
      ) : null}
      <View className="gap-2">
        <InfoNote>{`It leaves your store and the star average for ${review.itemName}.`}</InfoNote>
        <InfoNote>{`${review.reviewer} still sees it, marked hidden by your business with this reason.`}</InfoNote>
        <InfoNote>
          You can show it again at any time. ẸwáTrade sees how many reviews each
          business hides.
        </InfoNote>
      </View>
      {problem ? (
        <StatusBanner
          icon="TriangleAlert"
          message={problem}
          tone="destructive"
        />
      ) : null}
      <ActionButton
        icon="EyeOff"
        isLoading={hide.isPending}
        loadingLabel="Hiding…"
        onPress={submit}
        testID="review-hide-submit"
      >
        Hide review
      </ActionButton>
    </FinanceFormBody>
  )
}
