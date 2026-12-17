import { marketingAttrs } from "@/lib/marketing-interactions"
import Image from "next/image"

export type NavigationProps = {
  home?: boolean
  domainSearchEnabled: boolean
  startHref: string
  loginHref: string
}

export function Logo({
  home,
  dark,
}: Pick<NavigationProps, "home"> & { dark: boolean }) {
  return (
    <a href={home ? "#top" : "/#top"} className="logo">
      <Image
        src={dark ? "/lagoon/lockup-dark.svg" : "/lagoon/lockup-light.svg"}
        width={548}
        height={120}
        alt="ẸwáTrade"
        unoptimized
      />
    </a>
  )
}

export function SectionLinks({
  home,
  domainSearchEnabled,
  footer = false,
}: Pick<NavigationProps, "home" | "domainSearchEnabled"> & {
  footer?: boolean
}) {
  const prefix = home ? "" : "/"
  const nav = marketingAttrs("navigation", footer ? "footer" : "header")
  return (
    <>
      {domainSearchEnabled && (
        <a {...nav} href={`${prefix}#domains`}>
          Domains
        </a>
      )}
      <a {...nav} href={`${prefix}#store`}>
        Online store
      </a>
      <a {...nav} href={`${prefix}#business`}>
        Chat demo
      </a>
      <a {...nav} href={`${prefix}#tour`}>
        How it works
      </a>
      {footer && (
        <a {...nav} href={`${prefix}#control`}>
          Account controls
        </a>
      )}
      <a {...nav} href={`${prefix}#plans`}>
        Pricing
      </a>
      <a
        {...nav}
        href={`${prefix}#questions`}
        className={footer ? undefined : "compact"}
      >
        FAQ
      </a>
    </>
  )
}
