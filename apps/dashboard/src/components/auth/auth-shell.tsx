import Link from "next/link"
import type { ReactNode } from "react"

/**
 * The one public shell for pages outside the dashboard frame (sign in,
 * password recovery, staff invitations, access notices). Lagoon artwork stays outside the form.
 */
export function AuthShell({
  title,
  description,
  brandHref = "/",
  footer,
  width = "narrow",
  plain = false,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  brandHref?: string
  footer?: ReactNode
  /** "wide" (32rem) fits a record review such as an assistant draft. */
  width?: "narrow" | "wide"
  /** Let content with its own surface control the inset. */
  plain?: boolean
  children?: ReactNode
}) {
  return (
    <div className="access-screen flex min-h-svh flex-col bg-background text-foreground">
      <header className="flex h-20 shrink-0 items-center px-5 md:px-10">
        <PublicBrand href={brandHref} />
      </header>
      <main className="flex flex-1 justify-center px-5 pb-12 pt-6 sm:items-center sm:pb-24 sm:pt-0">
        <div
          className={`w-full ${width === "wide" ? "max-w-[32rem]" : "max-w-[26rem]"}`}
        >
          <section className={plain ? "" : "sm:px-3"}>
            <h1 className="text-[2rem] leading-tight">{title}</h1>
            {description ? (
              <div className="mt-2 text-muted-foreground">{description}</div>
            ) : null}
            {children ? <div className="mt-6">{children}</div> : null}
          </section>
          {footer ? (
            <div className="mt-6 text-center text-muted-foreground">
              {footer}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}

/** The logo link at the top of every public page. */
export function PublicBrand({
  href = "/",
  label = "EwaTrade home",
}: {
  href?: string
  label?: string
}) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="inline-flex rounded-[var(--ui-radius-item)]"
    >
      <img
        src="/brand/ewatrade-logo-precision-rise-v1-mono.svg"
        alt="ẸwáTrade"
        width={128}
        height={28}
        className="block h-7 w-auto dark:hidden"
      />
      <img
        src="/brand/ewatrade-logo-precision-rise-v1-reverse.svg"
        alt="ẸwáTrade"
        width={128}
        height={28}
        className="hidden h-7 w-auto dark:block"
      />
    </Link>
  )
}

/** Inline text link in the dashboard link colour. */
export function AuthLink({
  href,
  children,
  className = "",
}: {
  href: string
  children: ReactNode
  className?: string
}) {
  return (
    <a
      href={href}
      className={`font-medium text-[var(--link)] underline-offset-4 hover:underline ${className}`}
    >
      {children}
    </a>
  )
}
