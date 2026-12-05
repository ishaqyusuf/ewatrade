import type { CSSProperties, ReactNode } from "react"
import type { StorefrontBusinessLogo } from "../../storefront-contracts/src/resources"
import { storefrontInitials } from "./presentation"

/** Overrides a template's coloured initials tile when it holds a logo image. */
const markImageStyle: CSSProperties = {
  background: "none",
  border: 0,
  boxShadow: "none",
  padding: 0,
  objectFit: "contain",
}

const plainMarkStyle: CSSProperties = {
  ...markImageStyle,
  width: "var(--sf-brand-mark-size, 32px)",
  height: "var(--sf-brand-mark-size, 32px)",
  flex: "none",
}

const wordmarkStyle: CSSProperties = {
  display: "block",
  height: "var(--sf-brand-logo-height, 36px)",
  width: "auto",
  maxWidth: "min(220px, 48vw)",
  objectFit: "contain",
  objectPosition: "left center",
}

/**
 * The business lockup every template header uses:
 * - a wide logo (wordmark) alone, as the name is already in it;
 * - a square logo in the template's mark slot, followed by the name;
 * - without a logo, the template's initials tile (when it has one) and name.
 */
export function StorefrontBrandMark({
  name,
  logo,
  markClassName,
  children,
}: {
  name: string
  logo?: StorefrontBusinessLogo | null
  /** The template's own initials tile class; omit for templates without one. */
  markClassName?: string
  /** The template's name element; hidden when a wordmark carries the name. */
  children?: ReactNode
}) {
  if (logo?.layout === "wordmark")
    return (
      <img
        className="sf-brand-logo"
        src={logo.src}
        alt={name}
        width={logo.width}
        height={logo.height}
        style={wordmarkStyle}
        decoding="async"
      />
    )
  const mark = logo ? (
    <img
      className={markClassName ?? "sf-brand-logo-mark"}
      src={logo.markSrc}
      alt=""
      aria-hidden="true"
      width={192}
      height={192}
      style={markClassName ? markImageStyle : plainMarkStyle}
      decoding="async"
    />
  ) : markClassName ? (
    <span className={markClassName} aria-hidden="true">
      {storefrontInitials(name)}
    </span>
  ) : null
  // Templates with a tile already lay it out; others get an inline lockup.
  if (markClassName || !mark)
    return (
      <>
        {mark}
        {children}
      </>
    )
  return (
    <span
      className="sf-brand-lockup"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "0.5em",
        minWidth: 0,
      }}
    >
      {mark}
      {children}
    </span>
  )
}
