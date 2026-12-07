"use client"

import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import {
  type ProductReviewHideReason,
  REVIEW_HIDE_NOTE_MAX,
  REVIEW_REPLY_MAX,
  productReviewHideReasonLabels,
  productReviewHideReasons,
} from "@ewatrade/storefront-contracts/reviews"
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  RadioGroup,
  RadioGroupItem,
  Textarea,
  toast,
} from "@ewatrade/ui"
import {
  Edit02Icon,
  LockIcon,
  ViewOffSlashIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { useId, useState } from "react"
import {
  type ReviewDetail,
  errorMessage,
  hideReasonLabel,
  isConflict,
  reviewDate,
} from "./review-model"
import { ReviewStars } from "./review-stars"

/**
 * One review in the dashboard's right sheet (pick reviews-01). Reply is one public
 * reply under the review; Hide is a view inside the sheet with the listed reasons.
 * Used by the Reviews page (`?review=`) and the catalog item's Reviews tab, which
 * passes `back` to return to the item.
 */
export function ReviewSheetView({
  reviewId,
  back,
}: {
  reviewId: string
  back?: { label: string; onClick: () => void }
}) {
  const trpc = useTRPC()
  const query = useQuery({
    ...trpc.productReviews.get.queryOptions({ reviewId }),
    staleTime: 0,
    retry: false,
  })
  const [hiding, setHiding] = useState(false)
  if (query.isPending)
    return (
      <SheetFrame title="Review" back={back}>
        <output aria-live="polite">Loading…</output>
      </SheetFrame>
    )
  if (query.isError || !query.data)
    return (
      <SheetFrame title="Review" back={back}>
        <Alert variant="destructive">
          <AlertDescription>
            {query.error ? errorMessage(query.error) : "Review not found."}
          </AlertDescription>
        </Alert>
      </SheetFrame>
    )
  const { review, canManage, businessName } = query.data
  return hiding ? (
    <HideView
      review={review}
      businessName={businessName}
      onDone={() => setHiding(false)}
    />
  ) : (
    <ReviewView
      review={review}
      canManage={canManage}
      businessName={businessName}
      back={back}
      onHide={() => setHiding(true)}
    />
  )
}

function useReviewInvalidation() {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  // pathKey covers get, the infinite list, overview and itemSummary alike;
  // a procedure's queryKey() carries type "query" and misses the infinite list.
  return () =>
    queryClient.invalidateQueries({
      queryKey: trpc.productReviews.pathKey(),
    })
}

function ReviewView({
  review,
  canManage,
  businessName,
  back,
  onHide,
}: {
  review: ReviewDetail
  canManage: boolean
  businessName: string
  back?: { label: string; onClick: () => void }
  onHide: () => void
}) {
  const trpc = useTRPC()
  const refresh = useReviewInvalidation()
  const unhide = useMutation(
    trpc.productReviews.unhide.mutationOptions({
      onSuccess: async () => {
        await refresh()
        toast.success("Review is on your store again")
      },
      onError: (error) => {
        if (isConflict(error)) void refresh()
        toast.error(errorMessage(error))
      },
    }),
  )
  return (
    <SheetFrame
      title={review.itemName}
      description={`${review.optionName} · Review from ${review.reviewer}`}
      back={back}
      header={
        canManage && !review.hidden ? (
          <Button size="sm" variant="outline" onClick={onHide}>
            <HugeiconsIcon icon={ViewOffSlashIcon} data-icon="inline-start" />
            Hide
          </Button>
        ) : null
      }
    >
      <div className="grid min-w-0 gap-5">
        {review.hidden ? (
          <div className="grid gap-3 rounded-[var(--ui-radius-surface)] border border-border bg-muted p-4">
            <div className="grid gap-1">
              <p className="font-medium">
                Hidden ·{" "}
                {hideReasonLabel(review.hidden.reason, review.hidden.note)}
              </p>
              <p className="text-sm text-muted-foreground">
                {review.hidden.by ? `Hidden by ${review.hidden.by}` : "Hidden"}
                {review.hidden.at ? ` on ${reviewDate(review.hidden.at)}` : ""}.
                It isn’t on your store or in the star average. {review.reviewer}{" "}
                still sees it, marked “Hidden by {businessName}:{" "}
                {hideReasonLabel(
                  review.hidden.reason,
                  review.hidden.note,
                ).toLowerCase()}
                ”.
              </p>
            </div>
            {canManage ? (
              <Button
                size="sm"
                variant="outline"
                className="w-fit"
                disabled={unhide.isPending}
                onClick={() =>
                  unhide.mutate({
                    reviewId: review.id,
                    expectedRevision: review.revision,
                  })
                }
              >
                Show on store again
              </Button>
            ) : null}
          </div>
        ) : null}
        <article
          aria-label={`Review from ${review.reviewer}`}
          className={review.hidden ? "grid gap-2 opacity-70" : "grid gap-2"}
        >
          <div className="flex items-center gap-3">
            <ReviewStars value={review.rating} />
            <span className="text-sm text-muted-foreground">
              {reviewDate(review.createdAt)}
            </span>
          </div>
          {review.title ? <p className="font-medium">{review.title}</p> : null}
          {review.body ? (
            <p className="whitespace-pre-line text-sm">{review.body}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">
              {review.reviewer}
            </span>{" "}
            · Verified buyer · bought {review.optionName}
          </p>
          {review.order.reference ? (
            <p className="text-sm text-muted-foreground">
              {review.source === "ONLINE_ORDER" ? "Online order" : "Shop order"}{" "}
              {review.order.reference}
              {review.order.orderId ? (
                <>
                  {" · "}
                  <Link
                    className="underline underline-offset-4 hover:text-foreground"
                    href={`/sales/orders/${encodeURIComponent(review.order.orderId)}`}
                  >
                    View order
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </article>
        {review.hidden ? null : (
          <ReplyBlock
            review={review}
            canManage={canManage}
            businessName={businessName}
          />
        )}
      </div>
    </SheetFrame>
  )
}

function ReplyBlock({
  review,
  canManage,
  businessName,
}: {
  review: ReviewDetail
  canManage: boolean
  businessName: string
}) {
  const trpc = useTRPC()
  const refresh = useReviewInvalidation()
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const post = useMutation(
    trpc.productReviews.reply.mutationOptions({
      onSuccess: async () => {
        await refresh()
        setEditing(false)
        setDraft("")
        toast.success(review.reply ? "Reply saved" : "Reply posted")
      },
      onError: (failure) => {
        if (isConflict(failure)) void refresh()
        setError(errorMessage(failure))
      },
    }),
  )
  const remove = useMutation(
    trpc.productReviews.removeReply.mutationOptions({
      onSuccess: async () => {
        await refresh()
        toast.success("Reply removed")
      },
      onError: (failure) => {
        if (isConflict(failure)) void refresh()
        toast.error(errorMessage(failure))
      },
    }),
  )
  if (review.reply && !editing)
    return (
      <section
        aria-label={`Reply from ${businessName}`}
        className="grid gap-2 border-l-2 border-border pl-4"
      >
        <p className="text-sm">
          <span className="font-medium">Reply from {businessName}</span>
          <span className="text-muted-foreground">
            {" "}
            · {review.reply.by ? `${review.reply.by} · ` : ""}
            {reviewDate(review.reply.at)}
          </span>
        </p>
        <p className="whitespace-pre-line text-sm">{review.reply.text}</p>
        {canManage ? (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDraft(review.reply?.text ?? "")
                setError(null)
                setEditing(true)
              }}
            >
              <HugeiconsIcon icon={Edit02Icon} data-icon="inline-start" />
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate({
                  reviewId: review.id,
                  expectedRevision: review.revision,
                })
              }
            >
              Remove reply
            </Button>
          </div>
        ) : null}
      </section>
    )
  if (!canManage)
    return review.reply ? null : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <HugeiconsIcon icon={LockIcon} className="size-4" aria-hidden="true" />
        Only people who manage the online store can reply or hide reviews.
      </p>
    )
  const submit = () => {
    if (!draft.trim()) {
      setError("Write a reply.")
      return
    }
    setError(null)
    post.mutate({
      reviewId: review.id,
      expectedRevision: review.revision,
      reply: draft,
    })
  }
  const first = review.reviewer.split(" ")[0]
  return (
    <Field data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id}>
        {review.reply ? "Edit your reply" : "Reply publicly"}
      </FieldLabel>
      <Textarea
        id={id}
        rows={3}
        maxLength={REVIEW_REPLY_MAX}
        value={draft}
        placeholder={`Thank ${first}, or say what you’ll do about it`}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setDraft(event.target.value)}
      />
      <FieldDescription>
        Shown under the review on your store as “Reply from {businessName}”.
      </FieldDescription>
      {error ? <FieldError>{error}</FieldError> : null}
      <div className="flex justify-end gap-2">
        {editing ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditing(false)
              setError(null)
            }}
          >
            Cancel
          </Button>
        ) : null}
        <Button size="sm" disabled={post.isPending} onClick={submit}>
          {review.reply ? "Save reply" : "Post reply"}
        </Button>
      </div>
    </Field>
  )
}

