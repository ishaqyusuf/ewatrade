"use client"

import { DashboardCommandSearch } from "@/components/dashboard/command-search"
import { MobileMenu } from "@/components/dashboard/mobile-menu"
import { UserMenu } from "@/components/dashboard/user-menu"
import { BusinessNotificationCenter } from "@/components/notification-center/business-notification-center"
import {
  type DashboardNavItem,
  getDashboardPageTitle,
  getDashboardRoleLabel,
} from "@/lib/navigation"
import { canUseSalesOperations } from "@/lib/sales-operations"
import type { SessionUser } from "@/lib/session"
import type { TenantContext } from "@/lib/tenant"
import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useTheme } from "next-themes"
import { usePathname } from "next/navigation"

type Props = {
  commandPaths: string[]
  ctx: TenantContext
  navItems: DashboardNavItem[]
  user: SessionUser
}

export function DashboardHeader({ commandPaths, ctx, navItems, user }: Props) {
  const { resolvedTheme, setTheme } = useTheme()
  const pathname = usePathname()
  const title = getDashboardPageTitle(pathname, navItems)
  const roleLabel = getDashboardRoleLabel(ctx.membership.role)
  const settingsHref = navItems.find((item) => item.href === "/settings")?.href

  return (
    <header
      className="sticky top-0 z-40 flex h-[var(--header-height)] items-center gap-1 border-b border-border bg-background px-2 transition-transform sm:px-4 md:gap-2 md:px-6 xl:pl-[43px] xl:pr-10"
      style={{
        transform: "translateY(calc(var(--header-offset, 0px) * -1))",
        transitionDuration: "var(--header-transition, 200ms)",
        willChange: "transform",
      }}
    >
      <MobileMenu
        navItems={navItems}
        user={user}
        ctx={ctx}
        roleLabel={roleLabel}
        settingsHref={settingsHref}
      />
      <h1 className="min-w-0 truncate text-xl leading-tight font-bold tracking-tight">
        {title}
      </h1>
      <DashboardCommandSearch commandPaths={commandPaths} navItems={navItems} />
      <div className="flex shrink-0 items-center gap-1 md:gap-1.5">
        <div
          id="phone-page-actions"
          className="flex items-center gap-1 sm:hidden empty:hidden"
        />
        <button
          type="button"
          aria-label="Toggle light or dark theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
          className="hidden size-11 place-items-center rounded-full hover:bg-accent md:grid"
        >
          <HugeiconsIcon icon={Moon02Icon} className="size-5 dark:hidden" />
          <HugeiconsIcon
            icon={Sun03Icon}
            className="hidden size-5 dark:block"
          />
        </button>
        {canUseSalesOperations(ctx.membership.role) ? (
          // Keyed so no count or alert from an earlier user, Business or
          // Store can render after a switch.
          <BusinessNotificationCenter
            key={JSON.stringify([
              user.id,
              ctx.tenant.id,
              ctx.activeStore?.id ?? null,
            ])}
            timeZone={ctx.tenant.timezone}
            viewerMembershipId={ctx.membership.id}
          />
        ) : null}
        {/* The mobile menu also contains account actions on compact phones. */}
        <div className="max-[360px]:hidden md:hidden">
          <UserMenu
            placement="header"
            roleLabel={roleLabel}
            settingsHref={settingsHref}
            user={user}
          />
        </div>
      </div>
    </header>
  )
}
