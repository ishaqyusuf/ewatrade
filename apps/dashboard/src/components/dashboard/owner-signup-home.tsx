"use client"

import { OWNER_PLAN_LIMITS } from "@/components/owner-signup/model"
import { useGrowthIntent } from "@/hooks/use-growth-intent"
import type { StorefrontStatusView } from "@/lib/storefront-manage"
import { useTRPC } from "@/trpc/client"
import { Button, cn } from "@ewatrade/ui"
import { getStorefrontDomain } from "@ewatrade/utils"
import {
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  Copy01Icon,
  InboxIcon,
  PackageIcon,
  PaintBoardIcon,
  Share08Icon,
  Store04Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useQuery } from "@tanstack/react-query"
import Link from "next/link"
import { useState, useSyncExternalStore } from "react"

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
}

/** Copy or share an online store link, with a short spoken result. */
function useStoreLinkShare() {
  const [feedback, setFeedback] = useState("")
  const [copied, setCopied] = useState(false)
  async function share(name: string, url: string, native: boolean) {
    try {
      if (native && navigator.share)
        await navigator.share({
          title: name,
          text: `Visit ${name} on ẸwáTrade`,
          url,
        })
      else {
        await navigator.clipboard.writeText(url)
        setCopied(true)
        setFeedback("Link copied.")
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return
      setFeedback("Can’t share from this browser. Copy the link instead.")
    }
  }
  return { share, copied, feedback }
}

const storefrontDomain = getStorefrontDomain(
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
)

/** Native share on touch screens; desktops copy the link instead. */
function useCanShare() {
  return useSyncExternalStore(
    () => () => {},
    () =>
      typeof navigator.share === "function" &&
      window.matchMedia("(pointer: coarse)").matches,
    () => false,
  )
}

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
})

/** Headline and the one next step, from the server's `nextAction`. */
function storeCardCopy(status: StorefrontStatusView) {
  switch (status.nextAction) {
    case "set_up":
      return {
        title: "Your online store isn’t set up",
        detail: "Give customers a shop they can order from.",
        action: { label: "Set up your store", href: "/storefront/studio" },
      }
    case "publish":
      return {
        title: "Your design is ready to publish",
        detail: "Customers can’t see it until you publish.",
        action: { label: "Review and publish", href: "/storefront/studio" },
      }
    case "unpause":
      return {
        title: "Your online store is paused",
        detail: "Customers can’t visit while this store is turned off.",
        action: { label: "Open store settings", href: "/settings/stores" },
      }
    case "publish_changes":
      return {
        title: "Your store is live",
        detail: "You have saved changes that aren’t live yet.",
        action: { label: "Publish changes", href: "/storefront/studio" },
      }
    case "fix_domain":
      return {
        title: "Your store is live",
        detail: `${status.pendingDomain?.hostname ?? "Your web address"} needs attention.`,
        action: { label: "Fix web address", href: "/settings/domains" },
      }
    default:
      return {
        title: "Your store is live",
        detail: status.publishedAt
          ? `Published ${day.format(new Date(status.publishedAt))}`
          : null,
        action: null,
      }
  }
}

/**
 * Overview: is the online store live, what to do next, and its link once
 * customers can visit. Mounted only for the server-resolved Owner/Admin;
 * `status` is the shared storefront status read and `itemLimit` comes from
 * the server's plan features (null = every item shows).
 */