function HideView({
  review,
  businessName,
  onDone,
}: {
  review: ReviewDetail
  businessName: string
  onDone: () => void
}) {
  const trpc = useTRPC()
  const refresh = useReviewInvalidation()
  const noteId = useId()
  const [reason, setReason] = useState<ProductReviewHideReason | "">("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const hide = useMutation(
    trpc.productReviews.hide.mutationOptions({
      onSuccess: async () => {
        await refresh()
        toast.success("Review hidden from your store")
        onDone()
      },
      onError: (failure) => {
        if (isConflict(failure)) void refresh()
        setError(errorMessage(failure))
      },
    }),
  )
  const submit = () => {
    if (!reason) return setError("Choose a reason.")
    if (reason === "OTHER" && !note.trim())
      return setError("Say why, so the buyer understands.")
    setError(null)
    hide.mutate({
      reviewId: review.id,
      expectedRevision: review.revision,
      reason,
      note: reason === "OTHER" ? note : null,
    })
  }
  return (
    <SheetFrame
      title="Hide this review"
      description={`${review.reviewer} · ${review.itemName} · ${review.optionName}`}
      back={{ label: "Back to review", onClick: onDone }}
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <Button disabled={hide.isPending} onClick={submit}>
            Hide review
          </Button>
        </div>
      }
    >
      <div className="grid gap-5">
        <div className="flex items-start gap-3 rounded-[var(--ui-radius-surface)] bg-muted p-3 text-sm">
          <ReviewStars value={review.rating} size="sm" className="mt-0.5" />
          <span className="line-clamp-2">{review.title || review.body}</span>
        </div>
        <fieldset className="grid gap-3">
          <legend className="mb-2 font-medium">Why are you hiding it?</legend>
          <RadioGroup
            value={reason}
            onValueChange={(value) => {
              setReason(value as ProductReviewHideReason)
              setError(null)
            }}
          >
            {productReviewHideReasons.map((value) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: the radio is the label's child
              <label
                key={value}
                className="flex min-h-11 cursor-pointer items-center gap-3"
              >
                <RadioGroupItem value={value} />
                <span>{productReviewHideReasonLabels[value]}</span>
              </label>
            ))}
          </RadioGroup>
        </fieldset>
        {reason === "OTHER" ? (
          <Field>
            <FieldLabel htmlFor={noteId}>Say why</FieldLabel>
            <Textarea
              id={noteId}
              rows={2}
              maxLength={REVIEW_HIDE_NOTE_MAX}
              value={note}
              placeholder={`Shown to ${review.reviewer}`}
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
          <li>
            It leaves your store and the star average for {review.itemName}.
          </li>
          <li>
            {review.reviewer} still sees it, marked “Hidden by {businessName}”
            with this reason.
          </li>
          <li>
            You can show it again at any time. EwaTrade sees how many reviews
            each business hides.
          </li>
        </ul>
      </div>
    </SheetFrame>
  )
}

export function ReviewStatusBadge({
  hidden,
  toAnswer,
}: {
  hidden: boolean
  toAnswer: boolean
}) {
  if (hidden)
    return (
      <Badge variant="secondary">
        <HugeiconsIcon icon={ViewOffSlashIcon} data-icon="inline-start" />
        Hidden
      </Badge>
    )
  if (toAnswer)
    return (
      <Badge className="bg-warning text-warning-foreground">To answer</Badge>
    )
  return null
}
