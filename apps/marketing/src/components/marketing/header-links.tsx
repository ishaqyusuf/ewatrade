import Image from "next/image"

export type NavigationProps = {
  home?: boolean
  domainSearchEnabled: boolean
  startHref: string
  loginHref: string
}

export function Logo({ home }: Pick<NavigationProps, "home">) {
  return (
    <a href={home ? "#top" : "/#top"} className="logo">
      <Image
        src="/lagoon/wordmark.svg"
        width={548}
        height={120}
        alt="EwaTrade"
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
  return (
    <>
      {domainSearchEnabled && <a href={`${prefix}#domains`}>Domains</a>}
      <a href={`${prefix}#store`}>Online store</a>
      <a href={`${prefix}#business`}>WhatsApp &amp; Telegram</a>
      <a href={`${prefix}#tour`}>How it works</a>
      {footer && <a href={`${prefix}#control`}>Account controls</a>}
      <a href={`${prefix}#plans`}>Pricing</a>
      <a
        href={`${prefix}#questions`}
        className={footer ? undefined : "compact"}
      >
        FAQ
      </a>
    </>
  )
}
