import { StatusPill } from "@/components/mobile/green-till/kit"
import { StatusBanner } from "@/components/mobile/status-banner"
import { Icon } from "@/components/ui/icon"
import { Pressable } from "@/components/ui/pressable"
import { Text } from "@/components/ui/text"
import { View } from "@/components/ui/view"
import { useLargeTextLayout } from "@/hooks/use-large-text-layout"
import { cn } from "@/lib/utils"
import {
  type ReviewDetail,
  type ReviewListItem,
  hideReasonLabel,
  reviewAgo,
  reviewDate,
} from "./product-reviews-model"

/** Five stars; the count is read out once, the glyphs are decoration. */
export function ReviewStars({
  rating,
  size = "base",
}: {
  rating: number
  size?: "sm" | "base"
}) {
  const full = Math.round(rating)
  return (
    <Text
      accessibilityLabel={`${rating} out of 5 stars`}
      className={cn(
        "tracking-[1px]",
        size === "sm" ? "text-xs [-rn-line-height:18]" : "text-base",
      )}
    >
      <Text className="text-foreground">{"★".repeat(full)}</Text>
      <Text className="text-muted-foreground/40">
        {"★".repeat(Math.max(0, 5 - full))}
      </Text>
    </Text>
  )
}

/** Status at the end of a review row. */
export function ReviewStatus({
  review,
}: {
  review: Pick<ReviewListItem, "hidden" | "toAnswer" | "replied">
}) {
  if (review.hidden) return <StatusPill label="Hidden" tone="muted" />
  if (review.toAnswer) return <StatusPill label="To answer" tone="warn" />
  if (review.replied)
    return <StatusPill icon="Check" label="Replied" tone="ok" />
  return null
}

/** One review in a list: stars, option, the words, who and when. */
export function ReviewListRow({
  review,
  onPress,
  showItem = true,
}: {
  review: ReviewListItem
  onPress: () => void
  showItem?: boolean
}) {
  const largeText = useLargeTextLayout()
  const option = showItem
    ? [review.itemName, review.optionName].filter(Boolean).join(" · ")
    : review.optionName
  const words = [review.title, review.excerpt].filter(Boolean).join(" · ")
  return (
    <Pressable
      accessibilityLabel={`${review.rating} stars from ${review.reviewer}${option ? `, ${option}` : ""}. ${words}`}
      accessibilityRole="button"
      className={cn(
        "-mx-3.5 min-h-[62px] gap-1 px-3.5 py-3 active:opacity-80",
        review.hidden && "opacity-60",
      )}
      haptic
      onPress={onPress}
      testID={`review-row-${review.id}`}
    >
      <View
        className={cn(
          "gap-2",
          largeText ? "items-start" : "flex-row items-center",
        )}
      >
        <ReviewStars rating={review.rating} size="sm" />
        {option ? (
          <Text
            className="min-w-0 flex-1 text-xs [-rn-line-height:20] text-muted-foreground"
            numberOfLines={1}
          >
            {option}
          </Text>
        ) : (
          <View className="flex-1" />
        )}
        <ReviewStatus review={review} />
      </View>
      {words ? (
        <Text
          className="text-base [-rn-line-height:22] text-foreground"
          numberOfLines={2}
        >
          {review.title ? (
            <Text className="font-bold">{review.title} </Text>
          ) : null}
          {review.excerpt}
        </Text>
      ) : null}
      <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
        {review.reviewer} · {reviewAgo(review.createdAt)}
      </Text>
    </Pressable>
  )
}

/** The review itself on the Review screen. */
export function ReviewCard({ review }: { review: ReviewDetail }) {
  return (
    <View
      className={cn(
        "gap-2 rounded-[20px] bg-card p-3.5 shadow-sm",
        review.hidden && "opacity-70",
      )}
    >
      <View className="flex-row items-center justify-between gap-3">
        <ReviewStars rating={review.rating} />
        <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
          {reviewDate(review.createdAt)}
        </Text>
      </View>
      {review.title ? (
        <Text className="text-base font-bold [-rn-line-height:22] text-foreground">
          {review.title}
        </Text>
      ) : null}
      {review.body ? (
        <Text className="text-base [-rn-line-height:22] text-foreground">
          {review.body}
        </Text>
      ) : null}
      <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
        <Text className="font-bold text-foreground">{review.reviewer}</Text>
        {" · Verified buyer"}
        {review.optionName ? ` · bought ${review.optionName}` : ""}
      </Text>
    </View>
  )
}

/** The business's public reply, with Edit and Remove for managers. */
export function ReplyCard({
  businessName,
  busy,
  canManage,
  onEdit,
  onRemove,
  reply,
}: {
  businessName: string
  busy?: boolean
  canManage: boolean
  onEdit: () => void
  onRemove: () => void
  reply: NonNullable<ReviewDetail["reply"]>
}) {
  return (
    <View
      className="ml-3 gap-1.5 border-l-2 border-border py-1 pl-3.5"
      testID="review-reply"
    >
      <Text className="text-xs [-rn-line-height:20] text-muted-foreground">
        <Text className="font-bold text-foreground">
          Reply from {businessName}
        </Text>
        {reply.by ? ` · ${reply.by}` : ""}, {reviewDate(reply.at)}
      </Text>
      <Text className="text-base [-rn-line-height:22] text-foreground">
        {reply.text}
      </Text>
      {canManage ? (
        <View className="flex-row gap-5">
          <LinkButton disabled={busy} icon="SquarePen" onPress={onEdit}>
            Edit
          </LinkButton>
          <LinkButton disabled={busy} onPress={onRemove}>
            Remove
          </LinkButton>
        </View>
      ) : null}
    </View>
  )
}

/** Hidden review: the reason, who hid it, and Show on store again. */
export function HiddenBanner({
  busy,
  canManage,
  hidden,
  onShow,
  reviewer,
}: {
  busy?: boolean
  canManage: boolean
  hidden: NonNullable<ReviewDetail["hidden"]>
  onShow: () => void
  reviewer: string
}) {
  const by = [
    hidden.by ? `Hidden by ${hidden.by}` : "Hidden",
    hidden.at ? `on ${reviewDate(hidden.at)}` : "",
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <StatusBanner
      actionDisabled={busy}
      actionLabel={canManage ? "Show on store again" : undefined}
      icon="EyeOff"
      message={`${by}. Not on your store or in the average. ${reviewer} still sees it, with this reason.`}
      onActionPress={canManage ? onShow : undefined}
      title={`Hidden · ${hideReasonLabel(hidden.reason, hidden.note)}`}
      tone="muted"
    />
  )
}

export function ReadOnlyNote() {
  return (
    <View className="flex-row items-start gap-2 px-0.5">
      <Icon className="mt-0.5 size-[14px] text-muted-foreground" name="Lock" />
      <Text className="min-w-0 flex-1 text-xs [-rn-line-height:20] text-muted-foreground">
        Only the business owner or an admin can reply to or hide reviews.
      </Text>
    </View>
  )
}

function LinkButton({
  children,
  disabled,
  icon,
  onPress,
}: {
  children: string
  disabled?: boolean
  icon?: "SquarePen"
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      className={cn(
        "min-h-11 flex-row items-center gap-1.5",
        disabled && "opacity-50",
      )}
      disabled={disabled}
      haptic
      hitSlop={6}
      onPress={onPress}
    >
      {icon ? <Icon className="size-[15px] text-primary" name={icon} /> : null}
      <Text className="text-sm font-bold text-primary">{children}</Text>
    </Pressable>
  )
}
