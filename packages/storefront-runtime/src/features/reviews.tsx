"use client"

import type { CommerceResult } from "@ewatrade/storefront-contracts/commerce"
import { readStorefrontFeatureConfig } from "@ewatrade/storefront-contracts/features"
import type { PublicCatalogItem } from "@ewatrade/storefront-contracts/resources"
import {
  type OwnProductReviewState,
  type PublicProductReview,
  REVIEW_BODY_MAX,
  REVIEW_TITLE_MAX,
  type StorefrontProductReviews,
  type StorefrontReviewAccount,
  productReviewHideReasonLabels,
  reviewerDisplayName,
} from "@ewatrade/storefront-contracts/reviews"
import { Button } from "@ewatrade/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@ewatrade/ui/field"
import { Input } from "@ewatrade/ui/input"
import { Textarea } from "@ewatrade/ui/textarea"
import {
  ArrowLeft01Icon,
  CheckmarkCircle02Icon,
  StarIcon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { shopPageHref } from "../commerce/model"
import { CommerceLink } from "../commerce/navigation"
import {
  useOptionalStorefrontCommerce,
  useStorefrontCommerce,
} from "../commerce/provider"
import { StorefrontArtwork } from "../primitives"

/**
 * Product reviews on the storefront, Workshop pick product-reviews-03 "Size-aware
 * list": ink-only stars, a segmented distribution bar, an "Option bought" filter
 * from each buyer's ordered option, dense rows and the business reply as a thread
 * line. Only verified buyers write; the server re-checks every write.
 */

const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
})
const longDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
})
const day = (iso: string) => shortDate.format(new Date(iso))
const fullDay = (iso: string) => longDate.format(new Date(iso))
const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`

/** Studio Features switch; on by default (owner decision D4). */
export function useReviewSettings() {
  const commerce = useOptionalStorefrontCommerce()
  const config = commerce
    ? readStorefrontFeatureConfig(commerce.snapshot.composition)
    : null
  return config?.reviews ?? { enabled: false, showOnCards: false }
}

/** Five ink stars; `value` may be fractional (4.5 fills half the fifth star). */
export function ReviewStars({
  value,
  size = "md",
}: {
  value: number
  size?: "sm" | "md"
}) {
  return (
    <span className="sf-review-stars" data-size={size} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((index) => {
        const fill = Math.max(0, Math.min(1, value - index))
        return (
          <span key={index} className="sf-review-star">
            <svg
              viewBox="0 0 20 20"
              className="sf-review-star__empty"
              aria-hidden="true"
            >
              <path d={STAR} />
            </svg>
            {fill > 0 ? (
              <span
                className="sf-review-star__fill"
                style={{ width: `${fill * 100}%` }}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <path d={STAR} />
                </svg>
              </span>
            ) : null}
          </span>
        )
      })}
    </span>
  )
}
const STAR =
  "M10 1.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.6 7.7l5.8-.8z"

/** Card line: "★ 4.5 (23)", shown only with reviews and the card switch on. */
export function StorefrontCardRating({ item }: { item: PublicCatalogItem }) {
  const settings = useReviewSettings()
  if (!settings.enabled || !settings.showOnCards || !item.rating) return null
  return (
    <span
      className="sf-price-meta sf-card-rating"
      role="img"
      aria-label={`Rated ${item.rating.average.toFixed(1)} out of 5 from ${plural(item.rating.count, "review")}`}
    >
      <span aria-hidden="true">
        ★ {item.rating.average.toFixed(1)} ({item.rating.count})
      </span>
    </span>
  )
}

/** Under the price: "★★★★½ 4.5 · 23 reviews", linking to the section. */
export function ProductRatingLink({ item }: { item: PublicCatalogItem }) {
  const settings = useReviewSettings()
  if (!settings.enabled || !item.rating) return null
  return (
    <a className="sf-review-rating-link" href="#reviews">
      <ReviewStars value={item.rating.average} size="sm" />
      <span>
        {item.rating.average.toFixed(1)} · {plural(item.rating.count, "review")}
      </span>
    </a>
  )
}

type Filters = { optionName: string | null; stars: number | null }

/** Loads the first page (with the customer's own state) and further pages. */
export function useProductReviews(itemId: string) {
  const { adapter } = useStorefrontCommerce()
  const settings = useReviewSettings()
  const api = settings.enabled ? adapter.reviews : undefined
  const [data, setData] = useState<StorefrontProductReviews | null>(null)
  const [extra, setExtra] = useState<PublicProductReview[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [filters, setFilters] = useState<Filters>({
    optionName: null,
    stars: null,
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)
  const load = useCallback(
    async (next: Filters) => {
      if (!api) return
      const ticket = ++request.current
      setLoading(true)
      const result = await api
        .load({ catalogItemId: itemId, ...next })
        .catch(() => failed)
      if (ticket !== request.current) return
      setLoading(false)
      if (!result.ok) {
        setError(result.message)
        return
      }
      setError(null)
      setData({ page: result.page, own: result.own })
      setExtra([])
      setCursor(result.page.nextCursor)
    },
    [api, itemId],
  )
  useEffect(() => {
    void load({ optionName: null, stars: null })
  }, [load])
  const more = async () => {
    if (!api || !cursor) return
    setLoading(true)
    const result = await api
      .load({ catalogItemId: itemId, ...filters, cursor })
      .catch(() => failed)
    setLoading(false)
    if (!result.ok) {
      setError(result.message)
      return
    }
    setExtra((current) => [...current, ...result.page.reviews])
    setCursor(result.page.nextCursor)
  }
  return {
    available: Boolean(api),
    data,
    reviews: data ? [...data.page.reviews, ...extra] : [],
    hasMore: Boolean(cursor),
    filters,
    loading,
    error,
    setFilters: (next: Filters) => {
      setFilters(next)
      void load(next)
    },
    reload: () => load(filters),
    more,
  }
}
export type ProductReviewsState = ReturnType<typeof useProductReviews>

const failed: CommerceResult<never> = {
  ok: false,
  message: "Reviews didn't load. Check your connection and try again.",
}

/** The Reviews section on the product page. Hidden when there's nothing to show. */
export function ProductReviews({
  item,
  state,
  onWrite,
}: {
  item: PublicCatalogItem
  state: ProductReviewsState
  onWrite(): void
}) {
  const { snapshot, accounts, navigate, adapter } = useStorefrontCommerce()
  const business = snapshot.resources.business.name
  const headingId = useId()
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const { data } = state
  if (!state.available || !data) return null
  const { page, own } = data
  const summary = page.summary
  const mine = own.kind === "reviewed" ? own.review : null
  const hasReviews = summary.count > 0
  if (!hasReviews && !mine && own.kind !== "can-review") return null
  const signIn = () => {
    const here = `${window.location.pathname}${window.location.search}`
    navigate(`/account?next=${encodeURIComponent(here)}`)
  }
  const remove = async () => {
    if (!mine || !adapter.reviews) return
    const result = await adapter.reviews
      .remove({ reviewId: mine.id, expectedRevision: mine.revision })
      .catch(() => failed)
    if (!result.ok) {
      setDeleteError(result.message)
      return
    }
    setDeleting(false)
    setDeleteError(null)
    await state.reload()
  }
  const action =
    own.kind === "signed-out" && accounts ? (
      <p className="sf-review-action">
        Bought this?{" "}
        <button type="button" className="sf-feature-link" onClick={signIn}>
          Sign in to review
        </button>
      </p>
    ) : own.kind === "can-review" ? (
      <div className="sf-review-action">
        <p>
          You bought {own.optionName} on {day(own.boughtAt)}.
          {hasReviews ? "" : " No one has reviewed this yet."}
        </p>
        <Button variant="outline" onClick={onWrite}>
          {hasReviews ? "Write a review" : "Write the first review"}
        </Button>
      </div>
    ) : mine && !mine.hidden ? (
      <p className="sf-review-action sf-review-done">
        <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.8} />
        Your review is published.
      </p>
    ) : null
  const visible = state.reviews.filter((review) => review.id !== mine?.id)
  const filtered = Boolean(state.filters.optionName || state.filters.stars)
  return (
    <section
      id="reviews"
      className="sf-review-section"
      aria-labelledby={headingId}
    >
      <div className="sf-review-head">
        <div className="sf-review-summary">
          <h2 id={headingId} className="sf-feature-subtitle">
            Reviews
          </h2>
          {hasReviews && summary.average !== null ? (
            <>
              <p className="sf-review-average">
                <span className="sf-review-average__value">
                  {summary.average.toFixed(1)}
                </span>
                <ReviewStars value={summary.average} />
                <span className="sf-feature-muted">
                  {plural(summary.count, "review")}
                </span>
              </p>
              <Distribution stars={summary.stars} count={summary.count} />
            </>
          ) : null}
        </div>
        {action}
      </div>
      {hasReviews ? (
        <div className="sf-review-filters">
          {page.options.length > 1 ? (
            <fieldset className="sf-review-chips">
              <legend>Option bought</legend>
              <div className="sf-review-chips__row">
                {[
                  { label: "All", value: null as string | null },
                  ...page.options.map((option) => ({
                    label: `${option.optionName} · ${option.count}`,
                    value: option.optionName,
                  })),
                ].map((chip) => (
                  <button
                    key={chip.value ?? "all"}
                    type="button"
                    className="sf-review-chip"
                    aria-pressed={state.filters.optionName === chip.value}
                    onClick={() =>
                      state.setFilters({
                        ...state.filters,
                        optionName: chip.value,
                      })
                    }
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </fieldset>
          ) : null}
          <select
            className="sf-review-select"
            aria-label="Filter by stars"
            value={state.filters.stars ?? ""}
            onChange={(event) =>
              state.setFilters({
                ...state.filters,
                stars: event.target.value ? Number(event.target.value) : null,
              })
            }
          >
            <option value="">All stars</option>
            {[5, 4, 3, 2, 1].map((star) => (
              <option key={star} value={star}>
                {plural(star, "star")} ({summary.stars[star - 1] ?? 0})
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {mine ? (
        <article className="sf-review-own" aria-label="Your review">
          <p className="sf-review-own__bar">
            <span className="sf-review-own__tag">Your review</span>
            <button type="button" className="sf-feature-link" onClick={onWrite}>
              Edit
            </button>
            <button
              type="button"
              className="sf-feature-link"
              onClick={() => setDeleting(true)}
            >
              Delete
            </button>
          </p>
          {mine.hidden ? (
            <p className="sf-review-hidden" role="note">
              Hidden by {business}. Reason:{" "}
              {mine.hidden.reason === "OTHER" && mine.hidden.note
                ? mine.hidden.note
                : productReviewHideReasonLabels[
                    mine.hidden.reason
                  ].toLowerCase()}
              . Only you can see it.
            </p>
          ) : null}
          <ReviewBody review={mine} business={business} />
          {deleting ? (
            <div className="sf-review-confirm" role="alert">
              <p>Delete your review? It's removed from the store.</p>
              <div className="sf-review-confirm__actions">
                <Button variant="destructive" onClick={remove}>
                  Delete review
                </Button>
                <Button variant="outline" onClick={() => setDeleting(false)}>
                  Keep it
                </Button>
              </div>
              {deleteError ? (
                <p className="sf-review-error">{deleteError}</p>
              ) : null}
            </div>
          ) : null}
        </article>
      ) : null}
      {hasReviews ? (
        <>
          <ul className="sf-review-list" aria-busy={state.loading}>
            {visible.map((review) => (
              <li key={review.id} className="sf-review-row">
                <ReviewBody review={review} business={business} />
              </li>
            ))}
          </ul>
          {!visible.length && !state.loading ? (
            <p className="sf-feature-muted sf-review-none">
              {filtered
                ? "No reviews match this filter."
                : "No other reviews yet."}
            </p>
          ) : null}
          {state.error ? (
            <p className="sf-review-error" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.hasMore ? (
            <Button
              variant="outline"
              className="sf-review-more"
              disabled={state.loading}
              onClick={() => void state.more()}
            >
              Show more reviews
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function Distribution({
  stars,
  count,
}: {
  stars: readonly number[]
  count: number
}) {
  return (
    <div className="sf-review-dist">
      <div className="sf-review-dist__bar" aria-hidden="true">
        {[5, 4, 3, 2, 1].map((star) => {
          const value = stars[star - 1] ?? 0
          return value ? (
            <span
              key={star}
              data-star={star}
              style={{ flexGrow: value / Math.max(count, 1) }}
            />
          ) : null
        })}
      </div>
      <ul className="sf-review-dist__legend" aria-label="Reviews by stars">
        {[5, 4, 3, 2, 1].map((star) => (
          <li key={star} data-star={star}>
            <span aria-hidden="true">{star}★</span>
            <span className="sf-feature-sr-only">{plural(star, "star")}:</span>{" "}
            {stars[star - 1] ?? 0}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ReviewBody({
  review,
  business,
}: {
  review: PublicProductReview
  business: string
}) {
  return (
    <>
      <p className="sf-review-row__head">
        <span role="img" aria-label={`${review.rating} out of 5 stars`}>
          <ReviewStars value={review.rating} size="sm" />
        </span>
        {review.title ? (
          <strong className="sf-review-row__title">{review.title}</strong>
        ) : null}
      </p>
      {review.body ? (
        <p className="sf-review-row__body">{review.body}</p>
      ) : null}
      <p className="sf-review-row__meta">
        <strong>{review.reviewer}</strong>
        <span className="sf-review-verified">
          <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={1.8} />
          Verified buyer · bought {review.optionName}
        </span>
        <span className="sf-feature-muted">
          {fullDay(review.createdAt)}
          {review.edited ? " · edited" : ""}
        </span>
      </p>
      {review.reply ? (
        <div className="sf-review-reply">
          <p className="sf-review-reply__from">Reply from {business}</p>
          <p className="sf-review-row__body">{review.reply.text}</p>
        </div>
      ) : null}
    </>
  )
}

/** Full-page write and edit (not a sheet: typing needs the whole screen). */
export function ReviewWrite({
  item,
  own,
  onClose,
  onSaved,
}: {
  item: PublicCatalogItem
  own: OwnProductReviewState
  onClose(): void
  onSaved(): Promise<void>
}) {
  const { adapter, snapshot, customer } = useStorefrontCommerce()
  const business = snapshot.resources.business.name
  const editing = own.kind === "reviewed" ? own.review : null
  const optionName =
    own.kind === "can-review" ? own.optionName : (editing?.optionName ?? "")
  const [rating, setRating] = useState(editing?.rating ?? 0)
  const [title, setTitle] = useState(editing?.title ?? "")
  const [body, setBody] = useState(editing?.body ?? "")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const operation = useRef(crypto.randomUUID())
  const heading = useRef<HTMLHeadingElement>(null)
  const ratingRef = useRef<HTMLInputElement>(null)
  const ids = {
    rating: useId(),
    title: useId(),
    body: useId(),
    count: useId(),
  }
  useEffect(() => {
    window.scrollTo({ top: 0 })
    heading.current?.focus()
  }, [])
  const shownAs = reviewerDisplayName(customer?.name)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!rating) {
      setErrors({ rating: "Choose a rating." })
      ratingRef.current?.focus()
      return
    }
    if (!adapter.reviews) return
    setPending(true)
    setErrors({})
    setMessage(null)
    const result = await adapter.reviews
      .save({
        catalogItemId: item.id,
        rating,
        title,
        body,
        clientOperationId: operation.current,
        ...(editing ? { expectedRevision: editing.revision } : {}),
      })
      .catch(() => failed)
    if (!result.ok) {
      setPending(false)
      setErrors(result.fields ?? {})
      setMessage(result.message)
      return
    }
    await onSaved()
  }
  return (
    <article className="sf-feature-wrap sf-feature-narrow sf-review-write">
      <button type="button" className="sf-feature-back" onClick={onClose}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
        {item.name}
      </button>
      <h1
        ref={heading}
        tabIndex={-1}
        className="sf-feature-title sf-feature-title--page"
      >
        {editing ? "Edit your review" : `Review ${item.name}`}
      </h1>
      <div className="sf-review-write__item">
        <span className="sf-review-write__thumb">
          <StorefrontArtwork item={item} slot="thumb" />
        </span>
        <span>
          <strong>
            {item.name}
            {optionName ? ` · ${optionName}` : ""}
          </strong>
          {own.kind === "can-review" ? (
            <span className="sf-feature-muted">
              Bought {fullDay(own.boughtAt)} · order {own.orderRef}
            </span>
          ) : null}
        </span>
      </div>
      <form className="sf-review-write__form" onSubmit={submit} noValidate>
        <Field data-invalid={errors.rating ? true : undefined}>
          <fieldset
            className="sf-review-picker"
            aria-describedby={`${ids.rating}-help`}
          >
            <legend className="sf-review-picker__legend">Your rating</legend>
            <div className="sf-review-picker__stars">
              {[1, 2, 3, 4, 5].map((value) => (
                <label
                  key={value}
                  className="sf-review-picker__star"
                  data-on={value <= rating}
                >
                  <input
                    ref={value === 1 ? ratingRef : undefined}
                    type="radio"
                    name={ids.rating}
                    value={value}
                    checked={rating === value}
                    onChange={() => {
                      setRating(value)
                      setErrors(({ rating: _, ...rest }) => rest)
                    }}
                    className="sf-feature-sr-only"
                  />
                  <svg viewBox="0 0 20 20" aria-hidden="true">
                    <path d={STAR} />
                  </svg>
                  <span className="sf-feature-sr-only">
                    {plural(value, "star")}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <FieldDescription id={`${ids.rating}-help`}>
            {rating ? `${plural(rating, "star")}.` : "Choose 1 to 5 stars."}
          </FieldDescription>
          {errors.rating ? <FieldError>{errors.rating}</FieldError> : null}
        </Field>
        <Field data-invalid={errors.title ? true : undefined}>
          <FieldLabel htmlFor={ids.title}>
            Title <span className="sf-feature-muted">optional</span>
          </FieldLabel>
          <Input
            id={ids.title}
            value={title}
            maxLength={REVIEW_TITLE_MAX}
            placeholder="Sum it up in a few words"
            aria-invalid={errors.title ? true : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          {errors.title ? <FieldError>{errors.title}</FieldError> : null}
        </Field>
        <Field data-invalid={errors.body ? true : undefined}>
          <FieldLabel htmlFor={ids.body}>
            Your review <span className="sf-feature-muted">optional</span>
          </FieldLabel>
          <Textarea
            id={ids.body}
            rows={6}
            value={body}
            maxLength={REVIEW_BODY_MAX}
            placeholder="Quality, how it arrived, what you'd tell a friend"
            aria-describedby={ids.count}
            aria-invalid={errors.body ? true : undefined}
            onChange={(event) => setBody(event.target.value)}
          />
          <p id={ids.count} className="sf-review-count" aria-live="polite">
            {body.length.toLocaleString("en")} /{" "}
            {REVIEW_BODY_MAX.toLocaleString("en")}
          </p>
          {errors.body ? <FieldError>{errors.body}</FieldError> : null}
        </Field>
        <p className="sf-feature-fine">
          Shown as <strong>{shownAs}</strong> with “Verified buyer · bought{" "}
          {optionName}”. {business} can reply publicly, and can hide a review
          only for a listed reason such as abuse, spam or personal information.
          {editing?.hidden
            ? " Editing doesn't put a hidden review back on the store."
            : ""}
        </p>
        {message ? (
          <p className="sf-review-error" role="alert">
            {message}
          </p>
        ) : null}
        <div className="sf-review-write__actions">
          <Button
            type="submit"
            size="lg"
            className="sf-feature-primary"
            disabled={pending}
          >
            {editing ? "Save changes" : "Publish review"}
          </Button>
          <Button type="button" size="lg" variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </article>
  )
}

/**
 * Account page: "Waiting for your review" above the request history and "Your
 * reviews" below it. Both are hidden when empty or when reviews are off.
 */
export function useReviewAccount(signedIn: boolean) {
  const { adapter } = useStorefrontCommerce()
  const settings = useReviewSettings()
  const api = settings.enabled && signedIn ? adapter.reviews : undefined
  const [account, setAccount] = useState<StorefrontReviewAccount | null>(null)
  useEffect(() => {
    if (!api) return
    let live = true
    api
      .account()
      .then((result) => {
        if (live && result.ok) setAccount(result.account)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [api])
  return account
}

function useWriteLink() {
  const { snapshot, href } = useStorefrontCommerce()
  return (catalogItemId: string) =>
    href(
      `${shopPageHref(snapshot.composition.pages)}?item=${encodeURIComponent(catalogItemId)}&review=write`,
    )
}

export function WaitingForReview({
  account,
}: {
  account: StorefrontReviewAccount | null
}) {
  const writeLink = useWriteLink()
  if (!account?.waiting.length) return null
  return (
    <section className="sf-review-account" aria-labelledby="reviews-waiting">
      <h2 id="reviews-waiting" className="sf-feature-subtitle">
        Waiting for your review
      </h2>
      <ul className="sf-review-account__list">
        {account.waiting.map((row) => (
          <li key={row.catalogItemId} className="sf-review-account__row">
            <span>
              <strong>{row.itemName}</strong>
              <span className="sf-feature-muted">
                {row.optionName} · {row.orderRef} · ready {day(row.fulfilledAt)}
              </span>
            </span>
            <CommerceLink
              className="sf-review-account__action"
              href={writeLink(row.catalogItemId)}
            >
              <HugeiconsIcon icon={StarIcon} strokeWidth={1.8} />
              Write a review
            </CommerceLink>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function YourReviews({
  account,
}: {
  account: StorefrontReviewAccount | null
}) {
  const { snapshot } = useStorefrontCommerce()
  const writeLink = useWriteLink()
  if (!account?.reviews.length) return null
  const business = snapshot.resources.business.name
  return (
    <section className="sf-review-account" aria-labelledby="reviews-yours">
      <h2 id="reviews-yours" className="sf-feature-subtitle">
        Your reviews
      </h2>
      <ul className="sf-review-account__list">
        {account.reviews.map((row) => (
          <li key={row.id} className="sf-review-account__row">
            <span>
              <strong>{row.itemName}</strong>
              <span className="sf-review-account__quote">
                <span role="img" aria-label={`${row.rating} out of 5 stars`}>
                  <ReviewStars value={row.rating} size="sm" />
                </span>
                {row.title || row.body ? `“${row.title || row.body}”` : null}
              </span>
              {row.hidden ? (
                <span className="sf-review-hidden">
                  Hidden by the business. Reason:{" "}
                  {row.hidden.reason === "OTHER" && row.hidden.note
                    ? row.hidden.note
                    : productReviewHideReasonLabels[
                        row.hidden.reason
                      ].toLowerCase()}
                  . Only you can see it.
                </span>
              ) : (
                <span className="sf-feature-muted">
                  Published {day(row.createdAt)}
                  {row.reply ? ` · 1 reply from ${business}` : ""}
                </span>
              )}
            </span>
            <CommerceLink
              className="sf-review-account__action"
              href={writeLink(row.catalogItemId)}
            >
              Edit
            </CommerceLink>
          </li>
        ))}
      </ul>
    </section>
  )
}
