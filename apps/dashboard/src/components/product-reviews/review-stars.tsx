import { cn } from "@ewatrade/ui"

const PATH =
  "M12 2.6l2.8 6.1 6.6.7-5 4.5 1.4 6.5L12 17.1l-5.8 3.3 1.4-6.5-5-4.5 6.6-.7z"

/** Ink-only stars (storefront pick product-reviews-03), filled to the value. */
export function ReviewStars({
  value,
  size = "md",
  className,
}: {
  value: number
  size?: "sm" | "md" | "lg"
  className?: string
}) {
  const box = size === "sm" ? "size-3.5" : size === "lg" ? "size-5" : "size-4"
  const fill = Math.max(0, Math.min(5, value)) * 20
  const row = (filled: boolean) => (
    <span className="flex">
      {[0, 1, 2, 3, 4].map((index) => (
        <svg
          key={index}
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={cn(box, "shrink-0")}
        >
          <path
            d={PATH}
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth={filled ? 0 : 1.4}
            strokeLinejoin="round"
            opacity={filled ? 1 : 0.35}
          />
        </svg>
      ))}
    </span>
  )
  return (
    <span
      role="img"
      aria-label={`${value} out of 5 stars`}
      className={cn("relative inline-flex text-foreground", className)}
    >
      {row(false)}
      <span
        className="absolute inset-y-0 left-0 overflow-hidden"
        style={{ width: `${fill}%` }}
      >
        {row(true)}
      </span>
    </span>
  )
}
