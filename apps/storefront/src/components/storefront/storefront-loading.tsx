import { Skeleton } from "@ewatrade/ui/skeleton"

export function StorefrontLoading({
  label = "page",
  listing = false,
  form = false,
}: {
  label?: string
  listing?: boolean
  /** Checkout and request status: the journey's own form-and-summary layout. */
  form?: boolean
}) {
  if (form) return <FeatureFormLoading label={label} />
  return (
    <div
      className="mx-auto w-full max-w-6xl space-y-6 px-6 py-12"
      aria-label={`Loading ${label}`}
    >
      <output className="sr-only">Loading {label}…</output>
      <div aria-hidden="true" className="space-y-6">
        <Skeleton className="h-9 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <div
          className={
            listing
              ? "grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
              : "space-y-4"
          }
        >
          {[
            "first",
            "second",
            "third",
            ...(listing ? ["fourth", "fifth", "sixth"] : []),
          ].map((key) => (
            <Skeleton
              key={key}
              className={listing ? "h-56 w-full" : "h-20 w-full"}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * Same section, width and grid as the checkout and receipt journeys, drawn in
 * the store's feature tokens, so the template frame never shows an empty gap.
 */
function FeatureFormLoading({ label }: { label: string }) {
  return (
    <section
      className="sf-feature-section sf-feature-checkout sf-feature-loading"
      aria-label={`Loading ${label}`}
    >
      <output className="sr-only">Loading {label}…</output>
      <div className="sf-feature-wrap" aria-hidden="true">
        <span className="sf-feature-bone sf-feature-bone--link" />
        <span className="sf-feature-bone sf-feature-bone--title" />
        <span className="sf-feature-bone sf-feature-bone--lead" />
        <span className="sf-feature-bone sf-feature-bone--lead-short" />
        <div className="sf-feature-checkout__grid">
          <div className="sf-feature-checkout__main">
            {["name", "phone", "method"].map((key) => (
              <div key={key} className="sf-feature-loading__field">
                <span className="sf-feature-bone sf-feature-bone--label" />
                <span className="sf-feature-bone sf-feature-bone--input" />
              </div>
            ))}
            <span className="sf-feature-bone sf-feature-bone--button" />
          </div>
          <div className="sf-feature-loading__summary">
            <span className="sf-feature-bone sf-feature-bone--label" />
            <span className="sf-feature-bone sf-feature-bone--line" />
            <span className="sf-feature-bone sf-feature-bone--line" />
            <span className="sf-feature-bone sf-feature-bone--total" />
          </div>
        </div>
      </div>
    </section>
  )
}