export function OnlineStoreStrip({
  tenant,
  hasCatalogItems,
  itemLimit,
  status,
}: {
  tenant: { id: string; name: string }
  hasCatalogItems: boolean
  itemLimit: number | null
  status: StorefrontStatusView
}) {
  const intent = useGrowthIntent()
  const canShare = useCanShare()
  const { share, copied, feedback } = useStoreLinkShare()
  const live = status.state === "live"
  const copy = storeCardCopy(status)
  return (
    <section
      className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"
      aria-labelledby="online-store-title"
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-4 py-4 sm:px-5">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[var(--ui-radius-control)] bg-muted text-muted-foreground">
            <HugeiconsIcon icon={Store04Icon} className="size-5" />
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn(
                  "size-2 shrink-0 rounded-full",
                  live
                    ? "bg-[var(--success-foreground)]"
                    : status.state === "paused"
                      ? "bg-[var(--warning-foreground)]"
                      : "bg-muted-foreground",
                )}
              />
              Online store
            </p>
            <h2 id="online-store-title" className="font-semibold">
              {copy.title}
            </h2>
            {copy.detail ? (
              <p
                className={cn(
                  "text-sm",
                  status.nextAction === "publish_changes" ||
                    status.nextAction === "fix_domain"
                    ? "font-medium text-[var(--warning-foreground)]"
                    : "text-muted-foreground",
                )}
              >
                {copy.detail}
              </p>
            ) : null}
          </div>
        </div>
        {live ? (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={status.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-10 min-w-0 flex-[1_1_16rem] items-center gap-2 rounded-[var(--ui-radius-control)] border border-border bg-[var(--canvas)] px-3 text-sm text-[var(--link)] hover:underline"
            >
              <span className="min-w-0 flex-1 truncate">
                {status.url.replace(/^https:\/\//, "")}
              </span>
              <HugeiconsIcon
                icon={ArrowUpRight01Icon}
                className="size-4 shrink-0"
                aria-label="Opens in a new tab"
              />
            </a>
            {canShare ? (
              <Button
                variant="outline"
                onClick={() => void share(tenant.name, status.url, true)}
              >
                <HugeiconsIcon icon={Share08Icon} className="size-4" />
                Share
              </Button>
            ) : null}
            <Button
              variant="outline"
              onClick={() => void share(tenant.name, status.url, false)}
            >
              <HugeiconsIcon
                icon={copied ? Tick02Icon : Copy01Icon}
                className="size-4"
              />
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        ) : null}
        {copy.action ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button render={<Link href={copy.action.href} />}>
              {copy.action.label}
            </Button>
            {status.state === "none" ? null : (
              <Button variant="ghost" render={<Link href="/storefront" />}>
                Manage store
              </Button>
            )}
          </div>
        ) : null}
        <output
          className="block text-sm text-muted-foreground empty:hidden"
          aria-live="polite"
        >
          {feedback}
        </output>
      </div>
      <ul className="divide-y divide-border border-t border-border empty:hidden">
        {status.waiting > 0 ? (
          <StoreCardRow
            href="/website-requests"
            icon={InboxIcon}
            label={`${status.waiting} ${status.waiting === 1 ? "order" : "orders"} from your store waiting`}
            attention
          />
        ) : null}
        {hasCatalogItems ? null : (
          <StoreCardRow
            href="/catalog"
            icon={PackageIcon}
            label="Add items so customers have something to order"
          />
        )}
        {itemLimit !== null ? (
          <StoreCardRow
            href="/settings/billing"
            icon={PackageIcon}
            label={`Only your first ${itemLimit} items show online · See plans`}
            onClick={() => intent.seePlans("storefront", "home_card")}
          />
        ) : null}
        {live && !copy.action ? (
          <StoreCardRow
            href="/storefront"
            icon={PaintBoardIcon}
            label="Design, preview and web address"
          />
        ) : null}
      </ul>
    </section>
  )
}

function StoreCardRow({
  href,
  icon,
  label,
  attention = false,
  onClick,
}: {
  href: string
  icon: typeof InboxIcon
  label: string
  attention?: boolean
  onClick?: () => void
}) {
  return (
    <li>
      <Link
        href={href}
        onClick={onClick}
        className="flex min-h-12 items-center gap-3 px-4 py-2 text-sm transition-colors hover:bg-[var(--hover)] focus-visible:-outline-offset-[3px] sm:px-5"
      >
        <HugeiconsIcon
          icon={icon}
          className={cn(
            "size-4 shrink-0",
            attention
              ? "text-[var(--warning-foreground)]"
              : "text-muted-foreground",
          )}
        />
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            attention && "font-medium text-[var(--warning-foreground)]",
          )}
        >
          {label}
        </span>
        <HugeiconsIcon
          icon={ArrowRight01Icon}
          className="size-4 shrink-0 text-muted-foreground"
        />
      </Link>
    </li>
  )
}

/** Overview: the owner's other businesses, shown once there is more than one. */
export function OwnerBusinesses({
  currentTenantId,
}: { currentTenantId: string }) {
  const intent = useGrowthIntent()
  const trpc = useTRPC()
  const summary = useQuery(
    trpc.tenant.ownerSignupSummary.queryOptions(undefined, { retry: false }),
  )
  const data = summary.data
  if (summary.error)
    return (
      <section className="flex flex-wrap items-center gap-3 rounded-[var(--ui-radius-surface)] border border-border bg-card p-4">
        <p role="alert">Couldn’t load your other businesses.</p>
        <Button variant="outline" onClick={() => void summary.refetch()}>
          Try again
        </Button>
      </section>
    )
  if (!data || data.readyBusinesses.length + data.pendingBusinesses.length <= 1)
    return null
  const others = data.readyBusinesses.filter(
    (business) => business.id !== currentTenantId,
  )
  return (
    <section
      className="overflow-hidden rounded-[var(--ui-radius-surface)] border border-border bg-card"
      aria-labelledby="owner-businesses-title"
    >
      <h2
        id="owner-businesses-title"
        className="border-b border-border px-4 py-4 text-lg font-semibold sm:px-5"
      >
        Your other businesses
      </h2>
      <ul className="divide-y divide-border">
        {others.map((business) => (
          <li
            key={business.id}
            className="flex min-h-16 items-center gap-3 px-4 py-3 sm:px-5"
          >
            <BusinessName name={business.name} />
            <a
              href={storefrontUrl(business.slug)}
              target="_blank"
              rel="noreferrer"
              className="ml-auto hidden truncate text-sm text-[var(--link)] hover:underline sm:block"
            >
              {business.slug}.{storefrontDomain}
            </a>
            <span className="ml-auto shrink-0 rounded-full bg-success px-2.5 py-0.5 text-sm font-medium text-success-foreground sm:ml-0">
              Live
            </span>
          </li>
        ))}
        {data.pendingBusinesses.map((business, index) => {
          const needed =
            data.readyBusinesses.length + index + 1 > OWNER_PLAN_LIMITS.growth
              ? "Pro"
              : "Growth"
          return (
            <li
              key={business.id ?? business.slug}
              className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5"
            >
              <BusinessName name={business.name} muted />
              <span className="ml-auto flex items-center gap-3">
                <span className="rounded-full bg-warning px-2.5 py-0.5 text-sm font-medium text-warning-foreground">
                  Needs {needed} plan
                </span>
                <Link
                  className="font-medium text-[var(--link)] underline underline-offset-4"
                  href="/settings/billing"
                  onClick={() => intent.seePlans("businesses", "home_card")}
                >
                  Upgrade
                </Link>
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function BusinessName({ name, muted }: { name: string; muted?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3 font-medium">
      <span
        className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm ${muted ? "bg-muted text-muted-foreground" : "bg-[var(--avatar)] text-foreground"}`}
        aria-hidden="true"
      >
        {initials(name)}
      </span>
      <span className="truncate">{name}</span>
    </span>
  )
}
